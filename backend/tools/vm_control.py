"""
Contrôle d'un bureau virtuel isolé (conteneur Docker avec son propre écran, sa propre souris
et son propre clavier virtuels, piloté via xdotool). JAMAIS le vrai bureau Windows de
l'utilisateur — toujours ce conteneur jetable, que l'utilisateur voit et peut reprendre en
main en direct via noVNC dans son navigateur (onglet VM de l'interface).

L'agent peut "voir" l'écran de la VM en combinant screenshot() avec un modèle vision
(voir Agent.dispatch_tool -> vm_look), ce qui permet une vraie boucle capture d'écran /
décision / clic, comme un agent "computer use" classique — mais contenue dans ce bac à sable.
"""
import base64
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import uuid
from pathlib import Path

NO_WINDOW = 0x08000000 if sys.platform == "win32" else 0


def _run(cmd, timeout: float = 30, **kw):
    """subprocess.run sans fenêtre et TOUJOURS borné dans le temps : un Docker Desktop bloqué ne doit
    jamais geler un fil du serveur (c'est ce qui rendait toute l'interface muette)."""
    kw.setdefault("capture_output", True)
    if "input" not in kw or isinstance(kw.get("input"), str):
        kw.setdefault("text", True)
        kw.setdefault("encoding", "utf-8")
        kw.setdefault("errors", "replace")
    try:
        return subprocess.run(cmd, timeout=timeout, creationflags=NO_WINDOW, **kw)
    except subprocess.TimeoutExpired:
        return subprocess.CompletedProcess(cmd, 124, "", "Docker ne répond pas (délai dépassé).")
    except FileNotFoundError:
        return subprocess.CompletedProcess(cmd, 127, "", "Docker n'est pas installé (commande docker introuvable).")
    except Exception as e:  # noqa: BLE001
        return subprocess.CompletedProcess(cmd, 1, "", str(e))


def _popen(cmd):
    try:
        return subprocess.Popen(cmd, creationflags=NO_WINDOW, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except Exception:
        return None


class VMControl:
    def __init__(self, container_name: str = "local-agent-vm", image: str = "local-agent-vm-desktop",
                 vnc_web_port: int = 6080, vnc_raw_port: int = 5900,
                 shared_dir: str | None = None, cdp_port: int = 9223, home_volume: str = "local-agent-vm-home",
                 memory: str = "", cpus: str = "", gpu: bool = False, resolution: str = "1600x900"):
        self.container_name = container_name
        self.image = image
        self.vnc_web_port = vnc_web_port
        self.vnc_raw_port = vnc_raw_port
        self.shared_dir = shared_dir  # dossier hôte partagé avec la VM (ex: workspace/vm_shared)
        self.cdp_port = cdp_port      # pilotage de Chromium dans la VM
        self.home_volume = home_volume  # /root persistant : fichiers, réglages, profil du navigateur
        self.memory, self.cpus, self.gpu, self.resolution = memory, cpus, gpu, resolution

    # ---------- cycle de vie ----------

    def is_running(self) -> bool:
        # Petit cache : l'interface interroge souvent, inutile de relancer docker à chaque fois
        at, val = getattr(self, "_run_cache", (0.0, False))
        if time.time() - at < 2.5:
            return val
        result = _run(["docker", "ps", "--filter", f"name=^{self.container_name}$", "--format", "{{.Names}}"],
                      timeout=10)
        val = self.container_name in (result.stdout or "").split()
        self._run_cache = (time.time(), val)
        return val

    def _forget(self):
        self._run_cache = (0.0, False)

    def desktop_ready(self) -> bool:
        """noVNC répond-il ? (le bureau met quelques secondes à s'afficher après le démarrage)"""
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{self.vnc_web_port}/vnc.html", timeout=1.5) as r:
                return r.status == 200
        except Exception:
            return False

    def status(self) -> dict:
        running = self.is_running()
        return {
            "running": running,
            "ready": running and self.desktop_ready(),
            "image": bool(self._image_id()) if not running else True,
            "build": {k: v for k, v in self.build_job.items() if k != "log"} | {"log": self.build_job.get("log", [])[-12:]},
            "vnc_web_url": f"http://localhost:{self.vnc_web_port}/vnc.html?autoconnect=true&resize=scale&quality=9&compression=0&show_dot=true" if running else None,
        }

    def brief(self) -> str:
        """État de la VM en une ligne, pour les instructions de l'IA."""
        try:
            running = self.is_running()
            if running:
                return "VM ALLUMÉE" + (" et bureau prêt" if self.desktop_ready() else " (le bureau finit de démarrer)")
            if self.build_job.get("status") == "running":
                return "VM en cours de construction (première fois, 10-20 min) : préviens l'utilisateur"
            if not self._image_id():
                return ("VM PAS ENCORE CONSTRUITE : vm_start la construira ou dis à l'utilisateur d'aller dans l'onglet "
                        "Machine virtuelle → Construire")
            return "VM éteinte : le premier outil vm_ la démarre tout seul (environ 20 s)"
        except Exception as e:
            return f"état inconnu ({e})"

    # ---------- image du bureau virtuel ----------
    build_job: dict = {"status": "idle", "log": []}

    def image_dir(self) -> Path:
        return Path(__file__).resolve().parent.parent.parent / "vm_sandbox"

    def build_image(self) -> dict:
        """Construit l'image du bureau (10-20 min la première fois) dans un fil à part, journal en direct."""
        if self.build_job.get("status") == "running":
            return self.build_job
        job = {"status": "running", "log": ["Construction du bureau virtuel (10 à 20 min la première fois)…"],
               "started": time.time()}
        self.build_job = job

        def work():
            try:
                p = subprocess.Popen(["docker", "build", "-t", self.image, str(self.image_dir())],
                                     stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                                     encoding="utf-8", errors="replace", creationflags=NO_WINDOW)
                deadline = time.time() + 3600
                for line in p.stdout:
                    line = line.rstrip()
                    if line:
                        job["log"].append(line[-300:])
                        del job["log"][:-200]
                    if time.time() > deadline:
                        p.kill()
                        job["log"].append("Trop long : construction arrêtée après une heure.")
                        break
                code = p.wait(timeout=30)
                job["status"] = "done" if code == 0 else "error"
                job["log"].append("Bureau virtuel prêt." if code == 0 else f"Échec de la construction (code {code}).")
            except FileNotFoundError:
                job["status"] = "error"
                job["log"].append("Docker n'est pas installé.")
            except Exception as e:  # noqa: BLE001
                job["status"] = "error"
                job["log"].append(f"Erreur : {e}")
            job["ended"] = time.time()

        threading.Thread(target=work, daemon=True, name="vm-build").start()
        return job

    def _container_state(self) -> tuple[bool, str]:
        """(existe, id de l'image utilisée) du conteneur de la VM, même arrêté."""
        r = _run(["docker", "inspect", "-f", "{{.Image}}", self.container_name], capture_output=True, text=True, errors="replace")
        return r.returncode == 0, r.stdout.strip()

    def _image_id(self) -> str:
        r = _run(["docker", "image", "inspect", "-f", "{{.Id}}", self.image], capture_output=True, text=True, errors="replace")
        return r.stdout.strip() if r.returncode == 0 else ""

    def start(self) -> str:
        self._forget()
        if self.is_running():
            return f"VM déjà démarrée. Accès direct : http://localhost:{self.vnc_web_port}/vnc.html"
        url = f"http://localhost:{self.vnc_web_port}/vnc.html"
        # La VM est persistante : on reprend le même conteneur (programmes installés, fichiers, sessions
        # du navigateur), sauf si l'image a été reconstruite entre-temps.
        exists, used_image = self._container_state()
        if exists and used_image and used_image == self._image_id():
            r = _run(["docker", "start", self.container_name], capture_output=True, text=True, errors="replace")
            if r.returncode == 0:
                time.sleep(3)
                return f"VM redémarrée telle que tu l'avais laissée. Accès direct : {url}"
        _run(["docker", "rm", "-f", self.container_name], capture_output=True, text=True, errors="replace")
        cmd = [
            "docker", "run", "-d", "--name", self.container_name, "--hostname", "vm-ia",
            # 127.0.0.1 : le bureau (sans mot de passe) n'est joignable que depuis ce PC, pas du réseau local
            "-p", f"127.0.0.1:{self.vnc_web_port}:6080",
            "-p", f"127.0.0.1:{self.vnc_raw_port}:5900",
            "-p", f"127.0.0.1:{self.cdp_port}:9223",
            "--shm-size=2g", "-e", f"VM_RES={self.resolution}",
            # Dossier personnel persistant : survit aux mises à jour de l'image et aux redémarrages
            "-v", f"{self.home_volume}:/root",
        ]
        if self.memory:
            cmd += ["--memory", str(self.memory)]
        if self.cpus:
            cmd += ["--cpus", str(self.cpus)]
        if self.gpu:
            cmd += ["--gpus", "all"]
        if self.shared_dir:
            Path(self.shared_dir).mkdir(parents=True, exist_ok=True)
            cmd += ["-v", f"{Path(self.shared_dir).resolve()}:/root/vm_shared"]
        cmd.append(self.image)

        result = _run(cmd, timeout=120)
        self._forget()
        if result.returncode != 0:
            return (f"Erreur au démarrage de la VM : {result.stderr.strip()}\n"
                    f"As-tu bien construit l'image avec : docker build -t {self.image} ./vm_sandbox ?")
        time.sleep(3)
        return f"VM démarrée. Accès direct : {url}"

    def stop(self) -> str:
        self._forget()
        _run(["docker", "stop", "-t", "5", self.container_name], capture_output=True, text=True, errors="replace")
        return "VM arrêtée. Tout est conservé (programmes installés, fichiers, sessions) pour la prochaine fois."

    def reset(self, wipe_home: bool = False) -> str:
        """Repart d'une VM neuve. wipe_home=True efface aussi le dossier personnel /root (sauf vm_shared)."""
        self._forget()
        _run(["docker", "rm", "-f", self.container_name], capture_output=True, text=True, errors="replace")
        if wipe_home:
            _run(["docker", "volume", "rm", "-f", self.home_volume], capture_output=True, text=True, errors="replace")
        started = self.start()
        what = "VM et dossier personnel remis à neuf" if wipe_home else "VM remise à neuf (dossier personnel conservé)"
        return f"{what}. {started}"

    # ---------- bas niveau ----------

    def _exec(self, cmd: list[str], timeout: int = 15, stdin: str | None = None) -> str:
        if not self.is_running():
            # On démarre la VM tout seul plutôt que de renvoyer une erreur au modèle
            err = self._ensure_running()
            if err:
                return f"Erreur : la VM n'a pas pu démarrer ({str(err)[:300]})."
        full_cmd = ["docker", "exec", self.container_name] + cmd
        try:
            if stdin is not None:
                full_cmd = ["docker", "exec", "-i", self.container_name] + cmd
            result = _run(full_cmd, timeout=timeout, input=stdin)
            return (result.stdout + result.stderr).strip() or "(ok)"
        except subprocess.TimeoutExpired:
            return "Erreur : commande VM trop longue, arrêtée."
        except Exception as e:
            return f"Erreur VM : {e}"

    # ---------- actions "clavier/souris" ----------

    def screenshot(self) -> str:
        """Capture l'écran actuel de la VM et retourne l'image encodée en base64."""
        if not self.is_running() and self._ensure_running():
            return ""
        self._exec(["bash", "-c", "DISPLAY=:1 scrot -o /tmp/screenshot.png"])
        host_png = os.path.join(tempfile.gettempdir(), "agent_vm_screenshot.png")   # /tmp n'existe pas sous Windows
        result = _run(["docker", "cp", f"{self.container_name}:/tmp/screenshot.png", host_png])
        if result.returncode != 0:
            return ""
        try:
            with open(host_png, "rb") as f:
                return base64.b64encode(f.read()).decode("utf-8")
        except Exception:
            return ""

    def click(self, x: int, y: int, button: str = "left") -> str:
        b = {"left": "1", "middle": "2", "right": "3"}.get(button, "1")
        return self._exec(["bash", "-c", f"DISPLAY=:1 xdotool mousemove {int(x)} {int(y)} click {b}"])

    def move_mouse(self, x: int, y: int) -> str:
        return self._exec(["bash", "-c", f"DISPLAY=:1 xdotool mousemove {int(x)} {int(y)}"])

    def type_text(self, text: str) -> str:
        # On passe par un fichier temporaire pour éviter les soucis d'échappement shell
        escaped = text.replace("'", "'\\''")
        return self._exec(["bash", "-c", f"DISPLAY=:1 xdotool type --clearmodifiers -- '{escaped}'"])

    def key_press(self, key: str) -> str:
        """Touche(s) au format xdotool, ex: 'Return', 'ctrl+c', 'alt+Tab'."""
        return self._exec(["bash", "-c", f"DISPLAY=:1 xdotool key {key}"])

    def open_app(self, command: str) -> str:
        """Lance une application dans la VM (ex: 'firefox', 'xterm', 'pcmanfm')."""
        err = self._ensure_running()
        if err:
            return f"Erreur : la VM n'a pas pu démarrer ({str(err)[:300]})."
        _popen(["docker", "exec", "-d", self.container_name, "bash", "-c", f"DISPLAY=:1 {command}"])
        return f"Application lancée dans la VM : {command}"

    # ---------- développement : VS Code et terminal visibles ----------

    def _shared_path(self, path: str) -> str | None:
        path = (path or "").replace("\\", "/").strip().lstrip("/")
        if path.startswith("vm_shared/"):
            path = path[len("vm_shared/"):]
        if ".." in path.split("/"):
            return None
        return "/root/vm_shared" + ("/" + path if path else "")

    def open_code(self, path: str = "") -> str:
        """Ouvre Visual Studio Code dans la VM sur un fichier ou dossier du dossier partagé."""
        if not self.is_running():
            started = self.start()
            if not self.is_running():
                return started
        target = self._shared_path(path)
        if target is None:
            return "Chemin invalide : reste dans le dossier partagé (workspace/vm_shared)."
        _popen(["docker", "exec", "-d", self.container_name, "bash", "-c",
                          f"DISPLAY=:1 vscode '{target}' >/tmp/vscode.log 2>&1"])
        return (f"VS Code s'ouvre dans la VM sur {target} (quelques secondes au premier lancement). "
                "Les fichiers que tu écris dans workspace/vm_shared/ y apparaissent directement.")

    def run_command(self, command: str, cwd: str = "", timeout: int = 120, visible: bool = True) -> str:
        """Exécute une commande dans la VM. visible=True : elle tourne dans une fenêtre de terminal à
        l'écran de la VM (l'utilisateur la voit en direct) ; la sortie est aussi renvoyée ici."""
        if not self.is_running():
            return "La VM n'est pas démarrée. Utilise vm_start d'abord."
        workdir = cwd if (cwd or "").startswith("/") else self._shared_path(cwd)
        if workdir is None:
            return "Dossier invalide."
        run_id = uuid.uuid4().hex[:8]
        script = f"cd '{workdir}' 2>/dev/null || cd /root/vm_shared\n{command}\n"
        _run(["docker", "exec", "-i", self.container_name, "bash", "-c", f"cat > /tmp/run_{run_id}.sh"],
                       input=script)
        wrapper = (f"bash /tmp/run_{run_id}.sh 2>&1 | tee /tmp/run_{run_id}.log; "
                   f"echo ${{PIPESTATUS[0]}} > /tmp/run_{run_id}.done")
        if visible:
            title = re.sub(r"[^\w .:/-]", "", command)[:60] or "commande"
            # $ échappé : c'est le bash de la fenêtre xterm qui doit lire $PIPESTATUS, pas celui qui la lance
            inner = wrapper.replace("$", "\\$") + "; echo; echo '[terminé — Entrée pour fermer]'; read"
            _popen(["docker", "exec", "-d", self.container_name, "bash", "-c",
                              f"DISPLAY=:1 xterm -fa Monospace -fs 11 -T 'IA : {title}' -geometry 100x28+60+60 "
                              f"-bg '#15161b' -fg '#ebe8e2' -e bash -c \"{inner}\""])
        else:
            _popen(["docker", "exec", "-d", self.container_name, "bash", "-c", wrapper])
        deadline = time.time() + max(5, min(int(timeout), 3600))
        code = None
        while time.time() < deadline:
            r = _run(["docker", "exec", self.container_name, "cat", f"/tmp/run_{run_id}.done"],
                               capture_output=True, text=True, errors="replace")
            if r.returncode == 0 and r.stdout.strip():
                code = r.stdout.strip()
                break
            time.sleep(0.5)
        out = _run(["docker", "exec", self.container_name, "bash", "-c", f"tail -c 8000 /tmp/run_{run_id}.log"],
                             capture_output=True, text=True, errors="replace").stdout
        if code is None:
            return (f"Toujours en cours après {timeout} s (la commande continue dans la VM).\n"
                    f"Sortie jusqu'ici :\n{out}")
        return f"Code de sortie : {code}\n{out or '(aucune sortie)'}"

    # ---------- accès total : la VM est entièrement à l'IA (root, apt, pip, npm, internet) ----------

    def _ensure_running(self) -> str | None:
        if self.is_running():
            return None
        started = self.start()
        return None if self.is_running() else started

    def shell(self, command: str, timeout: int = 300) -> str:
        """Commande en root, sans fenêtre, sortie et code de retour renvoyés (rapide, pour tout faire)."""
        err = self._ensure_running()
        if err:
            return err
        script = f"cd /root/vm_shared 2>/dev/null; {command}\necho \"\n[code de sortie : $?]\""
        out = self._exec(["bash", "-lc", script], timeout=max(5, min(int(timeout), 3600)))
        return out[-12000:]

    def install(self, packages: str, manager: str = "apt") -> str:
        """Installe des logiciels dans la VM : apt (Debian), pip (Python), npm (Node), ou une URL de script."""
        pk = " ".join(p for p in str(packages).replace(",", " ").split() if p)
        if not pk:
            return "Indique les paquets à installer."
        cmds = {
            "apt": f"apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq {pk}",
            "pip": f"pip install -q {pk}",
            "npm": f"npm install -g --silent {pk}",
        }
        if manager not in cmds:
            return "Gestionnaire inconnu : apt, pip ou npm."
        out = self.shell("(" + cmds[manager] + ") 2>&1 | tail -n 25; (exit ${PIPESTATUS[0]})", timeout=1800)
        return f"Installation ({manager}) de {pk} :\n{out}"

    def read_file(self, path: str, max_chars: int = 20000) -> str:
        err = self._ensure_running()
        if err:
            return err
        out = self._exec(["bash", "-c", f"head -c {int(max_chars)} -- \"$1\"", "_", path], timeout=30)
        return out

    def write_file(self, path: str, content: str) -> str:
        err = self._ensure_running()
        if err:
            return err
        out = self._exec(["bash", "-c", 'mkdir -p -- "$(dirname -- "$1")" && cat > "$1" && wc -c < "$1"', "_", path],
                         timeout=60, stdin=content)
        return f"Écrit dans la VM : {path} ({out.strip()} octets)"

    def copy_to_vm(self, host_path: str, vm_path: str) -> str:
        err = self._ensure_running()
        if err:
            return err
        r = _run(["docker", "cp", host_path, f"{self.container_name}:{vm_path}"], capture_output=True, text=True, errors="replace")
        return f"Copié dans la VM : {vm_path}" if r.returncode == 0 else f"Erreur : {r.stderr.strip()}"

    def copy_from_vm(self, vm_path: str, host_path: str) -> str:
        err = self._ensure_running()
        if err:
            return err
        Path(host_path).parent.mkdir(parents=True, exist_ok=True)
        r = _run(["docker", "cp", f"{self.container_name}:{vm_path}", host_path], capture_output=True, text=True, errors="replace")
        return "ok" if r.returncode == 0 else f"Erreur : {r.stderr.strip()}"

    def windows(self) -> str:
        return self._exec(["bash", "-c", "DISPLAY=:1 wmctrl -lp 2>/dev/null || echo 'wmctrl absent : reconstruis l image de la VM'"])

    def focus(self, title: str) -> str:
        return self._exec(["bash", "-c", 'DISPLAY=:1 wmctrl -a "$1" && echo "Fenêtre au premier plan : $1"', "_", title])

    def close_window(self, title: str) -> str:
        return self._exec(["bash", "-c", 'DISPLAY=:1 wmctrl -c "$1" && echo "Fenêtre fermée : $1"', "_", title])

    def clipboard(self, text: str | None = None) -> str:
        if text is None:
            return self._exec(["bash", "-c", "DISPLAY=:1 xclip -o -selection clipboard 2>/dev/null || echo '(presse-papiers vide)'"])
        self._exec(["bash", "-c", "DISPLAY=:1 xclip -i -selection clipboard"], stdin=text)
        return "Texte copié dans le presse-papiers de la VM."

    def scroll(self, direction: str = "down", amount: int = 5, x: int | None = None, y: int | None = None) -> str:
        btn = {"up": 4, "down": 5, "left": 6, "right": 7}.get(direction, 5)
        move = f"mousemove {int(x)} {int(y)} " if x is not None and y is not None else ""
        return self._exec(["bash", "-c", f"DISPLAY=:1 xdotool {move}click --repeat {max(1, min(int(amount), 50))} {btn}"])

    def double_click(self, x: int, y: int) -> str:
        return self._exec(["bash", "-c", f"DISPLAY=:1 xdotool mousemove {int(x)} {int(y)} click --repeat 2 1"])

    def drag(self, x1: int, y1: int, x2: int, y2: int) -> str:
        return self._exec(["bash", "-c", f"DISPLAY=:1 xdotool mousemove {int(x1)} {int(y1)} mousedown 1 "
                                         f"mousemove {int(x2)} {int(y2)} mouseup 1"])

    def info(self) -> str:
        """État complet de la VM : système, ressources, fenêtres, programmes, outils disponibles."""
        err = self._ensure_running()
        if err:
            return err
        script = r"""
echo "== Système"; . /etc/os-release; echo "$PRETTY_NAME, noyau $(uname -r), utilisateur $(whoami)"
echo "== Ressources"; free -h | sed -n 2p; df -h / | tail -1; nproc | sed 's/^/processeurs : /'
echo "== Écran"; DISPLAY=:1 xdpyinfo 2>/dev/null | grep dimensions || echo inconnu
echo "== Fenêtres"; DISPLAY=:1 wmctrl -l 2>/dev/null | cut -c 15- || true
echo "== Programmes (top 8 mémoire)"; ps -eo comm,%mem --sort=-%mem | sed -n 2,9p
echo "== Outils"; for t in python3 pip node npm git gcc code chromium firefox-esr ffmpeg curl; do
  command -v $t >/dev/null && printf '%s ' $t; done; echo
echo "== Internet"; curl -s -o /dev/null -m 4 -w '%{http_code}\n' https://www.debian.org || echo hors ligne
"""
        return self._exec(["bash", "-c", script], timeout=30)
