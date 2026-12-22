"""Un seul lancement de Docker Desktop à la fois.

Docker Desktop affiche « acquiring launcher lock … launcher.lock: Access is denied » quand on le lance alors qu'il est
déjà en train de démarrer (ou lancé par un autre compte / en administrateur). L'application, le serveur, l'installateur
et le diagnostic passent donc tous par ici : si Docker Desktop tourne déjà, on attend au lieu de relancer.
"""
from __future__ import annotations

import os
import subprocess
import time
from pathlib import Path

NO_WINDOW = 0x08000000 if os.name == "nt" else 0
DOCKER_DESKTOP = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Docker" / "Docker" / "Docker Desktop.exe"
_LAST = {"t": 0.0}


def running() -> bool:
    """Docker Desktop (ou son moteur) a déjà un processus : ne pas le relancer."""
    if os.name != "nt":
        return False
    for image in ("Docker Desktop.exe", "com.docker.backend.exe"):
        try:
            out = subprocess.run(["tasklist", "/FI", f"IMAGENAME eq {image}", "/NH"], capture_output=True, text=True, errors="replace",
                                 timeout=10, creationflags=NO_WINDOW).stdout
            if image.lower() in out.lower():
                return True
        except (OSError, subprocess.SubprocessError):
            pass
    return False


def start() -> str:
    """Démarre Docker Desktop s'il n'est pas déjà lancé. Retourne : started, already, recent, missing."""
    if os.name != "nt":
        return "missing"
    if not DOCKER_DESKTOP.exists():
        return "missing"
    if running():
        return "already"
    if time.time() - _LAST["t"] < 90:      # lancé il y a peu par nous : il démarre encore
        return "recent"
    _LAST["t"] = time.time()
    subprocess.Popen([str(DOCKER_DESKTOP)], creationflags=0x00000008 | NO_WINDOW)   # DETACHED_PROCESS
    return "started"
