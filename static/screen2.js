// Deuxième écran : reçoit en direct ce que fait l'IA (BroadcastChannel depuis la fenêtre principale)
// et l'affiche dans les modules choisis. La configuration vit dans localStorage (« screen2Cfg ») :
// chaque changement fait dans la fenêtre principale s'applique ici immédiatement.
(function () {
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const grid = document.getElementById("s2");
  const NAMES = { avatar: "Personnage", reponse: "Réponse", reflexion: "Réflexion", activite: "Activité", conversation: "Conversation",
    systeme: "Système", horloge: "Horloge", chambre: "Sa chambre", notes: "Bloc-notes", images: "Images", taches: "Tâches de fond", musique: "Musique", message: "" };
  const OPT_DEF = { avatar: { subtitles: true, transparent: false }, reponse: { size: 1.15, question: true }, reflexion: { size: 0.92 }, activite: { compact: false },
    conversation: { count: 10 }, horloge: { seconds: false, h24: true, reminders: true }, images: { mode: "derniere", interval: 12 }, message: { text: "Bienvenue !", size: 3 } };
  const O = (id, k) => { const v = ((C.mopts || {})[id] || {})[k]; return v !== undefined ? v : (OPT_DEF[id] || {})[k]; };
  const DEF = { cols: 2, tiles: [["avatar", 1, 2], ["reponse", 1, 2]], gap: 14, bg: "theme", bgColor: "#05060a", scale: 1, opacity: 0.85, titles: true, subtitles: true, clock24: true };
  let C = DEF;
  const load = () => { try { C = Object.assign({}, DEF, JSON.parse(localStorage.getItem("screen2Cfg") || "{}")); } catch (_) { C = DEF; } };
  const bc = "BroadcastChannel" in window ? new BroadcastChannel("noctys-screen2") : null;
  // Le choix du personnage se fait dans la fenêtre principale
  window.Market = { open: () => { try { bc && bc.postMessage({ kind: "market" }); window.opener && window.opener.focus(); } catch (_) {} } };

  // ------------- état partagé -------------
  const st = { answer: "", question: "", thinking: "", acts: [], convo: [], streaming: false, subtitle: "" };
  let mods = {}, avatarView = null, roomView = null, lastBeat = Date.now();

  // ------------- modules -------------
  const MAKE = {
    avatar(box) {
      const cv = el("canvas", "s2-avcanvas"); cv.setAttribute("aria-label", "Personnage 3D de l'IA");
      const sub = el("p", "s2-sub"); box.append(cv, sub);
      if (avatarView) avatarView.stop();
      avatarView = window.Avatar && window.Avatar.mount ? window.Avatar.mount(cv) : null;
      return { sub };
    },
    chambre(box) {
      const h = el("div", "s2-room"); box.appendChild(h);
      if (roomView) roomView.stop();
      roomView = window.Room ? window.Room.mount(h) : null;
      return {};
    },
    reponse(box) { const q = el("p", "s2-q"); const a = el("div", "s2-answer"); box.append(q, a); return { q, a }; },
    reflexion(box) { const t = el("div", "s2-think"); box.append(t); return { t }; },
    activite(box) { const l = el("ol", "s2-acts"); box.append(l); return { l }; },
    conversation(box) { const l = el("div", "s2-convo"); box.append(l); return { l }; },
    systeme(box) { const g = el("div", "s2-sys"); box.append(g); return { g }; },
    horloge(box) { const t = el("div", "s2-time"), d = el("div", "s2-date"), r = el("ul", "s2-rem"); box.append(t, d, r); return { t, d, r }; },
    images(box) { const img = el("img", "s2-img"); img.alt = ""; const cap = el("p", "s2-imgcap"); box.append(img, cap); return { img, cap }; },
    taches(box) { const l = el("ul", "s2-tasks"); box.append(l); return { l }; },
    musique(box) { const w = el("div", "s2-music"); const art = el("img", "s2-art"); art.alt = ""; const tx = el("div", "s2-mtx"); const bar = el("i", "s2-mbar"); bar.appendChild(el("u")); w.append(art, tx, bar); box.append(w); return { art, tx, bar }; },
    message(box) { const t = el("div", "s2-message"); box.append(t); return { t }; },
    notes(box) { const ta = el("textarea", "s2-notes"); ta.placeholder = "Tes notes…"; ta.setAttribute("aria-label", "Bloc-notes");
      ta.value = localStorage.getItem("screen2Notes") || ""; ta.addEventListener("input", () => localStorage.setItem("screen2Notes", ta.value)); box.append(ta); return { ta }; },
  };
  function layout() {
    load();
    const root = document.documentElement;
    root.style.setProperty("--s2-scale", C.scale);
    root.style.setProperty("--s2-op", C.opacity);
    root.style.setProperty("--s2-radius", (C.radius ?? 20) + "px");
    root.dataset.bg = C.bg;
    document.body.style.background = C.bg === "couleur" ? C.bgColor : "";
    grid.style.gridTemplateColumns = `repeat(${C.cols}, minmax(0, 1fr))`;
    grid.style.gap = C.gap + "px"; grid.style.padding = Math.max(8, C.gap) + "px";
    const rows = Math.max(1, Math.ceil(C.tiles.reduce((s, t) => s + Math.min(t[1], C.cols) * t[2], 0) / C.cols));
    grid.style.gridTemplateRows = `repeat(${rows}, minmax(0, 1fr))`;
    if (avatarView) { avatarView.stop(); avatarView = null; }
    if (roomView) { roomView.stop(); roomView = null; }
    grid.innerHTML = ""; mods = {};
    C.tiles.forEach(([id, w, h]) => {
      if (!MAKE[id]) return;
      const box = el("section", "s2-tile s2-" + id + (id === "avatar" && O("avatar", "transparent") ? " s2-bare" : "") + (id === "activite" && O("activite", "compact") ? " s2-compact" : ""));
      box.style.gridColumn = `span ${Math.min(w, C.cols)}`; box.style.gridRow = `span ${h}`;
      if (C.titles && NAMES[id] && !(id === "avatar" && O("avatar", "transparent"))) box.appendChild(el("h2", "s2-h", NAMES[id]));
      mods[id] = MAKE[id](box);
      grid.appendChild(box);
    });
    if (!C.tiles.length) grid.appendChild(el("p", "s2-empty", "Aucun module choisi. Ouvre « Double écran » dans la fenêtre principale pour en ajouter."));
    paintAll();
  }

  // ------------- rendu -------------
  function md(text) {   // rendu léger : paragraphes, listes, gras, code
    const esc = (s) => s.replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
    const t = esc(String(text || "").replace(/<suivi>[\s\S]*?(<\/suivi>|$)/g, "").replace(/<think>[\s\S]*?(<\/think>|$)/g, ""));
    return t.split(/\n{2,}/).map(p => {
      if (/^```/.test(p)) return "<pre>" + p.replace(/^```\w*\n?|```$/g, "") + "</pre>";
      if (/^\s*([-*•]|\d+[.)])\s/m.test(p)) return "<ul>" + p.split("\n").filter(Boolean).map(l => "<li>" + l.replace(/^\s*([-*•]|\d+[.)])\s*/, "") + "</li>").join("") + "</ul>";
      return "<p>" + p.replace(/^#+\s*/gm, "").replace(/\n/g, "<br>") + "</p>";
    }).join("").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>");
  }
  function paintAnswer() {
    const m = mods.reponse; if (!m) return;
    m.a.style.fontSize = O("reponse", "size") + "em"; m.q.hidden = !O("reponse", "question");
    m.q.textContent = st.question ? "« " + st.question.slice(0, 220) + (st.question.length > 220 ? "… »" : " »") : "";
    m.a.innerHTML = st.answer ? md(st.answer) : '<p class="s2-wait">La prochaine réponse s\'affichera ici en direct.</p>';
    m.a.classList.toggle("live", st.streaming);
    m.a.scrollTop = m.a.scrollHeight;
  }
  function paintThink() { const m = mods.reflexion; if (!m) return; m.t.style.fontSize = O("reflexion", "size") + "em"; m.t.textContent = st.thinking || "Rien pour l'instant."; m.t.scrollTop = m.t.scrollHeight; }
  function paintActs() {
    const m = mods.activite; if (!m) return;
    m.l.replaceChildren(...st.acts.slice(-40).map(a => { const li = el("li", "s2-act " + (a.ok === false ? "bad" : "")); li.append(el("span", "s2-act-t", a.time), el("b", "", a.title), el("span", "", a.text)); return li; }));
    if (!st.acts.length) m.l.appendChild(el("li", "s2-wait", "Ce que fait l'IA (recherches, code, fichiers) apparaîtra ici."));
    m.l.scrollTop = m.l.scrollHeight;
  }
  function paintConvo() {
    const m = mods.conversation; if (!m) return;
    m.l.replaceChildren(...st.convo.slice(-O("conversation", "count")).map(x => { const d = el("div", "s2-msg " + x.role); d.innerHTML = md(x.text.slice(0, 1500)); return d; }));
    m.l.scrollTop = m.l.scrollHeight;
  }
  function paintAll() { paintAnswer(); paintThink(); paintActs(); paintConvo(); tickClock(); pollSys(); pollRem(); pollImages(true); pollTasks(); pollMusic(); paintMessage(); }
  function paintMessage() { const m = mods.message; if (!m) return; m.t.textContent = O("message", "text"); m.t.style.fontSize = O("message", "size") + "em"; }

  const TOOLS = { web_search: "Recherche", web_fetch: "Lecture d'une page", run_python: "Code Python", run_shell: "Commande", write_file: "Fichier écrit", read_file: "Fichier lu",
    browser_open: "Navigateur", remind_me: "Rappel", email_send: "E-mail", vm_open: "Machine virtuelle" };
  const now = () => new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  function onWs(msg) {
    const t = msg.type, p = msg.payload;
    if (t === "thinking_chunk") { st.thinking += p || ""; st.thinking = st.thinking.slice(-6000); paintThink(); }
    else if (t === "thought") { st.acts.push({ time: now(), title: "Réflexion", text: String(p || "").slice(0, 160) }); paintActs(); }
    else if (t === "tool_start") { const n = (p && p.tool) || "outil"; st.acts.push({ time: now(), title: (p && p.say) || TOOLS[n] || n.replace(/_/g, " "), text: JSON.stringify((p && p.args) || {}).slice(0, 140) }); paintActs(); }
    else if (t === "tool_result") { const r = String((p && p.result) || ""); st.acts.push({ time: now(), title: "→ résultat", text: r.slice(0, 160), ok: !/^(ÉCHEC|Erreur)/.test(r) }); paintActs(); }
    else if (t === "stream_start") { st.answer = ""; st.streaming = true; paintAnswer(); }
    else if (t === "stream_chunk") { st.answer += p || ""; paintAnswer(); }
    else if (t === "stream_end" || t === "final") { if (t === "final" && p && typeof p === "string") st.answer = p; st.streaming = false; paintAnswer(); }
    else if (t === "idle") { st.streaming = false; if (st.answer) { st.convo.push({ role: "agent", text: st.answer }); paintConvo(); } paintAnswer(); window.dispatchEvent(new Event("agent-idle")); }
    if (window.handleExtraEvent) { try { window.handleExtraEvent(msg); } catch (_) {} }   // humeur de l'avatar
  }
  function onMsg(m) {
    lastBeat = Date.now(); document.getElementById("s2-off").hidden = true;
    if (m.kind === "ws" && m.msg) onWs(m.msg);
    else if (m.kind === "voice") {
      window.dispatchEvent(new CustomEvent(m.name, { detail: m.detail }));
      const s = mods.avatar && mods.avatar.sub;
      if (s && O("avatar", "subtitles")) { if (m.name === "voice-chunk") { s.textContent = m.detail.text || ""; s.classList.add("on"); } if (m.name === "voice-end") s.classList.remove("on"); }
    }
    else if (m.kind === "user") { st.question = m.text || ""; st.thinking = ""; st.answer = ""; st.convo.push({ role: "user", text: st.question }); paintAnswer(); paintThink(); paintConvo(); }
    else if (m.kind === "theme" || m.kind === "snapshot") {
      const r = document.documentElement;
      Object.entries(m.theme || {}).forEach(([k, v]) => { if (k === "font-family") document.body.style.fontFamily = v; else r.style.setProperty(k, v); });
      if (m.kind === "snapshot") {
        st.convo = (m.items || []).slice(-10);
        const lastU = [...st.convo].reverse().find(x => x.role === "user"), lastA = [...st.convo].reverse().find(x => x.role === "agent");
        if (lastU) st.question = lastU.text; if (lastA) st.answer = lastA.text;
        paintAll();
      }
    }
    else if (m.kind === "idle") { window.dispatchEvent(new Event("agent-idle")); pollImages(true); }
    else if (m.kind === "cmd") onCmd(m);
  }
  if (bc) { bc.onmessage = (e) => onMsg(e.data || {}); bc.postMessage({ kind: "hello" }); }
  setInterval(() => { if (bc) bc.postMessage({ kind: "hello" }); }, 30000);
  setInterval(() => { document.getElementById("s2-off").hidden = Date.now() - lastBeat < 70000; }, 10000);

  // ------------- horloge, système, rappels -------------
  function tickClock() {
    const m = mods.horloge; if (!m) return;
    const d = new Date();
    m.t.textContent = d.toLocaleTimeString("fr-FR", Object.assign({ hour: "2-digit", minute: "2-digit", hour12: !O("horloge", "h24") }, O("horloge", "seconds") ? { second: "2-digit" } : {}));
    m.r.hidden = !O("horloge", "reminders");
    m.d.textContent = d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  }
  setInterval(tickClock, 1000);
  async function pollRem() {
    const m = mods.horloge; if (!m) return;
    try { const r = await (await fetch("/reminders")).json(); m.r.replaceChildren(...(r.items || []).slice(0, 4).map(x => { const li = el("li"); li.append(el("b", "", x.human), el("span", "", " " + x.text)); return li; })); } catch (_) {}
  }
  setInterval(pollRem, 60000);
  const bar = (label, pct, txt) => { const r = el("div", "s2-bar"); const top = el("div", "s2-bar-top"); top.append(el("span", "", label), el("b", "", txt));
    const tr = el("i"); const f = el("u"); f.style.width = Math.max(0, Math.min(100, pct || 0)).toFixed(1) + "%"; tr.appendChild(f); r.append(top, tr); return r; };
  async function pollSys() {
    const m = mods.systeme; if (!m || document.hidden) return;
    try {
      const s = await (await fetch("/system/stats?processes=false")).json();
      const rows = [];
      (s.gpu || []).slice(0, 2).forEach(g => {
        if (g.mem_total_mb) rows.push(bar(`VRAM ${g.name ? "· " + g.name.replace(/NVIDIA GeForce /, "") : ""}`, 100 * g.mem_used_mb / g.mem_total_mb, `${(g.mem_used_mb / 1024).toFixed(1).replace(".", ",")} / ${Math.round(g.mem_total_mb / 1024)} Go`));
        if (g.util != null || g.utilization != null) { const u = g.util ?? g.utilization; rows.push(bar("Carte graphique", u, Math.round(u) + " %")); }
        if (g.temp != null || g.temperature != null) { const tp = g.temp ?? g.temperature; rows.push(bar("Température GPU", tp, Math.round(tp) + " °C")); }
      });
      if (s.cpu != null) { const c = typeof s.cpu === "object" ? (s.cpu.percent ?? 0) : s.cpu; rows.push(bar("Processeur", c, Math.round(c) + " %")); }
      if (s.ram) rows.push(bar("Mémoire", s.ram.percent, Math.round(s.ram.percent) + " %"));
      m.g.replaceChildren(...rows);
      if (!rows.length) m.g.appendChild(el("p", "s2-wait", "Données système indisponibles."));
    } catch (_) { m.g.replaceChildren(el("p", "s2-wait", "Serveur injoignable.")); }
  }
  setInterval(pollSys, 3000);

  // ------------- images, tâches, musique -------------
  let imgs = [], imgI = 0, imgT = 0;
  async function pollImages(force) {
    const m = mods.images; if (!m) return;
    try { if (force || !imgs.length || Date.now() - imgT > 60000) { imgs = (await (await fetch("/images/gallery")).json()).items || []; imgT = Date.now(); } } catch (_) {}
    if (!imgs.length) { m.img.hidden = true; m.cap.textContent = "Les images que tu crées (Studio images, « dessine-moi… ») s'afficheront ici."; return; }
    const it = O("images", "mode") === "diaporama" ? imgs[imgI++ % imgs.length] : imgs[0];
    m.img.hidden = false; m.img.src = "/workspace/raw?path=" + encodeURIComponent(it.path); m.cap.textContent = it.prompt;
  }
  let slideT = null;
  function slides() { clearInterval(slideT); slideT = setInterval(() => pollImages(false), Math.max(4, O("images", "interval")) * 1000); }
  const ST = { running: "en cours", pending: "en attente", scheduled: "programmée", done: "terminée", completed: "terminée", failed: "échec", stopped: "arrêtée", paused: "en pause" };
  async function pollTasks() {
    const m = mods.taches; if (!m) return;
    try {
      const list = (await (await fetch("/tasks")).json()) || [];
      const items = (Array.isArray(list) ? list : list.tasks || []).sort((a, b) => (b.updated || b.created || 0) - (a.updated || a.created || 0)).slice(0, 8);
      m.l.replaceChildren(...items.map(t => { const li = el("li", "s2-task " + (t.status || "")); li.append(el("b", "", ST[t.status] || t.status || ""), el("span", "", String(t.goal || "").slice(0, 140))); return li; }));
      if (!items.length) m.l.appendChild(el("li", "s2-wait", "Aucune tâche de fond."));
    } catch (_) {}
  }
  async function pollMusic() {
    const m = mods.musique; if (!m) return;
    try {
      const s = await (await fetch("/spotify/state")).json();
      const t = s && s.track;
      if (!t) { m.art.hidden = true; m.tx.replaceChildren(el("p", "s2-wait", s && s.error ? "Spotify n'est pas connecté." : "Rien en lecture.")); m.bar.hidden = true; return; }
      m.art.hidden = !t.image; if (t.image) m.art.src = t.image;
      m.tx.replaceChildren(el("b", "", t.name), el("span", "", t.artists), el("small", "", (s.playing ? "▶ " : "❚❚ ") + (t.album || "")));
      m.bar.hidden = !t.duration; if (t.duration) m.bar.firstChild.style.width = Math.min(100, 100 * (s.progress || 0) / t.duration) + "%";
    } catch (_) {}
  }
  setInterval(pollTasks, 8000); setInterval(pollMusic, 5000);

  // ------------- commandes à distance et état -------------
  function overlay(text, ms, click) {
    const o = el("button", "s2-overlay"); o.type = "button"; o.textContent = text; document.body.appendChild(o);
    o.addEventListener("click", () => { click && click(); o.remove(); });
    if (ms) setTimeout(() => o.remove(), ms);
  }
  function onCmd(m) {
    if (m.action === "reload") location.reload();
    else if (m.action === "close") { try { bc && bc.postMessage({ kind: "bye" }); } catch (_) {} window.close(); }
    else if (m.action === "identify") overlay("Deuxième écran NoctysAI", 2500);
    else if (m.action === "fullscreen") { if (!document.fullscreenElement) overlay("Clique ici pour passer en plein écran", 15000, () => document.documentElement.requestFullscreen().catch(() => {})); }
  }
  function sendStatus() { try { bc && bc.postMessage({ kind: "status", w: screen.width, h: screen.height, x: screenX, y: screenY, full: !!document.fullscreenElement, visible: !document.hidden }); } catch (_) {} }
  setInterval(sendStatus, 5000); document.addEventListener("fullscreenchange", sendStatus); addEventListener("resize", sendStatus);
  addEventListener("beforeunload", () => { try { bc && bc.postMessage({ kind: "bye" }); } catch (_) {} });

  // ------------- plein écran, configuration -------------
  const full = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); };
  document.getElementById("s2-full").addEventListener("click", full);
  document.addEventListener("dblclick", (e) => { if (!e.target.closest("textarea")) full(); });
  document.getElementById("s2-cfg").addEventListener("click", () => { if (bc) bc.postMessage({ kind: "config" }); try { window.opener && window.opener.focus(); } catch (_) {} });
  let hudT = 0; const hud = document.querySelector(".s2-hud");
  document.addEventListener("mousemove", () => { hud.classList.add("on"); clearTimeout(hudT); hudT = setTimeout(() => hud.classList.remove("on"), 2200); });
  let lt = null;
  addEventListener("storage", (e) => { if (e.key === "screen2Cfg") { clearTimeout(lt); lt = setTimeout(() => { layout(); slides(); }, 150); } });
  layout(); slides(); sendStatus();
})();
