"""Installation graphique de NoctysAI (« Installer NoctysAI.bat »).

Moteur de l'assistant d'installation (outils/assistant_installation.ps1, vraie fenêtre Windows) qui le pilote par
l'API locale ci-dessous. Lancé seul, il ouvre aussi l'ancienne page (Chrome ou navigateur par défaut, jamais Edge). Étapes :
Bienvenue → Conditions (majorité + acceptation obligatoires) → Ta machine → Modèle → Options → Emplacement → Résumé →
Installation (vraies barres : octets, débit, temps restant) → Terminé.

Le travail lui-même est fait par outils/installateur.py (les mêmes étapes, testées) : cette page n'en est que l'écran.
Serveur local sur 127.0.0.1 uniquement, port libre choisi au hasard, fermé à la fin.
"""
from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(ROOT / "backend"))
import installateur as I  # noqa: E402

PAGE = HERE / "setup" / "index.html"
STATE = {"phase": "config", "state": None, "machine": None, "extra": {"label": "", "lines": []}, "result": None}
TOKEN = os.environ.get("NOCTYS_SETUP_TOKEN") or os.urandom(12).hex()   # seule la fenêtre ouverte par ce programme peut piloter l'installation


def legal_version() -> str:
    try:
        return (ROOT / "legal" / "VERSION").read_text(encoding="utf-8").strip()
    except OSError:
        return ""


def legal_texts() -> dict:
    out = {}
    for k, f in (("conditions", "legal/CONDITIONS_UTILISATION.md"), ("confidentialite", "legal/CONFIDENTIALITE.md"),
                 ("licences", "legal/LICENCES_TIERS.md"), ("licence", "LICENSE")):
        try:
            out[k] = (ROOT / f).read_text(encoding="utf-8")
        except OSError:
            out[k] = ""
    return out


def machine() -> dict:
    if STATE["machine"] is None:
        STATE["machine"] = I.detect_machine()
    return STATE["machine"]


def info() -> dict:
    m = machine()
    vram, ram = m.get("vram", 0), m.get("ram", 0)
    models = []
    try:
        from model_catalog import ranked, recommend
        best = recommend(vram, ram, uncensored=True)["name"] if vram else ""
        for e in ranked(vram, ram, None)[:10]:
            if (e.get("roles") or [""])[0] == "embedding":
                continue
            models.append({"name": e["name"], "title": e["title"], "variant": e.get("variant", ""), "size": e["size_gb"],
                           "fit": e["fit"]["level"], "fit_text": e["fit"].get("text", ""), "uncensored": e.get("uncensored", False),
                           "desc": e.get("desc", ""), "best": e["name"] == best})
    except Exception as e:  # noqa: BLE001
        I.log(f"catalogue : {e}")
    noctys = []
    try:
        import noctys_models as N
        for k in N.recommended(vram, ram):
            f = N.BY_KEY[k]
            noctys.append({"key": k, "name": f["name"], "title": f["title"], "size": f["size_gb"], "role": f["role"]})
    except Exception as e:  # noqa: BLE001
        I.log(f"famille NoctysIA : {e}")
    try:
        version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    except OSError:
        version = ""
    return {"version": version, "root": str(ROOT), "legal_version": legal_version(), "legal": legal_texts(),
            "machine": {"gpu": m.get("gpu", ""), "vram": round(vram, 1), "ram": round(ram, 1), "cpu": m.get("cpu", ""),
                        "os": m.get("os", ""), "components": m.get("components", []),
                        "drives": [{"path": d["path"], "free": round(d["free"] / 1e9), "total": round(d["total"] / 1e9)} for d in m.get("drives", [])]},
            "models": models, "noctys": noctys, "components": components()}


def components() -> list:
    try:
        from tools import py_components as pc
        return [{"key": k, "label": c["label"], "desc": c["desc"], "mb": c["mb"], "default": c["default"], "needs": c.get("needs", [])}
                for k, c in pc.COMPONENTS.items() if not (c.get("windows_only") and not I.IS_WIN)]
    except Exception as e:  # noqa: BLE001
        I.log(f"composants : {e}")
        return []


def write_acceptance(data_dir: str):
    rec = json.dumps({"version": legal_version(), "adult": True, "at": time.time(), "via": "installation"}, ensure_ascii=False, indent=2)
    for base in {ROOT, Path(data_dir)} if data_dir else {ROOT}:
        try:
            (base / "memory").mkdir(parents=True, exist_ok=True)
            (base / "memory" / "legal.json").write_text(rec, encoding="utf-8")
        except OSError as e:
            I.log(f"acceptation : {e}")


def run_install(cfg: dict):
    I.CHOICES.update({"model": cfg.get("model", ""), "model_title": cfg.get("model_title", ""), "model_size": float(cfg.get("model_size") or 0),
                      "mode": "app", "data_dir": cfg.get("data_dir", "")})
    I.CHOICES["options"].update({k: bool(cfg.get("options", {}).get(k, True)) for k in ("docker", "mcp", "git")})
    I.CHOICES["options"]["images_later"] = True      # des minutes de Docker : après l'ouverture, sans faire attendre
    comps = [str(k) for k in (cfg.get("components") or [])]
    if "agent_web" in comps and "navigateur" not in comps:
        comps.insert(0, "navigateur")
    I.CHOICES["components"] = comps
    I.CHOICES["options"].update(chromium="navigateur" in comps, browser_use=False)
    state = I.State(I.build_plan())
    if cfg.get("noctys"):
        state.steps.insert(len(state.steps) - 1, I.Step("noctys", "Famille NoctysIA", "Les modèles sans filtre conseillés pour ta carte", 120))
    if cfg.get("autostart"):
        state.steps.insert(len(state.steps) - 1, I.Step("autostart", "Démarrage avec Windows", "Raccourci dans le dossier Démarrage", 1))
    STATE.update(state=state, phase="install")
    inst = I.Installer(state)
    try:
        write_acceptance(cfg.get("data_dir", ""))
        inst.run_all()
        lj = ROOT / "lancement.json"
        try:
            prefs = json.loads(lj.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            prefs = {}
        prefs.update({"mode": "app", "docker": bool(cfg.get("options", {}).get("docker", True)), "fermer": cfg.get("fermer", "arreter")})
        lj.write_text(json.dumps(prefs), encoding="utf-8")
        if cfg.get("noctys") and not state.critical:
            step_noctys(state)
        if cfg.get("autostart") and not state.critical:
            step_autostart(state)
    except Exception as e:  # noqa: BLE001
        import traceback
        I.log(traceback.format_exc())
        if state.step and state.step.status == "run":
            state.end("fail", f"erreur inattendue : {e}")
        state.critical = True
    state.finished_at = time.time()
    STATE.update(phase="done", result="fail" if state.critical else "ok")


def step_noctys(state):
    state.begin("noctys")
    py = I.venv_python()
    if not py.exists():
        return state.end("warn", "environnement Python absent : depuis l'application, Modèles → Famille NoctysIA")
    p = subprocess.Popen([str(py), str(ROOT / "outils" / "modeles_sans_filtre.py")], cwd=str(ROOT), stdout=subprocess.PIPE,
                         stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace",
                         creationflags=0x08000000 if I.IS_WIN else 0, env=dict(os.environ, PYTHONUTF8="1"))
    done = 0
    for raw in p.stdout:
        for line in raw.replace("\r", "\n").split("\n"):
            line = line.strip()
            if not line:
                continue
            state.line(line)
            if "%" in line:
                try:
                    pct = int(line.rsplit("%", 1)[0].split()[-1])
                    state.progress(frac=min(0.99, pct / 100), label=line[:90])
                except (ValueError, IndexError):
                    pass
            if "prêt" in line:
                done += 1
    code = p.wait()
    state.progress(frac=1.0)
    state.end("ok" if code == 0 and done else "warn", f"{done} modèle(s) NoctysIA prêt(s)" if done else "à finir depuis l'application (Modèles)")


def step_autostart(state):
    state.begin("autostart")
    if not I.IS_WIN:
        return state.end("skip", "seulement sous Windows")
    startup = Path(os.environ.get("APPDATA", "")) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup"
    exe = ROOT / "NoctysAI.exe"
    cible, args = "wscript.exe", f'"{ROOT / "NoctysAI.vbs"}"'
    try:
        if exe.exists() and subprocess.run([str(exe), "/essai"], timeout=15, creationflags=0x08000000).returncode == 0:
            cible, args = str(exe), ""
    except (OSError, subprocess.SubprocessError):
        pass      # Windows refuse le programme (contrôle intelligent des applications) : script habituel
    ps = (f"$s=(New-Object -ComObject WScript.Shell).CreateShortcut('{startup / 'NoctysAI.lnk'}');"
          f"$s.TargetPath='{cible}';$s.Arguments='{args}';$s.WorkingDirectory='{ROOT}';"
          f"$ico='{ROOT / 'static' / 'agent.ico'}';if(Test-Path $ico){{$s.IconLocation=$ico}};$s.Save()")
    code, _ = I.capture(["powershell", "-NoProfile", "-Command", ps], timeout=30)
    state.progress(frac=1.0)
    state.end("ok" if code == 0 else "warn", "NoctysAI s'ouvrira avec Windows" if code == 0 else "raccourci non créé")


def snapshot() -> dict:
    st = STATE["state"]
    out = {"phase": STATE["phase"], "result": STATE["result"]}
    if not st:
        return out
    with st.lock:
        steps = [{"key": s.key, "title": s.title, "desc": s.desc, "status": s.status, "detail": s.detail, "took": round(s.took)} for s in st.steps]
        cur = st.step
        out.update(steps=steps, current=cur.key if cur else "", label=st.label, frac=round(st.frac, 3), indet=bool(st.indet),
                   bytes_done=st.bytes_done, bytes_total=st.bytes_total, speed=st.speed, eta=st.eta(), overall=round(st.overall(), 3),
                   overall_eta=st.overall_eta(), elapsed=round(time.time() - st.started), lines=list(st.lines)[-8:])
    return out


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype="application/json; charset=utf-8"):
        data = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False, default=str).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path in ("/", "/index.html"):
            return self._send(200, PAGE.read_bytes(), "text/html; charset=utf-8")
        if self.path.startswith("/static/") and ".." not in self.path:
            f = ROOT / self.path.lstrip("/").split("?")[0]
            if f.is_file():
                ct = {".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".css": "text/css", ".js": "application/javascript"}.get(f.suffix, "application/octet-stream")
                return self._send(200, f.read_bytes(), ct)
        if self.path == "/api/info":
            return self._send(200, info())
        if self.path == "/api/state":
            return self._send(200, snapshot())
        self._send(404, {"error": "introuvable"})

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        try:
            body = json.loads(self.rfile.read(n).decode("utf-8") or "{}") if n else {}
        except ValueError:
            body = {}
        if body.get("token") != TOKEN:
            return self._send(403, {"error": "refusé"})
        if self.path == "/api/start":
            acc = body.get("accept") or {}
            if not (acc.get("adult") and acc.get("conditions") and acc.get("confidentialite")):
                return self._send(400, {"error": "Les conditions doivent être acceptées."})
            if STATE["phase"] != "config":
                return self._send(200, {"ok": True})
            threading.Thread(target=run_install, args=(body,), daemon=True).start()
            return self._send(200, {"ok": True})
        if self.path == "/api/launch":
            if I.IS_WIN:
                subprocess.Popen(["wscript.exe", str(ROOT / "NoctysAI.vbs")], creationflags=0x00000008)
            threading.Timer(1.5, lambda: os._exit(0)).start()
            return self._send(200, {"ok": True})
        if self.path == "/api/quit":
            threading.Timer(0.5, lambda: os._exit(2 if STATE["phase"] == "config" else 0)).start()
            return self._send(200, {"ok": True})
        self._send(404, {"error": "introuvable"})


def free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def open_window(url: str):
    if I.IS_WIN:
        for exe in (Path(os.environ.get("ProgramFiles", "")) / "Google/Chrome/Application/chrome.exe",
                    Path(os.environ.get("LOCALAPPDATA", "")) / "Google/Chrome/Application/chrome.exe"):
            if exe.exists():
                prof = Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "NoctysAI" / "installation"
                prof.mkdir(parents=True, exist_ok=True)
                (prof / "First Run").touch()
                subprocess.Popen([str(exe), f"--app={url}", f"--user-data-dir={prof}", "--window-size=1080,760",
                                  "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync"])
                return
    import webbrowser
    webbrowser.open(url)


def main():
    I.LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(I.LOG_PATH, "w", encoding="utf-8") as f:
        f.write(f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] Installation graphique dans {ROOT} (Python {sys.version.split()[0]})\n")
    os.chdir(ROOT)
    threading.Thread(target=machine, daemon=True).start()   # détection pendant que la page s'affiche
    port = int(os.environ.get("NOCTYS_SETUP_PORT") or free_port())
    srv = ThreadingHTTPServer(("127.0.0.1", port), H)
    url = f"http://127.0.0.1:{port}/#{TOKEN}"
    print(f"\n  NoctysAI  |  installation : la fenêtre s'ouvre ({url.split('#')[0]})\n  Laisse cette fenêtre ouverte pendant l'installation.\n")
    if not os.environ.get("NOCTYS_SETUP_NO_WINDOW"):
        open_window(url)
    srv.serve_forever()


if __name__ == "__main__":
    main()
