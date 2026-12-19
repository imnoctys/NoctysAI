"""Télécharge Chromium pour le navigateur de l'IA, en arrière-plan (l'installation ne l'attend plus).

Seulement « chromium-headless-shell » : la version sans fenêtre que l'IA utilise (environ 2 fois plus légère que
Chromium complet). Repli sur « playwright install chromium » si la version de Playwright est trop ancienne.
Journal : logs/chromium.log. Une seule copie à la fois (verrou logs/chromium.lock).
"""
import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LOG = ROOT / "logs" / "chromium.log"
LOCK = ROOT / "logs" / "chromium.lock"
NO_WINDOW = 0x08000000 if os.name == "nt" else 0


def main() -> int:
    LOG.parent.mkdir(exist_ok=True)
    if LOCK.exists() and time.time() - LOCK.stat().st_mtime < 1800:
        return 0
    LOCK.write_text(str(os.getpid()))
    py = sys.executable.replace("pythonw.exe", "python.exe")
    try:
        with open(LOG, "a", encoding="utf-8") as log:
            log.write(f"\n=== {time.strftime('%Y-%m-%d %H:%M:%S')} téléchargement de Chromium (sans fenêtre) ===\n")
            log.flush()
            for args in (["--only-shell", "chromium"], ["chromium"]):
                r = subprocess.run([py, "-m", "playwright", "install", *args], stdout=log, stderr=subprocess.STDOUT,
                                   creationflags=NO_WINDOW)
                if r.returncode == 0:
                    log.write("=== Chromium prêt ===\n")
                    return 0
                log.write(f"(code {r.returncode}, nouvel essai)\n")
            log.write("=== échec : réessaie depuis Réglages → Composants ===\n")
            return 1
    finally:
        try:
            LOCK.unlink()
        except OSError:
            pass


if __name__ == "__main__":
    sys.exit(main())
