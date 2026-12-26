"""
E-mail complet pour l'IA, sur ton propre compte (IMAP pour lire et ranger, SMTP pour envoyer).
Aucune dépendance externe : imaplib / smtplib / email font partie de Python.

Le compte se règle depuis l'interface (Assistants → E-mail) : adresse + « mot de passe d'application »
(jamais ton vrai mot de passe). Le mot de passe est chiffré avec ta session Windows (comme le coffre de comptes)
dans memory/email.json, et l'IA ne le voit jamais. L'ancienne configuration dans config.yaml marche toujours.

Ce que l'IA peut faire : lister, chercher, lire un message entier (texte + pièces jointes listées),
répondre, répondre à tous, transférer, écrire un brouillon, marquer lu / non lu / important, déplacer,
mettre à la corbeille, lister les dossiers, et un aperçu de la boîte pour trier ou résumer.
"""
from __future__ import annotations

import email
import html
import imaplib
import json
import re
import smtplib
import ssl
import time
from email.header import decode_header
from email.message import EmailMessage
from email.utils import getaddresses, parseaddr, parsedate_to_datetime, make_msgid
from pathlib import Path

try:
    from .accounts import seal, unseal
except Exception:   # tests hors paquet
    def seal(x): return x
    def unseal(x): return x

LOCAL = {"127.0.0.1", "localhost", "::1"}      # Proton Bridge tourne sur ce PC et signe lui-même son certificat
UNSAFE = "Ce serveur ne propose pas de connexion chiffrée : ton mot de passe n'a pas été envoyé."


def _tls(host: str) -> ssl.SSLContext:
    """Certificat du serveur vérifié, comme dans un navigateur (sans contexte, imaplib et smtplib ne vérifient rien)."""
    ctx = ssl.create_default_context()
    if host in LOCAL:
        ctx.check_hostname, ctx.verify_mode = False, ssl.CERT_NONE
        return ctx
    try:
        import certifi
        ctx.load_verify_locations(certifi.where())
    except Exception:  # noqa: BLE001 — les certificats de Windows suffisent presque toujours
        pass
    return ctx


PRESETS = {
    "gmail": {"label": "Gmail", "imap_host": "imap.gmail.com", "imap_port": 993, "smtp_host": "smtp.gmail.com", "smtp_port": 587,
              "help": "Compte Google → Sécurité → Validation en deux étapes → Mots de passe des applications.",
              "help_url": "https://myaccount.google.com/apppasswords", "trash": "[Gmail]/Corbeille", "drafts": "[Gmail]/Brouillons"},
    "outlook": {"label": "Outlook / Hotmail", "imap_host": "outlook.office365.com", "imap_port": 993, "smtp_host": "smtp-mail.outlook.com", "smtp_port": 587,
                "closed": True, "help": "Microsoft refuse les mots de passe d'application pour les adresses Outlook, Hotmail et Live personnelles : cette boîte ne peut pas être reliée. "
                                        "Une autre boîte (Gmail, Yahoo, iCloud, Orange, Free, Proton) marche. Seule une adresse professionnelle dont l'administrateur l'autorise peut passer.",
                "help_url": "https://support.microsoft.com/office/c5d65390-9676-4763-b41f-d7986499a90d"},
    "yahoo": {"label": "Yahoo", "imap_host": "imap.mail.yahoo.com", "imap_port": 993, "smtp_host": "smtp.mail.yahoo.com", "smtp_port": 587,
              "help": "Sécurité du compte → Générer un mot de passe d'application.", "help_url": "https://login.yahoo.com/account/security"},
    "icloud": {"label": "iCloud", "imap_host": "imap.mail.me.com", "imap_port": 993, "smtp_host": "smtp.mail.me.com", "smtp_port": 587,
               "help": "appleid.apple.com → Connexion et sécurité → Mots de passe pour app.", "help_url": "https://appleid.apple.com"},
    "orange": {"label": "Orange", "imap_host": "imap.orange.fr", "imap_port": 993, "smtp_host": "smtp.orange.fr", "smtp_port": 587, "help": "Ton mot de passe Orange Mail."},
    "free": {"label": "Free", "imap_host": "imap.free.fr", "imap_port": 993, "smtp_host": "smtp.free.fr", "smtp_port": 587, "help": "Ton mot de passe Free Mail."},
    "proton": {"label": "Proton (Bridge)", "imap_host": "127.0.0.1", "imap_port": 1143, "smtp_host": "127.0.0.1", "smtp_port": 1025,
               "help": "Lance Proton Mail Bridge et copie le mot de passe qu'il affiche.", "starttls_imap": True},
}


def _dec(value) -> str:
    if value is None:
        return ""
    out = []
    for part, enc in decode_header(str(value)):
        if isinstance(part, bytes):
            try:
                out.append(part.decode(enc or "utf-8", errors="replace"))
            except LookupError:
                out.append(part.decode("utf-8", errors="replace"))
        else:
            out.append(part)
    return "".join(out).strip()


def _html_to_text(h: str) -> str:
    h = re.sub(r"(?is)<(script|style|head)[^>]*>.*?</\1>", " ", h)
    h = re.sub(r"(?i)<br\s*/?>|</p>|</div>|</li>|</tr>|</h\d>", "\n", h)
    h = re.sub(r"(?i)<a [^>]*href=\"([^\"]+)\"[^>]*>(.*?)</a>", r"\2 (\1)", h)
    h = re.sub(r"<[^>]+>", " ", h)
    h = html.unescape(h)
    h = re.sub(r"[ \t\xa0]+", " ", h)
    return re.sub(r"\n\s*\n\s*\n+", "\n\n", h).strip()


def _body(msg) -> tuple[str, list[str]]:
    """Texte lisible du message + noms des pièces jointes."""
    plain, rich, files = "", "", []
    for part in (msg.walk() if msg.is_multipart() else [msg]):
        disp = str(part.get("Content-Disposition") or "")
        name = part.get_filename()
        if name or "attachment" in disp.lower():
            size = len(part.get_payload(decode=True) or b"")
            files.append(f"{_dec(name) or 'pièce jointe'} ({max(1, size // 1024)} Ko)")
            continue
        ctype = part.get_content_type()
        if ctype not in ("text/plain", "text/html"):
            continue
        try:
            txt = (part.get_payload(decode=True) or b"").decode(part.get_content_charset() or "utf-8", errors="replace")
        except LookupError:
            txt = (part.get_payload(decode=True) or b"").decode("utf-8", errors="replace")
        if ctype == "text/plain" and not plain:
            plain = txt
        elif ctype == "text/html" and not rich:
            rich = txt
    text = plain.strip() or _html_to_text(rich)
    return text, files


class EmailTools:
    def __init__(self, config: dict | None, path: str | Path | None = None):
        self.legacy = dict(config or {})
        self.path = Path(path) if path else None
        self.timeout = 25

    # ---------- configuration ----------
    def _cfg(self) -> dict:
        if self.path and self.path.exists():
            try:
                d = json.loads(self.path.read_text(encoding="utf-8"))
                if d.get("address") and d.get("password"):
                    d["app_password"] = unseal(d["password"])
                    return d
            except Exception:
                pass
        return self.legacy

    @property
    def enabled(self) -> bool:
        c = self._cfg()
        return bool(c.get("address") and c.get("app_password"))

    def status(self) -> dict:
        c = self._cfg()
        return {"configured": self.enabled, "address": c.get("address", ""), "provider": c.get("provider", ""),
                "imap_host": c.get("imap_host", ""), "smtp_host": c.get("smtp_host", ""), "signature": c.get("signature", ""),
                "presets": {k: {kk: vv for kk, vv in v.items()} for k, v in PRESETS.items()}}

    def configure(self, address: str, app_password: str = "", provider: str = "", imap_host: str = "", imap_port: int = 993,
                  smtp_host: str = "", smtp_port: int = 587, signature: str = "", test: bool = True) -> dict:
        address = (address or "").strip()
        if "@" not in address:
            return {"ok": False, "result": "Adresse e-mail invalide."}
        old = self._cfg()
        pw = (app_password or "").replace(" ", "") if app_password else old.get("app_password", "")
        if not pw:
            return {"ok": False, "result": "Ajoute le mot de passe d'application."}
        if not provider:
            dom = address.split("@")[-1].lower()
            provider = ("gmail" if "gmail" in dom or "googlemail" in dom else "outlook" if re.search(r"outlook|hotmail|live|msn", dom)
                        else "yahoo" if "yahoo" in dom else "icloud" if re.search(r"icloud|me\.com|mac\.com", dom)
                        else "orange" if "orange" in dom or "wanadoo" in dom else "free" if dom == "free.fr" else "proton" if "proton" in dom else "")
        p = PRESETS.get(provider, {})
        if m := re.fullmatch(r"([^:\s]+):(\d+)", imap_host.strip()):      # « imap.exemple.fr:143 »
            imap_host, imap_port = m[1], int(m[2])
        if m := re.fullmatch(r"([^:\s]+):(\d+)", smtp_host.strip()):
            smtp_host, smtp_port = m[1], int(m[2])
        cfg = {"address": address, "provider": provider, "app_password": pw,
               "imap_host": imap_host or p.get("imap_host", ""), "imap_port": int(imap_port if imap_host else p.get("imap_port", imap_port)),
               "smtp_host": smtp_host or p.get("smtp_host", ""), "smtp_port": int(smtp_port if smtp_host else p.get("smtp_port", smtp_port)),
               "signature": signature or old.get("signature", "")}
        if not cfg["imap_host"] or not cfg["smtp_host"]:
            return {"ok": False, "result": "Fournisseur inconnu : indique les serveurs IMAP et SMTP."}
        if test:
            try:
                conn = self._imap(cfg)
                conn.logout()
            except Exception as e:
                return {"ok": False, "result": p["help"] if p.get("closed") else f"Connexion refusée : {self._why(e)}"}
        if self.path:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            save = {k: v for k, v in cfg.items() if k != "app_password"}
            save["password"] = seal(pw)
            self.path.write_text(json.dumps(save, ensure_ascii=False, indent=2), encoding="utf-8")
        return {"ok": True, "result": f"Boîte {address} connectée. L'IA peut lire, ranger et écrire tes e-mails."}

    def forget(self) -> str:
        if self.path and self.path.exists():
            self.path.unlink()
        return "Boîte e-mail déconnectée."

    @staticmethod
    def _why(e: Exception) -> str:
        t = str(e)
        if "CERTIFICATE_VERIFY_FAILED" in t:
            return "le certificat du serveur n'est pas valable, le mot de passe n'a pas été envoyé. Vérifie le nom du serveur et l'heure du PC ; un antivirus ou un réseau public peut aussi intercepter la connexion."
        if "AUTHENTICATIONFAILED" in t.upper() or "Invalid credentials" in t or "535" in t:
            return "identifiants refusés. Il faut un MOT DE PASSE D'APPLICATION (pas ton mot de passe habituel) et l'IMAP activé."
        return t[:300]

    # ---------- connexions ----------
    def _imap(self, cfg: dict | None = None):
        c = cfg or self._cfg()
        port, host = int(c.get("imap_port", 993)), c["imap_host"]
        if port == 993:
            conn = imaplib.IMAP4_SSL(host, port, ssl_context=_tls(host), timeout=self.timeout)
        else:
            conn = imaplib.IMAP4(host, port, timeout=self.timeout)
            try:
                conn.starttls(_tls(host))
            except ssl.SSLError:
                raise
            except imaplib.IMAP4.error as e:      # pas de STARTTLS : on n'envoie rien en clair, sauf à un programme de ce PC
                if host not in LOCAL:
                    conn.shutdown()
                    raise RuntimeError(UNSAFE) from e
        conn.login(c["address"], c["app_password"])
        return conn

    def _need(self):
        if not self.enabled:
            raise RuntimeError("Boîte e-mail non configurée : Assistants → E-mail (adresse + mot de passe d'application).")

    @staticmethod
    def _q(folder: str) -> str:
        folder = folder or "INBOX"
        return '"' + folder.replace('"', '\\"') + '"' if " " in folder or "[" in folder else folder

    def _folder_by_flag(self, conn, flag: str, fallback: list[str]) -> str:
        try:
            typ, data = conn.list()
            for raw in data or []:
                line = raw.decode(errors="replace")
                if flag.lower() in line.lower():
                    return line.rsplit(' "/" ', 1)[-1].rsplit(' "." ', 1)[-1].strip().strip('"')
            names = [r.decode(errors="replace").rsplit(' ', 1)[-1].strip('"') for r in data or []]
            for f in fallback:
                if f in names:
                    return f
        except Exception:
            pass
        return fallback[0]

    def _run(self, fn):
        try:
            self._need()
            return fn()
        except RuntimeError as e:
            return str(e)
        except Exception as e:
            return f"Erreur e-mail : {self._why(e)}"

    # ---------- lecture ----------
    def list_folders(self) -> str:
        def go():
            conn = self._imap()
            try:
                typ, data = conn.list()
                names = [r.decode(errors="replace").rsplit(' "/" ', 1)[-1].rsplit(' "." ', 1)[-1].strip('"') for r in data or []]
                return "Dossiers : " + ", ".join(names)
            finally:
                conn.logout()
        return self._run(go)

    def _headers(self, conn, uids: list[bytes], with_snippet: bool = True) -> list[dict]:
        out = []
        for uid in uids:
            parts = "(FLAGS BODY.PEEK[HEADER.FIELDS (FROM TO SUBJECT DATE)]" + (" BODY.PEEK[TEXT]<0.600>)" if with_snippet else ")")
            typ, data = conn.uid("fetch", uid, parts)
            if typ != "OK" or not data or not isinstance(data[0], tuple):
                continue
            meta = data[0][0].decode(errors="replace")
            hdr = email.message_from_bytes(data[0][1])
            snippet = ""
            if with_snippet and len(data) > 1 and isinstance(data[1], tuple):
                snippet = data[1][1].decode("utf-8", errors="replace")
                snippet = _html_to_text(snippet) if "<" in snippet else snippet
                snippet = re.sub(r"\s+", " ", re.sub(r"=\r?\n", "", snippet))[:160]
            try:
                when = parsedate_to_datetime(hdr.get("Date")).strftime("%d/%m %H:%M")
            except Exception:
                when = (hdr.get("Date") or "")[:22]
            out.append({"uid": uid.decode(), "from": _dec(hdr.get("From")), "subject": _dec(hdr.get("Subject")) or "(sans objet)",
                        "date": when, "unread": "\\Seen" not in meta, "flagged": "\\Flagged" in meta, "snippet": snippet})
        return out

    def list_emails_data(self, folder: str = "INBOX", limit: int = 15, unread_only: bool = False, query: str = "") -> list[dict]:
        self._need()
        conn = self._imap()
        try:
            conn.select(self._q(folder), readonly=True)
            crit = ["UNSEEN"] if unread_only else ["ALL"]
            if query:
                q = query.replace('"', "")
                m = re.match(r"(?i)^(de|from|objet|subject)\s*:\s*(.+)$", q)
                if m:
                    crit = (["FROM"] if m.group(1).lower() in ("de", "from") else ["SUBJECT"]) + [f'"{m.group(2)}"']
                else:
                    crit = ["TEXT", f'"{q}"']
                if unread_only:
                    crit = ["UNSEEN"] + crit
            try:
                typ, data = conn.uid("search", "CHARSET", "UTF-8", *[c.encode() if isinstance(c, str) else c for c in crit])
            except Exception:
                typ, data = conn.uid("search", None, *crit)
            uids = (data[0].split() if data and data[0] else [])[-max(1, min(int(limit), 50)):]
            return list(reversed(self._headers(conn, uids)))
        finally:
            conn.logout()

    def list_emails(self, folder: str = "INBOX", limit: int = 15, unread_only: bool = False, query: str = "") -> str:
        def go():
            rows = self.list_emails_data(folder, limit, unread_only, query)
            if not rows:
                return f"Aucun e-mail{' non lu' if unread_only else ''}{' pour « ' + query + ' »' if query else ''} dans {folder}."
            return "\n".join(f"[uid {r['uid']}] {'● ' if r['unread'] else ''}{'★ ' if r['flagged'] else ''}{r['date']} · {r['from']} · "
                             f"{r['subject']}\n    {r['snippet']}" for r in rows)
        return self._run(go)

    def read_emails(self, folder: str = "INBOX", limit: int = 10) -> str:   # ancien nom
        return self.list_emails(folder, limit)

    def search_emails(self, query: str, folder: str = "INBOX", limit: int = 15) -> str:
        return self.list_emails(folder, limit, False, query)

    def _fetch(self, conn, uid: str, folder: str):
        conn.select(self._q(folder))
        typ, data = conn.uid("fetch", str(uid).encode(), "(RFC822)")
        if typ != "OK" or not data or not isinstance(data[0], tuple):
            raise RuntimeError(f"Message uid {uid} introuvable dans {folder}.")
        return email.message_from_bytes(data[0][1])

    def read_email(self, uid: str, folder: str = "INBOX", mark_read: bool = True) -> str:
        def go():
            conn = self._imap()
            try:
                msg = self._fetch(conn, uid, folder)
                if not mark_read:
                    conn.uid("store", str(uid).encode(), "-FLAGS", "(\\Seen)")
                text, files = _body(msg)
                head = (f"De : {_dec(msg.get('From'))}\nÀ : {_dec(msg.get('To'))}\n" + (f"Cc : {_dec(msg.get('Cc'))}\n" if msg.get("Cc") else "")
                        + f"Date : {msg.get('Date', '')}\nObjet : {_dec(msg.get('Subject'))}\n")
                if files:
                    head += "Pièces jointes : " + ", ".join(files) + "\n"
                return head + "\n" + (text[:12000] + ("\n[… message tronqué]" if len(text) > 12000 else ""))
            finally:
                conn.logout()
        return self._run(go)

    def inbox_overview(self, limit: int = 25) -> str:
        """Aperçu pour trier : non lus d'abord, avec un extrait. L'IA en tire un résumé et des actions."""
        def go():
            rows = self.list_emails_data("INBOX", limit, False)
            unread = [r for r in rows if r["unread"]]
            lines = [f"{len(unread)} non lu(s) sur les {len(rows)} derniers messages."]
            for r in sorted(rows, key=lambda r: not r["unread"]):
                lines.append(f"[uid {r['uid']}] {'NON LU · ' if r['unread'] else ''}{r['from']} · {r['subject']} — {r['snippet'][:120]}")
            return "\n".join(lines)
        return self._run(go)

    # ---------- écriture ----------
    def _send(self, msg: EmailMessage, rcpts: list[str]) -> None:
        c = self._cfg()
        host, port = c["smtp_host"], int(c.get("smtp_port", 587))
        with (smtplib.SMTP_SSL(host, port, timeout=self.timeout, context=_tls(host)) if port == 465 else smtplib.SMTP(host, port, timeout=self.timeout)) as s:
            s.ehlo()
            if port != 465:
                try:
                    s.starttls(context=_tls(host))
                    s.ehlo()
                except smtplib.SMTPNotSupportedError as e:
                    if host not in LOCAL:
                        raise RuntimeError(UNSAFE) from e
            s.login(c["address"], c["app_password"])
            s.send_message(msg, to_addrs=rcpts)

    def _compose(self, to: str, subject: str, body: str, cc: str = "") -> EmailMessage:
        c = self._cfg()
        msg = EmailMessage()
        flat = lambda x: " ".join(str(x or "").split())      # un retour à la ligne dans un en-tête : refusé par Python, et une façon d'y glisser un destinataire
        msg["From"] = c["address"]
        msg["To"] = flat(to)
        if cc:
            msg["Cc"] = flat(cc)
        msg["Subject"] = flat(subject)
        msg["Message-ID"] = make_msgid()
        sig = c.get("signature", "")
        msg.set_content(body.rstrip() + (f"\n\n-- \n{sig}" if sig else ""))
        return msg

    def outgoing(self, tool: str, args: dict) -> tuple[list[str], str]:
        """Ce qui va partir : les destinataires et le texte, pour que l'utilisateur relise avant l'envoi."""
        self._need()
        orig = None
        if tool != "send_email":
            conn = self._imap()
            try:
                orig = self._fetch(conn, str(args.get("uid") or ""), str(args.get("folder") or "INBOX"))
            finally:
                conn.logout()
        subject = _dec(orig.get("Subject")) if orig else str(args.get("subject") or "")
        if tool == "reply_email":
            more = [orig.get("To", ""), orig.get("Cc", "")] if args.get("reply_all") else []
            to = getaddresses([orig.get("Reply-To") or orig.get("From") or "", *more])
            subject = subject if subject.lower().startswith("re") else "Re: " + subject
        else:
            to = getaddresses([str(args.get("to") or ""), str(args.get("cc") or "")])
        text = str(args.get("body") or args.get("note") or "").strip()
        if tool == "forward_email":
            subject, text = "Fwd: " + subject, (text + "\n\n" if text else "") + f"[Message transféré de {_dec(orig.get('From'))}, avec son texte]"
        rcpts = [a for _, a in to if a]
        return rcpts, f"À : {', '.join(rcpts) or '(personne)'}\nObjet : {' '.join(subject.split())}\n\n{text}"

    def send_email(self, to: str, subject: str, body: str, cc: str = "") -> str:
        def go():
            msg = self._compose(to, subject, body, cc)
            rcpts = [a for _, a in getaddresses([to, cc]) if a]
            if not rcpts:
                return "Destinataire invalide."
            self._send(msg, rcpts)
            return f"E-mail envoyé à {', '.join(rcpts)}."
        return self._run(go)

    def reply_email(self, uid: str, body: str, reply_all: bool = False, folder: str = "INBOX") -> str:
        def go():
            conn = self._imap()
            try:
                orig = self._fetch(conn, uid, folder)
            finally:
                conn.logout()
            me = self._cfg()["address"].lower()
            sender = orig.get("Reply-To") or orig.get("From")
            to = [a for _, a in getaddresses([sender]) if a]
            cc = []
            if reply_all:
                cc = [a for _, a in getaddresses([orig.get("To", ""), orig.get("Cc", "")]) if a and a.lower() != me and a not in to]
            subj = _dec(orig.get("Subject"))
            msg = self._compose(", ".join(to), subj if subj.lower().startswith(("re:", "re :")) else "Re: " + subj, body, ", ".join(cc))
            if orig.get("Message-ID"):
                msg["In-Reply-To"] = orig["Message-ID"]
                msg["References"] = ((orig.get("References") or "") + " " + orig["Message-ID"]).strip()
            quoted, _ = _body(orig)
            msg.set_content(msg.get_content().rstrip() + f"\n\nLe {orig.get('Date', '')}, {_dec(orig.get('From'))} a écrit :\n"
                            + "\n".join("> " + l for l in quoted[:4000].splitlines()))
            self._send(msg, to + cc)
            return f"Réponse envoyée à {', '.join(to + cc)}."
        return self._run(go)

    def forward_email(self, uid: str, to: str, note: str = "", folder: str = "INBOX") -> str:
        def go():
            conn = self._imap()
            try:
                orig = self._fetch(conn, uid, folder)
            finally:
                conn.logout()
            text, files = _body(orig)
            body = (note + "\n\n" if note else "") + "---------- Message transféré ----------\n" + \
                f"De : {_dec(orig.get('From'))}\nDate : {orig.get('Date', '')}\nObjet : {_dec(orig.get('Subject'))}\n\n{text[:8000]}"
            if files:
                body += "\n\n(pièces jointes d'origine non incluses : " + ", ".join(files) + ")"
            msg = self._compose(to, "Fwd: " + _dec(orig.get("Subject")), body)
            self._send(msg, [a for _, a in getaddresses([to]) if a])
            return f"Message transféré à {to}."
        return self._run(go)

    def draft_email(self, to: str, subject: str, body: str) -> str:
        """Brouillon dans la boîte (l'utilisateur relit et envoie lui-même)."""
        def go():
            conn = self._imap()
            try:
                drafts = self._folder_by_flag(conn, "\\Drafts", ["Drafts", "Brouillons", "[Gmail]/Brouillons", "[Gmail]/Drafts", "INBOX.Drafts"])
                msg = self._compose(to, subject, body)
                conn.append(self._q(drafts), "(\\Draft)", imaplib.Time2Internaldate(time.time()), msg.as_bytes())
                return f"Brouillon enregistré dans « {drafts} » : à relire et envoyer depuis ta messagerie."
            finally:
                conn.logout()
        return self._run(go)

    # ---------- rangement ----------
    def mark_email(self, uid: str, read: bool | None = None, flagged: bool | None = None, folder: str = "INBOX") -> str:
        def go():
            conn = self._imap()
            try:
                conn.select(self._q(folder))
                done = []
                if read is not None:
                    conn.uid("store", str(uid).encode(), "+FLAGS" if read else "-FLAGS", "(\\Seen)")
                    done.append("lu" if read else "non lu")
                if flagged is not None:
                    conn.uid("store", str(uid).encode(), "+FLAGS" if flagged else "-FLAGS", "(\\Flagged)")
                    done.append("important" if flagged else "pas important")
                return f"Message {uid} marqué {' et '.join(done) or 'sans changement'}."
            finally:
                conn.logout()
        return self._run(go)

    def move_email(self, uid: str, to_folder: str, folder: str = "INBOX") -> str:
        def go():
            conn = self._imap()
            try:
                conn.select(self._q(folder))
                typ, _ = conn.uid("copy", str(uid).encode(), self._q(to_folder))
                if typ != "OK":
                    return f"Dossier « {to_folder} » introuvable (list_email_folders pour voir les noms exacts)."
                conn.uid("store", str(uid).encode(), "+FLAGS", "(\\Deleted)")
                conn.expunge()
                return f"Message {uid} déplacé dans « {to_folder} »."
            finally:
                conn.logout()
        return self._run(go)

    def delete_email(self, uid: str, folder: str = "INBOX") -> str:
        """Corbeille (récupérable), jamais de suppression définitive."""
        def go():
            conn = self._imap()
            try:
                trash = self._folder_by_flag(conn, "\\Trash", ["Trash", "Corbeille", "[Gmail]/Corbeille", "[Gmail]/Trash", "Deleted Items", "INBOX.Trash"])
            finally:
                conn.logout()
            return self.move_email(uid, trash, folder).replace("déplacé dans", "mis à la corbeille :")
        return self._run(go)
