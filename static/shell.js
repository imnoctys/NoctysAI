// ===================================================================================
// Habillage de l'application : fond animé, démarrage, barre latérale et conversations,
// titre de page, état du système, tiroir d'activité, ligne d'état en direct de l'IA,
// effets 3D au survol. Ne touche à aucune logique : il observe et met en scène.
// ===================================================================================
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const get = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
  const app = $("#app");
  const chatEl = $("#chat");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- Icônes vectorielles (nettes à toutes les tailles, dans tous les thèmes) ----------
  const P = {
    chat: '<path d="M20.5 12a8.5 8.5 0 0 1-12.3 7.6L3.5 20.5l1-4.4A8.5 8.5 0 1 1 20.5 12z"/>',
    tasks: '<path d="M10 6.5h10M10 12h10M10 17.5h10"/><path d="M3.8 6.5l1.4 1.4L8 5.1M3.8 12l1.4 1.4L8 10.6M3.8 17.5l1.4 1.4L8 16.1"/>',
    memory: '<ellipse cx="12" cy="5.8" rx="7.5" ry="2.8"/><path d="M4.5 5.8v12.4c0 1.6 3.4 2.8 7.5 2.8s7.5-1.2 7.5-2.8V5.8"/><path d="M4.5 12c0 1.6 3.4 2.8 7.5 2.8s7.5-1.2 7.5-2.8"/>',
    extensions: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><path d="M17 13.5v7M13.5 17h7"/>',
    files: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
    vm: '<rect x="3" y="4" width="18" height="12.5" rx="2.2"/><path d="M8.5 20.5h7M12 16.5v4"/>',
    models: '<rect x="6.5" y="6.5" width="11" height="11" rx="2.2"/><path d="M9.5 3v3.5M14.5 3v3.5M9.5 17.5V21M14.5 17.5V21M3 9.5h3.5M3 14.5h3.5M17.5 9.5H21M17.5 14.5H21"/>',
    code: '<path d="M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5M13.5 5l-3 14"/>',
    control: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/><path d="M4 12h5M13 12h7"/><circle cx="11" cy="12" r="2.2"/>',
    system: '<path d="M3.5 19.5h17"/><rect x="5" y="11" width="3" height="6" rx="0.8"/><rect x="10.5" y="7" width="3" height="10" rx="0.8"/><rect x="16" y="4" width="3" height="13" rx="0.8"/>',
    accounts: '<circle cx="8" cy="15" r="4.5"/><path d="M11.2 11.8L20 3M16.5 6.5l2.5 2.5M14 9l2 2"/>',
    settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    power: '<path d="M12 3.5v8"/><path d="M6.7 6.9a7.5 7.5 0 1 0 10.6 0"/>',
    theme: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/>',
    help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.7 9.4a2.4 2.4 0 0 1 4.6.9c0 1.6-2.3 2.1-2.3 3.5"/><path d="M12 16.9v.2"/>',
    activity: '<path d="M3 12h4l2.5-6.5 5 13 2.5-6.5h4"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    chevron: '<path d="M14.5 6l-6 6 6 6"/>',
    download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
    trash: '<path d="M4.5 7h15M10 11v5.5M14 11v5.5M6.5 7l1 12a1.6 1.6 0 0 0 1.6 1.5h5.8a1.6 1.6 0 0 0 1.6-1.5l1-12M9.5 7V4.5h5V7"/>',
    attach: '<path d="M19.5 11.5l-7.6 7.6a5 5 0 0 1-7.1-7.1l8.3-8.3a3.3 3.3 0 0 1 4.7 4.7l-8.3 8.3a1.6 1.6 0 0 1-2.3-2.3l7.6-7.6"/>',
    bookmark: '<path d="M6.5 4h11a1 1 0 0 1 1 1v15.2L12 16.3l-6.5 3.9V5a1 1 0 0 1 1-1z"/>',
    telephone: '<rect x="7" y="2.8" width="10" height="18.4" rx="2.4"/><path d="M10.8 18.2h2.4"/>',
    send: '<path d="M12 19V5.5M6 11l6-6 6 6"/>',
    rapide: '<path d="M13 3L5.5 13.5h5.8L10.5 21 18 10.5h-5.8z"/>',
    auto: '<circle cx="12" cy="12" r="7.5"/><path d="M12 4.5a7.5 7.5 0 0 1 0 15z" fill="currentColor"/>',
    ultra: '<path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z"/><path d="M18.5 16.5l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>',
  };
  const svg = (name, size = 18) => `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name]}</svg>`;
  window.svgIcon = svg;
  document.querySelectorAll(".rail-btn").forEach(b => { const i = b.querySelector(".rail-icon"); if (i && P[b.dataset.tab]) i.innerHTML = svg(b.dataset.tab); });
  const setIcon = (sel, name, size) => { const e = $(sel); if (e) e.innerHTML = svg(name, size); };
  $("#new-conversation-btn .btn-icon").innerHTML = svg("plus", 17);
  setIcon("#power-btn", "power", 17);
  setIcon("#theme-btn", "theme");
  setIcon("#help-btn", "help");
  $("#activity-toggle span").innerHTML = svg("activity");
  $("#palette-btn span").innerHTML = svg("search", 15);
  setIcon("#sidebar-toggle", "chevron", 16);
  setIcon("#export-conversation-btn", "download", 17);
  setIcon("#delete-conversation-btn", "trash", 17);
  setIcon("#attach-btn", "attach");
  setIcon("#prompts-btn", "bookmark", 17);
  setIcon("#send", "send", 19);
  document.querySelectorAll("#mode-switch button").forEach(b => { const sp = b.querySelector("span"); if (sp) sp.innerHTML = svg(b.dataset.mode, 14); });

  // ---------- Fond animé ----------
  const fx = mk("div", "bg-fx");
  fx.setAttribute("aria-hidden", "true");
  fx.innerHTML = '<div class="orb o1"></div><div class="orb o2"></div><div class="orb o3"></div><div class="grid"></div>';
  document.body.prepend(fx);

  // ---------- Démarrage : une seule séquence ----------
  if (!reduce) {
    document.body.classList.add("booting");
    setTimeout(() => document.body.classList.remove("booting"), 1500);
  }

  // ---------- Barre latérale réduite ----------
  const setCollapsed = (c) => { app.classList.toggle("sb-collapsed", c); set("sbCollapsed", c ? "1" : "0"); };
  setCollapsed(get("sbCollapsed") === "1");
  $("#sidebar-toggle").addEventListener("click", () => setCollapsed(!app.classList.contains("sb-collapsed")));

  // ---------- Liste des conversations (à partir du sélecteur existant) ----------
  const select = $("#conversation-select");
  const list = $("#conv-list");
  const filter = $("#conv-filter");
  let dates = {}, pinned = {};

  async function refreshDates() {
    try {
      const d = await (await fetch("/conversations")).json();
      dates = Object.fromEntries((d.conversations || []).map(c => [c.id, c.updated_at || c.created_at || 0]));
      pinned = Object.fromEntries((d.conversations || []).map(c => [c.id, !!c.pinned]));
      window.__convProjects = Object.fromEntries((d.conversations || []).map(c => [c.id, c.project || null]));
    } catch (_) {}
  }
  async function convMeta(id, body) {
    await fetch(`/conversations/${encodeURIComponent(id)}/meta`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  }
  function startRename(b, o) {
    const inp = mk("input", "conv-rename");
    inp.value = o.textContent;
    b.replaceWith(inp);
    inp.focus();
    inp.select();
    let done = false;
    const finish = async (save) => {
      if (done) return;
      done = true;
      const v = inp.value.trim();
      if (save && v && v !== o.textContent) { await convMeta(o.value, { title: v }); o.textContent = v; }
      else renderConvs();
    };
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); });
    inp.addEventListener("blur", () => finish(true));
  }

  function groupOf(t) {
    if (!t) return "Plus ancien";
    const d = new Date(t * 1000), now = new Date();
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = (day(now) - day(d)) / 86400000;
    if (diff < 1) return "Aujourd'hui";
    if (diff < 2) return "Hier";
    if (diff < 7) return "Cette semaine";
    if (diff < 31) return "Ce mois-ci";
    return "Plus ancien";
  }

  function renderConvs() {
    const q = (filter.value || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    const pf = window.Projects ? window.Projects.active() : null;
    const opts = [...select.options].filter(o => (!q || o.textContent.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").includes(q))
      && (!pf || (window.__convProjects || {})[o.value] === pf));
    opts.sort((a, b) => (pinned[b.value] ? 1 : 0) - (pinned[a.value] ? 1 : 0) || (dates[b.value] || 0) - (dates[a.value] || 0));
    list.innerHTML = "";
    if (!opts.length) { list.appendChild(mk("div", "conv-empty", q ? "Aucune conversation trouvée." : pf ? "Pas encore de conversation dans ce projet : « Nouvelle conversation » en crée une ici." : "Pas encore de conversation.")); return; }
    let last = null;
    opts.forEach(o => {
      const g = pinned[o.value] ? "Épinglées" : groupOf(dates[o.value]);
      if (g !== last) { list.appendChild(mk("div", "conv-group", g)); last = g; }
      const b = mk("button", "conv-item" + (o.value === select.value ? " active" : ""));
      b.type = "button";
      b.title = o.textContent;
      b.appendChild(mk("span", "t", o.textContent || "Sans titre"));
      const tools = mk("span", "conv-tools");
      const pin = mk("span", "conv-tool" + (pinned[o.value] ? " on" : ""), "📌");
      pin.title = pinned[o.value] ? "Désépingler" : "Épingler en haut";
      pin.addEventListener("click", async (e) => {
        e.stopPropagation();
        pinned[o.value] = !pinned[o.value];
        await convMeta(o.value, { pinned: pinned[o.value] });
        renderConvs();
      });
      const ren = mk("span", "conv-tool", "✎");
      ren.title = "Renommer";
      ren.addEventListener("click", (e) => { e.stopPropagation(); startRename(b, o); });
      const mv = mk("span", "conv-tool", "▣");
      mv.title = "Ranger dans un projet";
      mv.addEventListener("click", (e) => { e.stopPropagation(); window.Projects && window.Projects.moveMenu(o.value, mv); });
      const arc = mk("span", "conv-tool", "🗄");
      arc.title = "Archiver (cacher sans supprimer)";
      arc.addEventListener("click", async (e) => {
        e.stopPropagation();
        await convMeta(o.value, { archived: true });
        if (typeof window.refreshConversations === "function") {
          const cur = await window.refreshConversations();
          if (cur && typeof window.loadConversationMessages === "function") await window.loadConversationMessages(cur);
        }
        if (typeof window.toast === "function") window.toast("Conversation archivée : retrouve-la dans « Corbeille, archives et versions ».", "info");
      });
      tools.append(arc, mv, ren, pin);
      b.appendChild(tools);
      b.addEventListener("dblclick", (e) => { e.preventDefault(); startRename(b, o); });
      b.addEventListener("click", () => {
        document.querySelector('.rail-btn[data-tab="chat"]').click();
        if (select.value === o.value) return;
        select.value = o.value;
        select.dispatchEvent(new Event("change"));
        renderConvs();
        updateTitle();
      });
      list.appendChild(b);
    });
  }
  new MutationObserver(async () => { await refreshDates(); renderConvs(); updateTitle(); })
    .observe(select, { childList: true, subtree: true, characterData: true });
  select.addEventListener("change", () => { renderConvs(); updateTitle(); });
  filter.addEventListener("input", renderConvs);
  window.renderConvs = async () => { await refreshDates(); renderConvs(); };

  // ---------- Titre de la page ----------
  const titleEl = $("#page-title");
  const TAB_NAMES = { control: "Centre de contrôle", system: "Système", accounts: "Comptes", chat: "Chat", tasks: "Tâches", memory: "Mémoire", extensions: "Extensions", files: "Fichiers",
                      vm: "Machine virtuelle", aistore: "Marketplace IA", library: "Bibliothèque", models: "Modèles", code: "Personnalisation", settings: "Réglages", discord: "Discord", telegram: "Telegram", telephone: "Téléphone" };
  let currentTab = "chat";
  function updateTitle() {
    const text = currentTab === "chat"
      ? ((select.selectedOptions[0] && select.selectedOptions[0].textContent) || "Nouvelle conversation")
      : TAB_NAMES[currentTab] || "";
    if (titleEl.textContent === text) return;
    titleEl.textContent = text;
    titleEl.classList.remove("swap"); void titleEl.offsetWidth; titleEl.classList.add("swap");
    $("#chat-actions").style.display = currentTab === "chat" ? "" : "none";
  }
  document.querySelectorAll(".rail-btn").forEach(b => b.addEventListener("click", () => { currentTab = b.dataset.tab; updateTitle(); }));

  // ---------- État du système (pastille + détails) ----------
  const pill = $("#sys-pill"), pop = $("#sys-pop");
  pill.addEventListener("click", (e) => {
    e.stopPropagation();
    const open = !pop.classList.contains("open");
    pop.classList.toggle("open", open);
    pill.setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("mousedown", (e) => {
    if (!pop.contains(e.target) && !pill.contains(e.target)) { pop.classList.remove("open"); pill.setAttribute("aria-expanded", "false"); }
  });
  let systemText = "Connexion…";
  function updateSystem() {
    const ollama = $("#dot-ollama").classList.contains("ok");
    const ollamaDown = $("#dot-ollama").classList.contains("down");
    const docker = $("#dot-docker").classList.contains("ok");
    const learning = $("#dot-learning").classList.contains("ok");
    const dot = $("#sys-dot");
    dot.className = "status-dot " + (ollama ? (docker ? "ok" : "warn") : ollamaDown ? "down" : "");
    systemText = ollama ? (docker ? "Prêt" : "Prêt, sandbox locale") : ollamaDown ? "Ollama hors ligne" : "Connexion…";
    if (learning) systemText += ", apprend";
    $("#sys-text").textContent = systemText;
    $("#sys-ollama").textContent = ollama ? "en ligne" : "hors ligne";
    $("#sys-learning").textContent = learning ? "actif" : "inactif";
    if (agentState === "idle") setBrand("idle");
    $("#brand-mark").dataset.state = agentState !== "idle" ? agentState : ollamaDown ? "offline" : "idle";
  }
  ["#dot-ollama", "#dot-docker", "#dot-learning"].forEach(sel =>
    new MutationObserver(updateSystem).observe($(sel), { attributes: true, attributeFilter: ["class"] }));

  // ---------- Tiroir d'activité ----------
  const log = $("#activity-log");
  const badge = $("#activity-badge");
  let unseen = 0;
  const setActivity = (open) => {
    app.classList.toggle("activity-closed", !open);
    set("activityOpen", open ? "1" : "0");
    if (open) { unseen = 0; badge.classList.remove("on"); }
  };
  setActivity(get("activityOpen") ? get("activityOpen") === "1" : window.innerWidth >= 1250);
  $("#activity-toggle").addEventListener("click", () => setActivity(app.classList.contains("activity-closed")));
  $("#activity-clear").addEventListener("click", () => { log.innerHTML = ""; });

  const KINDS = [
    [/^Raisonnement|^Réflexion/, "think", "✧"], [/^Exécution|progression|^\[tâche.*\] (?!résultat)/, "tool", "▸"],
    [/^Résultat|résultat|terminé/, "ok", "✓"], [/fichier|modifié|créé|Modification/i, "file", "✎"],
    [/^Mode/, "think", "◐"], [/^\[tâche/, "task", "⚙"], [/erreur|arrêtée|timeout/i, "err", "!"],
  ];
  function decorate(item) {
    const label = (item.querySelector("strong") || item).textContent || "";
    const k = KINDS.find(([re]) => re.test(label));
    item.dataset.kind = k ? k[1] : "info";
    item.dataset.icon = k ? k[2] : "•";
    if (item.classList.contains("file-change")) { item.dataset.kind = "file"; item.dataset.icon = "✎"; }
  }
  new MutationObserver((muts) => {
    for (const m of muts) m.addedNodes.forEach(n => {
      if (n.nodeType !== 1) return;
      decorate(n);
      if (app.classList.contains("activity-closed")) { unseen++; badge.textContent = unseen > 99 ? "99+" : unseen; badge.classList.add("on"); }
    });
  }).observe(log, { childList: true });

  // ---------- L'IA en direct : anneau de la marque + ligne d'état dans le chat ----------
  const TOOL_LABELS = [
    [/^(research|web_search)$/, a => `Cherche sur le web${a && a.question ? ` : ${a.question}` : a && a.query ? ` : ${a.query}` : ""}`],
    [/^(fetch_page|list_links)$/, () => "Lit une page web"],
    [/^web_/, () => "Navigue dans la VM"],
    [/^(run_python|run_python_file|run_shell|run_tests|vm_run)$/, () => "Exécute du code"],
    [/^(write_file|edit_file)$/, a => `Écrit ${a && a.relative_path ? a.relative_path : "un fichier"}`],
    [/^(read_file|read_lines|tree|list_files|search_files)$/, () => "Parcourt les fichiers"],
    [/^(lint_python|format_python)$/, () => "Vérifie le code"],
    [/^(remember|recall|search_documents)$/, () => "Consulte sa mémoire"],
    [/^vm_/, () => "Agit dans la VM"],
    [/^call_api$/, a => `Appelle ${a && a.connector ? a.connector : "une API"}`],
    [/^call_mcp_tool$/, a => `Utilise ${a && a.server ? a.server : "un serveur MCP"}`],
    [/^ask_user$/, () => "Attend ta réponse"],
    [/^(create_tool|test_tool|update_tool)$/, () => "Fabrique un outil"],
    [/^use_skill$/, () => "Charge une méthode de travail"],
    [/^(add_rule|update_rule|remove_rule|change_setting)$/, () => "Ajuste ses règles"],
    [/^start_background_task$/, () => "Lance une tâche de fond"],
    [/^read_image$/, () => "Regarde une image"],
    [/^screen_look$/, () => "Regarde ton écran"],
    [/^tool_help$/, () => "Relit la notice de ses outils"],
    [/^generate_image$/, () => "Crée l'image"],
  ];
  let agentState = "idle", liveRow = null, liveStart = 0, liveTimer = null;

  function setBrand(state, text) {
    agentState = state;
    app.dataset.agent = state;
    $("#brand-mark").dataset.state = state;
    const s = $("#brand-status");
    s.textContent = text || systemText;
    s.classList.toggle("live", state !== "idle");
  }

  function showLive(state, label) {
    if (!liveRow) {
      liveRow = mk("div", "live-row");
      liveRow.innerHTML = '<div class="agent-mark"><img src="/static/logo.png" alt=""></div><span class="live-label"></span><span class="live-time"></span>';
      liveStart = Date.now();
      liveTimer = setInterval(() => {
        const s = Math.round((Date.now() - liveStart) / 1000);
        if (liveRow) liveRow.querySelector(".live-time").textContent = s >= 2 ? (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`) : "";
      }, 1000);
    }
    liveRow.querySelector(".agent-mark").dataset.state = state;
    const l = liveRow.querySelector(".live-label");
    if (l.textContent !== label) { l.textContent = label; l.classList.remove("swap"); void l.offsetWidth; l.classList.add("swap"); }
    if (liveRow.parentNode !== chatEl || chatEl.lastElementChild !== liveRow) chatEl.appendChild(liveRow);
    toBottom();
    setBrand(state, label);
  }

  function hideLive(next = "idle") {
    if (liveRow) { liveRow.remove(); liveRow = null; }
    clearInterval(liveTimer);
    if (next === "idle") setBrand("idle");
  }

  const baseHandler = window.handleExtraEvent;
  window.handleExtraEvent = (msg) => {
    try {
      const t = msg.type;
      if (t === "thinking_chunk") showLive("thinking", "Réfléchit…");
      else if (t === "tool_start") {
        const p = msg.payload || {};
        const hit = TOOL_LABELS.find(([re]) => re.test(p.tool || ""));
        showLive(p.tool === "ask_user" ? "waiting" : "working", hit ? hit[1](p.args || {}) : p.say || `Utilise ${p.tool}`);
      } else if (t === "tool_result") { if (liveRow) showLive("thinking", "Analyse le résultat…"); }
      else if (t === "stream_start") { hideLive("writing"); setBrand("writing", "Écrit la réponse…"); }
      else if (t === "stream_end" || t === "final" || t === "stopped") { hideLive("idle"); }
      else if (t === "idle") hideLive("idle");
      else if (t === "user_action") { hideLive("waiting"); setBrand("waiting", "Attend ta réponse"); }
      else if (t === "user_action_done") setBrand("idle");
    } catch (_) {}
    return baseHandler ? baseHandler(msg) : false;
  };

  // Les messages qui arrivent pendant la session apparaissent en douceur (pas l'historique rechargé)
  new MutationObserver((muts) => {
    const added = muts.flatMap(m => [...m.addedNodes]).filter(n => n.nodeType === 1);
    if (added.some(n => n.classList.contains("thinking")) && !liveRow) showLive("thinking", "Réfléchit…");
    if (added.length <= 3) added.forEach(n => { if (!n.classList.contains("live-row")) n.classList.add("fresh"); });
    if (liveRow && added.some(n => n !== liveRow && !n.classList.contains("thinking"))) chatEl.appendChild(liveRow);
  }).observe(chatEl, { childList: true });

  // ---------- Bouton d'envoi ----------
  const input = $("#input"), send = $("#send");
  const syncSend = () => send.classList.toggle("empty", !input.value.trim());
  input.addEventListener("input", syncSend);
  syncSend();
  const launch = () => { if (!input.value.trim()) return; send.classList.remove("launch"); void send.offsetWidth; send.classList.add("launch"); };
  send.addEventListener("pointerdown", launch);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) launch(); });
  setInterval(syncSend, 600);  // après un envoi, la zone est vidée par le script principal

  // ---------- Relief 3D au survol (cartes, tuiles, thèmes, chat de l'accueil) ----------
  const TILT = ".suggestion, .ext-tile, .theme-card, .hero-tile";
  let tilted = null;
  document.addEventListener("pointermove", (e) => {
    if (reduce || e.pointerType === "touch") return;
    const el = e.target.closest && e.target.closest(TILT);
    if (tilted && tilted !== el) resetTilt(tilted);
    if (!el) return;
    tilted = el;
    if (!el.classList.contains("tilt")) {
      el.classList.add("tilt");
      if (!el.classList.contains("hero-tile")) el.appendChild(mk("span", "tilt-glare"));
    }
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
    const max = el.classList.contains("hero-tile") ? 18 : 7;
    el.classList.add("tilting");
    el.style.transform = `perspective(700px) rotateX(${(0.5 - py) * max}deg) rotateY(${(px - 0.5) * max}deg) translateZ(${el.classList.contains("hero-tile") ? 20 : 6}px)`;
    el.style.setProperty("--gx", `${px * 100}%`);
    el.style.setProperty("--gy", `${py * 100}%`);
  }, { passive: true });
  function resetTilt(el) { el.classList.remove("tilting"); el.style.transform = ""; tilted = null; }
  document.addEventListener("pointerleave", () => tilted && resetTilt(tilted));

  // ---------- Thèmes : choix du fond animé ----------
  const themesCard = $(".themes-card");
  if (themesCard) {
    const box = mk("div", "bg-picker");
    box.appendChild(mk("div", "bg-picker-title", "Fond animé"));
    const row = mk("div", "bg-choices");
    [["constellation", "Constellation 3D"], ["nebuleuse", "Nébuleuse"], ["galaxie", "Galaxie"], ["hyperespace", "Hyperespace"],
     ["boreale", "Aurore boréale"], ["ondes", "Rubans"], ["particules", "Lucioles"], ["grille", "Grille rétro"],
     ["vagues", "Vagues 3D"], ["tunnel", "Tunnel"], ["cubes", "Cubes 3D"], ["sphere", "Sphère 3D"], ["terrain", "Relief 3D"],
     ["adn", "Hélice 3D"], ["pluie", "Pluie numérique"], ["flux", "Courants"], ["bokeh", "Bokeh"], ["etoiles", "Étoiles calmes"],
     ["lave", "Lampe à lave"], ["neige", "Neige"], ["circuit", "Circuit"], ["orbites", "Orbites 3D"], ["feux", "Feux d'artifice"], ["vortex", "Vortex"], ["lucioles", "Lucioles"], ["anneau", "Anneau 3D"], ["dunes", "Dunes"], ["cristaux", "Cristaux"],
    ["vitre", "Pluie sur vitre"], ["meduses", "Méduses"], ["sakura", "Pétales de sakura"], ["voielactee", "Voie lactée"], ["eclairs", "Orage lointain"], ["synthsun", "Soleil synthwave"], ["fumee", "Fumée"], ["bulles", "Bulles"], ["ville", "Ville la nuit"], ["poussiere", "Poussière d'or"], ["glitch", "Glitch"], ["spirale", "Galaxie spirale"], ["plancton", "Plancton (suit la souris)"], ["ruban", "Rubans de soie"], ["matrice", "Houle de points 3D"], ["horloge", "Horloge céleste"],
     ["aurore", "Lueurs douces"], ["aucun", "Aucun (fond uni)"]]
      .forEach(([id, label]) => {
        const b = mk("button", "bg-choice", label);
        b.type = "button";
        b.dataset.bg = id;
        b.addEventListener("click", () => window.setBackground && window.setBackground(id));
        row.appendChild(b);
      });
    box.appendChild(row);
    themesCard.insertBefore(box, themesCard.querySelector(".hint"));
  }

  // ---------- Raccourcis propres à l'habillage ----------
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") { e.preventDefault(); setCollapsed(!app.classList.contains("sb-collapsed")); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "j") { e.preventDefault(); setActivity(app.classList.contains("activity-closed")); }
  });

  refreshDates().then(renderConvs);
  updateTitle();
  updateSystem();
})();
