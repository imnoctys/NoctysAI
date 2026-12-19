// « Ajouter un compte » = le navigateur de l'IA, rien d'autre. Tu te connectes comme d'habitude ; dès que la connexion
// réussit, le compte est enregistré tout seul (site, identifiant ou e-mail, mot de passe chiffré, adresse de connexion,
// profil du navigateur). Rien n'est contourné : c'est toi qui tapes, codes SMS / 2FA compris (ils ne sont pas gardés).
(function () {
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const api = async (m, u, b) => { const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.status); return j; };
  const SITES = [["Google", "accounts.google.com"], ["GitHub", "github.com/login"], ["Microsoft", "login.live.com"], ["Discord", "discord.com/login"],
    ["X", "x.com/i/flow/login"], ["Reddit", "www.reddit.com/login"], ["Hugging Face", "huggingface.co/login"], ["OpenRouter", "openrouter.ai"], ["Amazon", "www.amazon.fr/ap/signin"]];
  let root = null, poll = null, seen = new Set();

  function build() {
    root = el("div", "arena acap-modal"); root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Ajouter un compte");
    root.innerHTML = `<div class="ar-box acap-box">
      <header class="acap-head">
        <div class="acap-title"><b>Connecte-toi : je m'occupe du reste</b><span class="acap-state">Ouverture du navigateur…</span></div>
        <form class="acap-url"><input type="text" placeholder="Site où te connecter (ex. github.com)" aria-label="Adresse du site"><button type="submit" class="btn-sm">Ouvrir</button></form>
        <button type="button" class="btn-ghost-sm acap-manual">Saisir à la main</button>
        <button type="button" class="ar-x" aria-label="Terminer">×</button>
      </header>
      <div class="acap-sites"></div>
      <div class="acap-main"><div class="acap-screen"><iframe title="Navigateur de l'IA" class="acap-frame"></iframe><div class="acap-wait">Démarrage du navigateur de l'IA…</div></div>
        <aside class="acap-side"><h4>Détecté</h4><ul class="acap-list"><li class="hint">Connecte-toi sur n'importe quel site : le compte apparaîtra ici, enregistré tout seul.</li></ul>
          <p class="hint acap-safe">Ton mot de passe est chiffré sur ce PC dès la connexion. L'IA ne le voit jamais ; elle ne peut le taper que sur ce site. Les codes reçus par SMS ou e-mail ne sont pas gardés.</p></aside></div>
    </div>`;
    document.body.appendChild(root);
    const sites = root.querySelector(".acap-sites");
    SITES.forEach(([n, u]) => { const b = el("button", "tg-chip", n); b.type = "button"; b.addEventListener("click", () => go(u)); sites.appendChild(b); });
    root.querySelector(".acap-url").addEventListener("submit", (e) => { e.preventDefault(); const v = root.querySelector(".acap-url input").value.trim(); if (v) go(v); });
    root.querySelector(".ar-x").addEventListener("click", close);
    root.querySelector(".acap-manual").addEventListener("click", () => { close(); window.AccManual && window.AccManual(); });
    root.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  }
  async function screen() {
    const f = root.querySelector(".acap-frame"), w = root.querySelector(".acap-wait");
    for (let i = 0; i < 60 && root.classList.contains("visible"); i++) {
      try { const s = await (await fetch("/vm/status")).json(); if (s.running && s.vnc_web_url) { if (f.src !== s.vnc_web_url) f.src = s.vnc_web_url; w.hidden = true; return true; } } catch (_) {}
      await new Promise(r => setTimeout(r, 2000));
    }
    w.textContent = "Le navigateur de l'IA ne démarre pas : ouvre l'onglet Machine virtuelle pour voir pourquoi.";
    return false;
  }
  async function go(url) {
    state("Ouverture de " + url.replace(/^https?:\/\//, "").split("/")[0] + "…");
    try { await api("POST", "/accounts/capture/start", { url }); state("Connecte-toi normalement : je détecte la connexion."); }
    catch (e) { state(e.message); }
  }
  const state = (t) => { const s = root && root.querySelector(".acap-state"); if (s) s.textContent = t; };
  async function tick() {
    if (!root || !root.classList.contains("visible")) return;
    let d; try { d = await api("GET", "/accounts/capture/status"); } catch (_) { return; }
    const list = root.querySelector(".acap-list");
    if (!d.pending.length && !d.saved.length) return;
    list.innerHTML = "";
    d.pending.forEach(p => { const li = el("li", "acap-item wait"); li.append(el("b", "", p.service), el("span", "", (p.who || "connexion") + " · en cours…")); list.appendChild(li); });
    d.saved.forEach(s => {
      const li = el("li", "acap-item ok");
      li.append(el("b", "", "✓ " + s.service), el("span", "", (s.who || "session gardée") + (s.password ? " · mot de passe chiffré" : " · sans mot de passe") + (s.profile ? ` · profil ${s.profile}` : "")));
      list.appendChild(li);
      if (!seen.has(s.id + s.at)) { seen.add(s.id + s.at); toast(`Compte ${s.service} enregistré tout seul${s.who ? " (" + s.who + ")" : ""}.`, "success"); state(`${s.service} : enregistré ✓. Tu peux te connecter à un autre site, ou fermer.`); }
    });
  }
  async function open(url) {
    if (!root) build();
    root.classList.add("visible");
    seen = new Set();
    try { (await api("GET", "/accounts/capture/status")).saved.forEach(s => seen.add(s.id + s.at)); } catch (_) {}
    screen();
    go(url || "https://duckduckgo.com");
    clearInterval(poll); poll = setInterval(tick, 1500);
  }
  async function close() {
    if (!root) return;
    root.classList.remove("visible"); clearInterval(poll);
    try { await api("POST", "/accounts/capture/stop"); } catch (_) {}
    root.querySelector(".acap-frame").src = "about:blank";
    if (typeof window.loadAccounts === "function") window.loadAccounts();
    document.dispatchEvent(new CustomEvent("accounts-changed"));
  }
  window.AccCapture = { open, close };
})();
