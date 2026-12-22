"""
Discord : un bot officiel (compte « bot » créé sur discord.com/developers) piloté par l'IA locale.

- Désactivé par défaut. Rien ne se connecte tant que l'utilisateur n'a pas collé un jeton de bot ET cliqué « Démarrer ».
- Compte bot officiel uniquement (pastille « APP » visible sur Discord). Pas de compte personnel : piloter un
  compte utilisateur (« self-bot ») est interdit par les conditions de Discord et peut faire bannir le compte.
- Le jeton est chiffré avec le compte Windows (comme les comptes), jamais montré à l'IA ni renvoyé à l'interface.
- L'IA répond quand on la mentionne, en message privé, ou dans les salons choisis (au choix), avec le modèle choisi,
  une personnalité libre, une mémoire courte par salon et une limite de messages par minute.
- Bibliothèque « websockets » (déjà installée avec uvicorn[standard]) pour la passerelle Discord, httpx pour l'API.
"""
from __future__ import annotations

import asyncio
import base64
import json
import random
import re
import time
from collections import deque
from pathlib import Path

import httpx

from .accounts import seal, unseal

API = "https://discord.com/api/v10"
GATEWAY = "wss://gateway.discord.gg/?v=10&encoding=json"
# GUILDS | GUILD_MESSAGES | DIRECT_MESSAGES | MESSAGE_CONTENT (à activer aussi sur le portail développeur)
INTENTS = 1 | 512 | 4096 | 32768
INVITE = "https://discord.com/oauth2/authorize?client_id={id}&scope=bot&permissions=274877975552"

DEFAULTS = {
    "enabled": False,         # interrupteur général de la page (désactivée par défaut)
    "model": "",              # vide = modèle principal de l'IA
    "mode": "mention",        # mention | salons | tout
    "channels": [],           # identifiants de salons (mode « salons »)
    "dm": True,               # répondre en message privé
    "persona": "",            # personnalité libre
    "name": "",               # surnom utilisé dans les réponses
    "per_minute": 6,          # limite de réponses par minute (anti-spam)
    "typing": True,           # « est en train d'écrire… » pendant la génération
    "memory": 12,             # messages gardés par salon
    "autostart": False,       # relancer le bot au démarrage de NoctysAI
    "knowledge": "",          # ce que le bot doit savoir (règles du serveur, horaires, projets…)
    "blocked": [],            # identifiants d'utilisateurs ignorés
    "images": True,           # regarder les images jointes (modèle qui lit les images)
}


class DiscordError(Exception):
    pass


# Codes de fermeture après lesquels Discord interdit de se reconnecter : insister ferait bloquer le jeton
FATAL_CLOSE = {
    4004: "Jeton refusé par Discord (il a peut-être été régénéré).",
    4010: "Connexion refusée par Discord.", 4011: "Ce bot est sur trop de serveurs pour une seule connexion.",
    4012: "Version de l'API Discord refusée : mets NoctysAI à jour.", 4013: "Autorisations demandées invalides : mets NoctysAI à jour.",
    4014: "Active « Message Content Intent » dans l'onglet Bot du portail développeur, puis redémarre le bot.",
}
IMAGE_HOSTS = ("https://cdn.discordapp.com/", "https://media.discordapp.net/")
COMMANDS = "`!aide` cette aide, `!oublie` oublier la discussion de ce salon"


def _clean_token(t: str) -> str:
    t = (t or "").strip().strip('"').strip()
    if t.lower().startswith("bot "):
        t = t[4:].strip()
    return t


def split_message(text: str, limit: int = 1900) -> list[str]:
    """Discord limite un message à 2000 caractères : coupe proprement (paragraphes, puis lignes, puis mots)."""
    text = (text or "").strip()
    if not text:
        return []
    parts: list[str] = []
    while len(text) > limit:
        cut = max(text.rfind("\n\n", 0, limit), text.rfind("\n", 0, limit), text.rfind(" ", 0, limit))
        if cut < limit // 3:
            cut = limit
        parts.append(text[:cut].rstrip())
        text = text[cut:].lstrip()
    if text:
        parts.append(text)
    return parts


class DiscordBot:
    def __init__(self, path: Path, llm=None, system_prompt=None, audit=None, offline=None):
        self.path = Path(path)
        self.llm = llm
        self.system_prompt = system_prompt  # fonction () -> str (consignes de l'IA sans filtre)
        self.audit = audit                  # fonction (action, détail) -> None
        self.offline = offline or (lambda: False)
        self.task: asyncio.Task | None = None
        self.state = "arrêté"
        self.error = ""
        self.me: dict = {}
        self.guilds: dict[str, str] = {}
        self.log: deque = deque(maxlen=60)
        self.history: dict[str, deque] = {}
        self._sent: deque = deque(maxlen=200)
        self._seq = None
        self._session = ""
        self._resume_url = ""
        self._stop = asyncio.Event()
        self._busy: set[str] = set()
        self._acked = True

    # ---------- configuration ----------
    def _load(self) -> dict:
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            data = {}
        return {**DEFAULTS, **data}

    def _save(self, data: dict) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")

    def config(self) -> dict:
        d = self._load()
        d.pop("token", None)
        return d

    def _token(self) -> str:
        v = self._load().get("token", "")
        try:
            return unseal(v) if v else ""
        except Exception:
            return ""

    def set_config(self, payload: dict) -> dict:
        d = self._load()
        p = payload or {}
        if "token" in p:
            t = _clean_token(str(p.get("token") or ""))
            if t and not re.fullmatch(r"[A-Za-z0-9_\-\.]{50,100}", t):
                raise DiscordError("Ce n'est pas un jeton de bot Discord (onglet Bot → Reset Token sur le portail développeur).")
            d["token"] = seal(t) if t else ""
            if not t:
                self.me = {}
        for k in ("enabled", "dm", "typing", "autostart", "images"):
            if k in p:
                d[k] = bool(p[k])
        if "mode" in p and p["mode"] in ("mention", "salons", "tout"):
            d["mode"] = p["mode"]
        for k in ("channels", "blocked"):
            if k in p:
                raw = p[k] if isinstance(p[k], list) else re.split(r"[\s,;]+", str(p[k]))
                d[k] = [c for c in (str(x).strip() for x in raw) if re.fullmatch(r"\d{15,22}", c)][:100]
        for k, n in (("model", 120), ("persona", 2000), ("name", 40), ("knowledge", 6000)):
            if k in p:
                d[k] = str(p[k] or "")[:n]
        if "per_minute" in p:
            d["per_minute"] = max(1, min(30, int(p["per_minute"] or 6)))
        if "memory" in p:
            d["memory"] = max(0, min(40, int(p["memory"] or 12)))
        self._save(d)
        return self.status()

    def status(self) -> dict:
        d = self.config()
        return {**d, "has_token": bool(self._token()), "state": self.state, "error": self.error,
                "running": bool(self.task and not self.task.done()),
                "bot": {k: self.me.get(k) for k in ("id", "username")} if self.me else {},
                "invite": INVITE.format(id=self.me["id"]) if self.me.get("id") else "",
                "guilds": [{"id": k, "name": v} for k, v in self.guilds.items()],
                "log": list(self.log)[-30:]}

    # ---------- API ----------
    async def _api(self, method: str, url: str, **kw):
        tok = self._token()
        if not tok:
            raise DiscordError("Aucun jeton de bot enregistré.")
        headers = {"Authorization": f"Bot {tok}", "User-Agent": "NoctysAI (https://github.com/imnoctys/NoctysAI, 1.3)"}
        async with httpx.AsyncClient(timeout=20) as c:
            for _ in range(3):
                r = await c.request(method, API + url, headers=headers, **kw)
                if r.status_code == 429:  # limite de Discord : on attend ce qu'il demande
                    await asyncio.sleep(min(10.0, float(r.json().get("retry_after", 1))))
                    continue
                if r.status_code == 401:
                    raise DiscordError("Jeton refusé par Discord (il a peut-être été régénéré).")
                if r.status_code >= 400:
                    raise DiscordError(f"Discord a répondu {r.status_code} : {r.text[:160]}")
                return r.json() if r.content else {}
        raise DiscordError("Discord limite trop les requêtes, réessaie dans un instant.")

    async def test(self) -> dict:
        self.me = await self._api("GET", "/users/@me")
        return {"ok": True, "bot": {"id": self.me.get("id"), "username": self.me.get("username")},
                "invite": INVITE.format(id=self.me.get("id"))}

    # ---------- marche / arrêt ----------
    def start(self) -> dict:
        d = self._load()
        if not d.get("enabled"):
            raise DiscordError("Active d'abord la page Discord (interrupteur en haut).")
        if self.offline():
            raise DiscordError("Le mode hors ligne est activé : NoctysAI n'ouvre aucune connexion.")
        if not self._token():
            raise DiscordError("Colle d'abord le jeton de ton bot.")
        if self.task and not self.task.done():
            return self.status()
        try:
            import websockets  # noqa: F401
        except Exception:
            raise DiscordError("Bibliothèque « websockets » absente : lance « Réparer » dans Sûreté → Check-up.")
        self._stop = asyncio.Event()
        self.error = ""
        self.state = "connexion…"
        self.task = asyncio.create_task(self._run())
        self._note("Démarrage du bot.")
        return self.status()

    async def stop(self) -> dict:
        self._stop.set()
        t = self.task
        if t and not t.done():
            t.cancel()
            try:
                await asyncio.wait_for(t, 5)
            except BaseException:
                pass
        self.task = None
        self.state = "arrêté"
        self._note("Bot arrêté.")
        return self.status()

    def _note(self, text: str, **extra) -> None:
        self.log.append({"t": time.time(), "text": text[:300], **extra})

    async def _run(self) -> None:
        import websockets
        backoff = 2.0
        while not self._stop.is_set():
            url, t0 = self._resume_url or GATEWAY, time.time()
            try:
                async with websockets.connect(url, max_size=2 ** 23, open_timeout=20) as ws:
                    await self._session_loop(ws)
                    backoff = 2.0
            except asyncio.CancelledError:
                raise
            except DiscordError as e:
                self.error, self.state = str(e), "erreur"
                self._note(f"Arrêt : {e}")
                return
            except Exception as e:  # coupure réseau : on se reconnecte, sauf refus définitif
                code = getattr(getattr(e, "rcvd", None), "code", None) or getattr(e, "code", None)
                if code in FATAL_CLOSE:
                    self.error, self.state = FATAL_CLOSE[code], "erreur"
                    self._note(f"Arrêt : {self.error}")
                    return
                if code in (4007, 4009):   # session périmée : repartir d'une session neuve
                    self._session, self._seq, self._resume_url = "", None, ""
                if time.time() - t0 > 60:   # la connexion tenait : ce n'est qu'une coupure
                    backoff = 2.0
                self.state = "reconnexion…"
                self._note(f"Connexion perdue ({type(e).__name__}), nouvelle tentative.")
            if self._stop.is_set():
                break
            await asyncio.sleep(backoff + random.random())
            backoff = min(60.0, backoff * 2)
        self.state = "arrêté"

    async def _session_loop(self, ws) -> None:
        hello = json.loads(await ws.recv())
        interval = hello["d"]["heartbeat_interval"] / 1000
        hb = asyncio.create_task(self._heartbeat(ws, interval))
        try:
            if self._session and self._seq is not None:
                await ws.send(json.dumps({"op": 6, "d": {"token": self._token(), "session_id": self._session, "seq": self._seq}}))
            else:
                await ws.send(json.dumps({"op": 2, "d": {
                    "token": self._token(), "intents": INTENTS,
                    "properties": {"os": "windows", "browser": "NoctysAI", "device": "NoctysAI"}}}))
            async for raw in ws:
                msg = json.loads(raw)
                if msg.get("s") is not None:
                    self._seq = msg["s"]
                op, t, data = msg.get("op"), msg.get("t"), msg.get("d")
                if op == 11:
                    self._acked = True
                    continue
                if op == 7:   # Discord demande une reconnexion
                    return
                if op == 9:   # session invalide
                    if not data:
                        self._session, self._seq, self._resume_url = "", None, ""
                    await asyncio.sleep(1 + random.random() * 4)
                    return
                if op == 1:
                    await ws.send(json.dumps({"op": 1, "d": self._seq}))
                if op != 0:
                    continue
                if t == "READY":
                    self.me = data.get("user") or {}
                    self._session = data.get("session_id", "")
                    self._resume_url = (data.get("resume_gateway_url") or "") + "/?v=10&encoding=json" if data.get("resume_gateway_url") else ""
                    self.state, self.error = "en ligne", ""
                    self._note(f"En ligne en tant que {self.me.get('username')}.")
                elif t == "RESUMED":
                    self.state = "en ligne"
                elif t == "GUILD_CREATE":
                    self.guilds[str(data.get("id"))] = str(data.get("name", ""))[:80]
                elif t == "GUILD_DELETE":
                    self.guilds.pop(str(data.get("id")), None)
                elif t == "MESSAGE_CREATE":
                    asyncio.create_task(self._on_message(data))
        finally:
            hb.cancel()
        if getattr(ws, "close_code", None) in FATAL_CLOSE:
            raise DiscordError(FATAL_CLOSE[ws.close_code])

    async def _heartbeat(self, ws, interval: float) -> None:
        await asyncio.sleep(interval * random.random())
        self._acked = True
        while True:
            if not self._acked:            # Discord ne répond plus : connexion morte, on en ouvre une autre
                await ws.close(4000)
                return
            self._acked = False
            await ws.send(json.dumps({"op": 1, "d": self._seq}))
            await asyncio.sleep(interval)

    # ---------- messages ----------
    def should_reply(self, m: dict, cfg: dict) -> bool:
        author = m.get("author") or {}
        if author.get("bot") or not self.me or author.get("id") == self.me.get("id"):
            return False
        if str(author.get("id")) in cfg.get("blocked", []):
            return False
        if not (m.get("content") or "").strip() and not m.get("attachments"):
            return False
        is_dm = not m.get("guild_id")
        if is_dm:
            return bool(cfg.get("dm"))
        mentioned = any(u.get("id") == self.me.get("id") for u in m.get("mentions") or [])
        replied = ((m.get("referenced_message") or {}).get("author") or {}).get("id") == self.me.get("id")
        if cfg["mode"] == "mention":
            return mentioned or replied
        if cfg["mode"] == "salons":
            return str(m.get("channel_id")) in cfg.get("channels", []) or mentioned or replied
        return True  # « tout » : tous les salons où le bot peut lire

    def _rate_ok(self, cfg: dict) -> bool:
        now = time.time()
        while self._sent and now - self._sent[0] > 60:
            self._sent.popleft()
        return len(self._sent) < int(cfg.get("per_minute", 6))

    def _prompt(self, cfg: dict, m: dict) -> str:
        base = ""
        try:
            base = self.system_prompt() if self.system_prompt else ""
        except Exception:
            base = ""
        name = cfg.get("name") or (self.me.get("username") or "NoctysAI")
        where = "en message privé" if not m.get("guild_id") else f"sur le serveur « {self.guilds.get(str(m.get('guild_id')), 'Discord')} »"
        return (f"{base}\n\nTu discutes sur Discord {where}, sous le nom « {name} » (compte bot officiel). "
                "Réponds comme dans une vraie discussion Discord : naturel, court sauf si on te demande du détail, "
                "markdown Discord autorisé, pas de formule d'assistant. Plusieurs personnes peuvent parler : chaque "
                "message commence par le pseudo de son auteur. "
                "Sur Discord tu peux seulement discuter : aucun outil, aucune action sur le PC. "
                + (f"Ta personnalité : {cfg['persona']} " if cfg.get("persona") else "")
                + (f"\n\nCe que tu sais du serveur, à utiliser quand c'est utile :\n{cfg['knowledge']}" if cfg.get("knowledge") else "")).strip()

    async def _on_message(self, m: dict) -> None:
        cfg = self._load()
        ch = str(m.get("channel_id"))
        author = (m.get("author") or {})
        who = author.get("global_name") or author.get("username") or "quelqu'un"
        text = re.sub(rf"<@!?{re.escape(str(self.me.get('id', '')))}>", "", m.get("content") or "").strip()
        keep = int(cfg.get("memory", 12))
        hist = self.history.setdefault(ch, deque(maxlen=max(1, keep)))
        if not self.should_reply(m, cfg):
            if keep and text and not author.get("bot"):
                hist.append({"role": "user", "content": f"{who} : {text[:1500]}"})
            return
        if text.lower() in ("!oublie", "!reset", "!aide", "!help"):
            forget = text.lower() in ("!oublie", "!reset")
            if forget:
                hist.clear()
            if self._rate_ok(cfg):
                self._sent.append(time.time())
                try:
                    await self._api("POST", f"/channels/{ch}/messages", json={"content": "C'est oublié." if forget else COMMANDS})
                except DiscordError as e:
                    self._note(f"Réponse impossible : {e}", channel=ch)
            return
        if not self._rate_ok(cfg) or ch in self._busy:
            self._note(f"Message de {who} ignoré (limite de messages par minute).", channel=ch)
            return
        self._busy.add(ch)
        self._sent.append(time.time())
        typing = None
        try:
            if cfg.get("typing"):
                typing = asyncio.create_task(self._typing(ch))
            image = await self._image(m) if cfg.get("images") else None
            if m.get("attachments") and not text:
                text = "(image jointe)" if image else "(pièce jointe que tu ne peux pas ouvrir)"
            messages = [{"role": "system", "content": self._prompt(cfg, m)}, *(list(hist) if keep else []),
                        {"role": "user", "content": f"{who} : {text[:4000]}"}]
            if image:
                past = "\n".join(h["content"][:300] for h in list(hist)[-6:])
                reply = await self.llm.chat_with_images(f"{messages[0]['content']}\n\nDébut de la discussion :\n{past}\n\n"
                                                        f"{who} envoie l'image jointe : {text[:2000]}", [image])
            else:
                reply = await self.llm.chat(messages, model=cfg.get("model") or None, think=False)
            reply = re.sub(r"(?s)<think>.*?</think>", "", reply or "").strip()
            # Jamais de mention de masse envoyée par l'IA
            reply = reply.replace("@everyone", "@\u200beveryone").replace("@here", "@\u200bhere")
            if keep:
                hist.append({"role": "user", "content": f"{who} : {text[:1500]}"})
                hist.append({"role": "assistant", "content": reply[:1500]})
            first = True
            for part in split_message(reply) or ["…"]:
                body = {"content": part, "allowed_mentions": {"parse": ["users"], "replied_user": False}}
                if first and m.get("guild_id"):
                    body["message_reference"] = {"message_id": m.get("id"), "fail_if_not_exists": False}
                await self._api("POST", f"/channels/{ch}/messages", json=body)
                first = False
            self._note(f"{who} : {text[:80]} → réponse ({len(reply)} car.)", channel=ch)
            if self.audit:
                self.audit("discord_reply", f"salon {ch}, {len(reply)} caractères")
        except Exception as e:
            self._note(f"Réponse impossible : {e or type(e).__name__}", channel=ch)
        finally:
            if typing:
                typing.cancel()
            self._busy.discard(ch)

    async def _image(self, m: dict) -> str | None:
        """Première image jointe (8 Mo au plus, serveurs de fichiers de Discord uniquement), en base64."""
        for a in m.get("attachments") or []:
            url = str(a.get("url", ""))
            if str(a.get("content_type", "")).startswith("image/") and int(a.get("size") or 0) <= 8_000_000 and url.startswith(IMAGE_HOSTS):
                async with httpx.AsyncClient(timeout=30) as c:
                    r = await c.get(url)
                if r.status_code == 200 and len(r.content) <= 8_000_000:
                    return base64.b64encode(r.content).decode()
        return None

    async def _typing(self, ch: str) -> None:
        try:
            while True:
                await self._api("POST", f"/channels/{ch}/typing")
                await asyncio.sleep(8)
        except asyncio.CancelledError:
            pass
        except Exception:
            pass
