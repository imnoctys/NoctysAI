"""
Telegram : parler à l'IA de son PC depuis n'importe où, avec un bot officiel créé auprès de @BotFather.

- Désactivé par défaut, et privé : seules les conversations reliées par un code à 6 chiffres (affiché dans
  NoctysAI, valable 10 minutes) reçoivent des réponses. Les groupes sont ignorés.
- Conversation seulement : aucun outil, aucun fichier. Quelques commandes du PC (musique, volume, verrouillage, veille, arrêt) si tu les actives :
  une liste fermée, tapée par toi, jamais lancée par l'IA. L'écran, la souris et les applis passent par la page Téléphone, pas par Telegram.
- Le jeton est chiffré avec le compte Windows, jamais montré à l'IA, à l'interface ni dans les journaux.
- Le PC interroge Telegram (« long polling ») : aucun port à ouvrir sur la box.
- Les messages passent par les serveurs de Telegram ; l'IA, elle, reste sur le PC.
"""
from __future__ import annotations

import asyncio
import base64
import html
import json
import logging
import re
import secrets
import time
from collections import deque
from pathlib import Path

import httpx

from .accounts import seal, unseal

# L'adresse de l'API contient le jeton : httpx ne doit jamais l'écrire dans un journal
logging.getLogger("httpx").setLevel(logging.WARNING)

API = "https://api.telegram.org"
CODE_LIFE = 600
MAX_TRIES = 5
MAX_FILE = 15 * 1024 * 1024

DEFAULTS = {
    "enabled": False, "model": "", "persona": "", "memory": 16, "autostart": False,
    "photos": True, "voice": True, "notify_reminders": True, "notify_tasks": True, "remote": False,
    "allowed": [],            # [{"id": 123, "name": "Max"}]
}
HELP = ("Écris-moi, envoie une photo ou un message vocal.\n\n"
        "/nouveau : oublier la discussion et repartir de zéro\n"
        "/stop : arrêter la réponse en cours\n"
        "/modele : voir les modèles, /modele 2 pour en choisir un\n"
        "/rappel demain 18h : sortir les poubelles\n"
        "/etat : mémoire, carte graphique et modèle du PC\n"
        "/delier : retirer ce téléphone")
PC_HELP = ("/pause, /suivant, /precedent : la musique\n"
           "/volume 30 ou /volume +10, /muet\n"
           "/verrouiller : fermer la session du PC\n"
           "/veille, /redemarrer, /eteindre (60 secondes pour /annuler)")
PC_CMDS = ("pause", "suivant", "precedent", "volume", "muet", "verrouiller", "veille", "redemarrer", "eteindre", "annuler")


class TelegramError(Exception):
    pass


class Fatal(TelegramError):
    """Inutile de réessayer (jeton refusé, bot déjà utilisé ailleurs)."""


def to_html(text: str) -> str:
    """Markdown courant vers le petit HTML accepté par Telegram (blocs de code, code, gras, titres)."""
    keep: list[str] = []

    def stash(s: str) -> str:
        keep.append(s)
        return f"\x00{len(keep) - 1}\x00"

    text = text.replace("\x00", "")
    text = re.sub(r"```[\w+-]*\n?(.*?)```", lambda m: stash("<pre>" + html.escape(m[1].rstrip(), quote=False) + "</pre>"), text, flags=re.S)
    text = re.sub(r"`([^`\n]+)`", lambda m: stash("<code>" + html.escape(m[1], quote=False) + "</code>"), text)
    text = html.escape(text, quote=False)
    text = re.sub(r"\*\*(?=\S)(.+?)(?<=\S)\*\*", r"<b>\1</b>", text)
    text = re.sub(r"(?m)^#{1,6}\s+(.+)$", lambda m: "<b>" + re.sub(r"</?b>", "", m[1]) + "</b>", text)
    return re.sub(r"\x00(\d+)\x00", lambda m: keep[int(m[1])], text)


def split_text(text: str, limit: int = 3500) -> list[str]:
    """Telegram limite un message à 4096 caractères. Un bloc de code coupé est refermé puis rouvert."""
    text, parts = (text or "").strip(), []
    while len(text) > limit:
        cut = max(text.rfind("\n\n", 0, limit), text.rfind("\n", 0, limit), text.rfind(" ", 0, limit))
        if cut < limit // 3:
            cut = limit
        head, text = text[:cut].rstrip(), text[cut:].lstrip("\n ")
        if head.count("```") % 2:
            head, text = head + "\n```", "```\n" + text
        parts.append(head)
    return parts + [text] if text else parts


class TelegramBot:
    def __init__(self, path: Path, llm=None, system_prompt=None, audit=None, transcribe=None, stats=None,
                 remind=None, offline=None, remote=None):
        self.path = Path(path)
        self.llm, self.system_prompt, self.audit = llm, system_prompt, audit
        self.transcribe = transcribe    # (octets, extension) -> {"text"|"error"}
        self.stats = stats              # () -> str
        self.remind = remind            # (texte, quand) -> str
        self.offline = offline or (lambda: False)
        self.remote = remote            # (commande, argument) -> str
        self.task: asyncio.Task | None = None
        self.state, self.error, self.me = "arrêté", "", {}
        self.log: deque = deque(maxlen=60)
        self.history: dict[int, deque] = {}
        self.jobs: dict[int, asyncio.Task] = {}
        self._code, self._code_until = "", 0.0
        self._tries: dict[int, int] = {}
        self._offset = 0
        self._client: httpx.AsyncClient | None = None

    # ---------- configuration ----------
    def _load(self) -> dict:
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            data = {}
        return {**DEFAULTS, **data}

    def _save(self, d: dict) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.replace(self.path)

    def _token(self) -> str:
        v = self._load().get("token", "")
        try:
            return unseal(v) if v else ""
        except Exception:
            return ""

    def running(self) -> bool:
        return bool(self.task and not self.task.done())

    def set_config(self, p: dict) -> dict:
        d = self._load()
        if "token" in p:
            t = str(p.get("token") or "").strip()
            if t and not re.fullmatch(r"\d{6,12}:[A-Za-z0-9_\-]{30,60}", t):
                raise TelegramError("Ce n'est pas un jeton de bot Telegram. @BotFather le donne sous la forme 123456789:ABC…")
            d["token"], self.me = (seal(t) if t else ""), {}
        for k in ("enabled", "autostart", "photos", "voice", "notify_reminders", "notify_tasks", "remote"):
            if k in p:
                d[k] = bool(p[k])
        for k, n in (("model", 120), ("persona", 2000)):
            if k in p:
                d[k] = str(p[k] or "")[:n]
        if "memory" in p:
            d["memory"] = max(0, min(60, int(p["memory"] or 0)))
        if "remove" in p:
            d["allowed"] = [a for a in d["allowed"] if str(a["id"]) != str(p["remove"])]
        self._save(d)
        return self.status()

    def status(self) -> dict:
        d = self._load()
        d.pop("token", None)
        left = int(self._code_until - time.time())
        return {**d, "has_token": bool(self._token()), "state": self.state, "error": self.error, "running": self.running(),
                "bot": {"username": self.me.get("username", ""), "name": self.me.get("first_name", "")} if self.me else {},
                "code": self._code if left > 0 else "", "code_left": max(0, left), "log": list(self.log)[-30:]}

    def new_code(self) -> dict:
        self._code, self._code_until, self._tries = f"{secrets.randbelow(10 ** 6):06d}", time.time() + CODE_LIFE, {}
        return self.status()

    def _note(self, text: str) -> None:
        self.log.append({"t": time.time(), "text": text[:300]})

    # ---------- API ----------
    async def _api(self, method: str, data: dict | None = None, timeout: float = 25):
        tok = self._token()
        if not tok:
            raise Fatal("Aucun jeton enregistré.")
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient()
        for _ in range(3):
            try:
                r = await self._client.post(f"{API}/bot{tok}/{method}", json=data or {}, timeout=timeout)
                j = r.json()
            except (httpx.HTTPError, ValueError) as e:   # le message d'origine contient l'adresse, donc le jeton
                raise TelegramError(f"Telegram injoignable ({type(e).__name__}).") from None
            if j.get("ok"):
                return j.get("result")
            code = j.get("error_code")
            if code == 429:
                await asyncio.sleep(min(30, int((j.get("parameters") or {}).get("retry_after", 2))))
                continue
            if code in (401, 404):
                raise Fatal("Jeton refusé par Telegram (il a peut-être été régénéré chez @BotFather).")
            if code == 409:
                raise Fatal("Ce bot est déjà utilisé par un autre programme. Arrête-le, ou crée un autre bot.")
            raise TelegramError(f"Telegram : {str(j.get('description', code))[:160]}")
        raise TelegramError("Telegram limite les envois, réessaie dans un instant.")

    async def _file(self, file_id: str) -> bytes:
        info = await self._api("getFile", {"file_id": file_id})
        if int(info.get("file_size") or 0) > MAX_FILE:
            raise TelegramError("Fichier trop lourd (15 Mo au plus).")
        try:
            r = await self._client.get(f"{API}/file/bot{self._token()}/{info['file_path']}", timeout=60)
        except httpx.HTTPError as e:
            raise TelegramError(f"Téléchargement impossible ({type(e).__name__}).") from None
        if r.status_code != 200 or len(r.content) > MAX_FILE:
            raise TelegramError("Téléchargement impossible.")
        return r.content

    async def test(self) -> dict:
        self.me = await self._api("getMe")
        return {"ok": True, "username": self.me.get("username", "")}

    async def send(self, chat: int, text: str) -> None:
        for part in split_text(text) or ["…"]:
            try:
                await self._api("sendMessage", {"chat_id": chat, "text": to_html(part), "parse_mode": "HTML"})
            except Fatal:
                raise
            except TelegramError:   # mise en forme refusée : le texte brut passe toujours
                await self._api("sendMessage", {"chat_id": chat, "text": part})

    async def notify(self, text: str, kind: str = "") -> bool:
        """Rappel arrivé à échéance ou tâche finie : prévient tous les téléphones reliés. Vrai si au moins un l'a reçu."""
        cfg, sent = self._load(), False
        if not self.running() or self.state != "en ligne" or (kind and not cfg.get(f"notify_{kind}", True)):
            return False
        for a in cfg["allowed"]:
            try:
                await self.send(int(a["id"]), text)
                sent = True
            except TelegramError as e:
                self._note(f"Notification non envoyée : {e}")
        return sent

    # ---------- marche / arrêt ----------
    def start(self) -> dict:
        d = self._load()
        if not d["enabled"]:
            raise TelegramError("Active d'abord la page Telegram (Réglages → Pages du menu).")
        if self.offline():
            raise TelegramError("Le mode hors ligne est activé : NoctysAI n'ouvre aucune connexion.")
        if not self._token():
            raise TelegramError("Colle d'abord le jeton de ton bot.")
        if self.running():
            return self.status()
        self.error, self.state = "", "connexion…"
        if not d["allowed"]:
            self.new_code()
        self.task = asyncio.create_task(self._run())
        return self.status()

    async def stop(self) -> dict:
        tasks = [t for t in [*self.jobs.values(), self.task] if t]
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        self.jobs, self.task, self.state = {}, None, "arrêté"
        if self._client:
            await self._client.aclose()
            self._client = None
        return self.status()

    async def _run(self) -> None:
        wait = 2.0
        while True:
            try:
                if self.offline():
                    raise Fatal("Mode hors ligne activé : le bot s'est arrêté.")
                if self.state != "en ligne":
                    await self.test()
                    await self._api("deleteWebhook")
                    self.state, self.error = "en ligne", ""
                    self._note(f"En ligne : @{self.me.get('username', '')}.")
                ups = await self._api("getUpdates", {"offset": self._offset, "timeout": 25, "allowed_updates": ["message"]}, 40)
                wait = 2.0
                for u in ups:
                    self._offset = max(self._offset, int(u["update_id"]) + 1)
                    if u.get("message"):
                        await self._dispatch(u["message"])
            except Fatal as e:
                self.state, self.error = "erreur", str(e)
                self._note(f"Arrêt : {e}")
                return
            except TelegramError as e:
                self.state = "reconnexion…"
                self._note(f"{e} Nouvel essai dans {int(wait)} s.")
                await asyncio.sleep(wait)
                wait = min(60.0, wait * 2)
            except asyncio.CancelledError:
                raise
            except Exception as e:     # un message mal formé ne doit jamais arrêter le bot
                self._note(f"Message ignoré ({type(e).__name__}).")
                await asyncio.sleep(1)

    # ---------- messages ----------
    async def _dispatch(self, m: dict) -> None:
        chat = m.get("chat") or {}
        if chat.get("type") != "private" or (m.get("from") or {}).get("is_bot"):
            return
        cid, cfg = int(chat["id"]), self._load()
        text = (m.get("text") or m.get("caption") or "").strip()
        if not any(int(a["id"]) == cid for a in cfg["allowed"]):
            return await self._pair(cid, chat, text)
        if text.startswith("/") and await self._command(cid, text, cfg):
            return
        old = self.jobs.get(cid)
        if old and not old.done():
            return await self.send(cid, "Je réponds encore au message d'avant. /stop pour l'arrêter.")
        self.jobs[cid] = asyncio.create_task(self._answer(cid, m, text, cfg))

    async def _pair(self, cid: int, chat: dict, text: str) -> None:
        tries = self._tries.get(cid, 0)
        if tries >= MAX_TRIES:
            return
        code = re.sub(r"\D", "", text)
        valid = self._code and time.time() < self._code_until
        if valid and len(code) == 6 and secrets.compare_digest(code, self._code):
            d = self._load()
            name = (chat.get("first_name") or chat.get("username") or "Téléphone")[:40]
            d["allowed"].append({"id": cid, "name": name})
            self._save(d)
            self._code, self._code_until = "", 0.0
            self._note(f"{name} est relié.")
            if self.audit:
                self.audit("telegram_pair", f"{name} relié")
            return await self.send(cid, f"C'est bon {name}, tu es relié à ton PC.\n\n{HELP}")
        if len(code) == 6:
            self._tries[cid] = tries + 1
        elif cid in self._tries:
            return                      # un inconnu ne reçoit qu'un seul message d'accueil
        else:
            self._tries[cid] = 0
        await self.send(cid, "Ce bot est privé. Envoie le code à 6 chiffres affiché dans NoctysAI → Telegram.")

    async def _command(self, cid: int, text: str, cfg: dict) -> bool:
        cmd, _, arg = text.partition(" ")
        cmd, arg = cmd.split("@")[0].lower(), arg.strip()
        if cmd in ("/start", "/aide", "/help"):
            await self.send(cid, HELP + ("\n\nTon PC :\n" + PC_HELP if cfg["remote"] and self.remote else ""))
        elif cmd == "/pc" or cmd[1:] in PC_CMDS:
            if not cfg["remote"] or not self.remote:
                await self.send(cid, "Commander le PC depuis Telegram est désactivé. Active-le dans NoctysAI, page Telegram.")
            else:
                await self.send(cid, PC_HELP if cmd == "/pc" else await asyncio.to_thread(self.remote, cmd[1:], arg))
        elif cmd in ("/nouveau", "/new"):
            self._cancel(cid)
            self.history.pop(cid, None)
            await self.send(cid, "Discussion oubliée, on repart de zéro.")
        elif cmd == "/stop":
            await self.send(cid, "Arrêté." if self._cancel(cid) else "Rien en cours.")
        elif cmd == "/etat":
            await self.send(cid, await asyncio.to_thread(self.stats) if self.stats else "Indisponible.")
        elif cmd == "/delier":
            self.set_config({"remove": cid})
            self.history.pop(cid, None)
            self._note("Un téléphone s'est délié.")
            await self.send(cid, "Téléphone retiré. Pour revenir, il faudra un nouveau code.")
        elif cmd == "/rappel":
            when, sep, what = arg.partition(" : ")
            if not sep or not self.remind:
                await self.send(cid, "Écris par exemple : /rappel demain 18h : sortir les poubelles")
            else:
                await self.send(cid, str(self.remind(what.strip()[:300], when.strip())))
        elif cmd == "/modele":
            await self._models(cid, arg, cfg)
        else:
            return False
        return True

    def _cancel(self, cid: int) -> bool:
        t = self.jobs.pop(cid, None)
        if t and not t.done():
            t.cancel()
            return True
        return False

    async def _models(self, cid: int, arg: str, cfg: dict) -> None:
        try:
            names = sorted(x["name"] for x in await self.llm.list_models() if not re.search(r"embed|bge|minilm", x["name"], re.I))
        except Exception:
            return await self.send(cid, "Ollama ne répond pas.")
        if arg.isdigit() and 0 <= int(arg) <= len(names):
            pick = names[int(arg) - 1] if int(arg) else ""
            self.set_config({"model": pick})
            return await self.send(cid, f"Modèle : {pick or 'celui de NoctysAI'}.")
        cur = cfg["model"]
        rows = [f"{'▶ ' if not cur else ''}0. Celui de NoctysAI"] + [f"{'▶ ' if n == cur else ''}{i}. {n}" for i, n in enumerate(names, 1)]
        await self.send(cid, "\n".join(rows) + "\n\n/modele 2 pour choisir le numéro 2.")

    def _system(self, cfg: dict) -> str:
        base = self.system_prompt() if self.system_prompt else ""
        return (base + "\n\nTu discutes sur Telegram avec ton utilisateur, qui t'écrit de son téléphone. Réponds de façon naturelle et "
                "plutôt courte, sauf s'il demande du détail. Ici tu peux seulement discuter : tu n'as aucun outil et tu ne peux "
                "rien faire sur son PC. Ne prétends jamais avoir fait une action. "
                + (f"Ta personnalité : {cfg['persona']}" if cfg["persona"] else "")).strip()

    async def _answer(self, cid: int, m: dict, text: str, cfg: dict) -> None:
        typing = asyncio.create_task(self._typing(cid))
        try:
            image = None
            voice = m.get("voice") or m.get("audio")
            if voice:
                if not cfg["voice"] or not self.transcribe:
                    return await self.send(cid, "Les messages vocaux sont désactivés dans NoctysAI.")
                r = await asyncio.to_thread(self.transcribe, await self._file(voice["file_id"]), ".ogg" if m.get("voice") else ".mp3")
                if r.get("error") or not r.get("text"):
                    return await self.send(cid, r.get("error") or "Je n'ai rien entendu dans ce message.")
                text = r["text"]
                await self.send(cid, f"🎙 « {text} »")
            elif m.get("photo"):
                if not cfg["photos"]:
                    return await self.send(cid, "Les photos sont désactivées dans NoctysAI.")
                image = await self._file(m["photo"][-1]["file_id"])
                text = text or "Décris cette image."
            if not text:
                return await self.send(cid, "Je lis le texte, les photos et les messages vocaux.")
            hist = self.history.get(cid)
            if hist is None or hist.maxlen != cfg["memory"]:
                hist = self.history[cid] = deque(hist or [], maxlen=cfg["memory"])
            if image:
                past = "\n".join(f"{'Lui' if h['role'] == 'user' else 'Toi'} : {h['content'][:400]}" for h in list(hist)[-6:])
                prompt = self._system(cfg) + (f"\n\nDébut de la discussion :\n{past}" if past else "") + f"\n\nIl t'envoie une photo avec ce message : {text}"
                reply = await self.llm.chat_with_images(prompt, [base64.b64encode(image).decode()])
            else:
                reply = await self.llm.chat([{"role": "system", "content": self._system(cfg)}, *hist,
                                             {"role": "user", "content": text[:12000]}], model=cfg["model"] or None, think=False)
            reply = re.sub(r"(?s)<think>.*?</think>", "", reply or "").strip()
            hist.append({"role": "user", "content": ("[photo] " if image else "") + text[:4000]})
            hist.append({"role": "assistant", "content": reply[:4000]})
            await self.send(cid, reply)
            self._note(f"Réponse envoyée ({len(reply)} caractères).")   # jamais le contenu : la discussion reste privée
            if self.audit:
                self.audit("telegram_reply", f"{len(reply)} caractères")
        except asyncio.CancelledError:
            raise
        except Exception as e:
            why = str(e) if isinstance(e, TelegramError) else f"le modèle n'a pas répondu ({type(e).__name__})"
            self._note(f"Réponse impossible : {why}")
            try:
                await self.send(cid, f"Je n'ai pas pu répondre : {why}")
            except Exception:
                pass
        finally:
            typing.cancel()

    async def _typing(self, cid: int) -> None:
        try:
            while True:
                await self._api("sendChatAction", {"chat_id": cid, "action": "typing"})
                await asyncio.sleep(4.5)
        except TelegramError:
            pass
