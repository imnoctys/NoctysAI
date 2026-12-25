// ===================================================================================
// Marketplace IA : des milliers de modèles de Hugging Face (GGUF), rangés par rayon, triés, filtrés selon ta carte
// graphique. Installe en un clic, ou « en faire un NoctysIA » : le même modèle avec la personnalité sans sermon et
// les réglages de vitesse de NoctysAI (noctysia:hf-…). La famille NoctysIA officielle est en tête.
// ===================================================================================
(() => {
  const panel = document.getElementById("panel-aistore");
  if (!panel) return;
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const call = async (m, u, b) => (await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined })).json();
  const toast = (t, k) => typeof window.toast === "function" && window.toast(t, k || "info");
  const fmtN = (n) => n >= 1e6 ? (n / 1e6).toFixed(1).replace(".", ",") + " M" : n >= 1e3 ? Math.round(n / 1e3) + " k" : String(n || 0);
  const CATS = [["chat", "Discussion"], ["code", "Code"], ["vision", "Vision"], ["roleplay", "Jeu de rôle"], ["raisonnement", "Raisonnement"],
                ["petits", "Petits modèles"], ["francais", "Français"], ["embeddings", "Mémoire (embeddings)"]];
  const SORTS = [["tendance", "Tendance"], ["telechargements", "Les plus téléchargés"], ["aimes", "Les plus aimés"], ["recents", "Les plus récents"]];
  const AUTHORS = ["huihui-ai", "mradermacher", "bartowski", "unsloth", "TheDrummer", "mlabonne"];
  const st = { q: "", cat: "chat", sort: "tendance", unc: true, fits: true, author: "" };
  try { Object.assign(st, JSON.parse(localStorage.getItem("aiStore") || "{}")); } catch (_) {}
  const save = () => { try { localStorage.setItem("aiStore", JSON.stringify(st)); } catch (_) {} };
  let machine = null, seq = 0, built = false, grid, count;

  // Taille probable en 4 bits (Go) d'après le nombre de paramètres : sert seulement au filtre « tient sur ma carte »
  const est = (m) => m.params_b ? m.params_b * 0.62 + 0.6 : null;
  function fitLevel(gb) {
    if (!machine || !machine.vram_gb || !gb) return "inconnu";
    const need = gb * 1e9 / 1024 ** 3 + 1.2, room = machine.vram_gb - 0.9;
    if (need <= room) return "gpu";
    return need - room <= Math.max(0, (machine.ram_gb || 0) - 8) ? "mixte" : "trop";
  }
  const FIT = { gpu: "tient sur ta carte", mixte: "déborde sur la RAM", trop: "trop gros", inconnu: "" };

  function build() {
    built = true;
    const inner = mk("div", "panel-inner as-inner");
    const hero = mk("div", "as-hero");
    const ht = mk("div");
    ht.append(mk("h1", "", "Marketplace IA"),
      mk("p", "hint", "Des milliers de modèles de Hugging Face, téléchargés par Ollama sur ton PC. Choisis un rayon, garde ceux qui tiennent sur ta carte, installe-les tels quels ou fais-en un NoctysIA."));
    const mach = mk("div", "as-machine"); hero.append(ht, mach);
    inner.append(hero);
    // Famille officielle
    const fam = mk("div", "as-family");
    const ft = mk("div"); ft.append(mk("strong", "", "La famille NoctysIA"), mk("span", "hint", " — 18 modèles sans filtre, de 0,8 à 120 milliards de paramètres, réglés pour NoctysAI."));
    const go = mk("button", "btn-sm", "Voir et installer"); go.type = "button";
    go.addEventListener("click", () => { document.querySelector('.rail-btn[data-tab="models"]')?.click(); setTimeout(() => document.getElementById("noctys-family")?.scrollIntoView({ behavior: "smooth" }), 300); });
    fam.append(ft, go); inner.append(fam);
    // Barre de recherche
    const bar = mk("div", "as-bar");
    const q = mk("input", "as-search"); q.type = "search"; q.placeholder = "Chercher : qwen, gemma, mistral, llama, deepseek, dolphin…"; q.value = st.q;
    let t; q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { st.q = q.value.trim(); save(); search(); }, 450); });
    const sort = mk("select", "as-sort"); SORTS.forEach(([k, l]) => { const o = mk("option", "", l); o.value = k; if (k === st.sort) o.selected = true; sort.append(o); });
    sort.addEventListener("change", () => { st.sort = sort.value; save(); search(); });
    const chk = (label, key) => { const l = mk("label", "as-chk"); const c = mk("input"); c.type = "checkbox"; c.checked = st[key]; c.addEventListener("change", () => { st[key] = c.checked; save(); key === "fits" ? paint(lastItems) : search(); }); l.append(c, " " + label); return l; };
    bar.append(q, sort, chk("Sans filtre (abliterated)", "unc"), chk("Tient sur ma carte", "fits"));
    inner.append(bar);
    const cats = mk("div", "as-cats");
    CATS.forEach(([k, l]) => { const b = mk("button", "as-cat" + (st.cat === k ? " on" : ""), l); b.type = "button"; b.dataset.k = k;
      b.addEventListener("click", () => { st.cat = k; save(); cats.querySelectorAll(".as-cat").forEach(x => x.classList.toggle("on", x.dataset.k === k)); search(); }); cats.append(b); });
    inner.append(cats);
    const auth = mk("div", "as-authors"); auth.append(mk("span", "hint", "Créateurs :"));
    ["", ...AUTHORS].forEach(a => { const b = mk("button", "as-author" + (st.author === a ? " on" : ""), a || "Tous"); b.type = "button"; b.dataset.a = a;
      b.addEventListener("click", () => { st.author = a; save(); auth.querySelectorAll(".as-author").forEach(x => x.classList.toggle("on", x.dataset.a === a)); search(); }); auth.append(b); });
    inner.append(auth);
    count = mk("div", "hint as-count");
    grid = mk("div", "as-grid");
    inner.append(count, grid);
    inner.append(mk("p", "hint as-foot", "Les modèles appartiennent à leurs auteurs, sous leur propre licence (affichée avant l'installation). « Sans filtre » : versions dont les refus ont été retirés ; tu restes responsable de leur usage."));
    panel.append(inner);
  }

  let lastItems = [];
  async function search() {
    const my = ++seq;
    grid.innerHTML = ""; for (let i = 0; i < 8; i++) grid.append(mk("div", "as-card mk-ghost"));
    count.textContent = "Recherche sur Hugging Face…";
    if (!machine) { try { machine = (await call("GET", "/models/catalog")).machine || {}; } catch (_) { machine = {}; } }
    panel.querySelector(".as-machine").textContent = machine.vram_gb ? `${machine.gpu || "Carte graphique"} · ${String(machine.vram_gb).replace(".", ",")} Go · ${String(machine.ram_gb || "?").replace(".", ",")} Go de RAM` : "";
    let d;
    try { d = await call("GET", `/market/models?q=${encodeURIComponent(st.q)}&uncensored=${st.unc}&sort=${st.sort}&cat=${st.cat}&author=${encodeURIComponent(st.author)}&limit=48`); }
    catch (e) { d = { items: [], error: "Le serveur ne répond pas." }; }
    if (my !== seq) return;
    if (d.error) { grid.innerHTML = ""; count.textContent = d.error; const r = mk("button", "btn-sm as-retry", "Réessayer"); r.type = "button"; r.addEventListener("click", search); grid.append(r); return; }
    lastItems = d.items || [];
    paint(lastItems);
  }

  function paint(items) {
    grid.innerHTML = "";
    const shown = items.filter(m => !st.fits || fitLevel(est(m)) !== "trop");
    count.textContent = `${shown.length} modèle(s)` + (items.length > shown.length ? ` · ${items.length - shown.length} masqué(s) car trop gros pour ta carte` : "");
    if (!shown.length) grid.append(mk("div", "mk-empty", "Rien ici : change de rayon, de créateur ou décoche « Tient sur ma carte »."));
    shown.forEach(m => grid.append(card(m)));
  }

  function card(m) {
    const c = mk("div", "as-card");
    const [owner, name] = m.id.split("/");
    const top = mk("div", "as-top");
    try { top.append(window.Logo.model(m.id, 34)); } catch (_) {}
    const tt = mk("div", "as-tt"); tt.append(mk("strong", "", name), mk("span", "", owner)); top.append(tt);
    c.append(top);
    const tags = mk("div", "as-tags");
    if (m.params_b) tags.append(mk("span", "as-tag", m.active_b ? `${m.params_b} B (MoE, ${m.active_b} B actifs)` : `${m.params_b} milliards`));
    if (m.uncensored) tags.append(mk("span", "as-tag unc", "sans filtre"));
    const lvl = fitLevel(est(m)); if (FIT[lvl]) tags.append(mk("span", "as-tag fit-" + lvl, FIT[lvl]));
    c.append(tags, mk("div", "as-stats", `⬇ ${fmtN(m.downloads)} · ♥ ${fmtN(m.likes)}${m.updated ? " · " + m.updated : ""}`));
    const body = mk("div", "as-body"); body.hidden = true;
    const open = mk("button", "btn-sm", "Choisir la taille"); open.type = "button";
    open.addEventListener("click", async () => {
      body.hidden = !body.hidden; open.textContent = body.hidden ? "Choisir la taille" : "Fermer";
      if (!body.hidden && !body.childElementCount) await files(m, body);
    });
    const link = mk("a", "hint as-link", "Hugging Face ↗"); link.href = m.url; link.target = "_blank"; link.rel = "noopener";
    const acts = mk("div", "as-acts"); acts.append(open, link);
    c.append(acts, body);
    return c;
  }

  async function files(m, body) {
    body.append(mk("p", "hint", "Lecture des fichiers…"));
    let d; try { d = await call("GET", `/market/model-files?repo=${encodeURIComponent(m.id)}`); } catch (e) { d = { error: "Le serveur ne répond pas." }; }
    body.innerHTML = "";
    if (d.error) { body.append(mk("p", "mk-note", d.error)); return; }
    if (d.license) body.append(mk("p", "hint", "Licence : " + d.license));
    const qs = d.quants || [];
    if (!qs.length) { body.append(mk("p", "hint", "Pas de fichier GGUF dans ce dépôt.")); return; }
    const best = [...qs].reverse().find(x => fitLevel(x.size_gb) === "gpu");
    qs.forEach(x => {
      const lvl = fitLevel(x.size_gb);
      const r = mk("div", "as-q fit-" + lvl + (best && best.quant === x.quant ? " best" : ""));
      r.append(mk("b", "", x.quant), mk("span", "", `${String(x.size_gb).replace(".", ",")} Go`), mk("small", "", FIT[lvl] + (best && best.quant === x.quant ? " · conseillé" : "")));
      const inst = mk("button", "ghost-btn btn-sm", "Installer"); inst.type = "button";
      inst.addEventListener("click", async () => { inst.disabled = true; const r2 = await call("POST", "/models/pull", { name: x.pull }); toast(r2.result || r2.error, r2.error ? "error" : "success"); });
      const nx = mk("button", "btn-sm", "En faire un NoctysIA"); nx.type = "button";
      nx.title = "Télécharge ce modèle puis crée noctysia:hf-… avec la personnalité sans sermon et les réglages de vitesse de NoctysAI";
      nx.addEventListener("click", async () => {
        nx.disabled = true;
        const kind = { code: "code", vision: "vision", roleplay: "roleplay", raisonnement: "raisonnement" }[st.cat] || "chat";
        const res = await call("POST", "/models/noctys/from-hf", { pull: x.pull, kind });
        toast(res.result, res.ok ? "success" : "error");
        if (res.ok) follow(res.key, nx);
        else nx.disabled = false;
      });
      r.append(inst, nx);
      body.append(r);
    });
  }

  function follow(key, btn) {
    const tick = async () => {
      let j; try { j = (await call("GET", `/models/noctys/job?key=${encodeURIComponent(key)}`)).job; } catch (_) {}
      if (!j) return setTimeout(tick, 2000);
      btn.textContent = j.status === "telechargement" ? `Téléchargement ${j.pct || 0} %` : j.status === "creation" ? "Création…" : j.status === "pret" ? "✓ Prêt" : j.status === "erreur" ? "Échec" : "En attente…";
      if (j.status === "pret") { toast(`${j.name || "Modèle"} est prêt : choisis-le dans le sélecteur de modèle.`, "success"); window.refreshModels && window.refreshModels(); return; }
      if (j.status === "erreur") { toast("Échec : " + (j.error || ""), "error"); btn.disabled = false; return; }
      setTimeout(tick, 1500);
    };
    tick();
  }

  function show() { if (!built) build(); search(); }
  document.querySelector('.rail-btn[data-tab="aistore"]')?.addEventListener("click", () => setTimeout(show, 30));
  if (panel.classList.contains("active")) show();
  window.AIStore = { show };
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([{ group: "Modèles", icon: "🛒", label: "Ouvrir la Marketplace IA (Hugging Face)", run: () => document.querySelector('.rail-btn[data-tab="aistore"]')?.click() }]);
})();
