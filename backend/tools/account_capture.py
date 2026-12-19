"""Ajout de compte par détection : tu te connectes toi-même dans le navigateur de l'IA, l'app repère la connexion et
remplit la fiche du compte toute seule (site, identifiant ou e-mail, mot de passe chiffré, adresse de connexion).

Comme le « Enregistrer le mot de passe ? » d'un navigateur : rien n'est contourné, c'est toi qui tapes. Le mot de passe
ne passe que par le serveur local, il est chiffré tout de suite (DPAPI) et n'est jamais montré à l'IA ni renvoyé à
l'interface. Les codes reçus par SMS / e-mail et les codes 2FA ne sont pas gardés. La session reste ouverte dans le
profil du navigateur où tu t'es connecté.
"""
from __future__ import annotations

import asyncio
import json
import re
import time
import urllib.parse

CAPTURE_JS = r"""
(() => {
  if (window.__noctysCapInstalled) return; window.__noctysCapInstalled = 1;
  const userish = (i) => /^(email|text|tel)$/i.test(i.type || 'text') && i.value && i.offsetParent !== null &&
    (i.type === 'email' || /user|login|mail|ident|account|compte|phone|tel|pseudo/i.test((i.name || '') + ' ' + (i.id || '') + ' ' + (i.autocomplete || '') + ' ' + (i.placeholder || '') + ' ' + (i.getAttribute('aria-label') || '')));
  const pick = (scope) => {
    const root = scope && scope.querySelectorAll ? scope : document;
    let pw = [...root.querySelectorAll('input[type=password]')].filter(i => i.value);
    if (!pw.length && root !== document) pw = [...document.querySelectorAll('input[type=password]')].filter(i => i.value);
    let us = [...root.querySelectorAll('input')].filter(userish);
    if (!us.length && root !== document) us = [...document.querySelectorAll('input')].filter(userish);
    // nouveau mot de passe (inscription / changement) : on garde le dernier champ rempli
    return { pw: pw.length ? pw[pw.length - 1].value : '', user: us.length ? us[us.length - 1].value : '', host: location.hostname, url: location.href.split('#')[0], title: document.title.slice(0, 80),
             signup: pw.length >= 2 || /sign.?up|register|inscri|create/i.test(location.href) };
  };
  let last = 0;
  const send = (scope) => {
    const d = pick(scope);
    if (!d.pw && !d.user) return;
    if (Date.now() - last < 400) return; last = Date.now();
    try { window.__noctysCapture && window.__noctysCapture(JSON.stringify(d)); } catch (_) {}
  };
  document.addEventListener('submit', (e) => send(e.target), true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT') send(e.target.form || document); }, true);
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('button, input[type=submit], [role=button], a[href*="login"], div[jsname]'); if (b) send(b.form || b.closest('form') || document); }, true);
  // si la page change toute seule (connexion par script), on regarde quand même au départ
  window.addEventListener('pagehide', () => send(document), true);
})();
"""

KNOWN = {"google": "Google", "github": "GitHub", "live": "Microsoft", "microsoft": "Microsoft", "microsoftonline": "Microsoft", "discord": "Discord",
         "x": "X (Twitter)", "twitter": "X (Twitter)", "facebook": "Facebook", "instagram": "Instagram", "reddit": "Reddit", "amazon": "Amazon",
         "netflix": "Netflix", "steampowered": "Steam", "epicgames": "Epic Games", "openrouter": "OpenRouter", "groq": "Groq",
         "huggingface": "Hugging Face", "twitch": "Twitch", "spotify": "Spotify", "linkedin": "LinkedIn", "apple": "Apple", "proton": "Proton",
         "gitlab": "GitLab", "cloudflare": "Cloudflare", "vercel": "Vercel", "netlify": "Netlify", "mistral": "Mistral", "cerebras": "Cerebras",
         "sketchfab": "Sketchfab", "elevenlabs": "ElevenLabs", "notion": "Notion", "dropbox": "Dropbox", "paypal": "PayPal", "ebay": "eBay",
         "leboncoin": "leboncoin", "vinted": "Vinted", "orange": "Orange", "free": "Free", "sfr": "SFR", "bouyguestelecom": "Bouygues Telecom"}
LOGIN_URL = re.compile(r"login|log-in|signin|sign-in|sign_in|connexion|connect|auth|challenge|password|identifier|session/new|oauth|sso|verify|2fa|mfa|otp", re.I)
TWO_PART = ("co.uk", "com.au", "co.jp", "com.br", "gouv.fr")


def root_domain(host: str) -> str:
    host = (host or "").lower().strip(".")
    parts = host.split(".")
    if len(parts) >= 3 and ".".join(parts[-2:]) in TWO_PART:
        return ".".join(parts[-3:])
    return ".".join(parts[-2:]) if len(parts) >= 2 else host


def service_name(host: str, title: str = "") -> str:
    base = root_domain(host).split(".")[0]
    if base in KNOWN:
        return KNOWN[base]
    return base[:1].upper() + base[1:] if base else (title or "Site")[:40]


class AccountCapture:
    def __init__(self, browser, vault, profiles=None):
        self.browser = browser          # VMBrowser
        self.vault = vault
        self.profiles = profiles
        self.active = False
        self.until = 0.0
        self.pending: dict[str, dict] = {}     # domaine -> {user, pw, url, title, t}
        self.done: list[dict] = []              # comptes enregistrés pendant cette session (sans secret)
        self._installed = set()
        self._task = None

    # ---------- côté navigateur ----------
    async def _on_capture(self, source, payload: str):
        if not self.active:
            return
        try:
            d = json.loads(payload)
        except Exception:
            return
        host = str(d.get("host") or "")
        if not host:
            return
        dom = root_domain(host)
        cur = self.pending.get(dom) or {"user": "", "pw": "", "url": "", "title": "", "host": host}
        if d.get("user"):
            cur["user"] = str(d["user"])[:200]
        if d.get("pw"):
            cur["pw"] = str(d["pw"])[:500]
            cur["url"] = str(d.get("url") or "")[:500]
        if not cur["url"]:
            cur["url"] = str(d.get("url") or "")[:500]
        cur["title"] = str(d.get("title") or cur.get("title") or "")
        cur["host"] = host
        cur["signup"] = bool(d.get("signup"))
        cur["t"] = time.time()
        self.pending[dom] = cur

    async def _install(self):
        page = await self.browser._ensure()
        ctx = page.context
        if id(ctx) not in self._installed:
            try:
                await ctx.expose_binding("__noctysCapture", self._on_capture)
            except Exception:
                pass   # déjà exposé (relance du serveur sur le même navigateur)
            await ctx.add_init_script(CAPTURE_JS)
            self._installed.add(id(ctx))
        for p in ctx.pages:
            try:
                await p.evaluate(CAPTURE_JS)
            except Exception:
                pass
        return page

    async def start(self, url: str = "") -> dict:
        self.active = True
        self.until = time.time() + 30 * 60
        page = await self._install()
        if url:
            if not re.match(r"^https?://", url):
                url = "https://" + url
            try:
                await page.goto(url, wait_until="domcontentloaded", timeout=20000)
                await page.bring_to_front()
            except Exception:
                pass
        if not self._task or self._task.done():
            self._task = asyncio.create_task(self._watch())
        return {"ok": True, "result": "Connecte-toi normalement : chaque connexion réussie est enregistrée toute seule."}

    def stop(self) -> dict:
        self.active = False
        self.pending.clear()
        return {"ok": True}

    async def _page_state(self):
        """Adresse de la page visible et présence d'un champ mot de passe à l'écran."""
        try:
            page = await self.browser._active_page()
            has_pw = await page.evaluate("() => [...document.querySelectorAll('input[type=password]')].some(i => i.offsetParent !== null)")
            return page.url, bool(has_pw)
        except Exception:
            return "", True

    async def _watch(self):
        while self.active and time.time() < self.until:
            await asyncio.sleep(1.5)
            if not self.pending:
                continue
            url, has_pw = await self._page_state()
            host = urllib.parse.urlparse(url).hostname or ""
            for dom, cur in list(self.pending.items()):
                age = time.time() - cur.get("t", 0)
                same = root_domain(host) == dom
                # connexion réussie : on a quitté la page de connexion (plus de champ mot de passe, adresse « normale »)
                ok = cur.get("pw") and age > 1.5 and ((same and not has_pw and not LOGIN_URL.search(url)) or (not same and age > 4 and not has_pw))
                # connexion sans mot de passe (lien magique, clé d'accès, code) : identifiant vu, puis page « normale » sur le site
                ok_nopw = not cur.get("pw") and cur.get("user") and same and age > 3 and not has_pw and not LOGIN_URL.search(url)
                if ok or ok_nopw:
                    self._save(dom, cur, url)
                    self.pending.pop(dom, None)
                elif age > 600:
                    self.pending.pop(dom, None)
        self.active = False

    def _save(self, dom: str, cur: dict, after_url: str):
        user = cur.get("user", "")
        email = user if "@" in user else ""
        username = "" if email else user
        name = service_name(cur.get("host", dom), cur.get("title", ""))
        profile = ""
        try:
            profile = (self.browser.profile_id or "") if self.browser else ""
        except Exception:
            pass
        domains = sorted({dom, cur.get("host", "")} - {""})
        if dom == "google.com":
            domains.append("accounts.google.com")
        res = self.vault.save(service=name, label=name + (f" ({email or username})" if (email or username) else ""), username=username, email=email,
                              url=cur.get("url") or f"https://{cur.get('host', dom)}", password=cur.get("pw") or None, author="toi",
                              domains=domains, notes=("Ajouté automatiquement en te connectant dans le navigateur de l'IA"
                                                      + (f" (profil « {profile} »)" if profile else "") + "."), ai_allowed=True)
        m = re.search(r"id (\w+)", res)
        rec = {"id": m.group(1) if m else "", "service": name, "who": email or username, "domain": dom, "password": bool(cur.get("pw")),
               "profile": profile, "at": time.time(), "result": res, "signup": bool(cur.get("signup"))}
        self.done.insert(0, rec)
        del self.done[20:]
        cur.pop("pw", None)
        # le compte est rattaché au profil du navigateur où tu t'es connecté (la session y est gardée)
        if self.profiles and profile and rec["id"]:
            try:
                pr = self.profiles.get(profile) or {}
                accs = list(pr.get("accounts") or [])
                if rec["id"] not in accs:
                    accs.append(rec["id"])
                self.profiles.upsert(profile, accounts=accs, google=rec["id"] if dom == "google.com" else None)
            except Exception:
                pass
        return rec

    def status(self) -> dict:
        pend = [{"domain": d, "service": service_name(c.get("host", d), c.get("title", "")), "who": c.get("user", ""), "password": bool(c.get("pw"))}
                for d, c in self.pending.items()]
        return {"active": self.active, "pending": pend, "saved": self.done[:10]}
