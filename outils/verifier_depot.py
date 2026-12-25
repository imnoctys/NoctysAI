"""Vérifications avant publication (utilisées aussi par GitHub Actions).

  --ordre       rien n'est défini après « if __name__ == "__main__" » dans backend/main.py
  --demarrage   exécute main.py comme sous Windows, avec un uvicorn factice, et vérifie les routes clés
  --noms        noms introuvables ou utilisés avant d'exister (ruff), puis ouverture simulée de l'application
  --secrets     cherche des clés d'API, jetons et fichiers .env qui ne doivent jamais être publiés
Sans option : tout.
"""
from __future__ import annotations

import os
import re
import runpy
import sys
import types
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKIP_DIRS = {"venv", ".venv", "node_modules", ".git", "__pycache__", "memory", "logs", "workspace", "conversations", "_backups", "_mises_a_jour"}
PATTERNS = [
    ("clé OpenAI / compatible", re.compile(r"\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}")),
    ("clé Anthropic", re.compile(r"\bsk-ant-[A-Za-z0-9_-]{20,}")),
    ("jeton GitHub", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}")),
    ("clé Google", re.compile(r"\bAIza[0-9A-Za-z_-]{35}")),
    ("jeton Hugging Face", re.compile(r"\bhf_[A-Za-z0-9]{30,}")),
    ("clé Groq", re.compile(r"\bgsk_[A-Za-z0-9]{40,}")),
    ("jeton Slack", re.compile(r"\bxox[abpr]-[A-Za-z0-9-]{20,}")),
    ("jeton Discord", re.compile(r"\b[MN][A-Za-z\d]{23}\.[\w-]{6}\.[\w-]{27,}")),
    ("clé AWS", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("clé privée", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----")),
]


def check_order() -> list[str]:
    src = (ROOT / "backend" / "main.py").read_text(encoding="utf-8").splitlines()
    idx = next((i for i, l in enumerate(src) if l.startswith('if __name__ == "__main__"')), None)
    if idx is None:
        return ["main.py : bloc __main__ introuvable"]
    after = [l for l in src[idx + 1:] if l and not l.startswith((" ", "\t", "#"))]
    return [f"main.py : code après le démarrage du serveur : {after[0][:80]}"] if after else []


def check_start() -> list[str]:
    seen = {}
    uv = types.ModuleType("uvicorn")
    uv.run = lambda app, **k: seen.setdefault("paths", {r[1] if isinstance(r, tuple) else getattr(r, "path", "") for r in app.routes})
    sys.modules["uvicorn"] = uv
    sys.path.insert(0, str(ROOT / "backend"))
    os.chdir(ROOT)
    try:
        runpy.run_path(str(ROOT / "backend" / "main.py"), run_name="__main__")
    except SystemExit:
        pass
    need = ["/health", "/safety/status", "/companion/schema", "/models/noctys", "/conversations/keep"]
    if "paths" not in seen:
        return ["démarrage : uvicorn.run jamais appelé"]
    return [f"démarrage : route absente {p}" for p in need if p not in seen["paths"]]


def check_events() -> list[str]:
    """Avec FastAPI(lifespan=…), @app.on_event n'est jamais appelé, et rien ne le dit : ce qui démarre avec le serveur passe par @on_start."""
    return [f"{f.relative_to(ROOT)} : @app.on_event n'est jamais appelé, utilise @on_start ou @on_stop"
            for f in (ROOT / "backend").rglob("*.py") if re.search(r"^@app\.on_event", f.read_text(encoding="utf-8"), re.M)]


def check_names() -> list[str]:
    """La panne de la 1.6 : un « import » placé plus bas dans main() rendait le nom inutilisable plus haut, et rien ne le voyait."""
    import subprocess
    import tempfile
    bad = []
    try:
        r = subprocess.run([sys.executable, "-m", "ruff", "check", "--isolated", "--select", "F821,F823,F402,F502,F632", "--output-format",
                            "concise", "outils", "backend"], cwd=ROOT, capture_output=True, text=True, timeout=120)
        if "No module named" in r.stderr:
            print("  (ruff absent : pip install ruff)")
        elif r.returncode:
            bad += [f"nom : {line}" for line in r.stdout.splitlines() if ": F" in line] or [f"ruff : {r.stderr[:200]}"]
    except (OSError, subprocess.SubprocessError) as e:
        print(f"  (ruff : {e})")
    # app.main() en entier, avec une fausse fenêtre : le serveur doit être demandé et la fenêtre créée
    code = """
import sys, types, pathlib
sys.path.insert(0, sys.argv[1] + '/outils')
import app
tmp = pathlib.Path(sys.argv[2]); (tmp / 'venv').mkdir()
app.ROOT, app.LOG, app.STATE_DIR = tmp, tmp / 'app.log', tmp / 'etat'
fait = []
class Ev(list):
    def __iadd__(self, f): self.append(f); return self
win = types.SimpleNamespace(events=types.SimpleNamespace(closing=Ev(), shown=Ev()), width=1000, height=700, x=0, y=0)
wv = types.ModuleType('webview')
wv.create_window = lambda *a, **k: fait.append('fenetre') or win
wv.start = lambda **k: fait.append('boucle')
sys.modules['webview'] = wv
app.IS_WIN = False
app._start_backend = lambda: fait.append('serveur')
app.tray = lambda *a: None
app.show_interface = lambda *a: None
app.up = lambda *a, **k: False
code = app.main()
import time; time.sleep(.3)
assert code == 0 and {'fenetre', 'boucle', 'serveur'} <= set(fait), (code, fait)
def casse(**k): raise RuntimeError('WebView2 absent')
wv.start = casse; secours = []; app.run_browser_app = lambda: secours.append(1)
assert app.main() == 0 and secours, 'pas de fenêtre de secours'
"""
    with tempfile.TemporaryDirectory() as d:
        r = subprocess.run([sys.executable, "-c", code, str(ROOT), d], capture_output=True, text=True, timeout=60)
        if r.returncode:
            bad.append("ouverture de l'application : " + (r.stderr.strip().splitlines() or ["?"])[-1])
    return bad


def check_secrets() -> list[str]:
    bad = []
    for p in ROOT.rglob("*"):
        if any(part in SKIP_DIRS for part in p.relative_to(ROOT).parts) or not p.is_file():
            continue
        if p.name.startswith(".env") and p.name != ".env.example":
            bad.append(f"fichier secret : {p.relative_to(ROOT)}")
            continue
        if p.suffix.lower() in (".png", ".jpg", ".jpeg", ".gif", ".ico", ".woff", ".woff2", ".zip", ".vrm", ".glb", ".wav", ".mp3", ".onnx"):
            continue
        try:
            text = p.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        if p.resolve() == Path(__file__).resolve():
            continue
        for label, rx in PATTERNS:
            m = rx.search(text)
            if m:
                bad.append(f"{label} dans {p.relative_to(ROOT)} : {m.group(0)[:8]}…")
    return bad


def main():
    args = set(sys.argv[1:]) or {"--ordre", "--noms", "--demarrage", "--secrets"}
    problems = []
    if "--ordre" in args:
        problems += check_order()
    if "--noms" in args:
        problems += check_names()
        problems += check_events()
    if "--secrets" in args:
        problems += check_secrets()
    if "--demarrage" in args:
        problems += check_start()
    for p in problems:
        print("✗", p)
    print("✓ tout est bon" if not problems else f"{len(problems)} problème(s)")
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
