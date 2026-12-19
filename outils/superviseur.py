"""Garde le serveur de l'IA en vie.

Lance backend/main.py et le relance :
- tout de suite quand il demande un redémarrage (code 3 : auto-modification, déplacement des données…) ;
- après un plantage, avec une petite pause, jusqu'à 5 fois en 3 minutes (au-delà : on s'arrête et on
  note pourquoi dans logs/plantage.log, plutôt que de boucler sans fin).
Un arrêt normal (bouton ⏻, stop_all.bat : code 0) arrête aussi le superviseur.
"""
from __future__ import annotations

import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RESTART_CODE = 3
MAX_CRASHES, WINDOW = 5, 180


def log(msg: str):
    line = time.strftime("%Y-%m-%d %H:%M:%S ") + "[superviseur] " + msg
    print(line, flush=True)
    try:
        (ROOT / "logs").mkdir(exist_ok=True)
        with open(ROOT / "logs" / "plantage.log", "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except OSError:
        pass


def main() -> int:
    os.chdir(ROOT)
    env = dict(os.environ, AGENT_SUPERVISED="1", PYTHONUTF8="1", PYTHONIOENCODING="utf-8")
    crashes: list[float] = []
    while True:
        started = time.time()
        try:
            code = subprocess.call([sys.executable, str(ROOT / "backend" / "main.py")], env=env)
        except KeyboardInterrupt:
            return 0
        if code == 0:
            log("arrêt normal du serveur.")
            return 0
        if code == RESTART_CODE:
            log("redémarrage demandé.")
            continue
        now = time.time()
        crashes = [t for t in crashes if now - t < WINDOW] + [now]
        log(f"le serveur s'est arrêté (code {code}) après {int(now - started)} s.")
        if len(crashes) >= MAX_CRASHES:
            log(f"{MAX_CRASHES} plantages en {WINDOW // 60} min : j'arrête de relancer. "
                "Regarde logs/serveur-erreurs.log pour la cause.")
            return 1
        time.sleep(2 * len(crashes))


if __name__ == "__main__":
    sys.exit(main())
