"""
Permet à l'agent de lire et modifier son propre code source (auto-amélioration).

Sécurité minimale conservée (pas pour "censurer" le contenu, mais pour éviter
que l'agent ne se corrompe lui-même par accident) :
  - zone éditable limitée à backend/, static/, plugins/, config.yaml
  - jamais les fichiers de secrets (.env et ses copies) ni node_modules
  - sauvegarde automatique avant chaque écrasement, consultable/annulable
  - chaque modification est journalisée dans _changelog.md
  - le code est vérifié AVANT d'être écrit (Python compilé, JS vérifié par Node, JSON/YAML relus)
  - redémarrage sûr : le nouveau code est d'abord chargé à part ; s'il plante, les modifications
    depuis le dernier démarrage réussi sont annulées toutes seules
"""
import difflib
import json
import os
import re
import subprocess
import shutil
import sys
import threading
import time
from pathlib import Path

EDITABLE_ROOTS = ["backend", "static", "plugins", "config.yaml"]


class SelfEditTools:
    def __init__(self, project_root: str, aliases: dict | None = None):
        self.root = Path(project_root).resolve()
        # Dossiers éditables rangés ailleurs (ex. plugins dans le dossier de données choisi par l'utilisateur)
        self.aliases = {k: Path(v) for k, v in (aliases or {}).items()}
        self.backups_dir = self.root / "_backups"
        self.backups_dir.mkdir(exist_ok=True)
        self.changelog = self.root / "_changelog.md"
        if not self.changelog.exists():
            self.changelog.write_text("# Journal des auto-modifications\n\n", encoding="utf-8")

    def _is_editable(self, relative_path: str) -> bool:
        norm = relative_path.replace("\\", "/").lstrip("./")
        parts = norm.split("/")
        if ".." in parts or any(p.startswith(".env") for p in parts) or "node_modules" in parts:
            return False  # secrets (jetons, clés) et dépendances : jamais
        return any(norm == root or norm.startswith(root + "/") for root in EDITABLE_ROOTS)

    def _full(self, relative_path: str) -> Path:
        norm = relative_path.replace("\\", "/").lstrip("./")
        head, _, rest = norm.partition("/")
        if head in self.aliases:
            return self.aliases[head] / rest if rest else self.aliases[head]
        return self.root / norm

    def read_own_file(self, relative_path: str) -> str:
        if not self._is_editable(relative_path):
            return "Refusé : hors de la zone éditable (backend/, static/, plugins/, config.yaml), ou fichier de secrets."
        full = self._full(relative_path)
        if not full.exists():
            return f"{relative_path} n'existe pas."
        return full.read_text(encoding="utf-8", errors="replace")

    def list_own_code(self) -> str:
        files = set()
        for root_name in EDITABLE_ROOTS:
            root_path = self._full(root_name)
            if root_path.is_file():
                files.add(root_name)
            elif root_path.is_dir():
                for ext in ("*.py", "*.js", "*.html", "*.css", "*.json"):
                    for f in root_path.rglob(ext):
                        if "_backups" in f.parts or "node_modules" in f.parts:
                            continue
                        files.add(f"{root_name}/{f.relative_to(root_path).as_posix()}")
        return "\n".join(sorted(files))

    # ---------- vérification avant écriture ----------
    def _check(self, relative_path: str, content: str) -> str | None:
        """Renvoie une erreur lisible si le nouveau contenu est cassé, sinon None."""
        ext = Path(relative_path).suffix.lower()
        try:
            if ext == ".py":
                compile(content, relative_path, "exec")
            elif ext == ".json":
                json.loads(content)
            elif ext in (".yaml", ".yml"):
                import yaml
                yaml.safe_load(content)
            elif ext in (".js", ".mjs"):
                node = shutil.which("node")
                if node:
                    tmp = self.backups_dir / "_verif.js"
                    tmp.write_text(content, encoding="utf-8")
                    r = subprocess.run([node, "--check", str(tmp)], capture_output=True, text=True, errors="replace", timeout=30,
                                       creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                    tmp.unlink(missing_ok=True)
                    if r.returncode != 0:
                        lines = (r.stderr or r.stdout).strip().splitlines()
                        hit = next((l for l in lines if "Error" in l), lines[-1] if lines else "erreur JS")
                        where = next((l.split(":")[-1] for l in lines if "_verif.js:" in l), "")
                        return (hit.strip() + (f" (ligne {where})" if where.isdigit() else ""))[:300]
        except SyntaxError as e:
            return f"erreur de syntaxe ligne {e.lineno} : {e.msg}"
        except Exception as e:
            return f"{type(e).__name__} : {str(e)[:300]}"
        return None

    def _write(self, relative_path: str, new_content: str, reason: str) -> str:
        if not self._is_editable(relative_path):
            return "Refusé : hors de la zone éditable (backend/, static/, plugins/, config.yaml), ou fichier de secrets."
        err = self._check(relative_path, new_content)
        if err:
            return f"Refusé, rien n'a été écrit : le nouveau code de {relative_path} est cassé ({err}). Corrige et réessaie."
        full = self._full(relative_path)
        timestamp = time.strftime("%Y%m%d-%H%M%S")
        backup_name = f"{timestamp}_{relative_path.replace('/', '_').replace(chr(92), '_')}"
        backup_path = self.backups_dir / backup_name
        if full.exists():
            shutil.copy2(full, backup_path)
        else:
            full.parent.mkdir(parents=True, exist_ok=True)
            backup_path.write_text("", encoding="utf-8")
            backup_name += " (nouveau fichier)"
        full.write_text(new_content, encoding="utf-8")
        with self.changelog.open("a", encoding="utf-8") as f:
            f.write(f"## {timestamp} — {relative_path}\n")
            f.write(f"Raison : {reason or '(non précisée)'}\n")
            f.write(f"Sauvegarde : {backup_name}\n\n")
        self._pending().append({"path": relative_path, "backup": backup_name.split(" ")[0], "time": timestamp})
        self._save_pending()
        need_restart = relative_path.startswith("backend/") or relative_path == "config.yaml"
        return (f"Modifié et vérifié : {relative_path} (sauvegarde : {backup_name}). "
                + ("Appelle restart_server() pour appliquer ce changement." if need_restart
                   else "Change visible après un rechargement de la page (F5)."))

    def modify_own_code(self, relative_path: str, new_content: str, reason: str = "") -> str:
        return self._write(relative_path, new_content, reason)

    def edit_own_code(self, relative_path: str, old: str, new: str, reason: str = "") -> str:
        """Remplace un passage précis (plus sûr que de réécrire tout le fichier)."""
        if not self._is_editable(relative_path):
            return "Refusé : hors de la zone éditable."
        full = self._full(relative_path)
        if not full.exists():
            return f"Fichier introuvable : {relative_path}"
        text = full.read_text(encoding="utf-8")
        n = text.count(old)
        if n == 0:
            return "Passage introuvable : relis le fichier (read_own_file) et copie le texte exact, espaces compris."
        if n > 1:
            return f"Passage présent {n} fois : ajoute quelques lignes autour pour qu'il soit unique."
        return self._write(relative_path, text.replace(old, new, 1), reason)

    # ---------- modifications en attente d'un redémarrage réussi ----------
    def _pending(self) -> list:
        if not hasattr(self, "_pend"):
            try:
                self._pend = json.loads((self.backups_dir / "_en_attente.json").read_text(encoding="utf-8"))
            except Exception:
                self._pend = []
        return self._pend

    def _save_pending(self):
        try:
            (self.backups_dir / "_en_attente.json").write_text(json.dumps(self._pending()), encoding="utf-8")
        except OSError:
            pass

    def startup_ok(self):
        """Appelé quand le serveur a bien démarré : les modifications en attente sont validées."""
        self._pend = []
        self._save_pending()

    def history(self) -> list[dict]:
        out = []
        for block in re.split(r"\n(?=## )", self.get_changelog()):
            m = re.match(r"## (\S+) — (.+)\nRaison : (.*)\nSauvegarde : (\S+)", block)
            if m:
                ts, path, reason, backup = m.groups()
                out.append({"time": ts, "path": path.strip(), "reason": reason.strip(), "backup": backup,
                            "available": (self.backups_dir / backup).exists(),
                            "pending": any(p["backup"] == backup for p in self._pending())})
        return list(reversed(out))[:200]

    def diff(self, backup_filename: str, relative_path: str) -> str:
        b = self.backups_dir / backup_filename
        if not b.exists() or not self._is_editable(relative_path) or "/" in backup_filename or "\\" in backup_filename:
            return "Sauvegarde introuvable."
        cur = self._full(relative_path)
        new = cur.read_text(encoding="utf-8", errors="replace").splitlines() if cur.exists() else []
        old = b.read_text(encoding="utf-8", errors="replace").splitlines()
        return "\n".join(difflib.unified_diff(old, new, "avant", "maintenant", lineterm="", n=2))[:60000] or "(aucune différence)"

    def check_backend(self) -> str | None:
        """Charge le serveur modifié dans un processus à part, sans le lancer : erreur lisible ou None."""
        env = dict(os.environ, AGENT_IMPORT_CHECK="1")
        try:
            r = subprocess.run([sys.executable, str(self.root / "backend" / "main.py")], cwd=str(self.root), env=env,
                               capture_output=True, text=True, errors="replace", timeout=120,
                               creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except subprocess.TimeoutExpired:
            return "le serveur modifié ne finit pas de se charger (plus de 2 minutes)"
        if r.returncode != 0:
            lines = [l for l in (r.stderr or r.stdout).strip().splitlines() if l.strip()]
            return " | ".join(lines[-3:])[:600] or f"code de sortie {r.returncode}"
        return None

    def undo_pending(self) -> list[str]:
        """Annule les modifications du serveur (backend/, config.yaml) faites depuis le dernier démarrage réussi."""
        undone, keep = [], []
        for p in reversed(self._pending()):
            if not (p["path"].startswith("backend/") or p["path"] == "config.yaml"):
                keep.append(p)
                continue
            b = self.backups_dir / p["backup"]
            full = self._full(p["path"])
            if b.exists():
                if b.stat().st_size == 0 and p["backup"] and full.exists():
                    full.unlink()          # fichier créé par l'IA : on le retire
                else:
                    shutil.copy2(b, full)
                undone.append(p["path"])
        self._pend = list(reversed(keep))
        self._save_pending()
        return undone

    def rollback(self, backup_filename: str, relative_path: str) -> str:
        backup_path = self.backups_dir / backup_filename
        if not backup_path.exists():
            return f"Sauvegarde introuvable : {backup_filename}"
        if not self._is_editable(relative_path):
            return "Refusé : hors de la zone éditable."
        full = self._full(relative_path)
        shutil.copy2(backup_path, full)
        return f"{relative_path} restauré depuis {backup_filename}. Appelle restart_server() pour l'appliquer."

    def get_changelog(self) -> str:
        return self.changelog.read_text(encoding="utf-8")

    def restart_server(self) -> str:
        """Relance le process pour que le nouveau code soit pris en compte, après l'avoir chargé à part :
        s'il plante, les modifications non validées sont annulées et le serveur actuel continue."""
        err = self.check_backend()
        if err:
            undone = self.undo_pending()
            return ("Redémarrage annulé : le code modifié empêche le serveur de démarrer (" + err + "). "
                    + (f"Modifications annulées automatiquement : {', '.join(undone)}." if undone else "")
                    + " Le serveur actuel continue de tourner. Corrige puis réessaie.")

        def do_restart():
            time.sleep(1)
            if os.environ.get("AGENT_SUPERVISED") == "1":
                os._exit(3)   # le superviseur relance aussitôt le serveur
            # Sans superviseur : on lance le nouveau serveur (il attend que le port se libère), puis on quitte.
            # (os.execv ne remplace pas le processus sous Windows : le nouveau ne pouvait pas prendre le port.)
            flags = 0x00000200 | 0x08000000 if sys.platform == "win32" else 0   # NEW_PROCESS_GROUP | NO_WINDOW
            subprocess.Popen([sys.executable] + sys.argv, env=dict(os.environ, AGENT_WAIT_PORT="1"),
                             creationflags=flags, close_fds=True)
            time.sleep(0.3)
            os._exit(0)

        threading.Thread(target=do_restart, daemon=True).start()
        return "Redémarrage en cours dans ~1 seconde — la page se reconnectera automatiquement."
