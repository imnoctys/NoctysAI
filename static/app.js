// ---------- Éléments ----------
const chat = document.getElementById("chat");
const activityLog = document.getElementById("activity-log");
const input = document.getElementById("input");
const sendBtn = document.getElementById("send");
const themeSwitcher = document.getElementById("theme-switcher");
const chatFooter = document.getElementById("chat-footer");
const modelRoleSelect = document.getElementById("model-role");

// ---------- Navigation (rail) ----------
document.querySelectorAll(".rail-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".rail-btn").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`panel-${btn.dataset.tab}`).classList.add("active");
    chatFooter.style.display = btn.dataset.tab === "chat" ? "flex" : "none";
    if (btn.dataset.tab === "tasks") { refreshTasks(); refreshLearning(); refreshRoutines(); refreshProcesses(); }
    if (btn.dataset.tab === "files") setFilesMode(filesMode);
    if (btn.dataset.tab === "models") refreshModels();
    if (btn.dataset.tab === "extensions") refreshExtensions();
    if (btn.dataset.tab === "code") refreshCode();
    if (btn.dataset.tab === "memory") { refreshMemory(); refreshDocuments(); }
    if (btn.dataset.tab === "vm") refreshVM();
    if (btn.dataset.tab === "settings") loadSettings();
  });
});

// ---------- Guide de l'interface ----------
const helpOverlay = document.getElementById("help-overlay");
document.getElementById("help-btn").addEventListener("click", () => helpOverlay.classList.add("visible"));
document.getElementById("help-close").addEventListener("click", () => helpOverlay.classList.remove("visible"));
document.getElementById("help-dismiss").addEventListener("click", () => {
  helpOverlay.classList.remove("visible");
  localStorage.setItem("onboardingSeen", "true");
});
if (!localStorage.getItem("onboardingSeen")) {
  helpOverlay.classList.add("visible");
}

// ---------- Thèmes ----------
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  themeSwitcher.value = theme;
  localStorage.setItem("theme", theme);
  if (theme === "custom") applyCustomThemeVars();
}

function applyCustomThemeVars() {
  const custom = JSON.parse(localStorage.getItem("customTheme") || "{}");
  const root = document.documentElement.style;
  if (custom.bg) root.setProperty("--bg", custom.bg);
  if (custom.panel) root.setProperty("--panel", custom.panel);
  if (custom.text) root.setProperty("--text", custom.text);
  if (custom.accent) root.setProperty("--accent", custom.accent);
}

fetch("/config").then(r => r.json()).then(cfg => {
  applyTheme(localStorage.getItem("theme") || cfg.theme);
  if (cfg.active_role) modelRoleSelect.value = cfg.active_role;
});

themeSwitcher.addEventListener("change", e => applyTheme(e.target.value));

document.getElementById("save-theme")?.addEventListener("click", () => {
  const custom = {
    bg: document.getElementById("c-bg").value,
    panel: document.getElementById("c-panel").value,
    text: document.getElementById("c-text").value,
    accent: document.getElementById("c-accent").value,
  };
  localStorage.setItem("customTheme", JSON.stringify(custom));
  applyTheme("custom");
});

modelRoleSelect.addEventListener("change", async (e) => {
  await fetch("/model/switch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: e.target.value }),
  });
  refreshStatus();
});

// ---------- Statut live ----------
async function refreshStatus() {
  if (window.AgentNet?.isDown() || document.hidden) return;
  try {
    const res = await fetch("/status");
    const s = await res.json();
    const dotOllama = document.getElementById("dot-ollama");
    const dotDocker = document.getElementById("dot-docker");
    dotOllama.className = "status-dot " + (s.ollama ? "ok" : "down");
    dotDocker.className = "status-dot " + (s.docker ? "ok" : "down");
    document.getElementById("sandbox-label").textContent = s.sandbox_mode;
    document.getElementById("dot-learning").className = "status-dot " + (s.learning_active ? "ok" : "");
    const loadEl = document.getElementById("model-load");
    const loaded = asArray(s.loaded_models).find(m => m.name && !m.name.includes("embed")) || null;
    if (loaded) {
      const short = loaded.name.replace(/^[^/]+\//, "");
      const parts = [short];
      if (loaded.gpu_percent != null) parts.push(`${loaded.gpu_percent} % GPU`);
      if (s.last_stats && s.last_stats.tokens_per_s) parts.push(`${s.last_stats.tokens_per_s} tok/s`);
      loadEl.textContent = parts.join(" · ");
      loadEl.classList.add("loaded");
      loadEl.title = `Modèle chargé : ${loaded.name} (${loaded.size_gb} Go, dont ${loaded.gpu_percent} % sur la carte graphique). ` +
        "Le reste est en RAM : c'est normal pour ce modèle sur une carte de 16 Go.";
    } else {
      loadEl.textContent = s.ollama ? "modèle non chargé (il se charge au 1er message)" : "Ollama hors ligne";
      loadEl.classList.remove("loaded");
    }
  } catch (e) {
    // le serveur redémarre peut-être (auto-modification) — on réessaiera au prochain tick
  }
}
refreshStatus();
setInterval(refreshStatus, 10000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshStatus(); });

// ---------- Chat + flux d'activité (partagé avec les tâches de fond) ----------
// Les réponses du serveur peuvent être une erreur au lieu de la liste attendue :
// l'interface ne doit jamais casser pour autant.
function asArray(x) { return Array.isArray(x) ? x : []; }

// ---------- Notifications (remplacent les alert()) ----------
// Messages : en haut au centre, opaques, toujours au-dessus du reste. Un doublon compte (×2) au lieu de s'empiler.
function toast(text, kind = "") {
  const box = document.getElementById("toasts"), msg = String(text || "").replace(/^\s*[✓✗❌✔]\s*/, "").trim();
  if (!msg) return;
  const same = [...box.children].find(t => t.dataset.msg === msg);
  if (same) { const n = +(same.dataset.n || 1) + 1; same.dataset.n = n; same.querySelector(".toast-n").textContent = "×" + n; same.arm(); return; }
  const div = document.createElement("div"), txt = document.createElement("span"), n = document.createElement("small"), x = document.createElement("button");
  div.className = `toast ${kind}`; div.dataset.msg = msg; div.setAttribute("role", kind === "error" ? "alert" : "status");
  txt.className = "toast-t"; txt.textContent = msg; n.className = "toast-n"; x.type = "button"; x.className = "toast-x"; x.textContent = "×"; x.setAttribute("aria-label", "Fermer ce message");
  x.onclick = () => div.remove(); div.append(txt, n, x); box.appendChild(div);
  while (box.children.length > 4) box.firstElementChild.remove();
  let t = 0; div.arm = () => { clearTimeout(t); t = setTimeout(() => div.remove(), kind === "error" ? 10000 : Math.min(9000, 3500 + msg.length * 40)); };
  div.onmouseenter = () => clearTimeout(t); div.onmouseleave = div.arm; div.arm();
}

function clearEmptyState() {
  const empty = chat.querySelector(".chat-empty");
  if (empty) empty.remove();
}

function showEmptyState() {
  if (chat.children.length) return;
  const suggestions = [
    ["🔎", "Fais une recherche recoupée sur les meilleurs modèles d'IA open-source du moment et compare-les"],
    ["🐍", "Écris un petit jeu Snake en Python, ouvre-le dans VS Code dans ta VM et lance-le"],
    ["☁", "Trouve un hébergeur gratuit pour mettre mon site en ligne et aide-moi à m'inscrire"],
    ["📅", "Programme une veille tech chaque matin, résumée dans workspace/veille.md"],
  ];
  const h = new Date().getHours();
  const hello = h < 6 ? "Bonne nuit" : h < 18 ? "Bonjour" : "Bonsoir";
  const wrap = document.createElement("div");
  wrap.className = "chat-empty";
  wrap.innerHTML = '<div class="hero-mark"><div class="hero-tile"><span class="halo"></span><img src="/static/logo.png" alt=""></div></div><div></div><p class="hint empty-sub"></p><div class="suggestions"></div>';
  wrap.children[1].textContent = `${hello} ! Que veux-tu que je fasse ?`;
  wrap.children[2].textContent = "Je cherche, je code, je teste et je retiens. Ctrl+K ouvre toutes les commandes.";
  suggestions.forEach(([icon, text]) => {
    const b = document.createElement("button");
    b.className = "suggestion";
    const i = document.createElement("span");
    i.className = "sugg-icon";
    i.textContent = icon;
    const t = document.createElement("span");
    t.textContent = text;
    b.append(i, t);
    b.addEventListener("click", () => { input.value = text; input.dispatchEvent(new Event("input")); input.focus(); });
    wrap.querySelector(".suggestions").appendChild(b);
  });
  chat.appendChild(wrap);
}

function addBubble(role, text) {
  clearEmptyState();
  const div = document.createElement("div");
  div.className = `bubble ${role}`;
  div.dataset.ts = Date.now();
  if (role === "agent") {
    setMarkdown(div, text);
    div.dataset.raw = text;
    // Chaque réponse de l'IA a ses actions : copier, et régénérer pour la dernière
    const wrap = document.createElement("div");
    wrap.className = "msg-wrap agent";
    const actions = buildMsgActions(div, wrap);
    wrap.appendChild(div);
    wrap.appendChild(actions);
    chat.appendChild(wrap);
  } else {
    div.textContent = text;
    chat.appendChild(div);
  }
  toBottom(role === "user");
  return div;
}

// La page reste en bas pendant que l'IA écrit. Dès que tu remontes pour lire, elle ne bouge plus ; reviens en bas et elle suit de nouveau.
const follow = { on: true, last: 0, raf: 0, up: 0, doigt: 0 };
function toBottom(force) { if (force) follow.on = true; if (follow.on) chat.scrollTo({ top: chat.scrollHeight, behavior: "instant" }); }
chat.addEventListener("scroll", () => {
  const left = chat.scrollHeight - chat.scrollTop - chat.clientHeight;
  if (left < 40) { if (performance.now() - follow.up > 400) follow.on = true; } else if (chat.scrollTop < follow.last - 1) follow.on = false;
  follow.last = chat.scrollTop;
}, { passive: true });
// Molette, doigt, clavier ou barre de défilement vers le haut : elle s'arrête de suivre tout de suite. Attendre que la page ait bougé ne suffit pas : sur un PC chargé, le texte qui arrive la ramenait en bas avant.
function goUp(t) { for (let e = t; e && e !== chat; e = e.parentElement) if (e.scrollTop > 0) return; if (chat.scrollTop > 0) { follow.on = false; follow.up = performance.now(); } }
chat.addEventListener("wheel", (e) => { if (e.deltaY < 0 && !e.ctrlKey) goUp(e.target); }, { passive: true });
chat.addEventListener("touchstart", (e) => { follow.doigt = e.touches[0].clientY; }, { passive: true });
chat.addEventListener("touchmove", (e) => { if (e.touches[0].clientY - follow.doigt > 6) goUp(e.target); }, { passive: true });
chat.addEventListener("pointerdown", (e) => { if (e.target === chat && e.offsetX > chat.clientWidth) goUp(chat); });
chat.addEventListener("keydown", (e) => { if (/^(PageUp|ArrowUp|Home)$/.test(e.key) && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) goUp(e.target); });
new MutationObserver(() => { cancelAnimationFrame(follow.raf); follow.raf = requestAnimationFrame(() => toBottom()); }).observe(chat, { childList: true, subtree: true, characterData: true });
chat.addEventListener("load", () => toBottom(), true);      // une image qui finit de s'afficher pousse le texte

// Barre d'actions sous chaque réponse : haut/bas, copier, télécharger, code, régénérer, continuer…
const MSG_ICONS = {
  top: '<path d="M12 19V5M5 12l7-7 7 7"/>', bottom: '<path d="M12 5v14M5 12l7 7 7-7"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  dl: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', code: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4"/>',
  regen: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>', more: '<path d="M5 12h14M12 5v14"/>',
  speak: '<path d="M4 10v4h4l5 4V6L8 10H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
};
function buildMsgActions(div, wrap) {
  const actions = document.createElement("div");
  actions.className = "msg-actions";
  const raw = () => div.dataset.raw || div.innerText;
  const flash = (b, txt) => { const old = b.dataset.tip; b.dataset.tip = txt; b.classList.add("done"); setTimeout(() => { b.dataset.tip = old; b.classList.remove("done"); }, 1400); };
  const add = (act, icon, tip, fn, label) => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.act = act;
    b.dataset.tip = tip;
    b.setAttribute("aria-label", tip);
    b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${MSG_ICONS[icon]}</svg>` + (label ? `<span>${label}</span>` : "");
    b.addEventListener("click", (e) => fn(b, e));
    actions.appendChild(b);
    return b;
  };
  add("top", "top", "Début de la réponse", () => wrap.scrollIntoView({ behavior: "smooth", block: "start" }));
  add("bottom", "bottom", "Tout en bas", () => chat.scrollTo({ top: chat.scrollHeight, behavior: "smooth" }));
  add("copy", "copy", "Copier la réponse", async (b) => {
    try { await navigator.clipboard.writeText(raw()); flash(b, "Copié ✓"); } catch (_) { flash(b, "Échec"); }
  });
  add("dl", "dl", "Télécharger (.md)", () => {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    downloadText(raw(), `noctysai-reponse-${stamp}.md`);
  });
  add("code", "code", "Télécharger le code", () => {
    const blocks = [...raw().matchAll(/```([\w+#.-]*)[^\n]*\n([\s\S]*?)```/g)];
    if (!blocks.length) { toast("Pas de bloc de code dans cette réponse.", "info"); return; }
    blocks.forEach((m, i) => setTimeout(() => downloadText(m[2], `code-${i + 1}.${codeExt(m[1])}`), i * 250));
  });
  add("continue", "more", "Continuer la réponse", () => {
    if (document.getElementById("stop").style.display !== "none") return;
    input.value = "Continue ta réponse précédente exactement là où elle s'est arrêtée.";
    send();
  });
  add("speak", "speak", "Lire à voix haute", (b) => window.Speech && window.Speech.toggle(raw(), b));
  add("regen", "regen", "Régénérer", regenerate, "Régénérer");
  const stats = document.createElement("span");
  stats.className = "msg-stats";
  actions.appendChild(stats);
  // « Télécharger le code » seulement s'il y a du code
  const refresh = () => { actions.querySelector('[data-act="code"]').hidden = !/```/.test(raw()); };
  refresh();
  new MutationObserver(refresh).observe(div, { childList: true });
  return actions;
}

function markLastAgentMessage() {
  const wraps = chat.querySelectorAll(".msg-wrap.agent");
  wraps.forEach((w, i) => {
    const last = i === wraps.length - 1;
    w.classList.toggle("last", last);
    w.querySelector('[data-act="regen"]').style.display = last ? "" : "none";
    const c = w.querySelector('[data-act="continue"]');
    if (c) c.style.display = last ? "" : "none";
  });
}

function regenerate() {
  if (document.getElementById("stop").style.display !== "none") return;  // une réponse est en cours
  if (!window._ws || window._ws.readyState !== WebSocket.OPEN) { toast("Serveur injoignable.", "error"); return; }
  // On retire ce qui suit la dernière question, et on la renvoie
  const users = chat.querySelectorAll(".bubble.user");
  const lastUser = users[users.length - 1];
  if (!lastUser) return;
  while (lastUser.nextElementSibling) lastUser.nextElementSibling.remove();
  thinkingBubble = addThinkingBubble();
  window._ws.send(JSON.stringify({ type: "regenerate", mode: window.currentMode ? window.currentMode() : undefined,
    think: window.Composer ? window.Composer.thinkValue() : undefined }));
  setBusy(true);
}

function showStats(stats) {
  const wraps = chat.querySelectorAll(".msg-wrap.agent");
  const last = wraps[wraps.length - 1];
  if (!last || !stats) return;
  const parts = [];
  if (stats.tokens_per_s) parts.push(`${stats.tokens_per_s} tok/s`);
  if (stats.tokens) parts.push(`${stats.tokens} tokens`);
  if (stats.steps > 1) parts.push(`${stats.steps} étapes`);
  last.querySelector(".msg-stats").textContent = parts.join(" · ");
}

function setBusy(busy) {
  sendBtn.style.display = busy ? "none" : "";
  document.getElementById("stop").style.display = busy ? "" : "none";
}

let thinkingItem = null;

function appendThinking(text) {
  if (thinkingItem && !thinkingItem.isConnected) thinkingItem = null;
  if (!thinkingItem) {
    thinkingItem = document.createElement("div");
    thinkingItem.className = "activity-item thinking-live";
    thinkingItem.dataset.kind = "think";
    thinkingItem.innerHTML = "<strong>Raisonnement</strong><div class=\"act-steps\"></div>";
    thinkingItem._raw = "";
    activityLog.appendChild(thinkingItem);
  }
  const box = thinkingItem.querySelector(".act-steps");
  // Tout le raisonnement est gardé, en étapes numérotées ; on ne suit le bas que si l'utilisateur
  // n'est pas remonté pour lire
  const follow = activityLog.scrollHeight - activityLog.scrollTop - activityLog.clientHeight < 60;
  const boxFollow = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  thinkingItem._raw = (thinkingItem._raw + text).slice(-40000);
  if (!thinkingItem._queued) {
    thinkingItem._queued = true;
    const item = thinkingItem;
    requestAnimationFrame(() => {
      item._queued = false;
      if (window.ThinkSteps) window.ThinkSteps.render(box, [{ kind: "think", text: item._raw }], true);
      else box.textContent = item._raw;
      if (boxFollow) box.scrollTop = box.scrollHeight;
      if (follow) activityLog.scrollTop = activityLog.scrollHeight;
    });
  }
  if (!thinkingItem.querySelector(".think-more") && thinkingItem._raw.length > 600) {
    const more = document.createElement("button");
    more.type = "button";
    more.className = "think-more";
    more.textContent = "Tout voir";
    const item = thinkingItem;
    more.addEventListener("click", () => {
      const open = item.classList.toggle("expanded");
      more.textContent = open ? "Réduire" : "Tout voir";
    });
    thinkingItem.appendChild(more);
  }
}

// Les arguments d'un outil, lisibles : ce que le titre dit déjà n'est pas répété, un long texte est résumé
function argsText(args, said) {
  return Object.entries(args || {}).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]).filter(([, v]) => v && !String(said || "").includes(v.slice(0, 60)))
    .map(([k, v]) => `${k} : ${v.length > 180 ? v.slice(0, 140).trimEnd() + `… (${v.length} caractères)` : v}`).join("\n");
}

function addActivity(label, detail) {
  if (thinkingItem) thinkingItem.querySelectorAll(".tt-step.current").forEach(x => x.classList.remove("current"));
  thinkingItem = null;  // le prochain raisonnement ouvrira une nouvelle ligne
  const div = document.createElement("div");
  div.className = "activity-item";
  // textContent partout : le titre et le détail peuvent venir d'une page web ou d'un fichier lu par l'IA
  const titre = document.createElement("strong"), corps = document.createElement("span"); titre.textContent = label; corps.textContent = detail;
  div.append(titre, document.createElement("br"), corps);
  // Un clic déplie le détail complet (résultat d'outil long)
  div.addEventListener("click", (e) => { if (!e.target.closest("a, button") && !getSelection().toString()) div.classList.toggle("open"); });
  const follow = activityLog.scrollHeight - activityLog.scrollTop - activityLog.clientHeight < 80;
  activityLog.appendChild(div);
  // On ne ramène en bas que si l'utilisateur y était déjà : il peut remonter lire tranquillement
  if (follow) activityLog.scrollTop = activityLog.scrollHeight;
  else document.dispatchEvent(new CustomEvent("activity-new"));
}

function addThinkingBubble() {
  clearEmptyState();
  const div = document.createElement("div");
  div.className = "bubble agent thinking";
  div.innerHTML = "<span></span><span></span><span></span>";
  chat.appendChild(div);
  toBottom();
  return div;
}

let streamingBubble = null;
let thinkingBubble = null;

function connectWs() {
  const ws = new WebSocket(`ws://${location.host}/ws/chat`);

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    try { window.Trace && window.Trace.onEvent(msg); } catch (_) {}  // réflexion + sites consultés dans la conversation
    try { window.Screen2 && window.Screen2.relay(msg); } catch (_) {}  // deuxième écran

    // Dès qu'un premier événement arrive pour cette réponse, on retire l'indicateur "..."
    if (msg.type === "ui_event") { window.dispatchEvent(new CustomEvent("agent-ui", { detail: msg })); try { window.handleExtraEvent && window.handleExtraEvent(msg); } catch (_) {} return; }  // thèmes appliqués par l'IA
    if (window.handleExtraEvent && window.handleExtraEvent(msg)) return;  // modes, passage de main (features.js)
    if (thinkingBubble && msg.type !== "task_event" && msg.type !== "idle") { thinkingBubble.remove(); thinkingBubble = null; }

    if (msg.type === "thinking_chunk") {
      appendThinking(msg.payload);
    } else if (msg.type === "thought") {
      addActivity("Réflexion", msg.payload);
    } else if (msg.type === "tool_start") {
      addActivity(msg.payload.say || `Exécution : ${msg.payload.tool}`, argsText(msg.payload.args, msg.payload.say));
    } else if (msg.type === "tool_result") {
      addActivity(msg.payload.ok === false ? "Échec" : "Résultat", (msg.payload.result || "").replace(/^\[exit code 0\]\s*(STDOUT:\s*)?/, "").slice(0, 400));
    } else if (msg.type === "stream_start") {
      streamingBubble = addBubble("agent", "");
      streamingBubble.dataset.raw = "";
      streamingBubble.classList.add("streaming");
    } else if (msg.type === "stream_chunk") {
      if (!streamingBubble) { streamingBubble = addBubble("agent", ""); streamingBubble.dataset.raw = ""; streamingBubble.classList.add("streaming"); }
      streamingBubble.dataset.raw += msg.payload;
      streamingBubble.textContent = streamingBubble.dataset.raw;
      toBottom();
    } else if (msg.type === "stream_end") {
      // Une fois la réponse complète, on la remet en forme (titres, listes, blocs de code copiables)
      if (streamingBubble) {
        streamingBubble.classList.remove("streaming");
        setMarkdown(streamingBubble, streamingBubble.dataset.raw || "");
      }
      streamingBubble = null;
    } else if (msg.type === "stream_reset") {
      // L'IA a refusé inutilement : on efface ce brouillon, la vraie réponse s'écrit à la place
      const b = streamingBubble || [...chat.querySelectorAll(".msg-wrap.agent .bubble")].pop();
      if (b) (b.closest(".msg-wrap") || b).remove();
      streamingBubble = null;
    } else if (msg.type === "final_replace") {
      // La relecture a amélioré la réponse déjà affichée : on la remplace sur place
      const last = [...chat.querySelectorAll(".msg-wrap.agent .bubble")].pop();
      if (last) {
        last.dataset.raw = msg.payload;
        setMarkdown(last, msg.payload);
        last.classList.add("revised");
        last.title = "Réponse relue et améliorée avant la fin";
      } else addBubble("agent", msg.payload);
    } else if (msg.type === "final") {
      streamingBubble = null;
      addBubble("agent", msg.payload);
    } else if (msg.type === "stopped") {
      if (streamingBubble) { streamingBubble.classList.remove("streaming"); streamingBubble = null; }
      toast("Génération arrêtée.");
    } else if (msg.type === "idle") {
      setTimeout(() => window.dispatchEvent(new CustomEvent("agent-idle")), 30);
      document.querySelectorAll(".act-steps .tt-step.current").forEach(x => x.classList.remove("current"));
      if (thinkingBubble) { thinkingBubble.remove(); thinkingBubble = null; }
      setBusy(false);
      const lastReply = [...chat.querySelectorAll(".msg-wrap.agent .bubble")].pop();
      notify("Réponse prête", lastReply ? (lastReply.dataset.raw || lastReply.innerText).slice(0, 140) : "");
      markLastAgentMessage();
      window.Composer?.afterReply();
      const titre = document.getElementById("conversation-select").selectedOptions[0];
      if (!titre || titre.textContent === "Nouvelle conversation") refreshConversations().then(() => window.renderConvs && window.renderConvs());
    } else if (msg.type === "stats") {
      showStats(msg.payload);
      refreshStatus();
    } else if (msg.type === "file_diff") {
      addDiffActivity(msg.payload, "");
    }

    if (msg.type === "task_event") {
      const prefix = `[tâche ${msg.task_id}]`;
      if (msg.event === "progress") addActivity(`${prefix} progression`, msg.payload);
      else if (msg.event === "tool_start") addActivity(`${prefix} ${msg.payload.say || msg.payload.tool}`, argsText(msg.payload.args, msg.payload.say));
      else if (msg.event === "tool_result") addActivity(`${prefix} résultat`, (msg.payload.result || "").slice(0, 400));
      else if (msg.event === "done") { addActivity(`${prefix} terminé`, msg.payload); addBubble("agent", `Tâche ${msg.task_id} terminée — ${msg.payload}`); }
      else if (msg.event === "stopped") addActivity(`${prefix} arrêtée`, msg.payload);
      else if (msg.event === "timeout") addActivity(`${prefix} timeout`, msg.payload);
      else if (msg.event === "error") addActivity(`${prefix} erreur`, msg.payload);
      if (["done", "error", "timeout"].includes(msg.event)) {
        const titles = { done: "Tâche terminée", error: "Tâche en erreur", timeout: "Tâche arrêtée (limite atteinte)" };
        notify(titles[msg.event], String(msg.payload || msg.task_id));
      }
      else if (msg.event === "notebook") addActivity(`${prefix} carnet de bord`, msg.payload);
      else if (msg.event === "file_diff") addDiffActivity(msg.payload, prefix + " ");
      if (document.getElementById("panel-tasks").classList.contains("active")) refreshTasks();
    }
  };

  ws.onopen = () => setBusy(false);

  ws.onclose = () => {
    if (window.__stopping) return;
    // le serveur a peut-être redémarré (auto-modification) : on retente la connexion
    setTimeout(connectWs, 1500);
  };

  window._ws = ws;
}
connectWs();

// Le modèle se charge dès que la fenêtre est visible : la première réponse n'attend pas (réglage « Charger le modèle dès l'ouverture »)
const warmModel = () => { if (document.visibilityState === "visible") fetch("/models/warm", { method: "POST", headers: { "X-Agent-UI": "1" } }).catch(() => {}); };
document.addEventListener("visibilitychange", warmModel); setTimeout(warmModel, 1500);

async function send() {
  let text = input.value.trim();
  if (!text && !pendingFiles.length) return;
  if (document.getElementById("stop").style.display !== "none") return;
  if (!window._ws || window._ws.readyState !== WebSocket.OPEN) {
    toast("Serveur injoignable pour l'instant — reconnexion en cours...", "error");
    return;
  }
  const files = pendingFiles.splice(0);
  renderAttachments();
  input.value = "";

  const bubble = addBubble("user", text || "(fichiers joints)");
  if (files.length) {
    const chips = document.createElement("div");
    chips.className = "chips";
    files.forEach(f => chips.appendChild(makeChip(f, null)));
    bubble.appendChild(chips);
    let uploaded;
    try {
      uploaded = await Promise.all(files.map(uploadFile));
    } catch (e) {
      toast("Échec de l'envoi d'un fichier : " + e.message, "error");
      return;
    }
    const lines = uploaded.map(u => u.kind === "image"
      ? `- ${u.path} (image : regarde-la avec read_image)`
      : `- ${u.path} (fichier : lis-le avec read_file / read_lines, ou index_document s'il est long)`);
    text = (text || "Regarde ces fichiers.") + "\n\n[Fichiers joints, dans ton workspace :\n" + lines.join("\n") + "]";
  }
  thinkingBubble = addThinkingBubble();
  const opts = window.Composer ? window.Composer.take() : {};
  window._ws.send(JSON.stringify({ text, mode: window.currentMode ? window.currentMode() : undefined, ...opts }));
  input.dispatchEvent(new Event("input"));
  setBusy(true);
}

// ---------- Pièces jointes ----------
const pendingFiles = [];

function makeChip(file, onRemove) {
  const chip = document.createElement("span");
  chip.className = "chip";
  if (file.type && file.type.startsWith("image/")) {
    const img = document.createElement("img");
    img.src = URL.createObjectURL(file);
    chip.appendChild(img);
  }
  const name = document.createElement("span");
  name.className = "chip-name";
  name.textContent = file.name;
  chip.appendChild(name);
  if (onRemove) {
    const x = document.createElement("button");
    x.textContent = "✕";
    x.title = "Retirer";
    x.addEventListener("click", onRemove);
    chip.appendChild(x);
  }
  return chip;
}

function renderAttachments() {
  const box = document.getElementById("attachments");
  box.innerHTML = "";
  pendingFiles.forEach((f, i) => box.appendChild(makeChip(f, () => { pendingFiles.splice(i, 1); renderAttachments(); })));
  box.style.display = pendingFiles.length ? "flex" : "none";
}

function addFiles(list) {
  for (const f of list) {
    if (f.size > 25 * 1024 * 1024) { toast(`${f.name} : trop gros (25 Mo maximum).`, "error"); continue; }
    pendingFiles.push(f);
  }
  renderAttachments();
  input.focus();
}

function uploadFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(file.name));
    reader.onload = async () => {
      const data_b64 = String(reader.result).split(",")[1] || "";
      const res = await fetch("/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: file.name || "image.png", data_b64 }),
      });
      const data = await res.json();
      data.error ? reject(new Error(data.error)) : resolve(data);
    };
    reader.readAsDataURL(file);
  });
}

document.getElementById("attach-btn").addEventListener("click", () => document.getElementById("attach-input").click());
document.getElementById("attach-input").addEventListener("change", (e) => { addFiles(e.target.files); e.target.value = ""; });
input.addEventListener("paste", (e) => {
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) { e.preventDefault(); addFiles(files.map((f, i) => f.name ? f : new File([f], `collage_${i}.png`, { type: f.type }))); }
});
const chatPanel = document.getElementById("panel-chat");
chatPanel.addEventListener("dragover", (e) => { e.preventDefault(); chat.classList.add("dragging"); });
chatPanel.addEventListener("dragleave", (e) => { if (!chatPanel.contains(e.relatedTarget)) chat.classList.remove("dragging"); });
chatPanel.addEventListener("drop", (e) => {
  e.preventDefault();
  chat.classList.remove("dragging");
  if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
});

// ---------- Diffs ----------
function renderDiff(text, container) {
  container.innerHTML = "";
  for (const line of String(text).split("\n")) {
    const div = document.createElement("div");
    div.className = "diff-line" + (line.startsWith("+++") || line.startsWith("---") ? " meta"
      : line.startsWith("+") ? " add" : line.startsWith("-") ? " del" : line.startsWith("@@") ? " hunk" : "");
    div.textContent = line || " ";
    container.appendChild(div);
  }
}

async function undoChange(id, button) {
  const res = await fetch(`/history/${encodeURIComponent(id)}/undo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  const data = await res.json();
  const ok = Boolean(data.result && data.result.startsWith("Annulé"));
  toast(data.result || "Échec de l'annulation.", ok ? "success" : "error");
  if (ok && button) { button.disabled = true; button.textContent = "Annulé"; }
  return ok;
}

function addDiffActivity(entry, prefix) {
  thinkingItem = null;
  const div = document.createElement("div");
  div.className = "activity-item file-change";
  div.innerHTML = `<div class="row"><strong></strong><span class="counts"></span></div>
    <div class="row"><button class="ghost-btn" data-act="toggle">Voir</button><button class="danger-btn" data-act="undo">Annuler</button></div>
    <div class="activity-diff" style="display:none"></div>`;
  div.querySelector("strong").textContent = `${prefix}${entry.kind} : ${entry.path}`;
  div.querySelector(".counts").textContent = `+${entry.added} −${entry.removed}`;
  const box = div.querySelector(".activity-diff");
  renderDiff(entry.diff || "", box);
  div.querySelector('[data-act="toggle"]').addEventListener("click", (e) => {
    const open = box.style.display === "none";
    box.style.display = open ? "" : "none";
    e.target.textContent = open ? "Masquer" : "Voir";
  });
  div.querySelector('[data-act="undo"]').addEventListener("click", (e) => undoChange(entry.id, e.target));
  activityLog.appendChild(div);
  activityLog.scrollTop = activityLog.scrollHeight;
}

document.getElementById("stop").addEventListener("click", () => {
  if (window._ws && window._ws.readyState === WebSocket.OPEN) window._ws.send(JSON.stringify({ type: "stop" }));
});

sendBtn.addEventListener("click", send);
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    send();
  }
});

// ---------- Conversations (historique persistant) ----------
async function refreshConversations() {
  const res = await fetch("/conversations");
  const data = await res.json();
  const select = document.getElementById("conversation-select");
  select.innerHTML = "";
  (data.conversations || []).forEach(c => {
    const opt = document.createElement("option");
    opt.value = c.id;
    opt.textContent = c.title;
    if (c.id === data.current_id) opt.selected = true;
    select.appendChild(opt);
  });
  return data.current_id;
}

async function loadConversationMessages(convId) {
  const res = await fetch(`/conversations/${convId}/messages`);
  const data = await res.json();
  chat.innerHTML = "";
  (data.messages || []).forEach(m => {
    const b = addBubble(m.role === "user" ? "user" : "agent", m.content);
    if (b) { if (m.ts) b.dataset.ts = m.ts * 1000; else delete b.dataset.ts; b.classList.add("from-history"); }
  });
  markLastAgentMessage();
  showEmptyState();
}

document.getElementById("conversation-select").addEventListener("change", async (e) => {
  await fetch(`/conversations/${e.target.value}/switch`, { method: "POST" });
  await loadConversationMessages(e.target.value);
});

document.getElementById("new-conversation-btn").addEventListener("click", async () => {
  await fetch("/conversations/new", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ project: window.Projects ? window.Projects.active() : null }) });
  await refreshConversations();
  chat.innerHTML = "";
  showEmptyState();
});

document.getElementById("delete-conversation-btn").addEventListener("click", async () => {
  const select = document.getElementById("conversation-select");
  const currentId = select.value;
  if (!currentId) return;
  if (!confirm("Mettre cette conversation à la corbeille ? Tu pourras la restaurer pendant 30 jours.")) return;
  await fetch(`/conversations/${currentId}`, { method: "DELETE" });
  toast("Conversation mise à la corbeille (restaurable 30 jours).", "info");
  const newCurrentId = await refreshConversations();
  await loadConversationMessages(newCurrentId);
});

// Chargement initial de la conversation active au démarrage de la page
refreshConversations().then(convId => { if (convId) loadConversationMessages(convId); });

// ---------- Onglet Tâches ----------
document.getElementById("task-start").addEventListener("click", async () => {
  const goal = document.getElementById("task-goal").value.trim();
  if (!goal) return;
  await fetch("/tasks/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ goal, infinite: document.getElementById("task-infinite").checked }),
  });
  document.getElementById("task-goal").value = "";
  refreshTasks();
});

const STATUS_LABELS = {
  running: "en cours", done: "terminée", stopped: "arrêtée", error: "erreur",
  timeout: "limite atteinte", interrupted_by_restart: "interrompue",
};
const openNotebooks = new Set();

async function refreshTasks() {
  const res = await fetch("/tasks");
  const allTasks = asArray(await res.json());
  // Le mode apprentissage et les routines ont leurs propres sections
  const tasks = allTasks.filter(t => t.mode !== "learning" && !String(t.id).startsWith("routine_"));
  const container = document.getElementById("tasks-list");
  container.innerHTML = "";
  if (!tasks.length) {
    container.innerHTML = "<p class='hint'>Aucune tâche pour l'instant.</p>";
    return;
  }
  tasks.sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0)).forEach(t => {
    const div = document.createElement("div");
    div.className = "task-card";
    const last = [...(t.log || [])].reverse().find(e => ["progress", "done", "error", "notebook", "timeout"].includes(e.type));
    const canResume = ["stopped", "error", "timeout", "interrupted_by_restart"].includes(t.status);
    div.innerHTML = `
      <span class="status ${t.status}">${STATUS_LABELS[t.status] || t.status}</span>
      ${t.infinite ? '<span class="badge infinite">sans limite</span>' : ""}
      <span class="badge">${t.steps || 0} étapes</span>
      <div><strong></strong></div>
      <div class="last"></div>
      <div class="actions">
        ${t.status === "running" ? '<button class="danger-btn" data-act="stop">Arrêter</button>' : ""}
        ${canResume ? '<button data-act="resume">Reprendre</button>' : ""}
        <button class="ghost-btn" data-act="notebook">Carnet de bord</button>
      </div>
      <pre class="notebook-view" style="display:none"></pre>`;
    div.querySelector("strong").textContent = t.goal;
    div.querySelector(".last").textContent = last ? String(last.payload).slice(0, 220) : "";
    const nb = div.querySelector(".notebook-view");
    const showNotebook = async () => {
      nb.textContent = await (await fetch(`/tasks/${encodeURIComponent(t.id)}/notebook`)).text();
      nb.style.display = "";
    };
    if (openNotebooks.has(t.id)) showNotebook();
    div.querySelector('[data-act="notebook"]').addEventListener("click", () => {
      if (nb.style.display === "none") { openNotebooks.add(t.id); showNotebook(); }
      else { openNotebooks.delete(t.id); nb.style.display = "none"; }
    });
    const stop = div.querySelector('[data-act="stop"]');
    if (stop) stop.addEventListener("click", async () => {
      await fetch(`/tasks/${encodeURIComponent(t.id)}/stop`, { method: "POST" });
      setTimeout(refreshTasks, 300);
    });
    const resume = div.querySelector('[data-act="resume"]');
    if (resume) resume.addEventListener("click", async () => {
      const data = await (await fetch(`/tasks/${encodeURIComponent(t.id)}/resume`, { method: "POST" })).json();
      if (data.error) toast(data.error, "error"); else toast("Tâche reprise depuis son carnet de bord.", "success");
      setTimeout(refreshTasks, 300);
    });
    container.appendChild(div);
  });
}

// ---------- Programmes longue durée ----------
const openLogs = new Set();

async function refreshProcesses() {
  const list = asArray(await (await fetch("/processes")).json());
  const container = document.getElementById("processes-list");
  container.innerHTML = "";
  if (!list.length) {
    container.innerHTML = "<p class='hint'>Aucun programme en cours.</p>";
    return;
  }
  list.forEach(p => {
    const div = document.createElement("div");
    div.className = "task-card";
    div.innerHTML = `
      <span class="status ${p.status === "running" ? "running" : ""}">${p.status === "running" ? "en cours" : p.status.replace("exited", "terminé")}</span>
      <div><strong></strong></div>
      <div class="last"></div>
      <div class="actions">
        <button class="ghost-btn" data-act="logs">Logs</button>
        <button class="danger-btn" data-act="stop">Arrêter</button>
      </div>
      <pre class="process-logs" style="display:none"></pre>`;
    div.querySelector("strong").textContent = p.name || p.id;
    div.querySelector(".last").textContent = p.command;
    const pre = div.querySelector(".process-logs");
    const showLogs = async () => {
      pre.textContent = await (await fetch(`/processes/${encodeURIComponent(p.id)}/logs`)).text();
      pre.style.display = "";
      pre.scrollTop = pre.scrollHeight;
    };
    if (openLogs.has(p.id)) showLogs();
    div.querySelector('[data-act="logs"]').addEventListener("click", () => {
      if (pre.style.display === "none") { openLogs.add(p.id); showLogs(); }
      else { openLogs.delete(p.id); pre.style.display = "none"; }
    });
    div.querySelector('[data-act="stop"]').addEventListener("click", async () => {
      const r = await (await fetch(`/processes/${encodeURIComponent(p.id)}/stop`, { method: "POST" })).json();
      toast(r.result);
      refreshProcesses();
    });
    container.appendChild(div);
  });
}

// Pendant que l'onglet Tâches est ouvert, tout se met à jour tout seul
setInterval(() => {
  if (document.getElementById("panel-tasks").classList.contains("active")) {
    refreshTasks();
    refreshProcesses();
  }
}, 5000);

// ---------- Mode apprentissage libre ----------
let learningLogInterval = null;

document.getElementById("learning-start").addEventListener("click", async () => {
  const res = await fetch("/learning/start", { method: "POST" });
  const data = await res.json();
  if (data.error) toast(data.error, "error");
  refreshLearning();
});

document.getElementById("learning-stop").addEventListener("click", async () => {
  await fetch("/learning/stop", { method: "POST" });
  refreshLearning();
});

async function refreshLearning() {
  const res = await fetch("/learning/status");
  const s = await res.json();
  const stateEl = document.getElementById("learning-state");
  stateEl.textContent = s.active
    ? `Actif depuis ${new Date(s.started_at * 1000).toLocaleTimeString()} — ${s.cycles_logged} événements`
    : "Inactif";

  const logRes = await fetch("/learning/log");
  document.getElementById("learning-log-viewer").textContent = await logRes.text();

  if (s.active && !learningLogInterval) {
    learningLogInterval = setInterval(async () => {
      const logRes2 = await fetch("/learning/log");
      document.getElementById("learning-log-viewer").textContent = await logRes2.text();
      const statusRes2 = await fetch("/learning/status");
      const s2 = await statusRes2.json();
      document.getElementById("learning-state").textContent = s2.active
        ? `Actif depuis ${new Date(s2.started_at * 1000).toLocaleTimeString()} — ${s2.cycles_logged} événements`
        : "Inactif";
      if (!s2.active) {
        clearInterval(learningLogInterval);
        learningLogInterval = null;
      }
    }, 6000);
  }
}

// ---------- Onglet Mémoire ----------
document.getElementById("memory-add").addEventListener("click", async () => {
  const text = document.getElementById("memory-text").value.trim();
  const tags = document.getElementById("memory-tags").value.trim();
  if (!text) return;
  await fetch("/memory/remember", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, tags }),
  });
  document.getElementById("memory-text").value = "";
  document.getElementById("memory-tags").value = "";
  refreshMemory();
});

let memFilter = { q: "", tag: "" };
async function refreshMemory() {
  // « Ce que l'IA sait de toi » : chercher, filtrer, corriger, épingler (toujours rappelé à l'IA), oublier
  const res = await fetch("/memory");
  const entries = asArray(await res.json());
  const container = document.getElementById("memory-list");
  let bar = document.getElementById("memory-bar");
  if (!bar) {
    bar = document.createElement("div"); bar.id = "memory-bar"; bar.className = "mem-bar";
    bar.innerHTML = '<input type="search" class="mem-q" placeholder="Chercher dans ses souvenirs…" aria-label="Chercher dans les souvenirs"><div class="mem-tags"></div>';
    container.before(bar);
    let t; bar.querySelector(".mem-q").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { memFilter.q = e.target.value.trim().toLowerCase(); refreshMemory(); }, 200); });
  }
  const tags = {}; let pins = 0;
  entries.forEach(e => { if (e.pinned) pins++; String(e.tags || "").split(",").map(x => x.trim()).filter(Boolean).forEach(x => tags[x] = (tags[x] || 0) + 1); });
  const tb = bar.querySelector(".mem-tags"); tb.innerHTML = "";
  [["", `Tous · ${entries.length}`], ["★", `★ Épinglés · ${pins}`], ...Object.entries(tags).sort((x, y) => y[1] - x[1]).slice(0, 12).map(([k, n]) => [k, `${k} · ${n}`])].forEach(([k, label]) => {
    const c = document.createElement("button"); c.type = "button"; c.className = "mem-chip" + (memFilter.tag === k ? " on" : ""); c.textContent = label;
    c.addEventListener("click", () => { memFilter.tag = memFilter.tag === k ? "" : k; refreshMemory(); }); tb.appendChild(c);
  });
  container.innerHTML = "";
  container.className = "mem-grid";
  const list = entries.filter(e => (!memFilter.q || (e.text + " " + (e.tags || "")).toLowerCase().includes(memFilter.q)) &&
    (!memFilter.tag || (memFilter.tag === "★" ? e.pinned : String(e.tags || "").split(",").map(x => x.trim()).includes(memFilter.tag))))
    .sort((x, y) => (!!y.pinned - !!x.pinned) || (y.updated_at || y.created_at) - (x.updated_at || x.created_at));
  if (!list.length) {
    container.innerHTML = entries.length ? "<p class='hint'>Rien ne correspond.</p>" : "<p class='hint'>Aucun souvenir pour l'instant. L'IA retient toute seule ce qui compte, ou ajoute-en un ci-dessus.</p>";
    return;
  }
  list.forEach(e => {
    const div = document.createElement("article");
    div.className = "memory-card mem-card" + (e.pinned ? " pinned" : "");
    const top = document.createElement("div"); top.className = "mem-top";
    const pin = document.createElement("button"); pin.type = "button"; pin.className = "mem-pin"; pin.textContent = e.pinned ? "★" : "☆";
    pin.title = e.pinned ? "Ne plus épingler" : "Épingler : l'IA l'aura toujours en tête"; pin.setAttribute("aria-pressed", e.pinned ? "true" : "false");
    pin.addEventListener("click", async () => { await fetch(`/memory/${e.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pinned: !e.pinned }) }); refreshMemory(); });
    const date = document.createElement("small"); date.textContent = new Date((e.updated_at || e.created_at) * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
    top.append(pin, date); div.appendChild(top);
    const txt = document.createElement("p"); txt.className = "mem-text"; txt.textContent = e.text; div.appendChild(txt);
    if (e.tags) { const tg = document.createElement("div"); tg.className = "tags"; String(e.tags).split(",").map(x => x.trim()).filter(Boolean).forEach(x => { const s2 = document.createElement("span"); s2.textContent = x; tg.appendChild(s2); }); div.appendChild(tg); }
    const acts = document.createElement("div"); acts.className = "mem-acts";
    const edit = document.createElement("button"); edit.type = "button"; edit.className = "btn-ghost-sm"; edit.textContent = "Corriger";
    edit.addEventListener("click", () => {
      const ta = document.createElement("textarea"); ta.className = "mem-edit"; ta.value = e.text; ta.rows = Math.min(6, Math.max(2, Math.ceil(e.text.length / 60)));
      const tgi = document.createElement("input"); tgi.className = "mem-edit"; tgi.value = e.tags || ""; tgi.placeholder = "Étiquettes (virgules)";
      const save = document.createElement("button"); save.type = "button"; save.className = "btn-sm"; save.textContent = "Enregistrer";
      save.addEventListener("click", async () => { save.disabled = true; await fetch(`/memory/${e.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: ta.value, tags: tgi.value }) }); refreshMemory(); });
      txt.replaceWith(ta); acts.replaceChildren(tgi, save); ta.focus();
    });
    const del = document.createElement("button"); del.type = "button"; del.className = "btn-danger-ghost btn-sm"; del.textContent = "Oublier";
    del.addEventListener("click", async () => { if (!confirm("L'IA oublie ce souvenir pour de bon ?")) return; await fetch(`/memory/${e.id}`, { method: "DELETE" }); refreshMemory(); });
    acts.append(edit, del); div.appendChild(acts);
    container.appendChild(div);
  });
}

// ---------- Documents indexés (RAG) ----------
document.getElementById("doc-index-btn").addEventListener("click", async () => {
  const path = document.getElementById("doc-path").value.trim();
  if (!path) return;
  const btn = document.getElementById("doc-index-btn");
  btn.disabled = true;
  btn.textContent = "Indexation...";
  const res = await fetch("/documents/index", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path }),
  });
  const data = await res.json();
  btn.disabled = false;
  btn.textContent = "Indexer";
  toast(data.result || "Indexation lancée.", (data.result || "").startsWith("Erreur") ? "error" : "success");
  document.getElementById("doc-path").value = "";
  refreshDocuments();
});

async function refreshDocuments() {
  const res = await fetch("/documents");
  const list = asArray(await res.json());
  const container = document.getElementById("documents-list");
  container.innerHTML = "";
  if (!list.length) {
    container.innerHTML = "<p class='hint'>Aucun document indexé pour l'instant.</p>";
    return;
  }
  list.forEach(d => {
    const div = document.createElement("div");
    div.className = "memory-card";
    div.innerHTML = `
      <button class="delete-btn" data-source="${d.source}">Retirer</button>
      <div></div>
      <div class="tags">${d.chunks} fragment(s) indexé(s)</div>
    `;
    div.querySelector("div").textContent = d.source;
    container.appendChild(div);
  });
  container.querySelectorAll(".delete-btn").forEach(btn => {
    btn.addEventListener("click", async () => {
      await fetch(`/documents/${encodeURIComponent(btn.dataset.source)}`, { method: "DELETE" });
      refreshDocuments();
    });
  });
}

// (L'onglet Extensions — connecteurs, MCP, skills, plugins, API — est dans extensions.js)

// ---------- Onglet Code & Thèmes ----------
async function refreshCode() {
  const res = await fetch("/code/files");
  const data = await res.json();
  const select = document.getElementById("code-files");
  select.innerHTML = "";
  (data.files || []).forEach(f => {
    const opt = document.createElement("option");
    opt.value = f;
    opt.textContent = f;
    select.appendChild(opt);
  });
  const files = data.files || [];
  const first = files.includes("backend/agent.py") ? "backend/agent.py" : files[0];
  if (first) { select.value = first; loadCodeFile(first); }

  const changelogRes = await fetch("/code/changelog");
  document.getElementById("changelog-viewer").textContent = await changelogRes.text();
}

document.getElementById("code-files").addEventListener("change", (e) => loadCodeFile(e.target.value));

async function loadCodeFile(path) {
  const res = await fetch(`/code/file?path=${encodeURIComponent(path)}`);
  const data = await res.json();
  document.getElementById("code-viewer").textContent = data.content;
}

// ---------- Onglet Email (statut) ----------
async function refreshEmailStatus() {
  const res = await fetch("/email/status");
  const data = await res.json();
  document.getElementById("email-status").textContent = data.configured
    ? "✓ Email configuré — l'agent peut lire et envoyer des messages."
    : "Non configuré. Renseigne config.yaml (section email) pour l'activer.";
}

// ---------- Machine virtuelle ----------
let vmPoll = null, vmWantStart = false, vmWaitSince = 0;
async function vmStartNow() {
  const btn = document.getElementById("vm-start");
  btn.disabled = true;
  btn.textContent = "Démarrage…";
  try {
    const res = await fetch("/vm/start", { method: "POST" });
    const data = await res.json();
    if (data.docker_down && window.openDockerRepair) window.openDockerRepair(data.error);
    else if (data.error) toast(data.error, "error");
    else if (data.building) { vmWantStart = true; toast(data.result, "info"); }
  } catch (e) {
    toast("Le serveur ne répond pas : réessaie dans un instant.", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Démarrer la VM";
  }
  refreshVM();
}
document.getElementById("vm-start").addEventListener("click", vmStartNow);

document.getElementById("vm-stop").addEventListener("click", async () => {
  vmWantStart = false;
  await fetch("/vm/stop", { method: "POST" }).catch(() => {});
  await refreshVM();
});

async function refreshVM() {
  let s;
  try { s = await (await fetch("/vm/status")).json(); } catch { return; }
  const stateEl = document.getElementById("vm-state");
  const frame = document.getElementById("vm-frame");
  const placeholder = document.getElementById("vm-placeholder");
  const b = s.build || {};
  clearTimeout(vmPoll);
  if (b.status === "running") {
    stateEl.textContent = "Construction du bureau…";
    placeholder.style.display = "block";
    frame.style.display = "none";
    placeholder.innerHTML = "";
    const p = document.createElement("div");
    p.className = "vm-build";
    const t = document.createElement("strong");
    t.textContent = "Construction du bureau virtuel (10 à 20 min la première fois). Il démarrera tout seul.";
    const pre = document.createElement("pre");
    pre.textContent = (b.log || []).join("\n");
    p.append(t, pre);
    placeholder.appendChild(p);
    vmPoll = setTimeout(refreshVM, 3000);
    return;
  }
  if (b.status === "done" && vmWantStart && !s.running) { vmWantStart = false; vmStartNow(); return; }
  if (b.status === "error" && vmWantStart) { vmWantStart = false; toast("La construction du bureau a échoué : voir le journal.", "error"); }
  if (!s.running || s.ready) vmWaitSince = 0;
  if (s.running && s.ready) {
    stateEl.textContent = "Active";
    if (frame.src !== s.vnc_web_url) frame.src = s.vnc_web_url;
    frame.style.display = "block";
    placeholder.style.display = "none";
  } else if (s.running) {
    // Le conteneur tourne mais l'écran n'est pas encore servi : on attend au lieu d'afficher une erreur
    vmWaitSince = vmWaitSince || Date.now();
    const long = Date.now() - vmWaitSince > 90000;
    stateEl.textContent = long ? "Le bureau ne répond pas" : "Le bureau s'allume…";
    frame.style.display = "none";
    placeholder.style.display = "block";
    placeholder.textContent = long
      ? "La VM tourne mais son écran ne répond pas depuis 1 min 30. Essaie « Remettre à neuf » (tes fichiers sont gardés) ou « Réparer Docker » dans le Centre de contrôle."
      : "Le bureau s'allume (quelques secondes)…";
    vmPoll = setTimeout(refreshVM, long ? 5000 : 1500);
  } else {
    stateEl.textContent = "Inactive";
    frame.style.display = "none";
    frame.src = "";
    placeholder.style.display = "block";
    placeholder.textContent = b.status === "error"
      ? "La construction du bureau a échoué. Clique sur « Démarrer la VM » pour réessayer, ou « Réparer Docker »."
      : (s.image === false ? "Le bureau virtuel n'est pas encore construit : « Démarrer la VM » le prépare (une seule fois)."
                           : "Démarre la VM pour afficher son écran ici.");
  }
}

// ---------- Routines ----------
document.getElementById("routine-add").addEventListener("click", async () => {
  const goal = document.getElementById("routine-goal").value.trim();
  const every = parseInt(document.getElementById("routine-every").value, 10) || 60;
  if (!goal) return;
  const res = await fetch("/routines", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ goal, every_minutes: every }),
  });
  const data = await res.json();
  toast(data.result || data.error, data.error ? "error" : "success");
  document.getElementById("routine-goal").value = "";
  refreshRoutines();
});

function formatEvery(min) {
  if (min % 1440 === 0) return min === 1440 ? "chaque jour" : `tous les ${min / 1440} jours`;
  if (min % 60 === 0) return min === 60 ? "toutes les heures" : `toutes les ${min / 60} h`;
  return `toutes les ${min} min`;
}

async function refreshRoutines() {
  const res = await fetch("/routines");
  const routines = asArray(await res.json());
  const container = document.getElementById("routines-list");
  container.innerHTML = "";
  if (!routines.length) {
    container.innerHTML = "<p class='hint'>Aucune routine pour l'instant.</p>";
    return;
  }
  routines.forEach(r => {
    const div = document.createElement("div");
    div.className = "task-card routine-card";
    const last = r.last_run ? new Date(r.last_run * 1000).toLocaleString() : "jamais";
    div.innerHTML = `
      <div class="grow">
        <div><strong></strong></div>
        <div class="hint"></div>
      </div>
      <div class="actions">
        <button class="ghost-btn" data-act="toggle">${r.enabled ? "Pause" : "Reprendre"}</button>
        <button class="danger-btn" data-act="delete">Supprimer</button>
      </div>`;
    div.querySelector("strong").textContent = r.name;
    div.querySelector(".hint").textContent =
      `${formatEvery(r.every_minutes)} · ${r.enabled ? "active" : "en pause"} · dernière exécution : ${last}`;
    div.querySelector('[data-act="toggle"]').addEventListener("click", async () => {
      await fetch(`/routines/${r.id}/toggle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !r.enabled }),
      });
      refreshRoutines();
    });
    div.querySelector('[data-act="delete"]').addEventListener("click", async () => {
      if (!confirm(`Supprimer la routine « ${r.name} » ?`)) return;
      await fetch(`/routines/${r.id}`, { method: "DELETE" });
      refreshRoutines();
    });
    container.appendChild(div);
  });
}

// ---------- Explorateur de fichiers du workspace ----------
let currentFolder = "";

function formatSize(bytes) {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
}

async function loadFolder(path) {
  const res = await fetch(`/workspace/list?path=${encodeURIComponent(path)}`);
  const data = await res.json();
  if (data.error) { toast(data.error, "error"); return; }
  currentFolder = path;
  document.getElementById("files-path").textContent = "workspace/" + (path ? path + "/" : "");
  const list = document.getElementById("files-list");
  list.innerHTML = "";
  if (!(data.entries || []).length) {
    list.innerHTML = "<p class='hint' style='padding:0.6rem'>Dossier vide. Ce que l'IA crée apparaîtra ici.</p>";
    return;
  }
  (data.entries || []).forEach(entry => {
    const row = document.createElement("div");
    row.className = "file-row";
    row.innerHTML = `<span class="icon">${entry.dir ? "▸" : "·"}</span><span class="name"></span><span class="meta"></span>`;
    row.querySelector(".name").textContent = entry.name;
    row.querySelector(".meta").textContent = entry.dir ? "" : formatSize(entry.size);
    row.addEventListener("click", () => {
      if (entry.dir) { loadFolder(entry.path); return; }
      list.querySelectorAll(".file-row").forEach(r => r.classList.remove("selected"));
      row.classList.add("selected");
      previewFile(entry.path, entry.name);
    });
    list.appendChild(row);
  });
}

let previewPath = null;
let previewEditable = false;

let filesMode = "files";

function setFilesMode(mode) {
  filesMode = mode;
  document.getElementById("files-tab-files").classList.toggle("active", mode === "files");
  document.getElementById("files-tab-history").classList.toggle("active", mode === "history");
  document.getElementById("files-up").style.visibility = mode === "files" ? "" : "hidden";
  document.getElementById("files-new").style.visibility = mode === "files" ? "" : "hidden";
  document.getElementById("files-path").textContent = mode === "files" ? "workspace/" + (currentFolder ? currentFolder + "/" : "") : "modifications récentes";
  mode === "files" ? loadFolder(currentFolder) : loadHistory();
}

async function loadHistory() {
  const list = document.getElementById("files-list");
  const entries = asArray(await (await fetch("/history?limit=200")).json());
  list.innerHTML = "";
  if (!entries.length) {
    list.innerHTML = "<p class='hint' style='padding:0.6rem'>Aucune modification pour l'instant.</p>";
    return;
  }
  entries.forEach(e => {
    const row = document.createElement("div");
    row.className = "file-row history-row" + (e.undone ? " undone" : "");
    row.innerHTML = `<div class="top"><span class="name"></span><span class="meta counts"><span class="a">+${e.added}</span> <span class="r">−${e.removed}</span></span></div>
      <span class="meta when"></span>`;
    row.querySelector(".name").textContent = e.path;
    row.querySelector(".when").textContent =
      `${e.kind} · ${e.source} · ${new Date(e.t * 1000).toLocaleString()}${e.undone ? " · annulé" : ""}`;
    row.addEventListener("click", () => {
      list.querySelectorAll(".file-row").forEach(r => r.classList.remove("selected"));
      row.classList.add("selected");
      previewChange(e);
    });
    list.appendChild(row);
  });
}

async function previewChange(entry) {
  previewPath = null;
  previewEditable = false;
  setEditing(false);
  ["preview-edit", "preview-download"].forEach(id => (document.getElementById(id).style.display = "none"));
  document.getElementById("preview-content").style.display = "none";
  const diffBox = document.getElementById("preview-diff");
  diffBox.style.display = "";
  document.getElementById("preview-name").textContent = `${entry.kind} : ${entry.path}`;
  renderDiff(await (await fetch(`/history/${encodeURIComponent(entry.id)}/diff`)).text(), diffBox);
  const undo = document.getElementById("preview-undo");
  undo.style.display = entry.undone ? "none" : "";
  undo.disabled = false;
  undo.textContent = "Annuler ce changement";
  undo.onclick = async () => { if (await undoChange(entry.id, undo)) loadHistory(); };
}

document.getElementById("files-tab-files").addEventListener("click", () => setFilesMode("files"));
document.getElementById("files-tab-history").addEventListener("click", () => setFilesMode("history"));

function setEditing(editing) {
  document.getElementById("preview-diff").style.display = "none";
  document.getElementById("preview-undo").style.display = "none";
  document.getElementById("preview-content").style.display = editing ? "none" : "";
  document.getElementById("preview-editor").style.display = editing ? "" : "none";
  document.getElementById("preview-edit").style.display = !editing && previewEditable ? "" : "none";
  document.getElementById("preview-save").style.display = editing ? "" : "none";
  document.getElementById("preview-cancel").style.display = editing ? "" : "none";
}

async function previewFile(path, name) {
  previewPath = path;
  previewEditable = false;
  setEditing(false);
  document.getElementById("preview-name").textContent = path;
  const dl = document.getElementById("preview-download");
  dl.href = `/workspace/file?path=${encodeURIComponent(path)}&download=true`;
  dl.setAttribute("download", name);
  dl.style.display = "";
  const pre = document.getElementById("preview-content");
  const res = await fetch(`/workspace/file?path=${encodeURIComponent(path)}`);
  const data = await res.json();
  if (data.error) pre.textContent = data.error;
  else if (data.too_large) pre.textContent = "Fichier trop volumineux pour l'aperçu — utilise « Télécharger ».";
  else { pre.textContent = data.content; previewEditable = true; }
  setEditing(false);
}

document.getElementById("preview-edit").addEventListener("click", () => {
  const editor = document.getElementById("preview-editor");
  editor.value = document.getElementById("preview-content").textContent;
  setEditing(true);
  editor.focus();
});

document.getElementById("preview-cancel").addEventListener("click", () => setEditing(false));

async function savePreview() {
  if (!previewPath) return;
  const content = document.getElementById("preview-editor").value;
  const res = await fetch("/workspace/file", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: previewPath, content }),
  });
  const data = await res.json();
  if (data.error) { toast(data.error, "error"); return; }
  document.getElementById("preview-content").textContent = content;
  setEditing(false);
  toast(data.result, "success");
  loadFolder(currentFolder);
}

document.getElementById("preview-save").addEventListener("click", savePreview);

const previewEditor = document.getElementById("preview-editor");
previewEditor.addEventListener("keydown", (e) => {
  // Tab insère 4 espaces (indentation Python) au lieu de quitter la zone
  if (e.key === "Tab") {
    e.preventDefault();
    const { selectionStart: a, selectionEnd: b, value } = previewEditor;
    previewEditor.value = value.slice(0, a) + "    " + value.slice(b);
    previewEditor.selectionStart = previewEditor.selectionEnd = a + 4;
  }
  // Ctrl+S enregistre
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
    e.preventDefault();
    savePreview();
  }
});

document.getElementById("files-new").addEventListener("click", async () => {
  const name = prompt("Nom du nouveau fichier (ex : mon_script.py)", "");
  if (!name || !name.trim()) return;
  const path = (currentFolder ? currentFolder + "/" : "") + name.trim();
  const res = await fetch("/workspace/file", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, content: "" }),
  });
  const data = await res.json();
  if (data.error) { toast(data.error, "error"); return; }
  await loadFolder(currentFolder);
  await previewFile(path, name.trim());
  document.getElementById("preview-edit").click();
});

document.getElementById("files-up").addEventListener("click", () => {
  if (!currentFolder) return;
  const parts = currentFolder.split("/");
  parts.pop();
  loadFolder(parts.join("/"));
});
document.getElementById("files-refresh").addEventListener("click", () => filesMode === "files" ? loadFolder(currentFolder) : loadHistory());

// ---------- Modèles ----------
let pullPoll = null;

async function refreshModels() {
  const res = await fetch("/models");
  const data = await res.json();
  if (data.error) toast(data.error, "error");

  const installedNames = (data.installed || []).map(m => m.name);
  const roleLabels = { general: "général", coder: "code", vision: "vision", embedding: "mémoire" };

  const roles = document.getElementById("roles-list");
  roles.innerHTML = "";
  Object.entries(data.roles || {}).forEach(([role, modelName]) => {
    const row = document.createElement("div");
    row.className = "role-row";
    row.innerHTML = `<span class="role">${roleLabels[role] || role}</span><select></select>`;
    const select = row.querySelector("select");
    const options = installedNames.includes(modelName) ? installedNames : [modelName, ...installedNames];
    options.forEach(name => {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name + (installedNames.includes(name) ? "" : "  (non installé)");
      if (name === modelName) opt.selected = true;
      select.appendChild(opt);
    });
    select.addEventListener("change", async () => {
      const r = await fetch("/models/assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role, model_name: select.value }),
      });
      toast((await r.json()).result, "success");
    });
    roles.appendChild(row);
  });

  const list = document.getElementById("models-list");
  list.innerHTML = "";
  if (!(data.installed || []).length) list.innerHTML = "<p class='hint'>Aucun modèle trouvé (Ollama est-il lancé ?).</p>";
  (data.installed || []).forEach(m => {
    const row = document.createElement("div");
    row.className = "model-row";
    row.innerHTML = `<span class="name"></span><span class="meta">${m.size_gb} Go</span>`;
    row.querySelector(".name").textContent = m.name;
    list.appendChild(row);
  });

  const pulls = document.getElementById("pulls-list");
  pulls.innerHTML = "";
  const entries = Object.entries(data.pulls || {});
  entries.forEach(([name, state]) => {
    const row = document.createElement("div");
    row.className = "model-row";
    row.innerHTML = `<span class="name"></span><span class="meta"></span>`;
    row.querySelector(".name").textContent = name;
    row.querySelector(".meta").textContent = state;
    pulls.appendChild(row);
  });

  // Tant qu'un téléchargement est en cours, on rafraîchit la progression
  const downloading = entries.some(([, state]) => /%|démarrage/.test(state));
  if (downloading && !pullPoll) pullPoll = setInterval(refreshModels, 3000);
  if (!downloading && pullPoll) { clearInterval(pullPoll); pullPoll = null; }
}

document.getElementById("model-pull-btn").addEventListener("click", async () => {
  const name = document.getElementById("model-pull-name").value.trim();
  if (!name) return;
  const res = await fetch("/models/pull", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  const data = await res.json();
  toast(data.result || data.error, data.error ? "error" : "success");
  document.getElementById("model-pull-name").value = "";
  setTimeout(refreshModels, 800);
});

// ---------- Raccourcis clavier ----------
// Échap : arrêter la génération en cours (les autres raccourcis sont dans features.js)
document.addEventListener("keydown", (e) => {
  const overlayOpen = document.querySelector(".help-overlay.visible, .palette-overlay.visible");
  if (e.key === "Escape" && !overlayOpen && document.getElementById("stop").style.display !== "none") {
    document.getElementById("stop").click();
  }
});


// ---------- Notifications Windows ----------
// Seulement quand tu n'as pas la fenêtre sous les yeux : sinon c'est du bruit.
let unseen = 0;
const baseTitle = document.title;

function notificationsWanted() {
  try { return localStorage.getItem("notify") === "on"; } catch (_) { return false; }
}

function notify(title, body) {
  if (!document.hidden && document.hasFocus()) return;
  unseen += 1;
  document.title = `(${unseen}) ${baseTitle}`;
  if (notificationsWanted() && "Notification" in window && Notification.permission === "granted") {
    const n = new Notification(title, { body, icon: "/static/icon-192.png", tag: title });
    n.onclick = () => { window.focus(); n.close(); };
  }
}

window.addEventListener("focus", () => { unseen = 0; document.title = baseTitle; });

const notifyToggle = document.getElementById("notify-toggle");
notifyToggle.checked = notificationsWanted() && "Notification" in window && Notification.permission === "granted";
notifyToggle.addEventListener("change", async () => {
  if (!notifyToggle.checked) { try { localStorage.setItem("notify", "off"); } catch (_) {} return; }
  if (!("Notification" in window)) { toast("Ce navigateur ne gère pas les notifications.", "error"); notifyToggle.checked = false; return; }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    toast("Notifications refusées par le navigateur.", "error");
    notifyToggle.checked = false;
    return;
  }
  try { localStorage.setItem("notify", "on"); } catch (_) {}
  new Notification("Notifications activées", { body: "Je te préviendrai quand une tâche se termine.", icon: "/static/icon-192.png" });
});

// ---------- Réglages ----------
async function loadSettings() {
  const data = await (await fetch("/settings")).json();
  const values = data.values || {};
  const installed = asArray(data.installed_models);
  document.querySelectorAll(".model-select").forEach(sel => {
    const current = values[sel.dataset.key] || "";
    const names = installed.includes(current) || !current ? installed : [current, ...installed];
    sel.innerHTML = "";
    names.forEach(name => {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name + (installed.includes(name) ? "" : "  (non installé)");
      sel.appendChild(opt);
    });
    sel.value = current;
  });
  document.querySelectorAll(".setting").forEach(el => {
    const v = values[el.dataset.key];
    if (v === undefined || v === null || el.classList.contains("model-select")) return;
    if (el.type === "checkbox") el.checked = Boolean(v);
    else {
      if (el.tagName === "SELECT" && ![...el.options].some(o => o.value === String(v))) {
        const opt = document.createElement("option");
        opt.value = String(v); opt.textContent = `${v} (personnalisé)`;
        el.appendChild(opt);
      }
      el.value = String(v);
    }
    if (el.type === "range") el.parentElement.querySelector(".range-value").textContent = Number(v).toFixed(2);
  });
  document.getElementById("settings-state").textContent = installed.length ? "" : "Ollama ne répond pas : la liste des modèles est vide.";
}

document.querySelectorAll('.setting[type="range"]').forEach(el => {
  el.addEventListener("input", () => (el.parentElement.querySelector(".range-value").textContent = Number(el.value).toFixed(2)));
});

document.getElementById("settings-save").addEventListener("click", async () => {
  const payload = {};
  document.querySelectorAll(".setting").forEach(el => {
    if (el.type === "checkbox") payload[el.dataset.key] = el.checked;
    else if (el.dataset.type === "int") payload[el.dataset.key] = parseInt(el.value, 10);
    else if (el.type === "range") payload[el.dataset.key] = parseFloat(el.value);
    else if (el.value || el.dataset.allowEmpty) payload[el.dataset.key] = el.value;
  });
  const data = await (await fetch("/settings", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  })).json();
  toast(data.result, asArray(data.errors).length ? "error" : "success");
  loadSettings();
  refreshStatus();
});

document.getElementById("settings-reset").addEventListener("click", async () => {
  if (!confirm("Revenir aux réglages d'origine (ceux de config.yaml) ?")) return;
  const data = await (await fetch("/settings/reset", { method: "POST" })).json();
  toast(data.result, "success");
  loadSettings();
});

// ---------- Export d'une conversation (Markdown, Word, page web, PDF) ----------
document.getElementById("export-conversation-btn").addEventListener("click", (ev) => {
  const id = document.getElementById("conversation-select").value;
  if (!id) return;
  document.querySelector(".exp-menu")?.remove();
  const menu = document.createElement("div"); menu.className = "exp-menu"; menu.setAttribute("role", "menu");
  const url = (fmt) => `/conversations/${encodeURIComponent(id)}/export?format=${fmt}&reasoning=${menu.querySelector("input").checked ? 1 : 0}`;
  [["md", "Markdown (.md)", "lisible partout, réutilisable"], ["docx", "Word (.docx)", "pour retravailler le texte"],
   ["html", "Page web (.html)", "mise en page, code coloré"], ["pdf", "PDF", "ouvre l'impression → « Enregistrer au format PDF »"]].forEach(([f, l, h]) => {
    const b = document.createElement("button"); b.type = "button"; b.setAttribute("role", "menuitem");
    b.innerHTML = `<b></b><small></small>`; b.querySelector("b").textContent = l; b.querySelector("small").textContent = h;
    b.addEventListener("click", () => {
      menu.remove();
      if (f === "pdf") { window.open(url(f), "_blank"); return; }
      if (f === "docx") {   // Word est un composant optionnel : on vérifie avant de télécharger
        fetch(url(f)).then(async r => {
          if (!r.ok) return;   // 424 : components.js propose d'installer « Documents Word »
          const name = (/filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") || "") || [])[1] || "conversation.docx";
          const href = URL.createObjectURL(await r.blob());
          const a = document.createElement("a"); a.href = href; a.download = name; document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(href), 4000);
        }).catch(() => {});
        return;
      }
      const a = document.createElement("a"); a.href = url(f); a.download = ""; document.body.appendChild(a); a.click(); a.remove();
    });
    menu.appendChild(b);
  });
  const lab = document.createElement("label"); lab.className = "exp-think"; const cb = document.createElement("input"); cb.type = "checkbox";
  lab.append(cb, " Inclure les étapes de réflexion"); menu.appendChild(lab);
  document.body.appendChild(menu);
  const r = ev.currentTarget.getBoundingClientRect();
  menu.style.top = (r.bottom + 6) + "px"; menu.style.left = Math.max(8, Math.min(innerWidth - 270, r.right - 260)) + "px";
  setTimeout(() => document.addEventListener("mousedown", function off(e) { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener("mousedown", off); } }), 0);
});

// ---------- Arrêt de l'IA ----------
const powerOverlay = document.getElementById("power-overlay");
document.getElementById("power-btn").addEventListener("click", () => powerOverlay.classList.add("visible"));
document.getElementById("power-cancel").addEventListener("click", () => powerOverlay.classList.remove("visible"));
document.getElementById("power-confirm").addEventListener("click", async () => {
  const btn = document.getElementById("power-confirm");
  btn.disabled = true;
  btn.textContent = "Fermeture de tout…";
  let detail = "";
  try {
    const data = await (await fetch("/system/shutdown", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        stop_ollama: document.getElementById("power-ollama").checked,
        stop_docker: document.getElementById("power-docker").checked,
        close_window: document.getElementById("power-window").checked,
      }),
    })).json();
    detail = data.result || "";
  } catch (_) {
    detail = "Le serveur ne répondait déjà plus.";
  }
  window.__stopping = true;  // pas de tentative de reconnexion
  powerOverlay.classList.remove("visible");
  document.getElementById("stopped-detail").textContent = detail;
  document.getElementById("stopped-screen").classList.add("visible");
  setTimeout(() => window.close(), 1500);  // ferme la fenêtre si le navigateur l'autorise
});
