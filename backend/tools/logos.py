"""Logos des modèles, intégrations et extensions.

La page demande /logo?c=si:vercel|lobe:vercel|fav:vercel.com : on essaie chaque source dans l'ordre,
on garde la première image valide en cache sur le disque (hors ligne ensuite), et on retient les échecs
quelques jours pour ne pas réessayer à chaque affichage.

Sources autorisées (rien d'autre n'est jamais contacté) :
- si:<slug>       Simple Icons (logos de marques, couleur officielle)        cdn.simpleicons.org
- lobe:<slug>     Lobe Icons (logos des modèles et fournisseurs d'IA)        unpkg.com/@lobehub/icons-static-svg
- fav:<domaine>   icône du site (dernier recours, presque toujours dispo)    www.google.com/s2/favicons
- gh:<compte>     avatar GitHub d'un compte ou d'une organisation            github.com/<compte>.png
"""

from __future__ import annotations

import hashlib
import json
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

TOKEN = re.compile(r"^(si|lobe|fav|gh):([a-z0-9][a-z0-9._-]{0,80})$")
NEG_TTL = 3 * 86400
NET_TIMEOUT = 5
BREAKER_FAILS = 3        # échecs réseau d'affilée avant de couper une source
BREAKER_PAUSE = 600      # … pendant 10 minutes (hors ligne, pare-feu : on ne s'acharne pas)
MIME_BY_EXT = {".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
               ".gif": "image/gif", ".ico": "image/x-icon"}
MAX_BYTES = 400_000


def _url(kind: str, value: str) -> str:
    if kind == "si":
        return f"https://cdn.simpleicons.org/{value}"
    if kind == "lobe":
        return f"https://unpkg.com/@lobehub/icons-static-svg@latest/icons/{value}.svg"
    if kind == "fav":
        return f"https://www.google.com/s2/favicons?sz=128&domain={value}"
    return f"https://github.com/{value}.png?size=96"


def _sniff(data: bytes) -> str | None:
    head = data[:400].lstrip()
    if head.startswith(b"\x89PNG"):
        return "image/png"
    if head[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if head[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if head[:4] in (b"GIF8",):
        return "image/gif"
    low = head.lower()
    if low.startswith(b"<svg") or (low.startswith(b"<?xml") and b"<svg" in data[:2000].lower()):
        return "image/svg+xml"
    if head[:4] == b"\x00\x00\x01\x00":
        return "image/x-icon"
    return None


class LogoCache:
    """Cache disque des logos. Règle d'or : une requête de la page n'attend JAMAIS le réseau.
    lookup() répond tout de suite depuis le disque ; les téléchargements partent dans un petit pool
    dédié (3 fils), avec un disjoncteur par source pour ne pas insister quand on est hors ligne."""

    def __init__(self, folder: Path):
        self.dir = Path(folder)
        self.dir.mkdir(parents=True, exist_ok=True)
        self.neg_path = self.dir / "_echecs.json"
        self._lock = threading.Lock()
        self._pool = ThreadPoolExecutor(max_workers=3, thread_name_prefix="logos")
        self._inflight: set[str] = set()
        self._breaker: dict[str, list] = {}   # hôte -> [échecs d'affilée, coupé jusqu'à]
        try:
            self.neg = json.loads(self.neg_path.read_text(encoding="utf-8"))
        except Exception:
            self.neg = {}

    def _save_neg(self):
        try:
            self.neg_path.write_text(json.dumps(self.neg), encoding="utf-8")
        except OSError:
            pass

    @staticmethod
    def _hash(token: str) -> str:
        return hashlib.sha1(token.encode()).hexdigest()[:20]

    def _from_disk(self, token: str) -> tuple[bytes, str] | None:
        for f in self.dir.glob(self._hash(token) + ".*"):
            mime = MIME_BY_EXT.get(f.suffix)
            if mime:
                try:
                    return f.read_bytes(), mime
                except OSError:
                    return None
        return None

    def _host_open(self, host: str) -> bool:
        b = self._breaker.get(host)
        return not b or b[1] < time.time()

    def _host_result(self, host: str, ok: bool):
        with self._lock:
            b = self._breaker.setdefault(host, [0, 0.0])
            if ok:
                b[0], b[1] = 0, 0.0
            else:
                b[0] += 1
                if b[0] >= BREAKER_FAILS:
                    b[0], b[1] = 0, time.time() + BREAKER_PAUSE

    def _mark_bad(self, token: str):
        with self._lock:
            self.neg[token] = time.time()
            self._save_neg()

    def _download(self, token: str) -> tuple[bytes, str] | None:
        kind, value = token.split(":", 1)
        url = _url(kind, value)
        host = urllib.parse.urlsplit(url).hostname or ""
        if not self._host_open(host):
            return None
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "agent-ia-logos"})
            with urllib.request.urlopen(req, timeout=NET_TIMEOUT) as r:
                final = r.geturl()
                if kind == "gh" and not re.match(r"^https://(avatars\.githubusercontent\.com|github\.com)/", final):
                    raise ValueError("redirection inattendue")
                data = r.read(MAX_BYTES + 1)
        except urllib.error.HTTPError:
            self._host_result(host, True)    # la source répond : c'est juste ce logo qui n'existe pas
            self._mark_bad(token)
            return None
        except Exception:
            self._host_result(host, False)   # réseau coupé / lent : on ne retient PAS l'échec du logo
            return None
        self._host_result(host, True)
        mime = _sniff(data)
        # Google renvoie un globe générique de 16 px quand le site n'a pas d'icône : on le refuse
        if not mime or len(data) > MAX_BYTES or (kind == "fav" and len(data) < 420):
            self._mark_bad(token)
            return None
        ext = {v: k for k, v in MIME_BY_EXT.items()}[mime]
        try:
            (self.dir / (self._hash(token) + ext)).write_bytes(data)
        except OSError:
            pass
        return data, mime

    @staticmethod
    def _tokens(chain: str) -> list[str]:
        out = []
        for token in (chain or "").split("|")[:5]:
            token = token.strip().lower()
            if TOKEN.match(token):
                out.append(token)
        return out

    def _bad(self, token: str) -> bool:
        return time.time() - self.neg.get(token, 0) < NEG_TTL

    def _work(self, chain: str):
        try:
            for token in self._tokens(chain):
                if self._from_disk(token):
                    return
                if self._bad(token):
                    continue
                if self._download(token):
                    return
        finally:
            with self._lock:
                self._inflight.discard(chain)

    def lookup(self, chain: str) -> tuple[str, bytes | None, str | None]:
        """Réponse immédiate : ("hit", données, type) | ("pending", …) téléchargement lancé | ("none", …)."""
        tokens = self._tokens(chain)
        pending_possible = False
        for token in tokens:
            hit = self._from_disk(token)
            if hit:
                return "hit", hit[0], hit[1]
            if not self._bad(token):
                pending_possible = True
                break
        if not pending_possible or getattr(self, "offline", False):   # hors connexion : cache disque seulement
            return "none", None, None
        with self._lock:
            if chain in self._inflight:
                return "pending", None, None
            self._inflight.add(chain)
        try:
            self._pool.submit(self._work, chain)
        except RuntimeError:
            with self._lock:
                self._inflight.discard(chain)
        return "pending", None, None

    def get(self, chain: str) -> tuple[bytes, str] | None:
        """Version bloquante (outils, tests) : disque d'abord, puis réseau."""
        for token in self._tokens(chain):
            hit = self._from_disk(token)
            if hit:
                return hit
            if self._bad(token):
                continue
            hit = self._download(token)
            if hit:
                return hit
        return None
