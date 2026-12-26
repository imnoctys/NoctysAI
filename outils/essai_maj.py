"""Mise à jour réelle depuis l'application : l'ancienne version avec des données, puis la nouvelle, puis le retour en arrière.

  python outils/essai_maj.py <ancien NoctysAI-….zip> <nouveau NoctysAI-….zip> <dossier de travail vide>

Le zip est envoyé comme par l'interface (Réglages → Mises à jour). Le serveur doit redémarrer seul dans la nouvelle version, tout garder (réglages, rappels,
règles, souvenirs, conversations, connecteurs), chiffrer les clés qui étaient lisibles (Windows), et savoir revenir en arrière.
"""
from __future__ import annotations

import asyncio
import json
import os
import subprocess
import sys
import threading
import time
import urllib.request
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

OLD, NEW, WORK = (Path(a).resolve() for a in sys.argv[1:4])
WIN = os.name == "nt"
root, U = WORK / "NoctysAI", "http://127.0.0.1:8787"
SECRETS = ("tvly-SECRETCLE", "SECRETCONN", "SECRETMCP")
good = missed = 0


def t(name, ok, why=""):
    global good, missed
    good, missed = good + bool(ok), missed + (not ok)
    print(("OK   " if ok else "RATÉ ") + name + ("" if ok else f"  {str(why)[:400]}"), flush=True)
    return ok


def req(path, body=None, raw=None, timeout=60):
    data = raw if raw is not None else None if body is None else json.dumps(body).encode()
    r = urllib.request.Request(U + path, data, {"Content-Type": "application/zip" if raw else "application/json", "X-Agent-UI": "1"})
    return json.loads(urllib.request.urlopen(r, timeout=timeout).read())


def wait(fn, secs):
    t0 = time.time()
    while time.time() - t0 < secs:
        try:
            v = fn()
            if v:
                return v
        except Exception:  # noqa: BLE001
            pass
        time.sleep(.5)
    return None


def runs(version):
    return wait(lambda: (lambda h: h if h.get("version") == version and h.get("running", version) == version else None)(req("/health", timeout=3)), 240)


class Ollama(BaseHTTPRequestHandler):
    """Un faux modèle, juste assez pour qu'une conversation existe."""

    def log_message(self, *a):
        pass

    def reply(self, *lines):
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        for x in lines:
            self.wfile.write(json.dumps(x).encode() + b"\n")

    def do_GET(self):
        self.reply({"version": "0.17.0", "models": [{"name": "qwen3.5:9b", "model": "qwen3.5:9b", "size": 6_600_000_000, "details": {}}]})

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length") or 0))
        self.reply({"message": {"role": "assistant", "content": "Bien reçu."}, "done": False}, {"message": {"role": "assistant", "content": ""}, "done": True, "eval_count": 3})


async def say(text):
    import websockets
    seen = []
    async with websockets.connect("ws://127.0.0.1:8787/ws/chat", origin=U, proxy=None) as w:
        await w.send(json.dumps({"type": "user_message", "text": text, "content": text, "message": text}))
        while "idle" not in seen:
            seen.append(json.loads(await asyncio.wait_for(w.recv(), 40)).get("type"))
    return seen


def said(text):
    return any(text in f.read_text(encoding="utf-8", errors="ignore") for f in (root / "conversations").rglob("*.json"))


def readable():
    return sorted({f.name for f in (root / "memory").rglob("*.json") for s in SECRETS if s in f.read_text(encoding="utf-8", errors="ignore")})


threading.Thread(target=ThreadingHTTPServer(("127.0.0.1", 11434), Ollama).serve_forever, daemon=True).start()
zipfile.ZipFile(OLD).extractall(WORK)
(root / "memory").mkdir(exist_ok=True)
(root / "memory" / "legal.json").write_text(json.dumps({"version": (root / "legal" / "VERSION").read_text().strip(), "adult": True, "at": 1}), encoding="utf-8")
(root / "lancement.json").write_text('{"mode": "app", "docker": false, "fermer": "arreter"}', encoding="utf-8")
v_old, v_new = (root / "VERSION").read_text().strip(), zipfile.ZipFile(NEW).read("NoctysAI/VERSION").decode().strip()
py = root / "venv" / ("Scripts/python.exe" if WIN else "bin/python")
if WIN:
    subprocess.run([sys.executable, "-m", "venv", str(root / "venv")], check=True)
    subprocess.run([str(py), "-m", "pip", "install", "-q", "--disable-pip-version-check", "-r", str(root / "requirements.txt")], check=True)
else:
    py = Path(sys.executable)
(root / "logs").mkdir(exist_ok=True)


def start():
    kw = {"creationflags": 0x00000200 | 0x08000000} if WIN else {"start_new_session": True}
    return subprocess.Popen([str(py), str(root / "outils" / "superviseur.py")], cwd=str(root), env=dict(os.environ, PYTHONUTF8="1"), stdout=open(WORK / "serveur.log", "a"), stderr=subprocess.STDOUT, **kw)


sup = start()
try:
    if not t(f"la {v_old} démarre", runs(v_old)):
        raise SystemExit
    req("/settings", {"search.tavily_key": SECRETS[0], "app.stop_on_close": False, "chat.personality": "amical"})
    req("/extensions/connectors", {"name": "maison", "base_url": "http://127.0.0.1:9", "auth": "bearer", "secret": SECRETS[1]})
    req("/extensions/mcp", {"name": "outils", "command": "node", "args": ["x"], "env": {"JETON": SECRETS[2]}, "enabled": False})
    req("/reminders", {"text": "Pizza", "when": "dans 3 heures"})
    req("/memory/remember", {"text": "Il préfère le thé"})
    req("/rules", {"text": "Réponds en français"})
    asyncio.run(say("Bonjour ancienne version"))
    t("une conversation existe", said("Bonjour ancienne version"))
    print("     clés lisibles sur le disque avant :", readable())

    t0 = time.time()
    print("     envoi du zip :", str(req("/update/upload", raw=NEW.read_bytes(), timeout=120))[:120])
    if not t(f"redémarrée seule en {v_new}", runs(v_new), req("/update/progress")):
        raise SystemExit
    print(f"     en {time.time() - t0:.0f} s")
    time.sleep(4)
    s = req("/settings")["values"]
    t("réglages gardés", s["app.stop_on_close"] is False and s["chat.personality"] == "amical" and s["search.tavily_key"], s.get("chat.personality"))
    t("rappel gardé", "Pizza" in json.dumps(req("/reminders")))
    t("règle gardée", "Réponds en français" in json.dumps(req("/rules"), ensure_ascii=False))
    t("souvenir gardé", "thé" in json.dumps(req("/memory"), ensure_ascii=False))
    t("connecteur gardé", any(x["name"] == "maison" for x in req("/extensions/connectors")["items"]))
    t("serveur MCP gardé", "outils" in json.dumps(req("/extensions/mcp")))
    left = readable()
    t("plus aucune clé lisible sur le disque" if WIN else "clés : rien à chiffrer hors de Windows", not left or not WIN, left)
    asyncio.run(say("Bonjour nouvelle version"))
    t("anciennes conversations gardées, et elle répond", said("Bonjour ancienne version") and said("Bonjour nouvelle version"))
    t("les nouveautés s'affichent", len(json.dumps(req("/update/notes"))) > 500)
    t("fermer la fenêtre : le réglage est transmis à NoctysAI.exe", json.loads((root / "lancement.json").read_text(encoding="utf-8")).get("fermer") == "arriere_plan")

    saves = [b["name"] for b in req("/update").get("backups", [])]
    t("une sauvegarde de l'ancienne version existe", saves)
    print("     retour en arrière :", str(req("/update/rollback", {"name": saves[0]}))[:120])
    t(f"retour à la {v_old}, redémarrée seule", runs(v_old), (root / "VERSION").read_text())
    time.sleep(3)
    t("et rien n'est perdu", said("Bonjour nouvelle version") and "Pizza" in json.dumps(req("/reminders")))
    z = zipfile.ZipFile(OLD)
    odd = [n for n in z.namelist() if n.startswith(("NoctysAI/backend/", "NoctysAI/static/", "NoctysAI/outils/")) and not n.endswith("/") and (not (root.parent / n).exists() or (root.parent / n).read_bytes() != z.read(n))]
    t("son code est exactement celui d'origine", not odd, odd[:8])
    t("les fichiers ajoutés par la nouvelle version sont partis", not (root / "backend" / "tool_docs.py").exists() or "NoctysAI/backend/tool_docs.py" in z.namelist())
    req("/update/upload", raw=NEW.read_bytes(), timeout=120)
    t(f"et on peut repasser en {v_new}", runs(v_new), (root / "VERSION").read_text())
finally:
    for f in ("plantage.log", "mise_a_jour.log", "app.log"):
        p = root / "logs" / f
        if missed and p.exists():
            print(f"--- {f}\n" + p.read_text(encoding="utf-8", errors="replace")[-2500:])
    if missed and (WORK / "serveur.log").exists():
        print("--- serveur.log\n" + (WORK / "serveur.log").read_text(encoding="utf-8", errors="replace")[-2500:])
    if WIN:
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(sup.pid)], capture_output=True)
        subprocess.run(["taskkill", "/F", "/T", "/IM", "NoctysAI.exe"], capture_output=True)
    else:
        os.killpg(sup.pid, 15)
print(f"mise à jour : {good} bons, {missed} ratés")
os._exit(1 if missed else 0)
