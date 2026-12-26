"""NoctysAI — le personnage sur le bureau Windows (prototype à valider sur le vrai PC).

Lancement : Compagnon.bat (ou `python outils/compagnon_bureau.py`). NoctysAI doit tourner (le lanceur s'en charge).

Ce que fait ce programme :
- ouvre une petite fenêtre sans bord, toujours au-dessus, qui affiche le personnage (page /static/desk.html) ;
- rend les clics « traversants » autour du personnage (ils vont à la fenêtre du dessous) ;
- déplace la fenêtre : marche sur la barre des tâches, s'assoit sur le haut des fenêtres, saute, tombe,
  suit la fenêtre où il est assis, change d'écran ; se cache pendant les jeux en plein écran ;
- dit au serveur ce qui se passe (appli active, jeu) pour les règles « si… alors… » ;
- raccourci global d'arrêt des actions sur le PC (Ctrl+Alt+Échap par défaut).

Trois façons d'afficher la transparence, à tester ce soir (option --mode) :
  transparent : transparence de pywebview (le plus propre si ta version la gère)
  colorkey    : couleur clé Windows (le fond #010001 devient invisible et laisse passer les clics)
  fenetre     : repli garanti, petite fenêtre arrondie toujours au-dessus (pas de transparence)
"""
from __future__ import annotations

import argparse
import json
import math
import random
import sys
import threading
import time
import urllib.request

PORT = 8787
W, H = 300, 420           # taille de la fenêtre du personnage (× réglage « Taille »)
FOOT = 0.97               # les pieds sont à 97 % de la hauteur de la fenêtre


# =========================================================================== logique pure (testée hors Windows)
def surfaces(monitors: list, windows: list, sit_windows: bool, me_hwnd: int = 0) -> list:
    """Où il peut se poser : le bas de la zone utile de chaque écran (au-dessus de la barre des tâches)
    et, si autorisé, le haut des fenêtres visibles (pas agrandies, pas trop petites)."""
    out = [{"kind": "sol", "y": m["work"][3], "x0": m["work"][0], "x1": m["work"][2], "mon": i, "win": 0} for i, m in enumerate(monitors)]
    if sit_windows:
        for w in windows:
            l, t, r, b = w["rect"]
            if w.get("hwnd") == me_hwnd or w.get("max") or w.get("min") or (r - l) < 260 or (b - t) < 120:
                continue
            mon = next((i for i, m in enumerate(monitors) if m["work"][0] <= (l + r) / 2 < m["work"][2]), None)
            if mon is None or t <= monitors[mon]["work"][1] + 40:
                continue
            out.append({"kind": "fenetre", "y": t, "x0": l + 20, "x1": r - 20, "mon": mon, "win": w["hwnd"], "z": w.get("z", 0)})
    return out


def floor_below(surfs: list, cx: float, feet_y: float, tol: float = 6, windows: list | None = None) -> dict | None:
    """La première surface sous ses pieds (sur laquelle il retombe), en ignorant les hauts de fenêtres cachés."""
    cand = [s for s in surfs if s["x0"] <= cx <= s["x1"] and s["y"] >= feet_y - tol and not (windows and covered(s, cx, windows))]
    return min(cand, key=lambda s: s["y"]) if cand else None


def covered(surface: dict, cx: float, windows: list) -> bool:
    """Le haut de la fenêtre où il est assis est-il caché par une fenêtre plus haut dans la pile ?"""
    if surface["kind"] != "fenetre":
        return False
    for w in windows:
        if w["hwnd"] == surface["win"] or w.get("min"):
            continue
        l, t, r, b = w["rect"]
        if w.get("z", 99) < surface.get("z", 99) and l <= cx <= r and t <= surface["y"] - 5 <= b:
            return True
    return False


def follow(x: float, a: dict, b: dict) -> float:
    """Sa fenêtre a changé (de a à b) : déplacée, il la suit ; élargie ou rétrécie d'un côté, il reste en place ; rangée à côté, il garde sa place en proportion."""
    left, right = b["x0"] - a["x0"], b["x1"] - a["x1"]
    if abs(left - right) < 3:
        x += left
    elif abs(left) > 2 and abs(right) > 2:
        x = b["x0"] + (x - a["x0"]) * (b["x1"] - b["x0"]) / max(1, a["x1"] - a["x0"])
    return max(b["x0"] + 10, min(b["x1"] - 10, x))


def jump_arc(x0, y0, x1, y1, t):
    """Saut en cloche, t de 0 à 1."""
    h = max(60, abs(x1 - x0) * 0.35) + max(0, y0 - y1)
    return x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - h * 4 * t * (1 - t)


class Brain:
    """Décide où va le personnage. step(dt, monde) -> position (x des pieds au centre, y des pieds) + état."""

    def __init__(self, x, y):
        self.x, self.y, self.vy = float(x), float(y), 0.0
        self.state, self.target, self.surface, self.timer = "idle", None, None, 2.0
        self.jump = None
        self.sit_offset = 0.0

    def step(self, dt, mons, wins, st, dragged=False):
        surfs = surfaces(mons, wins, st.get("move.sit_windows", True))
        if dragged:
            self.state, self.vy, self.surface = "tenu", 0.0, None
            return self.out()
        if self.jump:
            self.jump["t"] += dt / self.jump["dur"]
            if self.jump["t"] >= 1:
                self.x, self.y, self.surface, self.jump, self.state = self.jump["x1"], self.jump["y1"], self.jump["to"], None, "idle"
            else:
                self.x, self.y = jump_arc(self.jump["x0"], self.jump["y0"], self.jump["x1"], self.jump["y1"], self.jump["t"])
                self.state = "saut"
                return self.out()
        # suivre la fenêtre où il est assis
        if self.surface and self.surface["kind"] == "fenetre":
            cur = next((s for s in surfs if s["win"] == self.surface["win"]), None)
            moved = cur and st.get("move.follow_window", True) and (cur["x0"], cur["x1"]) != (self.surface["x0"], self.surface["x1"])
            nx = follow(self.x, self.surface, cur) if moved else self.x
            if not cur or (st.get("move.hide_covered", True) and covered(cur, nx, wins)):
                self.surface = None                      # fenêtre fermée, réduite ou recouverte : il tombe
            elif st.get("move.follow_window", True):
                if moved and self.target is not None:
                    self.target = follow(self.target, self.surface, cur)
                self.x, self.y, self.surface = nx, cur["y"], cur
        fl = floor_below(surfs, self.x, self.y, windows=wins if st.get("move.hide_covered", True) else None)
        if not self.surface or abs(self.y - self.surface["y"]) > 2:
            if fl and self.y < fl["y"] - 1 and st.get("move.gravity", True):
                self.vy = min(1800, self.vy + 2600 * dt)
                self.y = min(fl["y"], self.y + self.vy * dt)
                self.state = "chute"
                if self.y >= fl["y"]:
                    self.surface, self.vy, self.state = fl, 0.0, "atterrit"
                    self.timer = max(self.timer, random.uniform(3, 6))      # il souffle un peu avant de repartir
                return self.out()
            self.surface = fl or (surfs[0] if surfs else None)
            if self.surface:
                self.y = self.surface["y"]
        # décider
        self.timer -= dt
        speed = 25 + 14 * st.get("move.speed", 5)
        if self.state == "marche" and self.target is not None:
            d = self.target - self.x
            if abs(d) < 3:
                self.state, self.timer = "idle", random.uniform(3, 9) * (11 - st.get("move.wander", 5)) / 6
            else:
                self.x += math.copysign(min(abs(d), speed * dt), d)
                self.dir = 1 if d > 0 else -1
                # bord d'une fenêtre : il s'arrête (ou saute plus tard)
                if self.surface and not (self.surface["x0"] <= self.x <= self.surface["x1"]):
                    if self.surface["kind"] == "sol" and st.get("move.change_screen", True):
                        nxt = next((s for s in surfs if s["kind"] == "sol" and s["x0"] <= self.x <= s["x1"]), None)
                        if nxt:
                            self.surface, self.y = nxt, nxt["y"]
                        else:
                            self.x = max(self.surface["x0"], min(self.surface["x1"], self.x)); self.state = "idle"
                    else:
                        self.surface = None          # il marche dans le vide : chute
        elif self.timer <= 0 and st.get("move.walk", True) and st.get("move.wander", 5) > 0 and self.surface:
            r = random.random()
            others = [s for s in surfs if s is not self.surface and s["kind"] == "fenetre" and abs(((s["x0"] + s["x1"]) / 2) - self.x) < 700]
            if st.get("move.jump_windows", True) and others and r < 0.25:
                to = random.choice(others)
                tx = random.uniform(to["x0"] + 30, to["x1"] - 30)
                self.jump = {"x0": self.x, "y0": self.y, "x1": tx, "y1": to["y"], "t": 0.0, "dur": 0.9, "to": to}
            else:
                lo, hi = self.surface["x0"] + 40, self.surface["x1"] - 40
                if st.get("move.change_screen", True) and self.surface["kind"] == "sol" and len([s for s in surfs if s["kind"] == "sol"]) > 1 and r > 0.85:
                    lo, hi = min(s["x0"] for s in surfs if s["kind"] == "sol") + 40, max(s["x1"] for s in surfs if s["kind"] == "sol") - 40
                self.target, self.state = random.uniform(lo, hi), "marche"
            self.timer = random.uniform(4, 12)
        if self.state == "atterrit":
            self.state = "idle"
        self.state = "assis" if self.state == "idle" and self.surface and self.surface["kind"] == "fenetre" else self.state
        return self.out()

    def out(self):
        return {"x": self.x, "y": self.y, "state": self.state, "dir": getattr(self, "dir", 1),
                "on": (self.surface or {}).get("kind", "air")}


# =========================================================================== Windows
class Win32:
    def __init__(self):
        import ctypes
        from ctypes import wintypes
        self.ct, self.wt = ctypes, wintypes
        self.u32 = ctypes.windll.user32
        try:
            ctypes.windll.shcore.SetProcessDpiAwareness(2)
        except Exception:
            pass

    def monitors(self):
        out = []
        ct, wt = self.ct, self.wt

        class MI(ct.Structure):
            _fields_ = [("cbSize", wt.DWORD), ("rcMonitor", wt.RECT), ("rcWork", wt.RECT), ("dwFlags", wt.DWORD)]
        cb_t = ct.WINFUNCTYPE(ct.c_int, wt.HMONITOR, wt.HDC, ct.POINTER(wt.RECT), wt.LPARAM)

        def cb(hm, *_):
            mi = MI(); mi.cbSize = ct.sizeof(MI)
            self.u32.GetMonitorInfoW(hm, ct.byref(mi))
            r, w = mi.rcMonitor, mi.rcWork
            out.append({"rect": [r.left, r.top, r.right, r.bottom], "work": [w.left, w.top, w.right, w.bottom], "primary": bool(mi.dwFlags & 1)})
            return 1
        self.u32.EnumDisplayMonitors(0, 0, cb_t(cb), 0)
        return out

    def windows(self):
        out, z = [], [0]
        ct, wt = self.ct, self.wt
        cb_t = ct.WINFUNCTYPE(ct.c_bool, wt.HWND, wt.LPARAM)

        def cb(h, _):
            z[0] += 1
            if not self.u32.IsWindowVisible(h) or self.u32.GetWindowTextLengthW(h) == 0:
                return True
            # fenêtres « cachées » de Windows 10/11 (cloaked) ignorées
            cloaked = wt.DWORD()
            try:
                ct.windll.dwmapi.DwmGetWindowAttribute(h, 14, ct.byref(cloaked), ct.sizeof(cloaked))
            except Exception:
                pass
            if cloaked.value:
                return True
            r = wt.RECT()
            # cadre visible réel (sans l'ombre invisible de Windows 10/11)
            if ct.windll.dwmapi.DwmGetWindowAttribute(h, 9, ct.byref(r), ct.sizeof(r)) != 0:
                self.u32.GetWindowRect(h, ct.byref(r))
            out.append({"hwnd": int(h), "rect": [r.left, r.top, r.right, r.bottom], "z": z[0],
                        "max": bool(self.u32.IsZoomed(h)), "min": bool(self.u32.IsIconic(h))})
            return True
        self.u32.EnumWindows(cb_t(cb), 0)
        return out

    def cursor(self):
        p = self.wt.POINT()
        self.u32.GetCursorPos(self.ct.byref(p))
        return p.x, p.y

    def foreground(self):
        h = self.u32.GetForegroundWindow()
        n = self.u32.GetWindowTextLengthW(h)
        buf = self.ct.create_unicode_buffer(n + 1)
        self.u32.GetWindowTextW(h, buf, n + 1)
        r = self.wt.RECT(); self.u32.GetWindowRect(h, self.ct.byref(r))
        return int(h or 0), buf.value, [r.left, r.top, r.right, r.bottom]

    def is_fullscreen_game(self, mons):
        h, title, r = self.foreground()
        if not h or title in ("", "Program Manager") or "NoctysAI" in title:
            return False
        cls = self.ct.create_unicode_buffer(256)
        self.u32.GetClassNameW(h, cls, 256)
        if cls.value in ("WorkerW", "Progman", "Shell_TrayWnd"):
            return False
        return any(r[0] <= m["rect"][0] and r[1] <= m["rect"][1] and r[2] >= m["rect"][2] and r[3] >= m["rect"][3] for m in mons)

    def set_clickthrough(self, hwnd, on):
        GWL_EXSTYLE, WS_EX_LAYERED, WS_EX_TRANSPARENT, WS_EX_TOOLWINDOW = -20, 0x80000, 0x20, 0x80
        st = self.u32.GetWindowLongW(hwnd, GWL_EXSTYLE) | WS_EX_LAYERED | WS_EX_TOOLWINDOW
        st = st | WS_EX_TRANSPARENT if on else st & ~WS_EX_TRANSPARENT
        self.u32.SetWindowLongW(hwnd, GWL_EXSTYLE, st)

    def colorkey(self, hwnd):
        self.set_clickthrough(hwnd, False)
        self.u32.SetLayeredWindowAttributes(hwnd, 0x00010001, 255, 0x1)   # RGB(1,0,1), LWA_COLORKEY

    def hotkey_loop(self, on_stop, mods=0x0002 | 0x0001, vk=0x1B):
        """Raccourci global (par défaut Ctrl+Alt+Échap) : bloque les actions sur le PC."""
        msg = self.wt.MSG()
        if not self.u32.RegisterHotKey(None, 1, mods | 0x4000, vk):
            print("Raccourci d'arrêt déjà utilisé par une autre application.")
            return
        while self.u32.GetMessageW(self.ct.byref(msg), None, 0, 0) != 0:
            if msg.message == 0x0312:
                on_stop()


# =========================================================================== liaison avec NoctysAI
def http(method, path, body=None, timeout=4):
    req = urllib.request.Request(f"http://127.0.0.1:{PORT}{path}", method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode() or "{}")


class Api:
    """Appelé depuis la page du personnage (window.pywebview.api). « _app » : pywebview explore les attributs publics, et gelait."""

    def __init__(self, app):
        self._app = app

    def drag(self, dx, dy):
        self._app.dragged = True
        self._app.pos[0] += dx; self._app.pos[1] += dy
        self._app.move()

    def drop(self):
        self._app.dragged = False
        self._app.brain.x, self._app.brain.y = self._app.pos[0] + self._app.w / 2, self._app.pos[1] + self._app.h * FOOT
        self._app.brain.surface = None
        try:
            http("POST", "/mood/event", {"kind": "grab"})
        except Exception:
            pass

    def hit(self, x, y, w, h):
        self._app.hitbox = (x, y, w, h)

    def stop_actions(self):
        try:
            http("POST", "/pc/stop", {})
        except Exception:
            pass

    def hide(self):
        self._app.window.hide()

    def quit(self):
        self._app.window.destroy()


class App:
    def __init__(self, mode):
        self.mode = mode
        self.win = Win32() if sys.platform == "win32" else None
        self.settings = {}
        self.dragged = False
        self.hitbox = (0.25, 0.05, 0.5, 0.93)      # zone du personnage dans la fenêtre (fractions)
        self.hidden_for_game = False
        self.size = 1.0
        self.w, self.h = W, H
        mons = self.win.monitors() if self.win else [{"rect": [0, 0, 1920, 1080], "work": [0, 0, 1920, 1040], "primary": True}]
        m = next((x for x in mons if x["primary"]), mons[0])
        self.pos = [m["work"][2] - self.w - 60, m["work"][3] - self.h * FOOT]
        self.brain = Brain(self.pos[0] + self.w / 2, m["work"][3])
        self.hwnd = 0

    def load_settings(self):
        try:
            self.settings = http("GET", "/companion/settings")["values"]
        except Exception:
            pass
        s = max(0.4, min(2.5, self.settings.get("general.size", 100) / 100))
        if abs(s - self.size) > 0.01:
            self.size = s
            self.w, self.h = int(W * s), int(H * s)
            try:
                self.window.resize(self.w, self.h)
            except Exception:
                pass

    def move(self):
        try:
            self.window.move(int(self.pos[0]), int(self.pos[1]))
        except Exception:
            pass

    def loop(self):
        import webview  # noqa
        time.sleep(1.5)
        try:
            self.hwnd = int(self.window.native.Handle.ToInt32())
        except Exception:
            self.hwnd = 0
        if self.win and self.hwnd and self.mode == "colorkey":
            self.win.colorkey(self.hwnd)
        if self.win:
            threading.Thread(target=self.win.hotkey_loop, args=(Api(self).stop_actions,), daemon=True).start()
        last_set, last_ctx, ct_state, t_prev = 0, 0, None, time.time()
        while True:
            now = time.time(); dt = min(0.1, now - t_prev); t_prev = now
            if now - last_set > 10:
                self.load_settings(); last_set = now
                if self.settings and not self.settings.get("general.enabled", True):
                    import os
                    os._exit(0)          # « Sur le bureau » éteint dans NoctysAI : le personnage s'en va
            st = self.settings
            mons = self.win.monitors() if self.win else [{"rect": [0, 0, 1920, 1080], "work": [0, 0, 1920, 1040], "primary": True}]
            wins = self.win.windows() if self.win else []
            # jeux en plein écran : il se cache (et le dit au serveur)
            game = bool(self.win and self.win.is_fullscreen_game(mons))
            if now - last_ctx > 2:
                try:
                    _, title, _ = self.win.foreground() if self.win else (0, "", None)
                    http("POST", "/companion/context", {"app": title, "game": game})
                except Exception:
                    pass
                last_ctx = now
            if game and st.get("game.hide", True) and not self.hidden_for_game:
                self.window.hide(); self.hidden_for_game = True
            elif not game and self.hidden_for_game:
                self.window.show(); self.hidden_for_game = False
            if self.hidden_for_game:
                time.sleep(0.5); continue
            # déplacements
            out = self.brain.step(dt, mons, wins, st, self.dragged)
            if not self.dragged:
                self.pos = [out["x"] - self.w / 2, out["y"] - self.h * FOOT]
                self.move()
            if out["state"] != ct_state:
                ct_state = out["state"]
                try:
                    self.window.evaluate_js(f"window.Desk && Desk.state({json.dumps(out)})")
                except Exception:
                    pass
            # clics traversants : seulement autour du personnage
            if self.win and self.hwnd and self.mode == "transparent" and st.get("touch.click_through", True):
                cx, cy = self.win.cursor()
                hx, hy, hw, hh = self.hitbox
                inside = (self.pos[0] + hx * self.w <= cx <= self.pos[0] + (hx + hw) * self.w and self.pos[1] + hy * self.h <= cy <= self.pos[1] + (hy + hh) * self.h)
                self.win.set_clickthrough(self.hwnd, not inside)
            time.sleep(1 / 30)

    def run(self):
        import webview
        url = f"http://127.0.0.1:{PORT}/static/desk.html?mode={self.mode}"
        kw = dict(width=self.w, height=self.h, x=int(self.pos[0]), y=int(self.pos[1]), frameless=True, on_top=True, easy_drag=False, js_api=Api(self))
        if self.mode == "transparent":
            kw["transparent"] = True
        elif self.mode == "colorkey":
            kw["background_color"] = "#010001"
        self.window = webview.create_window("NoctysAI — Compagnon", url, **kw)
        webview.start(self.loop, gui="edgechromium" if sys.platform == "win32" else None, debug="--debug" in sys.argv,
                      private_mode=False, storage_path=storage_dir())


def storage_dir() -> str:
    """Dossier où WebView2 peut vraiment écrire (comme la fenêtre principale)."""
    import os
    from pathlib import Path
    for c in (Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "NoctysAI" / "compagnon",
              Path(__file__).resolve().parent.parent / "memory" / "compagnon_webview",
              Path(os.environ.get("TEMP") or Path.home()) / "NoctysAI-compagnon"):
        try:
            c.mkdir(parents=True, exist_ok=True)
            t = c / ".essai"
            t.write_text("ok")
            t.unlink()
            return str(c)
        except OSError:
            continue
    return str(Path(os.environ.get("TEMP") or ".") / "NoctysAI-compagnon")


def single_instance() -> bool:
    if sys.platform != "win32":
        return True
    import ctypes
    ctypes.windll.kernel32.CreateMutexW(None, False, "NoctysAI-Compagnon-Bureau")
    return ctypes.windll.kernel32.GetLastError() != 183      # ERROR_ALREADY_EXISTS


def main():
    global PORT
    ap = argparse.ArgumentParser(description="Personnage NoctysAI sur le bureau")
    ap.add_argument("--mode", choices=["transparent", "colorkey", "fenetre"], default="transparent")
    ap.add_argument("--port", type=int, default=8787)
    ap.add_argument("--debug", action="store_true")
    a = ap.parse_args()
    PORT = a.port
    if not single_instance():
        print("Le personnage est déjà sur le bureau.")
        sys.exit(0)
    try:
        import webview  # noqa
    except ImportError:
        print("Il manque pywebview : python -m pip install pywebview")
        sys.exit(2)
    for _ in range(60):
        try:
            http("GET", "/companion/schema", timeout=2); break
        except Exception:
            print("En attente de NoctysAI…"); time.sleep(2)
    App(a.mode).run()


if __name__ == "__main__":
    main()
