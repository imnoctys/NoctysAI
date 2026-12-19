"""
Navigateur pilotable dans la VM : un vrai Chromium, affiché sur le bureau virtuel (tu le regardes en
direct dans l'onglet VM et tu peux reprendre la main à tout moment), que l'IA commande précisément par
le protocole de débogage de Chrome (via Playwright) au lieu de deviner des coordonnées de clic.

L'IA reçoit une « photo » textuelle de la page : titre, adresse, texte principal et la liste numérotée
des éléments cliquables ou remplissables ([12] bouton « Créer un compte », [13] champ email...). Elle agit
avec ces numéros : web_click(13), web_type(13, "..."), etc.

Ce qu'elle ne fait PAS : résoudre des CAPTCHA, contourner une vérification (SMS, e-mail, pièce
d'identité, carte bancaire) ou des protections anti-robot. Quand elle en rencontre une, la photo de la
page le signale et elle te passe la main avec ask_user.
"""
import asyncio
import re
import time

import httpx

SNAPSHOT_JS = r"""
() => {
  const sel = 'a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=radio],' +
              '[role=tab],[role=menuitem],[role=option],[role=switch],[role=combobox],[contenteditable=""],[contenteditable=true]';
  document.querySelectorAll('[data-agent-ref]').forEach(e => e.removeAttribute('data-agent-ref'));
  const items = [];
  let n = 0;
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  for (const el of document.querySelectorAll(sel)) {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    if (r.width < 2 || r.height < 2 || st.visibility === 'hidden' || st.display === 'none' || st.opacity === '0') continue;
    if (el.type === 'hidden') continue;
    n += 1;
    el.setAttribute('data-agent-ref', String(n));
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    const role = el.getAttribute('role') || '';
    let label = el.getAttribute('aria-label') || '';
    if (!label && el.id) {
      const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if (l) label = l.innerText;
    }
    if (!label && el.closest('label')) {
      const own = el.tagName === 'SELECT' ? el.innerText : '';
      label = el.closest('label').innerText.replace(own, '');
    }
    if (!label) label = el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('name') || '';
    let kind = role || tag;
    if (tag === 'a') kind = 'lien';
    else if (tag === 'button' || role === 'button' || type === 'submit' || type === 'button') kind = 'bouton';
    else if (tag === 'select') kind = 'liste';
    else if (tag === 'textarea') kind = 'zone de texte';
    else if (tag === 'input') kind = type === 'checkbox' ? 'case à cocher' : type === 'radio' ? 'bouton radio'
      : type === 'password' ? 'champ mot de passe' : type === 'email' ? 'champ e-mail' : type === 'tel' ? 'champ téléphone'
      : type === 'file' ? 'champ fichier' : 'champ ' + (type || 'texte');
    const item = { ref: n, kind, label: clean(label).slice(0, 80),
                   text: tag === 'select' ? '' : clean(el.innerText || (tag === 'input' ? '' : el.value) || '').slice(0, 80) };
    if ((tag === 'input' && type !== 'checkbox' && type !== 'radio') || tag === 'textarea') {
      item.text = '';
      item.value = type === 'password' ? (el.value ? '(rempli)' : '') : clean(el.value).slice(0, 60);
    }
    if (type === 'checkbox' || type === 'radio' || role === 'checkbox' || role === 'switch')
      item.checked = el.checked || el.getAttribute('aria-checked') === 'true';
    if (tag === 'select') item.options = [...el.options].slice(0, 12).map(o => clean(o.text)).filter(Boolean);
    if (el.required || el.getAttribute('aria-required') === 'true') item.required = true;
    if (el.disabled) item.disabled = true;
    if (tag === 'a') item.href = (el.getAttribute('href') || '').slice(0, 100);
    item.visible = r.bottom > 0 && r.top < innerHeight;
    items.push(item);
    if (n >= 160) break;
  }
  const captcha = !!document.querySelector('iframe[src*="recaptcha"],iframe[src*="hcaptcha"],iframe[src*="challenges.cloudflare"],' +
                                           'iframe[title*="captcha" i],.g-recaptcha,.h-captcha,.cf-turnstile,#challenge-form,#cf-challenge-running');
  const main = document.querySelector('main,[role=main],article') || document.body;
  const text = (main ? main.innerText : '').replace(/\n{3,}/g, '\n\n').slice(0, 3500);
  const errors = [...document.querySelectorAll('[role=alert],.error,.errors,.invalid-feedback,[aria-invalid=true]')]
    .map(e => clean(e.innerText || e.getAttribute('aria-label') || '')).filter(Boolean).slice(0, 6);
  return { title: document.title, url: location.href, items, captcha, text, errors,
           scroll: Math.round(scrollY), height: document.documentElement.scrollHeight, view: innerHeight };
}
"""


def format_snapshot(snap: dict, max_items: int = 120) -> str:
    lines = [f"Page : {snap.get('title') or '(sans titre)'}", f"Adresse : {snap.get('url')}"]
    if snap.get("captcha"):
        lines.append("⚠ CAPTCHA / vérification anti-robot détecté sur cette page : NE tente PAS de le résoudre. "
                     "Appelle ask_user pour que l'utilisateur le fasse dans l'onglet VM, puis continue.")
    if snap.get("errors"):
        lines.append("Messages d'erreur affichés : " + " | ".join(snap["errors"]))
    lines.append(f"Défilement : {snap.get('scroll', 0)} / {max(0, snap.get('height', 0) - snap.get('view', 0))} px")
    lines.append("")
    lines.append("ÉLÉMENTS (utilise le numéro avec web_click / web_type / web_select) :")
    for it in snap.get("items", [])[:max_items]:
        desc = f"[{it['ref']}] {it['kind']}"
        name = it.get("label") or it.get("text")
        if name:
            desc += f" « {name} »"
        if it.get("text") and it.get("label") and it["text"] != it["label"]:
            desc += f" (texte : {it['text']})"
        if "value" in it and it["value"]:
            desc += f" = {it['value']}"
        if "checked" in it:
            desc += " [coché]" if it["checked"] else " [non coché]"
        if it.get("options"):
            desc += " options : " + " / ".join(it["options"])
        if it.get("required"):
            desc += " *obligatoire"
        if it.get("disabled"):
            desc += " (désactivé)"
        if not it.get("visible"):
            desc += " (hors écran)"
        lines.append(desc)
    if len(snap.get("items", [])) > max_items:
        lines.append(f"... {len(snap['items']) - max_items} autres éléments (fais défiler avec web_scroll).")
    lines += ["", "TEXTE DE LA PAGE :", snap.get("text", "")]
    return "\n".join(lines)


def profile_dir(pid: str) -> str:
    """Dossier Chromium d'un profil dans la VM (le profil « principal » garde l'ancien dossier : connexions conservées)."""
    return "/root/.chromium-agent" if pid in (None, "", "principal") else f"/root/.chromium-profiles/{pid}"


class VMBrowser:
    def __init__(self, vm, vault=None):
        self.vm = vm
        self.vault = vault
        self.on_api_key = None   # async (provider, key) -> str, branché par main.py
        self.profiles = None     # BrowserProfiles, branché par main.py
        self.profile_id = None   # profil du Chromium actuellement lancé dans la VM
        self._pw = None
        self._browser = None
        self._page = None
        self._lock = asyncio.Lock()

    @property
    def cdp_url(self) -> str:
        return f"http://127.0.0.1:{self.vm.cdp_port}"

    async def _cdp_ready(self) -> bool:
        try:
            async with httpx.AsyncClient(timeout=2) as c:
                r = await c.get(self.cdp_url + "/json/version")
                return r.status_code == 200
        except Exception:
            return False

    async def _ensure(self):
        """VM démarrée + Chromium lancé à l'écran + connexion Playwright. Renvoie la page active."""
        if self._browser and self._browser.is_connected() and self._page and not self._page.is_closed():
            return self._page
        if not await asyncio.to_thread(self.vm.is_running):
            await asyncio.to_thread(self.vm.start)
            if not await asyncio.to_thread(self.vm.is_running):
                raise RuntimeError("La VM ne démarre pas (Docker est-il lancé, l'image construite ?).")
        if await self._cdp_ready() and self.profile_id is None:
            self.profile_id = await self._running_profile()
        if not await self._cdp_ready():
            if self.profile_id is None:
                self.profile_id = self.profiles.current()["id"] if self.profiles else "principal"
            await asyncio.to_thread(
                self.vm.open_app,
                f"chromium --no-sandbox --user-data-dir={profile_dir(self.profile_id)} --remote-debugging-port=9222 "
                "--no-first-run --no-default-browser-check --start-maximized --disable-dev-shm-usage about:blank")
            for _ in range(40):
                if await self._cdp_ready():
                    break
                await asyncio.sleep(0.5)
            else:
                raise RuntimeError("Le navigateur de la VM ne répond pas. Si la VM a été créée avant cette version, "
                                   "redémarre-la (vm_stop puis vm_start) après avoir reconstruit son image.")
        from playwright.async_api import async_playwright
        if not self._pw:
            self._pw = await async_playwright().start()
        self._browser = await self._pw.chromium.connect_over_cdp(self.cdp_url)
        ctx = self._browser.contexts[0] if self._browser.contexts else await self._browser.new_context()
        pages = [p for p in ctx.pages if not p.is_closed()]
        self._page = pages[-1] if pages else await ctx.new_page()
        return self._page

    async def _settle(self, page):
        try:
            await page.wait_for_load_state("domcontentloaded", timeout=8000)
        except Exception:
            pass
        await asyncio.sleep(0.6)

    async def _active_page(self):
        page = await self._ensure()
        # Si un clic a ouvert un nouvel onglet, on le suit
        pages = [p for p in page.context.pages if not p.is_closed()]
        if pages and pages[-1] is not page:
            self._page = pages[-1]
            await self._page.bring_to_front()
        return self._page

    async def snapshot(self, max_items: int = 120) -> str:
        page = await self._active_page()
        snap = await page.evaluate(SNAPSHOT_JS)
        return format_snapshot(snap, max_items)

    async def _act(self, fn) -> str:
        async with self._lock:
            try:
                page = await self._active_page()
                note = await fn(page)
                await self._settle(page)
                return (note + "\n\n" if note else "") + await self.snapshot()
            except PermissionError as e:
                return f"Refusé : {e}"
            except Exception as e:
                msg = str(e).split("\n")[0][:300]
                if "data-agent-ref" in msg or "Timeout" in msg:
                    msg += " — l'élément n'existe plus ou est masqué : refais web_snapshot pour avoir les numéros à jour."
                return f"Action impossible : {msg}"

    @staticmethod
    def _el(page, ref):
        return page.locator(f'[data-agent-ref="{int(ref)}"]').first

    async def _get(self, page, ref):
        loc = self._el(page, ref)
        if await loc.count() == 0:
            raise RuntimeError(f"aucun élément [{ref}] sur la page actuelle — refais web_snapshot pour avoir les numéros à jour.")
        return loc

    # ---------- actions ----------
    async def _running_profile(self) -> str:
        """Quel profil le Chromium déjà lancé utilise-t-il ? (après un redémarrage de l'app)"""
        try:
            out = await asyncio.to_thread(self.vm.shell, "pgrep -af 'remote-debugging-port=9222' | head -1", 15)
        except Exception:
            return "principal"
        m = re.search(r"--user-data-dir=(\S+)", out or "")
        if not m:
            return "principal"
        d = m.group(1)
        return "principal" if d.endswith(".chromium-agent") else d.rsplit("/", 1)[-1]

    async def switch_profile(self, pid: str) -> str:
        """Relance le Chromium de la VM sur un autre profil (cookies et connexions de ce profil)."""
        if self.profiles and not self.profiles.get(pid):
            return f"Profil « {pid} » inconnu."
        if self.profile_id is None and await self._cdp_ready():
            self.profile_id = await self._running_profile()
        if pid == self.profile_id and await self._cdp_ready():
            if self.profiles:
                self.profiles.set_current(pid)
            return ""
        async with self._lock:
            try:
                if self._browser:
                    await self._browser.close()
            except Exception:
                pass
            self._browser = self._page = None
            if await asyncio.to_thread(self.vm.is_running):
                await asyncio.to_thread(self.vm.shell, "pkill -f 'remote-debugging-port=9222'; sleep 1; true", 20)
                for _ in range(20):
                    if not await self._cdp_ready():
                        break
                    await asyncio.sleep(0.3)
            self.profile_id = pid
            if self.profiles:
                self.profiles.set_current(pid)
        await self._ensure()
        p = self.profiles.get(pid) if self.profiles else None
        return f"Profil « {p['name'] if p else pid} » ouvert."

    async def google_status(self) -> bool | None:
        """Le profil actif est-il connecté à Google ? (cookie de session présent) — None si le navigateur n'est pas lancé."""
        if not (self._browser and self._browser.is_connected()):
            return None
        try:
            ck = await self._browser.contexts[0].cookies("https://accounts.google.com")
            return any(c.get("name") in ("SID", "__Secure-1PSID", "__Secure-3PSID") for c in ck)
        except Exception:
            return None

    async def open(self, url: str, new_tab: bool = False, profile: str = "") -> str:
        if not url.startswith(("http://", "https://", "about:", "file:")):
            local = url.startswith(("localhost", "127.", "192.168.", "10.")) or url[:1].isdigit()
            url = ("http://" if local else "https://") + url
        note = ""
        if self.profiles:
            p, why = self.profiles.choose(url=url, explicit=profile)
            if p["id"] != (self.profile_id or self.profiles.current()["id"]) or (self.profile_id is None and why != "courant"):
                await self.switch_profile(p["id"])
                note = f"(profil « {p['name']} » : {'demandé' if why == 'demandé' else 'celui de ce site' if why == 'site' else 'courant'}) "

        async def go(page):
            if new_tab:
                page = await page.context.new_page()
                self._page = page
            await page.goto(url, wait_until="domcontentloaded", timeout=45000)
            await page.bring_to_front()
            return ""
        out = await self._act(go)
        return (note + out) if note else out

    async def click(self, ref: int) -> str:
        async def do(page):
            await (await self._get(page, ref)).click(timeout=8000)
            return f"Clic sur [{ref}]."
        return await self._act(do)

    async def type(self, ref: int, text: str = "", submit: bool = False, account: str | None = None,
                   field: str = "password", clear: bool = True) -> str:
        if account and not self.vault:
            return "Gestionnaire de comptes indisponible."
        if account and self.profiles and self.vault:
            a = self.vault.find(account)
            want = self.profiles.for_account(a["id"]) if a else None
            if want and self.profiles.choose(account=a["id"])[0]["id"] == want["id"] and want["id"] != self.profile_id:
                url = self._page.url if self._page and not self._page.is_closed() else ""
                await self.switch_profile(want["id"])
                if url and url.startswith("http"):
                    await self.open(url, profile=want["id"])
                return (f"Ce compte appartient au profil « {want['name']} » : j'ai basculé sur ce profil et rouvert la page. "
                        "Refais web_snapshot puis web_type (les numéros ont changé).")

        async def do(page):
            value, label = text, None
            if account:
                # Le secret est lu ICI, avec l'adresse réelle de la page : il n'est tapé que sur le bon site
                value, err = self.vault.secret_for(account, field or "password", page_url=page.url)
                if value is None:
                    raise PermissionError(err)
                label = f"le « {field or 'password'} » du compte {account}"
            el = await self._get(page, ref)
            if clear:
                await el.fill(value, timeout=8000)
            else:
                await el.press_sequentially(value, delay=20, timeout=15000)
            if submit:
                await el.press("Enter")
            shown = label or (f"« {value[:60]} »" if value else "(vide)")
            return f"Saisi {shown} dans [{ref}]" + (" puis Entrée." if submit else ".")
        return await self._act(do)

    async def save_api_key(self, provider: str, ref: int | None = None) -> str:
        """Lit une clé d'API affichée sur la page (un champ précis, ou toute la page) et l'enregistre directement,
        chiffrée, dans les modèles par API. La clé ne passe JAMAIS par l'IA : elle ne reçoit qu'une version masquée."""
        if not self.on_api_key:
            return "Enregistrement des clés indisponible."
        from tools.api_models import detect_keys, mask

        async def do(page):
            texts = []
            if ref is not None:
                el = await self._get(page, ref)
                try:
                    texts.append(await el.input_value(timeout=3000))
                except Exception:
                    texts.append(await el.inner_text(timeout=3000))
            else:
                texts.append(await page.evaluate(
                    "() => [document.body.innerText, ...[...document.querySelectorAll('input,textarea,code,pre,[data-value]')]"
                    ".map(e => e.value || e.getAttribute('data-value') || e.textContent || '')].join('\\n')"))
            keys = detect_keys("\n".join(t or "" for t in texts), provider)
            if not keys:
                raise RuntimeError("aucune clé visible sur la page. Crée d'abord la clé (bouton « Create key », "
                                   "« Générer »…), puis rappelle web_save_api_key pendant qu'elle est affichée.")
            pid, key = keys[0]
            result = await self.on_api_key(pid, key)
            return f"Clé {pid} enregistrée et chiffrée ({mask(key)}). {result}"
        async with self._lock:
            try:
                page = await self._active_page()
                return await do(page)
            except Exception as e:
                return f"Clé non enregistrée : {str(e).splitlines()[0][:300]}"

    async def select(self, ref: int, option: str) -> str:
        async def do(page):
            el = await self._get(page, ref)
            try:
                await el.select_option(label=option, timeout=5000)
            except Exception:
                await el.select_option(value=option, timeout=5000)
            return f"Option « {option} » choisie dans [{ref}]."
        return await self._act(do)

    async def press(self, key: str) -> str:
        async def do(page):
            await page.keyboard.press(key)
            return f"Touche {key}."
        return await self._act(do)

    async def scroll(self, direction: str = "down", amount: int = 700) -> str:
        async def do(page):
            dy = -abs(int(amount)) if direction in ("up", "haut") else abs(int(amount))
            await page.mouse.wheel(0, dy)
            return f"Défilement {'vers le haut' if dy < 0 else 'vers le bas'}."
        return await self._act(do)

    async def back(self) -> str:
        async def do(page):
            await page.go_back(timeout=15000)
            return "Page précédente."
        return await self._act(do)

    async def tabs(self) -> str:
        page = await self._ensure()
        lines = []
        for i, p in enumerate(page.context.pages):
            if not p.is_closed():
                lines.append(f"{i}: {await p.title() or '(sans titre)'} — {p.url}" + ("  ← actif" if p is self._page else ""))
        return "\n".join(lines) or "Aucun onglet."

    async def close(self):
        try:
            if self._browser:
                await self._browser.close()  # ne ferme que la connexion (le navigateur de la VM reste ouvert)
            if self._pw:
                await self._pw.stop()
        except Exception:
            pass
        self._browser = self._pw = self._page = None
