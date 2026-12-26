"""Le port du téléphone et son tunnel chiffré (voir tools/mobile.py pour l'appairage et les clés).

PhoneGate   : l'application servie sur le port 8788. Page du téléphone, appairage, tunnel ; tout le reste répond 403.
Session     : un téléphone connecté. Requêtes, conversation, écran en direct, gestes, fichiers, le tout dans une seule WebSocket chiffrée.
PhoneChat   : la conversation d'un téléphone. Elle continue quand il se met en veille ou perd le Wi-Fi, et se rattrape au retour.
PhoneServer : ouvre et ferme le port sans redémarrer NoctysAI.

Trames (après déchiffrement) : 1 octet de type, puis
  0 : JSON {"t": …}          1 : morceau de fichier [numéro u32][dernier u8][octets]          2 : image de l'écran [n u32][l u16][h u16][octets JPEG]
  3 : son du PC [fréquence u32][voies u8][PCM 16 bits]
"""
from __future__ import annotations

import asyncio
import contextlib
import json
import os
import re
import socket
import struct
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace

from starlette.requests import Request
from starlette.responses import FileResponse, JSONResponse
from starlette.websockets import WebSocket, WebSocketDisconnect

from . import mobile as mob
from . import pc_sound

CHUNK = 192 * 1024
MAX_FILE = 2 * 1024 ** 3
HEAVY = {"thinking_chunk", "file_diff", "context", "voice_set", "avatar_use", "browser_agent"}      # inutile sur un petit écran
UI_KINDS = {"pc_pending", "pc_done", "pc_failed", "pc_cancelled", "pc_stopped"}      # le reste ne concerne que la fenêtre du PC
TASK_EVENTS = {"progress", "done", "error", "stopped", "timeout"}


class PhoneError(Exception):
    def __init__(self, msg: str, status: int = 400):
        super().__init__(msg)
        self.status = status


# =========================================================================== la conversation d'un téléphone
class PhoneChat:
    """Se présente comme une WebSocket à chat_ws, mais ne se ferme pas quand le téléphone décroche."""

    def __init__(self, did: str):
        self.phone, self.client, self.cookies = did, SimpleNamespace(host="telephone"), {}
        self.q: asyncio.Queue = asyncio.Queue()
        self.sinks: set = set()
        self.running, self.partial, self.step, self.idle_since = False, "", "", time.time()
        self.task: asyncio.Task | None = None

    async def accept(self):
        pass

    async def close(self, code: int = 1000):
        pass

    async def receive_text(self) -> str:
        item = await self.q.get()
        if item is None:
            raise WebSocketDisconnect()
        return item

    async def send_json(self, ev: dict):
        t, p = ev.get("type"), ev.get("payload")
        if t in HEAVY or t == "ui_event" and ev.get("kind") not in UI_KINDS and ev.get("action") != "cloud_ask" or t == "task_event" and ev.get("event") not in TASK_EVENTS:
            return
        if t == "stream_start":
            self.partial = ""
        elif t == "stream_chunk":
            self.partial += str(p or "")
        elif t in ("stream_reset", "final", "final_replace"):
            self.partial = str(p or "") if t != "stream_reset" else ""
        elif t == "tool_start":
            self.step = str((p or {}).get("tool", "")) if isinstance(p, dict) else ""
        if t in ("idle", "stopped"):
            self.running, self.partial, self.step, self.idle_since = False, "", "", time.time()
        if t == "user_action" and (p or {}).get("kind") == "envoi":
            return      # le texte d'un e-mail reste sur le PC
        private = t == "ui_event" and ev.get("action") != "cloud_ask" or t == "user_action" and (p or {}).get("level") != "discuter"
        for s in list(self.sinks):
            if not private or s.can("remote"):
                await s.push({"t": "chat", "d": ev})

    def say(self, d: dict):
        if d.get("type") != "stop":
            self.running, self.partial = True, ""
        self.q.put_nowait(json.dumps(d))

    def state(self) -> dict:
        return {"running": self.running, "partial": self.partial, "step": self.step}


# =========================================================================== un téléphone connecté
class Session:
    def __init__(self, hub: Hub, ws: WebSocket, ch: mob.Channel, dev: dict, ip: str):
        self.hub, self.ws, self.ch, self.id, self.name, self.ip = hub, ws, ch, dev["id"], dev["name"], ip
        self.since, self.last_input, self.alive = time.time(), 0.0, True
        self._lock = asyncio.Lock()
        self._jobs: set = set()
        self._slots = asyncio.Semaphore(8)
        self.screen: asyncio.Task | None = None
        self.sound: pc_sound.Listener | None = None
        self.view = {"mon": 0, "w": 1100, "q": 55}
        self._acked, self._ack = 0, asyncio.Event()
        self.uploads: dict[int, dict] = {}
        self.chat: PhoneChat | None = None

    def can(self, right: str) -> bool:
        dev = self.hub.mobile.get(self.id)
        return bool(dev) and (not right or bool((dev.get("rights") or {}).get(right)))

    # ---------- envoi : chiffrer et envoyer se font d'un bloc, l'ordre des messages compte ----------
    async def _raw(self, kind: int, data: bytes):
        async with self._lock:
            if self.alive:
                await self.ws.send_bytes(self.ch.seal(bytes([kind]) + data))

    async def push(self, msg: dict):
        try:
            await self._raw(0, json.dumps(msg, ensure_ascii=False, default=str).encode())
        except Exception:      # noqa: BLE001 : le téléphone vient de décrocher
            self.alive = False

    # ---------- boucle ----------
    async def run(self):
        await self.push({"t": "hi", "name": self.name, "rights": {r: self.can(r) for r in mob.RIGHTS}, **self.hub.greeting()})
        try:
            while self.alive:
                raw = await self.ws.receive()
                if raw.get("type") == "websocket.disconnect":
                    break
                data = raw.get("bytes")
                if data is None:
                    break
                body = self.ch.open(data)      # InvalidTag : quelqu'un d'autre parle à sa place, on coupe
                if body[:1] == b"\0":
                    await self._message(json.loads(body[1:]))
                elif body[:1] == b"\1" and len(body) >= 6:
                    self._chunk(*struct.unpack("<IB", body[1:6]), body[6:])
        except (WebSocketDisconnect, mob.InvalidTag, ValueError, RuntimeError):
            pass
        finally:
            await self.close()

    async def close(self, code: int = 1000):
        if self.screen:
            self.screen.cancel()
        self._mute()
        self.alive = False
        if self.chat:
            self.chat.sinks.discard(self)
        for t in list(self._jobs):
            t.cancel()
        for u in self.uploads.values():
            u["f"].close()
            Path(u["tmp"]).unlink(missing_ok=True)
        self.uploads = {}
        self.hub.left(self)
        with contextlib.suppress(Exception):
            await self.ws.close(code)

    def _spawn(self, co):
        t = asyncio.create_task(co)
        self._jobs.add(t)
        t.add_done_callback(self._jobs.discard)

    async def _message(self, m: dict):
        t = m.get("t")
        if not self.can(""):      # retiré sur le PC pendant la connexion
            self.alive = False
            return
        if t == "req":
            self._spawn(self._request(m))
        elif t == "in":
            await self._input(m.get("e"))
        elif t == "ack":
            self._acked = max(self._acked, int(m.get("n") or 0))
            self._ack.set()
        elif t == "chat":
            self.hub.chat_for(self).say(m.get("d") if isinstance(m.get("d"), dict) else {})
        elif t == "chat?":
            await self.push({"t": "chat!", "d": self.hub.chat_for(self).state()})
        elif t == "screen":
            await self._screen(m)
        elif t == "sound":
            await self._sound(m)
        elif t == "up":
            await self._upload(m)
        elif t == "ping":
            await self.push({"t": "pong", "i": m.get("i")})

    # ---------- requêtes ----------
    async def _request(self, m: dict):
        rid, method, url = m.get("id"), str(m.get("m") or "GET").upper(), str(m.get("u") or "")
        parts = urllib.parse.urlsplit(url)
        path = urllib.parse.unquote(parts.path)
        status, ctype, body = 403, "application/json", b""
        try:
            async with self._slots:
                self.hub.scope(self)      # chaque demande est une tâche à part : ses droits et sa conversation ne débordent sur rien d'autre
                own = self.hub.routes.get((method, path))
                need = own[1] if own else mob.path_right(method, path)
                if need is None:
                    raise PhoneError("Depuis le téléphone, cette action se fait sur le PC.", 403)
                if not self.can(need):
                    raise PhoneError(f"Ce téléphone n'a pas le droit « {mob.SHORT[need]} ». Tu peux le lui donner sur le PC, page Téléphone.", 403)
                if own:
                    q = dict(urllib.parse.parse_qsl(parts.query))
                    r = await own[0](self, m.get("b") if isinstance(m.get("b"), dict) else {}, q)
                    if isinstance(r, Path):
                        return await self._file(rid, r)
                    status, ctype, body = (200, *r) if isinstance(r, tuple) else (200, "application/json", json.dumps(r, ensure_ascii=False, default=str).encode())
                else:
                    status, ctype, body = await self.hub.call(method, path, parts.query, m.get("b"))
        except PhoneError as e:
            status, body = e.status, json.dumps({"error": str(e)}, ensure_ascii=False).encode()
        except asyncio.CancelledError:
            raise
        except Exception as e:      # noqa: BLE001
            status, body = 500, json.dumps({"error": f"{e}" or type(e).__name__}, ensure_ascii=False).encode()
        await self._reply(rid, status, ctype, body)

    async def _reply(self, rid, status: int, ctype: str, body: bytes):
        try:
            if ctype.startswith("application/json") and len(body) < CHUNK:
                return await self._raw(0, b'{"t":"res","id":%d,"s":%d,"j":%s}' % (int(rid), status, body or b"null"))
            await self.push({"t": "res", "id": rid, "s": status, "ct": ctype, "size": len(body)})
            for i in range(0, max(1, len(body)), CHUNK):
                await self._raw(1, struct.pack("<IB", int(rid), i + CHUNK >= len(body)) + body[i:i + CHUNK])
        except Exception:      # noqa: BLE001
            self.alive = False

    async def _file(self, rid, path: Path):
        import mimetypes
        size = path.stat().st_size
        await self.push({"t": "res", "id": rid, "s": 200, "ct": mimetypes.guess_type(path.name)[0] or "application/octet-stream", "size": size, "name": path.name})
        with path.open("rb") as f:
            sent = 0
            while self.alive:
                data = await asyncio.to_thread(f.read, CHUNK)
                sent += len(data)
                await self._raw(1, struct.pack("<IB", int(rid), sent >= size or not data) + data)
                if sent >= size or not data:
                    return

    # ---------- fichiers envoyés au PC ----------
    async def _upload(self, m: dict):
        n, chat = int(m.get("id") or 0), m.get("to") == "chat"      # pièce jointe d'un message : dans le workspace de l'IA, sans droit particulier
        try:
            if not chat and not self.can("files"):
                raise PhoneError("Ce téléphone n'a pas le droit d'envoyer des fichiers.")
            size, limit = int(m.get("size") or 0), 25 * 1024 ** 2 if chat else MAX_FILE
            if size > limit:
                raise PhoneError("25 Mo au plus dans un message." if chat else "2 Go au plus par fichier.")
            folder = self.hub.attachments if chat else self.hub.inbox
            folder.mkdir(parents=True, exist_ok=True)
            tmp = folder / f".{os.urandom(6).hex()}.part"
            name = re.sub(r'[\x00-\x1f<>:"/\\|?*]', "_", Path(str(m.get("name") or "fichier")).name).strip(". ")[:120] or "fichier"
            if chat:      # sans espace : un chemin que le modèle recopie sans le couper
                name = re.sub(r"[^\w.\-]", "_", name)
            self.uploads[n] = {"f": tmp.open("wb"), "tmp": tmp, "name": name, "size": size, "got": 0, "to": folder, "max": limit}
            await self.push({"t": "up", "id": n, "ok": True})
        except (OSError, PhoneError) as e:
            await self.push({"t": "up", "id": n, "error": str(e)})

    def _chunk(self, n: int, last: int, data: bytes):
        u = self.uploads.get(n)
        if not u:
            return
        u["f"].write(data)
        u["got"] += len(data)
        if u["got"] > min(u["max"], u["size"] + CHUNK):
            last = 2
        if last or u["got"] - u.get("told", 0) > 1024 * 1024:
            u["told"] = u["got"]
            self._spawn(self.push({"t": "up", "id": n, "got": u["got"]}))
        if last:
            u["f"].close()
            self.uploads.pop(n, None)
            if last == 2:
                u["tmp"].unlink(missing_ok=True)
                return
            dest, i, chat = u["to"] / u["name"], 1, u["to"] == self.hub.attachments
            while dest.exists():
                dest = u["to"] / (f"{Path(u['name']).stem}_{i}{Path(u['name']).suffix}" if chat else f"{Path(u['name']).stem} ({i}){Path(u['name']).suffix}")
                i += 1
            os.replace(u["tmp"], dest)
            if not chat:
                self.hub.received(self, dest)
            self._spawn(self.push({"t": "up", "id": n, "done": dest.name}))

    # ---------- souris et clavier ----------
    async def _input(self, events):
        if not self.can("input"):
            return await self.push({"t": "in", "error": "Ce téléphone n'a pas le droit d'utiliser la souris et le clavier."})
        if self.hub.blocked():
            return await self.push({"t": "in", "error": "Actions bloquées par le bouton d'arrêt. Réactive-les sur le PC."})
        why = await asyncio.get_running_loop().run_in_executor(self.hub.hands, self.hub.pc.inject, events)
        if not self.last_input or time.time() - self.last_input > 30:
            self.last_input = time.time()
            self.hub.changed("souris et clavier", self)
        self.last_input = time.time()
        if why:
            await self.push({"t": "in", "error": why})

    # ---------- écran en direct ----------
    async def _screen(self, m: dict):
        for k, lo, hi in (("mon", 0, 15), ("w", 320, 2560), ("q", 25, 85)):
            if k in m:
                self.view[k] = max(lo, min(hi, int(m[k])))
        if not m.get("on", True):
            if self.screen:
                self.screen.cancel()
                self.screen = None
                self.hub.changed("", self)
            return
        if not self.can("screen"):
            return await self.push({"t": "screen", "error": "Ce téléphone n'a pas le droit de voir l'écran."})
        if not self.screen or self.screen.done():
            if not self.hub.blocked():      # un écran éteint par Windows se rallume, sinon l'image serait noire
                with contextlib.suppress(Exception):
                    await asyncio.to_thread(self.hub.pc.wake)
            self.screen = asyncio.create_task(self._stream())
            self.hub.changed("écran", self)

    # ---------- son du PC ----------
    def _mute(self):
        if self.sound:
            self.sound.stop()
            self.sound = None

    async def _sound(self, m: dict):
        """Le son du PC sur le téléphone. Il demande le même droit que voir l'écran : on y entend un appel ou une vidéo."""
        self._mute()
        if not m.get("on", True):
            return self.hub.changed("", self)
        if not self.can("screen"):
            return await self.push({"t": "sound", "error": "Ce téléphone n'a pas le droit de voir l'écran, donc pas d'entendre le PC."})
        if self.hub.blocked():
            return await self.push({"t": "sound", "error": "Son coupé depuis le PC."})
        rate, ch = (24000, 1) if m.get("light") else (48000, 2)      # hors de la maison : quatre fois plus léger
        loop, head, wait = asyncio.get_running_loop(), struct.pack("<IB", rate, ch), 0

        async def send(data: bytes):
            nonlocal wait
            wait += 1
            try:
                if wait <= 12:      # réseau trop lent : on saute un bout de son plutôt que d'accumuler du retard
                    if self.hub.blocked() or not self.can("screen"):
                        self._mute()
                        return await self.push({"t": "sound", "error": "Son coupé depuis le PC."})
                    await self._raw(3, head + data)
            except Exception:      # noqa: BLE001 : le téléphone vient de décrocher
                self._mute()
            finally:
                wait -= 1

        def failed(e: Exception):
            asyncio.run_coroutine_threadsafe(self.push({"t": "sound", "error": str(e) or "Le son du PC n'est pas disponible."}), loop)
        self.sound = pc_sound.Listener(lambda d: asyncio.run_coroutine_threadsafe(send(d), loop), rate, ch, self.hub.sound_source, failed)
        self.hub.changed("son", self)

    async def _stream(self):
        loop, n, sig, seen, slow, state = asyncio.get_running_loop(), 0, 0, None, 0.0, None
        self._acked, view = 0, None
        try:
            while self.alive:
                t0 = time.monotonic()
                if self.hub.blocked() or not self.can("screen"):
                    await self.push({"t": "screen", "error": "Écran coupé depuis le PC."})
                    return
                if view != dict(self.view):
                    view, sig = dict(self.view), 0
                q = max(28, int(view["q"] - slow * 60))
                try:
                    r = await loop.run_in_executor(self.hub.eyes, self.hub.pc.capture, view["mon"], view["w"], q, sig)
                except Exception as e:      # noqa: BLE001
                    await self.push({"t": "screen", "error": f"Capture impossible ({type(e).__name__})."})
                    return
                cost = time.monotonic() - t0
                now = "locked" if r.get("locked") else "masked" if r.get("masked") else "" if r.get("jpeg") else state
                if now != state:
                    state = now
                    await self.push({"t": "screen", "state": state})
                cur = r.get("cur")
                if cur and cur != seen:
                    seen = cur
                    await self.push({"t": "cur", "x": round(cur[0], 4), "y": round(cur[1], 4)})
                if r.get("jpeg"):
                    n, sig = n + 1, r["sig"]
                    await self._raw(2, struct.pack("<IHH", n, r["w"], r["h"]) + r["jpeg"])
                    sent = time.monotonic()
                    while self._acked < n - 1 and self.alive:      # une image d'avance au plus : pas de retard qui s'accumule
                        self._ack.clear()
                        with contextlib.suppress(asyncio.TimeoutError):
                            await asyncio.wait_for(self._ack.wait(), 5)
                        if time.monotonic() - sent > 15:
                            self.alive = False
                    slow = 0.7 * slow + 0.3 * min(0.5, time.monotonic() - sent)      # réseau lent : image plus légère
                # Jusqu'à 30 images par seconde quand ça bouge ou que tu touches l'écran, dix coups d'œil sinon. Jamais plus de 60 % d'un cœur
                pace = max(0.033 if r.get("jpeg") or time.time() - self.last_input < 1.5 else 0.1, cost * 1.7)
                await asyncio.sleep(max(0.005, pace - (time.monotonic() - t0)) if not r.get("locked") else 1.5)
        except asyncio.CancelledError:
            raise
        except Exception:      # noqa: BLE001
            self.alive = False
        finally:
            self.screen = None
            self.hub.changed("", self)


# =========================================================================== le cœur
class Hub:
    def __init__(self, app, mobile: mob.Mobile, pc, static: Path, inbox: Path, attachments: Path, enabled, blocked, greeting, chat, scope=None, on_change=None, on_file=None, origin="http://127.0.0.1:8787"):
        self.app, self.mobile, self.pc, self.static, self.inbox, self.attachments = app, mobile, pc, Path(static), Path(inbox), Path(attachments)
        self.enabled, self.blocked, self.greeting, self.chat_handler = enabled, blocked, greeting, chat
        self.scope = scope or (lambda s: None)
        self.on_change, self.on_file, self.origin = on_change or (lambda *a: None), on_file or (lambda *a: None), origin
        self.sessions: list[Session] = []
        self.sound_source = None      # None : la vraie sortie son (une note de musique hors Windows)
        self.chats: dict[str, PhoneChat] = {}
        self.routes: dict = {}
        # Un seul fil pour les gestes (l'ordre compte), un autre pour les images : une image lente ne retarde jamais un clic
        self.hands, self.eyes = ThreadPoolExecutor(1, "tel-mains"), ThreadPoolExecutor(1, "tel-ecran")

    def route(self, method: str, path: str, need: str = ""):
        """Page qui n'existe QUE dans le tunnel : ni le réseau, ni un programme du PC, ni l'IA ne peuvent l'appeler."""
        def add(fn):
            self.routes[(method, path)] = (fn, need)
            return fn
        return add

    # ---------- appels internes vers NoctysAI (chemins déjà filtrés) ----------
    async def call(self, method: str, path: str, query: str, body) -> tuple[int, str, bytes]:
        import httpx
        headers = {"X-Agent-UI": "1", "Content-Type": "application/json"}
        url = httpx.URL(self.origin).copy_with(path=path, query=query.encode())
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app, client=("127.0.0.1", 1)), timeout=None) as c:
            r = await c.request(method, url, headers=headers, content=json.dumps(body if body is not None else {}).encode() if method != "GET" else None)
        return r.status_code, r.headers.get("content-type", "application/octet-stream"), r.content

    # ---------- conversations ----------
    def chat_for(self, s: Session) -> PhoneChat:
        c = self.chats.get(s.id)
        if not c or not c.task or c.task.done():
            c = self.chats[s.id] = PhoneChat(s.id)
            c.task = asyncio.create_task(self.chat_handler(c))
        c.sinks.add(s)
        s.chat = c
        return c

    async def tidy(self):
        """Ferme les conversations de téléphones partis depuis longtemps."""
        for did, c in list(self.chats.items()):
            if (not c.sinks and not c.running and time.time() - c.idle_since > 1800) or not self.mobile.get(did):
                c.q.put_nowait(None)
                self.chats.pop(did, None)

    # ---------- qui est là ----------
    def changed(self, what: str = "", s: Session | None = None):
        self.on_change(what, s)

    def left(self, s: Session):
        if s in self.sessions:
            self.sessions.remove(s)
            self.changed("", s)

    def received(self, s: Session, path: Path):
        self.on_file(s, path)

    def online(self) -> list[dict]:
        return [{"id": s.id, "name": s.name, "since": s.since, "ip": s.ip, "screen": bool(s.screen), "sound": bool(s.sound and s.sound.alive), "input": time.time() - s.last_input < 30} for s in self.sessions]

    async def drop(self, did: str = ""):
        for s in list(self.sessions):
            if not did or s.id == did:
                await s.close(4401 if did else 1001)
        await self.tidy()

    async def notify(self, msg: dict):
        for s in list(self.sessions):
            await s.push(msg)

    # ---------- entrée du tunnel ----------
    async def tunnel(self, ws: WebSocket, ip: str):
        await ws.accept()
        try:
            hello = json.loads(await asyncio.wait_for(ws.receive_text(), 10))
            did, theirs = str(hello.get("d") or ""), mob.unb64(hello.get("n"), 16)
            key = self.mobile.key(did)
            if not key:
                return await ws.close(4401)
            mine = os.urandom(16)
            ch = mob.Channel(key, theirs + mine)
            await ws.send_text(json.dumps({"n": mob.b64(mine)}))
            first = await asyncio.wait_for(ws.receive_bytes(), 10)
            if json.loads(ch.open(first)[1:]).get("t") != "hi":
                return await ws.close(4401)
        except mob.InvalidTag:
            return await ws.close(4401)
        except (ValueError, KeyError, asyncio.TimeoutError, WebSocketDisconnect, RuntimeError):
            with contextlib.suppress(Exception):
                await ws.close(4400)
            return
        self.mobile.touch(did, ip)
        s = Session(self, ws, ch, self.mobile.get(did), ip)
        self.sessions.append(s)
        self.changed("connexion", s)
        await s.run()


# =========================================================================== ce que voit le réseau
class PhoneGate:
    def __init__(self, hub: Hub):
        self.hub = hub

    async def __call__(self, scope, receive, send):
        if scope["type"] == "lifespan":
            while True:
                m = await receive()
                await send({"type": m["type"] + ".complete"})
                if m["type"] == "lifespan.shutdown":
                    return
        host, path = (scope.get("client") or ("", 0))[0], scope["path"]
        welcome = self.hub.enabled() and (mob.is_local_peer(host) or mob.is_loopback(host))
        if scope["type"] == "websocket":
            ws = WebSocket(scope, receive, send)
            if welcome and path == "/mobile/ws":
                return await self.hub.tunnel(ws, host)
            return await ws.close(4403)
        req = Request(scope, receive)
        if not welcome:
            resp = JSONResponse({"error": "Accès refusé : NoctysAI n'accepte que les téléphones de ton réseau."}, 403)
        elif req.method in ("GET", "HEAD") and mob.PUBLIC.match(path):
            resp = self._page(req, path)
        elif req.method == "POST" and mob.PAIR.match(path):
            resp = await self._pair(req, path, host)
        else:
            resp = JSONResponse({"error": "Rien ici : tout passe par le tunnel chiffré."}, 403)
        resp.headers.update({"X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cross-Origin-Resource-Policy": "same-origin"})
        await resp(scope, receive, send)

    def _page(self, req: Request, path: str):
        if not path.startswith("/static/"):
            f = self.static_file("m.html" if path != "/favicon.ico" else "favicon.png")
            if path == "/favicon.ico":
                return FileResponse(f)
            host = req.headers.get("host", "")
            ws = f" ws://{host} wss://{host}" if re.fullmatch(r"[\w.\-]+(:\d+)?", host) else ""
            return FileResponse(f, media_type="text/html; charset=utf-8", headers={
                "Cache-Control": "no-cache", "X-Frame-Options": "DENY",
                "Content-Security-Policy": f"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https:; media-src blob: data:; "
                                           f"connect-src 'self'{ws}; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"})
        f = self.static_file(path[len("/static/"):])
        return FileResponse(f, headers={"Cache-Control": "no-cache"}) if f.is_file() else JSONResponse({"error": "Introuvable."}, 404)

    def static_file(self, name: str) -> Path:
        return self.hub.static / name

    async def _pair(self, req: Request, path: str, host: str):
        try:
            raw = await req.body()
            if len(raw) > 4096:
                raise mob.PairError("Demande trop longue.")
            p = json.loads(raw or b"{}")
            if not isinstance(p, dict):
                raise mob.PairError("Demande illisible.")
            if path.endswith("hello"):
                return JSONResponse(self.hub.mobile.hello(str(p.get("pub", ""))))
            r = self.hub.mobile.finish(str(p.get("id", "")), str(p.get("proof", "")), str(p.get("name", "")), host)
            if r.get("same"):
                await self.hub.drop(r["id"])      # l'ancienne clé de ce téléphone ne vaut plus rien
            else:
                self.hub.changed("relié", SimpleNamespace(id=r["id"], name=r["name"], ip=host))
            return JSONResponse(r)
        except mob.PairError as e:
            return JSONResponse({"error": str(e)}, 400)
        except ValueError:
            return JSONResponse({"error": "Demande illisible."}, 400)


# =========================================================================== ouvrir et fermer le port
class PhoneServer:
    def __init__(self, gate: PhoneGate, host: str = "0.0.0.0"):
        self.gate, self.host = gate, host
        self.port, self.error, self._server, self._task = 0, "", None, None
        self._lock = asyncio.Lock()

    @property
    def listening(self) -> bool:
        return bool(self._task and not self._task.done() and self.port)

    async def start(self) -> bool:
        async with self._lock:
            if self.listening:
                return True
            import uvicorn

            class Quiet(uvicorn.Server):
                """Un deuxième serveur dans le même programme : il ne touche ni aux signaux, ni à l'arrêt du premier."""

                def install_signal_handlers(self):
                    pass

                @contextlib.contextmanager
                def capture_signals(self):
                    yield
            self.error = ""
            for port in mob.PORTS:
                sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
                try:
                    if os.name == "nt":
                        sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)      # aucun autre programme ne peut s'asseoir sur ce port
                    else:
                        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                    sock.bind((self.host, port))
                except OSError:
                    sock.close()
                    continue
                cfg = uvicorn.Config(self.gate, lifespan="off", log_level="error", access_log=False, ws_max_size=2 * 1024 * 1024, ws_per_message_deflate=False,
                                     timeout_graceful_shutdown=1, server_header=False, ws_ping_interval=15, ws_ping_timeout=25)
                self._server, self.port = Quiet(cfg), port
                self._task = asyncio.create_task(self._server.serve(sockets=[sock]))
                for _ in range(100):
                    if self._server.started or self._task.done():
                        break
                    await asyncio.sleep(0.02)
                if self._server.started:
                    return True
                self.port = 0
            self.error = f"Les ports {mob.PORTS[0]} à {mob.PORTS[-1]} sont tous pris par d'autres programmes."
            return False

    async def stop(self):
        async with self._lock:
            await self.gate.hub.drop()
            if self._server:
                self._server.should_exit = True
                with contextlib.suppress(Exception):
                    await asyncio.wait_for(self._task, 5)
            self._server, self._task, self.port = None, None, 0
