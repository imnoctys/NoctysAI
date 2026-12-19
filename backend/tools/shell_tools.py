"""Exécution de code/commandes dans une sandbox isolée, + outils de développement Python
(lancer un script, lancer les tests, vérifier et formater le code)."""
import json
import os
import re
import shlex
import subprocess
import sys
import threading
import time


class ShellTools:
    def __init__(self, use_docker: bool, image: str, timeout: int, network_enabled: bool,
                 workspace_dir: str, packages_dir: str | None = None, plugins_dir: str | None = None,
                 plugins_network: bool = True):
        self.want_docker = use_docker
        self.client = None
        self._docker_ok = False
        self._last_docker_check = 0.0
        self._docker_lock = threading.Lock()
        self.image = image
        self.timeout = timeout
        self.network_enabled = network_enabled
        self.workspace_dir = os.path.abspath(workspace_dir)
        os.makedirs(self.workspace_dir, exist_ok=True)
        # Dossier persistant de paquets Python installés par l'agent lui-même (survit entre les runs,
        # contrairement au conteneur qui est recréé à chaque exécution) :
        self.packages_dir = os.path.abspath(packages_dir or os.path.join(workspace_dir, "..", "_packages"))
        os.makedirs(self.packages_dir, exist_ok=True)
        # Les plugins sont montés en lecture seule dans la sandbox et exécutés là-bas
        self.plugins_dir = os.path.abspath(plugins_dir) if plugins_dir else None
        self.plugins_network = plugins_network
        self._docker_ready()

    @property
    def use_docker(self) -> bool:
        """Docker est utilisé dès qu'il répond ET que l'image de la sandbox existe. Revérifié toutes
        les 15 s tant que ce n'est pas le cas : si Docker Desktop démarre après l'agent (cas habituel
        au démarrage du PC) ou si l'image est encore en construction, l'agent bascule tout seul sur la
        sandbox Docker dès qu'elle est prête, sans redémarrage. En attendant : mode local."""
        return self._docker_ready()

    def _docker_ready(self) -> bool:
        if not self.want_docker:
            return False
        if self._docker_ok:
            return True
        with self._docker_lock:
            if self._docker_ok or time.time() - self._last_docker_check < 15:
                return self._docker_ok
            self._last_docker_check = time.time()
            try:
                import docker
                probe = docker.from_env(timeout=6)   # Docker bloqué : on ne gèle pas le serveur 60 s
                probe.ping()
                probe.images.get(self.image)
                self.client, self._docker_ok = docker.from_env(timeout=180), True
            except Exception:
                self._docker_ok = False
        return self._docker_ok

    def docker_state(self) -> str:
        if not self.want_docker:
            return "désactivé"
        if self.use_docker:
            return "docker"
        return "en attente de Docker (mode local)"

    # ---------- Exécution générale ----------

    def run_python(self, code: str, cwd: str = ".") -> str:
        return self._python(["-c", code], cwd)

    def run_shell(self, command: str, cwd: str = ".") -> str:
        if self.use_docker:
            return self._run_in_docker(["bash", "-c", command], cwd=cwd)
        return self._run_local(command, shell=True, cwd=cwd)

    def run_code(self, language: str, code: str, stdin: str = "") -> str:
        """Exécute du code dans n'importe quel langage de la bibliothèque (C, Go, Rust, Java, JS, PHP…)."""
        from tools import languages
        lang = languages.find(language)
        if not lang:
            names = ", ".join(l["id"] for l in languages.catalog())
            return f"Langage inconnu : {language}. Disponibles : {names}"
        run_dir = languages.new_run_dir()
        target = os.path.join(self.workspace_dir, *run_dir.split("/"))
        os.makedirs(target, exist_ok=True)
        fname, command = languages.run_command(lang)
        with open(os.path.join(target, fname), "w", encoding="utf-8", newline="\n") as f:
            f.write(code)
        if stdin:
            with open(os.path.join(target, "stdin.txt"), "w", encoding="utf-8", newline="\n") as f:
                f.write(stdin)
            command = f"({command}) < stdin.txt"
        if lang["id"] == "python" and not stdin:
            out = self._python([fname], run_dir)   # même Python que run_python (Windows compris)
        else:
            out = self.run_shell(command, cwd=run_dir)
        if re.search(r"(command not found|not found|introuvable|n'est pas reconnu)", out, re.I) and \
                lang["id"] not in languages.selected():
            out += (f"\n\n{lang['name']} n'est pas installé dans la sandbox. L'utilisateur peut l'ajouter dans "
                    "Extensions → Langages (la sandbox est alors reconstruite).")
        return f"[{lang['name']} · {run_dir}/{fname}]\n{out}"

    def list_languages(self) -> str:
        from tools import languages
        chosen = set(languages.selected())
        rows = [f"- {l['id']} ({l['name']}){' ✓' if l['id'] in chosen else ' — non installé'}" for l in languages.catalog()]
        return "Langages de la sandbox (✓ = installé) :\n" + "\n".join(rows)

    def install_package(self, package: str) -> str:
        """Installe un paquet Python dans un dossier persistant utilisé par tous les runs suivants.
        C'est ce qui permet à l'agent de s'équiper lui-même de nouvelles bibliothèques à la volée."""
        safe_package = package.strip()
        if not safe_package or any(c in safe_package for c in ";&|`$"):
            return "Nom de paquet invalide."
        if self.use_docker:
            # L'installation a besoin du réseau, même si l'exécution normale de code est isolée
            return self._run_in_docker(["pip", "install", "--target", "/packages", "--no-cache-dir",
                                        *safe_package.split()], network_override=True)
        return self._run_local([sys.executable, "-m", "pip", "install", "--target", self.packages_dir,
                                "--no-cache-dir", *safe_package.split()])

    # ---------- Outils de développement Python ----------

    def run_python_file(self, path: str, args: str = "", cwd: str | None = None) -> str:
        """Lance un script du workspace. Par défaut, le dossier de travail est celui du script
        (comme quand on fait `python script.py` depuis son dossier)."""
        folder = cwd if cwd is not None else (os.path.dirname(path) or ".")
        script = os.path.basename(path) if cwd is None else path
        return self._python([script, *shlex.split(args)], folder)

    def run_tests(self, path: str = ".", keyword: str = "") -> str:
        """Lance pytest sur un dossier ou un fichier de tests et renvoie un résumé lisible."""
        cmd = ["-m", "pytest", path, "-q", "--tb=short", "--no-header", "-p", "no:cacheprovider"]
        if keyword:
            cmd += ["-k", keyword]
        out = self._python(cmd)
        if "No module named pytest" in out:
            return out + "\n→ pytest n'est pas installé : appelle install_package('pytest') puis relance."
        return out

    def lint_python(self, path: str = ".") -> str:
        """Vérifie le code : ruff s'il est disponible (erreurs + mauvaises pratiques),
        sinon au minimum une compilation de chaque fichier pour attraper les erreurs de syntaxe."""
        out = self._python(["-m", "ruff", "check", path, "--output-format", "concise", "--no-cache"])
        if "No module named ruff" not in out:
            return out
        out = self._python(["-m", "compileall", "-q", path])
        return ("(ruff indisponible — vérification de syntaxe uniquement ; install_package('ruff') pour plus)\n"
                + (out if "exit code 0" not in out else "[exit code 0]\nAucune erreur de syntaxe."))

    def format_python(self, path: str = ".") -> str:
        """Formate le code au style standard (ruff format, sinon black)."""
        out = self._python(["-m", "ruff", "format", path, "--no-cache"])
        if "No module named ruff" not in out:
            return out
        out = self._python(["-m", "black", "-q", path])
        if "No module named black" in out:
            return "Aucun formateur installé : install_package('ruff') puis relance."
        return out

    # ---------- Plugins ----------

    PLUGIN_MARKER = "<<<PLUGIN_RESULT>>>"

    def run_plugin(self, folder: str, entry: str, function: str, kwargs: dict) -> str:
        """Exécute la fonction d'un plugin dans la sandbox, avec le timeout habituel.
        Le dossier de travail est le workspace : le plugin peut y lire et écrire des fichiers."""
        if not self.plugins_dir:
            return "Dossier de plugins non configuré."
        base = "/plugins" if self.use_docker else self.plugins_dir
        plugin_dir = f"{base}/{folder}" if self.use_docker else os.path.join(base, folder)
        entry_path = f"{plugin_dir}/{entry}" if self.use_docker else os.path.join(plugin_dir, entry)
        code = (
            "import json, sys, importlib.util\n"
            f"sys.path.insert(0, {plugin_dir!r})\n"
            f"spec = importlib.util.spec_from_file_location('plugin_entry', {entry_path!r})\n"
            "mod = importlib.util.module_from_spec(spec)\n"
            "spec.loader.exec_module(mod)\n"
            f"kwargs = json.loads({json.dumps(kwargs, ensure_ascii=False)!r})\n"
            f"result = getattr(mod, {function!r})(**kwargs)\n"
            "out = result if isinstance(result, str) else json.dumps(result, ensure_ascii=False, default=str)\n"
            f"print({self.PLUGIN_MARKER!r})\n"
            "print(out)\n"
        )
        if self.use_docker:
            raw = self._run_in_docker(["python3", "-c", code], network_override=self.plugins_network)
        else:
            raw = self._run_local([sys.executable, "-c", code])
        if self.PLUGIN_MARKER not in raw:
            return f"Le plugin a échoué :\n{raw}"
        logs, result = raw.split(self.PLUGIN_MARKER, 1)
        result = result.split("\nSTDERR:")[0].strip()
        logs = logs.replace("[exit code 0]", "").strip()
        return result + (f"\n\n[sortie du plugin]\n{logs}" if logs else "")

    # ---------- Bas niveau ----------

    def _python(self, args: list[str], cwd: str = ".") -> str:
        if self.use_docker:
            return self._run_in_docker(["python3", *args], cwd=cwd)
        return self._run_local([sys.executable, *args], cwd=cwd)

    def _resolve_cwd(self, cwd: str) -> str:
        target = os.path.abspath(os.path.join(self.workspace_dir, cwd or "."))
        if target != self.workspace_dir and not target.startswith(self.workspace_dir + os.sep):
            raise PermissionError(f"Dossier hors du workspace : {cwd}")
        return target

    def _run_in_docker(self, cmd: list[str], network_override: bool | None = None, cwd: str = ".") -> str:
        container = None
        try:
            rel = os.path.relpath(self._resolve_cwd(cwd), self.workspace_dir).replace(os.sep, "/")
            workdir = "/workspace" if rel == "." else f"/workspace/{rel}"
            network_enabled = self.network_enabled if network_override is None else network_override
            container = self.client.containers.run(
                self.image,
                cmd,
                volumes=self._volumes(),
                working_dir=workdir,
                environment={"PYTHONPATH": "/packages", "PYTHONDONTWRITEBYTECODE": "1"},
                network_mode="bridge" if network_enabled else "none",
                mem_limit="2g",
                detach=True,
            )
            try:
                result = container.wait(timeout=self.timeout)
            except Exception:
                return f"Erreur : exécution trop longue (> {self.timeout}s), arrêtée."
            logs = container.logs().decode("utf-8", errors="replace")
            return f"[exit code {result.get('StatusCode')}]\n{logs}"
        except PermissionError as e:
            return str(e)
        except Exception as e:
            return f"Erreur sandbox Docker : {e}"
        finally:
            # Toujours nettoyer, y compris après un timeout (sinon le conteneur continue de tourner)
            if container is not None:
                try:
                    container.remove(force=True)
                except Exception:
                    pass

    def _volumes(self) -> dict:
        volumes = {
            self.workspace_dir: {"bind": "/workspace", "mode": "rw"},
            self.packages_dir: {"bind": "/packages", "mode": "rw"},
        }
        if self.plugins_dir:
            volumes[self.plugins_dir] = {"bind": "/plugins", "mode": "ro"}
        return volumes

    def _run_local(self, cmd, shell: bool = False, cwd: str = ".") -> str:
        """Fallback si Docker n'est pas installé : exécution locale bornée au workspace, avec timeout."""
        env = os.environ.copy()
        env["PYTHONPATH"] = self.packages_dir + os.pathsep + env.get("PYTHONPATH", "")
        env["PYTHONDONTWRITEBYTECODE"] = "1"
        try:
            result = subprocess.run(
                cmd,
                shell=shell,
                cwd=self._resolve_cwd(cwd),
                capture_output=True,
                text=True,
                timeout=self.timeout,
                env=env,
            )
            out = f"[exit code {result.returncode}]\n{result.stdout}"
            if result.stderr.strip():
                out += f"\nSTDERR:\n{result.stderr}"
            return out
        except subprocess.TimeoutExpired:
            return f"Erreur : exécution trop longue (> {self.timeout}s), arrêtée."
        except PermissionError as e:
            return str(e)
        except Exception as e:
            return f"Erreur d'exécution : {e}"

    # compat : ancien nom
    _run_restricted_local = _run_local
