// ===================================================================================
// Profils du navigateur de l'IA (onglet Comptes) : comme les profils de Chrome, chacun avec ses cookies et ses
// connexions (un compte Google par profil, plus d'autres comptes et des sites). L'IA choisit toute seule le bon profil
// selon le site ou le compte ; tu peux aussi en ouvrir un dans la VM, ou en créer un par compte Google en un clic.
// ===================================================================================
(function () {
  const panel = document.getElementById("panel-accounts");
  const toolbar = panel && panel.querySelector(".acc-toolbar");
  if (!toolbar) return;
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const api = async (method, url, body) => {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return r.json().catch(() => ({}));
  };
  const say = (m, k) => typeof toast === "function" && toast(m, k || "info");
  const EMOJIS = ["🌐", "🏠", "💼", "🎮", "🎓", "🛒", "🎨", "🧪", "🚀", "🔒", "🎵", "⭐"];
  const COLORS = ["#7c6cff", "#22c3a6", "#ff8a4c", "#ef5da8", "#3fa7ff", "#f4c542", "#8bd450", "#b07cff"];
  const isGoogle = (a) => /google|gmail/i.test([a.service, a.label, a.url, (a.domains || []).join(" "), a.email].join(" "));
  const sec = el("section", "bp-section");
  (document.getElementById("acc-quicktop") || toolbar).after(sec);
  let D = null, accounts = [];

  async function load() {
    const [d, acc] = await Promise.all([api("GET", "/browser/profiles"), api("GET", "/accounts")]);
    D = d; accounts = Array.isArray(acc) ? acc : (acc.items || []);
    render();
  }
  function render() {
    if (!D || !D.profiles) return;
    sec.innerHTML = "";
    // replié par défaut (plus simple) : une ligne qui résume, un clic pour gérer
    const det = el("details", "bp-details"); let openSaved = null; try { openSaved = localStorage.getItem("bpOpen"); } catch (_) {}
    det.open = openSaved === "1";
    det.addEventListener("toggle", () => { try { localStorage.setItem("bpOpen", det.open ? "1" : "0"); } catch (_) {} });
    const sum = el("summary", "bp-sum");
    const cur = D.profiles.find(p => p.id === D.current);
    sum.append(el("span", "bp-sum-ic", "🧭"), el("b", "", "Profils du navigateur"),
      el("span", "bp-sum-txt", `${D.profiles.length} profil${D.profiles.length > 1 ? "s" : ""}${cur ? " · " + cur.name + " actif" : ""}${D.auto !== false ? " · choix automatique" : ""}`),
      el("span", "bp-sum-go", "Gérer"));
    det.appendChild(sum); sec.appendChild(det);
    const head = el("div", "bp-head");
    const t = el("div"); t.append(el("p", "hint", "Chaque profil garde ses propres connexions (un compte Google par profil, par exemple). L'IA prend toute seule le profil du site ou du compte qu'elle utilise."));
    const auto = el("label", "bp-auto"); const ai = el("input"); ai.type = "checkbox"; ai.checked = D.auto !== false;
    ai.addEventListener("change", async () => { const r = await api("POST", "/browser/profiles", { auto: ai.checked }); say(r.result, "success"); });
    const sw = el("span", "switch"); sw.append(ai, el("span")); auto.append(sw, el("span", "", "Choix automatique"));
    head.append(t, auto);
    det.appendChild(head);
    const grid = el("div", "bp-grid");
    D.profiles.forEach(p => grid.appendChild(card(p)));
    const add = el("button", "bp-card bp-add"); add.type = "button";
    add.append(el("span", "bp-add-ic", "＋"), el("b", "", "Nouveau profil"), el("small", "", "Perso, Travail, Projets…"));
    add.addEventListener("click", () => edit(null));
    grid.appendChild(add);
    det.appendChild(grid);
    const free = accounts.filter(a => isGoogle(a) && !D.profiles.some(p => p.google === a.id || (p.accounts || []).includes(a.id)));
    if (free.length) {
      const b = el("button", "btn-secondary btn-sm bp-auto-create", `Créer un profil pour chaque compte Google (${free.length})`); b.type = "button";
      b.addEventListener("click", async () => {
        for (const a of free) await api("POST", "/browser/profiles", { name: (a.email || a.username || a.label || "Google").split("@")[0], google: a.id, emoji: "🌐" });
        say(`${free.length} profil(s) créé(s), un par compte Google.`, "success"); load();
      });
      det.appendChild(b);
    }
  }
  function card(p) {
    const c = el("article", "bp-card" + (p.id === D.current ? " on" : ""));
    c.style.setProperty("--bp", p.color || COLORS[0]);
    const top = el("div", "bp-top");
    top.append(el("span", "bp-emoji", p.emoji || "🌐"), (() => { const x = el("div", "bp-name"); x.append(el("b", "", p.name), el("small", "", p.id === D.current ? (D.running === p.id ? "actif · ouvert dans la VM" : "actif") : "")); return x; })());
    c.appendChild(top);
    const g = el("div", "bp-google");
    if (p.google_info) {
      const conn = D.google_connected && D.google_connected[p.id];
      g.append(el("span", "bp-g", "G"), el("span", "bp-gmail", p.google_info.email || p.google_info.label), el("i", "bp-gst " + (conn ? "ok" : conn === false ? "no" : ""), conn ? "connecté" : conn === false ? "à connecter" : ""));
    } else g.append(el("span", "bp-g off", "G"), el("span", "hint", "Pas de compte Google"));
    c.appendChild(g);
    const others = (p.accounts_info || []).filter(a => !p.google_info || a.id !== p.google_info.id);
    if (others.length || (p.sites || []).length) {
      const tags = el("div", "bp-tags");
      others.forEach(a => tags.appendChild(el("span", "bp-tag", a.label)));
      (p.sites || []).slice(0, 6).forEach(s => tags.appendChild(el("span", "bp-tag site", s)));
      c.appendChild(tags);
    }
    const acts = el("div", "bp-acts");
    const b = (label, fn, cls) => { const x = el("button", cls || "btn-ghost-sm", label); x.type = "button"; x.addEventListener("click", fn); acts.appendChild(x); return x; };
    if (p.google_info) b("Se connecter à Google", () => openIn(p, "https://accounts.google.com/ServiceLogin"), "btn-secondary btn-sm");
    b("Ouvrir dans la VM", () => openIn(p, ""));
    b("Modifier", () => edit(p));
    c.appendChild(acts);
    return c;
  }
  async function openIn(p, url) {
    say(`Ouverture du profil « ${p.name} » dans la machine virtuelle…`);
    const r = await api("POST", `/browser/profiles/${encodeURIComponent(p.id)}/open`, url ? { url } : {});
    say(r.result, r.ok ? "success" : "error");
    if (r.ok) { document.querySelector('.rail-btn[data-tab="vm"]')?.click(); }
    load();
  }
  function edit(p) {
    const isNew = !p;
    p = p || { name: "", emoji: "🌐", color: COLORS[(D.profiles.length) % COLORS.length], google: "", accounts: [], sites: [] };
    const ov = el("div", "arena bp-modal visible"); ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true");
    const box = el("form", "ar-box bp-box");
    box.innerHTML = `<header class="ar-head"><div><h2>${isNew ? "Nouveau profil" : "Modifier le profil"}</h2><p>Ses connexions (cookies) restent séparées des autres profils.</p></div><button type="button" class="ar-x" aria-label="Fermer">×</button></header>`;
    const body = el("div", "bp-form");
    const lab = (t, n) => { const l = el("label", "bp-lab"); l.append(el("span", "", t), n); body.appendChild(l); return l; };
    const name = el("input"); name.value = p.name; name.maxLength = 40; name.required = true; name.placeholder = "ex. Perso, Travail";
    lab("Nom", name);
    let emoji = p.emoji, color = p.color;
    const em = el("div", "bp-pick"); EMOJIS.forEach(e => { const x = el("button", "bp-e" + (e === emoji ? " on" : ""), e); x.type = "button"; x.addEventListener("click", () => { emoji = e; em.querySelectorAll(".bp-e").forEach(y => y.classList.toggle("on", y === x)); }); em.appendChild(x); });
    lab("Icône", em);
    const co = el("div", "bp-pick"); COLORS.forEach(c => { const x = el("button", "bp-c" + (c === color ? " on" : "")); x.type = "button"; x.style.background = c; x.setAttribute("aria-label", "Couleur " + c);
      x.addEventListener("click", () => { color = c; co.querySelectorAll(".bp-c").forEach(y => y.classList.toggle("on", y === x)); }); co.appendChild(x); });
    lab("Couleur", co);
    const gs = el("select"); gs.appendChild(new Option("Aucun", ""));
    accounts.filter(isGoogle).forEach(a => gs.appendChild(new Option(`${a.email || a.username || a.label}`, a.id)));
    gs.value = p.google || "";
    const gl = lab("Compte Google de ce profil", gs);
    if (!accounts.some(isGoogle)) gl.appendChild(el("small", "hint", "Ajoute d'abord ton compte Google dans la liste des comptes (en dessous)."));
    const list = el("div", "bp-accs");
    const chosen = new Set(p.accounts || []);
    accounts.filter(a => !isGoogle(a)).forEach(a => { const l = el("label", "bp-acc"); const i = el("input"); i.type = "checkbox"; i.checked = chosen.has(a.id);
      i.addEventListener("change", () => (i.checked ? chosen.add(a.id) : chosen.delete(a.id))); l.append(i, el("span", "", a.label || a.service), el("small", "", a.email || a.username || "")); list.appendChild(l); });
    if (!list.children.length) list.appendChild(el("p", "hint", "Aucun autre compte enregistré."));
    lab("Autres comptes connectés dans ce profil", list);
    const sites = el("input"); sites.value = (p.sites || []).join(", "); sites.placeholder = "ex. notion.so, slack.com";
    lab("Sites à ouvrir avec ce profil", sites);
    box.appendChild(body);
    const foot = el("div", "bp-foot");
    if (!isNew) { const del = el("button", "btn-danger-ghost btn-sm", "Supprimer"); del.type = "button";
      del.addEventListener("click", async () => { if (!confirm(`Supprimer le profil « ${p.name} » ?`)) return; const r = await api("DELETE", "/browser/profiles/" + encodeURIComponent(p.id)); say(r.result, r.ok ? "success" : "error"); ov.remove(); load(); }); foot.appendChild(del); }
    const ok = el("button", "", isNew ? "Créer le profil" : "Enregistrer"); ok.type = "submit"; foot.appendChild(ok);
    box.appendChild(foot);
    ov.appendChild(box); document.body.appendChild(ov); name.focus();
    const close = () => ov.remove();
    box.querySelector(".ar-x").addEventListener("click", close);
    ov.addEventListener("mousedown", (e) => { if (e.target === ov) close(); });
    ov.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
    box.addEventListener("submit", async (e) => {
      e.preventDefault();
      const r = await api("POST", "/browser/profiles", { id: isNew ? "" : p.id, name: name.value, emoji, color, google: gs.value, accounts: [...chosen], sites: sites.value });
      say(r.result, r.ok ? "success" : "error"); if (r.ok) { close(); load(); }
    });
  }
  new MutationObserver(() => { if (panel.classList.contains("active")) load(); }).observe(panel, { attributes: true, attributeFilter: ["class"] });
  if (panel.classList.contains("active")) load();
  window.BrowserProfiles = { load, edit };
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Comptes", icon: "🌐", label: "Profils du navigateur (un compte Google par profil)", run: () => { document.querySelector('.rail-btn[data-tab="accounts"]')?.click(); setTimeout(() => sec.scrollIntoView({ behavior: "smooth" }), 300); } },
  ]);
})();

// Onglet Machine virtuelle : barre « profil + adresse » pour ouvrir une page dans le bon profil du navigateur de l'IA
(function () {
  const apps = document.getElementById("vm-apps");
  if (!apps) return;
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const bar = el("form", "bp-vmbar");
  bar.innerHTML = `<label class="bp-vmlab">Profil <select class="bp-vmsel" aria-label="Profil du navigateur"></select></label>
    <input class="bp-vmurl" type="text" inputmode="url" placeholder="Adresse ou recherche (ex. youtube.com)" aria-label="Adresse à ouvrir dans la VM">
    <button type="submit" class="btn-secondary btn-sm">Ouvrir dans la VM</button><span class="hint bp-vmstate"></span>`;
  apps.after(bar);
  const sel = bar.querySelector(".bp-vmsel"), st = bar.querySelector(".bp-vmstate");
  async function load() {
    let d = {}; try { d = await (await fetch("/browser/profiles")).json(); } catch (_) { return; }
    const cur = sel.value;
    sel.innerHTML = "";
    sel.appendChild(new Option("Automatique (selon le site)", ""));
    (d.profiles || []).forEach(p => sel.appendChild(new Option(`${p.emoji || "🌐"} ${p.name}` + (d.running === p.id ? " · ouvert" : ""), p.id)));
    sel.value = cur || "";
  }
  bar.addEventListener("submit", async (e) => {
    e.preventDefault();
    let u = bar.querySelector(".bp-vmurl").value.trim();
    if (u && !/^[a-z]+:\/\//i.test(u)) u = /^[^\s]+\.[a-z]{2,}(\/|$)/i.test(u) ? "https://" + u : "https://duckduckgo.com/?q=" + encodeURIComponent(u);
    st.textContent = "Ouverture…";
    try {
      let r;
      if (sel.value) r = await (await fetch(`/browser/profiles/${encodeURIComponent(sel.value)}/open`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: u }) })).json();
      else r = await (await fetch("/vm/web", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: u || "https://duckduckgo.com" }) })).json();
      st.textContent = (r && (r.result || r.error)) || "Ouvert.";
    } catch (err) { st.textContent = "Impossible : " + err.message; }
    load();
  });
  const panel = document.getElementById("panel-vm");
  if (panel) new MutationObserver(() => panel.classList.contains("active") && load()).observe(panel, { attributes: true, attributeFilter: ["class"] });
  load();
})();
