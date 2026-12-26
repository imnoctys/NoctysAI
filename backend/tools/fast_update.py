"""Mise à jour rapide, faite par le serveur lui-même (sans fenêtre noire ni arrêt de tout le reste).

Étapes (quelques secondes pour une mise à jour normale) :
 1. vérification du zip : c'est bien NoctysAI, le code Python modifié se compile ;
 2. plan : seuls les fichiers réellement différents sont touchés (comparaison octet par octet) ;
 3. bibliothèques : `pip install` SEULEMENT si requirements.txt change, et AVANT d'écrire le code
    (l'ancien serveur continue de tourner pendant ce temps) ;
 4. sauvegarde : uniquement les fichiers qui vont changer ou disparaître (+ la liste des nouveaux) ;
 5. écriture atomique de chaque fichier (fichier temporaire puis remplacement) ; une erreur = retour arrière immédiat ;
 6. redémarrage du serveur ; un petit « gardien » (outils/maj_garde.py, lancé à part) vérifie que la nouvelle
    version répond dans les 90 s, sinon il remet les anciens fichiers et relance l'ancienne version.

Ce qui n'est jamais touché : données (memory, conversations, workspace…), venv, réglages perso (.env, langages.json,
lancement.json), modèles. Ni Docker ni Chromium ne sont reconstruits ici : l'app le propose à part si besoin.
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import subprocess
import sys
import threading
import time
import zipfile
from pathlib import Path

KEEP = {"venv", ".venv", "logs", "memory", "conversations", "workspace", "plugins", "skills", "tasks", "_packages", "_backups",
        "_mises_a_jour", "sauvegardes", "voices", "stockage.json", "_changelog.md", ".git", "langages.json", "lancement.json",
        "installation.json", "config.local.yaml"}
CLEAN_DIRS = ("backend/", "static/", "outils/", "sandbox/", "vm_sandbox/", "legal/")
STEPS = [("verif", "Vérification"), ("plan", "Comparaison"), ("libs", "Bibliothèques"), ("sauvegarde", "Sauvegarde"),
         ("copie", "Nouveau code"), ("redemarrage", "Redémarrage")]

# fichiers de la racine qui n'existent plus (la racine n'est pas nettoyée toute seule : tu peux y avoir mis des choses)
RETIRED = ("Installer NoctysAI.bat", "install.bat", "Compagnon.bat")


def replace_file(tmp: Path, dest: Path) -> None:
    """Remplace un fichier, même NoctysAI.exe pendant qu'il tourne : Windows refuse d'écraser un programme ouvert, mais pas
    de le renommer. L'ancien (NoctysAI.ancien-*.exe) est supprimé à la prochaine mise à jour."""
    if dest.suffix.lower() == ".exe" and dest.exists():
        for old in dest.parent.glob(dest.stem + ".ancien-*.exe"):
            try:
                old.unlink()
            except OSError:
                pass
        try:
            os.replace(tmp, dest)
            return
        except PermissionError:
            os.replace(dest, dest.with_name(f"{dest.stem}.ancien-{time.strftime('%H%M%S')}.exe"))
    os.replace(tmp, dest)


def preserved(rel: str) -> bool:
    parts = rel.split("/")
    if parts[0] in KEEP or "__pycache__" in parts or parts[-1].endswith((".pyc", ".tmp-maj")):
        return True
    name = parts[-1]
    return (name.startswith(".env") and name != ".env.example") or name.endswith(".avant-maj")



class FastUpdater:
    def __init__(self, root: Path, python: str | None = None):
        self.root = Path(root)
        self.upd = self.root / "_mises_a_jour"
        self.python = python or sys.executable
        self.lock = threading.Lock()
        self.state = self._fresh()

    def _fresh(self) -> dict:
        return {"status": "idle", "step": "", "steps": [{"key": k, "label": l, "status": "pending", "detail": ""} for k, l in STEPS],
                "pct": 0, "label": "", "from": self.version(), "to": "", "log": [], "started": 0, "error": ""}

    def version(self) -> str:
        try:
            return (self.root / "VERSION").read_text(encoding="utf-8").strip()
        except OSError:
            return ""

    # ---------- suivi ----------
    def _step(self, key: str, status: str = "run", detail: str = ""):
        for s in self.state["steps"]:
            if s["key"] == key:
                s["status"], s["detail"] = status, detail
        if status == "run":
            self.state["step"] = key
        self._log(f"[{key}] {status} {detail}".strip())

    def _log(self, text: str):
        self.state["log"] = (self.state["log"] + [time.strftime("%H:%M:%S ") + text])[-200:]
        try:
            (self.root / "logs").mkdir(exist_ok=True)
            with open(self.root / "logs" / "mise_a_jour.log", "a", encoding="utf-8") as f:
                f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + text + "\n")
        except OSError:
            pass

    def busy(self) -> bool:
        return self.state["status"] in ("run",)

    # ---------- lancement ----------
    def start(self, zip_path: Path, restart) -> dict:
        with self.lock:
            if self.busy():
                return {"ok": False, "result": "Une mise à jour est déjà en cours."}
            self.state = self._fresh()
            self.state.update(status="run", started=time.time())
        try:
            (self.root / "logs").mkdir(exist_ok=True)
            (self.root / "logs" / "mise_a_jour.log").write_text(
                time.strftime("%Y-%m-%d %H:%M:%S ") + f"Mise à jour rapide depuis {zip_path}\n", encoding="utf-8")
        except OSError:
            pass
        threading.Thread(target=self._run, args=(Path(zip_path), restart), daemon=True).start()
        return {"ok": True, "result": "Mise à jour lancée."}

    def _fail(self, msg: str):
        st = self.state["step"]
        if st:
            self._step(st, "fail", msg)
        self.state.update(status="erreur", error=msg)

    def _run(self, zp: Path, restart):
        try:
            self._run_inner(zp, restart)
        except Exception as e:  # noqa: BLE001
            import traceback
            self._log(traceback.format_exc())
            self._fail(f"erreur inattendue : {e}")

    def rollback(self, backup: Path, restart) -> dict:
        """Remet la version d'avant, puis redémarre. Une sauvegarde ne contient que les fichiers changés par SA mise à jour : on défait donc
        les mises à jour une par une, de la plus récente à celle qui est demandée."""
        if self.busy():
            return {"error": "Une mise à jour est en cours."}
        now, at = self.version(), backup.stat().st_mtime
        chain = sorted((f for f in self.upd.glob("avant-*.zip") if f.stat().st_mtime >= at), key=lambda f: f.stat().st_mtime, reverse=True)
        try:
            for f in chain:      # toutes lisibles, avant de toucher à quoi que ce soit
                with zipfile.ZipFile(f) as z:
                    if z.testzip():
                        return {"error": f"Sauvegarde abîmée ({f.name}) : rien n'a été changé."}
            n = sum(restore(self.root, f) for f in chain)
        except (OSError, zipfile.BadZipFile) as e:
            return {"error": f"Retour en arrière impossible : {e}"}
        self._log(f"retour en arrière demandé : {now} → {self.version()}, {n} fichier(s) remis depuis {', '.join(f.name for f in chain)}")
        (self.upd / "derniere.json").write_text(json.dumps({"version": self.version(), "from": now, "date": time.time(), "written": n, "removed": 0, "mode": "retour"},
                                                           ensure_ascii=False, indent=2), encoding="utf-8")
        restart()
        return {"result": f"NoctysAI {self.version()} est remise ({n} fichiers). Redémarrage…"}

    def _run_inner(self, zp: Path, restart):
        # 1. vérification
        self._step("verif")
        try:
            z = zipfile.ZipFile(zp)
        except (OSError, zipfile.BadZipFile):
            return self._fail("ce fichier n'est pas un zip valide (téléchargement incomplet ?)")
        names = z.namelist()
        mains = [n for n in names if n.endswith("backend/main.py")]
        if not mains:
            return self._fail("ce zip ne contient pas NoctysAI")
        prefix = min(mains, key=len)[: -len("backend/main.py")]
        try:
            new_v = z.read(prefix + "VERSION").decode().strip()
        except KeyError:
            new_v = "sans numéro"
        self.state["to"] = new_v
        bad = z.testzip()
        if bad:
            return self._fail(f"zip abîmé ({bad}) : retélécharge-le")
        self._step("verif", "ok", f"{self.version() or '?'} → {new_v}")

        # 2. plan : seulement ce qui change
        self._step("plan")
        entries = []
        for n in names:
            if n.endswith("/") or not n.startswith(prefix):
                continue
            rel = n[len(prefix):]
            if rel and not preserved(rel):
                entries.append((n, rel))
        changed, new_files = [], []
        for i, (n, rel) in enumerate(entries):
            dest = self.root / rel
            data = z.read(n)
            if not dest.exists():
                new_files.append(rel)
                changed.append((n, rel))
            elif dest.stat().st_size != len(data) or dest.read_bytes() != data:
                changed.append((n, rel))
            if i % 40 == 0:
                self.state.update(pct=int(i * 100 / max(1, len(entries))), label=f"Comparaison : {rel}")
        incoming = {rel for _, rel in entries}
        removed = [r for r in RETIRED if (self.root / r).is_file() and r not in incoming]
        for d in CLEAN_DIRS:
            base = self.root / d
            if base.is_dir():
                for f in base.rglob("*"):
                    if f.is_file():
                        rel = f.relative_to(self.root).as_posix()
                        if not preserved(rel) and rel not in incoming:
                            removed.append(rel)
        for n, rel in changed:   # le code Python modifié doit au moins se compiler
            if rel.endswith(".py"):
                try:
                    compile(z.read(n).decode("utf-8", "replace"), rel, "exec")
                except SyntaxError as e:
                    return self._fail(f"version cassée, non installée : erreur dans {rel} ligne {e.lineno}")
        self._step("plan", "ok", f"{len(changed)} fichier(s) à écrire, {len(removed)} à retirer, {len(entries) - len(changed)} identique(s)")

        # 3. bibliothèques : seulement si requirements.txt change, avant d'écrire le code
        self._step("libs")
        req_rel = "requirements.txt"
        if any(rel == req_rel for _, rel in changed):
            tmp = self.upd / "requirements.nouveau.txt"
            self.upd.mkdir(parents=True, exist_ok=True)
            tmp.write_bytes(z.read(prefix + req_rel))
            vpy = self.root / ("venv/Scripts/python.exe" if os.name == "nt" else "venv/bin/python")
            py = str(vpy) if vpy.exists() else self.python
            self.state["label"] = "Installation des nouvelles bibliothèques…"
            try:
                try:
                    from tools import py_components as pc
                except ImportError:
                    import importlib
                    pc = importlib.import_module("backend.tools.py_components")

                def on(line):
                    self.state["label"] = line[:140]
                    if line.startswith(("Collecting", "Successfully", "ERROR", "error", "Installed", "Resolved", "Prepared")):
                        self._log(line[:300])
                code, engine = pc.fast_install(Path(py), ["-r", str(tmp)], on)
                self._log(f"bibliothèques installées avec {engine} (code {code})")
            except Exception as e:  # noqa: BLE001
                code = 1
                self._log(f"installation des bibliothèques : {e}")
            if code != 0:
                return self._fail("les nouvelles bibliothèques n'ont pas pu s'installer : rien n'a été modifié. Détail dans logs/mise_a_jour.log")
            self._step("libs", "ok", "nouvelles bibliothèques installées")
        else:
            self._step("libs", "skip", "inchangées : rien à installer")

        # 4. sauvegarde de ce qui va changer
        self._step("sauvegarde")
        self.upd.mkdir(parents=True, exist_ok=True)
        old_v = self.version() or "ancienne"
        backup = self.upd / f"avant-{old_v}-{time.strftime('%Y%m%d-%H%M%S')}.zip"
        touched = [rel for _, rel in changed if rel not in new_files] + removed
        with zipfile.ZipFile(backup, "w", zipfile.ZIP_DEFLATED) as bz:
            for rel in touched:
                p = self.root / rel
                if p.is_file():
                    bz.write(p, rel)
            bz.writestr("_nouveaux_fichiers.json", json.dumps(new_files))
            bz.writestr("_version.txt", old_v)
        for f in sorted(self.upd.glob("avant-*.zip"), key=lambda f: f.stat().st_mtime)[:-5]:
            f.unlink(missing_ok=True)
        self._step("sauvegarde", "ok", f"{len(touched)} fichier(s) dans _mises_a_jour/{backup.name}")

        # 5. écriture
        self._step("copie")
        done: list[str] = []
        try:
            for i, (n, rel) in enumerate(changed):
                dest = self.root / rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                tmp = dest.with_name(dest.name + ".tmp-maj")
                tmp.write_bytes(z.read(n))
                for attempt in range(5):   # fichier ouvert un instant par l'antivirus ou l'indexation
                    try:
                        replace_file(tmp, dest)
                        break
                    except PermissionError:
                        if attempt == 4:
                            raise
                        time.sleep(0.4)
                done.append(rel)
                if i % 10 == 0:
                    self.state.update(pct=int(i * 100 / max(1, len(changed))), label=f"Écriture : {rel}")
            for rel in removed:
                try:
                    (self.root / rel).unlink()
                except OSError:
                    pass
        except Exception as e:  # noqa: BLE001
            self._log(f"échec d'écriture : {e} : retour arrière")
            restore(self.root, backup)
            return self._fail(f"impossible d'écrire un fichier ({e}) : l'ancienne version a été remise, rien n'est cassé")
        (self.upd / "derniere.json").write_text(json.dumps({
            "version": new_v, "from": old_v, "date": time.time(), "written": len(changed), "removed": len(removed),
            "unchanged": len(entries) - len(changed), "backup": backup.name, "mode": "rapide",
            "seconds": round(time.time() - self.state["started"], 1)}, ensure_ascii=False, indent=2), encoding="utf-8")
        self._step("copie", "ok", f"{len(changed)} fichier(s) écrit(s), {len(removed)} retiré(s)")

        # 6. redémarrage surveillé
        self._step("redemarrage")
        self.state.update(pct=100, label="Redémarrage du serveur…")
        guard = self.root / "outils" / "maj_garde.py"
        if guard.exists():
            flags = (0x00000200 | 0x08000000) if os.name == "nt" else 0
            try:
                subprocess.Popen([self.python, str(guard), "--version", new_v, "--backup", str(backup), "--pid", str(os.getpid())],
                                 cwd=str(self.root), creationflags=flags, close_fds=True,
                                 start_new_session=os.name != "nt")
            except Exception as e:  # noqa: BLE001
                self._log(f"gardien non lancé : {e}")
        self.state.update(status="redemarrage")
        self._step("redemarrage", "run", f"passage à la {new_v}")
        restart()


def restore(root: Path, backup: Path) -> int:
    """Remet les fichiers sauvegardés et retire ceux que la mise à jour avait ajoutés."""
    n = 0
    with zipfile.ZipFile(backup) as bz:
        new_files = []
        try:
            new_files = json.loads(bz.read("_nouveaux_fichiers.json").decode())
        except KeyError:
            pass
        for name in bz.namelist():
            if name.startswith("_") and name.endswith((".json", ".txt")) and "/" not in name:
                continue
            dest = root / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            tmp = dest.with_name(dest.name + ".tmp-maj")
            tmp.write_bytes(bz.read(name))
            replace_file(tmp, dest)
            n += 1
        for rel in new_files:
            try:
                (root / rel).unlink()
            except OSError:
                pass
    return n
