"""La page du téléphone dans le moteur de Safari, pilotée par WebDriver : appairage, discussion, écran, gestes, clavier.

  python outils/essai_safari.py iphone                     # macOS : iPhone simulé, vrai Safari (safaridriver)
  python outils/essai_safari.py webkit --pc http://…       # Linux : WebKitGTK (WebKitWebDriver), contre un NoctysAI déjà ouvert

Sans --pc, le script ouvre lui-même NoctysAI (sur macOS et Linux, le PC est simulé : rien n'est cliqué pour de vrai) et une fausse IA locale.
"""
from __future__ import annotations

import base64
import http.server
import json
import os
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
IPHONE = "iphone" in sys.argv[1:2]
ARGS = dict(zip(sys.argv[2::2], sys.argv[3::2]))
PC = ARGS.get("--pc", "")
SHOTS = ARGS.get("--captures", "")
PORT = 4455
ELEMENT = "element-6066-11e4-a52e-4f735466cecf"
bad = 0


def check(ok, text):
    global bad
    bad += not ok
    print(("  ok   " if ok else "  RATÉ ") + text, flush=True)
    return ok


def http_json(method: str, url: str, body=None, wait: float = 60) -> dict:
    r = urllib.request.Request(url, None if body is None else json.dumps(body).encode(), {"Content-Type": "application/json", "X-Agent-UI": "1"}, method=method)
    try:
        return json.loads(urllib.request.urlopen(r, timeout=wait).read() or b"{}")
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            d = json.loads(raw or b"{}")
        except ValueError:
            d = {"texte": raw[:300].decode("utf-8", "replace")}
        return {"status": e.code, **(d if isinstance(d, dict) else {"d": d})}


# ------------------------------------------------------------------ NoctysAI et une fausse IA locale
class FakeOllama(http.server.BaseHTTPRequestHandler):
    MODEL = "huihui_ai/qwen3.5-abliterated:9b"
    TEXT = "Voici le plan.\n\n## Matin\n1. **Sport**\n2. Courses\n\n| Repas | Prix |\n|---|---:|\n| Pâtes | 2 € |\n\n```python\nprint('salut')\n```\n\nBonne journée !"

    def log_message(self, *a):
        pass

    def _send(self, d):
        b = json.dumps(d).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        self._send({"models": [{"name": self.MODEL, "size": 6600000000, "size_vram": 6600000000}]} if "tags" in self.path or "ps" in self.path else {"version": "0.40.21"})

    def do_POST(self):
        b = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or "{}")
        if "chat" not in self.path:
            return self._send({"capabilities": [], "model_info": {}, "done": True, "embedding": [0] * 8, "embeddings": [[0] * 8]})
        if not b.get("stream", True):
            return self._send({"message": {"role": "assistant", "content": "Titre"}, "done": True})
        self.send_response(200)
        self.end_headers()
        try:
            for i in range(0, len(self.TEXT), 9):
                self.wfile.write((json.dumps({"message": {"role": "assistant", "content": self.TEXT[i:i + 9]}, "done": False}) + "\n").encode())
                self.wfile.flush()
                time.sleep(0.03)
            self.wfile.write((json.dumps({"message": {"content": ""}, "done": True, "eval_count": 20, "eval_duration": 10**9}) + "\n").encode())
        except OSError:
            pass


def start_pc() -> str:
    threading.Thread(target=http.server.ThreadingHTTPServer(("127.0.0.1", 11434), FakeOllama).serve_forever, daemon=True).start()
    (ROOT / "memory").mkdir(exist_ok=True)
    (ROOT / "memory" / "legal.json").write_text(json.dumps({"version": (ROOT / "legal" / "VERSION").read_text().strip(), "adult": True, "at": 1}))
    subprocess.Popen([sys.executable, "main.py"], cwd=ROOT / "backend", env={**os.environ, "PYTHONUTF8": "1"}, stdout=open("serveur.log", "wb"), stderr=subprocess.STDOUT)
    for _ in range(120):
        try:
            if http_json("GET", "http://127.0.0.1:8787/health", wait=2).get("ok"):
                return "http://127.0.0.1:8787"
        except OSError:
            time.sleep(1)
    print(Path("serveur.log").read_text("utf-8", "replace")[-3000:])
    sys.exit("NoctysAI ne démarre pas")


# ------------------------------------------------------------------ WebDriver
class Page:
    def __init__(self):
        self.base = f"http://127.0.0.1:{PORT}"
        caps = {"browserName": "safari", "platformName": "iOS", "safari:useSimulator": True, "safari:deviceType": "iPhone"} if IPHONE else {
            "webkitgtk:browserOptions": {"binary": "/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser", "args": ["--automation", "--geometry=390x760"]}}
        for i in range(3):      # le premier démarrage d'un iPhone simulé est long
            r = http_json("POST", self.base + "/session", {"capabilities": {"alwaysMatch": caps}}, 600)
            v = r.get("value") or {}
            if v.get("sessionId"):
                break
            print("  … session refusée :", json.dumps(r)[:500], flush=True)
            time.sleep(15)
        else:
            sys.exit("le navigateur ne s'ouvre pas")
        self.s = f"{self.base}/session/{v['sessionId']}"
        c = v.get("capabilities") or {}
        print("navigateur :", c.get("browserName"), c.get("browserVersion"), c.get("platformName"), c.get("safari:deviceName", ""), c.get("safari:platformVersion", ""), flush=True)
        self.call("POST", "/timeouts", {"script": 30000, "pageLoad": 60000})
        if not IPHONE:
            self.call("POST", "/window/rect", {"x": 0, "y": 0, "width": 390, "height": 760})

    def call(self, method, path, body=None):
        r = http_json(method, self.s + path, body if body is not None else ({} if method == "POST" else None), 120)
        if "status" in r:
            raise RuntimeError(f"{path} : {json.dumps(r.get('value') or r)[:300]}")
        return r.get("value")

    def js(self, code, *a):
        return self.call("POST", "/execute/sync", {"script": code, "args": list(a)})

    def wait(self, code, seconds=20.0):
        end = time.time() + seconds
        while time.time() < end:
            v = self.js("return " + code)
            if v:
                return v
            time.sleep(0.15)
        return None

    def find(self, css):
        return self.call("POST", "/element", {"using": "css selector", "value": css})[ELEMENT]

    def tap(self, css, text=None):
        """Un appui sur le dernier élément visible qui correspond, fait par le navigateur lui-même."""
        ok = self.js("""const t = arguments[1], e = [...document.querySelectorAll(arguments[0])].filter(e => e.getClientRects().length && (!t || e.textContent.includes(t))).pop(); document.querySelectorAll("[data-essai]").forEach(x => x.removeAttribute("data-essai")); if (!e) return false; e.setAttribute("data-essai", "1"); return true;""", css, text)
        if not ok:
            raise RuntimeError(f"introuvable : {css} {text or ''}")
        if self.appui is not False:
            vus = "return window.CLICS || 0;"
            avant = self.js(vus)
            self.call("POST", f"/element/{self.find('[data-essai]')}/click", {})
            if self.appui:
                return
            time.sleep(1.5 if IPHONE else 0.3)
            self.appui = self.js(vus) != avant
            print("        appuis du pilote :", "oui" if self.appui else "non, envoyés à la page", flush=True)
        if not self.appui:
            self.js("document.querySelector('[data-essai]').click(); return 1;")

    appui = None      # le pilote sait-il toucher l'écran ? (vu au premier bouton)

    def touch(self, fingers):
        acts = []
        for n, steps in enumerate(fingers):
            seq = []
            for s in steps:
                if s[0] == "move":
                    seq.append({"type": "pointerMove", "duration": s[3] if len(s) > 3 else 0, "x": round(s[1]), "y": round(s[2]), "origin": "viewport"})
                elif s[0] == "pause":
                    seq.append({"type": "pause", "duration": s[1]})
                else:
                    seq.append({"type": "pointerDown" if s[0] == "down" else "pointerUp", "button": 0})
            acts.append({"type": "pointer", "id": f"doigt{n}", "parameters": {"pointerType": "touch"}, "actions": seq})
        self.call("POST", "/actions", {"actions": acts})
        self.call("DELETE", "/actions")

    def fingers(self, fingers, simulate):
        """Les gestes sur l'écran du PC : par le pilote, ou envoyés à la page quand il ne sait pas les faire."""
        if not simulate:
            return self.touch(fingers)
        suite = []
        for n, steps in enumerate(fingers):
            t, x, y = 0, 0, 0
            for s in steps:
                if s[0] == "move":
                    d = s[3] if len(s) > 3 else 0
                    down = any(e[2] == n and e[1] == "pointerdown" for e in suite)
                    for k in range(1, 9) if d and down else [8]:
                        if down:
                            suite.append([t + d * k / 8, "pointermove", n, x + (s[1] - x) * k / 8, y + (s[2] - y) * k / 8])
                    t, x, y = t + d, s[1], s[2]
                elif s[0] == "pause":
                    t += s[1]
                else:
                    suite.append([t, "pointerdown" if s[0] == "down" else "pointerup", n, x, y])
        self.call("POST", "/execute/async", {"script": DOIGTS, "args": [sorted(suite)]})

    frappe = None      # le pilote sait-il taper au clavier ? (vu au premier champ)

    def type(self, css, text, sent=None):
        """Tape dans un champ. Si le clavier du pilote n'arrive pas jusqu'à la page, les mêmes évènements lui sont envoyés, lettre par lettre."""
        arrive = sent or (lambda: self.js("return document.querySelector(arguments[0]).value;", css))
        avant = arrive()
        if self.frappe is not False:
            e = self.find(css)
            if not self.js("return document.activeElement === document.querySelector(arguments[0]);", css):
                self.call("POST", f"/element/{e}/click", {})
                time.sleep(1.5 if IPHONE else 0.1)
            self.call("POST", f"/element/{e}/value", {"text": text})
            time.sleep(0.8 if IPHONE else 0.2)
        if self.frappe is None:
            self.frappe = arrive() != avant
            print("        clavier du pilote :", "oui" if self.frappe else "non, frappe envoyée à la page", flush=True)
        if not self.frappe:
            self.js(TAPE, css, text)

    def shot(self, name):
        if SHOTS:
            Path(SHOTS).mkdir(parents=True, exist_ok=True)
            (Path(SHOTS) / f"{name}.png").write_bytes(base64.b64decode(self.call("GET", "/screenshot")))


TAPE = """const e = document.querySelector(arguments[0]); e.focus(); for (const c of arguments[1]) {
    if (c === "\\ue007") { e.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); continue; }
    const n = e.value.length, a = e.selectionStart ?? n; if (c === "\\ue003") e.setRangeText("", Math.max(0, a - 1), a, "end"); else e.setRangeText(c, a, e.selectionEnd ?? n, "end"); e.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: c === "\\ue003" ? "deleteContentBackward" : "insertText", data: c })); } return 1;"""
HOOK = """window.ERR = window.ERR || []; if (!window.hooked) { window.hooked = 1; window.CLICS = 0; addEventListener("click", () => CLICS++, true); addEventListener("error", e => ERR.push(String(e.message) + " " + (e.filename || "") + ":" + e.lineno)); addEventListener("unhandledrejection", e => ERR.push("promesse : " + String(e.reason && e.reason.stack || e.reason).slice(0, 300))); } return 1;"""
TOUCHES = """window.PE = []; if (!window.vus) { window.vus = 1; for (const t of ["pointerdown", "pointermove", "pointerup", "pointercancel", "touchstart"]) Noctys.ecran.st.addEventListener(t, e => PE.push(t.slice(7) + ":" + (e.pointerType || "") + ":" + Math.round(e.clientX || 0) + "," + Math.round(e.clientY || 0)), true); } return 1;"""
DOIGTS = """const [suite, st, fin] = [arguments[0], Noctys.ecran.st, arguments[arguments.length - 1]]; let t = 0; for (const [quand, type, id, x, y] of suite) { setTimeout(() => (st.closest(".ecran") || st).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 40 + id, pointerType: "touch", isPrimary: !id, clientX: x, clientY: y, buttons: type === "pointerup" ? 0 : 1 })), quand); t = Math.max(t, quand); } setTimeout(() => fin(1), t + 60);"""
SPY = """window.LOG = []; window.IMG = 0; if (!window.spied) { window.spied = 1; const L = Noctys.link, s = L.send.bind(L); L.send = (m) => { if (m.t === "in") LOG.push(...m.e); return s(m); }; const E = Noctys.ecran, i = E.image.bind(E); E.image = (p) => { IMG++; return i(p); }; } return 1;"""
FIT = """const W = innerWidth, bad = [], small = [], ctl = [...document.querySelectorAll("button, a, input, textarea, select")].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.top < innerHeight && r.bottom > 0 && !e.disabled; });
  document.querySelectorAll("body *").forEach(e => { const r = e.getBoundingClientRect(); if (r.width && r.right > W + 1 && !e.closest(".touches, .pieces, .suite, pre, .md-table, .ecran, svg")) bad.push(String(e.className && e.className.baseVal === undefined ? e.className : "") || e.tagName); });
  ctl.forEach(e => { const r = e.getBoundingClientRect(); if (r.height < 40 && !e.closest(".texte")) small.push((e.getAttribute("aria-label") || e.textContent || e.tagName).slice(0, 24) + " " + Math.round(r.width) + "×" + Math.round(r.height)); });
  const petit = ctl.filter(e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) && !/range|checkbox|file/.test(e.type) && parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.className || e.id || e.tagName);
  return { deborde: [...new Set(bad)].slice(0, 6), scroll: document.scrollingElement.scrollWidth - W, petits: small.slice(0, 6), police: petit };"""


def fits(p, name):
    f = p.js(FIT)
    check(not f["deborde"] and f["scroll"] <= 0 and not f["police"], f"{name} : rien ne dépasse, champs lisibles sans zoom {'' if not (f['deborde'] or f['police']) else f}" + (f" (petites cibles : {f['petits']})" if f["petits"] else ""))
    p.shot(name.replace(" ", "-"))


def kinds(log):
    return " ".join(e[0] + (":" + str(e[1]) if e[0] in "cdu" else "") for e in log)


def main():
    global PC
    drv = subprocess.Popen(["safaridriver", "-p", str(PORT)] if IPHONE else ["xvfb-run", "-a", "-s", "-screen 0 800x900x24", "WebKitWebDriver", f"--port={PORT}"], start_new_session=True)
    PC = PC or start_pc()
    pc = lambda m, u, b=None: http_json(m, PC + u, b)      # noqa: E731
    pc("POST", "/phone/enable", {"on": True})
    q = pc("POST", "/phone/pair", {"full": True})
    url = q["links"][0]["url"]
    print("page :", url, flush=True)
    time.sleep(2)
    p = Page()
    try:
        # ---------- appairage
        p.call("POST", "/url", {"url": url})
        p.js(HOOK)
        check(p.wait("!!document.querySelector('.code')"), "la page s'ouvre")
        i = p.js("""const s = getComputedStyle(document.documentElement); return { w: innerWidth, h: innerHeight, dpr: devicePixelRatio, sur: isSecureContext, ua: navigator.userAgent.slice(0, 160), doigts: navigator.maxTouchPoints, sab: s.getPropertyValue("--sab"), pleinecran: !!document.documentElement.requestFullscreen, image: typeof createImageBitmap };""")
        print("       ", json.dumps(i, ensure_ascii=False), flush=True)
        fits(p, "accueil")
        p.type(".code", q["code"][:5])
        time.sleep(0.8)
        k = p.js("""const b = document.querySelector(".code").getBoundingClientRect(), v = visualViewport; return { haut: Math.round(b.top - v.offsetTop), bas: Math.round(b.bottom - v.offsetTop), visible: Math.round(v.height), tape: document.querySelector(".code").value.length, kb: getComputedStyle(document.documentElement).getPropertyValue("--kb") };""")
        check(k["haut"] >= 0 and k["bas"] <= k["visible"] + 1 and k["tape"] == 5, f"clavier ouvert, le champ du code reste visible {k}")
        p.type(".code", q["code"][5:])      # le 6e chiffre lance la liaison
        check(p.wait("!!document.querySelector('.dock') && Noctys.link.ok", 25), "relié avec les 6 chiffres, liaison chiffrée ouverte")
        p.js(SPY)
        time.sleep(0.8)
        fits(p, "discuter vide")

        # ---------- discussion
        p.type(".saisie textarea", "Aide-moi à préparer ma journée")
        time.sleep(0.6)
        k = p.js("""const b = document.querySelector(".saisie").getBoundingClientRect(), v = visualViewport; return { bas: Math.round(b.bottom), visible: Math.round(v.height + v.offsetTop), haut: Math.round(document.querySelector(".haut").getBoundingClientRect().top - v.offsetTop), kb: getComputedStyle(document.documentElement).getPropertyValue("--kb"), clavier: document.body.classList.contains("clavier") };""")
        check(k["bas"] <= k["visible"] + 1 and k["haut"] >= -1, f"la zone de saisie reste au-dessus du clavier, l'en-tête reste en place {k}")
        p.tap("[aria-label=Envoyer]")
        p.wait("Noctys.chat.occupe", 5)
        check(p.wait("!Noctys.chat.occupe && document.querySelectorAll('.ia').length > 0", 40), "réponse reçue")
        t = p.js("""const x = [...document.querySelectorAll(".ia")].pop(); return { t: x.textContent.slice(0, 60), table: !!x.querySelector("table"), code: !!x.querySelector("pre"), titre: !!x.querySelector("h2, h3"), gras: !!x.querySelector("strong, b") };""")
        check(t["table"] and t["code"] and t["titre"] and t["gras"], f"mise en forme : {t}")
        p.js("document.activeElement && document.activeElement.blur(); return 1;")
        time.sleep(0.7)
        fits(p, "discuter")
        s = p.js("""const f = document.querySelector(".saisie").getBoundingClientRect(), d = document.querySelector(".dock").getBoundingClientRect(); return { saisie: Math.round(f.bottom), dock: [Math.round(d.top), Math.round(d.bottom)], h: innerHeight };""")
        check(s["saisie"] <= s["dock"][0] + 1 and s["dock"][1] <= s["h"] + 1, f"clavier fermé : la saisie touche la barre du bas, sans trou {s}")

        # ---------- autres pages
        for tab, sel in (("commandes", ".volume, input[type=range]"), ("applis", ".applis"), ("plus", ".dock [data-t=plus].on, .dock [data-t=plus][aria-current], .dock [data-t=plus][aria-selected=true]")):
            p.tap(f".dock [data-t={tab}]")
            check(p.wait(f"!!document.querySelector({json.dumps(sel)})", 15), f"page {tab}")
            time.sleep(0.8)
            fits(p, tab)

        # ---------- écran en direct
        p.tap(".dock [data-t=ecran]")
        check(p.wait("Noctys.ecran.actif", 15), "l'écran du PC s'affiche")
        time.sleep(1.2)
        v = p.js("""const e = Noctys.ecran, d = e.ctx.getImageData(0, 0, e.cv.width, e.cv.height).data; let s = 0; const c = new Set(); for (let i = 0; i < d.length; i += 4 * 997) { s++; c.add(d[i] >> 4 << 8 | d[i + 1] >> 4 << 4 | d[i + 2] >> 4); } const r = e.st.getBoundingClientRect(); return { image: [e.cv.width, e.cv.height], couleurs: c.size, zone: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], tx: e.tx, ty: e.ty, s: e.s, n: IMG };""")
        check(v["image"][0] >= 480 and v["couleurs"] > 3, f"image dessinée : {v}")
        fits(p, "écran")
        x0, y0 = v["zone"][0] + v["tx"] + v["image"][0] * v["s"] * 0.5, v["zone"][1] + v["ty"] + v["image"][1] * v["s"] * 0.5
        gestes = lambda: (time.sleep(0.4), p.js("const l = LOG; LOG = []; return l;"))[1]      # noqa: E731
        p.js("Noctys.S.prefs.aide = { direct: 1, pave: 1 }; LOG = []; return 1;")
        if p.js("return Noctys.ecran.mode();") != "direct":
            p.tap("button", "Toucher")
        p.js(TOUCHES)
        sim = p.appui is False
        try:
            sim or p.touch([[("move", x0, y0), ("down",), ("pause", 60), ("up",)]])
        except RuntimeError as e:
            print("        pilote :", str(e)[:160], flush=True)
        time.sleep(0.5)
        vus = p.js("return PE;")
        if sim or not any(v.startswith("down:") for v in vus) or not p.js("return LOG.length;"):
            sim = True
            print("        le pilote ne sait pas toucher la page : gestes envoyés directement", vus[:6], flush=True)
        time.sleep(0.6)
        p.js("LOG = []; return 1;")
        p.touch = lambda f, _s=sim: Page.fingers(p, f, True) if _s else Page.touch(p, f)
        p.touch([[("move", x0, y0), ("down",), ("pause", 60), ("up",)]])
        g = gestes()
        check(kinds(g).endswith("c:left") and abs(next(e for e in g if e[0] == "a")[1] - 0.5) < 0.02, f"un appui clique au bon endroit : {g}")
        time.sleep(0.5)
        p.touch([[("move", x0, y0), ("down",), ("pause", 700), ("up",)]])
        g = gestes()
        check(kinds(g).endswith("c:right"), f"appui long : clic droit : {kinds(g)}")
        p.touch([[("move", x0, y0 + 40), ("down",), ("move", x0, y0, 120), ("move", x0, y0 - 60, 160), ("up",)]])
        g = gestes()
        check(any(e[0] == "w" for e in g) and "c:" not in kinds(g), f"glisser : fait défiler : {kinds(g)[:80]}")
        time.sleep(1)
        gestes()
        pince = [[("move", x0 - 30, y0), ("down",), ("move", x0 - 60, y0, 120), ("move", x0 - 110, y0, 160), ("up",)], [("move", x0 + 30, y0), ("down",), ("move", x0 + 60, y0, 120), ("move", x0 + 110, y0, 160), ("up",)]]
        try:
            sim or p.touch(pince)
        except RuntimeError as e:
            print("        pilote :", str(e)[:120], flush=True)
        if p.js("return Noctys.ecran.z;") < 1.2:      # ce pilote n'a qu'un doigt
            time.sleep(1)
            gestes()
            p.fingers(pince, True)
        z = p.js("return Noctys.ecran.z;")
        g = gestes()
        check(z > 1.5 and "c:" not in kinds(g), f"deux doigts : zoom × {z:.2f} {kinds(g)[:40]}")

        # ---------- clavier
        p.tap("button[aria-label*=lavier], button[aria-label*=CLAVIER]")
        if p.wait("!!document.querySelector('.champ')", 5):
            p.js("Noctys.ecran.tape.focus(); LOG = []; return 1;")
            for t in ("Été 2", "\ue003", "\ue007"):
                p.type(".champ", t, lambda: p.js("return LOG.length;"))
            g = gestes()
            texte = "".join(str(e[1]) for e in g if e[0] == "t")
            check(texte == "Été 2" and any(e[0] == "b" for e in g) and any(e[0] == "k" and e[1] == "enter" for e in g), f"clavier : {g}")
            time.sleep(0.5)
            k = p.js("""const v = visualViewport, r = Noctys.ecran.tape.getBoundingClientRect(), s = Noctys.ecran.st.getBoundingClientRect(); return { champ: Math.round(r.bottom), visible: Math.round(v.height + v.offsetTop), ecran: Math.round(s.height), kb: getComputedStyle(document.documentElement).getPropertyValue("--kb") };""")
            check(k["champ"] <= k["visible"] + 1 and k["ecran"] > 120, f"pendant la frappe, l'écran du PC et le champ restent visibles {k}")
            p.shot("ecran-clavier")
        else:
            check(False, "clavier introuvable")

        # ---------- retour, rechargement, erreurs
        e1 = p.js("return ERR;")
        p.call("POST", "/refresh")
        p.js(HOOK)
        check(p.wait("window.Noctys && Noctys.link.ok", 20), "après un rechargement, le téléphone retrouve le PC tout seul")
        check(p.wait("document.querySelectorAll('.ia').length > 0", 10), "et la conversation")
        errs = [e for e in e1 + p.js("return ERR;") if "ResizeObserver" not in e]
        check(not errs, f"aucune erreur dans la page {errs[:5]}")
        d = [x for x in pc("GET", "/phone")["devices"] if x["online"]]
        check(bool(d), f"vu du PC : {[(x['name'], x['online']) for x in d]}")
    except Exception as e:      # noqa: BLE001 — l'essai dit où il s'est arrêté
        check(False, f"arrêt : {type(e).__name__} {e}")
        try:
            print("       ", json.dumps(p.js("return { url: location.href.slice(0, 40), t: document.body.innerText.slice(0, 400), err: window.ERR };"), ensure_ascii=False), flush=True)
            p.shot("arret")
        except Exception:      # noqa: BLE001
            pass
    finally:
        try:
            p.call("DELETE", "")
        except Exception:      # noqa: BLE001
            pass
        import signal
        os.killpg(drv.pid, signal.SIGTERM)
    print("✓ tout est bon" if not bad else f"✗ {bad} raté(s)")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
