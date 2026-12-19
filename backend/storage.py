"""Où NoctysAI range ses données.

Le code reste dans le dossier du projet ; les données peuvent vivre ailleurs (un autre disque par exemple).
Le choix est écrit dans stockage.json, à la racine du projet :
    {"data_dir": "D:/NoctysAI", "models_dir": "D:/NoctysAI/modeles"}
- data_dir   : mémoire, conversations, workspace, plugins, skills, tâches, paquets de la sandbox
- models_dir : modèles d'Ollama (variable OLLAMA_MODELS de Windows)
Sans stockage.json, tout reste à sa place d'origine (dossier du projet, ~/.ollama/models).

Déplacer = copier, vérifier (nombre de fichiers et taille), puis basculer. L'ancienne copie est gardée
jusqu'à ce que l'utilisateur la supprime lui-même depuis l'interface.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

WINDOWS = sys.platform == "win32"
NO_WINDOW = 0x08000000 if WINDOWS else 0
DATA_ITEMS = [("memory", "Mémoire et réglages"), ("conversations", "Conversations"), ("workspace", "Workspace (fichiers de l'IA)"),
              ("plugins", "Plugins"), ("skills", "Skills"), ("tasks", "Tâches"), ("_packages", "Paquets de la sandbox")]


def storage_file(root: Path) -> Path:
    return root / "stockage.json"


def read_choice(root: Path) -> dict:
    try:
        return json.loads(storage_file(root).read_text(encoding="utf-8"))
    except Exception:
        return {}


def data_root(root: Path) -> Path:
    """Dossier des données : variable AGENT_DATA_DIR, sinon stockage.json, sinon le dossier du projet."""
    env = os.environ.get("AGENT_DATA_DIR")
    if env:
        return Path(env).expanduser().resolve()
    d = read_choice(root).get("data_dir")
    return Path(d).expanduser().resolve() if d else root


def models_dir() -> Path:
    env = os.environ.get("OLLAMA_MODELS")
    if not env and WINDOWS:
        # Variable enregistrée pour l'utilisateur mais pas encore dans ce processus
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as k:
                env = winreg.QueryValueEx(k, "OLLAMA_MODELS")[0]
        except OSError:
            env = ""
    return Path(env).expanduser() if env else Path.home() / ".ollama" / "models"


def folder_size(path: Path) -> tuple[int, int]:
    total = count = 0
    if not path.exists():
        return 0, 0
    if path.is_file():
        return path.stat().st_size, 1
    for dirpath, _, files in os.walk(path):
        for f in files:
            try:
                total += os.path.getsize(os.path.join(dirpath, f))
                count += 1
            except OSError:
                pass
    return total, count


def _same_drive(a: Path, b: Path) -> bool:
    """Même disque ? (lettre de lecteur sous Windows, périphérique ailleurs)"""
    try:
        a, b = Path(a).resolve(), Path(b).resolve()
        if WINDOWS:
            return a.drive.lower() == b.drive.lower()
        pa = a if a.exists() else next((p for p in a.parents if p.exists()), a)
        pb = b if b.exists() else next((p for p in b.parents if p.exists()), b)
        return pa.stat().st_dev == pb.stat().st_dev
    except OSError:
        return False


class StorageManager:
    def __init__(self, root: Path):
        self.root = root
        self.job: dict = {"status": "idle"}

    # ---------- état ----------
    def status(self) -> dict:
        data = data_root(self.root)
        parts = []
        for name, label in DATA_ITEMS:
            size, count = folder_size(data / name)
            parts.append({"id": name, "label": label, "path": str(data / name), "bytes": size, "files": count})
        mdir = models_dir()
        msize, mcount = folder_size(mdir)
        choice = read_choice(self.root)
        return {
            "data_dir": str(data), "default": data == self.root, "parts": parts,
            "data_bytes": sum(p["bytes"] for p in parts),
            "models_dir": str(mdir), "models_bytes": msize, "models_files": mcount,
            "old_copies": [c for c in choice.get("old_copies", []) if Path(c["path"]).exists()],
            "job": self.job,
        }

    def check_target(self, target: str) -> dict:
        """Avant de déplacer : le dossier est-il utilisable, et y a-t-il assez de place ?"""
        try:
            p = Path(target).expanduser()
            if not p.is_absolute():
                return {"ok": False, "error": "Donne un chemin complet, par exemple D:\\NoctysAI."}
            p.mkdir(parents=True, exist_ok=True)
            probe = p / ".test-ecriture"
            probe.write_text("ok", encoding="utf-8")
            probe.unlink()
            free = shutil.disk_usage(p).free
        except Exception as e:  # noqa: BLE001
            return {"ok": False, "error": f"Dossier inutilisable : {e}"}
        if p.resolve() == self.root.resolve():
            return {"ok": False, "error": "Choisis un dossier différent du dossier du projet."}
        return {"ok": True, "path": str(p.resolve()), "free": free}

    # ---------- déplacement ----------
    def start_move(self, target: str, what: list[str]) -> dict:
        if self.job.get("status") == "running":
            return {"error": "Un déplacement est déjà en cours."}
        chk = self.check_target(target)
        if not chk["ok"]:
            return {"error": chk["error"]}
        dest = Path(chk["path"])
        st = self.status()
        # Sur le même disque, un déplacement est un simple renommage : il ne demande aucune place
        cost = {"data": 0 if _same_drive(Path(st["data_dir"]), dest) else st["data_bytes"],
                "models": 0 if _same_drive(Path(st["models_dir"]), dest) else st["models_bytes"]}
        what = [w for w in what if w in cost]
        need = sum(cost[w] for w in what)
        note = ""
        if need > chk["free"] * 0.98:
            # Tout ne tient pas : on déplace ce qui tient (les données d'abord, petites), le reste ne bouge pas
            fits = [w for w in ("data", "models") if w in what and cost[w] <= chk["free"] * 0.98]
            if "data" in fits and "models" in fits and cost["data"] + cost["models"] > chk["free"] * 0.98:
                fits = ["data"]
            if not fits:
                return {"error": f"Pas assez de place : il faut {need / 1e9:.1f} Go, il reste {chk['free'] / 1e9:.1f} Go. "
                                 "Libère de la place, choisis un autre disque, ou supprime des modèles inutilisés "
                                 "(onglet Modèles)."}
            skipped = [w for w in what if w not in fits]
            note = (" Les modèles (" + f"{st['models_bytes'] / 1e9:.0f} Go" + ") restent où ils sont : pas assez de place."
                    if "models" in skipped else " Les données restent où elles sont : pas assez de place.")
            what = fits
            need = sum(cost[w] for w in what)
        self.job = {"status": "running", "started": time.time(), "done": 0, "total": max(need, 1), "current": "", "log": [],
                    "target": str(dest), "what": what}
        if note:
            self.job["log"].append(note.strip())
        threading.Thread(target=self._move, args=(dest, what), daemon=True).start()
        return {"result": "Déplacement lancé." + note, "what": what, "partial": bool(note)}

    def _copy_tree(self, src: Path, dst: Path, label: str):
        if not src.exists():
            return 0, 0
        # Même disque et destination libre : un renommage, instantané et sans place en plus
        if _same_drive(src, dst) and not (dst.exists() and any(dst.iterdir())):
            try:
                count = folder_size(src)[1]
                dst.parent.mkdir(parents=True, exist_ok=True)
                if dst.exists():
                    dst.rmdir()
                os.replace(src, dst)
                src.mkdir(parents=True, exist_ok=True)   # l'ancien emplacement reste valide (vide)
                self.job["current"] = f"{label} : déplacé"
                return count, folder_size(dst)[0]
            except OSError:
                pass   # verrouillé, droits… : on copie fichier par fichier
        files = size = 0
        for dirpath, _, names in os.walk(src):
            rel = Path(dirpath).relative_to(src)
            (dst / rel).mkdir(parents=True, exist_ok=True)
            for n in names:
                s, d = Path(dirpath) / n, dst / rel / n
                self.job["current"] = f"{label} : {rel / n}"
                try:
                    if d.exists() and d.stat().st_size == s.stat().st_size:
                        b = s.stat().st_size  # déjà copié (reprise après interruption)
                    else:
                        shutil.copy2(s, d)
                        b = d.stat().st_size
                except OSError as e:
                    self.job["log"].append(f"Copie impossible : {s} ({e})")
                    continue
                files += 1
                size += b
                self.job["done"] += b
        return files, size

    def _move(self, dest: Path, what: list[str]):
        choice = read_choice(self.root)
        old = []
        try:
            if "data" in what:
                cur = data_root(self.root)
                if cur.resolve() != dest.resolve():
                    for name, label in DATA_ITEMS:
                        src = cur / name
                        want_files = folder_size(src)[1]
                        got, _ = self._copy_tree(src, dest / name, label)
                        if got < want_files:
                            raise RuntimeError(f"{label} : {got} fichiers copiés sur {want_files}")
                        if src.exists():
                            old.append({"path": str(src), "label": label})
                    choice["data_dir"] = str(dest)
                    self.job["log"].append(f"Données copiées dans {dest}.")
            if "models" in what:
                src = models_dir()
                mdest = dest / "modeles"
                if src.resolve() != mdest.resolve():
                    if WINDOWS:   # Ollama garde ses fichiers ouverts : on l'arrête le temps du déplacement
                        for exe in ("ollama app.exe", "ollama.exe"):
                            subprocess.run(["taskkill", "/F", "/IM", exe], capture_output=True, creationflags=NO_WINDOW, timeout=30)
                        time.sleep(1.5)
                    want = folder_size(src)[1]
                    got, _ = self._copy_tree(src, mdest, "Modèles")
                    if got < want:
                        raise RuntimeError(f"Modèles : {got} fichiers copiés sur {want}")
                    self._set_ollama_models(mdest)
                    choice["models_dir"] = str(mdest)
                    if src.exists():
                        old.append({"path": str(src), "label": "Modèles (ancien emplacement)"})
                    self.job["log"].append("Modèles copiés ; Ollama les lit maintenant au nouvel endroit.")
            choice["old_copies"] = [c for c in choice.get("old_copies", []) if Path(c["path"]).exists()] + old
            storage_file(self.root).write_text(json.dumps(choice, ensure_ascii=False, indent=2), encoding="utf-8")
            self.job.update(status="done", current="", finished=time.time())
        except Exception as e:  # noqa: BLE001
            self.job.update(status="error", error=str(e), finished=time.time())

    def _set_ollama_models(self, path: Path):
        os.environ["OLLAMA_MODELS"] = str(path)
        if not WINDOWS:
            return
        subprocess.run(["setx", "OLLAMA_MODELS", str(path)], capture_output=True, creationflags=NO_WINDOW, timeout=30)
        # Ollama ne relit la variable qu'au démarrage : on le relance
        subprocess.run(["taskkill", "/F", "/IM", "ollama app.exe"], capture_output=True, creationflags=NO_WINDOW, timeout=30)
        subprocess.run(["taskkill", "/F", "/IM", "ollama.exe"], capture_output=True, creationflags=NO_WINDOW, timeout=30)
        time.sleep(2)
        tray = Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Ollama" / "ollama app.exe"
        env = dict(os.environ)
        if tray.exists():
            subprocess.Popen([str(tray)], env=env, creationflags=0x00000008)
        elif shutil.which("ollama"):
            subprocess.Popen(["ollama", "serve"], env=env, creationflags=NO_WINDOW | 0x00000008,
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def delete_old(self, path: str) -> str:
        choice = read_choice(self.root)
        known = {c["path"] for c in choice.get("old_copies", [])}
        if path not in known:
            return "Ce dossier n'est pas une ancienne copie connue : rien n'a été supprimé."
        p = Path(path)
        # Garde-fous : jamais l'emplacement actuel, jamais le dossier du code
        current = {str(data_root(self.root)), str(models_dir())}
        if str(p) in current or p.resolve() == self.root.resolve() or any(
                str(p.resolve()).startswith(str((data_root(self.root) / n).resolve())) for n, _ in DATA_ITEMS):
            return "Refusé : ce dossier est utilisé actuellement."
        shutil.rmtree(p, ignore_errors=True)
        choice["old_copies"] = [c for c in choice.get("old_copies", []) if c["path"] != path]
        storage_file(self.root).write_text(json.dumps(choice, ensure_ascii=False, indent=2), encoding="utf-8")
        return f"Ancienne copie supprimée : {path}"
