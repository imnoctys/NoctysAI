"""Un faux téléphone, avec le vrai protocole chiffré, contre un vrai Windows. Lancé par essai_windows.py pendant que NoctysAI est ouverte.

  venv\\Scripts\\python outils/essai_telephone.py <dossier NoctysAI installé>

Il se relie par l'adresse du réseau, déplace la souris, tape dans une vraie fenêtre, lit le presse-papiers, regarde l'écran, écoute le son, ouvre une
application, lance une scène, règle le minuteur d'arrêt, vérifie qu'une fenêtre « gestionnaire de mots de passe » est noircie et intouchable, puis clique
sur « Couper » dans le bandeau.
"""
from __future__ import annotations

import asyncio
import atexit
import ctypes
import io
import json
import os
import struct
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
PC = sys.argv[2] if len(sys.argv) > 2 else "http://127.0.0.1:8787"
sys.path.insert(0, str(ROOT / "backend"))
from cryptography.hazmat.primitives import serialization as S  # noqa: E402
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey  # noqa: E402

from tools import mobile as mob  # noqa: E402

bad = 0


def check(ok, text):
    global bad
    bad += not ok
    print(("  ok   " if ok else "  RATÉ ") + text, flush=True)
    return ok


def http(method: str, url: str, body=None) -> dict:
    r = urllib.request.Request(url, None if body is None else json.dumps(body).encode(), {"Content-Type": "application/json", "X-Agent-UI": "1"}, method=method)
    try:
        return json.loads(urllib.request.urlopen(r, timeout=60).read())
    except urllib.error.HTTPError as e:
        return {"ok": False, "status": e.code, **json.loads(e.read() or b"{}")}


class Tel:
    """Ce que fait static/m.js, en Python."""

    def __init__(self, base: str):
        self.base, self.id, self.key = base, "", b""
        self.n, self.wait, self.events, self.bins, self.frames, self.sound, self.closed = 0, {}, [], {}, [], [], None

    def pair(self, code: str, name: str = "Essai") -> dict:
        a = X25519PrivateKey.generate()
        mine = a.public_key().public_bytes(S.Encoding.Raw, S.PublicFormat.Raw)
        h = http("POST", self.base + "/mobile/pair/hello", {"pub": mob.b64(mine)})
        if "pub" not in h:
            return h
        theirs = mob.unb64(h["pub"], 32)
        key = mob.derive(a.exchange(X25519PublicKey.from_public_bytes(theirs)), mine + theirs, "noctys appairage")
        r = http("POST", self.base + "/mobile/pair/finish", {"id": h["id"], "proof": mob.b64(mob.proof(key, "tel", code)), "name": name})
        if r.get("id"):
            assert r["proof"] == mob.b64(mob.proof(key, "pc", code)), "le PC n'a pas prouvé qu'il connaît le code"
            self.id, self.key = r["id"], key
        return r

    async def open(self) -> dict:
        import websockets
        self.ws = await websockets.connect(self.base.replace("http", "ws", 1) + "/mobile/ws", max_size=None, proxy=None)
        n = os.urandom(16)
        await self.ws.send(json.dumps({"d": self.id, "n": mob.b64(n)}))
        self.ch = mob.Channel(self.key, n + mob.unb64(json.loads(await self.ws.recv())["n"], 16), server=False)
        self.lock, self.hi = asyncio.Lock(), asyncio.get_running_loop().create_future()
        self.task = asyncio.create_task(self._read())
        await self.send({"t": "hi"})
        return await asyncio.wait_for(self.hi, 10)

    async def raw(self, kind: int, data: bytes):
        async with self.lock:
            await self.ws.send(self.ch.seal(bytes([kind]) + data))

    async def send(self, d: dict):
        await self.raw(0, json.dumps(d).encode())

    async def _read(self):
        try:
            async for x in self.ws:
                b = self.ch.open(x)
                if b[0] == 0:
                    d = json.loads(b[1:])
                    if d["t"] == "hi":
                        self.hi.set_result(d)
                    elif d["t"] == "res" and "j" in d:
                        self.wait.pop(d["id"]).set_result((d["s"], d["j"]))
                    elif d["t"] == "res":
                        self.bins[d["id"]] = [d, b""]
                    else:
                        self.events.append(d)
                elif b[0] == 1:
                    i, last = struct.unpack("<IB", b[1:6])
                    self.bins[i][1] += b[6:]
                    if last:
                        d, data = self.bins.pop(i)
                        self.wait.pop(i).set_result((d["s"], data))
                elif b[0] == 2:
                    n, w, h = struct.unpack("<IHH", b[1:9])
                    self.frames.append((time.time(), w, h, b[9:]))
                    await self.send({"t": "ack", "n": n})
                elif b[0] == 3:
                    hz, ch = struct.unpack("<IB", b[1:6])
                    self.sound.append((time.time(), hz, ch, b[6:]))
        except Exception as e:  # noqa: BLE001
            self.closed = e

    async def req(self, method: str, url: str, body=None, secs: float = 90):
        self.n += 1
        f = self.wait[self.n] = asyncio.get_running_loop().create_future()
        await self.send({"t": "req", "id": self.n, "m": method, "u": url, "b": body})
        return await asyncio.wait_for(f, secs)

    async def do(self, *events, pause: float = .35):
        await self.send({"t": "in", "e": [list(e) for e in events]})
        await asyncio.sleep(pause)


def tone(path: Path, hz: int, secs: float = 1.0, rate: int = 48000):
    import math
    import wave
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(b"".join(struct.pack("<hh", *[int(9000 * math.sin(2 * math.pi * hz * i / rate))] * 2) for i in range(int(rate * secs))))


def pitch(pcm: bytes, hz: int, ch: int) -> tuple[float, float, float]:
    """Hauteur et amplitude de la voie gauche, et part du son qui est bien à cette hauteur. Mesurées par tranches de 50 ms, là où ça joue :
    la note est relancée chaque seconde, et le souffle du silence entre deux fausserait un simple compte des passages par zéro."""
    v = struct.unpack(f"<{len(pcm) // 2}h", pcm[:len(pcm) // 2 * 2])[::ch]
    peak, n, found = max(map(abs, v), default=0), hz // 20, []
    for k in range(0, len(v) - n + 1, n):
        w = v[k:k + n]
        if min(max(map(abs, w[j:j + n // 10])) for j in range(0, n - n // 10 + 1, n // 10)) < peak * .5:
            continue
        ups = [i - w[i] / (w[i] - w[i - 1]) for i in range(1, n) if w[i - 1] < 0 <= w[i]]
        if len(ups) > 2:
            found.append((len(ups) - 1) * hz / (ups[-1] - ups[0]))
    mid = sorted(found)[len(found) // 2] if found else 0.0
    return mid, peak / 32768, sum(abs(f - mid) < mid * .02 for f in found) / max(1, len(found))


def window(cmd: list):
    """Une fenêtre d'essai, refermée quoi qu'il arrive : restée ouverte, elle gênerait les essais suivants."""
    p = subprocess.Popen(cmd)
    atexit.register(lambda: p.poll() is None and p.kill())
    return p


async def sound_part(tel: Tel):
    """Le son du PC sur le téléphone, le volume exact, la pause qui ne relance pas la musique. Il faut une sortie son."""
    import winsound
    from tools.pc_actions import PCActions
    from tools.pc_remote import PCRemote
    pc = PCRemote(Path(tempfile.mkdtemp()))
    try:
        was = pc.volume()
    except Exception as e:  # noqa: BLE001
        await tel.send({"t": "sound", "on": True})
        await asyncio.sleep(2.5)
        said = [x["error"] for x in tel.events if x["t"] == "sound"]
        check(bool(said), f"pas de sortie son ici ({e}) : le téléphone le dit : {said}")
        return
    st, r = await tel.req("POST", "/tel/volume", {"level": .37})
    check(st == 200 and abs(pc.volume()["level"] - .37) < .011, f"volume exact depuis le téléphone : {pc.volume()} (avant : {was})")
    acts = PCActions(lambda: {"actions.enabled": True, "actions.media": "libre", "actions.apps": "libre"}, Path(tempfile.mkdtemp()))
    acts.pc = pc
    r = acts.request("volume_set", {"value": "62 %"}, "ia")
    check(r.get("ok") and abs(pc.volume()["level"] - .62) < .011, f"« mets le son à 62 % » : {r.get('result') or r} → {pc.volume()['level']:.2f}")
    acts.undo()
    check(abs(pc.volume()["level"] - .37) < .011, f"annulé : {pc.volume()['level']:.2f}")
    quiet = pc.sounding()
    wav = Path(tempfile.gettempdir()) / "la.wav"
    tone(wav, 440)
    winsound.PlaySound(str(wav), winsound.SND_FILENAME | winsound.SND_ASYNC | winsound.SND_LOOP)
    try:
        await asyncio.sleep(1)
        check(pc.sounding() and not quiet, "NoctysAI sait si quelque chose joue (silence, puis une note)")
        r = acts.request("media_play", {}, "ia")
        check("joue déjà" in str(r), f"« lecture » alors que ça joue : rien n'est envoyé : {r.get('result') or r}")
        await tel.send({"t": "sound", "on": True})
        await asyncio.sleep(4)
        got = tel.sound[5:]
        if check(len(got) > 60, f"son du PC sur le téléphone : {len(tel.sound)} morceaux en 4 s {[x for x in tel.events if x['t'] == 'sound']}"):
            hz, ch = got[0][1:3]
            pcm = b"".join(x[3] for x in got)
            note_, amp, pure = pitch(pcm, hz, ch)
            secs = len(pcm) / (hz * ch * 2)
            check(abs(note_ - 440) < 3 and .1 < amp < .6 and hz == 48000 and ch == 2, f"c'est bien la note jouée : {note_:.1f} Hz, amplitude {amp:.2f}, {hz} Hz {ch} voies")
            check(pure > .8, f"sans craquement : {pure:.0%} du son est pur")
            check(abs(secs - (got[-1][0] - got[0][0])) < .25, f"à l'heure : {secs:.2f} s de son en {got[-1][0] - got[0][0]:.2f} s")
            check(http("GET", PC + "/phone")["devices"][0]["live"]["sound"], "le PC sait qui écoute")
        await tel.req("POST", "/tel/volume", {"mute": True})
        await asyncio.sleep(1)
        n = len(tel.sound)
        await asyncio.sleep(1)
        amp = pitch(b"".join(x[3] for x in tel.sound[n:]), 48000, 2)[1] if len(tel.sound) > n else 0
        print(f"  haut-parleurs coupés ({pc.volume()}) : amplitude reçue {amp:.2f}")
        pc.volume(mute=False)
        await tel.send({"t": "sound", "on": True, "light": True})
        await asyncio.sleep(2)
        hz, ch = tel.sound[-1][1:3]
        note_, _, _ = pitch(b"".join(x[3] for x in tel.sound[-30:]), hz, ch)
        check((hz, ch) == (24000, 1) and abs(note_ - 440) < 5, f"version légère, pour dehors : {hz} Hz, {ch} voie, {note_:.1f} Hz")
        await tel.send({"t": "sound", "on": False})
        await asyncio.sleep(.6)
        n = len(tel.sound)
        await asyncio.sleep(1)
        check(len(tel.sound) == n, "son coupé : plus rien n'arrive")
    finally:
        winsound.PlaySound(None, 0)


async def scenes_part(tel: Tel):
    """Scènes et minuteur, depuis le téléphone et depuis le PC."""
    st, r = await tel.req("GET", "/tel/scenes")
    check(st == 200 and [x["name"] for x in r["items"]] == ["Film", "Jeu", "Travail", "Bonne nuit"], f"scènes d'origine : {[x['name'] for x in r['items']]}")
    http("POST", PC + "/pc/scenes/save", {"items": [{"name": "Essai", "icon": "eclair", "steps": [{"do": "volume_set", "value": 20}, {"do": "show_desktop"}, {"do": "app_open", "value": "Programme Qui N'existe Pas"},
                                                                                                 {"do": "timer", "what": "eteindre", "value": 40}, {"do": "format_c"}]}]})
    st, r = await tel.req("POST", "/tel/scene", {"id": "essai"}, secs=60)
    check(st == 200 and len(r["failed"]) == 1 and "Existe Pas" in r["failed"][0].title() and any("40" in x for x in r["done"]), f"scène lancée du téléphone, une étape impossible ne bloque pas les autres : {r['message']}")
    p = http("GET", PC + "/pc/scenes")["power"]
    check(p and p["what"] == "eteindre" and 2300 < p["left"] <= 2400, f"minuteur d'arrêt visible sur le PC : {p}")
    st, r = await tel.req("POST", "/tel/power", {"do": "annuler"})
    again = subprocess.run(["shutdown", "/a"], capture_output=True)
    check(r.get("power") is None and http("GET", PC + "/pc/scenes")["power"] is None and again.returncode != 0, "minuteur annulé du téléphone ; Windows n'a reçu aucun ordre d'arrêt")
    st, r = await tel.req("POST", "/tel/power", {"do": "eteindre"})
    check(r["power"] and 40 < r["power"]["left"] <= 60, f"« éteindre » laisse une minute pour changer d'avis : {r['power']}")
    await tel.req("POST", "/tel/power", {"do": "annuler"})
    http("POST", PC + "/pc/scenes/reset", {})


async def apps_part():
    """« Ouvre la calculette » : le menu Démarrer, sans liste à remplir."""
    from tools.pc_actions import PCActions, known_folder
    from tools.pc_remote import PCRemote
    acts = PCActions(lambda: {}, Path(tempfile.mkdtemp()))
    acts.pc = PCRemote(Path(tempfile.mkdtemp()))
    names = [a["name"] for a in acts.pc.apps()]
    found = {}
    for ask in ("la calculette", "Notepad", "le bloc-notes", "paint", "l'explorateur", "paramètres"):
        try:
            found[ask] = acts.find_app(ask)["name"]
        except ValueError as e:
            found[ask] = f"non ({str(e)[:60]})"
    check(sum(not v.startswith("non") for v in found.values()) >= 2, f"applications retrouvées par leur nom : {found} (parmi {len(names)})")
    try:
        acts.find_app("zorglub 3000")
        check(False, "une application inconnue doit être refusée")
    except ValueError as e:
        check("Zorglub" in str(e).title(), f"application inconnue : {e}")
    dirs = {n: str(known_folder(n)) for n in ("mes téléchargements", "Documents", "le bureau", "images")}
    check(all(Path(d).is_dir() for d in dirs.values()), f"dossiers de l'utilisateur : {dirs}")


TARGET = """import tkinter as t, sys
w = t.Tk(); w.title(sys.argv[1]); w.geometry(sys.argv[2]); w.attributes("-topmost", True); w.configure(bg=sys.argv[4])
if sys.argv[3]:
    x = t.Text(w, font=("Consolas", 16), bg="white", undo=False); x.pack(fill="both", expand=True); x.focus_force()
    def dump():
        open(sys.argv[3], "w", encoding="utf-8").write(x.get("1.0", "end-1c")); w.after(100, dump)
    dump()
w.mainloop()"""


async def windows_part(tel: Tel):
    u32 = ctypes.windll.user32
    ctypes.windll.shcore.SetProcessDpiAwareness(2)
    W, H = u32.GetSystemMetrics(0), u32.GetSystemMetrics(1)
    out = Path(tempfile.gettempdir()) / "essai_telephone.txt"
    note = window([sys.executable, "-c", TARGET, "Essai telephone", "560x260+60+120", str(out), "white"])
    await asyncio.sleep(3)
    text = lambda: out.read_text(encoding="utf-8")      # noqa: E731

    class POINT(ctypes.Structure):
        _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]
    p = POINT()
    at = lambda x, y: ("a", x / W, y / H, 0)      # noqa: E731
    await tel.do(at(300, 260))
    u32.GetCursorPos(ctypes.byref(p))
    check(abs(p.x - 300) <= 2 and abs(p.y - 260) <= 2, f"la souris va où le doigt touche : {p.x}, {p.y}")
    await tel.do(("m", 40, -25))
    u32.GetCursorPos(ctypes.byref(p))
    check(p.x > 310 and p.y < 250, f"pavé tactile : {p.x}, {p.y}")
    await tel.do(at(300, 260), ("c", "left"))

    async def becomes(cond, secs: float = 6) -> float:
        """Temps mis par la fenêtre d'essai à afficher ce qui a été tapé (la machine de GitHub, sans carte graphique, est lente)."""
        t0 = time.time()
        while not cond() and time.time() - t0 < secs:
            await asyncio.sleep(.05)
        return time.time() - t0
    phrase = "Été 2026 : ça marche ! 5 € 😀"
    await tel.do(("t", phrase), pause=0)
    t = await becomes(lambda: text() == phrase)
    check(text() == phrase, f"clavier, accents et émojis en {t:.1f} s : {text()!r}")
    await tel.do(("b", 2), pause=0)
    await becomes(lambda: text() in (phrase[:-2], phrase[:-1]))
    check(text() in (phrase[:-2], phrase[:-1]), f"effacer : {text()!r}")
    await tel.do(("k", "a", ["ctrl"]), ("k", "c", ["ctrl"]), pause=1.5)
    r = await tel.req("GET", "/tel/clip")
    check(r[1].get("text", "").strip() == text().strip(), f"presse-papiers du PC lu : {r}")
    r = await tel.req("POST", "/tel/clip", {"text": "mot collé"})
    await tel.do(("k", "v", ["ctrl"]), pause=0)
    await becomes(lambda: text().strip() == "mot collé")
    check(text().strip() == "mot collé", f"presse-papiers envoyé puis Ctrl + V : {text()!r}")
    await asyncio.sleep(.8)
    await tel.do(at(76, 162), ("c", "left"), pause=0)
    await tel.do(at(76, 162), ("c", "left"))
    await tel.do(("k", "del", []), pause=0)
    await becomes(lambda: "mot" not in text())
    check("mot" not in text() and "coll" in text(), f"double appui : le mot est sélectionné, puis effacé : {text()!r}")
    await tel.do(("w", -240, 0), ("c", "right"), ("k", "esc", []))
    check(not [e for e in tel.events if e["t"] == "in"], f"molette, clic droit, Échap : {[e for e in tel.events if e['t'] == 'in']}")

    # ---------- écran ----------
    from PIL import Image
    await tel.send({"t": "screen", "on": True, "w": 1280, "q": 60})
    t0 = time.time()
    while time.time() - t0 < 4:
        await tel.do(("t", "x"), pause=.05)
    fr = tel.frames
    if check(len(fr) > 3, f"écran en direct : {len(fr)} images en 4 s, {sum(len(f[3]) for f in fr) // max(1, len(fr)) // 1024} Ko chacune"):
        _, w, h, jpg = fr[-1]
        im = Image.open(io.BytesIO(jpg)).convert("RGB")
        px = im.getpixel((int(500 / W * w), int(330 / H * h)))
        check(abs(w / h - W / H) < .02 and min(px) > 220, f"image {w}×{h} pour un écran {W}×{H}, fond de la fenêtre d'essai {px}")
    r = http("GET", PC + "/phone")["devices"][0]["live"]
    check(r["screen"] and r["input"], f"le PC sait qui regarde : {r}")

    # ---------- bandeau ----------
    u32.FindWindowW.restype = ctypes.c_void_p
    b = u32.FindWindowW("NoctysBandeau", None)
    rc = (ctypes.c_long * 4)()
    if check(bool(b) and u32.IsWindowVisible(ctypes.c_void_p(b)), "bandeau « un téléphone voit l'écran » affiché sur le PC"):
        u32.GetWindowRect(ctypes.c_void_p(b), rc)
        bw, bh = rc[2] - rc[0], rc[3] - rc[1]
        print(f"  bandeau {bw}×{bh} en {rc[0]}, {rc[1]}")
    from PIL import ImageGrab
    from tools.bandeau import Bandeau      # le même, filmable : celui de NoctysAI est volontairement absent des captures
    cut = []
    demo = Bandeau(lambda: cut.append(1))
    demo.filmable = True
    demo.set("Mon iPhone voit l'écran et tient la souris")
    await asyncio.sleep(1)
    u32.SetWindowPos(ctypes.c_void_p(demo.hwnd), ctypes.c_void_p(-1), 300, 400, 0, 0, 0x0001 | 0x0010)
    await asyncio.sleep(.8)
    u32.GetWindowRect(ctypes.c_void_p(demo.hwnd), rc)
    im = ImageGrab.grab(tuple(rc)).convert("RGB")
    im.save(ROOT / "logs" / "bandeau.png")
    px = list(im.getdata())
    white, dark, red = (sum(all(abs(v - c) < 14 for v, c in zip(p, want)) for p in px) / len(px) for want in ((255, 255, 255), (0x11, 0x11, 0x14), (0xFF, 0x55, 0x55)))
    print("\n".join("  " + "".join(" .:#"[min(3, im.convert("L").getpixel((min(im.width - 1, x * im.width // 110), y)) // 64)] for x in range(110)) for y in range(0, im.height, 3)))
    check(white > .1 and dark > .4 and red > .001, f"bandeau dessiné, {im.width}×{im.height} : {dark:.0%} noir, {white:.0%} blanc, {red:.1%} rouge {demo.error}")
    s96 = u32.GetDpiForSystem() / 96
    u32.PostMessageW(ctypes.c_void_p(demo.hwnd), 0x202, 0, int(20 * s96) << 16 | int(im.width - 30 * s96))
    await asyncio.sleep(.5)
    check(cut == [1], "un clic sur « Couper » est bien reçu")
    demo.set("")
    await asyncio.sleep(.4)
    check(not u32.IsWindowVisible(ctypes.c_void_p(demo.hwnd)), "bandeau rangé")
    demo.close()

    # ---------- fenêtre sensible ----------
    safe = window([sys.executable, "-c", TARGET, "Bitwarden - coffre", "340x220+640+420", "", "#00ff40"])
    await asyncio.sleep(3.5)
    r = await tel.req("GET", "/tel/windows")
    check(r[1].get("hidden") == 1 and not any("itwarden" in x["title"] for x in r[1]["items"]), f"fenêtre sensible cachée de la liste ({len(r[1]['items'])} autres)")
    _, w, h, jpg = tel.frames[-1]
    im = Image.open(io.BytesIO(jpg)).convert("RGB")
    px = im.getpixel((int(810 / W * w), int(540 / H * h)))
    check(not (px[1] > 180 and px[0] < 90), f"fenêtre sensible noircie dans l'image : {px}")
    n, before = len(tel.events), text()
    await tel.do(at(810, 540), ("c", "left"), ("t", "interdit"), pause=.7)
    refused = [e.get("error") for e in tel.events[n:] if e["t"] == "in"]
    check(bool(refused) and "interdit" not in text(), f"cliquer ou taper dessus est refusé : {refused}")
    check(text() == before or before in text(), "rien n'a été tapé ailleurs")
    safe.kill()
    await asyncio.sleep(1)

    # ---------- applications, alimentation ----------
    st, r = await tel.req("GET", "/tel/apps", secs=120)
    items = r.get("items", [])
    check(st == 200 and len(items) > 5, f"{len(items)} applications : {', '.join(x['name'] for x in items[:14])}")
    good = 0
    for a in items[:10]:
        st, png = await tel.req("GET", "/tel/icon?k=" + a["key"], secs=60)
        good += st == 200 and isinstance(png, bytes) and png[:4] == b"\x89PNG" and len(png) > 300
    check(good >= min(6, len(items)), f"vraies icônes : {good} sur {min(10, len(items))}")
    a = next((x for x in items if x["name"].lower() in ("notepad", "bloc-notes", "wordpad", "paint", "calculator", "calculatrice")), None)
    if a:
        print("  ouverture :", a["name"], await tel.req("POST", "/tel/open", {"key": a["key"]}))
        t0, w = time.time(), None
        while not w and time.time() - t0 < 25:
            await asyncio.sleep(1)
            w = next((x for x in (await tel.req("GET", "/tel/windows"))[1]["items"] if a["name"].lower() in (x["title"] + x["app"]).lower()), None)
        if check(bool(w), f"{a['name']} ouverte depuis le téléphone : {w}"):
            r = await tel.req("POST", "/tel/window", {"id": w["id"], "do": "close"})
            await asyncio.sleep(2)
            check(not any(x["id"] == w["id"] for x in (await tel.req("GET", "/tel/windows"))[1]["items"]), f"et refermée : {r[1].get('message') or r}")
    await sound_part(tel)
    await scenes_part(tel)
    await apps_part()
    print("  état :", json.dumps((await tel.req("GET", "/tel/pc"))[1], ensure_ascii=False)[:300])

    # ---------- « Couper » dans le bandeau ----------
    await tel.do(at(300, 260), ("t", "y"), pause=1)
    b = u32.FindWindowW("NoctysBandeau", None)
    if b:
        u32.GetWindowRect(ctypes.c_void_p(b), rc)
        s = u32.GetDpiForSystem() / 96
        u32.PostMessageW(ctypes.c_void_p(b), 0x202, 0, int(20 * s) << 16 | int(rc[2] - rc[0] - 30 * s))
        await asyncio.sleep(1.2)
        before, n = text(), len(tel.frames)
        await tel.do(("t", "zzz"), pause=1)
        check(http("GET", PC + "/phone")["stopped"] and text() == before and len(tel.frames) <= n + 1, "« Couper » : plus d'image, plus de souris, plus de clavier")
        check(not u32.IsWindowVisible(ctypes.c_void_p(b)), "le bandeau s'en va")
        http("POST", PC + "/phone/resume", {})
    note.kill()


async def main():
    r = http("POST", PC + "/phone/enable", {"on": True})
    s = http("GET", PC + "/phone")
    check(r.get("ok") and s["listening"], f"port du téléphone ouvert sans redémarrer : {s['port']}, {[u['url'] for u in s['urls']]} {s.get('error', '')}")
    if os.name == "nt":
        r = http("POST", PC + "/phone/firewall", {})
        rule = subprocess.run(["netsh", "advfirewall", "firewall", "show", "rule", "name=NoctysAI (telephone)", "verbose"], capture_output=True, text=True, errors="replace").stdout
        lines = [x.strip() for x in rule.splitlines() if any(k in x for k in ("8788", "LocalSubnet", "100.64", "python", "Allow", "Autoriser"))]
        check(r.get("ok") and http("GET", PC + "/phone")["firewall"] is True and len(lines) >= 3, f"pare-feu : {r} {lines}")
    base = s["urls"][0]["url"].rsplit("/m", 1)[0]
    page = urllib.request.build_opener(urllib.request.ProxyHandler({})).open(base + "/m", timeout=10)
    check(b"tel-crypto.js" in page.read(), f"page du téléphone servie sur {base}")
    p = http("POST", PC + "/phone/pair", {"full": True})
    check(p.get("ok") and "<svg" in p["links"][0]["qr"], "QR code et code à 6 chiffres")
    tel = Tel(base)
    check("error" in tel.pair("000000" if p["code"] != "000000" else "111111"), "mauvais code refusé")
    r = tel.pair(p["code"])
    if not check(bool(r.get("id")), f"téléphone relié : {r.get('name') or r}"):
        return
    hi = await tel.open()
    check(all(hi["rights"].values()), f"tunnel chiffré ouvert : {hi['pc']}, NoctysAI {hi['version']}")
    try:
        if os.name == "nt":
            await windows_part(tel)
    finally:
        http("POST", PC + "/phone/remove", {"id": tel.id})
        await asyncio.sleep(.6)
        check(tel.task.done(), "retiré sur le PC : coupé aussitôt")
        http("POST", PC + "/phone/enable", {"on": False})
        if os.name == "nt":
            http("POST", PC + "/phone/firewall", {"on": False})


if __name__ == "__main__":
    asyncio.run(main())
    print(f"téléphone : {bad} raté(s)" if bad else "téléphone : tout est bon")
    sys.exit(1 if bad else 0)
