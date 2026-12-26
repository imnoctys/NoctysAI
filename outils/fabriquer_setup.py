"""Fabrique dist/Setup-NoctysAI-<version>.exe : un seul fichier qui installe ou met à jour NoctysAI.

  python outils/fabriquer_setup.py              (refait aussi le zip avec outils/paquet.py)

Un seul programme Windows natif (outils/setup_exe/noctys.cpp), compilé depuis n'importe quel système avec Zig
(pip install ziglang) :
- NoctysAI.exe, dans le zip : ouvre l'application, la désinstalle, ou l'installe depuis le dossier extrait ;
- Setup-NoctysAI-<version>.exe : le même, avec le zip collé à la fin.
Écrit aussi le .sha256 à côté.
"""
from __future__ import annotations

import hashlib
import re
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
      VALUE "FileDescription", "NoctysAI"
      VALUE "ProductName", "NoctysAI"
      VALUE "ProductVersion", "{ver}"
      VALUE "FileVersion", "{ver}"
      VALUE "OriginalFilename", "NoctysAI.exe"
      VALUE "LegalCopyright", "NoctysAI (licence MIT)"
    END
  END
  BLOCK "VarFileInfo"
  BEGIN
    VALUE "Translation", 0x040C, 1200
  END
END
'''


MANIFEST = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity version="1.0.0.0" processorArchitecture="amd64" name="NoctysAI" type="win32"/>
  <dependency><dependentAssembly><assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0"
    processorArchitecture="amd64" publicKeyToken="6595b64144ccf1df" language="*"/></dependentAssembly></dependency>
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges>
    <requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1"><application>
    <supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/></application></compatibility>
  <application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings>
    <dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/pm</dpiAware>
    <dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2, PerMonitor</dpiAwareness>
    <longPathAware xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">true</longPathAware>
  </windowsSettings></application>
</assembly>
"""
VRAM = (0, 2, 4, 6, 8, 10, 11, 12, 16, 20, 24, 32, 48, 80)      # mêmes paliers que LoadModels() dans noctys.cpp
RAM = (8, 16, 24, 32, 64, 96)


def catalogue() -> str:
    """Les modèles conseillés pour chaque type de PC : le Setup les montre tout de suite, sans attendre Python."""
    sys.path.insert(0, str(ROOT / "backend"))
    from model_catalog import ranked, recommend
    import noctys_models as N
    out = []
    for v in VRAM:
        for r in RAM:
            best = recommend(v, r, uncensored=True)["name"]
            rows = [e for e in ranked(v, r, None) if e["fit"]["level"] != "trop"]
            rows = sorted(rows, key=lambda e: e["size_gb"])[:5] if not v else rows[:9]
            if best not in [e["name"] for e in rows]:
                rows = [e for e in ranked(v, r, None) if e["name"] == best] + rows
            rows.sort(key=lambda e: e["name"] != best)
            out.append(f"V|{v}|{r}")
            for e in rows:
                fit = "Sans carte graphique : plus lent" if not v else e["fit"]["text"]
                f = [e["name"], e["title"], e.get("variant", ""), str(e["size_gb"]), fit, str(int(bool(e.get("uncensored")))),
                     str(int(e["name"] == best)), str(int(bool(e["fit"].get("tight"))))]
                out.append("M|" + "|".join(x.replace("|", "/") for x in f))
            fam = [N.BY_KEY[k] for k in N.recommended(v, r)] if v else []
            if fam:
                out.append("N|" + ", ".join(f["title"] for f in fam) + f" ({sum(f['size_gb'] for f in fam):.0f} Go)")
    return "\n".join(out) + "\n"


def nouveautes(ver: str) -> str:
    """Les titres des nouveautés de cette version (README), montrés avant une mise à jour."""
    m = re.search(r"## Nouveautés de la version " + re.escape(ver) + r"\n(.*?)(?=\n## |\Z)", (ROOT / "README.md").read_text(encoding="utf-8"), re.S)
    out = []
    for r in (re.findall(r"^- (.+)$", m.group(1), re.M) if m else [])[:5]:
        bold = re.match(r"\*\*(.+?)\*\*", r)
        line = re.split(r"(?<=[.!?]) ", re.sub(r"[*`]|\[([^\]]*)\]\([^)]*\)", r"\1", r).strip())[0].rstrip(" :")
        whole = len(line) <= 100 and line.count("«") == line.count("»") and line.count("(") == line.count(")")
        out.append(line if whole or not bold else bold[1].rstrip(" :"))      # phrase trop longue ou coupée : le titre seul
    return "\n".join(out) + "\n"


def build_stub(ver: str) -> Path:
    """Compile le programme avec Zig ; sinon celui déjà compilé."""
    out = SRC / "NoctysAI.exe"
    try:
        import ziglang  # noqa: F401
    except ImportError:
        if not out.exists():
            sys.exit("Ni Zig (pip install ziglang) ni outils/setup_exe/NoctysAI.exe : impossible de fabriquer le Setup.")
        print("Zig absent : programme déjà compilé réutilisé.")
        return out
    with tempfile.TemporaryDirectory() as d:
        tmp = Path(d)
        for f in ("noctys.cpp", "travail.h", "base.h", "chat.h", "fenetre.h", "webview2.h"):
            shutil.copy(SRC / f, tmp / f)
        shutil.copy(ROOT / "static" / "agent.ico", tmp / "agent.ico")
        (tmp / "app.manifest").write_text(MANIFEST, encoding="utf-8")
        (tmp / "catalogue.txt").write_text(catalogue(), encoding="utf-8", newline="\n")
        (tmp / "nouveautes.txt").write_text(nouveautes(ver), encoding="utf-8", newline="\n")
        (tmp / "setup.rc").write_text(rc_text(ver) + '1 24 "app.manifest"\n10 RCDATA "catalogue.txt"\n11 RCDATA "nouveautes.txt"\n', encoding="utf-8")
        libs = "gdi32 gdiplus user32 ole32 oleaut32 uuid shell32 shlwapi advapi32 dwmapi dxgi winhttp ws2_32 msimg32 propsys".split()
        cmd = [sys.executable, "-m", "ziglang", "c++", "-target", "x86_64-windows-gnu", "-std=c++17", "-O2", "-s", "-municode", "-w",
               "-fno-exceptions", "-fno-rtti", "-DUNICODE", "-D_UNICODE", "-D_WIN32_WINNT=0x0A00",
               "-Wl,--subsystem,windows", "-o", "NoctysAI.exe", "noctys.cpp", "setup.rc"] + ["-l" + x for x in libs]
        r = subprocess.run(cmd, cwd=tmp, capture_output=True, text=True)
        if r.returncode != 0 or not (tmp / "NoctysAI.exe").exists():
            sys.exit("Compilation impossible :\n" + r.stderr[-6000:])
        shutil.copy(tmp / "NoctysAI.exe", out)
    return out


def main() -> int:
    ver = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    dist = ROOT / "dist"
    z = dist / f"NoctysAI-{ver}.zip"
    stub = build_stub(ver)      # d'abord le programme : il va aussi dans le zip
    subprocess.run([sys.executable, str(ROOT / "outils" / "paquet.py")], check=True)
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
