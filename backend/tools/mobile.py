"""Contrôle depuis le téléphone : appairage, droits, tunnel chiffré.

- Désactivé par défaut. Une fois activé, NoctysAI ouvre un DEUXIÈME port réservé au téléphone (8788). Le port de l'interface du PC, lui,
  reste fermé au réseau. Rien à redémarrer.
- Ce deuxième port ne sert que quatre choses : la page du téléphone, l'appairage (deux étapes) et un tunnel. Tout le reste passe DANS le
  tunnel, chiffré de bout en bout (X25519, HKDF-SHA256, ChaCha20-Poly1305), même sur un Wi-Fi ordinaire en http.
- Appairage : le PC affiche un QR code (secret de 128 bits) et un code à 6 chiffres, valables 5 minutes. Le code ne circule jamais : le
  téléphone et le PC prouvent chacun qu'ils le connaissent. La clé du téléphone est rangée avec le coffre de Windows (DPAPI).
- Chaque téléphone a ses droits (télécommande, écran, souris et clavier, fichiers), modifiables et révocables sur le PC.
- Adresses acceptées : le réseau local, et ton réseau privé Tailscale s'il est installé. Jamais Internet directement.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
import socket
import struct
import threading
import time
from pathlib import Path

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

CODE_TTL = 300
PORTS = (8788, 8789, 8790, 8791, 8792)
RIGHTS = {
    "remote": "Télécommande : musique, volume, applications, fenêtres, verrouiller, veille, éteindre",
    "screen": "Voir l'écran du PC (masqué devant une banque, un paiement ou un gestionnaire de mots de passe)",
    "input": "Souris, clavier et presse-papiers",
    "files": "Envoyer des fichiers au PC et récupérer ceux de l'IA",
}
SHORT = {"remote": "Télécommande", "screen": "Voir l'écran", "input": "Souris et clavier", "files": "Fichiers"}
FULL = {k: True for k in RIGHTS}

# Ce que le port du téléphone sert sans tunnel : rien d'autre n'existe pour lui
PUBLIC = re.compile(r"^/(m/?|favicon\.ico|static/(m\.(css|js|webmanifest)|tel-crypto\.js|markdown\.js|favicon\.png|icon-192\.png|logo\.png))$")
PAIR = re.compile(r"^/mobile/pair/(hello|finish)$")

# Dans le tunnel : les pages ouvertes à tous les téléphones reliés, puis celles qui demandent un droit
ALLOWED = [
    ("GET", re.compile(r"^/(health|today|reminders|workspace/raw|tasks/[\w.-]+/events|enligne)$"), ""),
    ("POST", re.compile(r"^/(today/capture|tasks/start|tasks/[\w.-]+/(stop|resume)|pc/stop)$"), ""),
    ("DELETE", re.compile(r"^/reminders/[\w-]+$"), ""),
    ("GET", re.compile(r"^/pc/actions$"), "remote"),
    ("POST", re.compile(r"^/(pc/(undo|confirm/[\w-]+|cancel/[\w-]+)|system/unload|enligne)$"), "remote"),
]


def path_right(method: str, path: str) -> str | None:
    """Droit demandé par cette page dans le tunnel ("" = aucun), ou None si elle n'est pas ouverte au téléphone."""
    return next((need for m, rx, need in ALLOWED if m == method and rx.match(path)), None)


# =========================================================================== adresses
TAILNET = ipaddress.ip_network("100.64.0.0/10")
VIRTUAL = re.compile(r"vethernet|wsl|virtualbox|vmware|vmnet|docker|br-|veth|hyper-v|loopback|tailscale|zerotier|hamachi|radmin|vpn|wireguard|nordlynx|proton|mullvad|surfshark|windscribe|warp|tap|tun", re.I)


def _ip(host: str | None):
    try:
        ip = ipaddress.ip_address((host or "").split("%")[0])
    except ValueError:
        return None
    return ip.ipv4_mapped if ip.version == 6 and ip.ipv4_mapped else ip


def is_loopback(host: str | None) -> bool:
    ip = _ip(host)
    return ip.is_loopback if ip else host in ("localhost", "testclient")


def _interfaces() -> list[tuple[str, str]]:
    """[(nom de la carte réseau, adresse IPv4)] des cartes actives."""
    try:
        import psutil
        up = psutil.net_if_stats()
        return [(name, a.address) for name, addrs in psutil.net_if_addrs().items() for a in addrs
                if a.family == socket.AF_INET and (name not in up or up[name].isup)]
    except Exception:
        return []


def tailscale_address() -> str:
    """Adresse de ce PC sur ton réseau Tailscale, ou "". Une adresse 100.x sans carte « Tailscale » est celle d'un opérateur : refusée."""
    for name, addr in _interfaces():
        ip = _ip(addr)
        if ip and ip.version == 4 and ip in TAILNET and "tailscale" in name.lower():
            return addr
    return ""


def is_local_peer(host: str | None) -> bool:
    """Vrai pour une adresse du réseau local (ou de ton réseau Tailscale). Faux pour Internet."""
    ip = _ip(host)
    if not ip:
        return False
    if ip.version == 4 and ip in TAILNET:
        return bool(tailscale_address())
    return ip.is_private or ip.is_link_local


def lan_addresses() -> list[dict]:
    """Adresses du PC sur le réseau de la maison, la plus probable d'abord : [{ip, name}]."""
    route = ""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("192.168.1.1", 9))      # aucun paquet n'est envoyé : ça montre juste la carte réseau utilisée
            route = s.getsockname()[0]
    except OSError:
        pass
    found = [{"ip": a, "name": n, "virtual": bool(VIRTUAL.search(n))} for n, a in _interfaces()]
    if route and not any(f["ip"] == route for f in found):
        found.append({"ip": route, "name": "", "virtual": False})
    ok = [f for f in found if (ip := _ip(f["ip"])) and ip.is_private and not ip.is_loopback and not ip.is_link_local]
    ok.sort(key=lambda f: (f["virtual"], f["ip"] != route))
    real = [f for f in ok if not f["virtual"]]
    return [{"ip": f["ip"], "name": f["name"]} for f in (real or ok)]


# =========================================================================== chiffrement
def b64(b: bytes) -> str:
    return base64.b64encode(b).decode()


def unb64(s: str, size: int = 0) -> bytes:
    raw = base64.b64decode(str(s or ""), validate=True)
    if size and len(raw) != size:
        raise ValueError("taille inattendue")
    return raw


def derive(key: bytes, salt: bytes, info: str) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=salt, info=info.encode()).derive(key)


def proof(key: bytes, who: str, code: str) -> bytes:
    return hmac.new(key, f"{who}|{code}".encode(), hashlib.sha256).digest()


class Channel:
    """Un sens par clé, un compteur par message : un message rejoué, déplacé ou modifié est refusé."""

    def __init__(self, key: bytes, salt: bytes, server: bool = True):
        up, down = derive(key, salt, "noctys tel -> pc"), derive(key, salt, "noctys pc -> tel")
        self._in, self._out = (ChaCha20Poly1305(up), ChaCha20Poly1305(down)) if server else (ChaCha20Poly1305(down), ChaCha20Poly1305(up))
        self._n_in = self._n_out = 0

    def seal(self, data: bytes) -> bytes:
        nonce = b"\0\0\0\0" + struct.pack("<Q", self._n_out)
        self._n_out += 1
        return self._out.encrypt(nonce, data, None)

    def open(self, data: bytes) -> bytes:
        nonce = b"\0\0\0\0" + struct.pack("<Q", self._n_in)
        out = self._in.decrypt(nonce, data, None)      # lève InvalidTag si la clé ou l'ordre n'est pas le bon
        self._n_in += 1
        return out


# =========================================================================== appairage et téléphones reliés
class PairError(Exception):
    pass


class Mobile:
    def __init__(self, path: Path, seal=None, unseal=None):
        self.path = Path(path)
        self.seal = seal or (lambda s: "b64:" + base64.b64encode(s.encode()).decode())
        self.unseal = unseal or (lambda s: base64.b64decode(s.partition(":")[2]).decode())
        self.pending: dict | None = None
        self._lock = threading.RLock()
        self._data: dict | None = None

    # ---------- fichier (lu une fois, puis gardé en mémoire : ce programme est le seul à l'écrire) ----------
    def _load(self) -> dict:
        with self._lock:
            if self._data is None:
                try:
                    d = json.loads(self.path.read_text(encoding="utf-8"))
                    # Sans clé : relié avant la 1.9, par cookie. Il doit être relié de nouveau.
                    self._data = {"devices": [x for x in d["devices"] if isinstance(x, dict) and x.get("key") and x.get("id")]}
                except (OSError, ValueError, TypeError, KeyError):
                    self._data = {"devices": []}
            return self._data

    def _save(self, d: dict):
        with self._lock:
            self._data = d
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
            for n in range(6):      # un antivirus peut tenir le fichier une fraction de seconde
                try:
                    return os.replace(tmp, self.path)
                except PermissionError:
                    time.sleep(0.05 * (n + 1))

    # ---------- appairage ----------
    def start_pairing(self, rights: dict | None = None) -> dict:
        r = {k: bool((rights or {}).get(k)) for k in RIGHTS}
        self.pending = {"code": f"{secrets.randbelow(1_000_000):06d}", "secret": secrets.token_urlsafe(16), "until": time.time() + CODE_TTL,
                        "tries": 0, "rights": r, "hello": {}}
        return {"code": self.pending["code"], "secret": self.pending["secret"], "expires_in": CODE_TTL, "rights": r}

    def start_transfer(self, did: str) -> dict | None:
        """Sur iPhone, l'icône de l'écran d'accueil a sa propre mémoire : la clé du navigateur n'y est pas. Ce code, valable une fois et 10 minutes,
        donne une nouvelle clé au MÊME téléphone (mêmes droits), et l'ancienne ne marche plus : il n'y a jamais deux accès pour un."""
        dev = self.get(did)
        if not dev:
            return None
        self.start_pairing(dev.get("rights"))
        self.pending.update(until=time.time() + 600, replace=did)
        return {"code": self.pending["code"], "secret": self.pending["secret"]}

    def pairing(self) -> dict | None:
        p = self.pending
        return p if p and time.time() < p["until"] else None

    def cancel_pairing(self):
        self.pending = None

    def hello(self, pub: str) -> dict:
        """1re étape : chacun donne une clé publique jetable. Rien de secret ne circule."""
        p = self.pairing()
        if not p:
            raise PairError("Aucun appairage en cours : sur le PC, ouvre la page Téléphone et clique sur « Relier un téléphone ».")
        if len(p["hello"]) >= 20:
            self.pending = None
            raise PairError("Trop d'essais : affiche un nouveau code sur le PC.")
        try:
            theirs = unb64(pub, 32)
            mine = X25519PrivateKey.generate()
            shared = mine.exchange(X25519PublicKey.from_public_bytes(theirs))
        except (ValueError, TypeError) as e:
            raise PairError("Clé illisible.") from e
        ours = mine.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        sid = secrets.token_hex(8)
        p["hello"][sid] = derive(shared, theirs + ours, "noctys appairage")
        return {"id": sid, "pub": b64(ours)}

    def finish(self, sid: str, given: str, name: str, ip: str = "") -> dict:
        """2e étape : le téléphone prouve qu'il connaît le code (ou le secret du QR), le PC aussi."""
        p = self.pairing()
        if not p:
            raise PairError("Code expiré : affiche un nouveau code sur le PC.")
        key = p["hello"].pop(str(sid), None)
        p["tries"] += 1
        if p["tries"] > 5:      # 5 essais pour un code à 6 chiffres : le deviner est exclu
            self.pending = None
            raise PairError("Trop d'essais : affiche un nouveau code sur le PC.")
        try:
            mac = unb64(given, 32)
        except ValueError:
            mac = b""
        good = next((c for c in (p["secret"], p["code"]) if key and hmac.compare_digest(mac, proof(key, "tel", c))), None)
        if not good:
            raise PairError("Code incorrect. Vérifie les 6 chiffres affichés sur le PC.")
        self.pending = None
        if p.get("replace"):
            with self._lock:
                d = self._load()
                for x in d["devices"]:
                    if x.get("id") == p["replace"]:
                        x.update(key=self.seal(b64(key)), last=time.time(), ip=ip)
                        self._save(d)
                        return {"id": x["id"], "name": x["name"], "proof": b64(proof(key, "pc", good)), "same": True}
            raise PairError("Ce téléphone a été retiré sur le PC.")
        dev = {"id": secrets.token_hex(6), "name": re.sub(r"[\x00-\x1f<>]", "", str(name or "")).strip()[:40] or "Téléphone", "key": self.seal(b64(key)),
               "rights": p["rights"], "added": time.time(), "last": time.time(), "ip": ip}
        with self._lock:
            d = self._load()
            d["devices"] = [x for x in d["devices"] if x.get("key")][-19:] + [dev]      # les anciens téléphones (sans clé) sont à relier de nouveau
            self._save(d)
        return {"id": dev["id"], "name": dev["name"], "proof": b64(proof(key, "pc", good))}

    # ---------- téléphones ----------
    def get(self, did: str) -> dict | None:
        return next((x for x in self._load()["devices"] if x.get("id") == did and x.get("key")), None)

    def key(self, did: str) -> bytes | None:
        dev = self.get(did)
        try:
            return unb64(self.unseal(dev["key"]), 32) if dev else None
        except Exception:
            return None

    def touch(self, did: str, ip: str = ""):
        with self._lock:
            d = self._load()
            for x in d["devices"]:
                if x.get("id") == did:
                    x["last"], x["ip"] = time.time(), ip or x.get("ip", "")
                    self._save(d)

    def devices(self) -> list[dict]:
        return [{**{k: v for k, v in x.items() if k not in ("key", "hash")}, "rights": {k: bool((x.get("rights") or {}).get(k)) for k in RIGHTS}}
                for x in self._load()["devices"] if x.get("key")]

    def update(self, did: str, name: str | None = None, rights: dict | None = None) -> dict | None:
        with self._lock:
            d = self._load()
            for x in d["devices"]:
                if x.get("id") == did:
                    if name is not None:
                        x["name"] = re.sub(r"[\x00-\x1f<>]", "", str(name)).strip()[:40] or x["name"]
                    if rights is not None:
                        x["rights"] = {k: bool(rights.get(k, (x.get("rights") or {}).get(k))) for k in RIGHTS}
                    self._save(d)
                    return {k: v for k, v in x.items() if k != "key"}
        return None

    def remember(self, did: str, **values):
        """Petits repères propres à ce téléphone (sa conversation ouverte). Jamais ses droits ni sa clé."""
        with self._lock:
            d = self._load()
            for x in d["devices"]:
                if x.get("id") == did:
                    x.update({k: v for k, v in values.items() if k in ("conv",)})
                    self._save(d)

    def revoke(self, did: str) -> bool:
        with self._lock:
            d = self._load()
            keep = [x for x in d["devices"] if x.get("id") != did]
            if len(keep) == len(d["devices"]):
                return False
            d["devices"] = keep
            self._save(d)
            return True


__all__ = ["Mobile", "Channel", "PairError", "InvalidTag", "RIGHTS", "SHORT", "FULL", "PORTS", "PUBLIC", "PAIR", "path_right", "is_local_peer", "is_loopback",
           "lan_addresses", "tailscale_address", "derive", "proof", "b64", "unb64"]
