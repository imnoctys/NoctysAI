# -*- coding: utf-8 -*-
"""Mise à jour de NoctysAI sans tout retélécharger (lancée par mettre_a_jour.bat ou depuis l'interface).

    mettre_a_jour.bat                      prend le zip le plus récent (Téléchargements, Bureau, dossier parent)
    mettre_a_jour.bat "C:\\...\\NoctysAI.zip"
    mettre_a_jour.bat --github             dernière version publiée sur GitHub (dépôt réglé dans l'interface)

Ce qui est remplacé : le code seulement. Jamais touchés : tes données (mémoire, conversations, workspace,
plugins, skills, tâches), l'environnement Python, les modèles, stockage.json.
Ce qui est réinstallé : seulement ce qui a changé (bibliothèques Python, Chromium,
images Docker). Le code actuel est sauvegardé avant (_mises_a_jour/), pour pouvoir revenir en arrière.
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(ROOT / "backend"))
import installateur as I  # noqa: E402  (écran plein écran, étapes, pip et npm avec vraie progression)

UPD = ROOT / "_mises_a_jour"
I.LOG_PATH = ROOT / "logs" / "mise_a_jour.log"
I.WORDS.update({
    "subtitle": "Mise à jour : seul le code change. Tes données et tes modèles restent en place.",
    "done_title": "Mise à jour terminée.",
    "done_msg": "Ton IA est à jour. Rien n'a été retéléchargé inutilement.",
    "fail_title": "La mise à jour n'est pas allée au bout.",
    "fail_msg": "Ton ancien code est sauvegardé dans _mises_a_jour : relance la mise à jour, ou restaure-le.",
    "hint": "Ctrl+C pour interrompre. Le code actuel est sauvegardé avant d'être remplacé.",
    "window": "Mise à jour de NoctysAI",
    "recap_ok": "NoctysAI : mise à jour terminée",
    "recap_fail": "NoctysAI : mise à jour incomplète",
})

# Jamais remplacés ni supprimés
KEEP = {"venv", "logs", "memory", "conversations", "workspace", "plugins", "skills", "tasks", "_packages", "_backups",
        "_mises_a_jour", "stockage.json", "_changelog.md", ".git", "langages.json", "lancement.json"}
# Dossiers dont les fichiers disparus de la nouvelle version sont supprimés
CLEAN_DIRS = ("backend/", "static/", "outils/", "sandbox/", "vm_sandbox/")

RETIRED = ("Installer NoctysAI.bat", "install.bat", "Compagnon.bat")      # remplacés par NoctysAI.exe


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
    if parts[0] in KEEP or "__pycache__" in parts:
        return True
    name = parts[-1]
    return (name.startswith(".env") and name != ".env.example") or name.endswith(".avant-maj")


def sha(path: Path) -> str:
    h = hashlib.sha256()
    if path.is_file():
        h.update(path.read_bytes())
    elif path.is_dir():
        for f in sorted(p for p in path.rglob("*") if p.is_file() and "__pycache__" not in p.parts):
            h.update(f.relative_to(path).as_posix().encode())
            h.update(f.read_bytes())
    return h.hexdigest()


def version_of(root: Path) -> str:
    try:
        return (root / "VERSION").read_text(encoding="utf-8").strip()
    except OSError:
        return "ancienne version"


def code_files(root: Path) -> set:
    out = set()
    for f in root.rglob("*"):
        if f.is_file():
            rel = f.relative_to(root).as_posix()
            if not preserved(rel):
                out.add(rel)
    return out


class Updater:
    def __init__(self, state, args):
        self.s = state
        self.args = args
        self.inst = I.Installer(state)
        self.inst.pip_raw = False
        self.inst.env_ok = I.venv_python().exists()
        self.zip_path = None
        self.prefix = None      # dossier de tête dans le zip ; "" pour une sauvegarde (avant-….zip), dont les fichiers sont à la racine
        self.new_version = ""
        self.was_running = False
        self.backup = None
        self.changed = {}

    # ---------- 1. trouver la nouvelle version ----------
    def step_source(self):
        s = self.s
        s.begin("source")
        explicit = [a for a in self.args if not a.startswith("--")]
        if explicit:
            p = Path(explicit[0].strip('"'))
            if not p.exists():
                return s.end("fail", f"Fichier introuvable : {p}")
            self.zip_path = p
            return s.end("ok", p.name)
        cfg = {}
        try:
            cfg = json.loads((UPD / "source.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            pass
        if "--github" in self.args or (cfg.get("github") and "--local" not in self.args):
            if cfg.get("github"):
                return self._download_github(cfg["github"])
            if "--github" in self.args:
                return s.end("fail", "Aucun dépôt GitHub réglé (Réglages → Mises à jour)")
        s.say("Recherche du zip le plus récent…")
        places = [Path.home() / "Downloads", Path.home() / "Téléchargements", Path.home() / "Desktop",
                  Path.home() / "Bureau", ROOT.parent, UPD]
        found = []
        for d in places:
            if d.is_dir():
                found += [f for f in d.glob("*.zip") if any(k in f.name.lower() for k in ("noctys", "agent")) and f.stat().st_size > 50_000]
        if not found:
            return s.end("fail", "Aucun zip trouvé : glisse le zip sur mettre_a_jour.bat, ou passe par Réglages → Mises à jour")
        self.zip_path = max(found, key=lambda f: f.stat().st_mtime)
        s.progress(frac=1.0)
        s.end("ok", f"{self.zip_path.name} ({time.strftime('%d/%m %H:%M', time.localtime(self.zip_path.stat().st_mtime))})")

    def _download_github(self, repo: str):
        s = self.s
        s.say(f"Dernière version publiée sur github.com/{repo}…")
        try:
            req = urllib.request.Request(f"https://api.github.com/repos/{repo}/releases/latest",
                                         headers={"Accept": "application/vnd.github+json", "User-Agent": "agent-ia"})
            with urllib.request.urlopen(req, timeout=20) as r:
                rel = json.loads(r.read().decode())
            assets = [a for a in rel.get("assets", []) if a["name"].endswith(".zip")]
            url = assets[0]["browser_download_url"] if assets else rel["zipball_url"]
            total = assets[0]["size"] if assets else 0
            UPD.mkdir(parents=True, exist_ok=True)
            dest = UPD / f"github-{rel.get('tag_name', 'derniere')}.zip"
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "agent-ia"}), timeout=60) as r, \
                    open(dest, "wb") as f:
                total = total or int(r.headers.get("Content-Length") or 0)
                done = 0
                while True:
                    chunk = r.read(1 << 16)
                    if not chunk:
                        break
                    f.write(chunk)
                    done += len(chunk)
                    s.progress(frac=done / total if total else None, bytes_done=done, bytes_total=total or None,
                               label=f"Téléchargement de {rel.get('tag_name', 'la dernière version')}")
            self.zip_path = dest
            s.end("ok", f"{rel.get('tag_name', '')} téléchargée depuis GitHub")
        except Exception as e:  # noqa: BLE001
            s.end("fail", f"GitHub injoignable ou dépôt introuvable : {e}")

    # ---------- 2. vérifier le zip ----------
    def step_verif(self):
        s = self.s
        s.begin("verif")
        if not self.zip_path:
            return s.end("skip", "pas de nouvelle version")
        try:
            z = zipfile.ZipFile(self.zip_path)
        except zipfile.BadZipFile:
            return s.end("fail", "ce fichier n'est pas un zip valide")
        names = z.namelist()
        mains = [n for n in names if n.endswith("backend/main.py")]
        if not mains:
            return s.end("fail", "ce zip ne contient pas NoctysAI (backend/main.py manquant)")
        if "_nouveaux_fichiers.json" in names:      # seulement les fichiers changés par une mise à jour : l'installer comme une version effacerait le reste
            return s.end("fail", "c'est une sauvegarde partielle : passe par Réglages → Mises à jour → Revenir en arrière")
        self.prefix = min(mains, key=len)[: -len("backend/main.py")]
        try:
            self.new_version = z.read(self.prefix + "VERSION").decode().strip()
        except KeyError:
            self.new_version = "sans numéro"
        bad = z.testzip()
        if bad:
            return s.end("fail", f"zip abîmé ({bad}) : retélécharge-le")
        # Le nouveau code Python doit au moins se lire : une version cassée n'est jamais installée
        pys = [n for n in names if n.startswith(self.prefix) and n.endswith(".py") and "/node_modules/" not in n]
        for i, n in enumerate(pys):
            try:
                compile(z.read(n).decode("utf-8", "replace"), n, "exec")
            except SyntaxError as e:
                return s.end("fail", f"version cassée, non installée : erreur dans {n[len(self.prefix):]} ligne {e.lineno}")
            if i % 25 == 0:
                s.progress(frac=i / max(1, len(pys)), label=f"Vérification du code : {n[len(self.prefix):]}")
        s.progress(frac=1.0)
        s.end("ok", f"{version_of(ROOT)} → {self.new_version}")

    # ---------- 3. arrêter l'IA ----------
    def step_arret(self):
        s = self.s
        s.begin("arret")
        def up():
            try:
                with I._HTTP.open("http://127.0.0.1:8787/status", timeout=2):
                    return True
            except Exception:
                return False
        self.was_running = up() or "--relancer" in self.args
        if not up():
            s.progress(frac=1.0)
            return s.end("skip", "l'IA n'était pas lancée")
        s.wait("Arrêt propre de l'IA (le modèle et Docker restent prêts)…")
        if I.IS_WIN and (ROOT / "outils" / "arret.ps1").exists():
            I.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ROOT / "outils" / "arret.ps1",
                   "-KeepOllama", "-KeepDocker", "-NoPause"], s.line)
        else:
            try:
                req = urllib.request.Request("http://127.0.0.1:8787/system/shutdown", data=b'{"skip_script": true}',
                                             headers={"Content-Type": "application/json"})
                I._HTTP.open(req, timeout=20).read()
            except Exception:
                pass
        for _ in range(20):
            if not up():
                break
            time.sleep(1)
        s.end("ok" if not up() else "warn", "arrêtée" if not up() else "toujours en marche : certains fichiers pourront être bloqués")

    # ---------- 4. sauvegarder le code actuel ----------
    def step_sauvegarde(self):
        s = self.s
        s.begin("sauvegarde")
        if self.prefix is None:
            return s.end("skip", "")
        UPD.mkdir(parents=True, exist_ok=True)
        files = sorted(code_files(ROOT))
        self.backup = UPD / f"avant-{version_of(ROOT).replace(' ', '-')}-{time.strftime('%Y%m%d-%H%M%S')}.zip"
        with zipfile.ZipFile(self.backup, "w", zipfile.ZIP_DEFLATED) as z:
            for i, rel in enumerate(files):
                z.write(ROOT / rel, rel)
                if i % 20 == 0:
                    s.progress(frac=i / max(1, len(files)), items_done=i, items_total=len(files), items_name="fichiers",
                               label=f"Sauvegarde : {rel}")
        olds = sorted(UPD.glob("avant-*.zip"), key=lambda f: f.stat().st_mtime)
        for f in olds[:-3]:  # on garde les 3 dernières sauvegardes
            f.unlink(missing_ok=True)
        s.progress(frac=1.0)
        s.end("ok", f"{len(files)} fichiers dans _mises_a_jour/{self.backup.name}")

    # ---------- retrait de Kallen (bot Discord, retiré du projet) ----------
    def step_retrait(self):
        s = self.s
        s.begin("retrait")
        kdir = ROOT / "kallen"
        if not kdir.exists():
            return s.end("skip", "rien à retirer")
        if I.IS_WIN:
            # Arrête le bot s'il tourne encore (processus node lancé depuis ce dossier)
            ps = ("Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*"
                  + str(kdir).replace("'", "''") + "*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }")
            subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, timeout=60)
        kept = ""
        env = kdir / ".env"
        if env.exists():
            dest = ROOT / "_mises_a_jour" / "kallen.env.sauvegarde"
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(env, dest)
            kept = " ; son .env est gardé dans _mises_a_jour\\kallen.env.sauvegarde"
        shutil.rmtree(kdir, ignore_errors=True)
        try:
            sys.path.insert(0, str(ROOT / "backend"))
            from storage import data_root
            (data_root(ROOT) / "memory" / "kallen.json").unlink(missing_ok=True)
        except Exception:
            pass
        s.end("ok", "dossier kallen retiré" + kept + " (sa base dans %LOCALAPPDATA%\\KallenBot n'est pas touchée)")

    # ---------- 5. remplacer le code ----------
    def step_code(self):
        s = self.s
        s.begin("code")
        if self.prefix is None:
            return s.end("skip", "")
        before = {k: sha(ROOT / k) for k in ("requirements.txt", "sandbox", "vm_sandbox")}
        old_files = code_files(ROOT)
        z = zipfile.ZipFile(self.zip_path)
        entries = [(n, n[len(self.prefix):]) for n in z.namelist() if n.startswith(self.prefix) and not n.endswith("/")]
        entries = [(n, rel) for n, rel in entries if rel and not preserved(rel)]
        new_files = {rel for _, rel in entries}
        written = same = 0
        for i, (name, rel) in enumerate(entries):
            data = z.read(name)
            dest = ROOT / rel
            if dest.exists() and dest.read_bytes() == data:
                same += 1
            else:
                if rel == "config.yaml" and dest.exists():
                    shutil.copyfile(dest, ROOT / "config.yaml.avant-maj")
                dest.parent.mkdir(parents=True, exist_ok=True)
                tmp = dest.with_name(dest.name + ".tmp-maj")
                tmp.write_bytes(data)
                replace_file(tmp, dest)
                written += 1
            if i % 10 == 0:
                s.progress(frac=i / max(1, len(entries)), items_done=i, items_total=len(entries), items_name="fichiers",
                           label=f"Mise à jour : {rel}")
        removed = 0
        for rel in sorted(old_files - new_files):
            if rel.startswith(CLEAN_DIRS) or rel in RETIRED:
                try:
                    (ROOT / rel).unlink()
                    removed += 1
                except OSError:
                    pass
        after = {k: sha(ROOT / k) for k in before}
        self.changed = {k: before[k] != after[k] for k in before}
        UPD.mkdir(parents=True, exist_ok=True)
        (UPD / "derniere.json").write_text(json.dumps({
            "version": self.new_version, "date": time.time(), "written": written, "unchanged": same,
            "removed": removed, "changed": self.changed, "backup": self.backup.name if self.backup else ""},
            ensure_ascii=False, indent=2), encoding="utf-8")
        s.progress(frac=1.0)
        s.end("ok", f"{written} fichiers mis à jour, {same} identiques, {removed} retirés")

    # ---------- 6 à 9 : seulement ce qui a changé ----------
    def step_libs(self):
        mark = ROOT / "venv" / ".agent-requirements.sha256"
        cur = sha(ROOT / "requirements.txt")
        try:
            known = mark.read_text().strip()
        except OSError:
            known = ""
        if known == cur and self.inst.env_ok:
            self.s.begin("libs")
            self.s.progress(frac=1.0)
            return self.s.end("skip", "inchangées : rien à installer")
        self.pw_before = self._playwright_version()
        self.inst.step_libs()
        if self.inst.env_ok:
            mark.parent.mkdir(parents=True, exist_ok=True)
            mark.write_text(cur)

    def _playwright_version(self) -> str:
        code, out = I.capture([I.venv_python(), "-c", "import importlib.metadata as m; print(m.version('playwright'))"])
        return out.strip() if code == 0 else ""

    def step_chromium(self):
        before = getattr(self, "pw_before", None)
        if before is not None and before == self._playwright_version():
            self.s.begin("chromium")
            self.s.progress(frac=1.0)
            return self.s.end("skip", "Playwright inchangé : Chromium déjà à jour")
        if before is None:
            self.s.begin("chromium")
            self.s.progress(frac=1.0)
            return self.s.end("skip", "bibliothèques inchangées : Chromium déjà à jour")
        self.inst.step_chromium()

    def step_images(self):
        s = self.s
        s.begin("images")
        from tools.docker_doctor import IMAGES, built_hashes, save_built_hash, context_hash  # noqa: E402
        known = built_hashes(ROOT)
        todo = []
        for tag, ctx, label in IMAGES:
            current = context_hash(ROOT / ctx)
            if tag in known:
                if known[tag] != current:
                    todo.append((tag, ctx, label))
            elif self.changed.get(ctx):
                todo.append((tag, ctx, label))
            else:
                # Installation d'avant les empreintes, dossier inchangé : l'image existante est à jour
                save_built_hash(ROOT, tag, current)
        if not todo:
            s.progress(frac=1.0)
            return s.end("skip", "inchangées : rien à reconstruire")
        s.progress(frac=1.0)      # outils/app.py voit que l'empreinte a changé et reconstruit en arrière-plan
        s.end("skip", ", ".join(l for _, _, l in todo) + " : reconstruction en arrière-plan à l'ouverture")

    def step_fin(self):
        s = self.s
        s.begin("fin")
        s.progress(frac=1.0)
        s.end("ok", f"version {version_of(ROOT)}")

    def run_all(self):
        self.step_source()
        if self.s.critical:
            return
        self.step_verif()
        if self.s.critical:
            return
        self.step_arret()
        self.step_sauvegarde()
        self.step_code()
        if self.s.critical:
            return
        self.step_libs()
        self.step_retrait()
        self.step_chromium()
        self.step_images()
        self.step_fin()


def _port() -> int:
    try:
        import re as _re
        m = _re.search(r"^\s*port:\s*(\d+)", (ROOT / "config.yaml").read_text(encoding="utf-8"), _re.M)
        return int(m.group(1)) if m else 8787
    except Exception:
        return 8787


def health_or_rollback(up, timeout: int = 150) -> bool:
    """Après la relance : la nouvelle version doit répondre. Sinon on remet l'ancienne (sauvegarde faite juste avant)
    et on la relance : une mise à jour ratée ne laisse jamais l'IA en panne."""
    url = f"http://127.0.0.1:{_port()}/health"
    print("  Vérification que la nouvelle version démarre bien…")
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            with urllib.request.urlopen(url, timeout=3) as r:
                h = json.loads(r.read().decode() or "{}")
                # « running » = version chargée en mémoire (sinon un ancien serveur resté allumé passerait pour la nouvelle)
                ver = h.get("running") or h.get("version") or ""
                if r.status == 200 and (ver == up.new_version or up.new_version == "sans numéro"):
                    print("  ✓ La nouvelle version fonctionne.\n")
                    return True
        except Exception:
            pass
        time.sleep(3)
    print("  ✗ La nouvelle version ne démarre pas : retour automatique à la version précédente…")
    I.log(f"Échec du démarrage de {up.new_version} : restauration de {up.backup.name}")
    try:
        import subprocess
        with zipfile.ZipFile(up.backup) as z:
            for n in z.namelist():
                dest = ROOT / n
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(z.read(n))
        rec = UPD / "derniere.json"
        try:
            d = json.loads(rec.read_text(encoding="utf-8"))
        except Exception:
            d = {}
        d.update({"rollback": True, "rollback_reason": f"la version {up.new_version} ne démarrait pas", "rollback_date": time.time()})
        rec.write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")
        subprocess.Popen(["wscript.exe", str(ROOT / "NoctysAI.vbs")], creationflags=0x00000008)
        print("  ✓ Ancienne version remise et relancée. Le détail est dans logs/mise_a_jour.log.\n")
    except Exception as e:  # noqa: BLE001
        print(f"  Restauration impossible ({e}) : lance mettre_a_jour.bat avec {up.backup}\n")
    return False


def main():
    args = sys.argv[1:]
    I.LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    I.LOG_PATH.write_text(f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] Mise à jour dans {ROOT}\n", encoding="utf-8")
    os.chdir(ROOT)
    steps = [
        I.Step("source", "Nouvelle version", "Zip téléchargé ou version publiée sur GitHub", 4, critical=True),
        I.Step("verif", "Vérification", "Le zip est complet et c'est bien NoctysAI", 2, critical=True),
        I.Step("arret", "Arrêt de l'IA", "Le modèle et Docker restent prêts", 4),
        I.Step("sauvegarde", "Sauvegarde du code actuel", "Pour pouvoir revenir en arrière", 6),
        I.Step("code", "Nouveau code", "Seuls les fichiers modifiés sont écrits", 10, critical=True),
        I.Step("libs", "Bibliothèques Python", "Seulement si requirements.txt a changé", 30),
        I.Step("retrait", "Retrait de Kallen", "Le bot Discord ne fait plus partie de l'IA ; son .env est mis de côté", 3),
        I.Step("chromium", "Navigateur automatisé", "Seulement si Playwright a changé", 10),
        I.Step("images", "Sandbox et bureau virtuel", "Seulement si leurs fichiers ont changé", 40),
        I.Step("fin", "Terminé", "", 1),
    ]
    state = I.State(steps)
    term = I.Terminal()
    ui = I.LiveUI(state, term) if term.ok else I.PlainUI(state)
    up = Updater(state, args)
    interrupted = False
    ui.start()
    try:
        up.run_all()
    except KeyboardInterrupt:
        interrupted = True
        state.critical = True
        if state.step and state.step.status == "run":
            state.end("fail", "interrompu")
    except Exception as exc:  # noqa: BLE001
        import traceback
        I.log(traceback.format_exc())
        if state.step and state.step.status == "run":
            state.end("fail", f"erreur inattendue : {exc}")
        state.critical = True
    for st in state.steps:  # étapes jamais commencées (arrêt avant la fin)
        if st.status == "pending":
            st.status, st.detail = "skip", "non lancée"
    state.finished_at = time.time()
    launch = False
    if not interrupted:
        ui.finish()
        if isinstance(ui, I.LiveUI):
            launch = I.read_key() == "enter" and not state.critical
        else:
            launch = up.was_running and not state.critical
    ui.close()
    I.recap(state, term.ok, interrupted)
    if (launch or ("--relancer" in args and not state.critical)) and I.IS_WIN:
        import subprocess
        subprocess.Popen(["wscript.exe", str(ROOT / "NoctysAI.vbs")], creationflags=0x00000008)
        print("  Lancement de l'IA…\n")
        if up.backup and up.prefix is not None and "--sans-controle" not in args:
            health_or_rollback(up)
    return 2 if interrupted else (1 if state.critical else 0)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.stdout.write("\x1b[0m\x1b[?25h\x1b[?1049l\n  Mise à jour interrompue.\n")
        sys.exit(2)
