"""
Profils du navigateur de l'IA (comme les profils de Chrome) : chaque profil a ses propres cookies et connexions,
par exemple « Perso » avec ton compte Google perso, « Travail » avec le compte du bureau, « Projets » pour l'IA.

- Chaque profil = un dossier Chromium séparé dans la VM (/root/.chromium-profiles/<id>) : une fois connecté
  (Google, GitHub…), il le reste.
- Chaque profil peut avoir un compte Google principal et d'autres comptes du coffre (Comptes), et des sites préférés.
- Géré automatiquement : quand l'IA ouvre un site ou tape les identifiants d'un compte, elle passe toute seule sur
  le profil qui va avec (celui du compte, ou celui qui a ce site) ; sinon elle reste sur le profil courant.
"""
from __future__ import annotations

import json
import re
import threading
import time
import uuid
from pathlib import Path

try:
    from .accounts import domain_of
except Exception:   # tests
    from urllib.parse import urlparse

    def domain_of(url: str) -> str:
        if "://" not in (url or ""):
            url = "https://" + (url or "")
        h = (urlparse(url).hostname or "").lower()
        return h[4:] if h.startswith("www.") else h

COLORS = ["#7c6cff", "#22c3a6", "#ff8a4c", "#ef5da8", "#3fa7ff", "#f4c542", "#8bd450", "#b07cff"]
GOOGLE_DOMAINS = ("google.com", "gmail.com", "youtube.com", "googleusercontent.com")


def _site_match(domain: str, sites: list[str]) -> bool:
    d = (domain or "").lower()
    for s in sites or []:
        s = domain_of(s) or s.lower().strip()
        if s and (d == s or d.endswith("." + s)):
            return True
    return False


class BrowserProfiles:
    def __init__(self, path: Path, vault=None):
        self.path = Path(path)
        self.vault = vault
        self._lock = threading.Lock()

    # ---------- stockage ----------
    def _load(self) -> dict:
        try:
            d = json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            d = {}
        if not d.get("profiles"):
            d = {"profiles": [{"id": "principal", "name": "Principal", "emoji": "🌐", "color": COLORS[0], "google": "",
                               "accounts": [], "sites": [], "notes": "", "created": time.time()}], "current": "principal", "auto": True}
        d.setdefault("auto", True)
        if d.get("current") not in {p["id"] for p in d["profiles"]}:
            d["current"] = d["profiles"][0]["id"]
        return d

    def _save(self, d: dict):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")

    def data(self) -> dict:
        d = self._load()
        accounts = {a["id"]: a for a in (self.vault.public_list() if self.vault else [])}
        for p in d["profiles"]:
            p["accounts_info"] = [{"id": a, "label": accounts[a].get("label") or accounts[a].get("service", ""),
                                   "user": accounts[a].get("email") or accounts[a].get("username", "")} for a in p.get("accounts", []) if a in accounts]
            g = accounts.get(p.get("google", ""))
            p["google_info"] = {"id": g["id"], "email": g.get("email") or g.get("username", ""), "label": g.get("label") or g.get("service", "")} if g else None
            p["dir"] = "/root/.chromium-agent" if p["id"] == "principal" else f"/root/.chromium-profiles/{p['id']}"
        return d

    def get(self, pid: str) -> dict | None:
        return next((p for p in self._load()["profiles"] if p["id"] == pid), None)

    def current(self) -> dict:
        d = self._load()
        return next(p for p in d["profiles"] if p["id"] == d["current"])

    def set_current(self, pid: str) -> bool:
        with self._lock:
            d = self._load()
            if not any(p["id"] == pid for p in d["profiles"]):
                return False
            d["current"] = pid
            self._save(d)
            return True

    def upsert(self, pid: str = "", **kw) -> dict:
        with self._lock:
            d = self._load()
            p = next((x for x in d["profiles"] if pid and x["id"] == pid), None)
            if p is None:
                name = str(kw.get("name") or "").strip()[:40]
                if not name:
                    return {"ok": False, "result": "Donne un nom au profil (ex. « Perso », « Travail »)."}
                base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "profil"
                nid, n = base, 2
                while any(x["id"] == nid for x in d["profiles"]):
                    nid, n = f"{base}-{n}", n + 1
                p = {"id": nid, "name": name, "emoji": "🌐", "color": COLORS[len(d["profiles"]) % len(COLORS)], "google": "",
                     "accounts": [], "sites": [], "notes": "", "created": time.time()}
                d["profiles"].append(p)
            for k in ("name", "emoji", "color", "notes", "google"):
                if kw.get(k) is not None:
                    p[k] = str(kw[k])[:300 if k == "notes" else 60]
            if kw.get("accounts") is not None:
                p["accounts"] = [str(a) for a in kw["accounts"]][:40]
            if kw.get("sites") is not None:
                s = kw["sites"] if isinstance(kw["sites"], list) else re.split(r"[,;\s]+", str(kw["sites"]))
                p["sites"] = [domain_of(x) or x for x in s if x.strip()][:40]
            if p.get("google") and p["google"] not in p["accounts"]:
                p["accounts"].append(p["google"])
            # un compte n'appartient qu'à un profil
            for other in d["profiles"]:
                if other is not p:
                    other["accounts"] = [a for a in other.get("accounts", []) if a not in p["accounts"]]
                    if other.get("google") in p["accounts"]:
                        other["google"] = ""
            if kw.get("auto") is not None:
                d["auto"] = bool(kw["auto"])
            self._save(d)
            return {"ok": True, "id": p["id"], "result": f"Profil « {p['name']} » enregistré."}

    def delete(self, pid: str) -> dict:
        with self._lock:
            d = self._load()
            if len(d["profiles"]) <= 1:
                return {"ok": False, "result": "Il faut garder au moins un profil."}
            d["profiles"] = [p for p in d["profiles"] if p["id"] != pid]
            self._save(d)
            return {"ok": True, "result": "Profil supprimé (ses cookies restent dans la VM tant qu'elle n'est pas remise à neuf)."}

    def set_auto(self, on: bool):
        with self._lock:
            d = self._load(); d["auto"] = bool(on); self._save(d)

    # ---------- choix automatique ----------
    def for_account(self, account_id: str) -> dict | None:
        return next((p for p in self._load()["profiles"] if account_id in p.get("accounts", []) or p.get("google") == account_id), None)

    def for_url(self, url: str) -> dict | None:
        """Le profil qui va avec ce site : sites préférés du profil, puis domaines de ses comptes, puis Google."""
        dom = domain_of(url)
        if not dom:
            return None
        d = self._load()
        for p in d["profiles"]:
            if _site_match(dom, p.get("sites", [])):
                return p
        if self.vault:
            accts = {a["id"]: a for a in self.vault.public_list()}
            for p in d["profiles"]:
                for aid in p.get("accounts", []):
                    a = accts.get(aid) or {}
                    sites = list(a.get("domains") or []) + ([a["url"]] if a.get("url") else [])
                    if _site_match(dom, sites):
                        return p
        if any(dom == g or dom.endswith("." + g) for g in GOOGLE_DOMAINS):
            cur = self.current()
            if cur.get("google"):
                return cur
            return next((p for p in d["profiles"] if p.get("google")), None)
        return None

    def choose(self, url: str = "", account: str = "", explicit: str = "") -> tuple[dict, str]:
        """Profil à utiliser et pourquoi. explicit > compte > site > profil courant."""
        d = self._load()
        if explicit:
            key = explicit.lower().strip()
            p = next((x for x in d["profiles"] if key in (x["id"], x["name"].lower())), None)
            if p:
                return p, "demandé"
        if d.get("auto", True):
            if account:
                p = self.for_account(account)
                if p:
                    return p, "compte"
            if url:
                p = self.for_url(url)
                if p:
                    return p, "site"
        return self.current(), "courant"

    def describe(self) -> str:
        d = self.data()
        lines = []
        for p in d["profiles"]:
            g = p["google_info"]
            lines.append(f"- {p['emoji']} {p['name']} (id {p['id']}){' ← actif' if p['id'] == d['current'] else ''}"
                         f"{' · Google : ' + g['email'] if g else ''}"
                         f"{' · comptes : ' + ', '.join(a['label'] for a in p['accounts_info']) if p['accounts_info'] else ''}"
                         f"{' · sites : ' + ', '.join(p['sites']) if p.get('sites') else ''}")
        return ("Profils du navigateur (choix automatique " + ("activé" if d.get("auto", True) else "désactivé") + ") :\n" + "\n".join(lines))
