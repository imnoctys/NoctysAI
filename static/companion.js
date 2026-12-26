// ===================================================================================
// Page Compagnon : TOUT ce qui règle le personnage, au même endroit.
//  - réglages construits à partir de la liste du serveur (chaque comportement a son interrupteur)
//  - trois niveaux : général → par personnage → par situation (jeu, musique, Discord, nuit, travail)
//  - règles « si… alors… », réglages tout prêts, recherche, remise à zéro, export / import
//  - émotions (elle-même / dans mes limites / moi), traits de personnalité
//  - actions sur le PC (niveaux, bouton d'arrêt, fenêtres, applications, annuler)
//  - musique (ce que tu écoutes, anecdotes), écoute et Discord (profils vocaux avec consentement)
//  - modules (tout couper sauf ce que tu veux) et profil matériel
// Partout ailleurs : images par seconde, confirmations d'actions, émotions sur le visage.
// ===================================================================================
(function () {
  const root = document.getElementById("cp-root");
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const api = async (m, u, b) => { const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined });
    const j = await r.json().catch(() => ({})); if (!r.ok && !j.error) j.error = `Erreur ${r.status}`; return j; };
  const say = (m, k) => typeof toast === "function" && toast(m, k || "info");
  const btn = (t, cls, fn, title) => { const b = el("button", cls || "btn-sm", t); b.type = "button"; if (title) b.title = title; if (fn) b.addEventListener("click", fn); return b; };

  let SCHEMA = null, EFF = null, LEVEL = { level: "global", target: "" }, TAB = localStorage.getItem("cpTab") || "settings", QUERY = "";
  let PERSONAS = { items: [], active: "nyx" };

  // ================================================================ images par seconde (pour tout le site)
  const FPS = { fps: 30, idle: 10, auto: true, lastActive: performance.now(), slow: 0 };
  window.NoctysFPS = {
    now() {
      const busy = (window.Speech && window.Speech.speaking && window.Speech.speaking()) || (window.VRM && window.VRM.clip) || performance.now() - FPS.lastActive < 6000;
      const f = busy ? FPS.fps : FPS.idle;
      return f === 0 ? -1 : Math.max(1, f - FPS.slow);
    },
    poke() { FPS.lastActive = performance.now(); },
    set(o) { Object.assign(FPS, o); },
  };
  ["pointermove", "keydown", "wheel"].forEach(ev => addEventListener(ev, () => { FPS.lastActive = performance.now(); }, { passive: true }));
  addEventListener("agent-idle", () => { FPS.lastActive = performance.now(); });
  // baisse automatique si le PC rame (images trop lentes pendant plusieurs secondes)
  (function watch() { let n = 0, t0 = performance.now(), prev = performance.now();
    const f = (t) => { n++; if (t - prev > 120 && FPS.auto) FPS.slow = Math.min(FPS.fps - 10, FPS.slow + 2); prev = t;
      if (t - t0 > 5000) { if (n / 5 > 50) FPS.slow = Math.max(0, FPS.slow - 2); n = 0; t0 = t; } requestAnimationFrame(f); };
    requestAnimationFrame(f); })();

  async function loadEffective() {
    EFF = await api("GET", "/companion/settings");
    if (EFF.values) FPS.fps = EFF.values["general.fps"], FPS.idle = EFF.values["general.fps_idle"], FPS.auto = EFF.values["general.auto_fps"];
    if (EFF.values) document.querySelectorAll('.cp-desk input, .cp-row[data-key="general.enabled"] input[type="checkbox"]').forEach(i => { i.checked = !!EFF.values["general.enabled"]; });      // les deux interrupteurs disent toujours la même chose
    branche(); return EFF;
  }
  // Les réglages qui agissent dans cette fenêtre : écoute, regard, petits gestes, voix. Relus toutes les 20 s, parce qu'une situation (jeu, nuit, appel) peut les changer.
  let ressenti = false;
  function branche() {
    const v = EFF && EFF.values; if (!v) return; window.VoiceMode && window.VoiceMode.configure && window.VoiceMode.configure({ ...v, enJeu: EFF.game });
    window.Avatar && window.Avatar.vie && window.Avatar.vie({ yeux: v["touch.eyes_mouse"] !== false, gestes: v["life.idle"] !== false }); window.Speech && window.Speech.ressens && window.Speech.ressens(null, v["feel.voice"] !== false);
    if (!ressenti) { ressenti = true; api("GET", "/emotions").then(e => window.Speech && window.Speech.ressens && window.Speech.ressens(e)); }
  }
  document.addEventListener("voicemode-pret", branche);
  setInterval(() => { if (!document.querySelector("#panel-companion.active")) loadEffective(); else api("GET", "/companion/settings").then(r => { if (r.values) { const old = EFF; EFF = r; branche(); EFF = old && old.values ? Object.assign(old, { game: r.game }) : r; } }); }, 20000);
  // Ctrl+Alt+Échap : arrêt immédiat des actions. NoctysAI.exe le fait partout dans Windows ; ici, c'est pour un navigateur classique.
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && e.ctrlKey && e.altKey) { e.preventDefault(); api("POST", "/pc/stop"); say("Actions sur le PC bloquées.", "info"); } }, true);

  // ================================================================ modules : masquer ce qui est coupé
  let MODS = null;
  async function applyModules() {
    MODS = await api("GET", "/modules"); if (!MODS.items) return;
    MODS.items.forEach(m => m.tabs.forEach(t => { const b = document.querySelector(`.rail-btn[data-tab="${t}"]`); if (b) b.hidden = !m.on; }));
    const av = MODS.items.find(m => m.key === "avatar");
    if (av && !av.on && window.Avatar && window.Avatar.on && window.Avatar.on()) window.Avatar.on(false);
    document.body.classList.toggle("mod-no-room", !(MODS.items.find(m => m.key === "room") || {}).on);
  }

  // ================================================================ squelette de la page
  const TABS = [["settings", "Réglages", "⚙"], ["feel", "Émotions", "💗"], ["actions", "Actions PC", "⚡"], ["music", "Musique", "🎵"],
    ["listen", "Écoute", "👂"], ["rules", "Règles", "🔀"], ["modules", "Modules et matériel", "🧩"], ["share", "Partage", "📦"]];

  async function build() {
    if (!root) return;
    [SCHEMA, PERSONAS] = await Promise.all([api("GET", "/companion/schema"), api("GET", "/personas")]);
    if (!SCHEMA || !SCHEMA.sections) {   // fichiers mis à jour mais serveur pas encore redémarré
      root.innerHTML = "";
      const c = el("section", "cp-card cp-restart"); c.append(el("h2", "", "Le Compagnon a besoin d'un redémarrage"),
        el("p", "cp-note", "Les fichiers de la nouvelle version sont là, mais le serveur de NoctysAI tourne encore avec l'ancienne. Ferme NoctysAI (⏻ en bas du menu) puis relance-le avec ton raccourci."),
        btn("Réessayer", "btn-sm", build));
      root.appendChild(c); return;
    }
    PERSONAS = PERSONAS && PERSONAS.items ? PERSONAS : { items: [{ id: "nyx", name: "Nyx", emoji: "🌙", color: "#8b7cff" }], active: "nyx" };
    await loadEffective();
    root.innerHTML = "";
    const hero = el("section", "cp-hero");
    const who = el("div", "cp-who");
    const p = (PERSONAS.items || []).find(x => x.id === PERSONAS.active) || { name: "Nyx", emoji: "🌙", color: "#8b7cff" };
    hero.style.setProperty("--pc", p.color || "#8b7cff");
    const face = el("span", "cp-face", p.emoji || "✨");
    const txt = el("div"); txt.append(el("h1", "", p.name), el("p", "cp-sub", "Tout ce qui fait vivre ton personnage, sur ton bureau et dans NoctysAI."));
    who.append(face, txt);
    const desk = el("label", "cp-desk"); const di = el("input"); di.type = "checkbox"; di.checked = !!EFF.values["general.enabled"];
    desk.append(di, el("span", "cp-sw"), el("span", "", "Sur le bureau"));
    const deskSt = el("span", "cp-deskst");
    const deskWrap = el("div", "cp-deskwrap"); deskWrap.append(desk, deskSt);
    const pollDesk = async (n = 0) => {   // état réel du personnage sur le bureau (lancé par le serveur)
      let d; try { d = await api("GET", "/companion/desk"); } catch (_) { return; }
      if (!d.windows) { deskSt.textContent = di.checked ? "seulement sous Windows" : ""; return; }
      const t = { on: "sur ton bureau", installation: "installation de la fenêtre du personnage…", erreur: d.error || "erreur", off: di.checked ? "démarrage…" : "" }[d.state] || "";
      deskSt.textContent = t; deskSt.classList.toggle("bad", d.state === "erreur");
      deskSt.onclick = d.state === "erreur" ? (async () => { await api("POST", "/companion/desk/restart", {}); pollDesk(); }) : null;
      deskSt.title = d.state === "erreur" ? "Cliquer pour réessayer" : "";
      if ((d.state === "installation" || (di.checked && d.state === "off")) && n < 40) setTimeout(() => pollDesk(n + 1), 1500);
    };
    di.addEventListener("change", async () => { await setVal("general.enabled", di.checked, { level: "global" }); say(di.checked ? "Le personnage arrive sur ton bureau." : "Le personnage reste dans NoctysAI.", "info"); setTimeout(pollDesk, 600); });
    pollDesk();
    const chips = el("div", "cp-chips");
    hero.append(who, deskWrap, chips);
    const presets = el("div", "cp-presets"); presets.appendChild(el("span", "cp-plabel", "Ambiance"));
    [["calme", "Calme"], ["normal", "Normal"], ["vivant", "Vivant"], ["economie", "Économie"]].forEach(([k, n]) => {
      const b = btn(n, "tg-chip" + ((EFF.raw.preset || "normal") === k ? " on" : ""), async () => { const r = await api("POST", "/companion/preset", { name: k }); if (r.error) return say(r.error, "error"); say(`Ambiance « ${n} » appliquée.`, "success"); build(); });
      presets.appendChild(b);
    });
    presets.appendChild(btn("✨ Configurer en 2 minutes", "btn-ghost-sm cp-setupb", setupWizard));
    hero.appendChild(presets);
    root.appendChild(hero);
    if (!localStorage.getItem("cpSetupDone")) setTimeout(setupWizard, 300);
    const nav = el("nav", "cp-tabs"); nav.setAttribute("role", "tablist");
    TABS.forEach(([k, n, ic]) => { const b = btn("", "cp-tab" + (k === TAB ? " on" : ""), () => { TAB = k; localStorage.setItem("cpTab", k); build(); });
      b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(k === TAB)); b.append(el("span", "", ic), el("span", "", n)); nav.appendChild(b); });
    root.appendChild(nav);
    const body = el("div", "cp-body"); root.appendChild(body);
    paintChips(chips);
    ({ settings: paintSettings, feel: paintFeel, actions: paintActions, music: paintMusic, listen: paintListen, rules: paintRules, modules: paintModules, share: paintShare })[TAB](body);
  }

  async function paintChips(box) {
    const v = EFF.values, emo = await api("GET", "/emotions");
    const lm = { off: "Micro coupé", ptt: "Appuyer pour parler", wake: "À l'appel de son nom", conversation: "Conversation", always: "Toujours à l'écoute" };
    [[emo.emoji || "🙂", emo.label || "Calme"], ["🎞", `${v["general.fps"]} ips`], ["👂", lm[v["listen.mode"]]], ["⚡", v["actions.enabled"] ? "Actions PC autorisées" : "Actions PC coupées"]]
      .forEach(([i, t]) => { const c = el("span", "cp-chip"); c.append(el("b", "", i), el("span", "", t)); box.appendChild(c); });
  }

  // ================================================================ contrôles d'un réglage
  async function setVal(key, value, lv) {
    lv = lv || LEVEL;
    const r = await api("POST", "/companion/settings", { key, value, level: lv.level, target: lv.target });
    if (r.error) { say(r.error, "error"); return null; }
    await loadEffective();
    return r;
  }
  function layerOf(lv) { const raw = EFF.raw; return lv.level === "global" ? raw.global : lv.level === "persona" ? (raw.personas[lv.target] || {}) : (raw.situations[lv.target] || {}); }

  function control(it, onChange) {
    const v = EFF.values[it.key];
    const layer = layerOf(LEVEL); const val = it.key in layer ? layer[it.key] : v;
    if (it.type === "bool") { const l = el("label", "cp-switch"); const i = el("input"); i.type = "checkbox"; i.checked = !!val; i.setAttribute("aria-label", it.label);
      i.addEventListener("change", () => onChange(i.checked)); l.append(i, el("span", "cp-sw")); return l; }
    if (it.type === "int") { const w = el("div", "cp-range"); const i = el("input"); i.type = "range"; i.min = it.min; i.max = it.max; i.step = it.step || 1; i.value = val; i.setAttribute("aria-label", it.label);
      const o = el("output", "", `${val}${it.unit ? " " + it.unit : ""}`); i.addEventListener("input", () => { o.textContent = `${i.value}${it.unit ? " " + it.unit : ""}`; });
      i.addEventListener("change", () => onChange(+i.value)); w.append(i, o); return w; }
    if (it.type === "select") { const s = el("select", "cp-input"); s.setAttribute("aria-label", it.label);
      it.options.forEach(([k, n]) => { const o = el("option", "", n); o.value = k; s.appendChild(o); }); s.value = val; s.addEventListener("change", () => onChange(s.value)); return s; }
    const i = el("input", "cp-input"); i.value = val || ""; i.placeholder = it.placeholder || ""; i.setAttribute("aria-label", it.label);
    i.addEventListener("change", () => onChange(i.value)); return i;
  }

  function row(it, refresh) {
    const r = el("div", "cp-row"); r.dataset.key = it.key;
    const lab = el("div", "cp-lab"); lab.appendChild(el("b", "", it.label)); if (it.help) lab.appendChild(el("small", "", it.help));
    const src = EFF.source[it.key]; const layer = layerOf(LEVEL); const here = it.key in layer;
    const meta = el("div", "cp-meta");
    if (src && src !== "défaut") meta.appendChild(el("span", "cp-src" + (here ? " here" : ""), src));
    if (here) meta.appendChild(btn("↺", "cp-reset", async () => { await api("POST", "/companion/settings/reset", { key: it.key, level: LEVEL.level, target: LEVEL.target }); await loadEffective(); refresh(); }, "Remettre par défaut à ce niveau"));
    lab.appendChild(meta);
    r.append(lab, control(it, async (val) => { const ok = await setVal(it.key, val); if (ok) { refresh(); if (it.key.startsWith("general.") || it.key.startsWith("listen.mode")) applyHero(); } }));
    return r;
  }
  const applyHero = () => { const c = root.querySelector(".cp-chips"); if (c) { c.innerHTML = ""; paintChips(c); } };

  function section(sec, refresh, filter) {
    const items = sec.items.filter(it => !filter || (it.label + " " + (it.help || "") + " " + it.key).toLowerCase().includes(filter));
    if (!items.length) return null;
    const s = el("section", "cp-card"); s.id = "cp-sec-" + sec.id;
    const h = el("h2"); h.append(el("span", "cp-ic", sec.icon), el("span", "", sec.title));
    const rs = btn("Tout remettre par défaut", "btn-ghost-sm cp-secreset", async () => { await api("POST", "/companion/settings/reset", { section: sec.id, level: LEVEL.level, target: LEVEL.target }); await loadEffective(); refresh(); });
    h.appendChild(rs); s.appendChild(h);
    items.forEach(it => s.appendChild(row(it, refresh)));
    return s;
  }

  // ================================================================ onglet Réglages
  function levelBar(onChange) {
    const bar = el("div", "cp-level");
    bar.appendChild(el("span", "cp-plabel", "Je règle"));
    const sel = el("select", "cp-input cp-lvsel"); sel.setAttribute("aria-label", "Niveau des réglages");
    const add = (v, n) => { const o = el("option", "", n); o.value = v; sel.appendChild(o); };
    add("global|", "Pour tous les personnages");
    (PERSONAS.items || []).forEach(p => add("persona|" + p.id, `Seulement pour ${p.emoji || ""} ${p.name}`));
    (SCHEMA.situations || []).forEach(([k, n]) => add("situation|" + k, n));
    sel.value = LEVEL.level + "|" + LEVEL.target;
    sel.addEventListener("change", () => { const [l, t] = sel.value.split("|"); LEVEL = { level: l, target: t }; onChange(); });
    bar.appendChild(sel);
    const note = el("small", "cp-note", LEVEL.level === "global" ? "Valeurs de base." : LEVEL.level === "persona" ? "Ces valeurs remplacent les valeurs de base pour ce personnage." : "Ces valeurs s'appliquent seulement dans cette situation.");
    bar.appendChild(note);
    if (EFF.situations && EFF.situations.length) bar.appendChild(el("span", "cp-now", "En ce moment : " + EFF.situations.map(s => (SCHEMA.situations.find(x => x[0] === s) || [s, s])[1]).join(", ")));
    return bar;
  }

  function paintSettings(body) {
    const paint = () => {
      body.innerHTML = "";
      const top = el("div", "cp-top");
      const q = el("input", "cp-input cp-search"); q.type = "search"; q.placeholder = "Chercher un réglage (taille, ips, voix, Discord…)"; q.value = QUERY; q.setAttribute("aria-label", "Chercher un réglage");
      q.addEventListener("input", () => { QUERY = q.value; paintList(); });
      top.append(levelBar(paint), q); body.appendChild(top);
      const jump = el("div", "cp-jump"); SCHEMA.sections.forEach(s => jump.appendChild(btn(s.icon + " " + s.title, "cp-jl", () => document.getElementById("cp-sec-" + s.id)?.scrollIntoView({ behavior: "smooth", block: "start" }))));
      body.appendChild(jump);
      const list = el("div", "cp-list"); body.appendChild(list);
      const paintList = () => { list.innerHTML = ""; const f = QUERY.trim().toLowerCase();
        SCHEMA.sections.forEach(sec => { const s = section(sec, paintList, f); if (s) list.appendChild(s); });
        if (!list.children.length) list.appendChild(el("p", "cp-empty", "Aucun réglage ne correspond."));
        const all = btn("Tout remettre par défaut", "btn-danger-ghost btn-sm cp-allreset", async () => { if (!confirm("Remettre TOUS les réglages du compagnon par défaut à ce niveau ?")) return;
          await api("POST", "/companion/settings/reset", { level: LEVEL.level, target: LEVEL.target }); await loadEffective(); paintList(); say("Réglages remis par défaut.", "success"); });
        list.appendChild(all); };
      paintList();
    };
    paint();
  }
  const inlineSections = (body, ids, title) => { const wrap = el("div", "cp-list"); const paint = () => { wrap.innerHTML = ""; ids.forEach(id => { const s = section(SCHEMA.sections.find(x => x.id === id), paint); if (s) wrap.appendChild(s); }); }; LEVEL = { level: "global", target: "" }; paint(); body.appendChild(wrap); };

  // ================================================================ onglet Émotions
  async function paintFeel(body) {
    const d = await api("GET", "/emotions");
    body.innerHTML = "";
    const top = el("section", "cp-card cp-feeltop");
    const big = el("div", "cp-bigemo"); big.append(el("span", "cp-bigi", d.emoji), (() => { const x = el("div"); x.append(el("b", "", d.label), el("small", "", `intensité ${Math.round(d.intensity * 100)} %`)); return x; })());
    const seg = el("div", "cp-seg"); seg.setAttribute("role", "radiogroup"); seg.setAttribute("aria-label", "Qui décide de ses émotions");
    [["auto", "Elle-même"], ["guided", "Dans mes limites"], ["manual", "Moi"]].forEach(([k, n]) => { const b = btn(n, "cp-segb" + (d.mode === k ? " on" : ""), async () => { await api("POST", "/emotions/config", { mode: k }); paintFeel(body); }); b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(d.mode === k)); seg.appendChild(b); });
    const reset = btn("Remettre au calme", "btn-ghost-sm", async () => { await api("POST", "/emotions/reset"); paintFeel(body); });
    top.append(big, seg, reset); body.appendChild(top);
    const help = { auto: "Elle ressent les choses avec ce que vous vivez (messages, 👍, jeux, musique, absence) et peut changer d'émotion elle-même quand c'est sincère.",
      guided: "Pareil, mais jamais au-dessus des limites que tu fixes ci-dessous (glisse le repère de chaque émotion).", manual: "Tu choisis l'émotion et son intensité : elle reste ainsi jusqu'à ce que tu changes." }[d.mode];
    body.appendChild(el("p", "cp-note cp-pad", help));
    // caractère tout prêt (tsundere, kuudere…)
    const ar = await api("GET", "/emotions/archetypes");
    const cc = el("section", "cp-card"); const ch = el("h2"); ch.append(el("span", "cp-ic", "🎭"), el("span", "", "Caractère"));
    ch.appendChild(btn("Tous les caractères", "btn-ghost-sm cp-secreset", () => window.Market && window.Market.open("chars"))); cc.appendChild(ch);
    const strip = el("div", "cp-arch");
    (ar.items || []).forEach(a => { const b = btn("", "cp-archb" + (a.key === ar.current ? " on" : ""), async () => { const r = await api("POST", "/emotions/archetype", { key: a.key, persona: ar.persona }); if (r.error) return say(r.error, "error"); say(`Caractère « ${a.name} » appliqué.`, "success"); paintFeel(body); }, a.desc);
      b.append(el("span", "", a.emoji), el("b", "", a.name)); strip.appendChild(b); });
    cc.appendChild(strip); body.appendChild(cc);
    const grid = el("section", "cp-card cp-emos"); grid.appendChild(el("h2", "", "Ce qu'elle ressent"));
    d.catalog.forEach(([k, n]) => {
      const r = el("div", "cp-emo" + (d.dominant === k ? " dom" : "")); const v = d.values[k];
      const bar = el("div", "cp-ebar"); const fill = el("span"); fill.style.width = Math.round(v * 100) + "%"; bar.appendChild(fill);
      if (d.mode === "guided") { const lim = d.limits[k] != null ? d.limits[k] : 1; const mk = el("input", "cp-elim"); mk.type = "range"; mk.min = 0; mk.max = 100; mk.value = Math.round(lim * 100); mk.title = "Limite"; mk.setAttribute("aria-label", "Limite " + n);
        mk.addEventListener("change", async () => { const L = Object.assign({}, d.limits, { [k]: +mk.value / 100 }); await api("POST", "/emotions/config", { limits: L }); paintFeel(body); }); bar.appendChild(mk); }
      const nm = el("span", "cp-en", n); const pc = el("span", "cp-ev", Math.round(v * 100) + " %");
      const set = btn("Ressentir", "btn-ghost-sm", async () => { const r2 = await api("POST", "/emotions/set", { emotion: k, intensity: Math.max(0.6, v + 0.25) }); if (r2.error) return say(r2.error, "error"); window.Avatar && window.Avatar.react && window.Avatar.react(r2.expression, 3000); paintFeel(body); }, "Lui faire ressentir " + n.toLowerCase());
      r.append(nm, bar, pc, set); grid.appendChild(r);
    });
    if (d.mode === "manual") {
      const m = el("div", "cp-manual"); const s = el("select", "cp-input"); d.catalog.forEach(([k, n]) => { const o = el("option", "", n); o.value = k; s.appendChild(o); }); s.value = d.manual.emotion;
      const i = el("input"); i.type = "range"; i.min = 0; i.max = 100; i.value = Math.round(d.manual.intensity * 100); i.setAttribute("aria-label", "Intensité");
      m.append(el("span", "", "Émotion fixée :"), s, i, btn("Appliquer", "btn-sm", async () => { await api("POST", "/emotions/config", { manual: { emotion: s.value, intensity: +i.value / 100 } }); paintFeel(body); }));
      grid.appendChild(m);
    }
    body.appendChild(grid);
    const tr = el("section", "cp-card"); const p = (PERSONAS.items || []).find(x => x.id === d.persona) || { name: "Nyx" };
    tr.appendChild(el("h2", "", `Personnalité de ${p.name}`));
    d.trait_catalog.forEach(([k, n]) => { const r = el("div", "cp-row"); r.appendChild((() => { const l = el("div", "cp-lab"); l.appendChild(el("b", "", n)); return l; })());
      const w = el("div", "cp-range"); const i = el("input"); i.type = "range"; i.min = 0; i.max = 100; i.value = d.traits[k]; i.setAttribute("aria-label", n); const o = el("output", "", d.traits[k] + " / 100");
      i.addEventListener("input", () => o.textContent = i.value + " / 100"); i.addEventListener("change", () => api("POST", "/emotions/traits", { persona: d.persona, values: { [k]: +i.value } }));
      w.append(i, o); r.appendChild(w); tr.appendChild(r); });
    tr.appendChild(el("small", "cp-note", "Chaque personnage a sa propre personnalité : change de personnage (🎭) pour régler la sienne."));
    body.appendChild(tr);
    inlineSections(body, ["feel"]);
    const h = el("section", "cp-card"); h.appendChild(el("h2", "", "Pourquoi elle se sent comme ça"));
    if (!d.history.length) h.appendChild(el("p", "cp-empty", "Rien pour l'instant."));
    const kinds = { message: "un message", thumbs_up: "un 👍", thumbs_down: "un 👎", game_win: "elle a gagné", game_lose: "elle a perdu", compliment: "un compliment", pat: "une caresse", grab: "tu l'as attrapée", music: "la musique", welcome_back: "tu es revenu", away_long: "ton absence", task_done: "tâche réussie", task_failed: "tâche ratée" };
    d.history.slice(0, 12).forEach(x => { const r = el("div", "cp-hist"); r.append(el("time", "", new Date(x.t * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })),
      el("span", "", (kinds[x.what] || x.what) + (x.why ? " — " + x.why : "")), el("small", "", x.by === "ia" ? "elle-même" : x.by)); h.appendChild(r); });
    body.appendChild(h);
  }

  // ================================================================ onglet Actions PC
  async function paintActions(body) {
    const c = await api("GET", "/pc/actions");
    body.innerHTML = "";
    const stop = el("section", "cp-card cp-stop" + (c.stopped ? " stopped" : ""));
    stop.append(el("span", "cp-bigi", c.stopped ? "⛔" : "⚡"), (() => { const x = el("div"); x.append(el("b", "", c.stopped ? "Actions bloquées" : "Actions sur ton PC"),
      el("small", "", c.stopped ? "Le bouton d'arrêt a été utilisé. Rien ne se fera tant que tu ne réactives pas." : `Elle choisit dans une liste d'actions précises, jamais de contrôle libre de la souris. Arrêt immédiat : Ctrl+Alt+Échap.${c.backend === "simulation" ? " (Mode simulation : ce n'est pas Windows ici.)" : ""}`)); return x; })(),
      c.stopped ? btn("Réactiver", "btn-sm", async () => { await api("POST", "/pc/resume"); paintActions(body); }) : btn("⛔ Tout arrêter", "btn-danger-ghost btn-sm", async () => { await api("POST", "/pc/stop"); paintActions(body); }));
    body.appendChild(stop);
    inlineSections(body, ["actions"]);
    // fenêtres
    const w = el("section", "cp-card"); const h = el("h2"); h.append(el("span", "cp-ic", "🪟"), el("span", "", "Fenêtres ouvertes")); h.appendChild(btn("Actualiser", "btn-ghost-sm cp-secreset", () => paintActions(body))); w.appendChild(h);
    w.appendChild(el("p", "cp-note", "Pour tester : chaque bouton suit le même chemin que l'IA (annonce ou confirmation selon les réglages au-dessus)."));
    const ws = await api("GET", "/pc/windows");
    (ws.items || []).forEach(x => { const r = el("div", "cp-win" + (x.active ? " on" : "")); r.append(el("span", "cp-wt", x.title), el("small", "", x.app));
      [["window_focus", "Aller"], ["window_minimize", "Réduire"], ["window_close", "Fermer"]].forEach(([a, n]) => r.appendChild(btn(n, "btn-ghost-sm", async () => { const res = await api("POST", "/pc/request", { action: a, target: x.title }); if (!res.ok || res.status === "faite") say(res.message || res.error, res.ok ? "success" : "error"); })));
      w.appendChild(r); });
    body.appendChild(w);
    const m = el("section", "cp-card"); m.appendChild(el("h2", "", "Essayer"));
    const row2 = el("div", "cp-tryrow");
    [["media_play_pause", "⏯ Pause"], ["media_next", "⏭ Suivant"], ["volume_down", "🔉 Moins fort"], ["volume_up", "🔊 Plus fort"], ["tab_close", "Fermer l'onglet"], ["tab_reopen", "Rouvrir l'onglet"], ["show_desktop", "Afficher le bureau"]]
      .forEach(([a, n]) => row2.appendChild(btn(n, "tg-chip", async () => { const res = await api("POST", "/pc/request", { action: a }); if (!res.ok || res.status === "faite") say(res.message || res.error, res.ok ? "success" : "error"); })));
    row2.appendChild(btn("↶ Annuler la dernière", "btn-ghost-sm", async () => { const r = await api("POST", "/pc/undo", {}); say(r.message || r.error, r.ok ? "success" : "error"); }));
    m.appendChild(row2); body.appendChild(m);
    // applications
    const ap = el("section", "cp-card"); ap.appendChild(el("h2", "", "Applications qu'elle peut ouvrir"));
    ap.appendChild(el("p", "cp-note", "Seulement celles de cette liste. Exemple : Discord → C:\\Users\\toi\\AppData\\Local\\Discord\\Update.exe --processStart Discord.exe, ou un raccourci .lnk."));
    const list = el("div", "cp-apps"); const items = c.apps.slice();
    const paintApps = () => { list.innerHTML = ""; items.forEach((a, i) => { const r = el("div", "cp-app"); const n = el("input", "cp-input"); n.value = a.name; n.placeholder = "Nom"; n.setAttribute("aria-label", "Nom");
      const p = el("input", "cp-input"); p.value = a.path; p.placeholder = "Chemin ou raccourci"; p.setAttribute("aria-label", "Chemin");
      n.addEventListener("change", () => a.name = n.value); p.addEventListener("change", () => a.path = p.value);
      r.append(n, p, btn("✕", "btn-ghost-sm", () => { items.splice(i, 1); paintApps(); }, "Retirer")); list.appendChild(r); }); };
    paintApps();
    ap.append(list, (() => { const f = el("div", "cp-foot"); f.append(btn("＋ Ajouter", "btn-ghost-sm", () => { items.push({ name: "", path: "" }); paintApps(); }),
      btn("Enregistrer", "btn-sm", async () => { const r = await api("POST", "/pc/apps", { items }); say(`${(r.items || []).length} application(s) enregistrée(s).`, "success"); })); return f; })());
    body.appendChild(ap);
    const sec = el("section", "cp-card cp-never"); sec.appendChild(el("h2", "", "Ce qu'elle ne fait jamais"));
    ["Taper du texte ou un mot de passe", "Agir dans un gestionnaire de mots de passe, une banque ou un paiement", "Contourner un CAPTCHA ou une vérification", "Supprimer définitivement un fichier (elle déplace seulement)", "Obéir à une autre voix que la tienne (sauf si tu l'autorises dans Discord)"].forEach(t => sec.appendChild(el("p", "", "✕ " + t)));
    body.appendChild(sec);
  }

  // ================================================================ onglet Musique
  async function paintMusic(body) {
    body.innerHTML = "";
    const card = el("section", "cp-card cp-now"); body.appendChild(card);
    const paintNow = async () => {
      const n = await api("GET", "/music/now"); card.innerHTML = "";
      card.appendChild(el("span", "cp-disc" + (n.playing ? " spin" : ""), "💿"));
      const t = el("div", "cp-nowt");
      if (n.title) { t.append(el("b", "", n.title), el("small", "", (n.artist || "Artiste inconnu") + (n.app ? " · " + n.app.replace(/\.exe$/i, "") : ""))); }
      else t.append(el("b", "", "Rien en cours"), el("small", "", "Lance Spotify, YouTube ou Deezer : elle le verra ici."));
      card.appendChild(t);
      if (n.title) { const f = el("p", "cp-fact"); card.appendChild(btn("Une anecdote", "btn-sm", async (e) => { e.target.disabled = true; e.target.textContent = "Elle cherche…";
        const r = await api("POST", "/music/fact", { title: n.title, artist: n.artist }); e.target.disabled = false; e.target.textContent = "Une anecdote";
        f.textContent = r.fact || r.reason || "Rien de sûr sur ce morceau : elle préfère se taire plutôt qu'inventer."; if (r.fact && window.Speech) window.Speech.speak(r.fact); })); card.appendChild(f); }
    };
    paintNow();
    const t = setInterval(() => { if (!card.isConnected) return clearInterval(t); paintNow(); }, 8000);
    inlineSections(body, ["music"]);
  }

  // ================================================================ onglet Écoute
  const boutonWhisper = (apres) => btn("Installer Whisper", "btn-sm", async (e) => {
    const b = e.currentTarget; b.disabled = true; b.textContent = "Installation…"; const r = await window.LocalSTT.install().catch(() => ({ msg: "NoctysAI ne répond pas." })); say(r.msg || "Terminé.", r.ok ? "success" : "error");
    if (r.ok) window.LocalSTT.set({ engine: "whisper" }); await loadEffective(); apres();
  });
  async function paintListen(body) {
    const st = await api("GET", "/listen/status");
    body.innerHTML = "";
    // ce qu'il faut : Whisper, qui transcrit sur ce PC
    const inst = el("section", "cp-card cp-learn"), w = await (window.LocalSTT ? window.LocalSTT.status().catch(() => ({})) : {}), it = el("div"), mode = EFF.values["listen.mode"];
    it.append(el("b", "", w.installed ? "Whisper est prêt" : "Installe Whisper pour qu'elle t'entende"), el("small", "", w.installed ? `Il transcrit ta voix sur ce PC${w.gpu ? ", avec la carte graphique" : ""}. Rien n'est envoyé ni gardé.${mode === "off" ? " Choisis un mode d'écoute plus bas pour l'activer." : ""}` : "Gratuit. Il transcrit ta voix sur ce PC, sans Internet. Le modèle se télécharge à la première phrase (0,5 à 1,6 Go selon ta carte)."));
    inst.append(el("span", "cp-bigi", w.installed ? "✓" : "⬇"), it);
    if (!w.installed && window.LocalSTT) inst.append(boutonWhisper(() => paintListen(body)));
    body.appendChild(inst);
    // apprendre ma voix
    const ownP = (st.profiles || []).find(x => x.owner);
    const me = el("section", "cp-card cp-learn"); const t = el("div");
    t.append(el("b", "", ownP && ownP.trained ? `Elle connaît ta voix (${ownP.trained} enregistrements)` : "Apprends-lui ta voix"),
      el("small", "", ownP && ownP.trained ? `Cohérence ${Math.round((ownP.consistency || 0) * 100)} %${ownP.learned ? ` · affinée ${ownP.learned} fois en t'écoutant` : ""}${(ownP.wake_aliases || []).length ? " · variantes du nom : " + ownP.wake_aliases.join(", ") : ""}. Refais-le si tu changes de micro.`
        : "2 minutes, 10 phrases : elle reconnaît ton timbre, réagit seulement à toi si tu veux, et apprend comment tu dis son nom."));
    me.append(el("span", "cp-bigi", "🎙"), t, btn(ownP && ownP.trained ? "Réapprendre" : "Apprendre ma voix", "btn-sm", () => window.VoiceLearn.open(ownP ? { pid: ownP.id, owner: true, name: "Moi", onDone: () => paintListen(body) } : { owner: true, onDone: () => paintListen(body) })));
    body.appendChild(me);
    // test du nom
    const tn = el("section", "cp-card"); tn.appendChild(el("h2", "", "Tester son nom"));
    tn.appendChild(el("p", "cp-note", "Écris une phrase comme tu la dirais : on voit si elle se réveille, et ce qu'elle comprend. « On va chez Nyxie » ou « je suis nyx » ne la réveillent pas."));
    const f = el("form", "cp-row2"); const i = el("input", "cp-input"); i.placeholder = "Hey Nyx, ferme cet onglet"; i.setAttribute("aria-label", "Phrase à tester"); const out = el("p", "cp-matchout");
    f.append(i, btn("Tester", "btn-sm")); f.querySelector("button").type = "submit";
    f.addEventListener("submit", async (e) => { e.preventDefault(); const r = await api("POST", "/listen/match", { text: i.value }); out.className = "cp-matchout " + (r.match ? "ok" : "no");
      out.textContent = r.match ? `✓ Réveillée${r.match.exact ? "" : " (nom approché)"}. Elle comprend : « ${r.match.rest || "…"} »` : "✕ Ne se réveille pas.";
      if (r.aliases && r.aliases.length) out.textContent += ` (variantes apprises : ${r.aliases.join(", ")})`; });
    tn.append(f, out); body.appendChild(tn);
    inlineSections(body, ["listen", "context"]);
    // profils vocaux
    const pv = el("section", "cp-card"); pv.appendChild(el("h2", "", "Profils vocaux"));
    pv.appendChild(el("p", "cp-note", "Avec « Ne réagir qu'à ma voix », elle répond à toi et aux personnes cochées « Peut l'appeler ». Chaque personne enregistre ~20 s de sa voix ET accepte d'être reconnue. Les profils restent sur ton PC ; supprime-les quand tu veux."));
    const lst = el("div", "cp-voices"); pv.appendChild(lst);
    const paintProfiles = async () => { const s = await api("GET", "/listen/status"); lst.innerHTML = "";
      if (!s.profiles.length) lst.appendChild(el("p", "cp-empty", "Aucun profil. Commence par le tien."));
      s.profiles.forEach(p => { const r = el("div", "cp-voice"); r.append(el("span", "cp-vic", p.owner ? "👑" : "🎙"), (() => { const x = el("div"); x.append(el("b", "", p.name), el("small", "", (p.owner ? "Toi · " : "") + (p.trained ? `voix apprise (${p.trained} phrases)` : "voix pas encore apprise") + " · accord le " + new Date(p.consent_at * 1000).toLocaleDateString("fr-FR"))); return x; })());
        const ck = (k, n, dis) => { const l = el("label", "cp-mini"); const c = el("input"); c.type = "checkbox"; c.checked = !!p[k]; c.disabled = !!dis; c.addEventListener("change", () => api("POST", "/listen/profiles/" + p.id, { [k]: c.checked })); l.append(c, el("span", "", n)); return l; };
        r.append(ck("can_wake", "Peut l'appeler", p.owner), btn(p.trained ? "Réapprendre" : "Apprendre sa voix", "btn-ghost-sm", () => window.VoiceLearn.open({ pid: p.id, owner: !!p.owner, name: p.name, onDone: paintProfiles })), btn("Supprimer", "btn-danger-ghost btn-sm", async () => { if (!confirm(`Supprimer le profil de ${p.name} ?`)) return; await api("DELETE", "/listen/profiles/" + p.id); paintProfiles(); }));
        lst.appendChild(r); }); };
    paintProfiles();
    const add = el("form", "cp-vadd"); const nm = el("input", "cp-input"); nm.placeholder = "Prénom ou pseudo"; nm.setAttribute("aria-label", "Prénom ou pseudo");
    const own = el("label", "cp-mini"); const oi = el("input"); oi.type = "checkbox"; own.append(oi, el("span", "", "C'est moi"));
    const cs = el("label", "cp-mini cp-consent"); const ci = el("input"); ci.type = "checkbox"; cs.append(ci, el("span", "", "Cette personne accepte que sa voix soit enregistrée et reconnue par NoctysAI"));
    const ok = btn("Ajouter et apprendre sa voix", "btn-sm"); ok.type = "submit";
    add.append(nm, own, cs, ok);
    add.addEventListener("submit", async (e) => { e.preventDefault(); const r = await api("POST", "/listen/profiles", { name: nm.value, owner: oi.checked, consent: ci.checked });
      if (r.error) return say(r.error, "error"); nm.value = ""; ci.checked = false; oi.checked = false; paintProfiles();
      window.VoiceLearn && window.VoiceLearn.open({ pid: r.id, owner: r.owner, name: r.name, onDone: paintProfiles }); });
    pv.appendChild(add); body.appendChild(pv);
  }
  async function recordSample_unused(b, done) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true }); const mr = new MediaRecorder(s); const parts = [];
      mr.ondataavailable = (e) => parts.push(e.data); let left = 20; b.disabled = true; b.textContent = `Parle… ${left} s`;
      const t = setInterval(() => { left--; b.textContent = `Parle… ${left} s`; if (left <= 0) { clearInterval(t); mr.stop(); } }, 1000);
      mr.onstop = async () => { s.getTracks().forEach(x => x.stop()); const blob = new Blob(parts, { type: mr.mimeType }); const buf = new Uint8Array(await blob.arrayBuffer());
        let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        done(btoa(bin)); b.disabled = false; b.textContent = "✓ Voix enregistrée"; };
      mr.start();
    } catch (e) { say("Micro indisponible : " + (e.message || e), "error"); }
  }

  // ================================================================ onglet Règles
  async function paintRules(body) {
    const r = await api("GET", "/companion/rules");
    body.innerHTML = "";
    const intro = el("section", "cp-card"); intro.appendChild(el("h2", "", "Si… alors…"));
    intro.appendChild(el("p", "cp-note", "Change son comportement selon ce qui se passe, sans rien coder. Exemples : « si Discord est ouvert, alors pas d'anecdotes », « après 23 h, 15 images par seconde »."));
    intro.appendChild(btn("＋ Nouvelle règle", "btn-sm", () => ruleDialog(null, () => paintRules(body))));
    [["Pendant Discord : pas d'anecdotes", { app: "Discord" }, { "music.facts": "jamais" }], ["Quand je code : discrète", { app: "Visual Studio Code" }, { "talk.proactive": "discret", "move.home": "bas-droite" }], ["La nuit : économe", { after: "23:00", before: "07:00" }, { "general.fps": 15, "talk.proactive": "discret" }]]
      .forEach(([n, c, t]) => intro.appendChild(btn("＋ " + n, "tg-chip", async () => { const x = await api("POST", "/companion/rules", { name: n, if: c, then: t }); if (x.error) return say(x.error, "error"); paintRules(body); })));
    body.appendChild(intro);
    const list = el("section", "cp-card"); list.appendChild(el("h2", "", "Tes règles"));
    if (!r.items.length) list.appendChild(el("p", "cp-empty", "Aucune règle."));
    r.items.forEach(x => { const row = el("div", "cp-rule" + (x.enabled ? "" : " off"));
      const sw = el("label", "cp-switch"); const i = el("input"); i.type = "checkbox"; i.checked = x.enabled; i.setAttribute("aria-label", "Activer la règle");
      i.addEventListener("change", async () => { await api("POST", "/companion/rules", Object.assign({}, x, { enabled: i.checked })); paintRules(body); }); sw.append(i, el("span", "cp-sw"));
      const t = el("div"); t.append(el("b", "", x.name || "Règle"), el("small", "", "Si " + describeIf(x.if) + " → " + describeThen(x.then)));
      row.append(sw, t, btn("Modifier", "btn-ghost-sm", () => ruleDialog(x, () => paintRules(body))), btn("✕", "btn-ghost-sm", async () => { await api("DELETE", "/companion/rules/" + x.id); paintRules(body); }, "Supprimer"));
      list.appendChild(row); });
    body.appendChild(list);
  }
  const ITEMS = () => Object.fromEntries(SCHEMA.sections.flatMap(s => s.items.map(i => [i.key, i])));
  function describeIf(c) { const p = []; if (c.app) p.push(`« ${c.app} » est au premier plan`); if (c.after || c.before) p.push(`entre ${c.after || "00:00"} et ${c.before || "24:00"}`);
    if ("music" in c) p.push(c.music ? "de la musique passe" : "pas de musique"); if ("discord" in c) p.push(c.discord ? "en appel Discord" : "pas d'appel Discord"); if ("game" in c) p.push(c.game ? "en jeu" : "pas en jeu");
    if (c.persona) p.push(`personnage ${(PERSONAS.items.find(x => x.id === c.persona) || { name: c.persona }).name}`); return p.join(" et ") || "toujours"; }
  function describeThen(t) { const I = ITEMS(); return Object.entries(t).map(([k, v]) => { const it = I[k] || { label: k }; const vv = it.type === "bool" ? (v ? "oui" : "non") : it.type === "select" ? ((it.options.find(o => o[0] === v) || [v, v])[1]) : v + (it.unit ? " " + it.unit : ""); return `${it.label} : ${vv}`; }).join(", "); }

  function ruleDialog(rule, after) {
    rule = rule ? JSON.parse(JSON.stringify(rule)) : { name: "", if: {}, then: {} };
    const m = el("div", "arena ch-dlg visible cp-dlg"); m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true"); m.setAttribute("aria-label", "Règle");
    const box = el("div", "ar-box ch-box"); const h = el("header", "ar-head"); const x = btn("×", "ar-x"); x.setAttribute("aria-label", "Fermer"); h.append(el("h2", "", rule.id ? "Modifier la règle" : "Nouvelle règle"), x);
    const b = el("div", "ch-body"); box.append(h, b); m.appendChild(box); document.body.appendChild(m);
    const close = () => m.remove(); x.addEventListener("click", close); m.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
    const nm = el("input", "cp-input"); nm.placeholder = "Nom (ex. Pendant mes parties)"; nm.value = rule.name; nm.setAttribute("aria-label", "Nom de la règle"); b.appendChild(nm);
    b.appendChild(el("h3", "cp-h3", "Si…"));
    const c = rule.if; const g = el("div", "cp-ifgrid");
    const field = (lab, node) => { const l = el("label", "cp-field"); l.append(el("span", "", lab), node); g.appendChild(l); return node; };
    const app = field("Application au premier plan contient", Object.assign(el("input", "cp-input"), { placeholder: "Discord, Code, Chrome…", value: c.app || "" }));
    const af = field("Après", Object.assign(el("input", "cp-input"), { type: "time", value: c.after || "" }));
    const bf = field("Avant", Object.assign(el("input", "cp-input"), { type: "time", value: c.before || "" }));
    const tri = (lab, k, yes, no) => { const s = el("select", "cp-input"); [["", "Peu importe"], ["1", yes], ["0", no]].forEach(([v, n]) => { const o = el("option", "", n); o.value = v; s.appendChild(o); }); s.value = k in c ? (c[k] ? "1" : "0") : ""; return field(lab, s); };
    const mu = tri("Musique", "music", "En train de jouer", "Pas de musique"), di = tri("Discord", "discord", "En appel", "Pas d'appel"), ga = tri("Jeu", "game", "En jeu", "Pas en jeu");
    const pe = el("select", "cp-input"); [["", "N'importe lequel"]].concat((PERSONAS.items || []).map(p => [p.id, p.name])).forEach(([v, n]) => { const o = el("option", "", n); o.value = v; pe.appendChild(o); }); pe.value = c.persona || ""; field("Personnage", pe);
    b.appendChild(g);
    b.appendChild(el("h3", "cp-h3", "Alors…"));
    const thenBox = el("div", "cp-then"); b.appendChild(thenBox); const I = ITEMS();
    const paintThen = () => { thenBox.innerHTML = ""; Object.entries(rule.then).forEach(([k, v]) => { const it = I[k]; if (!it) return; const r = el("div", "cp-row");
      r.append((() => { const l = el("div", "cp-lab"); l.appendChild(el("b", "", it.label)); return l; })());
      const save = EFF; EFF = { values: Object.assign({}, EFF.values, { [k]: v }), raw: { global: {}, personas: {}, situations: {} }, source: {} }; const ctl = control(it, (val) => rule.then[k] = val); EFF = save;
      r.append(ctl, btn("✕", "btn-ghost-sm", () => { delete rule.then[k]; paintThen(); }, "Retirer")); thenBox.appendChild(r); });
      const pick = el("select", "cp-input"); const o0 = el("option", "", "＋ Ajouter un réglage…"); o0.value = ""; pick.appendChild(o0);
      SCHEMA.sections.forEach(s => { const og = el("optgroup"); og.label = s.title; s.items.forEach(it => { if (it.key in rule.then) return; const o = el("option", "", it.label); o.value = it.key; og.appendChild(o); }); pick.appendChild(og); });
      pick.setAttribute("aria-label", "Ajouter un réglage"); pick.addEventListener("change", () => { if (!pick.value) return; rule.then[pick.value] = EFF.values[pick.value]; paintThen(); }); thenBox.appendChild(pick); };
    paintThen();
    const foot = el("div", "ch-foot"); foot.append(el("span", "ch-sp"), btn("Enregistrer", "btn-sm", async () => {
      const cond = {}; if (app.value.trim()) cond.app = app.value.trim(); if (af.value) cond.after = af.value; if (bf.value) cond.before = bf.value;
      [[mu, "music"], [di, "discord"], [ga, "game"]].forEach(([s, k]) => { if (s.value) cond[k] = s.value === "1"; }); if (pe.value) cond.persona = pe.value;
      const r = await api("POST", "/companion/rules", { id: rule.id, name: nm.value, enabled: rule.enabled !== false, if: cond, then: rule.then });
      if (r.error) return say(r.error, "error"); close(); after(); }));
    b.appendChild(foot); setTimeout(() => nm.focus(), 50);
  }

  // ================================================================ onglet Modules et matériel
  async function paintModules(body) {
    const [m, hw] = await Promise.all([api("GET", "/modules"), api("GET", "/hardware")]);
    body.innerHTML = "";
    const top = el("section", "cp-card"); top.appendChild(el("h2", "", "Ce qui est chargé"));
    top.appendChild(el("p", "cp-note", "Un module coupé n'est pas chargé et l'IA ne peut plus utiliser ses outils : moins de mémoire utilisée. « Compagnon seul » garde juste le personnage, sa voix, sa mémoire et ses actions."));
    const pr = el("div", "cp-presets"); m.presets.forEach(([k, n]) => pr.appendChild(btn(n, "tg-chip" + (m.preset === k ? " on" : ""), async () => { await api("POST", "/modules", { preset: k }); await applyModules(); paintModules(body); })));
    top.appendChild(pr);
    const grid = el("div", "cp-mods");
    m.items.forEach(x => { const c = el("label", "cp-mod" + (x.on ? " on" : "")); const i = el("input"); i.type = "checkbox"; i.checked = x.on;
      i.addEventListener("change", async () => { await api("POST", "/modules", { key: x.key, on: i.checked }); await applyModules(); paintModules(body); });
      const t = el("div"); t.append(el("b", "", x.name), el("small", "", x.desc)); c.append(el("span", "cp-mic", x.icon), t, i, el("span", "cp-sw")); grid.appendChild(c); });
    top.appendChild(grid); body.appendChild(top);
    const h = hw.hardware || {};
    const hc = el("section", "cp-card"); const hh = el("h2"); hh.append(el("span", "", "Ton PC")); hh.appendChild(btn("Analyser à nouveau", "btn-ghost-sm cp-secreset", async () => { await api("GET", "/hardware?refresh=1"); paintModules(body); })); hc.appendChild(hh);
    const specs = el("div", "cp-specs");
    [["Carte graphique", h.gpu || "Non détectée"], ["Mémoire graphique", h.vram_gb ? h.vram_gb + " Go" : "—"], ["Mémoire vive", h.ram_gb ? h.ram_gb + " Go" : "—"], ["Processeur", `${h.cpu || ""} (${h.cores || "?"} cœurs)`], ["Disque libre", h.disk_free_gb ? h.disk_free_gb + " Go" : "—"], ["Profil", { qualite: "Qualité", equilibre: "Équilibré", rapide: "Rapide" }[hw.tier]]]
      .forEach(([k, v]) => { const s = el("div", "cp-spec"); s.append(el("small", "", k), el("b", "", v)); specs.appendChild(s); });
    hc.appendChild(specs);
    hw.features.forEach(f => { const r = el("div", "cp-feat" + (f.on ? " on" : "")); r.append(el("span", "cp-fic", f.ok ? "✓" : f.forced ? "!" : "–"), (() => { const x = el("div"); x.append(el("b", "", f.name), el("small", "", f.ok ? f.note : (f.reason + (f.forced ? " — activé quand même" : "")))); return x; })());
      if (!f.ok) r.appendChild(btn(f.forced ? "Désactiver" : "Forcer", "btn-ghost-sm", async () => { if (!f.forced && !confirm(`Activer « ${f.name} » malgré : ${f.reason} ? Ça peut être lent ou planter.`)) return; await api("POST", "/hardware/force", { key: f.key, on: !f.forced }); paintModules(body); }));
      hc.appendChild(r); });
    body.appendChild(hc);
  }

  // ================================================================ onglet Partage
  function paintShare(body) {
    body.innerHTML = "";
    const c = el("section", "cp-card"); c.appendChild(el("h2", "", "Exporter et importer"));
    c.appendChild(el("p", "cp-note", "Tes réglages, par personnage et par situation, et tes règles, dans un seul fichier. Rien de secret dedans (ni clés, ni comptes, ni profils vocaux)."));
    const f = el("div", "cp-foot");
    f.appendChild(btn("⬇ Exporter", "btn-sm", async () => { const d = await api("GET", "/companion/export"); const a = el("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 1)], { type: "application/json" })); a.download = "compagnon.noctys-pack.json"; a.click(); }));
    const fi = el("input"); fi.type = "file"; fi.accept = ".json"; fi.hidden = true;
    fi.addEventListener("change", async () => { try { const d = JSON.parse(await fi.files[0].text()); const r = await api("POST", "/companion/import", d); if (r.error) return say(r.error, "error"); say(`Réglages importés (${r.rules} règle(s)).`, "success"); build(); } catch (_) { say("Fichier illisible.", "error"); } });
    f.append(fi, btn("⬆ Importer", "btn-ghost-sm", () => fi.click()));
    c.appendChild(f); body.appendChild(c);
  }

  // ================================================================ assistant « Configurer mon compagnon »
  const ACTION_PRESETS = {
    prudent: { label: "Prudent", desc: "Elle demande toujours avant d'agir.", v: { "actions.enabled": true, "actions.media": "demande", "actions.windows": "demande", "actions.browser": "demande", "actions.apps": "demande", "actions.files": "demande", "actions.system": "demande", "actions.scenes": "demande" } },
    equilibre: { label: "Équilibré", desc: "Musique libre ; fenêtres, onglets et applications annoncés ; le reste à confirmer.", v: { "actions.enabled": true, "actions.media": "libre", "actions.windows": "annonce", "actions.browser": "annonce", "actions.apps": "annonce", "actions.files": "demande", "actions.system": "demande", "actions.scenes": "annonce" } },
    libre: { label: "Libre", desc: "Elle agit et annonce ; seuls fichiers et système demandent.", v: { "actions.enabled": true, "actions.media": "libre", "actions.windows": "libre", "actions.browser": "libre", "actions.apps": "libre", "actions.files": "demande", "actions.system": "demande", "actions.scenes": "libre" } },
    aucune: { label: "Aucune action", desc: "Elle ne touche jamais à ton PC.", v: { "actions.enabled": false } },
  };
  async function setupWizard() {
    const m = el("div", "arena ch-dlg visible cp-dlg cp-setup"); m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true"); m.setAttribute("aria-label", "Configurer mon compagnon");
    const box = el("div", "ar-box ch-box"); const h = el("header", "ar-head"); const x = btn("×", "ar-x"); x.setAttribute("aria-label", "Fermer");
    h.append(el("h2", "", "Configurer mon compagnon"), x); const body = el("div", "ch-body"); box.append(h, body); m.appendChild(box); document.body.appendChild(m);
    const close = () => { localStorage.setItem("cpSetupDone", "1"); m.remove(); build(); };
    x.addEventListener("click", close); m.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
    const STEPS = ["Personnage", "Caractère", "Voix", "Écoute", "Actions", "Bureau"];
    let i = 0;
    const set = (key, value) => api("POST", "/companion/settings", { key, value, level: "global" });
    const nav = (content) => {
      body.innerHTML = "";
      const dots = el("ol", "cp-steps"); STEPS.forEach((n, k) => { const li = el("li", k === i ? "on" : k < i ? "done" : "", n); dots.appendChild(li); }); body.appendChild(dots);
      body.appendChild(content);
      const f = el("div", "ch-foot"); if (i > 0) f.appendChild(btn("← Retour", "btn-ghost-sm", () => { i--; render(); }));
      f.appendChild(el("span", "ch-sp")); f.appendChild(btn(i < STEPS.length - 1 ? "Suivant →" : "Terminer", "btn-sm", () => { if (i < STEPS.length - 1) { i++; render(); } else { close(); say("Ton compagnon est prêt.", "success"); } }));
      body.appendChild(f);
    };
    const card = (title, text) => { const c = el("div", "cp-sbody"); c.append(el("h3", "", title), el("p", "cp-note", text)); return c; };
    async function render() {
      const eff = (await loadEffective()).values;
      if (i === 0) { const c = card("Son apparence", "Un vrai modèle 3D de créateur (VRoid, Open Source Avatars, Sketchfab…), gratuit et avec sa licence.");
        const n = window.VRM && window.VRM.store ? (await window.VRM.store.list().catch(() => [])).length : 0;
        c.appendChild(el("p", "", n ? `${n} modèle(s) sur ce PC.` : "Aucun modèle pour l'instant."));
        const r = el("div", "cp-tryrow"); r.append(btn("🛒 Choisir un modèle", "btn-sm", () => window.Market && window.Market.open("reco")), btn("💃 Ajouter des animations", "btn-ghost-sm", () => window.Market && window.Market.open("anims")));
        c.appendChild(r); nav(c); }
      else if (i === 1) { const c = card("Son caractère", "Sa façon de parler, ses émotions de base et ses réactions. Tu pourras affiner chaque trait ensuite.");
        const ar = await api("GET", "/emotions/archetypes"); const strip = el("div", "cp-arch");
        (ar.items || []).forEach(a => { const b = btn("", "cp-archb" + (a.key === ar.current ? " on" : ""), async () => { await api("POST", "/emotions/archetype", { key: a.key, persona: ar.persona }); render(); }); b.title = a.desc; b.append(el("span", "", a.emoji), el("b", "", a.name)); strip.appendChild(b); });
        c.appendChild(strip); nav(c); }
      else if (i === 2) { const c = card("Sa voix", "Des voix neuronales en ligne gratuites, ou qui tournent sur ton PC sans Internet.");
        const cur = window.VoiceStudio && window.VoiceStudio.current ? window.VoiceStudio.current() : {};
        c.appendChild(el("p", "", cur.voice ? `Voix actuelle : ${cur.voice} (${cur.engine}).` : "Voix par défaut."));
        c.appendChild(btn("🔊 Écouter et choisir une voix", "btn-sm", () => window.VoiceStudio && window.VoiceStudio.open())); nav(c); }
      else if (i === 3) { const c = card("Est-ce qu'elle t'écoute ?", "Désactivé par défaut. Un indicateur reste visible dès que le micro est ouvert.");
        const g = el("div", "cp-choices");
        [["off", "Micro coupé", "Tu écris ou tu cliques pour parler."], ["ptt", "Appuyer pour parler", `Maintiens ${eff["listen.ptt_key"]}.`], ["wake", "Quand je dis son nom", "Elle se réveille quand tu l'appelles."], ["conversation", "Conversation", "Après son nom, elle continue tant que vous parlez."]]
          .forEach(([k, n, d]) => { const b = btn("", "cp-choice" + (eff["listen.mode"] === k ? " on" : ""), async () => { await set("listen.mode", k); render(); }); b.append(el("b", "", n), el("small", "", d)); g.appendChild(b); });
        c.appendChild(g);
        if (eff["listen.mode"] !== "off") { const nm = el("input", "cp-input"); nm.placeholder = "Son nom pour la réveiller (vide = nom du personnage)"; nm.value = eff["listen.wake_name"] || ""; nm.setAttribute("aria-label", "Nom de réveil");
          nm.addEventListener("change", () => set("listen.wake_name", nm.value)); c.appendChild(nm);
          if (window.LocalSTT && !(await window.LocalSTT.status().catch(() => ({ installed: true }))).installed) { const l = el("div", "cp-row2"); l.append(el("span", "cp-note", "Pour t'entendre, il lui faut Whisper : gratuit, il transcrit ta voix sur ce PC."), boutonWhisper(render)); c.appendChild(l); }
          c.appendChild(btn("🎙 Apprendre ma voix (2 min)", "btn-sm", () => window.VoiceLearn && window.VoiceLearn.open({ owner: true }))); }
        nav(c); }
      else if (i === 4) { const c = card("Peut-elle agir sur ton PC ?", "Fermer un onglet, mettre pause, ranger tes téléchargements… Jamais de mots de passe, banques ni paiements, et un bouton d'arrêt à tout moment.");
        const g = el("div", "cp-choices"); const curK = !eff["actions.enabled"] ? "aucune" : Object.keys(ACTION_PRESETS).find(k => Object.entries(ACTION_PRESETS[k].v).every(([kk, vv]) => eff[kk] === vv)) || "";
        Object.entries(ACTION_PRESETS).forEach(([k, p]) => { const b = btn("", "cp-choice" + (curK === k ? " on" : ""), async () => { await api("POST", "/companion/settings", { values: p.v, level: "global" }); render(); }); b.append(el("b", "", p.label), el("small", "", p.desc)); g.appendChild(b); });
        c.appendChild(g); nav(c); }
      else { const c = card("Sur ton bureau", "Le personnage peut sortir de NoctysAI et vivre sur ton bureau (clic droit sur lui pour son menu).");
        const r = el("div", "cp-row"); r.append((() => { const l = el("div", "cp-lab"); l.appendChild(el("b", "", "Personnage sur le bureau")); return l; })());
        const sw = el("label", "cp-switch"); const ii = el("input"); ii.type = "checkbox"; ii.checked = !!eff["general.enabled"]; ii.addEventListener("change", () => set("general.enabled", ii.checked)); sw.append(ii, el("span", "cp-sw")); r.appendChild(sw); c.appendChild(r);
        c.appendChild(row(SCHEMA.sections[0].items.find(x => x.key === "general.fps"), () => {}));
        const pr = el("div", "cp-presets"); pr.appendChild(el("span", "cp-plabel", "Ambiance"));
        [["calme", "Calme"], ["normal", "Normal"], ["vivant", "Vivant"], ["economie", "Économie"]].forEach(([k, n]) => pr.appendChild(btn(n, "tg-chip" + ((EFF.raw.preset || "normal") === k ? " on" : ""), async () => { await api("POST", "/companion/preset", { name: k }); render(); })));
        c.appendChild(pr); nav(c); }
    }
    render();
  }

  // ================================================================ événements du serveur
  const pend = {};
  function actionCard(r) {
    if (pend[r.id]) return;
    const box = document.getElementById("cp-actions-dock") || (() => { const d = el("div", "cp-dock"); d.id = "cp-actions-dock"; d.setAttribute("aria-live", "polite"); document.body.appendChild(d); return d; })();
    const c = el("div", "cp-act"); c.dataset.id = r.id;
    const t = el("div"); t.append(el("b", "", r.label), el("small", "", r.target ? r.target.title : (r.args && (r.args.url || r.args.path)) || ""));
    c.append(el("span", "cp-aic", "⚡"), t);
    if (r.level === "annonce") {
      const left = Math.max(1, Math.round((r.due * 1000 - Date.now()) / 1000)); const cd = el("span", "cp-cd", left + " s"); c.appendChild(cd);
      let n = left; const it = setInterval(() => { n--; cd.textContent = n + " s"; if (n <= 0) clearInterval(it); }, 1000);
      c.appendChild(btn("Annuler", "btn-ghost-sm", async () => { clearInterval(it); await api("POST", "/pc/cancel/" + r.id); c.remove(); }));
    } else {
      c.append(btn("Refuser", "btn-ghost-sm", async () => { await api("POST", "/pc/cancel/" + r.id); c.remove(); }), btn("Autoriser", "btn-sm", async () => { const x = await api("POST", "/pc/confirm/" + r.id); c.remove(); if (!x.ok) say(x.error, "error"); }));
    }
    box.appendChild(c); pend[r.id] = c;
  }
  // filet de sécurité si la connexion en direct est coupée : on relit les demandes en attente
  let pollUntil = 0, polling = false;
  async function syncPending() {
    if (polling) return; polling = true;
    try { const c = await api("GET", "/pc/actions"); const ids = new Set((c.pending || []).map(r => r.id));
      (c.pending || []).forEach(r => { if (!pend[r.id]) actionCard(r); });
      Object.keys(pend).forEach(id => { if (!ids.has(id)) { pend[id].remove(); delete pend[id]; } });
    } finally { polling = false; }
  }
  setInterval(() => { if (Object.keys(pend).length || Date.now() < pollUntil) syncPending(); }, 1200);
  const _fetch = window.fetch;
  window.fetch = function (u, o) { if (typeof u === "string" && u.startsWith("/pc/request")) pollUntil = Date.now() + 15000; return _fetch.apply(this, arguments); };
  window.addEventListener("agent-idle", () => { pollUntil = Date.now() + 8000; });
  const prev = window.handleExtraEvent;
  window.handleExtraEvent = function (msg) {
    if (msg && msg.type === "ui_event" && msg.action === "companion") {
      if (msg.kind === "pc_pending") actionCard(msg.request);
      else if (msg.kind === "pc_done" || msg.kind === "pc_failed" || msg.kind === "pc_cancelled") {
        pend[msg.id] && pend[msg.id].remove(); delete pend[msg.id];
        if (msg.kind === "pc_done") { const tt = typeof toast === "function" ? toast(msg.message + (msg.undo ? " (Annuler : ↶ dans Compagnon → Actions)" : ""), "success") : null; }
        if (msg.kind === "pc_failed") say(msg.message, "error");
      } else if (msg.kind === "pc_stopped") { document.querySelectorAll(".cp-act").forEach(x => x.remove()); say("⛔ Actions sur le PC bloquées.", "info"); }
      else if (msg.kind === "emotion" && msg.emotion) { window.Avatar && window.Avatar.react && window.Avatar.react(msg.emotion.expression, 3500); applyHero(); }
      return true;
    }
    if (msg && msg.type === "ui_event" && msg.action === "emotion" && msg.emotion) { window.Avatar && window.Avatar.react && window.Avatar.react(msg.emotion.expression, 4000); return true; }
    if (msg && msg.type === "ui_event" && msg.action === "companion_settings") { loadEffective(); if (document.getElementById("panel-companion")?.classList.contains("active")) build(); say(`Réglage changé : ${msg.key}.`, "info"); return true; }
    return prev ? prev(msg) : false;
  };
  // arrêt immédiat (quand NoctysAI a le focus ; l'application de bureau le rend global)
  addEventListener("keydown", (e) => { if (e.ctrlKey && e.altKey && e.key === "Escape") { fetch("/pc/stop", { method: "POST" }); say("⛔ Actions sur le PC bloquées.", "info"); } });

  document.querySelector('.rail-btn[data-tab="companion"]')?.addEventListener("click", () => build().catch(e => { console.error("compagnon", e); if (root) root.innerHTML = '<section class="cp-card"><h2>Erreur du Compagnon</h2><p class="cp-note">' + String(e.message || e).replace(/</g, "&lt;") + '</p></section>'; }));
  window.Companion = { open: () => document.querySelector('.rail-btn[data-tab="companion"]')?.click(), reload: build, settings: () => EFF && EFF.values, setup: setupWizard };
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Personnage", icon: "🧍", label: "Réglages du compagnon", run: () => window.Companion.open() },
    { group: "Personnage", icon: "✨", label: "Configurer mon compagnon (2 minutes)", run: () => { window.Companion.open(); setTimeout(setupWizard, 500); } },
    { group: "Personnage", icon: "🎙", label: "Apprendre ma voix", run: () => window.VoiceLearn && window.VoiceLearn.open({ owner: true }) },
    { group: "Personnage", icon: "⛔", label: "Bloquer les actions sur le PC", run: () => fetch("/pc/stop", { method: "POST" }) },
  ]);
  loadEffective(); applyModules();
  if (new URLSearchParams(location.search).get("tab") === "companion") setTimeout(() => window.Companion.open(), 600);
})();
