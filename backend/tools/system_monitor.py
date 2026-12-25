"""
Gestion des composants du PC depuis l'interface (onglet Système) :
- mesures en direct : processeur, mémoire vive, carte graphique (nvidia-smi), disque, réseau ;
- programmes regroupés par application et classés : composants de l'IA, système (protégés), lourds, autres ;
- « Mode IA » : ferme les programmes choisis, vide les mémoires de travail, passe en performances maximales ;
- limite de mémoire de Docker/WSL (.wslconfig), plan d'alimentation, diagnostic complet.

Fermer un programme est une action de l'utilisateur (boutons de l'interface) : l'IA ne peut que lire
l'état du système et libérer de la mémoire sans rien fermer (system_status / system_free_memory).
"""
import json
import os
import shutil
import subprocess
import sys
import threading
import time
from collections import deque
from pathlib import Path

try:
    import psutil
except Exception:  # l'interface affiche alors un message d'installation
    psutil = None

WINDOWS = sys.platform == "win32"
NO_WINDOW = 0x08000000 if WINDOWS else 0

# Processus système : jamais fermés (Windows plante ou se fige sans eux)
PROTECTED = {
    "system", "system idle process", "idle", "registry", "memory compression", "secure system",
    "smss.exe", "csrss.exe", "wininit.exe", "winlogon.exe", "services.exe", "lsass.exe", "lsaiso.exe",
    "svchost.exe", "dwm.exe", "explorer.exe", "fontdrvhost.exe", "sihost.exe", "ctfmon.exe",
    "taskhostw.exe", "runtimebroker.exe", "searchhost.exe", "searchindexer.exe", "startmenuexperiencehost.exe",
    "shellexperiencehost.exe", "textinputhost.exe", "audiodg.exe", "conhost.exe", "spoolsv.exe",
    "wudfhost.exe", "dllhost.exe", "securityhealthservice.exe", "securityhealthsystray.exe", "msmpeng.exe",
    "nissrv.exe", "mpdefendercoreservice.exe", "smartscreen.exe", "nvcontainer.exe", "nvdisplay.container.exe",
    "applicationframehost.exe", "lockapp.exe", "wmiprvse.exe", "unsecapp.exe", "sgrmbroker.exe",
    "taskmgr.exe", "useroobebroker.exe", "atieclxx.exe", "amdrsserv.exe", "igfxem.exe", "rtkauduservice64.exe",
    "powershell.exe", "pwsh.exe", "cmd.exe", "windowsterminal.exe", "openconsole.exe",
    # Linux/mac (tests et autres systèmes)
    "systemd", "init", "kthreadd", "launchd", "kernel_task", "loginwindow", "windowserver",
}

# Programmes connus pour être lourds et inutiles pendant que l'IA travaille (suggestions, jamais fermés seuls)
HEAVY = {
    "chrome.exe": "Google Chrome", "firefox.exe": "Firefox", "opera.exe": "Opera", "brave.exe": "Brave",
    "msedge.exe": "Microsoft Edge", "discord.exe": "Discord", "spotify.exe": "Spotify", "steam.exe": "Steam",
    "steamwebhelper.exe": "Steam (pages web)", "epicgameslauncher.exe": "Epic Games",
    "battle.net.exe": "Battle.net", "riotclientservices.exe": "Riot Client", "eadesktop.exe": "EA app",
    "upc.exe": "Ubisoft Connect", "xboxpcapp.exe": "Xbox", "gamebar.exe": "Barre de jeu Xbox",
    "onedrive.exe": "OneDrive", "teams.exe": "Teams", "ms-teams.exe": "Teams", "slack.exe": "Slack",
    "whatsapp.exe": "WhatsApp", "olk.exe": "Outlook", "outlook.exe": "Outlook", "widgets.exe": "Widgets",
    "phoneexperiencehost.exe": "Lien avec le téléphone", "creative cloud.exe": "Adobe Creative Cloud",
    "dropbox.exe": "Dropbox", "googledrivefs.exe": "Google Drive", "icue.exe": "Corsair iCUE",
    "armourycrate.service.exe": "Armoury Crate", "nzxt cam.exe": "NZXT CAM", "wallpaper64.exe": "Wallpaper Engine",
    "wallpaper32.exe": "Wallpaper Engine", "obs64.exe": "OBS Studio", "medal.exe": "Medal",
    "overwolf.exe": "Overwolf", "msedgewebview2.exe": "Applications WebView",
}

DEFAULT_PREFS = {"auto_close": [], "power_plan_before": "", "ia_mode": False}


def _human(n: float) -> str:
    for unit in ("o", "Ko", "Mo", "Go", "To"):
        if abs(n) < 1024 or unit == "To":
            return f"{n:.1f} {unit}" if unit in ("Go", "To") else f"{n:.0f} {unit}"
        n /= 1024
    return str(n)


class SystemMonitor:
    def __init__(self, root: Path, prefs_path: Path, ollama_url: str = "http://127.0.0.1:11434"):
        self.root = Path(root).resolve()
        self.prefs_path = Path(prefs_path)
        self.ollama_url = ollama_url
        self.history = deque(maxlen=90)  # ~3 min à un relevé toutes les 2 s
        self._gpu_cache = (0.0, None)
        self._net_prev = None
        self._lock = threading.Lock()
        if psutil:
            psutil.cpu_percent(None)

    # ---------- préférences ----------
    def prefs(self) -> dict:
        try:
            return {**DEFAULT_PREFS, **json.loads(self.prefs_path.read_text(encoding="utf-8"))}
        except Exception:
            return dict(DEFAULT_PREFS)

    def save_prefs(self, **changes) -> dict:
        p = {**self.prefs(), **changes}
        p["auto_close"] = sorted({str(x).lower() for x in p.get("auto_close", []) if str(x).strip()})
        self.prefs_path.parent.mkdir(parents=True, exist_ok=True)
        self.prefs_path.write_text(json.dumps(p, ensure_ascii=False, indent=2), encoding="utf-8")
        return p

    # ---------- carte graphique ----------
    _other_gpus = None      # AMD ou Intel, lues une fois

    def gpu(self) -> list[dict]:
        at, cached = self._gpu_cache
        if cached is not None and time.time() - at < 1.5:
            return cached
        out = []
        exe = shutil.which("nvidia-smi")
        if exe:
            fields = "name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,power.limit,fan.speed,clocks.gr"
            try:
                r = subprocess.run([exe, f"--query-gpu={fields}", "--format=csv,noheader,nounits"],
                                   capture_output=True, text=True, errors="replace", timeout=4, creationflags=NO_WINDOW)
                for line in r.stdout.strip().splitlines():
                    v = [x.strip() for x in line.split(",")]
                    num = lambda x: float(x) if x.replace(".", "", 1).isdigit() else None  # noqa: E731
                    out.append({"name": v[0], "util": num(v[1]), "mem_used_mb": num(v[2]), "mem_total_mb": num(v[3]),
                                "temp": num(v[4]), "power": num(v[5]), "power_limit": num(v[6]),
                                "fan": num(v[7]), "clock": num(v[8])})
            except Exception:
                pass
        if not out:
            if self._other_gpus is None:
                from tools.machine_tier import other_gpus
                self._other_gpus = other_gpus()
            out = [dict(g) for g in self._other_gpus]
        self._gpu_cache = (time.time(), out)
        return out

    # ---------- classement des programmes ----------
    def _category(self, name: str, cmd: str, pid: int) -> str:
        n = name.lower()
        c = cmd.lower()
        root = str(self.root).lower()
        if pid == os.getpid():
            return "ia"
        if n.startswith("ollama") or n in ("llama-server.exe", "llama-server", "ollama_llama_server.exe"):
            return "ia"
        if n in ("vmmem", "vmmemwsl", "vmwp.exe", "wslservice.exe", "wslhost.exe", "wsl.exe", "com.docker.backend.exe",
                 "com.docker.build.exe", "docker desktop.exe", "docker.exe", "com.docker.dev-envs.exe",
                 "dockerd", "containerd", "docker-proxy") or n.startswith("vmmem"):
            return "ia"
        if "agentia\\fenetre" in c or "agentia/fenetre" in c:
            return "ia"
        if root and root in c:
            return "ia"
        if "backend" in c and "main.py" in c:
            return "ia"
        if n in PROTECTED:
            return "systeme"
        if n in HEAVY:
            return "lourd"
        return "autre"

    def processes(self) -> list[dict]:
        """Programmes regroupés par (nom, catégorie), triés par mémoire."""
        if not psutil:
            return []
        groups: dict[tuple, dict] = {}
        for p in psutil.process_iter(["pid", "name", "memory_info", "cpu_percent", "cmdline", "username"]):
            try:
                info = p.info
                name = info.get("name") or "?"
                cmd = " ".join(info.get("cmdline") or [])
                cat = self._category(name, cmd, info["pid"])
                mem = (info.get("memory_info").rss if info.get("memory_info") else 0)
                key = (name.lower(), cat)
                g = groups.setdefault(key, {"name": name, "label": HEAVY.get(name.lower(), ""), "category": cat,
                                            "count": 0, "memory": 0, "cpu": 0.0, "pids": []})
                g["count"] += 1
                g["memory"] += mem
                g["cpu"] += info.get("cpu_percent") or 0.0
                g["pids"].append(info["pid"])
            except (psutil.NoSuchProcess, psutil.AccessDenied, KeyError):
                continue
        ncpu = psutil.cpu_count() or 1
        auto = set(self.prefs().get("auto_close", []))
        out = []
        for g in groups.values():
            g["cpu"] = round(g["cpu"] / ncpu, 1)
            g["memory_h"] = _human(g["memory"])
            g["key"] = f"{g['name'].lower()}|{g['category']}"
            g["closable"] = g["category"] in ("lourd", "autre")
            g["auto_close"] = g["name"].lower() in auto
            out.append(g)
        out.sort(key=lambda g: g["memory"], reverse=True)
        return out

    # ---------- mesures ----------
    def snapshot(self, with_processes: bool = True) -> dict:
        if not psutil:
            return {"error": "psutil manquant : relance setup_env.bat (ou Setup-NoctysAI)."}
        vm = psutil.virtual_memory()
        sw = psutil.swap_memory()
        try:
            disk = psutil.disk_usage(str(self.root.anchor or "/"))
        except Exception:
            disk = None
        net = psutil.net_io_counters()
        now = time.time()
        rate = (0, 0)
        if self._net_prev:
            dt = max(0.1, now - self._net_prev[0])
            rate = ((net.bytes_recv - self._net_prev[1]) / dt, (net.bytes_sent - self._net_prev[2]) / dt)
        self._net_prev = (now, net.bytes_recv, net.bytes_sent)
        freq = psutil.cpu_freq()
        cpu = psutil.cpu_percent(None)
        gpus = self.gpu()
        procs = self.processes() if with_processes else []
        by_cat = {"ia": 0, "systeme": 0, "lourd": 0, "autre": 0}
        for g in procs:
            by_cat[g["category"]] = by_cat.get(g["category"], 0) + g["memory"]
        sample = {"t": now, "cpu": cpu, "ram": vm.percent,
                  "gpu": gpus[0]["util"] if gpus else None,
                  "vram": (100 * gpus[0]["mem_used_mb"] / gpus[0]["mem_total_mb"]) if gpus and gpus[0]["mem_total_mb"] else None}
        with self._lock:
            self.history.append(sample)
            hist = list(self.history)
        return {
            "platform": sys.platform,
            "cpu": {"percent": cpu, "cores": psutil.cpu_count(logical=False), "threads": psutil.cpu_count(),
                    "per_core": psutil.cpu_percent(None, percpu=True), "freq": round(freq.current) if freq else None},
            "ram": {"total": vm.total, "used": vm.total - vm.available, "available": vm.available, "percent": vm.percent,
                    "total_h": _human(vm.total), "used_h": _human(vm.total - vm.available), "available_h": _human(vm.available),
                    "swap_used_h": _human(sw.used), "swap_percent": sw.percent,
                    "by_category": by_cat, "by_category_h": {k: _human(v) for k, v in by_cat.items()}},
            "disk": {"percent": disk.percent, "free_h": _human(disk.free), "total_h": _human(disk.total)} if disk else None,
            "net": {"down_h": _human(rate[0]) + "/s", "up_h": _human(rate[1]) + "/s"},
            "gpu": gpus,
            "uptime_h": round((now - psutil.boot_time()) / 3600, 1),
            "processes": procs[:80],
            "process_count": sum(g["count"] for g in procs),
            "history": hist,
            "prefs": self.prefs(),
        }

    # ---------- actions ----------
    def close(self, key: str) -> dict:
        """Ferme toutes les instances d'un programme (clé « nom|catégorie »). Jamais l'IA ni le système."""
        if not psutil:
            return {"error": "psutil manquant."}
        name, _, cat = key.partition("|")
        targets = [g for g in self.processes() if g["key"] == key]
        if not targets:
            return {"result": "Ce programme n'est plus ouvert.", "freed": 0}
        g = targets[0]
        if not g["closable"]:
            return {"error": "Programme protégé : " + ("composant de l'IA." if cat == "ia" else "indispensable à Windows.")}
        before = psutil.virtual_memory().available
        procs = []
        for pid in g["pids"]:
            try:
                procs.append(psutil.Process(pid))
            except psutil.NoSuchProcess:
                pass
        denied = 0
        mine = []
        for p in procs:
            try:
                p.terminate()
                mine.append(p)
            except psutil.AccessDenied:
                denied += 1            # processus d'un autre compte ou lancé en administrateur
            except Exception:
                pass
        try:
            _, alive = psutil.wait_procs(mine, timeout=3)
        except (psutil.AccessDenied, psutil.Error):
            alive = [p for p in mine if p.is_running()]
        for p in alive:
            try:
                p.kill()
            except Exception:
                denied += 1
        time.sleep(0.4)
        freed = max(0, psutil.virtual_memory().available - before)
        if denied and denied >= len(procs):
            return {"error": f"Windows refuse de fermer {g['label'] or g['name']} : il a été lancé en administrateur (ferme-le toi-même)."}
        extra = f" ({denied} protégé(s) par Windows, laissé(s) ouvert(s))" if denied else ""
        return {"result": f"{g['label'] or g['name']} fermé ({g['count'] - denied} processus){extra}.", "freed": freed, "freed_h": _human(freed)}

    def trim_memory(self) -> dict:
        """Vide les mémoires de travail de tous les programmes (Windows) : la RAM est rendue au système,
        les programmes rechargent seulement ce dont ils ont besoin."""
        if not WINDOWS or not psutil:
            return {"result": "Disponible sous Windows uniquement.", "freed": 0, "freed_h": "0 o"}
        import ctypes
        before = psutil.virtual_memory().available
        psapi, k32 = ctypes.WinDLL("psapi"), ctypes.WinDLL("kernel32")
        count = 0
        for p in psutil.process_iter(["pid"]):
            h = k32.OpenProcess(0x0400 | 0x0100, False, p.info["pid"])  # QUERY_INFORMATION | SET_QUOTA
            if h:
                if psapi.EmptyWorkingSet(h):
                    count += 1
                k32.CloseHandle(h)
        time.sleep(0.6)
        freed = max(0, psutil.virtual_memory().available - before)
        return {"result": f"Mémoire de travail vidée pour {count} programmes.", "freed": freed, "freed_h": _human(freed)}

    # ---------- plan d'alimentation (Windows) ----------
    def power_plans(self) -> dict:
        if not WINDOWS:
            return {"plans": [], "active": ""}
        r = subprocess.run(["powercfg", "/list"], capture_output=True, text=True, creationflags=NO_WINDOW,
                           encoding="mbcs", errors="replace", timeout=30)
        plans, active = [], ""
        for line in r.stdout.splitlines():
            if ":" in line and "(" in line and "-" in line:
                guid = line.split(":", 1)[1].strip().split()[0]
                name = line[line.find("(") + 1:line.rfind(")")]
                plans.append({"guid": guid, "name": name})
                if line.rstrip().endswith("*"):
                    active = guid
        return {"plans": plans, "active": active}

    def set_power_plan(self, guid: str) -> str:
        if not WINDOWS:
            return "Disponible sous Windows uniquement."
        if guid == "max":
            # « Performances optimales » si on peut la créer, sinon « Performances élevées »
            r = subprocess.run(["powercfg", "-duplicatescheme", "e9a42b02-d5df-448d-aa00-03f14749eb61"],
                               capture_output=True, text=True, creationflags=NO_WINDOW, encoding="mbcs", errors="replace", timeout=30)
            new = next((w for w in r.stdout.split() if w.count("-") == 4), "")
            guid = new or "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c"
        r = subprocess.run(["powercfg", "/setactive", guid], capture_output=True, text=True, errors="replace", creationflags=NO_WINDOW, timeout=30)
        return "Plan d'alimentation changé." if r.returncode == 0 else "Impossible de changer le plan d'alimentation."

    # ---------- Mode IA ----------
    def ia_mode(self, on: bool, close_keys: list[str] | None = None, power: bool = True, trim: bool = True) -> dict:
        report, freed = [], 0
        if on:
            auto = set(self.prefs().get("auto_close", []))
            keys = set(close_keys or [])
            for g in self.processes():
                if g["closable"] and (g["key"] in keys or g["name"].lower() in auto):
                    r = self.close(g["key"])
                    if r.get("result"):
                        report.append(r["result"])
                        freed += r.get("freed", 0)
            if trim:
                t = self.trim_memory()
                freed += t.get("freed", 0)
                report.append(t["result"])
            if power and WINDOWS:
                plans = self.power_plans()
                self.save_prefs(power_plan_before=plans.get("active", ""))
                report.append(self.set_power_plan("max"))
            self.save_prefs(ia_mode=True)
        else:
            before = self.prefs().get("power_plan_before")
            if before and WINDOWS:
                report.append(self.set_power_plan(before))
            self.save_prefs(ia_mode=False)
            report.append("Mode normal rétabli.")
        return {"result": " ".join(report) or "Rien à faire.", "freed": freed, "freed_h": _human(freed), "ia_mode": on}

    # ---------- Docker / WSL : plafond de mémoire ----------
    def wsl_config(self) -> dict:
        path = Path.home() / ".wslconfig"
        mem, cpus = "", ""
        if path.exists():
            for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
                k, _, v = line.partition("=")
                if k.strip().lower() == "memory":
                    mem = v.strip()
                if k.strip().lower() == "processors":
                    cpus = v.strip()
        return {"path": str(path), "exists": path.exists(), "memory": mem, "processors": cpus, "windows": WINDOWS}

    def set_wsl_memory(self, gb: int, processors: int | None = None) -> str:
        """Écrit memory= (et processors=) dans la section [wsl2] de .wslconfig, sans toucher au reste."""
        path = Path.home() / ".wslconfig"
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines() if path.exists() else []
        if not any(l.strip().lower() == "[wsl2]" for l in lines):
            lines = ["[wsl2]"] + lines
        values = {"memory": f"{int(gb)}GB"} if gb else {}
        if processors:
            values["processors"] = str(int(processors))
        out, in_wsl2, written = [], False, set()
        for l in lines:
            s = l.strip().lower()
            if s.startswith("["):
                if in_wsl2:
                    out += [f"{k}={v}" for k, v in values.items() if k not in written]
                    written |= set(values)
                in_wsl2 = s == "[wsl2]"
            k = s.partition("=")[0].strip()
            if in_wsl2 and k in values:
                out.append(f"{k}={values[k]}")
                written.add(k)
                continue
            out.append(l)
        if in_wsl2:
            out += [f"{k}={v}" for k, v in values.items() if k not in written]
        path.write_text("\n".join(out) + "\n", encoding="utf-8")
        return (f"Docker/WSL limité à {gb} Go. Pris en compte au prochain redémarrage de Docker "
                "(bouton « Redémarrer WSL » ou redémarrage du PC).")

    def restart_wsl(self) -> str:
        if not WINDOWS:
            return "Disponible sous Windows uniquement."
        subprocess.run(["wsl", "--shutdown"], capture_output=True, creationflags=NO_WINDOW, timeout=60)
        return "WSL redémarré : Docker Desktop repart tout seul avec la nouvelle limite (relance-le s'il ne revient pas)."

    # ---------- diagnostic ----------
    def diagnostic(self, extra: dict) -> list[dict]:
        """Vérifie tout ce dont l'IA a besoin. extra : résultats calculés par le serveur (Ollama, modèle...)."""
        checks = []

        def add(name, ok, detail, fix=""):
            checks.append({"name": name, "status": "ok" if ok is True else ("warn" if ok is None else "fail"),
                           "detail": detail, "fix": fix})

        checks.extend(extra.get("first", []))
        gpus = self.gpu()
        add("Carte graphique", bool(gpus) or None,
            f"{gpus[0]['name']} : {gpus[0]['mem_total_mb'] / 1024:.0f} Go de mémoire" if gpus else "nvidia-smi introuvable",
            "" if gpus else "Installe ou mets à jour le pilote NVIDIA.")
        if psutil:
            vm = psutil.virtual_memory()
            add("Mémoire vive", vm.total >= 30 * 1024**3 or None, f"{_human(vm.total)} au total, {_human(vm.available)} libres",
                "" if vm.total >= 30 * 1024**3 else "Avec moins de 32 Go, garde un modèle qui tient sur la carte graphique (onglet Modèles).")
            d = psutil.disk_usage(str(self.root.anchor or "/"))
            add("Espace disque", d.free > 15 * 1024**3 or None, f"{_human(d.free)} libres", "Libère de l'espace (15 Go conseillés).")
        else:
            add("psutil", False, "bibliothèque manquante", "Relance setup_env.bat.")
        node = shutil.which("node")
        add("Node.js (serveurs MCP)", bool(node) or None, node or "absent", "Setup-NoctysAI l'installe (winget OpenJS.NodeJS.LTS).")
        for mod, label in (("psutil", "psutil (surveillance du système)"),
                           ("playwright", "Playwright (navigateur de la VM)"), ("ddgs", "Recherche DuckDuckGo")):
            try:
                __import__(mod)
                add(label, True, "installé")
            except Exception:
                add(label, None, "non installé", "Relance setup_env.bat.")
        checks.extend(extra.get("last", []))
        return checks
