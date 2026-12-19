"""Fabrique dist/Setup-NoctysAI-<version>.exe : un seul fichier qui installe ou met à jour NoctysAI.

  python outils/fabriquer_setup.py              (refait d'abord le zip avec outils/paquet.py)

L'exécutable = petit lanceur Windows en C (outils/setup_exe/setup.c) + le zip de NoctysAI collé à la fin.
Le lanceur est compilé depuis n'importe quel système avec Zig (pip install ziglang) ; sans Zig, on reprend
le lanceur déjà compilé (outils/setup_exe/setup_stub.exe). Écrit aussi le .sha256 à côté.
"""
from __future__ import annotations

import hashlib
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "outils" / "setup_exe"
MAGIC = b"NOCTYSZ1"


def rc_text(ver: str) -> str:
    parts = [int(x) for x in (ver.split(".") + ["0", "0", "0"])[:3]]
    nums = f"{parts[0]},{parts[1]},{parts[2]},0"
    return f'''#include <windows.h>
1 ICON "agent.ico"
1 VERSIONINFO
FILEVERSION {nums}
PRODUCTVERSION {nums}
BEGIN
  BLOCK "StringFileInfo"
  BEGIN
    BLOCK "040C04B0"
    BEGIN
      VALUE "CompanyName", "NoctysAI"
      VALUE "FileDescription", "Installation de NoctysAI"
      VALUE "ProductName", "NoctysAI"
      VALUE "ProductVersion", "{ver}"
      VALUE "FileVersion", "{ver}"
      VALUE "OriginalFilename", "Setup-NoctysAI.exe"
      VALUE "LegalCopyright", "NoctysAI (licence MIT)"
    END
  END
  BLOCK "VarFileInfo"
  BEGIN
    VALUE "Translation", 0x040C, 1200
  END
END
'''


def build_stub(ver: str) -> Path:
    """Compile le lanceur avec Zig ; sinon le lanceur déjà compilé."""
    try:
        import ziglang  # noqa: F401
    except ImportError:
        stub = SRC / "setup_stub.exe"
        if not stub.exists():
            sys.exit("Ni Zig (pip install ziglang) ni outils/setup_exe/setup_stub.exe : impossible de fabriquer le Setup.")
        print("Zig absent : lanceur déjà compilé réutilisé.")
        return stub
    tmp = Path(tempfile.mkdtemp())
    shutil.copy(SRC / "setup.c", tmp / "setup.c")
    shutil.copy(ROOT / "static" / "agent.ico", tmp / "agent.ico")
    (tmp / "setup.rc").write_text(rc_text(ver), encoding="utf-8")
    out = tmp / "setup.exe"
    cmd = [sys.executable, "-m", "ziglang", "cc", "-target", "x86_64-windows-gnu", "-O2", "-municode",
           "-Wl,--subsystem,windows", "-o", str(out), "setup.c", "setup.rc", "-luser32"]
    r = subprocess.run(cmd, cwd=tmp, capture_output=True, text=True)
    if r.returncode != 0 or not out.exists():
        sys.exit("Compilation du lanceur impossible :\n" + r.stderr[-2000:])
    shutil.copy(out, SRC / "setup_stub.exe")      # garde la dernière version compilée
    return out


def main() -> int:
    ver = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    dist = ROOT / "dist"
    z = dist / f"NoctysAI-{ver}.zip"
    subprocess.run([sys.executable, str(ROOT / "outils" / "paquet.py")], check=True)   # toujours le zip à jour
    stub = build_stub(ver)
    out = dist / f"Setup-NoctysAI-{ver}.exe"
    data = z.read_bytes()
    with open(out, "wb") as f:
        f.write(stub.read_bytes())
        f.write(data)
        f.write(struct.pack("<Q", len(data)))
        f.write(MAGIC)
    h = hashlib.sha256(out.read_bytes()).hexdigest()
    (dist / (out.name + ".sha256")).write_text(f"{h}  {out.name}\n", encoding="ascii")
    print(f"{out} ({out.stat().st_size / 1e6:.1f} Mo)\nSHA-256 {h}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
