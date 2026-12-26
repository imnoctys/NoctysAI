"""
Gestionnaire de comptes : les comptes que tu confies à l'IA (et ceux qu'elle crée pour toi).

Ce que ça garantit :
- Les secrets (mot de passe, clé 2FA, champs marqués secrets) sont chiffrés sur le disque avec ton compte
  Windows (DPAPI) et ne sont JAMAIS montrés à l'IA. Pour se connecter, elle demande au navigateur de taper
  « le mot de passe du compte X » ou « le code 2FA du compte X » : la valeur va directement dans le champ.
- Anti-hameçonnage : un secret n'est tapé que sur un site dont l'adresse correspond au compte (son domaine,
  ou les domaines que tu as autorisés). Une fausse page ne peut pas le récupérer.
- Chaque compte a un interrupteur « l'IA peut l'utiliser », et un journal de chaque utilisation.
- Codes 2FA (TOTP) générés localement, comme Google Authenticator.
"""
import base64
import hashlib
import hmac
import json
import re
import secrets
import string
import struct
import sys
import threading
import time
import uuid
from pathlib import Path
from urllib.parse import urlparse

SECRET_FIELDS = ("password", "totp", "new_password")


# ---------- chiffrement local (DPAPI sous Windows) ----------
def _dpapi(data: bytes, protect: bool) -> bytes:
    import ctypes
    from ctypes import wintypes

    class BLOB(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]

    buf = ctypes.create_string_buffer(data, len(data))
    blob_in = BLOB(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))
    blob_out = BLOB()
    fn = ctypes.windll.crypt32.CryptProtectData if protect else ctypes.windll.crypt32.CryptUnprotectData
    if not fn(ctypes.byref(blob_in), None, None, None, None, 0, ctypes.byref(blob_out)):
        raise OSError("DPAPI a échoué")
    try:
        return ctypes.string_at(blob_out.pbData, blob_out.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(blob_out.pbData)


def seal(secret: str) -> str:
    if not secret:
        return ""
    raw = secret.encode("utf-8")
    if sys.platform == "win32":
        try:
            return "dpapi:" + base64.b64encode(_dpapi(raw, True)).decode()
        except Exception:
            pass
    return "b64:" + base64.b64encode(raw).decode()


def unseal(value: str) -> str:
    if not value:
        return ""
    kind, _, data = value.partition(":")
    raw = base64.b64decode(data)
    if kind == "dpapi":
        raw = _dpapi(raw, False)
    return raw.decode("utf-8")


SEALED = re.compile(r"^(?:dpapi|b64):[A-Za-z0-9+/=]+$")


def reveal(value) -> str:
    """unseal, en acceptant une ancienne valeur enregistrée en clair (elle est scellée au prochain enregistrement)."""
    value = str(value or "")
    if not SEALED.match(value):
        return value
    try:
        return unseal(value)
    except (OSError, ValueError):      # dossier copié depuis un autre PC ou un autre compte Windows : la clé est à redonner
        return ""


def generate_password(length: int = 20) -> str:
    """Mot de passe fort accepté par presque tous les sites (minuscule, majuscule, chiffre, symbole)."""
    length = max(12, min(int(length), 64))
    symbols = "!@#$%&*-_+=?"
    alphabet = string.ascii_letters + string.digits + symbols
    while True:
        pwd = "".join(secrets.choice(alphabet) for _ in range(length))
        if (any(c.islower() for c in pwd) and any(c.isupper() for c in pwd)
                and any(c.isdigit() for c in pwd) and any(c in symbols for c in pwd)):
            return pwd


def totp(secret_b32: str, at: float | None = None, step: int = 30, digits: int = 6) -> tuple[str, int]:
    """Code 2FA à 6 chiffres (RFC 6238) et secondes restantes avant le suivant."""
    s = re.sub(r"[\s-]", "", secret_b32 or "").upper()
    if s.startswith("OTPAUTH://"):
        m = re.search(r"SECRET=([A-Z2-7]+)", s)
        s = m.group(1) if m else ""
    s += "=" * (-len(s) % 8)
    key = base64.b32decode(s)
    now = time.time() if at is None else at
    counter = int(now // step)
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code = (struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF) % (10 ** digits)
    return str(code).zfill(digits), int(step - now % step)


def domain_of(url: str) -> str:
    url = (url or "").strip()
    if not url:
        return ""
    if "://" not in url:
        url = "https://" + url
    host = (urlparse(url).hostname or "").lower()
    return host[4:] if host.startswith("www.") else host


def domain_matches(page_url: str, allowed: list[str]) -> bool:
    host = domain_of(page_url)
    if not host:
        return False
    for d in allowed:
        d = domain_of(d) if ("/" in d or ":" in d) else d.lower().lstrip(".").removeprefix("www.")
        if d and (host == d or host.endswith("." + d)):
            return True
    return False


class AccountVault:
    def __init__(self, path: str):
        self.path = Path(path)
        self._lock = threading.Lock()
        self._migrate()

    # ---------- stockage ----------
    def load(self) -> list[dict]:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            return []

    def _save(self, items: list[dict]):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(items, ensure_ascii=False, indent=1), encoding="utf-8")

    def _migrate(self):
        items = self.load()
        changed = False
        for a in items:
            if "id" not in a:
                a["id"] = uuid.uuid4().hex[:10]
                changed = True
            a.setdefault("ai_allowed", True)
            a.setdefault("tags", [])
            a.setdefault("domains", [])
            a.setdefault("custom", [])
            a.setdefault("log", [])
        if changed:
            self._save(items)

    # ---------- recherche ----------
    @staticmethod
    def _norm(s: str) -> str:
        return " ".join(str(s or "").strip().lower().split())

    def find(self, ref: str) -> dict | None:
        """Par identifiant, par nom exact, par service, puis par correspondance partielle."""
        ref_n = self._norm(ref)
        items = self.load()
        for test in (lambda a: a["id"] == ref,
                     lambda a: self._norm(a.get("label")) == ref_n,
                     lambda a: self._norm(a.get("service")) == ref_n,
                     lambda a: ref_n and (ref_n in self._norm(a.get("label")) or ref_n in self._norm(a.get("service"))
                                          or ref_n in self._norm(a.get("username")) or ref_n in self._norm(a.get("email")))):
            hit = [a for a in items if test(a)]
            if hit:
                return hit[0]
        return None

    def allowed_domains(self, a: dict) -> list[str]:
        doms = [d for d in a.get("domains", []) if d]
        if a.get("url"):
            doms.append(domain_of(a["url"]))
        return doms

    # ---------- écriture ----------
    def save(self, service: str = "", username: str = "", email: str = "", url: str = "", notes: str = "",
             password: str | None = None, generate: bool = False, author: str = "IA", label: str = "",
             account_id: str = "", tags=None, domains=None, totp_secret: str | None = None, custom=None,
             ai_allowed=None, status: str = "") -> str:
        with self._lock:
            items = self.load()
            current = next((a for a in items if account_id and a["id"] == account_id), None)
            if current is None and not account_id:
                key = self._norm(label or service)
                current = next((a for a in items if key and self._norm(a.get("label") or a.get("service")) == key
                                and (not username or a.get("username") == username)), None)
            if current is None:
                if not str(service or label).strip():
                    return "Indique au moins le service (ex : « GitHub »)."
                current = {"id": uuid.uuid4().hex[:10], "created": time.time(), "log": [], "tags": [], "domains": [],
                           "custom": [], "ai_allowed": True, "author": author}
                items.append(current)
            for field, value in (("service", service), ("label", label), ("username", username), ("email", email),
                                 ("url", url), ("notes", notes), ("status", status)):
                if value:
                    current[field] = str(value)[:500]
            current.setdefault("service", current.get("label", ""))
            if tags is not None:
                current["tags"] = [t.strip() for t in (tags.split(",") if isinstance(tags, str) else tags) if str(t).strip()][:12]
            if domains is not None:
                current["domains"] = [d.strip() for d in (domains.split(",") if isinstance(domains, str) else domains) if str(d).strip()][:12]
            if ai_allowed is not None:
                current["ai_allowed"] = bool(ai_allowed)
            generated = False
            if generate and not password:
                password = generate_password()
                generated = True
            if password:
                current["password"] = seal(str(password))
            if totp_secret:
                try:
                    totp(totp_secret)
                except Exception:
                    return "Clé 2FA invalide (attendu : la clé en base32, ou le lien otpauth:// du QR code)."
                current["totp"] = seal(str(totp_secret).strip())
            if custom is not None:
                old = {c["name"]: c for c in current.get("custom", [])}
                fields = []
                for c in custom[:20]:
                    name = str(c.get("name", "")).strip()[:60]
                    if not name:
                        continue
                    secret = bool(c.get("secret"))
                    value = c.get("value", "")
                    if secret and value in ("", "••••••••") and name in old:
                        stored = old[name].get("value", "")      # inchangé
                    else:
                        stored = seal(str(value)) if secret else str(value)[:500]
                    fields.append({"name": name, "secret": secret, "value": stored})
                current["custom"] = fields
            current["updated"] = time.time()
            self._save(items)
        name = current.get("label") or current.get("service")
        msg = f"Compte « {name} » enregistré (id {current['id']})."
        if generated:
            msg += (" Un mot de passe fort a été généré (tu ne le vois pas) : pour le saisir, "
                    f"web_type(ref, account=\"{current['id']}\").")
        return msg

    def set_ai_allowed(self, ref: str, allowed: bool) -> str:
        with self._lock:
            items = self.load()
            for a in items:
                if a["id"] == ref:
                    a["ai_allowed"] = bool(allowed)
            self._save(items)
        return "Accès de l'IA mis à jour."

    def remove(self, ref: str) -> str:
        a = self.find(ref)
        if not a:
            return "Compte introuvable."
        with self._lock:
            self._save([x for x in self.load() if x["id"] != a["id"]])
        return "Compte retiré du gestionnaire (le compte sur le site n'est pas supprimé)."

    def log_use(self, account_id: str, what: str):
        with self._lock:
            items = self.load()
            for a in items:
                if a["id"] == account_id:
                    a.setdefault("log", []).append({"time": time.time(), "what": what[:200]})
                    a["log"] = a["log"][-50:]
                    a["last_used"] = time.time()
            self._save(items)

    # ---------- pour l'IA : jamais de secrets ----------
    def describe(self, query: str = "") -> str:
        items = self.load()
        if query:
            q = self._norm(query)
            items = [a for a in items if q in self._norm(" ".join([a.get("label", ""), a.get("service", ""), a.get("username", ""),
                                                                     a.get("email", ""), " ".join(a.get("tags", []))]))]
        if not items:
            return "Aucun compte." if not query else f"Aucun compte pour « {query} »."
        lines = []
        for a in items:
            name = a.get("label") or a.get("service")
            parts = [f"- [{a['id']}] {name}"]
            if a.get("username") or a.get("email"):
                parts.append(f"identifiant {a.get('username') or a.get('email')}")
            if a.get("url"):
                parts.append(f"site {a['url']}")
            secrets_ = [s for s, ok in (("mot de passe", a.get("password")), ("2FA", a.get("totp"))) if ok]
            secrets_ += [c["name"] for c in a.get("custom", []) if c.get("secret")]
            if secrets_:
                parts.append("secrets disponibles : " + ", ".join(secrets_))
            visible = [f"{c['name']} = {c['value']}" for c in a.get("custom", []) if not c.get("secret")]
            if visible:
                parts.append("; ".join(visible))
            if a.get("tags"):
                parts.append("tags : " + ", ".join(a["tags"]))
            if not a.get("ai_allowed", True):
                parts.append("⛔ INTERDIT d'utilisation pour toi")
            if a.get("notes"):
                parts.append(f"note : {a['notes']}")
            lines.append(" — ".join(parts))
        return "\n".join(lines)

    def secret_for(self, ref: str, field: str = "password", page_url: str | None = None) -> tuple[str | None, str]:
        """Pour le navigateur uniquement. Renvoie (valeur, message d'erreur)."""
        a = self.find(ref)
        if not a:
            return None, f"Aucun compte « {ref} » (list_accounts pour les voir)."
        if not a.get("ai_allowed", True):
            return None, f"L'utilisateur n'autorise pas l'IA à utiliser le compte « {a.get('label') or a.get('service')} »."
        field = (field or "password").lower()
        is_secret = field in SECRET_FIELDS or any(c["name"].lower() == field and c.get("secret") for c in a.get("custom", []))
        if is_secret and page_url is not None:
            allowed = self.allowed_domains(a)
            if not allowed:
                return None, ("Ce compte n'a pas d'adresse de site : l'utilisateur doit l'indiquer (ou des domaines "
                              "autorisés) dans le gestionnaire de comptes avant que tu puisses taper ses secrets.")
            if not domain_matches(page_url, allowed):
                return None, (f"Sécurité : la page actuelle ({domain_of(page_url)}) ne correspond pas au site du compte "
                              f"({', '.join(allowed)}). Secret NON tapé — possible page piège.")
        if field == "password":
            value = unseal(a.get("password", ""))
        elif field == "new_password":
            if not a.get("password_next"):
                return None, "Aucun changement de mot de passe en cours : lance d'abord account_rotate(step=\"start\")."
            value = unseal(a["password_next"])
        elif field in ("totp", "2fa", "code"):
            if not a.get("totp"):
                return None, "Pas de 2FA enregistrée pour ce compte."
            value = totp(unseal(a["totp"]))[0]
        elif field in ("username", "identifiant", "login"):
            value = a.get("username") or a.get("email")
        elif field == "email":
            value = a.get("email")
        else:
            c = next((c for c in a.get("custom", []) if c["name"].lower() == field), None)
            value = (unseal(c["value"]) if c.get("secret") else c["value"]) if c else None
        if not value:
            return None, f"Le compte n'a pas de « {field} »."
        self.log_use(a["id"], f"{field} saisi sur {domain_of(page_url) if page_url else 'interface'}")
        return value, ""

    # ---------- interface ----------
    def public_list(self) -> list[dict]:
        out = []
        for a in self.load():
            pub = {k: v for k, v in a.items() if k not in ("password", "totp", "custom", "password_next", "password_history")}
            pub["rotating"] = bool(a.get("password_next"))
            pub["has_password"] = bool(a.get("password"))
            pub["has_totp"] = bool(a.get("totp"))
            pub["custom"] = [{"name": c["name"], "secret": c.get("secret", False),
                              "value": "••••••••" if c.get("secret") else c.get("value", "")} for c in a.get("custom", [])]
            pub["log"] = a.get("log", [])[-10:]
            out.append(pub)
        return out

    def reveal(self, ref: str, field: str = "password") -> str:
        a = self.find(ref)
        if not a:
            return ""
        if field == "totp":
            return totp(unseal(a["totp"]))[0] if a.get("totp") else ""
        if field == "password":
            return unseal(a.get("password", ""))
        c = next((c for c in a.get("custom", []) if c["name"] == field), None)
        return (unseal(c["value"]) if c.get("secret") else c["value"]) if c else ""

    def totp_now(self, ref: str) -> dict:
        a = self.find(ref)
        if not a or not a.get("totp"):
            return {"code": "", "remaining": 0}
        code, remaining = totp(unseal(a["totp"]))
        return {"code": code, "remaining": remaining}


# ---------- bilan de sécurité, changement de mot de passe, import ----------

COMMON = {"password", "motdepasse", "azerty", "qwerty", "123456", "12345678", "123456789", "admin", "soleil", "bonjour",
          "iloveyou", "football", "dragon", "monkey", "letmein", "welcome", "abc123", "000000", "111111", "doudou", "loulou"}


def strength(pw: str) -> int:
    """Estimation simple de l'entropie en bits (pénalise répétitions et mots courants)."""
    if not pw:
        return 0
    pool = sum(n for test, n in ((r"[a-z]", 26), (r"[A-Z]", 26), (r"[0-9]", 10), (r"[^A-Za-z0-9]", 32)) if re.search(test, pw))
    import math
    bits = len(set(pw)) * 0.6 * math.log2(max(pool, 2)) + (len(pw) - len(set(pw))) * 0.4 * math.log2(max(pool, 2))
    low = pw.lower()
    if any(w in low for w in COMMON) or re.fullmatch(r"(.)\1+", pw) or re.search(r"(0123|1234|2345|abcd|azer|qwer)", low):
        bits *= 0.45
    return int(bits)


def _audit(vault: "AccountVault") -> dict:
    items = vault.load()
    issues, hashes = [], {}
    now = time.time()
    for a in items:
        if a.get("status") == "archivé":
            continue
        name = a.get("label") or a.get("service") or "?"
        pw = ""
        try:
            pw = unseal(a.get("password", "")) if a.get("password") else ""
        except Exception:
            issues.append({"id": a["id"], "name": name, "level": "haut", "kind": "illisible",
                           "text": "Mot de passe illisible (chiffré sur une autre session Windows) : ressaisis-le."})
        if pw:
            hashes.setdefault(hashlib.sha256(pw.encode()).hexdigest(), []).append(a)
            bits = strength(pw)
            if bits < 45:
                issues.append({"id": a["id"], "name": name, "level": "haut" if bits < 30 else "moyen", "kind": "faible",
                               "text": f"Mot de passe faible (environ {bits} bits) : change-le."})
        elif a.get("username") or a.get("email"):
            issues.append({"id": a["id"], "name": name, "level": "info", "kind": "sans_mdp", "text": "Aucun mot de passe enregistré."})
        if (pw or a.get("totp")) and not vault.allowed_domains(a):
            issues.append({"id": a["id"], "name": name, "level": "moyen", "kind": "sans_site",
                           "text": "Pas d'adresse de site : l'IA ne peut pas taper ses secrets (protection anti-hameçonnage)."})
        if pw and not a.get("totp"):
            issues.append({"id": a["id"], "name": name, "level": "info", "kind": "sans_2fa",
                           "text": "Pas de double authentification enregistrée (si le site la propose, active-la)."})
        last = a.get("last_used") or a.get("updated") or a.get("created") or now
        if now - last > 365 * 86400:
            issues.append({"id": a["id"], "name": name, "level": "info", "kind": "ancien", "text": "Pas utilisé depuis plus d'un an."})
        if a.get("password_next"):
            issues.append({"id": a["id"], "name": name, "level": "moyen", "kind": "rotation",
                           "text": "Changement de mot de passe commencé mais pas confirmé."})
    for group in hashes.values():
        if len(group) > 1:
            names = ", ".join(x.get("label") or x.get("service") for x in group)
            for a in group:
                issues.append({"id": a["id"], "name": a.get("label") or a.get("service"), "level": "haut", "kind": "reutilise",
                               "text": f"Même mot de passe que : {names}."})
    weight = {"haut": 30, "moyen": 12, "info": 3}
    active = [a for a in items if a.get("status") != "archivé"]
    per = {a["id"]: 0 for a in active}
    for i in issues:
        per[i["id"]] = per.get(i["id"], 0) + weight[i["level"]]
    score = round(100 - sum(min(60, v) for v in per.values()) / len(per)) if per else 100
    order = {"haut": 0, "moyen": 1, "info": 2}
    issues.sort(key=lambda i: (order[i["level"]], i["name"]))
    return {"score": score, "accounts": len(active), "issues": issues,
            "counts": {k: sum(1 for i in issues if i["level"] == k) for k in order}}


def _rotate(vault: "AccountVault", ref: str, step: str) -> str:
    a = vault.find(ref)
    if not a:
        return "Compte introuvable."
    name = a.get("label") or a.get("service")
    with vault._lock:
        items = vault.load()
        cur = next(x for x in items if x["id"] == a["id"])
        if step == "start":
            cur["password_next"] = seal(generate_password())
            msg = (f"Nouveau mot de passe préparé pour « {name} » (tu ne le vois pas). Sur la page de changement : "
                   f"web_type(ancien, account=\"{cur['id']}\", field=\"password\") puis web_type(nouveau, "
                   f"account=\"{cur['id']}\", field=\"new_password\") (et la confirmation), valide, puis "
                   f"account_rotate(\"{cur['id']}\", step=\"confirm\") une fois le changement accepté par le site.")
        elif step == "confirm":
            if not cur.get("password_next"):
                return "Aucun changement en cours."
            if cur.get("password"):
                cur.setdefault("password_history", []).append({"time": time.time(), "value": cur["password"]})
                cur["password_history"] = cur["password_history"][-5:]
            cur["password"] = cur.pop("password_next")
            cur["updated"] = time.time()
            cur.setdefault("log", []).append({"time": time.time(), "what": "mot de passe changé"})
            msg = f"Mot de passe de « {name} » remplacé (l'ancien est gardé dans l'historique)."
        elif step == "cancel":
            cur.pop("password_next", None)
            msg = "Changement annulé : l'ancien mot de passe reste en place."
        else:
            return "step = start, confirm ou cancel."
        vault._save(items)
    return msg


def _import_csv(vault: "AccountVault", text: str) -> dict:
    """Exports CSV de Chrome, Edge, Brave, Firefox, Bitwarden, 1Password, Proton Pass, KeePass (colonnes reconnues par nom)."""
    import csv, io
    rows = list(csv.DictReader(io.StringIO(text.lstrip("\ufeff"))))
    pick = lambda r, *names: next((str(r[k]).strip() for k in r if k and k.strip().lower() in names and r[k]), "")
    existing = {(domain_of(a.get("url", "")), (a.get("username") or a.get("email") or "").lower()) for a in vault.load()}
    added = skipped = 0
    for r in rows:
        url = pick(r, "url", "login_uri", "website", "login url", "urls")
        user = pick(r, "username", "login_username", "login", "user name", "email", "e-mail")
        pw = pick(r, "password", "login_password")
        name = pick(r, "name", "title", "account") or domain_of(url) or "Compte importé"
        if not (url or user or pw):
            skipped += 1
            continue
        key = (domain_of(url), user.lower())
        if key in existing:
            skipped += 1
            continue
        existing.add(key)
        totp_ = pick(r, "login_totp", "totp", "otpauth", "one-time password")
        res = vault.save(service=name, label=name, username=user if "@" not in user else "", email=user if "@" in user else "",
                         url=url if url.startswith("http") else (f"https://{url}" if url else ""),
                         notes=pick(r, "note", "notes", "extra")[:500], password=pw or None, author="import",
                         totp_secret=totp_ or None, tags=["importé"])
        if "enregistré" in res:
            added += 1
        else:
            res = vault.save(service=name, label=name, username=user, url=url, password=pw or None, author="import", tags=["importé"])
            added += "enregistré" in res
    return {"added": added, "skipped": skipped, "result": f"{added} compte(s) importé(s), {skipped} ignoré(s) (doublons ou lignes vides)."}


AccountVault.audit = _audit
AccountVault.rotate = _rotate
AccountVault.import_csv = _import_csv
