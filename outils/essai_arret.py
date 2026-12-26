"""La fermeture complète (outils/arret.ps1) sur un vrai Windows, avec des leurres : elle arrête tout ce qui est à NoctysAI, et rien d'autre.

  python outils/essai_arret.py      (Windows seulement ; travaille dans une copie, dossier temporaire au nom compliqué)
"""
from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
base = Path(tempfile.mkdtemp()).resolve()      # le nom long : TEMP est parfois écrit C:\\Users\\RUNNER~1
root, other = base / "Noctys [é] 1", base / "autre projet"
for d in (root / "outils", root / "workspace", root / "backend", other / "backend"):
    d.mkdir(parents=True)
for f in ("arret.ps1", "ui.ps1"):
    shutil.copy(HERE / f, root / "outils" / f)
SLEEP = "import time\ntime.sleep(120)\n"
for f in (root / "workspace" / "boucle.py", other / "backend" / "main.py"):
    f.write_text(SLEEP, encoding="utf-8")
note = root / "workspace" / "note.txt"
note.write_text("un document ouvert", encoding="utf-8")
# Le faux serveur : lance deux programmes, puis la fermeture comme backend/main.py (system_shutdown), et s'arrête
(root / "backend" / "main.py").write_text(f"""import os, subprocess, sys, time
a = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(120)"])
b = subprocess.Popen(["notepad.exe"])
open({str(root / 'pids.txt')!r}, "w").write(f"{{a.pid}} {{b.pid}}")
time.sleep(2)
void = subprocess.DEVNULL
subprocess.Popen(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", {str(root / 'outils' / 'arret.ps1')!r},
                  "-FromApp", "-WaitPid", str(os.getpid()), "-Since", str(int(time.time())), "-KeepWindow", "-KeepDocker"],
                 creationflags=0x00000200 | 0x08000000, close_fds=True, stdin=void, stdout=void, stderr=void)
time.sleep(0.8)
os._exit(0)
""", encoding="utf-8")

py, missed = sys.executable, 0
ollama = base / "ollama.exe"      # un faux Ollama : ping.exe sous un autre nom
shutil.copy(r"C:\Windows\System32\ping.exe", ollama)


def fake_ollama():
    return subprocess.Popen([str(ollama), "-n", "300", "127.0.0.1"], stdout=subprocess.DEVNULL)


yes = {"son programme (workspace)": subprocess.Popen([py, str(root / "workspace" / "boucle.py")]), "Ollama": fake_ollama()}
no = {"un document ouvert dans le Bloc-notes": subprocess.Popen(["notepad.exe", str(note)]),
      "le serveur d'un autre projet (backend/main.py)": subprocess.Popen([py, str(other / "backend" / "main.py")]),
      "un programme qui cite seulement le dossier de NoctysAI": subprocess.Popen([py, str(other / "backend" / "main.py"), str(root)]),
      "un serveur MCP d'une autre application": subprocess.Popen([py, "-c", "import time; time.sleep(120)", "@modelcontextprotocol/server-x", "mcp-server-y"])}
time.sleep(1.5)
t0 = time.time()
srv = subprocess.Popen([py, str(root / "backend" / "main.py")])
log = root / "logs" / "arret.log"
while time.time() - t0 < 60 and not (log.exists() and "Termine." in log.read_text(encoding="utf-8-sig", errors="replace")):
    time.sleep(.2)
secs = time.time() - t0 - 2
print(log.read_text(encoding="utf-8-sig", errors="replace") if log.exists() else "(pas de journal : la fermeture n'a pas démarré)")
new = subprocess.Popen([py, str(root / "workspace" / "boucle.py")])      # lancé après : la nouvelle session
time.sleep(1)


def alive(pid: int) -> bool:
    return str(pid) in subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True, errors="replace").stdout


def check(ok, text):
    global missed
    missed += not ok
    print(("OK   " if ok else "RATÉ ") + text, flush=True)


a, b = (int(x) for x in (root / "pids.txt").read_text().split())
check("Termine." in (log.read_text(encoding="utf-8-sig", errors="replace") if log.exists() else ""), f"la fermeture va jusqu'au bout ({secs:.1f} s)")
check(srv.poll() is not None, "le serveur est arrêté")
check(not alive(a), "le programme lancé par le serveur est arrêté")
check(alive(b), "une application ouverte depuis l'IA reste ouverte")
for name, p in yes.items():
    check(p.poll() is not None, f"arrêté : {name}")
for name, p in no.items():
    check(p.poll() is None, f"laissé ouvert : {name}")
check(new.poll() is None, "une session rouverte ensuite n'est pas touchée")
# Lancée par une mise à jour (outils/mise_a_jour.py, dans le même dossier) : la mise à jour doit continuer après
maj, kept = root / "outils" / "mise_a_jour.py", fake_ollama()
maj.write_text(f"""import subprocess
subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", {str(root / 'outils' / 'arret.ps1')!r}, "-KeepOllama", "-KeepDocker", "-NoPause"], stdout=subprocess.DEVNULL)
open({str(root / 'maj.txt')!r}, "w").write("suite")
""", encoding="utf-8")
subprocess.run([py, str(maj)], timeout=90)
time.sleep(1)
check((root / "maj.txt").exists(), "lancée par une mise à jour : la mise à jour continue")
check(new.poll() is not None, "et les programmes de NoctysAI sont arrêtés")
check(kept.poll() is None, "Ollama reste ouvert quand on le demande (réglage, mise à jour)")
for name, p in no.items():
    check(p.poll() is None, f"toujours ouvert : {name}")
for p in [*yes.values(), *no.values(), new, srv, kept]:
    p.kill()
subprocess.run(["taskkill", "/F", "/PID", str(b)], capture_output=True)
sys.exit(1 if missed else 0)
