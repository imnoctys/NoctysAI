"""
Système de plugins.
Un plugin = un dossier dans plugins/ avec :
  - manifest.json : {"name": "...", "description": "...", "entry": "run.py", "function": "run"}
  - run.py        : contient une fonction run(**kwargs) qui renvoie du texte (ou du JSON-sérialisable)

Les plugins ne sont JAMAIS exécutés dans le processus du serveur : `discover` se contente de lire
les manifests et de vérifier la syntaxe, et `call` délègue l'exécution à la sandbox (via `runner`).
Conséquences : un plugin bogué ou qui boucle ne peut pas figer le serveur, un plugin GitHub ne lance
pas de code sur Windows juste en étant installé, et tous les plugins profitent des bibliothèques de
la sandbox (numpy, pandas, requests, bs4...).
"""
import ast
import json
from pathlib import Path


class PluginLoader:
    def __init__(self, plugins_dir: str):
        self.plugins_dir = Path(plugins_dir).resolve()
        self.plugins_dir.mkdir(parents=True, exist_ok=True)
        self.loaded: dict[str, dict] = {}
        # runner(folder_name, entry, function, kwargs) -> str ; branché sur ShellTools.run_plugin
        self.runner = None

    @staticmethod
    def check_source(source: str, function: str) -> str | None:
        """Vérifie la syntaxe et la présence de la fonction d'entrée, SANS exécuter le code.
        Renvoie un message d'erreur, ou None si tout va bien."""
        try:
            tree = ast.parse(source)
        except SyntaxError as e:
            return f"Erreur de syntaxe ligne {e.lineno} : {e.msg}"
        names = {n.name for n in tree.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))}
        if function not in names:
            return f"La fonction d'entrée '{function}' n'est pas définie au niveau du module."
        return None

    def discover(self) -> list[dict]:
        """Scanne plugins/ et enregistre les plugins valides (sans exécuter leur code)."""
        found, loaded = [], {}
        for folder in sorted(self.plugins_dir.iterdir()):
            manifest_path = folder / "manifest.json"
            if not folder.is_dir() or not manifest_path.exists():
                continue
            try:
                manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
                entry = manifest.get("entry", "run.py")
                function = manifest.get("function", "run")
                source = (folder / entry).read_text(encoding="utf-8")
                error = self.check_source(source, function)
                if error:
                    found.append({"name": manifest.get("name", folder.name), "error": error, "folder": folder.name})
                    continue
                if manifest.get("enabled", True) is False:
                    found.append({**manifest, "folder": folder.name, "enabled": False})
                    continue  # désactivé : listé dans l'interface, mais plus proposé à l'IA
                loaded[manifest["name"]] = {
                    "folder": folder.name,
                    "entry": entry,
                    "function": function,
                    "description": manifest.get("description", ""),
                    "self_created": manifest.get("self_created", False),
                    "parameters": manifest.get("parameters", ""),
                }
                found.append({**manifest, "folder": folder.name, "enabled": True})
            except Exception as e:
                found.append({"name": folder.name, "error": str(e), "folder": folder.name})
        self.loaded = loaded  # les plugins supprimés disparaissent aussi du registre
        return found

    def call(self, plugin_name: str, /, arguments: dict | None = None, **kwargs) -> str:
        """plugin_name est positionnel uniquement : un plugin peut donc lui-même avoir un argument
        appelé `name` sans collision. Les arguments passent soit dans `arguments`, soit à plat."""
        if plugin_name not in self.loaded:
            self.discover()
        if plugin_name not in self.loaded:
            return f"Plugin inconnu : {plugin_name}. Plugins disponibles : {', '.join(self.loaded) or '(aucun)'}"
        p = self.loaded[plugin_name]
        if self.runner is None:
            return "Aucun environnement d'exécution configuré pour les plugins."
        return self.runner(p["folder"], p["entry"], p["function"], {**(arguments or {}), **kwargs})

    def _manifest_path(self, name: str):
        for folder in self.plugins_dir.iterdir():
            mp = folder / "manifest.json"
            if mp.exists():
                try:
                    if json.loads(mp.read_text(encoding="utf-8")).get("name") == name or folder.name == name:
                        return mp
                except Exception:
                    if folder.name == name:
                        return mp
        return None

    def set_enabled(self, name: str, enabled: bool) -> str:
        mp = self._manifest_path(name)
        if not mp:
            return f"Plugin introuvable : {name}"
        manifest = json.loads(mp.read_text(encoding="utf-8"))
        manifest["enabled"] = bool(enabled)
        mp.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
        self.discover()
        return f"Plugin « {name} » {'activé' if enabled else 'désactivé'}."

    def remove(self, name: str) -> str:
        import shutil
        mp = self._manifest_path(name)
        if not mp:
            return f"Plugin introuvable : {name}"
        shutil.rmtree(mp.parent)
        self.discover()
        return f"Plugin « {name} » supprimé."

    def read_code(self, name: str) -> str:
        mp = self._manifest_path(name)
        if not mp:
            return f"Plugin introuvable : {name}"
        manifest = json.loads(mp.read_text(encoding="utf-8"))
        entry = mp.parent / manifest.get("entry", "run.py")
        return entry.read_text(encoding="utf-8", errors="replace") if entry.exists() else "(fichier d'entrée absent)"

    def describe(self) -> str:
        """Liste lisible des plugins, pour que l'agent sache ce qu'il a déjà."""
        self.discover()
        if not self.loaded:
            return "Aucun plugin installé."
        lines = []
        for name, p in self.loaded.items():
            origin = "créé par toi" if p["self_created"] else "installé"
            params = f" — paramètres : {p['parameters']}" if p["parameters"] else ""
            lines.append(f"- {name} ({origin}) : {p['description']}{params}")
        return "\n".join(lines)

    def install_from_github(self, repo_url: str) -> str:
        """Installe un plugin depuis GitHub (sans exécuter son code). On télécharge l'archive .zip du dépôt :
        pas besoin de Git sur le PC (avant, sans Git installé, l'ajout échouait toujours).
        Un dépôt sans manifest.json n'est pas un plugin : rien n'est gardé, et l'interface propose de laisser
        l'IA écrire l'outil à partir du projet (« NO_MANIFEST »)."""
        import io
        import re as _re
        import shutil
        import zipfile

        import httpx

        m = _re.match(r"(?:https?://)?(?:www\.)?github\.com/([^/\s]+)/([^/\s#?]+)(?:/tree/([^/\s]+)(?:/(\S+))?)?", repo_url.strip())
        if not m:
            return "Adresse invalide : colle l'adresse d'un dépôt GitHub (https://github.com/utilisateur/projet)."
        owner, repo, ref, sub = m.group(1), m.group(2).removesuffix(".git"), m.group(3), (m.group(4) or "").strip("/")
        name = _re.sub(r"[^a-z0-9_]", "_", (sub.split("/")[-1] if sub else repo).lower()).strip("_") or "plugin"
        dest = self.plugins_dir / name
        if dest.exists():
            return f"Le plugin '{name}' existe déjà."
        url = f"https://codeload.github.com/{owner}/{repo}/zip/{'refs/heads/' + ref if ref else 'HEAD'}"
        try:
            r = httpx.get(url, follow_redirects=True, timeout=60, headers={"User-Agent": "NoctysAI"})
            if r.status_code == 404:
                return "Dépôt introuvable (ou privé)."
            r.raise_for_status()
            z = zipfile.ZipFile(io.BytesIO(r.content))
        except Exception as e:
            return f"Échec du téléchargement depuis GitHub : {e}"
        names = z.namelist()
        root = names[0].split("/")[0] + "/" if names else ""
        base = root + (sub + "/" if sub else "")
        if (base + "manifest.json") not in names:
            return f"NO_MANIFEST : ce dépôt n'est pas un plugin NoctysAI (pas de manifest.json). L'IA peut en faire un outil."
        try:
            dest.mkdir(parents=True)
            for n in names:
                if not n.startswith(base) or n.endswith("/"):
                    continue
                rel = n[len(base):]
                if ".." in rel.split("/"):
                    continue
                out = dest / rel
                out.parent.mkdir(parents=True, exist_ok=True)
                out.write_bytes(z.read(n))
        except Exception as e:
            shutil.rmtree(dest, ignore_errors=True)
            return f"Échec de l'installation : {e}"
        results = self.discover()
        failed = [x for x in results if x.get("name") in (name,) and "error" in x]
        if failed:
            shutil.rmtree(dest, ignore_errors=True)
            self.discover()
            return f"Plugin '{name}' invalide : {failed[0]['error']}"
        return f"Plugin '{name}' installé depuis {repo_url}. Il s'exécutera dans la sandbox."
