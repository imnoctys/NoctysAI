"""Le PC piloté par TON téléphone : image de l'écran, souris, clavier, volume exact, presse-papiers, applications, veille.

Ces fonctions n'existent que dans le tunnel chiffré d'un téléphone relié et autorisé (tools/phone_link.py). L'IA n'y a pas accès : elle garde
sa liste d'actions précises (tools/pc_actions.py), sans souris ni clavier libres. Devant une banque, un paiement ou un gestionnaire de mots de
passe, l'image est masquée et la souris comme le clavier du téléphone ne font plus rien.
Hors Windows (développement, essais), un simulateur répond : rien n'est touché.
"""
from __future__ import annotations

import ctypes
import io
import json
import os
import re
import struct
import subprocess
import sys
import threading
import time
import zlib
from pathlib import Path

from .pc_actions import SENSITIVE

NO_WINDOW = 0x08000000
KEYS = {"enter": 0x0D, "tab": 0x09, "esc": 0x1B, "back": 0x08, "space": 0x20, "del": 0x2E, "ins": 0x2D, "home": 0x24, "end": 0x23, "pgup": 0x21,
        "pgdn": 0x22, "left": 0x25, "up": 0x26, "right": 0x27, "down": 0x28, "ctrl": 0x11, "shift": 0x10, "alt": 0x12, "win": 0x5B,
        "print": 0x2C, "menu": 0x5D, "play": 0xB3, "next": 0xB0, "prev": 0xB1, "mute": 0xAD, "vdown": 0xAE, "vup": 0xAF,
        **{f"f{i}": 0x6F + i for i in range(1, 13)}}
EXTENDED = {0x2E, 0x2D, 0x24, 0x23, 0x21, 0x22, 0x25, 0x26, 0x27, 0x28, 0x5B, 0x5D, 0x2C, 0xB3, 0xB0, 0xB1, 0xAD, 0xAE, 0xAF}
MODS = ("ctrl", "shift", "alt", "win")
MASKED = "Une fenêtre de banque, de paiement ou de mots de passe est ouverte devant : le téléphone ne fait plus rien tant qu'elle y est."
LOCKED = "Le PC est verrouillé. Déverrouille-le sur place."
ADMIN = "Cette fenêtre est lancée en administrateur : Windows interdit au téléphone de la toucher."


class RemoteError(Exception):
    pass


def _clamp(v, lo, hi):
    return lo if v < lo else hi if v > hi else v


def clean_events(events) -> list:
    """Ne garde que des gestes connus, bornés. [["m",dx,dy], ["a",x,y,écran], ["d"|"u"|"c",bouton], ["w",dy,dx], ["t",texte], ["k",touche,[mods]], ["b",n]]"""
    out = []
    for e in (events if isinstance(events, list) else [])[:120]:
        try:
            k = e[0]
            if k == "m":
                out.append(("m", int(_clamp(float(e[1]), -3000, 3000)), int(_clamp(float(e[2]), -3000, 3000))))
            elif k == "a":
                out.append(("a", _clamp(float(e[1]), 0.0, 1.0), _clamp(float(e[2]), 0.0, 1.0), int(_clamp(int(e[3]) if len(e) > 3 else 0, 0, 15))))
            elif k in ("d", "u", "c") and e[1] in ("left", "right", "middle"):
                out.append((k, e[1]))
            elif k == "w":
                out.append(("w", int(_clamp(float(e[1]), -2400, 2400)), int(_clamp(float(e[2]) if len(e) > 2 else 0, -2400, 2400))))
            elif k == "t":
                out.append(("t", str(e[1])[:2000]))
            elif k == "b":
                out.append(("b", int(_clamp(int(e[1]), 1, 400))))
            elif k == "k":
                key, mods = str(e[1]).lower(), [m for m in (e[2] if len(e) > 2 and isinstance(e[2], list) else []) if m in MODS]
                if key in KEYS or re.fullmatch(r"[a-z0-9]", key):
                    out.append(("k", key, mods))
        except (IndexError, TypeError, ValueError):
            continue
    return out


# =========================================================================== Windows
NOT_A_GAME = re.compile(r"chrome|msedge|firefox|opera|brave|vivaldi|arc\.exe|vlc|mpv|mpc-|wmplayer|video|powerpnt|explorer|noctys|spotify|netflix|photos|obs", re.I)


class WinPC:
    name = "windows"

    def __init__(self, cache: Path):
        from ctypes import wintypes as w
        self.w, self.cache = w, Path(cache)
        self.u = ctypes.WinDLL("user32", use_last_error=True)
        self.g = ctypes.WinDLL("gdi32")
        self.k = ctypes.WinDLL("kernel32", use_last_error=True)
        self.dwm = ctypes.WinDLL("dwmapi")
        P = ctypes.c_void_p
        for dll, name, res, args in (
                (self.u, "GetDC", P, [P]), (self.u, "ReleaseDC", ctypes.c_int, [P, P]), (self.g, "CreateCompatibleDC", P, [P]), (self.g, "DeleteDC", w.BOOL, [P]),
                (self.g, "SelectObject", P, [P, P]), (self.g, "DeleteObject", w.BOOL, [P]), (self.g, "SetStretchBltMode", ctypes.c_int, [P, ctypes.c_int]),
                (self.g, "SetBrushOrgEx", w.BOOL, [P, ctypes.c_int, ctypes.c_int, P]),
                (self.g, "CreateDIBSection", P, [P, P, w.UINT, P, P, w.DWORD]),
                (self.g, "StretchBlt", w.BOOL, [P, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, P, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, w.DWORD]),
                (self.g, "GetObjectW", ctypes.c_int, [P, ctypes.c_int, P]), (self.g, "GetDIBits", ctypes.c_int, [P, P, w.UINT, w.UINT, P, P, w.UINT]),
                (self.u, "GetForegroundWindow", P, []), (self.u, "WindowFromPoint", P, [w.POINT]), (self.u, "GetAncestor", P, [P, w.UINT]),
                (self.u, "GetWindowTextW", ctypes.c_int, [P, w.LPWSTR, ctypes.c_int]), (self.u, "GetWindowThreadProcessId", w.DWORD, [P, P]),
                (self.u, "IsWindowVisible", w.BOOL, [P]), (self.u, "IsIconic", w.BOOL, [P]), (self.u, "GetWindowRect", w.BOOL, [P, P]),
                (self.u, "OpenInputDesktop", P, [w.DWORD, w.BOOL, w.DWORD]), (self.u, "CloseDesktop", w.BOOL, [P]),
                (self.dwm, "DwmGetWindowAttribute", ctypes.c_long, [P, w.DWORD, P, w.DWORD]),
                (self.k, "OpenProcess", P, [w.DWORD, w.BOOL, w.DWORD]), (self.k, "CloseHandle", w.BOOL, [P]),
                (self.k, "QueryFullProcessImageNameW", w.BOOL, [P, w.DWORD, w.LPWSTR, P]),
                (self.k, "GlobalAlloc", P, [w.UINT, ctypes.c_size_t]), (self.k, "GlobalLock", P, [P]), (self.k, "GlobalUnlock", w.BOOL, [P]), (self.k, "GlobalSize", ctypes.c_size_t, [P]),
                (self.u, "OpenClipboard", w.BOOL, [P]), (self.u, "GetClipboardData", P, [w.UINT]), (self.u, "SetClipboardData", P, [w.UINT, P]),
                (self.u, "IsClipboardFormatAvailable", w.BOOL, [w.UINT]), (self.u, "RegisterClipboardFormatW", w.UINT, [w.LPCWSTR]),
                (self.u, "SendInput", w.UINT, [w.UINT, P, ctypes.c_int]), (self.u, "MapVirtualKeyW", w.UINT, [w.UINT, w.UINT])):
            f = getattr(dll, name)
            f.restype, f.argtypes = res, args
        self._dib = None          # tampon d'image réutilisé tant que la taille ne change pas
        self._sens = (0.0, "")
        self._admin: bool | None = None
        self._procs: dict[int, tuple[float, str]] = {}

        class MOUSEINPUT(ctypes.Structure):
            _fields_ = [("dx", w.LONG), ("dy", w.LONG), ("data", w.DWORD), ("flags", w.DWORD), ("time", w.DWORD), ("extra", ctypes.c_size_t)]

        class KEYBDINPUT(ctypes.Structure):
            _fields_ = [("vk", w.WORD), ("scan", w.WORD), ("flags", w.DWORD), ("time", w.DWORD), ("extra", ctypes.c_size_t)]

        class _U(ctypes.Union):
            _fields_ = [("mi", MOUSEINPUT), ("ki", KEYBDINPUT)]

        class INPUT(ctypes.Structure):
            _anonymous_ = ("u",)
            _fields_ = [("type", w.DWORD), ("u", _U)]
        self.INPUT = INPUT

    def _dpi(self):
        """Vrais pixels de l'écran pour CE fil (sinon Windows ment sur la taille des écrans agrandis à 150 %)."""
        try:
            f = self.u.SetThreadDpiAwarenessContext
            f.restype, f.argtypes = ctypes.c_void_p, [ctypes.c_void_p]
            f(ctypes.c_void_p(-4))
        except (AttributeError, OSError):
            pass

    # ---------- fenêtres et zones sensibles ----------
    def _title(self, h) -> str:
        buf = ctypes.create_unicode_buffer(400)
        self.u.GetWindowTextW(h, buf, 400)
        return buf.value

    def _exe(self, h) -> str:
        pid = self.w.DWORD()
        self.u.GetWindowThreadProcessId(h, ctypes.byref(pid))
        hit = self._procs.get(pid.value)
        if hit and time.time() - hit[0] < 30:
            return hit[1]
        name, hp = "", self.k.OpenProcess(0x1000, False, pid.value)
        if hp:
            buf, size = ctypes.create_unicode_buffer(520), self.w.DWORD(520)
            if self.k.QueryFullProcessImageNameW(hp, 0, buf, ctypes.byref(size)):
                name = os.path.basename(buf.value)
            self.k.CloseHandle(hp)
        if len(self._procs) > 400:
            self._procs.clear()
        self._procs[pid.value] = (time.time(), name)
        return name

    def _sensitive(self, h) -> bool:
        return bool(h) and bool(SENSITIVE.search(self._title(h) + " " + self._exe(h)))

    def _elevated(self, h) -> bool:
        """Fenêtre lancée en administrateur alors que NoctysAI ne l'est pas : Windows y jette nos gestes sans rien dire. Autant le dire."""
        if self._admin is None:
            self._admin = bool(ctypes.windll.shell32.IsUserAnAdmin())
        if self._admin or not h:
            return False
        pid, tok = self.w.DWORD(), ctypes.c_void_p()
        self.u.GetWindowThreadProcessId(h, ctypes.byref(pid))
        hp = self.k.OpenProcess(0x1000, False, pid.value)
        if not hp:
            return False
        adv = ctypes.WinDLL("advapi32", use_last_error=True)
        adv.OpenProcessToken.argtypes = [ctypes.c_void_p, self.w.DWORD, ctypes.c_void_p]
        ok = adv.OpenProcessToken(hp, 0x0008, ctypes.byref(tok))
        denied = not ok and ctypes.get_last_error() == 5
        if ok:
            self.k.CloseHandle(tok)
        self.k.CloseHandle(hp)
        return denied

    def locked(self) -> bool:
        d = self.u.OpenInputDesktop(0, False, 0x0100)      # refusé quand l'écran de verrouillage ou une demande d'administrateur est devant
        if not d:
            return True
        self.u.CloseDesktop(d)
        return False

    def foreground(self) -> dict:
        h = self.u.GetForegroundWindow()
        sens = self._sensitive(h)
        return {"title": "Fenêtre masquée" if sens else self._title(h)[:120] if h else "", "app": "" if sens else self._exe(h) if h else "", "masked": sens}

    def _masks(self, mon) -> list:
        """Rectangles à noircir : la partie VISIBLE de chaque fenêtre sensible (les fenêtres du dessus la couvrent)."""
        x0, y0, x1, y1 = mon
        order, found = [], [False]
        proto = ctypes.WINFUNCTYPE(self.w.BOOL, ctypes.c_void_p, self.w.LPARAM)

        def each(h, _):
            if not self.u.IsWindowVisible(h) or self.u.IsIconic(h):
                return True
            cloak = self.w.DWORD()
            self.dwm.DwmGetWindowAttribute(h, 14, ctypes.byref(cloak), 4)
            if cloak.value:
                return True
            r = self.w.RECT()
            if self.dwm.DwmGetWindowAttribute(h, 9, ctypes.byref(r), 16) != 0:
                self.u.GetWindowRect(h, ctypes.byref(r))
            a, b, c, d = max(r.left, x0), max(r.top, y0), min(r.right, x1), min(r.bottom, y1)
            if c - a < 4 or d - b < 4:
                return True
            s = self._sensitive(h)
            found[0] = found[0] or s
            order.append(((a - x0, b - y0, c - x0, d - y0), s, self.u.GetWindowLongW(ctypes.c_void_p(h), -20) & 0x20))      # 0x20 : fenêtre traversée par les clics
            return True
        self.u.EnumWindows(proto(each), 0)
        return order if found[0] else []

    # ---------- écrans et image ----------
    def screens(self) -> list[dict]:
        self._dpi()
        out = []
        proto = ctypes.WINFUNCTYPE(self.w.BOOL, ctypes.c_void_p, ctypes.c_void_p, ctypes.POINTER(self.w.RECT), self.w.LPARAM)

        class INFO(ctypes.Structure):
            _fields_ = [("size", self.w.DWORD), ("mon", self.w.RECT), ("work", self.w.RECT), ("flags", self.w.DWORD)]

        def each(m, _dc, _r, _p):
            i = INFO()
            i.size = ctypes.sizeof(INFO)
            self.u.GetMonitorInfoW(ctypes.c_void_p(m), ctypes.byref(i))
            out.append({"x": i.mon.left, "y": i.mon.top, "w": i.mon.right - i.mon.left, "h": i.mon.bottom - i.mon.top, "main": bool(i.flags & 1)})
            return True
        self.u.EnumDisplayMonitors(None, None, proto(each), 0)
        out.sort(key=lambda s: (not s["main"], s["x"], s["y"]))
        return [{**s, "id": n} for n, s in enumerate(out)]

    def front_screen(self) -> int:
        """L'écran où se trouve la fenêtre active."""
        r = self.w.RECT()
        if not self.u.GetWindowRect(self.u.GetForegroundWindow(), ctypes.byref(r)):
            return 0
        x, y = (r.left + r.right) // 2, (r.top + r.bottom) // 2
        return next((s["id"] for s in self.screens() if s["x"] <= x < s["x"] + s["w"] and s["y"] <= y < s["y"] + s["h"]), 0)

    def capture(self, mon: int, width: int, quality: int, last: int = 0) -> dict:
        """{same} si rien n'a bougé, {locked}, ou {jpeg, w, h, sig}. Curseur en fraction de l'écran dans tous les cas."""
        from PIL import Image, ImageChops, ImageDraw
        self._dpi()
        if self.locked():
            return {"locked": True}
        scr = self.screens()
        s = scr[mon if 0 <= mon < len(scr) else 0]
        tw = int(_clamp(width, 320, min(2560, s["w"])))
        th = max(2, round(s["h"] * tw / s["w"]))
        p = self.w.POINT()
        self.u.GetCursorPos(ctypes.byref(p))
        cur = ((p.x - s["x"]) / s["w"], (p.y - s["y"]) / s["h"])
        sdc = self.u.GetDC(None)
        try:
            if not self._dib or self._dib[0] != (tw, th):
                if self._dib:
                    self.g.DeleteObject(self._dib[2])
                    self.g.DeleteDC(self._dib[1])
                hdr = struct.pack("<IiiHHIIiiII", 40, tw, -th, 1, 32, 0, 0, 0, 0, 0, 0)
                mdc, bits = self.g.CreateCompatibleDC(sdc), ctypes.c_void_p()
                bmp = self.g.CreateDIBSection(mdc, hdr, 0, ctypes.byref(bits), None, 0)
                if not bmp:
                    self.g.DeleteDC(mdc)
                    raise RemoteError("Windows refuse la capture de l'écran.")
                self.g.SelectObject(mdc, bmp)
                self.g.SetStretchBltMode(mdc, 4)      # HALFTONE : image réduite lisible
                self.g.SetBrushOrgEx(mdc, 0, 0, None)
                self._dib = ((tw, th), mdc, bmp, bits)
            _, mdc, _, bits = self._dib
            if not self.g.StretchBlt(mdc, 0, 0, tw, th, sdc, s["x"], s["y"], s["w"], s["h"], 0x00CC0020):
                return {"locked": True}
            self.g.GdiFlush()
            raw = ctypes.string_at(bits, tw * th * 4)
        finally:
            self.u.ReleaseDC(None, sdc)
        order = self._masks((s["x"], s["y"], s["x"] + s["w"], s["y"] + s["h"]))
        sig = zlib.crc32(raw, zlib.crc32(repr(order).encode())) or 1
        if sig == last:
            return {"same": True, "cur": cur}
        im = Image.frombuffer("RGB", (tw, th), raw, "raw", "BGRX", 0, 1)
        masked = False
        if order:
            f = tw / s["w"]
            above, hide = Image.new("L", (tw, th)), Image.new("L", (tw, th))
            for (a, b, c, d), sens, through in order:      # de la fenêtre du dessus vers celle du dessous
                box = (int(a * f) - 1, int(b * f) - 1, int(c * f) + 1, int(d * f) + 1)
                if sens:
                    one = Image.new("L", (tw, th))
                    ImageDraw.Draw(one).rectangle(box, fill=255)
                    hide = ImageChops.lighter(hide, ImageChops.subtract(one, above))      # sa partie visible seulement
                if not through:
                    ImageDraw.Draw(above).rectangle((box[0] + 2, box[1] + 2, box[2] - 2, box[3] - 2), fill=255)
            if hide.getbbox():
                masked = True
                im = im.copy()
                im.paste((24, 22, 34), mask=hide)
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=int(_clamp(quality, 25, 90)))
        return {"jpeg": buf.getvalue(), "w": tw, "h": th, "sig": sig, "cur": cur, "masked": masked}

    # ---------- ce qui se passe (situations et règles du Compagnon) ----------
    def playing(self) -> bool:
        """Un jeu prend-il tout l'écran ? Windows le sait : c'est ce qui lui fait taire ses notifications."""
        self._dpi()
        st, h, r = ctypes.c_int(), self.u.GetForegroundWindow(), self.w.RECT()
        ctypes.windll.shell32.SHQueryUserNotificationState(ctypes.byref(st))
        if st.value == 3 or not h or NOT_A_GAME.search(self._exe(h)):
            return st.value == 3
        self.u.GetWindowRect(h, ctypes.byref(r))      # fenêtre sans bordure, de la taille d'un écran : c'est ainsi que tournent la plupart des jeux
        whole = any(r.left <= s["x"] and r.top <= s["y"] and r.right >= s["x"] + s["w"] and r.bottom >= s["y"] + s["h"] for s in self.screens())
        return st.value == 2 or whole and ctypes.windll.user32.GetWindowLongW(ctypes.c_void_p(h), -16) & 0xC00000 != 0xC00000

    def in_call(self) -> bool:
        """Discord se sert-il du micro en ce moment ? Windows note quel programme l'utilise (l'icône de micro près de l'horloge)."""
        import winreg
        base = r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone"
        for path in (base + r"\NonPackaged", base):
            try:
                with winreg.OpenKey(winreg.HKEY_CURRENT_USER, path) as k:
                    for i in range(winreg.QueryInfoKey(k)[0]):
                        name = winreg.EnumKey(k, i)
                        if "discord" not in name.lower() and "vesktop" not in name.lower():
                            continue
                        with winreg.OpenKey(k, name) as a:
                            if winreg.QueryValueEx(a, "LastUsedTimeStart")[0] and not winreg.QueryValueEx(a, "LastUsedTimeStop")[0]:
                                return True
            except OSError:
                continue
        return False

    def wake(self):
        """Rallume un écran éteint par Windows : un aller-retour d'un pixel, sans rien toucher."""
        if not self.locked():
            self._send([self._mouse(1, 1, 0), self._mouse(1, -1, 0)])

    # ---------- souris et clavier ----------
    def _mouse(self, flags, dx=0, dy=0, data=0):
        i = self.INPUT(type=0)
        i.mi.dx, i.mi.dy, i.mi.data, i.mi.flags = int(dx), int(dy), data & 0xFFFFFFFF, flags
        return i

    def _key(self, vk, up=False):
        i = self.INPUT(type=1)
        i.ki.vk, i.ki.scan, i.ki.flags = vk, self.u.MapVirtualKeyW(vk, 0), (2 if up else 0) | (1 if vk in EXTENDED else 0)
        return i

    def _uni(self, unit, up=False):
        i = self.INPUT(type=1)
        i.ki.scan, i.ki.flags = unit, 4 | (2 if up else 0)
        return i

    def _send(self, items):
        for n in range(0, len(items), 64):
            part = items[n:n + 64]
            arr = (self.INPUT * len(part))(*part)
            self.u.SendInput(len(part), ctypes.byref(arr), ctypes.sizeof(self.INPUT))

    def inject(self, events) -> str:
        """Exécute les gestes du téléphone. Renvoie "" ou la raison du refus."""
        ev = clean_events(events)
        if not ev:
            return ""
        self._dpi()
        now = time.monotonic()
        if now - self._sens[0] > 0.25 or any(e[0] in "dctkb" for e in ev):
            h = self.u.GetForegroundWindow()
            self._sens = (now, LOCKED if self.locked() else MASKED if self._sensitive(h) else ADMIN if any(e[0] in "tkb" for e in ev) and self._elevated(h) else "")
        if self._sens[1]:
            return self._sens[1]
        out, scr = [], None
        flags = {"left": (2, 4), "right": (8, 16), "middle": (32, 64)}
        for e in ev:
            k = e[0]
            if k == "m":
                out.append(self._mouse(1, e[1], e[2]))
            elif k == "a":
                scr = scr or self.screens()
                s = scr[e[3] if e[3] < len(scr) else 0]
                vx, vy, vw, vh = (self.u.GetSystemMetrics(n) for n in (76, 77, 78, 79))
                px, py = s["x"] + e[1] * (s["w"] - 1), s["y"] + e[2] * (s["h"] - 1)
                out.append(self._mouse(0x8000 | 0x4000 | 1, round((px - vx) * 65535 / max(1, vw - 1)), round((py - vy) * 65535 / max(1, vh - 1))))
            elif k in "duc":
                if k != "u":      # la fenêtre SOUS la souris compte aussi, pas seulement celle de devant
                    self._send(out)
                    out = []
                    p = self.w.POINT()
                    self.u.GetCursorPos(ctypes.byref(p))
                    under = self.u.GetAncestor(self.u.WindowFromPoint(p), 2)
                    if self._sensitive(under) or self._elevated(under):
                        return MASKED if self._sensitive(under) else ADMIN
                dn, up = flags[e[1]]
                out += [self._mouse(dn)] if k == "d" else [self._mouse(up)] if k == "u" else [self._mouse(dn), self._mouse(up)]
            elif k == "w":
                if e[1]:
                    out.append(self._mouse(0x0800, data=e[1]))
                if e[2]:
                    out.append(self._mouse(0x1000, data=e[2]))
            elif k == "t":
                for ch in e[1].replace("\r\n", "\n"):
                    if ch in "\n\t":
                        vk = 0x0D if ch == "\n" else 0x09
                        out += [self._key(vk), self._key(vk, True)]
                    elif ch >= " ":
                        raw = ch.encode("utf-16-le")
                        units = struct.unpack(f"<{len(raw) // 2}H", raw)
                        out += [self._uni(x) for x in units] + [self._uni(x, True) for x in units]
            elif k == "b":
                out += [self._key(8), self._key(8, True)] * e[1]
            elif k == "k":
                vk = KEYS.get(e[1]) or ord(e[1].upper())
                mods = [KEYS[m] for m in e[2]]
                out += [self._key(m) for m in mods] + [self._key(vk), self._key(vk, True)] + [self._key(m, True) for m in reversed(mods)]
        self._send(out)
        return ""

    # ---------- volume (Core Audio : la vraie valeur, pas des appuis sur une touche) ----------
    def _audio(self, fn, iface="5CDF2C82-841E-4546-9722-0CF74078229A"):
        """Appelle fn(objet, vt) avec une interface de la sortie son par défaut : le volume, ou le niveau joué (IAudioMeterInformation)."""
        ole = ctypes.WinDLL("ole32")
        ole.CoInitializeEx(None, 0)

        def guid(s):
            import uuid
            return (ctypes.c_ubyte * 16).from_buffer_copy(uuid.UUID(s).bytes_le)

        def vt(p, n, *types):
            table = ctypes.cast(ctypes.cast(p, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
            return ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, *types)(table[n])
        P, D = ctypes.c_void_p, ctypes.c_uint32
        enum, dev, vol = P(), P(), P()
        clsid, iid = guid("BCDE0395-E52F-467C-8E3D-C4579291692E"), guid("A95664D2-9614-4F35-A746-DE8DB63617E6")
        if ole.CoCreateInstance(ctypes.byref(clsid), None, 23, ctypes.byref(iid), ctypes.byref(enum)) != 0 or not enum:
            raise RemoteError("Pas de sortie son sur ce PC.")
        try:
            if vt(enum, 4, D, D, P)(enum, 0, 1, ctypes.byref(dev)) != 0 or not dev:
                raise RemoteError("Pas de sortie son sur ce PC.")
            iid2 = guid(iface)
            if vt(dev, 3, P, D, P, P)(dev, ctypes.byref(iid2), 23, None, ctypes.byref(vol)) != 0 or not vol:
                raise RemoteError("Volume inaccessible.")
            return fn(vol, vt)
        finally:
            for p in (vol, dev, enum):
                if p:
                    vt(p, 2)(p)

    def volume(self, level: float | None = None, mute: bool | None = None) -> dict:
        def run(v, vt):
            if level is not None:
                vt(v, 7, ctypes.c_float, ctypes.c_void_p)(v, ctypes.c_float(_clamp(float(level), 0.0, 1.0)), None)
            if mute is not None:
                vt(v, 14, ctypes.c_int, ctypes.c_void_p)(v, 1 if mute else 0, None)
            f, m = ctypes.c_float(), ctypes.c_int()
            vt(v, 9, ctypes.c_void_p)(v, ctypes.byref(f))
            vt(v, 15, ctypes.c_void_p)(v, ctypes.byref(m))
            return {"level": round(f.value, 3), "mute": bool(m.value)}
        return self._audio(run)

    def sounding(self, secs: float = 0.4) -> bool:
        """Est-ce que le PC joue du son en ce moment, quelle que soit l'application ?"""
        def run(m, vt):
            f, end = ctypes.c_float(), time.monotonic() + secs
            while time.monotonic() < end:
                vt(m, 3, ctypes.c_void_p)(m, ctypes.byref(f))
                if f.value > 0.0005:
                    return True
                time.sleep(0.04)
            return False
        return self._audio(run, "C02216F6-8C67-4B5B-9D00-D008E73E0064")

    # ---------- presse-papiers ----------
    def _clip(self):
        for _ in range(12):
            if self.u.OpenClipboard(None):
                return
            time.sleep(0.03)
        raise RemoteError("Le presse-papiers est occupé par un autre programme.")

    def clip_get(self) -> str:
        self._clip()
        try:
            # Les gestionnaires de mots de passe marquent ce qu'ils copient : on ne l'envoie jamais
            for name in ("ExcludeClipboardContentFromMonitorProcessing", "Clipboard Viewer Ignore"):
                if self.u.IsClipboardFormatAvailable(self.u.RegisterClipboardFormatW(name)):
                    raise RemoteError("Contenu protégé (gestionnaire de mots de passe) : il reste sur le PC.")
            h = self.u.GetClipboardData(13)
            if not h:
                return ""
            p = self.k.GlobalLock(h)
            try:
                return ctypes.wstring_at(p)[:20000] if p else ""
            finally:
                self.k.GlobalUnlock(h)
        finally:
            self.u.CloseClipboard()

    def clip_set(self, text: str):
        raw = str(text)[:20000].replace("\r\n", "\n").replace("\n", "\r\n").encode("utf-16-le") + b"\0\0"
        self._clip()
        try:
            self.u.EmptyClipboard()
            h = self.k.GlobalAlloc(0x0002, len(raw))
            p = self.k.GlobalLock(h)
            ctypes.memmove(p, raw, len(raw))
            self.k.GlobalUnlock(h)
            if not self.u.SetClipboardData(13, h):
                raise RemoteError("Windows a refusé le texte.")
        finally:
            self.u.CloseClipboard()

    # ---------- applications du menu Démarrer ----------
    def list_apps(self) -> list[dict]:
        r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command",
                            "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress"],
                           capture_output=True, timeout=40, creationflags=NO_WINDOW)
        d = json.loads(r.stdout.decode("utf-8", "replace") or "[]")
        return [{"name": str(a.get("Name") or ""), "id": str(a.get("AppID") or "")} for a in (d if isinstance(d, list) else [d])]

    def open_app(self, app_id: str):
        subprocess.Popen(["explorer.exe", "shell:AppsFolder\\" + app_id], close_fds=True)

    def icon(self, app_id: str, size: int = 96) -> bytes:
        """Vraie icône de l'application, en PNG (l'image que montre le menu Démarrer)."""
        import uuid
        from PIL import Image
        ole, shell = ctypes.WinDLL("ole32"), ctypes.WinDLL("shell32")
        ole.CoInitializeEx(None, 2)
        iid = (ctypes.c_ubyte * 16).from_buffer_copy(uuid.UUID("BCC18B79-BA16-442F-80C4-8A59C30C463B").bytes_le)      # IShellItemImageFactory
        item = ctypes.c_void_p()
        if shell.SHCreateItemFromParsingName(ctypes.c_wchar_p("shell:AppsFolder\\" + app_id), None, ctypes.byref(iid), ctypes.byref(item)) != 0 or not item:
            raise RemoteError("Icône introuvable.")
        table = ctypes.cast(ctypes.cast(item, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
        bmp = ctypes.c_void_p()
        try:
            hr = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, self.w.SIZE, ctypes.c_int, ctypes.c_void_p)(table[3])(item, self.w.SIZE(size, size), 0x4 | 0x20, ctypes.byref(bmp))
            if hr != 0 or not bmp:
                raise RemoteError("Icône introuvable.")
            head = ctypes.create_string_buffer(struct.pack("<IiiHHIIiiII", 40, size, -size, 1, 32, 0, 0, 0, 0, 0, 0))
            bits, dc = ctypes.create_string_buffer(size * size * 4), self.u.GetDC(None)
            self.g.GetDIBits(dc, bmp, 0, size, bits, head, 0)
            self.u.ReleaseDC(None, dc)
            im = Image.frombuffer("RGBA", (size, size), bits.raw, "raw", "BGRa", 0, 1)      # couleurs prémultipliées par la transparence
            if not im.getchannel("A").getbbox():      # vieille icône sans transparence
                im = Image.frombuffer("RGB", (size, size), bits.raw, "raw", "BGRX", 0, 1)
            buf = io.BytesIO()
            im.save(buf, "PNG")
            return buf.getvalue()
        finally:
            if bmp:
                self.g.DeleteObject(bmp)
            ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)(table[2])(item)

    # ---------- alimentation ----------
    def sleep(self):
        ctypes.WinDLL("powrprof").SetSuspendState(0, 0, 0)

    def power(self, what: str):
        """Tout de suite et sans forcer (« /t 0 ») : un document pas enregistré retient Windows, rien n'est perdu."""
        r = subprocess.run(["shutdown", {"eteindre": "/s", "redemarrer": "/r"}[what], "/t", "0"], capture_output=True, timeout=15, creationflags=NO_WINDOW)
        if r.returncode:
            raise RemoteError("Windows a refusé : " + r.stderr.decode("cp850", "replace").strip()[:200])


# =========================================================================== simulateur
class DryPC:
    name = "simulation"

    def __init__(self, cache: Path):
        self.cache = Path(cache)
        self.log: list = []
        self.cur = [0.5, 0.5]
        self.lvl, self.mut, self.clip, self.sens, self.lock = 0.42, False, "Texte copié sur le PC", False, False
        self.typed, self.play = "", True

    def locked(self):
        return self.lock

    def foreground(self):
        return {"title": "Fenêtre masquée" if self.sens else "Lofi girl, YouTube", "app": "" if self.sens else "chrome.exe", "masked": self.sens}

    def screens(self):
        return [{"id": 0, "x": 0, "y": 0, "w": 2560, "h": 1440, "main": True}, {"id": 1, "x": 2560, "y": 0, "w": 1920, "h": 1080, "main": False}]

    def front_screen(self):
        return 0

    def capture(self, mon, width, quality, last=0):
        from PIL import Image, ImageDraw
        if self.lock:
            return {"locked": True}
        s = self.screens()[mon if mon in (0, 1) else 0]
        w = int(_clamp(width, 320, 2560))
        h = round(s["h"] * w / s["w"])
        im = Image.new("RGB", (w, h), (28, 34, 58) if not mon else (40, 28, 48))
        d, f = ImageDraw.Draw(im), w / 1280
        d.rectangle((0, h - 44 * f, w, h), fill=(16, 18, 30))
        for i in range(9):
            d.rounded_rectangle((w / 2 - 200 * f + i * 46 * f, h - 38 * f, w / 2 - 168 * f + i * 46 * f, h - 6 * f), 6, fill=(70 + i * 18, 90, 190 - i * 12))
        d.rounded_rectangle((120 * f, 70 * f, 900 * f, 560 * f), 10, fill=(245, 246, 250))
        d.rectangle((120 * f, 70 * f, 900 * f, 104 * f), fill=(222, 225, 235))
        d.text((140 * f, 80 * f), "Bloc-notes", fill=(40, 40, 60))
        d.text((140 * f, 130 * f), self.typed[-600:] or "Ce que tu tapes sur le téléphone s'écrit ici.", fill=(30, 30, 40))
        if self.sens:
            d.rectangle((120 * f, 70 * f, 900 * f, 560 * f), fill=(24, 22, 34))
        sig = zlib.crc32(im.tobytes()) or 1
        if sig == last:
            return {"same": True, "cur": tuple(self.cur)}
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=quality)
        return {"jpeg": buf.getvalue(), "w": w, "h": h, "sig": sig, "cur": tuple(self.cur), "masked": self.sens}

    def inject(self, events):
        if self.lock or self.sens:
            return LOCKED if self.lock else MASKED
        for e in clean_events(events):
            self.log.append(e)
            if e[0] == "m":
                self.cur = [_clamp(self.cur[0] + e[1] / 2560, 0, 1), _clamp(self.cur[1] + e[2] / 1440, 0, 1)]
            elif e[0] == "a":
                self.cur = [e[1], e[2]]
            elif e[0] == "t":
                self.typed += e[1]
            elif e[0] == "b":
                self.typed = self.typed[:-e[1]]
            elif e[0] == "k" and e[1] == "enter":
                self.typed += "\n"
        return ""

    def volume(self, level=None, mute=None):
        if level is not None:
            self.lvl = _clamp(float(level), 0, 1)
        if mute is not None:
            self.mut = bool(mute)
        return {"level": round(self.lvl, 3), "mute": self.mut}

    def sounding(self, secs=0.0):
        return self.play

    def clip_get(self):
        return self.clip

    def clip_set(self, text):
        self.clip = str(text)

    def list_apps(self):
        return [{"name": n, "id": "sim." + n} for n in ("Bloc-notes", "Calculatrice", "Chrome", "Discord", "Explorateur de fichiers", "Medal", "OBS Studio", "Paramètres", "Paint",
                                                         "Photos", "Spotify", "Steam", "Visual Studio Code", "VLC")] + [{"name": "Désinstaller Steam", "id": "sim.x"}]

    def open_app(self, app_id):
        self.log.append(("app", app_id))

    def icon(self, app_id, size=96):
        from PIL import Image, ImageDraw
        h = zlib.crc32(app_id.encode())
        im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        ImageDraw.Draw(im).rounded_rectangle((4, 4, size - 4, size - 4), 22, fill=(60 + h % 180, 60 + (h >> 8) % 180, 60 + (h >> 16) % 180, 255))
        buf = io.BytesIO()
        im.save(buf, "PNG")
        return buf.getvalue()

    def playing(self):
        return False

    def in_call(self):
        return False

    def wake(self):
        pass

    def sleep(self):
        self.log.append(("veille",))

    def power(self, what):
        self.log.append((what,))


# =========================================================================== façade
JUNK = re.compile(r"d[ée]sinstall|uninstall|read ?me|lisez|licen[cs]e|release notes|website|site web|documentation|manual|manuel|help|aide$|what's new|https?:", re.I)


class PCRemote:
    def __init__(self, cache: Path, backend=None):
        self.cache = Path(cache)
        if backend is None:
            try:
                backend = WinPC(cache) if sys.platform == "win32" else DryPC(cache)
            except Exception:      # noqa: BLE001 : jamais au point d'empêcher NoctysAI de démarrer
                backend = DryPC(cache)
        self.b = backend
        self._apps: tuple[float, list] = (0.0, [])
        self._lock = threading.Lock()

    def __getattr__(self, name):
        return getattr(self.b, name)

    def apps(self, refresh: bool = False) -> list[dict]:
        """Applications du menu Démarrer, sans les « Désinstaller… ». Gardées une journée."""
        f = self.cache / "applications.json"
        with self._lock:
            if not self._apps[1] and not refresh:
                try:
                    self._apps = (f.stat().st_mtime, json.loads(f.read_text(encoding="utf-8")))
                except (OSError, ValueError):
                    pass
            if refresh or not self._apps[1] or time.time() - self._apps[0] > 86400:
                seen, out = set(), []
                for a in self.b.list_apps():
                    n = a["name"].strip()
                    if n and a["id"] and not JUNK.search(n) and n.lower() not in seen:
                        seen.add(n.lower())
                        out.append({"name": n[:80], "id": a["id"], "key": f"{zlib.crc32(a['id'].encode()):08x}"})
                if out:
                    out.sort(key=lambda a: a["name"].lower())
                    self._apps = (time.time(), out)
                    self.cache.mkdir(parents=True, exist_ok=True)
                    f.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
            return self._apps[1]

    def app(self, key: str) -> dict:
        """Une application de la liste : le téléphone n'envoie qu'un repère, jamais un chemin ni une commande."""
        a = next((x for x in self.apps() if x["key"] == key), None)
        if not a:
            raise RemoteError("Cette application n'est plus dans le menu Démarrer.")
        return a

    def app_icon(self, key: str) -> bytes:
        f = self.cache / "icones" / f"{key}.png"
        a = self.app(key)
        try:
            return f.read_bytes()
        except OSError:
            data = self.b.icon(a["id"])
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(data)
            return data
