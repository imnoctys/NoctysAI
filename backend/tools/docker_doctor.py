"""Diagnostic et réparation de Docker Desktop (sandbox et bureau virtuel de l'IA).

Cause la plus fréquente de « failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine » :
Docker Desktop n'est pas lancé, ou il est bloqué à son premier écran (conditions d'utilisation),
ou WSL 2 manque, ou la virtualisation est coupée dans le BIOS (SVM sur les Ryzen).

diagnose() fait le point en quelques secondes ; repair() corrige ce qui peut l'être tout seul
(démarrage, redémarrage de WSL, mise à jour de WSL, construction des images) et dit précisément
quoi faire pour le reste. La progression est lisible dans self.job pendant la réparation.
"""
from __future__ import annotations

import asyncio
import base64
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

WINDOWS = sys.platform == "win32"
NO_WINDOW = 0x08000000 if WINDOWS else 0
DOCKER_DESKTOP = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Docker" / "Docker" / "Docker Desktop.exe"
IMAGES = [("local-agent-sandbox", "sandbox", "Sandbox (exécution du code)"),
          ("local-agent-vm-desktop", "vm_sandbox", "Bureau virtuel")]


def context_hash(path: Path) -> str:
    """Empreinte du dossier d'une image (Dockerfile et fichiers copiés) : elle change si l'image doit être refaite."""
    import hashlib
    h = hashlib.sha256()
    if path.is_dir():
        for f in sorted(p for p in path.rglob("*") if p.is_file() and "__pycache__" not in p.parts):
            h.update(f.relative_to(path).as_posix().encode())
            h.update(f.read_bytes())
    return h.hexdigest()


def _hash_file(root: Path) -> Path:
    return root / "_mises_a_jour" / "images.json"


def built_hashes(root: Path) -> dict:
    import json
    try:
        return json.loads(_hash_file(root).read_text(encoding="utf-8"))
    except Exception:
        return {}


def save_built_hash(root: Path, tag: str, value: str):
    import json
    data = built_hashes(root)
    data[tag] = value
    _hash_file(root).parent.mkdir(parents=True, exist_ok=True)
    _hash_file(root).write_text(json.dumps(data, indent=2), encoding="utf-8")


def _run(cmd: list[str], timeout: int = 30) -> tuple[int, str]:
    try:
        r = subprocess.run(cmd, capture_output=True, timeout=timeout, creationflags=NO_WINDOW)
        raw = r.stdout + r.stderr
        # wsl.exe écrit en UTF-16 : on enlève les octets nuls avant de décoder
        text = raw.replace(b"\x00", b"").decode("utf-8", "replace") if b"\x00" in raw else raw.decode("utf-8", "replace")
        return r.returncode, text.strip()
    except FileNotFoundError:
        return 127, "introuvable"
    except subprocess.TimeoutExpired:
        return 124, "temps dépassé"
    except Exception as e:  # noqa: BLE001
        return 1, str(e)


def _ps(script: str, timeout: int = 30) -> tuple[int, str]:
    return _run(["powershell", "-NoProfile", "-NonInteractive", "-Command", script], timeout)


class DockerDoctor:
    def __init__(self, root: Path):
        self.root = root
        self.job: dict = {"status": "idle", "steps": [], "started": 0}

    # ---------------- diagnostic ----------------
    def engine_up(self) -> bool:
        return shutil.which("docker") is not None and _run(["docker", "info"], 15)[0] == 0

    def diagnose(self) -> dict:
        checks = []

        def add(cid, label, ok, detail, fix=""):
            checks.append({"id": cid, "label": label, "ok": ok, "detail": detail, "fix": fix})

        cli = shutil.which("docker")
        installed = bool(cli) or (WINDOWS and DOCKER_DESKTOP.exists())
        add("installed", "Docker Desktop installé", installed, cli or (str(DOCKER_DESKTOP) if installed else "absent"),
            "Relance Setup-NoctysAI (il l'installe), ou docker.com/products/docker-desktop.")
        if WINDOWS:
            code, out = _ps("$c=Get-CimInstance Win32_ComputerSystem; $p=Get-CimInstance Win32_Processor | Select-Object -First 1;"
                            "\"$($c.HypervisorPresent)|$($p.VirtualizationFirmwareEnabled)\"")
            hyp, fw = (out.split("|") + ["", ""])[:2] if code == 0 else ("", "")
            virt = hyp.strip() == "True" or fw.strip() == "True"
            add("virt", "Virtualisation activée", virt if out else None,
                "active" if virt else ("coupée dans le BIOS" if out else "inconnu"),
                "Active « SVM Mode » (AMD) ou « Intel VT-x » dans le BIOS, puis redémarre le PC.")
            # « wsl --version » qui ne répond plus = erreur « DockerDesktop/Wsl/CommandTimedOut » de Docker Desktop
            t0 = time.time()
            code, out = _run(["wsl", "--version"], 15)
            slow = time.time() - t0
            # Docker Desktop abandonne au bout de quelques secondes : « lent » compte déjà comme bloqué
            hung = code == 124 or slow > 6
            if hung:
                add("wsl_hung", "WSL répond", False,
                    "bloqué (wsl --version ne répond pas)" if code == 124 else f"très lent ({slow:.0f} s pour wsl --version)",
                    "Le bouton Réparer arrête les processus WSL bloqués, relance ses services (autorisation "
                    "administrateur), puis met WSL à jour. Si ça persiste : redémarre le PC.")
            code, out = _run(["wsl", "--status"], 20) if not hung else (0, "")
            wsl_ok = code == 0
            add("wsl", "WSL 2 installé", wsl_ok if not hung else None,
                "présent" if wsl_ok and not hung else ("inconnu (WSL bloqué)" if hung else "absent ou à mettre à jour"),
                "Le bouton Réparer lance « wsl --install » (autorisation administrateur, puis redémarrage du PC).")
            code, out = _ps("@(Get-Process -Name 'Docker Desktop','com.docker.backend' -ErrorAction SilentlyContinue).Count")
            running = code == 0 and out.strip().isdigit() and int(out.strip()) > 0
            add("desktop", "Docker Desktop lancé", running, "en cours" if running else "fermé",
                "Le bouton Réparer le démarre et attend qu'il soit prêt.")
            code, out = _ps("(Get-Service com.docker.service -ErrorAction SilentlyContinue).Status")
            if out.strip():
                add("service", "Service Docker Desktop", out.strip() == "Running" if running else None, out.strip(),
                    "Le bouton Réparer le relance (autorisation administrateur).")
            code, out = _run(["wsl", "-l", "-v"], 20) if not hung else (1, "")
            if code == 0 and installed:
                has = "docker-desktop" in out
                add("distro", "Machine Linux de Docker (WSL)", has if running else None, "présente" if has else "absente",
                    "Docker Desktop la recrée à son démarrage ; sinon « Réinstaller de zéro ».")
            code, out = _ps("[math]::Round((Get-PSDrive C).Free / 1GB, 1)")
            try:
                free = float(out.strip().replace(",", "."))
                add("disk", "Place libre sur C:", free >= 10, f"{free:g} Go", "Libère au moins 10 Go (Docker a besoin de place pour ses images).")
            except ValueError:
                pass
        if cli:
            code, out = _run(["docker", "context", "show"], 10)
            ctx = out.strip() if code == 0 else ""
            if ctx:
                add("context", "Contexte Docker", ctx in ("desktop-linux", "default"), ctx,
                    "Le bouton Réparer revient au contexte « desktop-linux » de Docker Desktop.")
        up = self.engine_up()
        add("engine", "Moteur Docker joignable", up, "répond" if up else "ne répond pas",
            "Souvent : Docker Desktop attend que tu acceptes ses conditions à son premier lancement. "
            "Ouvre-le, accepte, puis relance la réparation.")
        known = built_hashes(self.root)
        for tag, ctx, label in IMAGES:
            have = up and _run(["docker", "image", "inspect", tag], 15)[0] == 0
            stale = have and tag in known and known[tag] != context_hash(self.root / ctx)
            add(f"image:{tag}", f"Image « {label} »", (have and not stale) if up else None,
                ("à mettre à jour (fichiers modifiés)" if stale else "construite") if have
                else ("à construire" if up else "moteur arrêté"),
                f"Le bouton Réparer la construit (docker build -t {tag} ./{ctx}).")
        ok = all(c["ok"] for c in checks if c["ok"] is not None)
        return {"ok": ok, "checks": checks, "job": self.job}

    # ---------------- réparation ----------------
    def _step(self, label: str, status: str = "run", detail: str = ""):
        steps = self.job["steps"]
        if steps and steps[-1]["label"] == label:
            steps[-1].update(status=status, detail=detail)
        else:
            steps.append({"label": label, "status": status, "detail": detail})

    async def _wait_engine(self, seconds: int, label: str) -> bool:
        t0 = time.time()
        while time.time() - t0 < seconds:
            if await asyncio.to_thread(self.engine_up):
                return True
            self._step(label, "run", f"{int(time.time() - t0)} s sur {seconds}")
            await asyncio.sleep(3)
        return False

    async def repair(self, build: bool = True) -> dict:
        if self.job.get("status") == "running":
            return self.job
        self.job = {"status": "running", "steps": [], "started": time.time(), "advice": []}
        try:
            await self._repair(build)
        except Exception as e:  # noqa: BLE001
            self._step("Erreur inattendue", "fail", str(e))
            self.job["status"] = "error"
        if self.job["status"] == "running":
            self.job["status"] = "done"
        self.job["finished"] = time.time()
        return self.job

    async def _repair(self, build: bool):
        diag = await asyncio.to_thread(self.diagnose)
        by = {c["id"]: c for c in diag["checks"]}
        advice = self.job["advice"]
        if not by["installed"]["ok"]:
            if WINDOWS and shutil.which("winget"):
                self._step("Installation de Docker Desktop (winget)")
                code, _ = await asyncio.to_thread(_run, ["winget", "install", "-e", "--id", "Docker.DockerDesktop",
                                                         "--accept-package-agreements", "--accept-source-agreements",
                                                         "--silent", "--disable-interactivity"], 1800)
                self._step("Installation de Docker Desktop (winget)", "ok" if code == 0 else "fail", f"code {code}")
                advice.append("Docker Desktop vient d'être installé : redémarre le PC, puis relance la réparation.")
            else:
                self._step("Docker Desktop absent", "fail", "installe-le depuis docker.com")
            self.job["status"] = "error"
            return
        if by.get("virt", {}).get("ok") is False:
            self._step("Virtualisation coupée", "fail", "à activer dans le BIOS")
            advice.append("Redémarre, entre dans le BIOS (Suppr ou F2 au démarrage), active « SVM Mode » "
                          "(menu Advanced / CPU Configuration), enregistre, puis relance la réparation.")
            self.job["status"] = "error"
            return
        if WINDOWS and by.get("wsl_hung", {}).get("ok") is False:
            if not await self._unstick_wsl():
                advice.append("WSL reste bloqué même après relance de ses services : redémarre le PC (c'est la seule "
                              "façon de libérer la machine virtuelle de Windows), puis relance la réparation. "
                              "Si ça recommence : Microsoft Store → « Windows Subsystem for Linux » → Mettre à jour.")
                self.job["status"] = "reboot"
                return
            diag = await asyncio.to_thread(self.diagnose)
            by = {c["id"]: c for c in diag["checks"]}
        if WINDOWS and not by.get("wsl", {}).get("ok", True):
            self._step("Installation de WSL 2 (autorisation administrateur)")
            # Fenêtre d'autorisation Windows : l'utilisateur accepte lui-même
            code, out = await asyncio.to_thread(_ps, "try { $p = Start-Process wsl -ArgumentList '--install','--no-distribution' "
                                                     "-Verb RunAs -Wait -PassThru -WindowStyle Hidden; exit $p.ExitCode } "
                                                     "catch { exit 1 }", 1200)
            self._step("Installation de WSL 2 (autorisation administrateur)", "ok" if code == 0 else "fail",
                       "terminée" if code == 0 else "refusée ou en échec")
            advice.append("WSL 2 vient d'être installé : redémarre le PC, puis relance la réparation.")
            self.job["status"] = "error" if code != 0 else "reboot"
            return
        if by.get("context", {}).get("ok") is False:
            self._step("Retour au contexte Docker Desktop")
            code, out = await asyncio.to_thread(_run, ["docker", "context", "use", "desktop-linux" if WINDOWS else "default"], 20)
            self._step("Retour au contexte Docker Desktop", "ok" if code == 0 else "fail", out[-120:])
            by["engine"]["ok"] = await asyncio.to_thread(self.engine_up)
        if WINDOWS and by.get("service", {}).get("ok") is False:
            self._step("Relance du service Docker Desktop (autorisation administrateur)")
            code, _ = await asyncio.to_thread(_ps, "try { Start-Process powershell -ArgumentList '-NoProfile','-Command',"
                                                   "'Restart-Service com.docker.service -Force' -Verb RunAs -Wait -WindowStyle Hidden; exit 0 } "
                                                   "catch { exit 1 }", 180)
            self._step("Relance du service Docker Desktop (autorisation administrateur)", "ok" if code == 0 else "skip",
                       "fait" if code == 0 else "refusé")
        if not by["engine"]["ok"]:
            if WINDOWS:
                self._step("Mise à jour de WSL")
                code, _ = await asyncio.to_thread(_run, ["wsl", "--update"], 600)
                self._step("Mise à jour de WSL", "ok" if code == 0 else "skip", "à jour" if code == 0 else "non nécessaire")
                if by.get("desktop", {}).get("ok"):
                    # Lancé mais bloqué : redémarrage propre de Docker Desktop et de WSL
                    self._step("Redémarrage de Docker Desktop (bloqué)")
                    await asyncio.to_thread(_ps, "Get-Process 'Docker Desktop','com.docker.backend','com.docker.build' "
                                                 "-ErrorAction SilentlyContinue | Stop-Process -Force", 60)
                    await asyncio.to_thread(_run, ["wsl", "--shutdown"], 60)
                    await asyncio.sleep(3)
                    self._step("Redémarrage de Docker Desktop (bloqué)", "ok", "")
                self._step("Démarrage de Docker Desktop")
                if DOCKER_DESKTOP.exists():
                    from tools import docker_launch
                    docker_launch.start()   # jamais deux fois (sinon erreur « launcher.lock »)
            ok = await self._wait_engine(180, "Démarrage de Docker Desktop")
            self._step("Démarrage de Docker Desktop", "ok" if ok else "fail", "prêt" if ok else "ne répond toujours pas")
            if not ok:
                advice.append("Docker Desktop est lancé mais son moteur ne répond pas. Ouvre sa fenêtre : s'il "
                              "demande d'accepter ses conditions ou de se connecter, fais-le (la connexion est "
                              "facultative : « Skip »), attends « Engine running » en bas à gauche, puis relance.")
                advice.append("Toujours bloqué ? Bouton « Réinstaller de zéro » ci-dessous : il désinstalle Docker Desktop, "
                              "efface sa machine Linux et ses réglages, le réinstalle puis reconstruit les images de l'IA.")
                self.job["status"] = "error"
                return
        else:
            self._step("Moteur Docker", "ok", "répond")
        if build:
            known = built_hashes(self.root)
            for tag, ctx, label in IMAGES:
                current = context_hash(self.root / ctx)
                if _run(["docker", "image", "inspect", tag], 15)[0] == 0 and known.get(tag, current) == current:
                    self._step(f"Image « {label} »", "ok", "déjà construite et à jour")
                    continue
                await self._build(tag, ctx, label)
        if any(s["status"] == "fail" for s in self.job["steps"]):
            self.job["status"] = "error"

    async def repair_wsl(self) -> dict:
        """Réparation de WSL seule (bouton « Réparer WSL »), en tâche suivie comme les autres."""
        self.job = {"status": "running", "steps": [], "started": time.time(), "advice": [], "mode": "wsl", "log": []}
        ok = await self._unstick_wsl()
        try:
            result = (self.root / "logs" / "reparer_wsl.resultat").read_text(encoding="ascii", errors="ignore").strip()
        except OSError:
            result = ""
        if result == "reboot":
            self.job["status"] = "reboot"
            self.job["advice"].append("Redémarre le PC pour terminer la réparation de WSL, puis relance NoctysAI.")
        else:
            self.job["status"] = "done" if ok else "error"
            if not ok:
                self.job["advice"].append("WSL reste bloqué : redémarre le PC. Si ça recommence : Microsoft Store → "
                                          "« Windows Subsystem for Linux » → Mettre à jour, ou reparer_wsl.bat.")
        self.job["ended"] = time.time()
        return self.job

    async def _unstick_wsl(self) -> bool:
        """WSL ne répond plus (wsl --version bloqué : « DockerDesktop/Wsl/CommandTimedOut ») : on lance
        outils/reparer_wsl.ps1 en administrateur (une seule fenêtre d'autorisation) : arrêt forcé de WSL,
        relance des services (WSLService, LxssManager, vmcompute, hns), fonctionnalités Windows, mise à jour de
        WSL, puis réinitialisation réseau si besoin. Il écrit son résultat dans logs/reparer_wsl.resultat."""
        label = "Réparation de WSL (autorisation administrateur)"
        self._step(label)
        script = self.root / "outils" / "reparer_wsl.ps1"
        result_file = self.root / "logs" / "reparer_wsl.resultat"
        try:
            result_file.unlink(missing_ok=True)
        except OSError:
            pass
        code, _ = await asyncio.to_thread(
            _ps, f"try {{ $p = Start-Process powershell -Verb RunAs -Wait -PassThru -WindowStyle Hidden "
                 f"-ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','\"{script}\"','-NoPause'; exit $p.ExitCode }} "
                 "catch { exit 5 }", 1500)
        try:
            result = result_file.read_text(encoding="ascii", errors="ignore").strip()
        except OSError:
            result = ""
        try:
            for line in (self.root / "logs" / "reparer_wsl.log").read_text(encoding="utf-8-sig", errors="replace").splitlines()[-12:]:
                self.job.setdefault("log", []).append(line)
        except OSError:
            pass
        if code == 5 or not result:
            self._step(label, "fail", "autorisation refusée" if code == 5 else "pas de résultat")
            return False
        if result == "reboot":
            self._step(label, "fail", "redémarre le PC pour terminer")
            return False
        ok = result == "ok"
        self._step(label, "ok" if ok else "fail", "WSL répond de nouveau" if ok else "toujours bloqué")
        return ok

    # ---------------- désinstaller / réinstaller de zéro ----------------
    async def reinstall(self, remove_data: bool = True, reinstall: bool = True) -> dict:
        if self.job.get("status") == "running":
            return self.job
        self.job = {"status": "running", "steps": [], "started": time.time(), "advice": [],
                    "mode": "reinstall" if reinstall else "uninstall"}
        try:
            await self._reinstall(remove_data, reinstall)
        except Exception as e:  # noqa: BLE001
            self._step("Erreur inattendue", "fail", str(e))
            self.job["status"] = "error"
        if self.job["status"] == "running":
            self.job["status"] = "done"
        self.job["finished"] = time.time()
        return self.job

    async def _reinstall(self, remove_data: bool, reinstall: bool):
        advice = self.job["advice"]
        if not WINDOWS:
            self._step("Réinstallation", "fail", "disponible sous Windows uniquement")
            self.job["status"] = "error"
            return
        if not shutil.which("winget"):
            self._step("winget introuvable", "fail", "mets à jour « App Installer » depuis le Microsoft Store")
            self.job["status"] = "error"
            return
        self._step("Arrêt de Docker Desktop et de WSL")
        await asyncio.to_thread(_ps, "Get-Process 'Docker Desktop','com.docker.*','vpnkit*','docker*' -ErrorAction SilentlyContinue | "
                                     "Stop-Process -Force", 60)
        await asyncio.to_thread(_run, ["wsl", "--shutdown"], 60)
        self._step("Arrêt de Docker Desktop et de WSL", "ok", "")
        self._step("Désinstallation de Docker Desktop (autorisation administrateur)")
        code, out = await asyncio.to_thread(_run, ["winget", "uninstall", "-e", "--id", "Docker.DockerDesktop", "--silent",
                                                   "--accept-source-agreements", "--disable-interactivity"], 1800)
        gone = not DOCKER_DESKTOP.exists()
        self._step("Désinstallation de Docker Desktop (autorisation administrateur)", "ok" if gone or code == 0 else "fail",
                   "désinstallé" if gone or code == 0 else out[-160:])
        if remove_data:
            self._step("Effacement de la machine Linux et des réglages de Docker")
            for distro in ("docker-desktop", "docker-desktop-data"):
                await asyncio.to_thread(_run, ["wsl", "--unregister", distro], 120)
            for env, sub in (("APPDATA", "Docker"), ("APPDATA", "Docker Desktop"), ("LOCALAPPDATA", "Docker")):
                base = os.environ.get(env)
                if base:
                    shutil.rmtree(Path(base) / sub, ignore_errors=True)
            # Dossier commun (droits administrateur) : la fenêtre d'autorisation de Windows s'affiche
            await asyncio.to_thread(_ps, "try { Start-Process powershell -ArgumentList '-NoProfile','-Command',"
                                         "'Remove-Item -Recurse -Force $env:ProgramData\\DockerDesktop -ErrorAction SilentlyContinue' "
                                         "-Verb RunAs -Wait -WindowStyle Hidden } catch {}", 300)
            self._step("Effacement de la machine Linux et des réglages de Docker", "ok", "tout est parti")
            advice.append("Les images de l'IA ont été effacées avec Docker : elles sont reconstruites après la réinstallation.")
        if not reinstall:
            advice.append("Docker Desktop est désinstallé. Sans lui, la sandbox fonctionne en mode local et le bureau "
                          "virtuel est indisponible. Pour le remettre : bouton « Réinstaller de zéro ».")
            return
        self._step("Installation de Docker Desktop (winget)")
        code, out = await asyncio.to_thread(_run, ["winget", "install", "-e", "--id", "Docker.DockerDesktop",
                                                   "--accept-package-agreements", "--accept-source-agreements",
                                                   "--silent", "--disable-interactivity"], 2400)
        ok = DOCKER_DESKTOP.exists()
        self._step("Installation de Docker Desktop (winget)", "ok" if ok else "fail", "installé" if ok else out[-160:])
        if not ok:
            self.job["status"] = "error"
            return
        self._step("Mise à jour de WSL")
        code, _ = await asyncio.to_thread(_run, ["wsl", "--update"], 600)
        self._step("Mise à jour de WSL", "ok" if code == 0 else "skip", "")
        self._step("Premier démarrage de Docker Desktop")
        from tools import docker_launch
        docker_launch.start()
        up = await self._wait_engine(420, "Premier démarrage de Docker Desktop")
        self._step("Premier démarrage de Docker Desktop", "ok" if up else "fail", "prêt" if up else "pas encore prêt")
        if not up:
            advice.append("Docker Desktop est réinstallé. Accepte ses conditions dans sa fenêtre (la connexion est "
                          "facultative), et si Windows le demande, redémarre le PC. Relance ensuite « Réparer » : "
                          "les images de l'IA seront reconstruites.")
            self.job["status"] = "reboot"
            return
        await asyncio.to_thread(_run, ["docker", "context", "use", "desktop-linux"], 20)
        for tag, ctx, label in IMAGES:
            await self._build(tag, ctx, label)
        if any(s["status"] == "fail" for s in self.job["steps"]):
            self.job["status"] = "error"

    async def _build(self, tag: str, ctx: str, label: str):
        name = f"Construction de l'image « {label} »"
        self._step(name, "run", "préparation")

        if ctx == "sandbox":
            try:   # langages choisis → listes lues par le Dockerfile
                from tools import languages
                languages.sync(self.root)
            except Exception:
                pass

        def work():
            p = subprocess.Popen(["docker", "build", "--progress=plain", "-t", tag, str(self.root / ctx)],
                                 stdout=subprocess.PIPE, stderr=subprocess.STDOUT, creationflags=NO_WINDOW)
            last = ""
            for raw in iter(p.stdout.readline, b""):
                line = raw.decode("utf-8", "replace").strip()
                m = re.match(r"#\d+ \[(?:[^\]]*?)(\d+)/(\d+)\] (.+)$", line)
                if m:
                    self._step(name, "run", f"étape {m.group(1)} sur {m.group(2)} : {m.group(3)[:70]}")
                if line:
                    last = line
            return p.wait(), last

        code, last = await asyncio.to_thread(work)
        if code == 0:
            save_built_hash(self.root, tag, context_hash(self.root / ctx))
        self._step(name, "ok" if code == 0 else "fail", "prête" if code == 0 else last[-160:])
