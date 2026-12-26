"""Composants Python optionnels de NoctysAI, et installation rapide avec uv.

Le cœur (requirements.txt) est petit : il suffit pour discuter, chercher sur le web, lire des PDF, la mémoire,
le coffre, le téléphone. Le reste s'installe seulement si on veut la fonction qui va avec, en un clic.

Vitesse : uv (github.com/astral-sh/uv, licence MIT/Apache) télécharge les paquets en parallèle et les installe
10 à 50 fois plus vite que pip. S'il manque, on l'ajoute dans l'environnement de NoctysAI (un seul fichier
d'environ 18 Mo). Si uv échoue (proxy, antivirus…), on repasse automatiquement par pip.

Utilisé par le serveur (page Réglages → Composants) et par l'installateur (outils/installateur.py, setup_gui.py).
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

NO_WINDOW = 0x08000000 if os.name == "nt" else 0

# clé : (nom, à quoi ça sert, paquets pip, module à importer pour vérifier, taille approx. en Mo, coché par défaut dans le setup)
COMPONENTS: dict[str, dict] = {
    "fenetre": {"label": "Fenêtre d'application", "desc": "Vraie fenêtre NoctysAI, icône près de l'horloge, raccourci Ctrl+Alt+N.",
                "pkgs": ["pywebview>=5.0", "pystray>=0.19"], "check": "webview", "mb": 8, "default": True, "windows_only": True, "core": True},
    "documents": {"label": "Documents Word", "desc": "Lire les .docx dans la Bibliothèque et exporter les conversations en Word.",
                  "pkgs": ["python-docx>=1.1"], "check": "docx", "mb": 1, "default": True},
    "voix": {"label": "Voix", "desc": "Voix neuronales gratuites (edge-tts), écoute et reconnaissance de ta voix.",
             "pkgs": ["edge-tts>=7.0", "numpy>=1.24"], "check": "edge_tts", "mb": 16, "default": True},
    "navigateur": {"label": "Navigateur de l'IA", "desc": "L'IA ouvre des pages, clique et lit les sites modernes (Playwright + Chromium sans fenêtre, téléchargé en arrière-plan).",
                   "pkgs": ["playwright>=1.49"], "check": "playwright", "mb": 140, "default": False, "after": "chromium"},
    "code": {"label": "Code et machine virtuelle", "desc": "Exécuter du code dans Docker, la VM Linux, Git pour les projets.",
             "pkgs": ["docker>=7.1", "gitpython>=3.1.43"], "check": "docker", "mb": 3, "default": False},
    "agent_web": {"label": "Agent web avancé", "desc": "browser-use : l'IA enchaîne plusieurs étapes sur un site toute seule.",
                  "pkgs": ["browser-use==1.0.8"], "check": "browser_use", "mb": 60, "default": False, "needs": ["navigateur"]},
    "video": {"label": "Studio vidéo", "desc": "Moteur de montage FFmpeg pour fabriquer des vidéos sous-titrées.",
              "pkgs": ["imageio-ffmpeg>=0.5"], "check": "imageio_ffmpeg", "mb": 30, "default": False},
}

# nom du module Python manquant → composant (pour expliquer une erreur « No module named … »)
MODULE_TO_COMPONENT = {"webview": "fenetre", "pystray": "fenetre", "docx": "documents", "edge_tts": "voix", "numpy": "voix",
                       "playwright": "navigateur", "docker": "code", "git": "code", "browser_use": "agent_web",
                       "imageio_ffmpeg": "video"}


def missing_hint(text: str) -> str:
    """« No module named 'docx' » → phrase claire qui dit quel composant installer (ou "" si ça ne correspond pas)."""
    m = re.search(r"No module named '?([\w]+)", str(text or ""))
    key = MODULE_TO_COMPONENT.get(m.group(1)) if m else None
    if not key:
        return ""
    c = COMPONENTS[key]
    return (f"COMPOSANT MANQUANT : « {c['label']} » n'est pas installé ({c['desc']}). "
            f"Il s'installe en un clic dans Réglages → Composants (environ {c['mb']} Mo).")


def missing_key(text: str) -> str:
    m = re.search(r"No module named '?([\w]+)", str(text or ""))
    return MODULE_TO_COMPONENT.get(m.group(1), "") if m else ""


def venv_python(root: Path) -> Path:
    for p in (root / "venv" / "Scripts" / "python.exe", root / "venv" / "bin" / "python"):
        if p.exists():
            return p
    return Path(sys.executable)


def is_installed(py: Path, key: str) -> bool:
    mod = COMPONENTS[key]["check"]
    if str(py) == sys.executable:
        import importlib.util
        try:
            return importlib.util.find_spec(mod) is not None
        except (ImportError, ValueError):
            return False
    try:
        return subprocess.run([str(py), "-c", f"import importlib.util,sys;sys.exit(0 if importlib.util.find_spec('{mod}') else 1)"],
                              capture_output=True, timeout=30, creationflags=NO_WINDOW).returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def _stream(cmd: list, on_line, env=None) -> int:
    try:
        p = subprocess.Popen([str(c) for c in cmd], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                             encoding="utf-8", errors="replace", env=env, creationflags=NO_WINDOW)
    except OSError as e:
        on_line(f"ERREUR {e}")
        return 1
    buf = ""
    while True:
        ch = p.stdout.read(1)
        if not ch:
            break
        if ch in "\r\n":
            if buf.strip():
                on_line(buf.strip())
            buf = ""
        else:
            buf += ch
    if buf.strip():
        on_line(buf.strip())
    return p.wait()


def find_uv(py: Path) -> str | None:
    d = Path(py).parent
    for c in (d / "uv.exe", d / "uv"):
        if c.exists():
            return str(c)
    return shutil.which("uv")


def ensure_uv(py: Path, on_line=lambda s: None) -> str | None:
    """uv déjà là, ou ajouté dans l'environnement de NoctysAI (pip ne télécharge qu'un fichier)."""
    uv = find_uv(py)
    if uv:
        return uv
    on_line("Ajout de l'installeur rapide uv (une seule fois)…")
    _stream([py, "-m", "pip", "install", "uv>=0.5", "-q", "--disable-pip-version-check", "--no-warn-script-location"], on_line)
    return find_uv(py)


def uv_env() -> dict:
    env = dict(os.environ)
    env.setdefault("UV_LINK_MODE", "copy")            # cache et venv souvent sur deux disques différents sous Windows
    env.setdefault("UV_HTTP_TIMEOUT", "120")
    env.setdefault("UV_CONCURRENT_DOWNLOADS", "16")
    env["UV_NO_PROGRESS"] = "0"
    env["PYTHONIOENCODING"] = "utf-8"
    return env


def fast_install(py: Path, args: list, on_line=lambda s: None, use_uv: bool = True) -> tuple[int, str]:
    """Installe des paquets (ex. ["-r", "requirements.txt"] ou ["edge-tts>=7"]). Retourne (code, moteur utilisé)."""
    py = Path(py)
    if use_uv:
        uv = ensure_uv(py, on_line)
        if uv:
            code = _stream([uv, "pip", "install", "--python", py, *args], on_line, env=uv_env())
            if code == 0:
                return 0, "uv"
            on_line("uv n'a pas abouti : nouvel essai avec pip…")
    code = _stream([py, "-m", "pip", "install", *args, "--disable-pip-version-check", "--no-warn-script-location",
                    "--retries", "8", "--timeout", "60", "--progress-bar", "off"], on_line)
    return code, "pip"


def chromium_ready() -> bool:
    """Chromium de Playwright déjà téléchargé (version sans fenêtre ou complète)."""
    base = Path(os.environ.get("PLAYWRIGHT_BROWSERS_PATH") or
                (Path(os.environ.get("LOCALAPPDATA", "")) / "ms-playwright" if os.name == "nt" else Path.home() / ".cache" / "ms-playwright"))
    try:
        return any(p.name.startswith(("chromium_headless_shell-", "chromium-")) and (p / "INSTALLATION_COMPLETE").exists() for p in base.iterdir())      # posé par Playwright à la fin
    except OSError:
        return False


def chromium_downloading(root: Path) -> bool:
    lock = Path(root) / "logs" / "chromium.lock"
    try:
        pid, fresh = int(lock.read_text()), time.time() - lock.stat().st_mtime < 1800
    except (OSError, ValueError):
        return False
    if os.name == "nt":
        out = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True, errors="replace", creationflags=NO_WINDOW).stdout
        return fresh and str(pid) in out
    return fresh and Path(f"/proc/{pid}").exists()


def resume_chromium(py: Path, root: Path) -> bool:
    """Fermer NoctysAI arrête aussi ce téléchargement : il reprend à l'ouverture suivante."""
    lock = Path(root) / "logs" / "chromium.lock"
    if not lock.exists() or chromium_ready() or chromium_downloading(root):
        return False
    lock.unlink(missing_ok=True)
    return start_chromium_background(py, root)


def start_chromium_background(py: Path, root: Path) -> bool:
    """Lance outils/chromium_fond.py à part : il continue après la fin de l'installation, et s'arrête quand on ferme NoctysAI."""
    script = Path(root) / "outils" / "chromium_fond.py"
    if not script.exists():
        return False
    pyw = Path(py).with_name("pythonw.exe")
    exe = str(pyw if pyw.exists() else py)
    flags = (0x00000200 | NO_WINDOW) if os.name == "nt" else 0   # NEW_PROCESS_GROUP | NO_WINDOW
    try:
        subprocess.Popen([exe, str(script)], cwd=str(root), creationflags=flags, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                         start_new_session=(os.name != "nt"))
        return True
    except OSError:
        return False


class Components:
    """État et installation des composants, côté serveur (une installation à la fois, en arrière-plan)."""

    def __init__(self, root: Path, notify=None):
        self.root = Path(root)
        self.notify = notify or (lambda e: None)
        self.job: dict = {}
        self._lock = threading.Lock()
        self._cache: dict = {}
        self._cache_t = 0.0

    def py(self) -> Path:
        return venv_python(self.root)

    def state(self, fresh: bool = False) -> dict:
        if fresh or time.time() - self._cache_t > 20:
            py = self.py()
            self._cache = {k: is_installed(py, k) for k in COMPONENTS}
            self._cache_t = time.time()
        items = []
        for k, c in COMPONENTS.items():
            if (c.get("windows_only") and os.name != "nt") or (c.get("core") and self._cache.get(k)):
                continue   # la fenêtre fait partie du cœur : on ne l'affiche que si elle manque
            items.append({"key": k, "label": c["label"], "desc": c["desc"], "mb": c["mb"], "installed": self._cache.get(k, False),
                          "default": c["default"], "needs": c.get("needs", [])})
        for it in items:
            if it["key"] == "navigateur" and it["installed"] and not chromium_ready():
                it["installed"] = False
                it["note"] = "Chromium se télécharge en arrière-plan…" if chromium_downloading(self.root) else "Chromium à télécharger"
        return {"items": items, "job": self.job, "uv": bool(find_uv(self.py())), "chromium": chromium_ready()}

    def install(self, keys: list[str]) -> dict:
        keys = [k for k in keys if k in COMPONENTS]
        if not keys:
            raise ValueError("Aucun composant connu.")
        # dépendances d'abord (agent_web → navigateur)
        order = []
        for k in keys:
            for n in COMPONENTS[k].get("needs", []):
                if n not in order:
                    order.append(n)
            if k not in order:
                order.append(k)
        with self._lock:
            if self.job.get("running"):
                raise ValueError("Une installation est déjà en cours.")
            self.job = {"running": True, "keys": order, "lines": [], "done": [], "failed": [], "started": time.time(), "engine": ""}
        threading.Thread(target=self._run, args=(order,), daemon=True).start()
        return {"ok": True, "job": self.job}

    def _line(self, s: str):
        lines = self.job.setdefault("lines", [])
        lines.append(s[:200])
        del lines[:-12]

    def _run(self, keys: list[str]):
        py = self.py()
        for k in keys:
            c = COMPONENTS[k]
            self.job["current"] = k
            self._line(f"— {c['label']} —")
            code, engine = fast_install(py, list(c["pkgs"]), self._line)
            self.job["engine"] = engine
            if code == 0 and c.get("after") == "chromium" and not chromium_ready():
                self._line("Chromium (version sans fenêtre) se télécharge en arrière-plan : quelques minutes, tu peux continuer.")
                start_chromium_background(py, self.root)
            (self.job["done"] if code == 0 else self.job["failed"]).append(k)
        self.job.update(running=False, current="", ended=time.time())
        self._cache_t = 0
        ok = not self.job["failed"]
        self.notify({"kind": "components_done", "ok": ok, "done": self.job["done"], "failed": self.job["failed"]})
