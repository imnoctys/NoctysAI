"""Le son du PC, pour l'écouter sur le téléphone.

Windows donne une copie de ce qu'il envoie aux haut-parleurs (WASAPI, mode « loopback »), en PCM 16 bits. Rien n'est enregistré sur le disque et
le micro n'est jamais ouvert. Quand rien ne joue, il n'y a rien à envoyer. Hors Windows (tests), une note tenue remplace le son.
"""
from __future__ import annotations

import ctypes
import math
import struct
import sys
import threading
import time
import uuid

SILENT = 0x2                     # AUDCLNT_BUFFERFLAGS_SILENT
LOOPBACK, CONVERT, GOOD = 0x00020000, 0x80000000, 0x08000000      # copie des haut-parleurs ; Windows convertit lui-même vers le format demandé


class SoundError(Exception):
    pass


def _guid(s: str):
    return (ctypes.c_ubyte * 16).from_buffer_copy(uuid.UUID(s).bytes_le)


def _call(p, n: int, *types):
    """La n-ième méthode d'un objet COM."""
    table = ctypes.cast(ctypes.cast(p, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
    return ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, *types)(table[n])


class WinSound:
    """À ouvrir, lire et fermer dans un seul et même fil."""

    def __init__(self, rate: int = 48000, channels: int = 2):
        P, D, Q = ctypes.c_void_p, ctypes.c_uint32, ctypes.c_longlong
        self.rate, self.channels, self.align = rate, channels, 2 * channels
        self.enum, self.dev, self.client, self.cap = P(), P(), P(), P()
        ole = ctypes.WinDLL("ole32")
        ole.CoInitializeEx(None, 0)
        try:
            clsid, iid = _guid("BCDE0395-E52F-467C-8E3D-C4579291692E"), _guid("A95664D2-9614-4F35-A746-DE8DB63617E6")
            if ole.CoCreateInstance(ctypes.byref(clsid), None, 23, ctypes.byref(iid), ctypes.byref(self.enum)) or not self.enum:
                raise SoundError("Pas de sortie son sur ce PC.")
            if _call(self.enum, 4, D, D, P)(self.enum, 0, 0, ctypes.byref(self.dev)) or not self.dev:
                raise SoundError("Pas de sortie son sur ce PC.")
            iid = _guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2")      # IAudioClient
            if _call(self.dev, 3, P, D, P, P)(self.dev, ctypes.byref(iid), 23, None, ctypes.byref(self.client)) or not self.client:
                raise SoundError("La sortie son ne répond pas.")
            fmt = ctypes.create_string_buffer(struct.pack("<HHIIHHH", 1, channels, rate, rate * self.align, self.align, 16, 0))
            hr = _call(self.client, 3, D, D, Q, Q, P, P)(self.client, 0, LOOPBACK | CONVERT | GOOD, 2_000_000, 0, fmt, None)      # 200 ms de marge
            if hr:
                raise SoundError(f"Windows refuse la copie du son (0x{hr & 0xFFFFFFFF:08X}).")
            iid = _guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317")      # IAudioCaptureClient
            if _call(self.client, 14, P, P)(self.client, ctypes.byref(iid), ctypes.byref(self.cap)) or not self.cap:
                raise SoundError("La copie du son n'est pas disponible.")
            if _call(self.client, 10)(self.client):
                raise SoundError("La copie du son ne démarre pas.")
        except BaseException:
            self.close()
            raise

    def read(self) -> bytes:
        """Tout ce qui a été joué depuis la dernière lecture."""
        P, D = ctypes.c_void_p, ctypes.c_uint32
        size, take, give = _call(self.cap, 5, P), _call(self.cap, 3, P, P, P, P, P), _call(self.cap, 4, D)
        out, n = [], D()
        while True:
            hr = size(self.cap, ctypes.byref(n))
            if hr:
                raise SoundError("La sortie son a changé.")      # casque débranché, autre sortie choisie : on rouvre
            if not n.value:
                return b"".join(out)
            data, frames, flags = P(), D(), D()
            if take(self.cap, ctypes.byref(data), ctypes.byref(frames), ctypes.byref(flags), None, None):
                return b"".join(out)
            size_b = frames.value * self.align
            out.append(bytes(size_b) if flags.value & SILENT or not data else ctypes.string_at(data, size_b))
            give(self.cap, frames.value)

    def close(self):
        if self.client:
            _call(self.client, 11)(self.client)
        for p in (self.cap, self.client, self.dev, self.enum):
            if p:
                _call(p, 2)(p)
        self.cap = self.client = self.dev = self.enum = ctypes.c_void_p()


class DrySound:
    """Une note de 440 Hz, qui respire."""

    def __init__(self, rate: int = 48000, channels: int = 2):
        self.rate, self.channels, self.t0, self.n = rate, channels, time.monotonic(), 0

    def read(self) -> bytes:
        upto = int((time.monotonic() - self.t0) * self.rate)
        out = bytearray()
        for i in range(self.n, min(upto, self.n + self.rate)):
            v = int(9000 * math.sin(2 * math.pi * 440 * i / self.rate))
            out += struct.pack("<h", v) * self.channels
        self.n = upto
        return bytes(out)

    def close(self):
        pass


class Listener:
    """Lit le son dans son propre fil et le donne par petits morceaux réguliers (40 ms) à send(bytes)."""

    def __init__(self, send, rate: int = 48000, channels: int = 2, source=None, on_error=None):
        self.send, self.rate, self.channels = send, rate, channels
        self.source = source or (WinSound if sys.platform == "win32" else DrySound)
        self.on_error = on_error or (lambda e: None)
        self.alive = True
        threading.Thread(target=self._run, name="son-du-pc", daemon=True).start()

    def stop(self):
        self.alive = False

    def _run(self):
        piece, fails = int(self.rate * 0.04) * 2 * self.channels, 0
        while self.alive:
            src, buf = None, b""
            try:
                src = self.source(self.rate, self.channels)
                fails, last = 0, time.monotonic()
                while self.alive:
                    data = src.read()
                    now = time.monotonic()
                    if data:
                        buf, last = buf + data, now
                    while len(buf) >= piece:
                        self.send(buf[:piece])
                        buf = buf[piece:]
                    if buf and now - last > 0.08:      # fin d'un son : le dernier bout part aussi
                        self.send(buf)
                        buf = b""
                    time.sleep(0.01)
            except Exception as e:      # noqa: BLE001 — sortie son changée ou absente : trois essais, puis on le dit
                fails += 1
                if fails >= 3:
                    self.alive = False
                    self.on_error(e)
                time.sleep(0.4)
            finally:
                if src:
                    src.close()
