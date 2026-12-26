"""Gardien d'une mise à jour rapide (lancé à part par le serveur juste avant de redémarrer).

Attend que l'ancien serveur s'arrête, puis que la nouvelle version réponde (/health → running = nouvelle version).
Si elle ne répond pas dans les 90 secondes : remet les anciens fichiers (sauvegarde faite juste avant), relance
le serveur et note le retour arrière. Une mise à jour ratée ne laisse jamais NoctysAI en panne.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))


def log(msg: str):
    try:
        (ROOT / "logs").mkdir(exist_ok=True)
        with open(ROOT / "logs" / "mise_a_jour.log", "a", encoding="utf-8") as f:
            f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + "[gardien] " + msg + "\n")
    except OSError:
        pass


def port() -> int:
    try:
        m = re.search(r"^\s*port:\s*(\d+)", (ROOT / "config.yaml").read_text(encoding="utf-8"), re.M)
        return int(m.group(1)) if m else 8787
    except OSError:
        return 8787


def health(p: int) -> dict | None:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{p}/health", timeout=3) as r:
            return json.loads(r.read().decode() or "{}")
    except Exception:
        return None


def alive(pid: int) -> bool:
    if pid <= 0:
        return False
    if os.name == "nt":
        out = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True, errors="replace",
                             creationflags=0x08000000).stdout
        return str(pid) in out
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def start_server():
    """Relance le serveur sous son superviseur, sans fenêtre."""
    logs = ROOT / "logs"
    env = dict(os.environ, PYTHONUTF8="1", PYTHONIOENCODING="utf-8")
    flags = (0x00000200 | 0x08000000) if os.name == "nt" else 0      # avec DETACHED (0x8), le superviseur n'aurait pas de console et Windows en ouvrirait une, visible, pour le serveur
    with open(logs / "serveur.log", "a") as out, open(logs / "serveur-erreurs.log", "a") as err:
        subprocess.Popen([sys.executable, str(ROOT / "outils" / "superviseur.py")], cwd=str(ROOT), env=env, stdout=out, stderr=err,
                         creationflags=flags, close_fds=True, start_new_session=os.name != "nt")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", required=True)
    ap.add_argument("--backup", required=True)
    ap.add_argument("--pid", type=int, default=0)
    ap.add_argument("--delai", type=int, default=90)
    a = ap.parse_args()
    p = port()
    log(f"surveillance du passage à {a.version}")
    t0 = time.time()
    while alive(a.pid) and time.time() - t0 < 30:
        time.sleep(0.5)
    t0 = time.time()
    restarted = False
    while time.time() - t0 < a.delai:
        h = health(p)
        if h and (h.get("running") or h.get("version")) == a.version:
            log(f"✓ {a.version} répond en {time.time() - t0:.0f} s")
            return 0
        # Personne ne répond au bout de 20 s (ancien serveur lancé sans superviseur, relance ratée) : on lance
        if not h and not restarted and time.time() - t0 > 20:
            log("aucun serveur après 20 s : lancement")
            start_server()
            restarted = True
        time.sleep(1.5)
    log(f"✗ {a.version} ne répond pas après {a.delai} s : retour à la version précédente")
    try:
        from tools.fast_update import restore
        n = restore(ROOT, Path(a.backup))
        log(f"{n} fichier(s) remis")
    except Exception as e:  # noqa: BLE001
        log(f"restauration impossible : {e}")
        return 1
    rec = ROOT / "_mises_a_jour" / "derniere.json"
    try:
        d = json.loads(rec.read_text(encoding="utf-8"))
    except Exception:
        d = {}
    d.update({"rollback": True, "rollback_reason": f"la version {a.version} ne démarrait pas", "rollback_date": time.time()})
    rec.write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")
    h = health(p)
    if h:   # un serveur cassé répond peut-être encore : on lui demande de s'arrêter, le superviseur relancera l'ancien code
        try:
            urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{p}/selfedit/restart", data=b"{}",
                                   headers={"Content-Type": "application/json", "X-Agent-UI": "1"}), timeout=10).read()
        except Exception:
            pass
    else:
        # le superviseur relance peut-être déjà le serveur, maintenant avec l'ancien code : on lui laisse 15 s
        for _ in range(10):
            time.sleep(1.5)
            if health(p):
                return 2
        start_server()
    return 2


if __name__ == "__main__":
    sys.exit(main())
