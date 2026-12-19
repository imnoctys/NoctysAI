// ===================================================================================
// Sélecteur de modèle complet, réutilisable (rôles de l'onglet Modèles, Assistants…) :
// tous les modèles installés sur ce PC ET tous ceux des fournisseurs par API connectés, avec leur logo,
// leur taille, leur vitesse mesurée, « gratuit » / « non censuré », et une recherche.
// ModelPicker.button(current, onPick, opts) → un bouton qui ouvre la liste ; ModelPicker.open(anchor, current, onPick, opts).
// ===================================================================================
(function () {
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  let cache = null, cacheAt = 0, pop = null;
  async function load(force) {
    if (cache && !force && Date.now() - cacheAt < 30000) return cache;
    const get = (u) => fetch(u).then(r => r.json()).catch(() => ({}));
    const [ov, api] = await Promise.all([get("/models/overview"), get("/apimodels/all?sort=free")]);
    const bench = ov.benchmarks || {};
    const local = (ov.installed || []).map(m => ({ id: m.name, name: m.name, where: "local", info: [m.params, m.quant, m.size_gb ? m.size_gb + " Go" : ""].filter(Boolean).join(" · "),
      speed: bench[m.name] ? bench[m.name].tokens_per_s : null, family: m.family || "" }));
    const remote = (api.items || []).map(i => ({ id: i.full, name: i.id, where: "api", provider: i.provider_name, free: i.free, unc: i.unc, ctx: i.ctx }));
    cache = { local, remote, providers: api.providers || [], ollama: ov.ollama !== false };
    cacheAt = Date.now();
    return cache;
  }
  const short = (id) => String(id || "").replace(/^api:[^:]+:/, "");
  function logo(id, size) {
    try { if (window.Logo && window.Logo.model) return window.Logo.model(id, size); } catch (_) {}
    return el("span", "mp-logo-fb", short(id).slice(0, 1).toUpperCase());
  }
  function label(id) {
    if (!id) return "Choisir un modèle";
    const m = /^api:([^:]+):(.+)$/.exec(id);
    return m ? `${m[2]} · ${m[1]}` : id;
  }
  function button(current, onPick, opts) {
    const b = el("button", "mp-btn"); b.type = "button"; b.setAttribute("aria-haspopup", "listbox");
    const paint = (id) => { b.replaceChildren(logo(id || "?", 22), el("span", "mp-btn-tx", label(id)), el("span", "mp-caret", "▾")); b.title = id || ""; };
    paint(current);
    b.addEventListener("click", () => open(b, current, (id) => { current = id; paint(id); onPick(id); }, opts));
    return b;
  }
  function close() { if (pop) { pop.remove(); pop = null; document.removeEventListener("mousedown", outside, true); } }
  function outside(e) { if (pop && !pop.contains(e.target) && !e.target.closest(".mp-btn")) close(); }
  async function open(anchor, current, onPick, opts) {
    opts = opts || {};
    close();
    pop = el("div", "mp-pop"); pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", "Choisir un modèle");
    const head = el("div", "mp-head");
    const q = el("input", "mp-q"); q.type = "search"; q.placeholder = "Chercher un modèle (nom, fournisseur, taille…)"; q.setAttribute("aria-label", "Chercher un modèle");
    const tabs = el("div", "mp-tabs");
    let where = "tous", onlyFree = false;
    [["tous", "Tous"], ["local", "Sur ce PC"], ["api", "Par API"]].forEach(([k, l]) => { const t = el("button", "tg-chip" + (k === where ? " on" : ""), l); t.type = "button"; t.dataset.k = k;
      t.addEventListener("click", () => { where = k; tabs.querySelectorAll("[data-k]").forEach(x => x.classList.toggle("on", x === t)); render(); }); tabs.appendChild(t); });
    const fr = el("button", "tg-chip", "Gratuits"); fr.type = "button"; fr.addEventListener("click", () => { onlyFree = !onlyFree; fr.classList.toggle("on", onlyFree); render(); }); tabs.appendChild(fr);
    head.append(q, tabs);
    const list = el("div", "mp-list"); list.setAttribute("role", "listbox");
    list.appendChild(el("p", "mp-empty", "Chargement des modèles…"));
    pop.append(head, list);
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    const w = Math.min(520, innerWidth - 16);
    pop.style.width = w + "px";
    pop.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px";
    const below = innerHeight - r.bottom > 380 || r.top < 380;
    pop.style.maxHeight = Math.max(260, (below ? innerHeight - r.bottom : r.top) - 24) + "px";
    if (below) pop.style.top = r.bottom + 6 + "px"; else pop.style.bottom = innerHeight - r.top + 6 + "px";
    setTimeout(() => document.addEventListener("mousedown", outside, true), 0);
    pop.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { close(); anchor.focus(); }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const items = [...list.querySelectorAll(".mp-item")]; const i = items.indexOf(document.activeElement);
        const n = e.key === "ArrowDown" ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1); if (items[n]) { e.preventDefault(); items[n].focus(); }
      }
    });
    q.focus();
    const data = await load();
    function item(m) {
      const b = el("button", "mp-item" + (m.id === current ? " on" : "")); b.type = "button"; b.setAttribute("role", "option"); b.setAttribute("aria-selected", m.id === current ? "true" : "false");
      const tx = el("span", "mp-tx"); tx.append(el("b", "", m.name), el("small", "", m.where === "local" ? (m.info || "installé") : `${m.provider}${m.ctx ? " · " + Math.round(m.ctx / 1000) + " k de contexte" : ""}`));
      const tags = el("span", "mp-tags");
      if (m.where === "local") tags.appendChild(el("i", "mp-t loc", "sur ce PC"));
      if (m.speed) tags.appendChild(el("i", "mp-t", m.speed + " tok/s"));
      if (m.free) tags.appendChild(el("i", "mp-t free", "gratuit"));
      if (m.unc) tags.appendChild(el("i", "mp-t unc", m.unc > 1 ? "non censuré" : "peu censuré"));
      b.append(logo(m.id + " " + (m.family || ""), 28), tx, tags);
      b.addEventListener("click", () => { close(); onPick(m.id); });
      return b;
    }
    function render() {
      const s = q.value.trim().toLowerCase();
      const match = (m) => (!s || (m.name + " " + (m.provider || "") + " " + (m.info || "")).toLowerCase().includes(s)) && (!onlyFree || m.free || m.where === "local");
      const groups = [];
      if (where !== "api") groups.push(["Sur ce PC (Ollama, privé)", data.local.filter(match)]);
      if (where !== "local") {
        const byP = {};
        data.remote.filter(match).forEach(m => { (byP[m.provider] = byP[m.provider] || []).push(m); });
        Object.entries(byP).forEach(([p, arr]) => groups.push([`Par API · ${p}`, arr]));
      }
      list.innerHTML = "";
      let n = 0;
      groups.forEach(([title, arr]) => { if (!arr.length) return; list.appendChild(el("p", "mp-g", `${title} · ${arr.length}`)); arr.slice(0, 250).forEach(m => { list.appendChild(item(m)); n++; }); });
      if (!n) {
        const p = el("div", "mp-empty");
        p.append(el("span", "", s ? `Aucun modèle ne contient « ${q.value} ».` : "Aucun modèle disponible."));
        if (!data.remote.length && where !== "local") { const a = el("button", "btn-secondary btn-sm", "Ajouter des modèles par API (souvent gratuits)"); a.type = "button";
          a.addEventListener("click", () => { close(); const t = document.querySelector('[data-tab="models"]'); t && t.click(); setTimeout(() => { const x = document.querySelector('.mdl-tabs [data-t="api"]'); x && x.click(); }, 200); }); p.appendChild(a); }
        list.appendChild(p);
      }
      if (s && opts.allowCustom !== false) {
        const c = el("button", "mp-item mp-custom"); c.type = "button";
        c.append(el("span", "mp-logo-fb", "＋"), (() => { const t = el("span", "mp-tx"); t.append(el("b", "", `Utiliser « ${q.value.trim()} »`), el("small", "", "nom exact d'un modèle Ollama, ou api:fournisseur:modèle")); return t; })());
        c.addEventListener("click", () => { close(); onPick(q.value.trim()); });
        list.appendChild(c);
      }
    }
    q.addEventListener("input", render);
    render();
    const on = list.querySelector(".mp-item.on"); if (on) on.scrollIntoView({ block: "center" });
  }
  window.ModelPicker = { open, button, close, refresh: () => load(true), label };
})();
