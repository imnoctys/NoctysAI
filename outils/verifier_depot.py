"""Vérifications avant publication (utilisées aussi par GitHub Actions).

  --ordre       rien n'est défini après « if __name__ == "__main__" » dans backend/main.py
  --demarrage   exécute main.py comme sous Windows, avec un uvicorn factice, et vérifie les routes clés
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
    args = set(sys.argv[1:]) or {"--ordre", "--demarrage", "--secrets"}
    problems = []
    if "--ordre" in args:
        problems += check_order()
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
