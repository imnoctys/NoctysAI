"""Ollama en arrière-plan : le moteur seul (« ollama serve »), sans la fenêtre ni l'icône de l'application Ollama."""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

URL = "http://127.0.0.1:11434"
WINDOWS = sys.platform == "win32"
_last = {"at": 0.0}


def exe() -> str:
    """ollama.exe (le moteur), jamais « ollama app.exe » (la fenêtre)."""
    local = Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Ollama" / "ollama.exe"
    return str(local) if WINDOWS and local.exists() else (shutil.which("ollama") or "")


def up(timeout: float = 1.5) -> bool:
    try:
        urllib.request.urlopen(URL + "/api/version", timeout=timeout).read(1)
        return True
    except Exception:  # noqa: BLE001
        return False


def start(env: dict | None = None) -> bool:
    """Lance le moteur s'il ne répond pas. Deux demandes en 10 s n'en lancent qu'un."""
    if up() or time.time() - _last["at"] < 10:
        return True
    path = exe()
    if not path:
        return False
    _last["at"] = time.time()
    kw = {"creationflags": 0x08000000 | 0x00000200} if WINDOWS else {"start_new_session": True}      # aucune fenêtre
    subprocess.Popen([path, "serve"], env=env or dict(os.environ), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                     stderr=subprocess.DEVNULL, **kw)
    return True


def restarted() -> None:
    """À appeler après un arrêt volontaire : le prochain start() ne doit pas attendre."""
    _last["at"] = 0.0
