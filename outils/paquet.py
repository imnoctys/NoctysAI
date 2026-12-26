"""Fabrique le zip de publication NoctysAI-<version>.zip et son empreinte .sha256 (utilisé par GitHub Actions).

Ne met jamais dedans : venv, données personnelles (memory, conversations, workspace, logs…), sauvegardes, .env, caches.
  python outils/paquet.py            → dist/NoctysAI-<version>.zip + dist/NoctysAI-<version>.zip.sha256
"""
from __future__ import annotations

import hashlib
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKIP_DIRS = {"venv", ".venv", ".git", ".ruff_cache", "node_modules", "__pycache__", "conversations", "_mises_a_jour", "sauvegardes", "_backups", "dist", "build", "setup_exe",
             "voices", "docs"}      # docs : les images du README, pour GitHub seulement
EMPTY_DIRS = {"memory", "logs", "workspace", "tasks"}   # gardés vides (avec .gitkeep)
SKIP_FILES = {"langages.json", "lancement.json", "installation.json", "stockage.json"}


def wanted(rel: Path) -> bool:
    parts = rel.parts
    if any(p in SKIP_DIRS for p in parts) or rel.name in SKIP_FILES or rel.suffix in (".pyc", ".tmp-maj"):
        return False
    if rel.name.startswith(".env") and rel.name != ".env.example":
        return False
    if parts[0] in EMPTY_DIRS:
        return rel.name == ".gitkeep"
    return True


def main() -> int:
    version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    out = ROOT / "dist"
    out.mkdir(exist_ok=True)
    zp = out / f"NoctysAI-{version}.zip"
    n = 0
    with zipfile.ZipFile(zp, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for f in sorted(ROOT.rglob("*")):
            rel = f.relative_to(ROOT)
            if f.is_file() and wanted(rel):
                z.write(f, "NoctysAI/" + rel.as_posix())
                n += 1
        exe = ROOT / "outils" / "setup_exe" / "NoctysAI.exe"      # compilé par outils/fabriquer_setup.py
        if exe.exists():
            z.write(exe, "NoctysAI/NoctysAI.exe")
            n += 1
        for d in EMPTY_DIRS:
            if not (ROOT / d / ".gitkeep").exists():
                z.writestr(f"NoctysAI/{d}/.gitkeep", "")
    digest = hashlib.sha256(zp.read_bytes()).hexdigest()
    (out / (zp.name + ".sha256")).write_text(f"{digest}  {zp.name}\n", encoding="utf-8")
    print(f"{zp} ({n} fichiers, {zp.stat().st_size / 1e6:.1f} Mo)\nSHA-256 {digest}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
