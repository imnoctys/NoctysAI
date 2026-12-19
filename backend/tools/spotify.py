"""
Spotify depuis l'interface (mini-lecteur) et pour l'IA (outil spotify) : lecture, pause, morceau suivant
ou précédent, position, volume, aléatoire, répétition, playlists, file d'attente, recherche, appareils.

Connexion officielle « Authorization Code + PKCE » : aucun secret à stocker, seulement l'identifiant
d'une application créée sur developer.spotify.com (gratuit, compte Premium requis par Spotify pour
piloter la lecture). Le jeton de rafraîchissement est chiffré avec le compte Windows (comme les comptes).
"""
import asyncio
import base64
import os
import hashlib
import json
import secrets
import subprocess
import sys
import re
import time
import urllib.parse
from pathlib import Path

import httpx

from .accounts import seal, unseal

AUTH_URL = "https://accounts.spotify.com/authorize"
TOKEN_URL = "https://accounts.spotify.com/api/token"
API = "https://api.spotify.com/v1"
SCOPES = " ".join([
    "user-read-playback-state", "user-modify-playback-state", "user-read-currently-playing",
    "playlist-read-private", "playlist-read-collaborative", "user-library-read", "user-library-modify",
    "user-read-recently-played",
    # Lecteur intégré (Web Playback SDK) : la musique joue dans l'interface, sans l'application Spotify
    "streaming", "user-read-email", "user-read-private",
])


class SpotifyError(Exception):
    pass


class Spotify:
    def __init__(self, path: Path, redirect_uri: str):
        self.path = Path(path)
        self.redirect_uri = redirect_uri
        self.web_device = ""   # identifiant de l'appareil « NoctysAI » (lecteur intégré), donné par l'interface
        self._pending: dict[str, str] = {}  # state -> code_verifier
        self._access = ""
        self._expires = 0.0
        self._client: httpx.AsyncClient | None = None
        self._lock = None

    # ---------- configuration ----------
    # La connexion est aussi gardée dans le dossier de l'utilisateur (~/.noctysai) : elle survit à une
    # réinstallation ou à une nouvelle version dézippée ailleurs, et Spotify se reconnecte tout seul.
    @property
    def backup_path(self) -> Path:
        home = os.environ.get("NOCTYS_HOME") or str(Path.home() / ".noctysai")
        return Path(home) / "spotify.json"

    def _load(self) -> dict:
        for p in (self.path, self.backup_path):
            try:
                d = json.loads(p.read_text(encoding="utf-8"))
                if d.get("client_id"):
                    if p != self.path:   # restauration depuis la copie de l'utilisateur
                        try:
                            self.path.parent.mkdir(parents=True, exist_ok=True)
                            self.path.write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")
                        except OSError:
                            pass
                    return d
            except Exception:
                continue
        return {}

    def _save(self, data: dict):
        txt = json.dumps(data, ensure_ascii=False, indent=2)
        for p in (self.path, self.backup_path):
            try:
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text(txt, encoding="utf-8")
            except OSError:
                pass

    def status(self) -> dict:
        d = self._load()
        return {"configured": bool(d.get("client_id")), "connected": bool(d.get("refresh")),
                "client_id": d.get("client_id", ""), "user": d.get("user", ""), "redirect_uri": self.redirect_uri,
                # Le lecteur intégré demande la permission « streaming » : connexions plus anciennes à refaire une fois
                "web_player": "streaming" in d.get("scope", "").split(), "web_device": self.web_device}

    def set_client_id(self, client_id: str) -> str:
        client_id = (client_id or "").strip()
        if len(client_id) < 20 or not client_id.isalnum():
            raise SpotifyError("Identifiant (Client ID) invalide : 32 caractères, copiés depuis le tableau de bord Spotify.")
        d = self._load()
        if d.get("client_id") != client_id:
            d = {"client_id": client_id}
        self._save(d)
        return "Identifiant enregistré."

    def logout(self) -> str:
        d = self._load()
        self._save({"client_id": d.get("client_id", "")})
        self._access, self._expires = "", 0
        return "Spotify déconnecté."

    # ---------- connexion (PKCE) ----------
    def login_url(self) -> str:
        cid = self._load().get("client_id")
        if not cid:
            raise SpotifyError("Ajoute d'abord l'identifiant de ton application Spotify.")
        verifier = secrets.token_urlsafe(64)[:96]
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
        state = secrets.token_urlsafe(16)
        self._pending[state] = verifier
        q = {"client_id": cid, "response_type": "code", "redirect_uri": self.redirect_uri, "scope": SCOPES,
             "code_challenge_method": "S256", "code_challenge": challenge, "state": state}
        return AUTH_URL + "?" + urllib.parse.urlencode(q)

    async def _http(self) -> httpx.AsyncClient:
        if self._client is None:
            self._client = httpx.AsyncClient(timeout=12)
        return self._client

    async def callback(self, code: str, state: str) -> str:
        verifier = self._pending.pop(state, None)
        if not verifier:
            raise SpotifyError("Lien de connexion expiré : recommence depuis l'interface.")
        d = self._load()
        c = await self._http()
        r = await c.post(TOKEN_URL, data={"grant_type": "authorization_code", "code": code, "redirect_uri": self.redirect_uri,
                                          "client_id": d["client_id"], "code_verifier": verifier})
        if r.status_code != 200:
            raise SpotifyError(f"Spotify a refusé la connexion ({r.status_code}) : {r.text[:200]}")
        self._store_tokens(r.json())
        try:
            me = await self.api("GET", "/me")
            d = self._load()
            d["user"] = me.get("display_name") or me.get("id", "")
            self._save(d)
        except Exception:
            pass
        return "Spotify connecté."

    def _store_tokens(self, tok: dict):
        d = self._load()
        self._access = tok["access_token"]
        self._expires = time.time() + int(tok.get("expires_in", 3600)) - 60
        if tok.get("refresh_token"):
            d["refresh"] = seal(tok["refresh_token"])
        if tok.get("scope"):
            d["scope"] = tok["scope"]
        self._save(d)

    async def web_token(self) -> str:
        """Jeton pour le lecteur intégré de l'interface (jamais transmis à l'IA)."""
        return await self._token()

    async def _token(self) -> str:
        if self._access and time.time() < self._expires:
            return self._access
        if self._lock is None:
            self._lock = asyncio.Lock()
        # Un seul renouvellement à la fois : Spotify change le jeton de renouvellement à chaque fois,
        # deux demandes en même temps faisaient échouer la seconde (« reconnecte-toi » à tort).
        async with self._lock:
            if self._access and time.time() < self._expires:
                return self._access
            d = self._load()
            if not d.get("refresh"):
                raise SpotifyError("Spotify n'est pas connecté.")
            c = await self._http()
            last = None
            for attempt in range(3):
                try:
                    r = await c.post(TOKEN_URL, data={"grant_type": "refresh_token", "refresh_token": unseal(d["refresh"]),
                                                      "client_id": d["client_id"]})
                except Exception as e:   # réseau qui hoquette (réveil du PC, Wi-Fi) : on réessaie
                    last = e
                    await asyncio.sleep(1.5 * (attempt + 1))
                    continue
                if r.status_code == 200:
                    self._store_tokens(r.json())
                    return self._access
                if r.status_code >= 500 or r.status_code == 429:
                    await asyncio.sleep(1.5 * (attempt + 1))
                    continue
                if "invalid_grant" in r.text:
                    d = self._load()
                    d.pop("refresh", None)
                    self._save(d)
                    raise SpotifyError("Spotify a révoqué la connexion : clique sur « Se reconnecter » (un clic, sans rien retaper).")
                raise SpotifyError(f"Renouvellement refusé par Spotify ({r.status_code}).")
            raise SpotifyError(f"Spotify injoignable pour le moment ({last or 'serveur occupé'}) : nouvel essai automatique bientôt.")

    async def api(self, method: str, path: str, params: dict | None = None, body: dict | None = None):
        c = await self._http()
        for attempt in range(2):
            token = await self._token()
            r = await c.request(method, API + path, params=params, json=body,
                                headers={"Authorization": f"Bearer {token}"})
            if r.status_code == 401 and attempt == 0:
                self._access = ""
                continue
            break
        if r.status_code == 204 or not r.content:
            return {}
        if r.status_code == 404 and "/me/player" in path:
            raise SpotifyError("Aucun appareil actif : lance un titre depuis le lecteur ♫ de l'interface (il joue directement ici, "
                               "sans l'application Spotify), ou choisis un appareil (téléphone, enceinte).")
        if r.status_code == 403 and "/me/player" in path:
            raise SpotifyError("Spotify refuse : le pilotage de la lecture demande un compte Premium.")
        if r.status_code == 429:
            raise SpotifyError("Trop de demandes à Spotify : réessaie dans quelques secondes.")
        if r.status_code >= 400:
            try:
                msg = r.json().get("error", {}).get("message", "")
            except Exception:
                msg = r.text[:150]
            raise SpotifyError(f"Spotify : {msg or r.status_code}")
        try:
            return r.json()
        except Exception:
            return {}

    # ---------- lecture ----------
    @staticmethod
    def _img(images: list, min_width: int = 64) -> str:
        """La plus petite image d'au moins min_width pixels (sinon la plus grande)."""
        if not images:
            return ""
        ordered = sorted(images, key=lambda i: i.get("width") or 0)
        pick = next((i for i in ordered if (i.get("width") or 0) >= min_width), ordered[-1])
        return pick.get("url", "")

    def _track(self, t: dict | None) -> dict | None:
        if not t:
            return None
        album = t.get("album") or {}
        return {"name": t.get("name", ""), "uri": t.get("uri", ""), "id": t.get("id", ""),
                "artists": ", ".join(a.get("name", "") for a in t.get("artists", []) or (t.get("show") and [t["show"]]) or []),
                "album": album.get("name", ""),
                # pochette nette même en grand (mode étendu, écran haute densité) ; vignette pour les listes
                "image": self._img(album.get("images") or t.get("images") or [], 600),
                "thumb": self._img(album.get("images") or t.get("images") or [], 64),
                "duration": t.get("duration_ms", 0)}

    async def state(self) -> dict:
        p = await self.api("GET", "/me/player", params={"additional_types": "track,episode"})
        if not p:
            return {"active": False}
        dev = p.get("device") or {}
        return {"active": True, "playing": p.get("is_playing", False), "progress": p.get("progress_ms") or 0,
                "track": self._track(p.get("item")), "volume": dev.get("volume_percent"),
                "device": {"id": dev.get("id"), "name": dev.get("name"), "type": dev.get("type"),
                           "volume_ok": dev.get("supports_volume", True)},
                "shuffle": p.get("shuffle_state", False), "repeat": p.get("repeat_state", "off"),
                "context": (p.get("context") or {}).get("uri", ""), "at": time.time()}

    async def command(self, action: str, **kw) -> str:
        dev = {"device_id": kw["device_id"]} if kw.get("device_id") else None
        if action == "play":
            body = {}
            if kw.get("context_uri"):
                body["context_uri"] = kw["context_uri"]
                if kw.get("offset") is not None:
                    body["offset"] = {"position": int(kw["offset"])}
            elif kw.get("uri"):
                body["uris"] = [kw["uri"]]
            try:
                await self.api("PUT", "/me/player/play", params=dev, body=body or None)
            except SpotifyError as e:
                # Aucun appareil actif : on joue dans le lecteur intégré de l'interface s'il est prêt
                if dev or not self.web_device or not re.search(r"appareil|device|404", str(e), re.I):
                    raise
                await self.api("PUT", "/me/player", body={"device_ids": [self.web_device], "play": not body})
                if body:
                    await self.api("PUT", "/me/player/play", params={"device_id": self.web_device}, body=body)
                return "Lecture dans l'interface (lecteur intégré)."
            return "Lecture."
        if action == "pause":
            await self.api("PUT", "/me/player/pause", params=dev)
            return "Pause."
        if action == "next":
            await self.api("POST", "/me/player/next", params=dev)
            return "Morceau suivant."
        if action == "previous":
            await self.api("POST", "/me/player/previous", params=dev)
            return "Morceau précédent."
        if action == "restart":
            await self.api("PUT", "/me/player/seek", params={"position_ms": 0})
            return "Retour au début du morceau."
        if action == "seek":
            await self.api("PUT", "/me/player/seek", params={"position_ms": max(0, int(kw.get("position_ms", 0)))})
            return "Position changée."
        if action == "volume":
            v = max(0, min(100, int(kw.get("volume", 50))))
            await self.api("PUT", "/me/player/volume", params={"volume_percent": v})
            return f"Volume à {v} %."
        if action == "shuffle":
            await self.api("PUT", "/me/player/shuffle", params={"state": "true" if kw.get("state") else "false"})
            return "Aléatoire activé." if kw.get("state") else "Aléatoire désactivé."
        if action == "repeat":
            st = kw.get("state") if kw.get("state") in ("off", "context", "track") else "off"
            await self.api("PUT", "/me/player/repeat", params={"state": st})
            return {"off": "Répétition désactivée.", "context": "Répète la playlist.", "track": "Répète le morceau."}[st]
        if action == "queue":
            await self.api("POST", "/me/player/queue", params={"uri": kw.get("uri", "")})
            return "Ajouté à la file d'attente."
        if action == "transfer":
            await self.api("PUT", "/me/player", body={"device_ids": [kw.get("device_id")], "play": bool(kw.get("play", True))})
            return "Lecture transférée."
        if action == "like":
            uri = kw.get("uri")
            if not uri:
                raise SpotifyError("Aucun morceau.")
            await self.api("PUT" if kw.get("state", True) else "DELETE", "/me/library", params={"uris": uri})
            return "Ajouté à tes titres likés." if kw.get("state", True) else "Retiré de tes titres likés."
        if action == "launch":
            # Volontairement désactivé : l'application Spotify du PC (et Spicetify) n'est jamais lancée par l'IA
            return ("La musique se joue dans le lecteur intégré de l'interface (« NoctysAI »), sans ouvrir "
                    "l'application Spotify : bouton ♫ → Appareils → « Lire ici ».")
        raise SpotifyError(f"Action inconnue : {action}")

    @staticmethod
    def launch_app() -> str:
        """Ouvre l'application Spotify du PC (réduite si possible) pour qu'elle serve d'appareil de lecture."""
        if sys.platform == "win32":
            subprocess.Popen(["cmd", "/c", "start", "", "/min", "spotify:"], creationflags=0x08000000)
            return "Spotify démarre sur ton PC : il apparaîtra dans les appareils d'ici quelques secondes."
        return "Disponible sous Windows uniquement."

    async def liked(self, query: str = "") -> bool:
        if not query:
            return False
        r = await self.api("GET", "/me/library/contains", params={"uris": query})
        return bool(r and r[0]) if isinstance(r, list) else False

    async def devices(self) -> list[dict]:
        r = await self.api("GET", "/me/player/devices")
        out = [{"id": d["id"], "name": d["name"], "type": d["type"], "active": d.get("is_active"),
                "volume": d.get("volume_percent"), "web": bool(self.web_device) and d["id"] == self.web_device}
               for d in r.get("devices", [])]
        # Le lecteur intégré (ce PC) n'apparaît parfois chez Spotify qu'après une première lecture :
        # on l'ajoute quand même, le transfert fonctionne avec son identifiant
        if self.web_device and not any(d["web"] for d in out):
            out.insert(0, {"id": self.web_device, "name": "NoctysAI", "type": "Computer", "active": False,
                           "volume": None, "web": True})
        out.sort(key=lambda d: not d["web"])
        return out

    async def playlists(self) -> list[dict]:
        out, offset = [], 0
        while offset < 200:
            r = await self.api("GET", "/me/playlists", params={"limit": 50, "offset": offset})
            for p in r.get("items", []):
                if not p:
                    continue
                count = (p.get("items") or p.get("tracks") or {}).get("total")
                out.append({"id": p["id"], "uri": p["uri"], "name": p.get("name", ""), "image": self._img(p.get("images") or []),
                            "count": count, "owner": (p.get("owner") or {}).get("display_name", "")})
            if not r.get("next"):
                break
            offset += 50
        return out

    async def playlist_tracks(self, playlist_id: str) -> list[dict]:
        r = await self.api("GET", f"/playlists/{playlist_id}/items", params={"limit": 100})
        out = []
        for i, it in enumerate(r.get("items", [])):
            t = it.get("item") or it.get("track")
            tr = self._track(t)
            if tr:
                tr["position"] = i
                out.append(tr)
        return out

    async def queue_list(self) -> dict:
        r = await self.api("GET", "/me/player/queue")
        return {"current": self._track(r.get("currently_playing")), "queue": [self._track(t) for t in (r.get("queue") or [])[:20] if t]}

    async def search(self, q: str) -> dict:
        r = await self.api("GET", "/search", params={"q": q, "type": "track,playlist,album", "limit": 10})
        return {"tracks": [self._track(t) for t in (r.get("tracks") or {}).get("items", []) if t],
                "playlists": [{"name": p["name"], "uri": p["uri"], "image": self._img(p.get("images") or [])}
                              for p in (r.get("playlists") or {}).get("items", []) if p],
                "albums": [{"name": a["name"], "uri": a["uri"], "artists": ", ".join(x["name"] for x in a.get("artists", [])),
                            "image": self._img(a.get("images") or [])} for a in (r.get("albums") or {}).get("items", []) if a]}

    async def recent(self) -> list[dict]:
        r = await self.api("GET", "/me/player/recently-played", params={"limit": 20})
        seen, out = set(), []
        for it in r.get("items", []):
            t = self._track(it.get("track"))
            if t and t["uri"] not in seen:
                seen.add(t["uri"])
                out.append(t)
        return out

    # ---------- pour l'IA ----------
    async def ai(self, action: str, query: str = "", value=None) -> str:
        """Outil de l'IA : play/pause/next/previous/restart/volume/shuffle/repeat/status/search_play/queue/playlists."""
        try:
            if action == "status":
                s = await self.state()
                if not s.get("active"):
                    return "Rien en lecture (aucun appareil actif)."
                t = s["track"] or {}
                return (f"{'▶ En lecture' if s['playing'] else '⏸ En pause'} : {t.get('name')} — {t.get('artists')} "
                        f"sur {s['device']['name']}, volume {s['volume']} %, aléatoire {'oui' if s['shuffle'] else 'non'}.")
            if action == "playlists":
                pls = await self.playlists()
                return "Playlists : " + ", ".join(f"{p['name']} ({p['uri']})" for p in pls[:40]) if pls else "Aucune playlist."
            if action in ("search_play", "play_query", "queue_query"):
                found = await self.search(query)
                if action != "queue_query":
                    pl = next((p for p in found["playlists"] if query.lower() in p["name"].lower()), None)
                    mine = next((p for p in await self.playlists() if query.lower() in p["name"].lower()), None)
                    target = mine or (pl if "playlist" in query.lower() else None)
                    if target:
                        await self.command("play", context_uri=target["uri"])
                        return f"Je lance la playlist « {target['name']} »."
                if not found["tracks"]:
                    return f"Rien trouvé pour « {query} »."
                t = found["tracks"][0]
                if action == "queue_query":
                    await self.command("queue", uri=t["uri"])
                    return f"Ajouté à la file : {t['name']} — {t['artists']}."
                await self.command("play", uri=t["uri"])
                return f"Je lance {t['name']} — {t['artists']}."
            if action == "volume":
                return await self.command("volume", volume=int(value if value is not None else query or 50))
            if action == "shuffle":
                return await self.command("shuffle", state=str(value if value is not None else query).lower() in ("1", "true", "oui", "on"))
            if action == "repeat":
                return await self.command("repeat", state=str(value or query or "off"))
            if action == "play" and query.startswith("spotify:"):
                return await self.command("play", **({"context_uri": query} if ":track:" not in query else {"uri": query}))
            return await self.command(action)
        except SpotifyError as e:
            return str(e)
        except httpx.HTTPError as e:
            return f"Spotify injoignable : {e}"
