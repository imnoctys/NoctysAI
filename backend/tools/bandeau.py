"""Bandeau Windows toujours visible tant qu'un téléphone voit l'écran ou tient la souris.

Il s'affiche même quand la fenêtre de NoctysAI est réduite : personne ne peut regarder ce PC sans que ça se voie.
« Couper » arrête tout de suite l'écran, la souris et la télécommande. Le bandeau se déplace à la souris.
Il ne prend jamais le focus (rien n'est interrompu dans un jeu ou un texte) et n'apparaît pas dans l'image envoyée au téléphone.
"""
from __future__ import annotations

import ctypes
import os
import threading

WM_DESTROY, WM_PAINT, WM_NCHITTEST, WM_LBUTTONUP, WM_MOUSEACTIVATE, MAJ, FIN = 0x2, 0xF, 0x84, 0x202, 0x21, 0x8001, 0x8002


class Bandeau:
    def __init__(self, on_cut):
        self.on_cut, self.text, self.error = on_cut, "", ""
        self.filmable = False      # vrai seulement dans les essais, pour vérifier le dessin sur une capture
        self._thread: threading.Thread | None = None
        self._ready, self.hwnd, self._btn, self._moved = threading.Event(), 0, (0, 0, 0, 0), False

    def set(self, text: str):
        """Texte à montrer ; "" pour cacher le bandeau. Sans effet hors Windows."""
        if os.name != "nt" or text == self.text:
            return
        self.text = text
        if not self._thread or not self._thread.is_alive():
            if not text:
                return
            self._ready.clear()
            self._thread = threading.Thread(target=self._run, name="bandeau", daemon=True)
            self._thread.start()
        self._ready.wait(3)
        if self.hwnd:
            self._u.PostMessageW(self.hwnd, MAJ, 0, 0)

    def close(self):
        if self.hwnd:
            self._u.PostMessageW(self.hwnd, FIN, 0, 0)

    # ------------------------------------------------------------ fenêtre
    def _run(self):
        try:
            self._window()
        except Exception as e:      # noqa: BLE001 : le contrôle marche sans bandeau, la pastille de l'interface reste
            self.error = f"{type(e).__name__} : {e}"
        finally:
            self.hwnd = 0
            self._ready.set()

    def _window(self):
        from ctypes import wintypes as w
        P, L = ctypes.c_void_p, ctypes.c_ssize_t
        u = self._u = ctypes.WinDLL("user32", use_last_error=True)
        g, k = ctypes.WinDLL("gdi32"), ctypes.WinDLL("kernel32")
        PROC = ctypes.WINFUNCTYPE(L, P, w.UINT, w.WPARAM, w.LPARAM)

        class PAINT(ctypes.Structure):
            _fields_ = [("hdc", P), ("erase", w.BOOL), ("rc", w.RECT), ("a", w.BOOL), ("b", w.BOOL), ("r", ctypes.c_byte * 32)]

        class CLASS(ctypes.Structure):
            _fields_ = [("style", w.UINT), ("proc", PROC), ("a", ctypes.c_int), ("b", ctypes.c_int), ("inst", P), ("icon", P), ("cursor", P), ("brush", P),
                        ("menu", w.LPCWSTR), ("name", w.LPCWSTR)]
        for dll, name, res, args in (
                (u, "DefWindowProcW", L, [P, w.UINT, w.WPARAM, w.LPARAM]), (u, "PostMessageW", w.BOOL, [P, w.UINT, w.WPARAM, w.LPARAM]), (u, "RegisterClassW", w.ATOM, [P]),
                (u, "CreateWindowExW", P, [w.DWORD, w.LPCWSTR, w.LPCWSTR, w.DWORD] + [ctypes.c_int] * 4 + [P] * 4), (u, "GetMessageW", w.BOOL, [P, P, w.UINT, w.UINT]),
                (u, "DispatchMessageW", L, [P]), (u, "BeginPaint", P, [P, P]), (u, "EndPaint", w.BOOL, [P, P]), (u, "GetDC", P, [P]), (u, "ReleaseDC", ctypes.c_int, [P, P]),
                (u, "FillRect", ctypes.c_int, [P, P, P]), (u, "DrawTextW", ctypes.c_int, [P, w.LPCWSTR, ctypes.c_int, P, w.UINT]), (u, "SetWindowPos", w.BOOL, [P, P] + [ctypes.c_int] * 4 + [w.UINT]),
                (u, "ShowWindow", w.BOOL, [P, ctypes.c_int]), (u, "InvalidateRect", w.BOOL, [P, P, w.BOOL]), (u, "SetWindowRgn", ctypes.c_int, [P, P, w.BOOL]), (u, "GetWindowRect", w.BOOL, [P, P]),
                (u, "LoadCursorW", P, [P, P]), (u, "DestroyWindow", w.BOOL, [P]), (u, "PostQuitMessage", None, [ctypes.c_int]), (u, "SetWindowDisplayAffinity", w.BOOL, [P, w.DWORD]),
                (g, "CreateFontW", P, [ctypes.c_int] * 5 + [w.DWORD] * 8 + [w.LPCWSTR]), (g, "SelectObject", P, [P, P]), (g, "DeleteObject", w.BOOL, [P]), (g, "CreateSolidBrush", P, [w.DWORD]),
                (g, "SetTextColor", w.DWORD, [P, w.DWORD]), (g, "SetBkMode", ctypes.c_int, [P, ctypes.c_int]), (g, "CreateRoundRectRgn", P, [ctypes.c_int] * 6), (g, "RoundRect", w.BOOL, [P] + [ctypes.c_int] * 6),
                (g, "Ellipse", w.BOOL, [P] + [ctypes.c_int] * 4), (g, "GetStockObject", P, [ctypes.c_int]), (g, "GetTextExtentPoint32W", w.BOOL, [P, w.LPCWSTR, ctypes.c_int, P]), (k, "GetModuleHandleW", P, [w.LPCWSTR])):
            f = getattr(dll, name)
            f.restype, f.argtypes = res, args
        dpi = 96
        try:
            u.SetThreadDpiAwarenessContext.argtypes = [P]
            u.SetThreadDpiAwarenessContext(P(-4))
            dpi = u.GetDpiForSystem() or 96
        except Exception:      # noqa: BLE001 : Windows ancien
            pass
        px = lambda n: round(n * dpi / 96)      # noqa: E731
        font, bold = (g.CreateFontW(-px(14), 0, 0, 0, weight, 0, 0, 0, 1, 0, 0, 5, 0, "Segoe UI") for weight in (400, 600))
        black, white, red, none = g.CreateSolidBrush(0x141111), g.CreateSolidBrush(0xFFFFFF), g.CreateSolidBrush(0x5555FF), g.GetStockObject(8)
        LABEL = "Couper"

        def width(hdc, text, fnt):
            s = w.SIZE()
            g.SelectObject(hdc, fnt)
            g.GetTextExtentPoint32W(hdc, text, len(text), ctypes.byref(s))
            return s.cx

        def layout(h):
            if not self.text:
                u.ShowWindow(h, 0)
                self._moved = False
                return
            hdc = u.GetDC(h)
            tw, bw = width(hdc, self.text, font), width(hdc, LABEL, bold) + px(26)
            u.ReleaseDC(h, hdc)
            W, H = px(16) + px(9) + px(10) + tw + px(16) + bw + px(6), px(40)
            self._btn = (W - bw - px(6), px(6), W - px(6), H - px(6))
            r = w.RECT()
            u.GetWindowRect(h, ctypes.byref(r))
            x, y = ((r.left + r.right - W) // 2, r.top) if self._moved else ((u.GetSystemMetrics(0) - W) // 2, px(10))
            u.SetWindowRgn(h, g.CreateRoundRectRgn(0, 0, W + 1, H + 1, H, H), True)
            u.SetWindowPos(h, P(-1), x, y, W, H, 0x0010 | 0x0040)      # au-dessus de tout, sans prendre le focus
            u.InvalidateRect(h, None, True)

        def paint(h):
            ps, rc = PAINT(), w.RECT()
            hdc = u.BeginPaint(h, ctypes.byref(ps))
            u.GetWindowRect(h, ctypes.byref(rc))
            W, H, b = rc.right - rc.left, rc.bottom - rc.top, self._btn
            u.FillRect(hdc, ctypes.byref(w.RECT(0, 0, W, H)), black)
            g.SelectObject(hdc, none)
            g.SelectObject(hdc, red)
            g.Ellipse(hdc, px(16), H // 2 - px(4), px(16) + px(9), H // 2 + px(5))
            g.SetBkMode(hdc, 1)
            for text, fnt, color, box in ((self.text, font, 0xFFFFFF, (px(35), 0, b[0] - px(8), H)), (LABEL, bold, 0x111111, b)):
                if text is LABEL:
                    g.SelectObject(hdc, white)
                    g.RoundRect(hdc, *b, b[3] - b[1], b[3] - b[1])
                g.SelectObject(hdc, fnt)
                g.SetTextColor(hdc, color)
                u.DrawTextW(hdc, text, len(text), ctypes.byref(w.RECT(*box)), 0x4 | 0x20 | 0x800 | (0x1 if text is LABEL else 0))
            u.EndPaint(h, ctypes.byref(ps))

        def inside(h, lp, screen):
            x, y = ctypes.c_short(lp & 0xFFFF).value, ctypes.c_short((lp >> 16) & 0xFFFF).value
            if screen:
                r = w.RECT()
                u.GetWindowRect(h, ctypes.byref(r))
                x, y = x - r.left, y - r.top
            b = self._btn
            return b[0] <= x <= b[2] and b[1] <= y <= b[3]

        def proc(h, m, wp, lp):
            if m == MAJ:
                layout(h)
            elif m == WM_PAINT:
                paint(h)
            elif m == WM_NCHITTEST:
                return 1 if inside(h, lp, True) else 2      # le bouton, ou une poignée pour déplacer le bandeau
            elif m == 0x232:      # fin d'un déplacement
                self._moved = True
            elif m == WM_MOUSEACTIVATE:
                return 3
            elif m == WM_LBUTTONUP:
                if inside(h, lp, False):
                    threading.Thread(target=self.on_cut, daemon=True).start()
            elif m == FIN:
                u.DestroyWindow(h)
            elif m == WM_DESTROY:
                u.PostQuitMessage(0)
            else:
                return u.DefWindowProcW(h, m, wp, lp)
            return 0
        self._proc = PROC(proc)      # gardé vivant : Windows l'appelle tant que la fenêtre existe
        inst = k.GetModuleHandleW(None)
        c = CLASS(0, self._proc, 0, 0, inst, None, u.LoadCursorW(None, P(32512)), None, None, "NoctysBandeau")
        u.RegisterClassW(ctypes.byref(c))      # déjà enregistrée si le bandeau a été relancé : sans conséquence
        self.hwnd = u.CreateWindowExW(0x8 | 0x80 | 0x08000000, "NoctysBandeau", "NoctysAI, téléphone connecté", 0x80000000, 0, 0, 10, 10, None, None, inst, None)
        if not self.hwnd:
            raise OSError(f"fenêtre refusée ({ctypes.get_last_error()})")
        if not self.filmable:
            u.SetWindowDisplayAffinity(self.hwnd, 0x11)      # absent de l'image envoyée au téléphone (Windows 10 2004 et suivants)
        self._ready.set()
        msg = w.MSG()
        while u.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
            u.DispatchMessageW(ctypes.byref(msg))
        for o in (font, bold, black, white, red):
            g.DeleteObject(o)
