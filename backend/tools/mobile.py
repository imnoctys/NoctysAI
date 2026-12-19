"""Accès depuis le téléphone, sur ton Wi-Fi seulement (jamais exposé sur Internet).

- Désactivé par défaut. Une fois activé, le serveur écoute aussi sur le réseau local (redémarrage nécessaire).
- Appairage : le PC affiche un QR code et un code à 6 chiffres valable 5 minutes ; le téléphone le saisit une fois et
  reçoit un jeton (cookie HttpOnly). Chaque téléphone est listé et révocable.
- Depuis le téléphone, seule une liste courte de pages est accessible (chat, conversations, Aujourd'hui, rappels).
  Les actions sensibles (comptes, coffre, actions sur le PC, réglages, mises à jour) restent réservées au PC, y compris
  quand on les demande à l'IA dans le chat.
- Seules les adresses du réseau local (192.168.x, 10.x, 172.16–31.x, fe80::, fd00::) sont acceptées.
"""
from __future__ import annotations

import hashlib
import ipaddress
import json
import os
import re
import secrets
import socket
import time
from pathlib import Path

COOKIE = "noctys_tel"
CODE_TTL = 300
REMOTE_TOOLS_BLOCKED = re.compile(r"^(pc_|companion_setting|account_|vault_|email_send|send_email|delete_email|change_setting|self_edit|"
                                  r"edit_own|write_own|create_tool|shell|run_|vm_|process_|install|web_type|spotify_)")

ALLOWED = [
    ("GET", re.compile(r"^/(m|m/|static/.*|favicon\.ico|health|mobile/me|mobile/remote|mobile/screen|conversations|conversations/[\w-]+/messages|"
                       r"today.*|reminders.*|emotions|music/now|workspace/raw|legal/doc|legal/status|status)$")),
    ("POST", re.compile(r"^/(mobile/pair|mobile/logout|mobile/remote|mobile/stop|upload|conversations/new|conversations/[\w-]+/switch|"
                        r"today/capture|reminders|reminders/[\w-]+/(done|delete))$")),
]


def is_local_peer(host: str | None) -> bool:
    if not host:
        return False
    try:
        ip = ipaddress.ip_address(host.split("%")[0])
    except ValueError:
        return False
    if ip.version == 6 and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return ip.is_private or ip.is_link_local


def is_loopback(host: str | None) -> bool:
    try:
        ip = ipaddress.ip_address((host or "").split("%")[0])
        return ip.is_loopback or (ip.version == 6 and bool(ip.ipv4_mapped) and ip.ipv4_mapped.is_loopback)
    except ValueError:
        return host in ("localhost", "testclient")


def path_allowed(method: str, path: str) -> bool:
    if method in ("HEAD", "OPTIONS"):
        method = "GET"
    return any(m == method and rx.match(path) for m, rx in ALLOWED)


def lan_addresses() -> list[str]:
    out = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("192.168.1.1", 9))   # aucun paquet n'est envoyé : ça choisit juste l'interface du réseau local
        out.append(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if ip not in out and is_local_peer(ip) and not ip.startswith("169.254"):
                out.append(ip)
    except OSError:
        pass
    return out


class Mobile:
    def __init__(self, path: Path):
        self.path = Path(path)
        self.pending: dict | None = None

    def _load(self) -> dict:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {"devices": []}

    def _save(self, d: dict):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")

    @staticmethod
    def _h(token: str) -> str:
        return hashlib.sha256(token.encode()).hexdigest()

    def start_pairing(self) -> dict:
        self.pending = {"code": f"{secrets.randbelow(1_000_000):06d}", "until": time.time() + CODE_TTL, "tries": 0}
        return {"code": self.pending["code"], "expires_in": CODE_TTL}

    def pair(self, code: str, name: str, ip: str) -> str | None:
        p = self.pending
        if not p or time.time() > p["until"]:
            return None
        p["tries"] += 1
        if p["tries"] > 5:   # trop d'essais : le code est annulé
            self.pending = None
            return None
        if not secrets.compare_digest(str(code).strip(), p["code"]):
            return None
        self.pending = None
        token = secrets.token_urlsafe(32)
        d = self._load()
        d["devices"].append({"id": secrets.token_hex(4), "name": (name or "Téléphone").strip()[:40], "hash": self._h(token),
                             "added": time.time(), "last": time.time(), "ip": ip})
        self._save(d)
        return token

    def check(self, token: str | None, ip: str = "") -> dict | None:
        if not token:
            return None
        h = self._h(token)
        d = self._load()
        for dev in d["devices"]:
            if secrets.compare_digest(dev["hash"], h):
                if time.time() - dev.get("last", 0) > 60:
                    dev["last"], dev["ip"] = time.time(), ip
                    self._save(d)
                return dev
        return None

    def devices(self) -> list[dict]:
        return [{k: v for k, v in dev.items() if k != "hash"} for dev in self._load()["devices"]]

    def revoke(self, did: str) -> bool:
        d = self._load()
        keep = [x for x in d["devices"] if x["id"] != did]
        if len(keep) == len(d["devices"]):
            return False
        d["devices"] = keep
        self._save(d)
        return True


def foreground_title() -> str:
    """Titre de la fenêtre au premier plan (Windows), pour ne jamais montrer une banque ou un gestionnaire de mots de passe."""
    if os.name != "nt":
        return ""
    try:
        import ctypes
        u = ctypes.windll.user32
        h = u.GetForegroundWindow()
        n = u.GetWindowTextLengthW(h)
        buf = ctypes.create_unicode_buffer(n + 1)
        u.GetWindowTextW(h, buf, n + 1)
        return buf.value
    except Exception:
        return ""
