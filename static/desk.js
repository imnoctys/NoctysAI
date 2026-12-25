// ===================================================================================
// Page du personnage sur le bureau (fenêtre transparente ouverte par NoctysAI.exe, ou en secours par outils/compagnon_bureau.py).
// Même personnage, même voix, même mémoire que dans NoctysAI. Tout suit les réglages de la page Compagnon.
// ===================================================================================
(function () {
  const $ = (id) => document.getElementById(id);
  const q = new URLSearchParams(location.search);
  const MODE = q.get("mode") || "transparent";
  document.body.classList.add(MODE);
  const prise = $("prise"), bubble = $("bubble"), ask = $("ask"), input = $("input"), menu = $("menu"), mic = $("mic"), metrics = $("metrics");
  const api = async (m, u, b) => { try { const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined }); return await r.json(); } catch (_) { return {}; } };
  // Fenêtre native (NoctysAI.exe) : elle donne la position des écrans et des fenêtres, la page décide où il va. Sinon : pywebview (secours).
  const HOST = MODE === "natif" && window.chrome && window.chrome.webview ? window.chrome.webview : null, tell = (o) => HOST && HOST.postMessage(o);
  const py = () => HOST ? NATIF : (window.pywebview && window.pywebview.api) || null;
  const NATIF = { drag() { if (!NATIF.on) { NATIF.on = true; tell({ t: "prendre" }); } }, drop() {}, hit() {}, hide() { tell({ t: "cacher", on: 1 }); setTimeout(() => tell({ t: "cacher", on: 0 }), 10 * 60e3); }, quit() { api("POST", "/companion/settings", { key: "general.enabled", value: false }); setTimeout(() => tell({ t: "quitter" }), 400); } };
  let S = {}, STATE = { state: "idle" }, SITS = [], hovered = false, dragging = false, W = null;
  const surBatterie = () => S["perf.low_power"] !== false && !!W && W.batterie >= 0;

  // ---------------------------------------------------------------- images par seconde
  const F = { fps: 30, idle: 10, last: performance.now(), lent: 0 };
  window.NoctysFPS = { now() { const busy = (window.Speech && window.Speech.speaking && window.Speech.speaking()) || (window.VRM && window.VRM.clip) || hovered || STATE.state !== "idle" && STATE.state !== "assis" || performance.now() - F.last < 5000;
    const f = busy ? Math.max(10, F.fps - F.lent) : F.idle; return f === 0 ? -1 : f; }, poke() { F.last = performance.now(); } };

  const rythme = () => { const e = surBatterie(); F.fps = e ? Math.min(20, S["general.fps"]) : S["general.fps"]; F.idle = e ? Math.min(5, S["general.fps_idle"]) : S["general.fps_idle"]; };
  async function loadSettings() {
    const r = await api("GET", "/companion/settings"); if (!r.values) return; S = r.values;
    SITS = r.situations || [];
    window.Avatar && window.Avatar.vie && window.Avatar.vie({ yeux: S["touch.eyes_mouse"] !== false, gestes: S["life.idle"] !== false }); window.Speech && window.Speech.ressens && window.Speech.ressens(null, S["feel.voice"] !== false); rythme();
    metrics.classList.toggle("on", !!S["general.metrics"]);
    if (HOST) { if (S["general.enabled"] === false) return tell({ t: "quitter" }); resize(); }
    mic.classList.toggle("on", S["listen.mode"] && S["listen.mode"] !== "off");
  }
  loadSettings(); setInterval(loadSettings, 15000);

  // ---------------------------------------------------------------- le personnage
  // ce que fait son corps : il marche de profil, s'agenouille sur le bord d'une fenêtre, se débat quand on l'attrape…
  let view = null, phase = 0, phaseT = 0; const BODY = { t: 0 };
  function bodyState() {
    const now = performance.now(), dt = Math.min(0.1, (now - phaseT) / 1000); phaseT = now; const s = STATE.state;
    if (s === "marche") { phase += dt * (5 + (S["move.speed"] || 5) * 0.55); return { pose: "marche", phase, yaw: (STATE.dir < 0 ? -1 : 1) * 1.15, bob: Math.abs(Math.sin(phase)) * 0.02 }; }
    if (s === "assis") return { pose: "assis_sol", yaw: 0.35 }; if (s === "dort") return STATE.perche ? { pose: "assis_sol", gesture: "somnole", yaw: 0.35 } : { pose: "dort", yaw: 0.35 };
    if (s === "tenu" || dragging) return { pose: "tenu" }; if (s === "chute" || s === "saut") return { pose: s };
    if (now < BODY.t) return { gesture: BODY.g };
    return { idle: S["life.idle"] !== false };
  }
  const gesture = (g, ms) => { BODY.g = g; BODY.t = performance.now() + ms; };
  function mount() { try { view && view.stop(); } catch (_) {} view = window.Avatar && window.Avatar.mount ? window.Avatar.mount($("stage"), { frame: "corps", orbit: false, body: bodyState }) : null; }
  mount();
  const react = (m, ms) => window.Avatar && window.Avatar.react && window.Avatar.react(m, ms || 2500);

  // animations par rôle : une animation importée dont le nom contient le rôle (« marche », « assis »…)
  const ROLES = { marche: /march|walk/i, assis: /assi|sit/i, chute: /tomb|fall|chute/i, tenu: /tenu|held|hang|pendu/i, dort: /dor|sleep/i, saut: /saut|jump/i, salut: /salu|wave|coucou/i };
  let CLIPS = [];
  function loadClips() { window.VRM.clips.list().then(l => { CLIPS = l; }).catch(() => {}); }
  loadClips(); setInterval(loadClips, 60000);
  const parsed = {}; let playN = 0;
  const clipOf = (rec) => parsed[rec.id] || (parsed[rec.id] = window.VRM.clips.file(rec.id).then(b => window.VRM.parseClip(b, rec.name)));
  function playRole(role, loop) {
    const rec = CLIPS.find(c => ROLES[role] && ROLES[role].test(c.name)); if (!rec || !window.VRM || !window.VRM.parseClip) return false;
    const n = ++playN; clipOf(rec).then(c => { if (n === playN) window.VRM.play(c, loop); }).catch(() => {}); return true;
  }
  const stopClip = () => { playN++; window.VRM.stop(); };
  const STATE_EXPR = { chute: "surprise", tenu: "surprise", saut: "joie", atterrit: "surprise", assis: "sourire" };
  window.Desk = {
    state(o) {
      const prev = STATE.state; STATE = o; if (o.state !== "dort") F.last = performance.now();
      if (o.state === prev) return; if (prev === "dort") reveil();
      const loop = o.state === "marche" || o.state === "assis" || o.state === "tenu" || o.state === "dort";
      if (!playRole(o.state, loop)) { stopClip(); if (STATE_EXPR[o.state]) react(STATE_EXPR[o.state], 1500); }
    },
    say(text, ms) { showBubble(text, ms); },
    note(text, k) { if (k !== "error" || !bubble.classList.contains("on")) showBubble(text, 5000); },      // une panne de voix n'efface pas la réponse affichée
  };

  // ---------------------------------------------------------------- bulles
  let bubbleT = 0;
  function showBubble(text, ms, actions) {
    if (S["talk.bubbles"] === false && !actions) return;
    bubble.innerHTML = ""; bubble.appendChild(document.createTextNode(text));
    if (actions) { const a = document.createElement("div"); a.className = "act"; actions.forEach(([t, fn, main]) => { const b = document.createElement("button"); b.textContent = t; if (main) b.className = "main"; b.onclick = fn; a.appendChild(b); }); bubble.appendChild(a); }
    bubble.classList.add("on"); clearTimeout(bubbleT);
    if (ms !== 0) bubbleT = setTimeout(() => bubble.classList.remove("on"), ms || (S["talk.bubble_s"] || 8) * 1000);
  }
  function speak(text) {
    if (S["talk.dnd"]) return;
    if (S["talk.voice"] !== false && window.Speech && window.Speech.speak) { try { window.Speech.speak(text); } catch (_) {} }
  }

  // ---------------------------------------------------------------- conversation (même fil que NoctysAI)
  let ws = null, acc = "";
  function connect() {
    ws = new WebSocket(`ws://${location.host}/ws/chat`);
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch (_) { return; }
      if (m.type === "stream_start") acc = "";
      else if (m.type === "stream_chunk") { acc += m.payload; showBubble(acc.replace(/<suivi>[\s\S]*?(<\/suivi>|$)/g, ""), 0); }
      else if (m.type === "final" || m.type === "final_replace") acc = String(m.payload || acc);
      else if (m.type === "thinking_chunk" || m.type === "tool_start") react("reflexion", 1500);
      else if (m.type === "idle" && acc) { const t = acc.replace(/<suivi>[\s\S]*?<\/suivi>/g, "").trim(); showBubble(t); speak(t); acc = ""; }
      else if (m.type === "ui_event") onUi(m); else if (m.type === "reminder" || m.type === "task_event") evenement(m); };
    ws.onclose = () => setTimeout(connect, 3000);
  }
  connect();
  function send(text) { if (!text.trim()) return; if (!ws || ws.readyState !== 1) return showBubble("Je n'arrive pas à joindre NoctysAI…"); ws.send(JSON.stringify({ text })); showBubble("…", 0); react("reflexion", 2000); }
  ask.addEventListener("submit", (e) => { e.preventDefault(); send(input.value); input.value = ""; ask.classList.remove("on"); });
  input.addEventListener("keydown", (e) => { if (e.key === "Escape") ask.classList.remove("on"); });

  function onUi(m) {
    if (m.emotion && window.Speech && window.Speech.ressens) window.Speech.ressens(m.emotion);
    if (m.action === "companion") {
      if (m.kind === "pc_pending") { const r = m.request;
        const what = r.label + (r.target ? ` « ${r.target.title.slice(0, 40)} »` : "");
        if (r.level === "annonce") showBubble(`Je fais : ${what}`, (r.due * 1000 - Date.now()) + 600, [["Annuler", () => { api("POST", "/pc/cancel/" + r.id); showBubble("D'accord, j'annule.", 2500); }]]);
        else showBubble(`Je peux ? ${what}`, 0, [["Non", () => { api("POST", "/pc/cancel/" + r.id); bubble.classList.remove("on"); }], ["Oui", () => { api("POST", "/pc/confirm/" + r.id); bubble.classList.remove("on"); }, true]]); }
      else if (m.kind === "pc_done") showBubble(m.message, 3000);
      else if (m.kind === "pc_failed") showBubble(m.message, 5000);
      else if (m.kind === "emotion" && m.emotion) react(m.emotion.expression, 3500);
      else if (m.kind === "toast" && S["life.events"] !== false) { showBubble(m.text); gesture("saluer", 2600); }
    } else if (m.action === "emotion" && m.emotion) react(m.emotion.expression, 3500);
    else if (m.action === "companion_settings") loadSettings();
    else if (m.action === "avatar_animate") { const rec = CLIPS.find(c => c.name.toLowerCase().includes(String(m.name || "").toLowerCase())); if (rec) clipOf(rec).then(c => window.VRM.play(c, !!m.loop)).catch(() => {}); else { const g = [[/salu|coucou|bonjour/i, "saluer"], [/[ée]tir/i, "s_etirer"], [/r[ée]fl/i, "reflechir"]].find(([rx]) => rx.test(m.name || "")); if (g) gesture(g[1], 6000); } }
  }

  // ---------------------------------------------------------------- souris : attraper, caresser, double-clic, menu
  // « prise » est posée sur le personnage : sa zone de dessin, elle, est remplacée à chaque chargement de modèle
  let down = null, pats = [], lastPX = null, lastDir = 0;
  prise.addEventListener("pointerdown", (e) => { if (e.button !== 0) return; down = { x: e.screenX, y: e.screenY }; prise.setPointerCapture(e.pointerId); });
  prise.addEventListener("pointermove", (e) => {
    F.last = performance.now();
    if (down && S["touch.grab"] !== false) {
      const dx = e.screenX - down.x, dy = e.screenY - down.y;
      if (dragging || Math.hypot(dx, dy) > 5) { if (!dragging) { dragging = true; prise.classList.add("grab"); react("surprise", 1200); playRole("tenu", true); }
        py() && py().drag(dx, dy); down = { x: e.screenX, y: e.screenY }; }
      return;
    }
    // caresse : va-et-vient au-dessus de la tête
    if (S["touch.pats"] !== false && e.offsetY < prise.clientHeight * 0.3) {
      if (lastPX != null) { const d = Math.sign(e.offsetX - lastPX); if (d && d !== lastDir) { pats.push(performance.now()); lastDir = d; } }
      lastPX = e.offsetX; pats = pats.filter(t => performance.now() - t < 1300);
      if (pats.length >= 4) { pats = []; react("joie", 2500); showBubble("♥", 1500); api("POST", "/mood/event", { kind: "pat" }); }
    }
  });
  prise.addEventListener("pointerup", () => { if (dragging) { py() && py().drop(); react("surprise", 900); stopClip(); } down = null; dragging = false; prise.classList.remove("grab"); });
  prise.addEventListener("pointerenter", () => { hovered = true; if (S["touch.hover"] !== false) { react("sourire", 1200); if (Math.random() < 0.35) gesture("saluer", 2600); } document.body.style.opacity = (S["general.opacity_hover"] || 100) / 100; });
  prise.addEventListener("pointerleave", () => { hovered = false; lastPX = null; document.body.style.opacity = 1; });
  prise.addEventListener("dblclick", () => { const a = S["touch.double_click"] || "parler"; if (a === "rien") return; ask.classList.add("on"); input.focus();
    if (a === "parler") ecoute(); });
  // Double-clic : il t'écoute une phrase, si Whisper est installé. Sinon (ou si tu préfères), tu écris.
  let oreille = null; async function ecoute() {
    if (oreille || !window.LocalSTT || !(await LocalSTT.status().catch(() => ({}))).installed) return; LocalSTT.prefs().sensitivity = S["listen.sensitivity"] || 5; window.Speech && window.Speech.stop();
    const fini = () => { oreille = null; mic.classList.toggle("on", !!S["listen.mode"] && S["listen.mode"] !== "off"); };
    try {
      oreille = LocalSTT.record({ silenceMs: 1100, waitMs: (S["listen.timeout"] || 8) * 1000 }); mic.classList.add("on"); input.placeholder = "Je t'écoute… ou écris ici"; gesture("ecouter", 60000);
      const b = await oreille.done; fini(); BODY.t = 0; input.placeholder = "Parle-lui… (Échap pour fermer)"; if (!b || input.value.trim()) return; const t = await LocalSTT.transcribe(b); if (t.length > 1) { ask.classList.remove("on"); send(t); }
    } catch (e) { fini(); BODY.t = 0; showBubble(e.name === "NotAllowedError" ? "Je n'ai pas accès au micro." : "Je n'ai pas réussi à t'entendre.", 4000); }
  }
  input.addEventListener("input", () => oreille && input.value.trim() && oreille.stop());
  const MENU = [["💬 Lui parler", () => { ask.classList.add("on"); input.focus(); }], ["🤫 Se taire", () => window.Speech && window.Speech.stop()],
    ["🌙 Ne pas déranger", async () => { await api("POST", "/companion/settings", { key: "talk.dnd", value: !S["talk.dnd"] }); loadSettings(); showBubble(S["talk.dnd"] ? "Je reviens." : "Je me fais discrète.", 2500); }],
    ["⚙ Réglages", () => HOST ? api("POST", "/app/show", { tab: "companion" }) : window.open("/?tab=companion", "_blank")], ["⛔ Bloquer les actions PC", () => { api("POST", "/pc/stop"); showBubble("Actions bloquées.", 3000); }],
    ["🙈 Cacher", () => py() && py().hide()], ["✕ Quitter", () => py() && py().quit()]];
  MENU.forEach(([t, fn]) => { const b = document.createElement("button"); b.type = "button"; b.setAttribute("role", "menuitem"); b.textContent = t; b.onclick = () => { menu.classList.remove("on"); fn(); }; menu.appendChild(b); });
  document.addEventListener("contextmenu", (e) => { e.preventDefault(); if (menu.contains(e.target)) return; menu.classList.toggle("on"); if (menu.classList.contains("on")) menu.querySelector("button").focus(); }, true);
  addEventListener("keydown", (e) => { if (e.key === "Escape") { menu.classList.remove("on"); ask.classList.remove("on"); } });
  document.addEventListener("pointerdown", (e) => { if (e.button === 0 && !menu.contains(e.target)) menu.classList.remove("on"); });

  // ---------------------------------------------------------------- musique : anecdotes
  let lastKey = "", lastFact = 0;
  async function music() {
    if (!S["music.detect"]) return;
    const n = await api("GET", "/music/now");
    const playing = !!(n && n.playing);
    if (!playing || n.key === lastKey) return;
    const fresh = lastKey !== ""; lastKey = n.key;
    const f = S["music.facts"]; if (!fresh || f === "jamais" || S["talk.dnd"]) return;
    const ctx = await api("GET", "/companion/settings"); const sits = ctx.situations || [];
    if (sits.includes("jeu") && !S["music.facts_games"]) return; if (sits.includes("discord") && !S["music.facts_discord"]) return;
    const gap = { rarement: 30 * 60e3, artiste: 0, souvent: 3 * 60e3 }[f]; if (f === "artiste" && !n.new_artist) return; if (Date.now() - lastFact < gap) return;
    if (f === "rarement" && Math.random() > 0.35) return;
    const r = await api("POST", "/music/fact", { title: n.title, artist: n.artist });
    if (r.fact) { lastFact = Date.now(); showBubble(r.fact); speak(r.fact); }
  }
  setInterval(music, 10000);

  // ---------------------------------------------------------------- sa journée : ce qu'il remarque, et ce qu'il dit de lui-même (« Parle d'elle-même »)
  const J = { dernier: Date.now(), app: "", depuis: Date.now(), pause: 0, absent: 0, faible: false, vu: {} }; try { J.vu = JSON.parse(localStorage.getItem("deskVu") || "{}"); } catch (_) {}
  const unefois = (k) => { const j = new Date().toDateString(); if (J.vu[k] === j) return false; J.vu[k] = j; try { localStorage.setItem("deskVu", JSON.stringify(J.vu)); } catch (_) {} return true; };
  const minutes = (h) => { const [a, b] = String(h || "0:0").split(":"); return +a * 60 + +b; };
  const calme = () => { const d = new Date(), n = d.getHours() * 60 + d.getMinutes(), a = minutes(S["talk.quiet_from"]), b = minutes(S["talk.quiet_to"]); return a <= b ? n >= a && n < b : n >= a || n < b; };
  const heure = () => { const d = new Date(); return `${d.getHours()} h ${String(d.getMinutes()).padStart(2, "0")}`; };
  function dit(texte, g, actions) { showBubble(texte, actions ? 20000 : undefined, actions); if (g) gesture(g, 4000); if (!calme()) speak(texte); J.dernier = Date.now(); }
  function reveil() { gesture("s_etirer", 3600); if (J.absent > 3600 && S["talk.proactive"] !== "muet" && !S["talk.dnd"]) setTimeout(() => dit("Te revoilà !", "saluer"), 1500); J.absent = 0; }
  // un rappel ou une tâche : en bulle seulement, NoctysAI les annonce déjà
  async function evenement(m) {
    if (S["life.events"] === false) return;
    if (m.type === "reminder") { showBubble("Rappel : " + ((m.payload || {}).text || ""), 15000); return gesture("saluer", 4000); }
    if (!["done", "error"].includes(m.event)) return; const l = await api("GET", "/tasks"), t = (Array.isArray(l) ? l : []).find(x => x.id === m.task_id); if (!t || t.mode === "learning") return;
    showBubble(m.event === "done" ? `J'ai fini : « ${String(t.goal).slice(0, 80)} »` : `Je suis bloquée sur : « ${String(t.goal).slice(0, 80)} »`, 12000); m.event === "done" ? gesture("applaudir", 3200) : react("triste", 3000);
  }
  const TOUTES = ["Double-clique sur moi pour me parler.", "Fais-moi glisser où tu veux, je me pose sur tes fenêtres.", "Clic droit sur moi : tu peux me demander de ne pas te déranger.", "Je peux mettre ta musique en pause si tu me le demandes.",
    "Ton téléphone peut voir cet écran : page Téléphone dans NoctysAI.", "Tu peux me donner un long travail et faire autre chose, je te préviens quand c'est fini.", "Raconte-moi ce que tu fais, ça m'intéresse."];
  async function vie() {
    if (!S["talk.proactive"] || !HOST) return; const n = new Date(), h = n.getHours() + n.getMinutes() / 60, ici = !W || (W.absent || 0) < 60;
    if (W && W.app && W.app !== J.app) { const a = W.app.split(/ [-–—|] /).pop(), b = J.app.split(/ [-–—|] /).pop(); if (a !== b) J.depuis = Date.now(); J.app = W.app; }
    const pris = S["talk.dnd"] || gameHidden || !ici || SITS.includes("discord") || STATE.state === "dort" || STATE.state === "chute" || dragging || menu.classList.contains("on") || ask.classList.contains("on") || bubble.classList.contains("on"); if (pris) return;
    if (S["life.events"] !== false && W) { if (W.batterie < 0 || W.batterie > 25) J.faible = false; else if (W.batterie <= 15 && !J.faible) { J.faible = true; return dit(`Plus que ${W.batterie} % de batterie. Pense au chargeur.`, "pointer"); } }
    if (S["life.routines"] !== false) {      // gestes de la journée
      if (h >= 5 && h < 11 && unefois("matin")) { gesture("s_etirer", 4000); if (S["talk.proactive"] !== "muet") setTimeout(() => dit("Bonjour ! Bien dormi ?", "saluer"), 4200); return; }
      if (h >= 20 && h < 23.5 && STATE.state === "idle" && Math.random() < 0.05) return gesture("lire", 90000);
      if ((h >= 23.5 || h < 4) && STATE.state === "idle" && Math.random() < 0.06) return gesture("bailler", 3500);
    }
    const r = { discret: 100, normal: 50, bavard: 18 }[S["talk.proactive"]]; if (!r || Date.now() - J.dernier < r * 60e3) return;
    if (S["life.memories"] !== false && h >= 10 && unefois("souvenir")) { const m = await api("GET", "/companion/souvenir"); if (m.titre) return dit(`Il y a ${m.quand}, on parlait de « ${m.titre} ». On reprend ?`, "reflechir", [["Pas maintenant", () => bubble.classList.remove("on")], ["Reprendre", () => { bubble.classList.remove("on"); api("POST", "/app/show", { tab: "chat", conversation: m.id }); }, true]]); }
    const app = J.app.split(/ [-–—|] /).pop().slice(0, 40), long = (Date.now() - J.depuis) / 3600e3;
    if (S["context.window_title"] !== false && app && long > 1.5 && Date.now() - J.pause > 2 * 3600e3) { J.pause = Date.now(); return dit(`Ça fait ${Math.floor(long)} h${long % 1 >= 0.5 ? " 30" : ""} que tu es sur ${app}. Une petite pause ?`, "s_etirer"); }
    if (h >= 12 && h < 13.5 && unefois("midi")) return dit("Il est midi passé. Tu manges quoi ?", "reflechir");
    if ((h >= 23.5 || h < 4) && unefois("tard")) return dit(`Il est ${heure()}. Tu vas bientôt te coucher ?`, "bailler");
    dit(TOUTES[Math.floor(Math.random() * TOUTES.length)], "saluer");
  }
  setInterval(() => vie().catch(() => {}), 30000);

  // ---------------------------------------------------------------- vie dans la fenêtre native
  let brain = null, dpi = 1, size = [0, 0], sent = "", lastT = performance.now(), gameHidden = false, lastCtx = 0;
  function resize() { const k = Math.max(0.4, Math.min(2.5, (S["general.size"] || 100) / 100)) * dpi, w = Math.round(300 * k), h = Math.round(420 * k); if (w === size[0] && h === size[1]) return; size = [w, h]; tell({ t: "taille", w, h }); zone(); }
  // seule la zone du personnage prend les clics ; quand une bulle, un menu ou la saisie est ouvert, toute la fenêtre
  let zoneKey = ""; function zone() { const all = S["touch.click_through"] === false || menu.classList.contains("on") || ask.classList.contains("on") || !!bubble.querySelector("button") && bubble.classList.contains("on"), key = all + ":" + size; if (key === zoneKey) return; zoneKey = key; tell({ t: "zone", x: 250, y: 60, w: 500, h: 930, tout: all ? 1 : 0 }); }
  // écrans où il a le droit d'aller (« Écrans » : tous, le principal, ou celui où est la souris)
  let ici = -1; function ecrans() {
    const q = S["general.screens"] || "tous", E = W.ecrans; if (q === "tous" || E.length < 2) return W; const [mx, my] = W.souris || [], k = E.findIndex(e => mx >= e[0] && mx < e[2] && my >= e[1] && my < e[3]); if (k >= 0) ici = k;
    const e = q === "principal" ? E.find(x => x[8]) || E[0] : E[ici] || E.find(x => x[8]) || E[0]; if (brain && !(brain.x >= e[0] && brain.x <= e[2])) { brain.x = (e[4] + e[6]) / 2; brain.y = e[5] + size[1] * 0.97; brain.on = null; brain.jump = null; brain.target = null; brain.vy = 0; brain.state = "chute"; }      // il tombe du haut de l'autre écran
    return { ...W, ecrans: [e] };
  }
  if (HOST) {
    HOST.addEventListener("message", (e) => { const m = e.data || {};
      if (m.t === "monde") { const avant = surBatterie(); W = m; if (surBatterie() !== avant) rythme(); if (m.absent) J.absent = m.absent;
        if (m.souris && size[0] && S["touch.eyes_mouse"] !== false && brain) { const dx = m.souris[0] - brain.x, dy = m.souris[1] - (brain.y - size[1] * 0.78); window.Avatar.vie({ vise: [Math.atan(dx / (420 * dpi)) / 1.3, Math.atan(dy / (420 * dpi)) / 1.3] }); } if (!brain) { const p = W.ecrans.find(x => x[8]) || W.ecrans[0]; if (p) brain = DeskBrain.Brain(p[6] - 260 * dpi, p[7]); }
        const game = !!m.jeu && S["game.hide"] !== false; if (game !== gameHidden) { gameHidden = game; tell({ t: "cacher", on: game ? 1 : 0 }); }
        if (Date.now() - lastCtx > 2500) { lastCtx = Date.now(); api("POST", "/companion/context", { app: m.app, game: !!m.jeu }); } }
      else if (m.t === "dpi") { dpi = m.k || 1; size = [0, 0]; resize(); }
      else if (m.t === "lache") { NATIF.on = false; if (brain) { brain.x = m.x + size[0] / 2; brain.y = m.y + size[1] * 0.97; brain.on = null; brain.vy = 0; brain.state = "chute"; } if (dragging) { dragging = false; down = null; prise.classList.remove("grab"); react("surprise", 900); stopClip(); } api("POST", "/mood/event", { kind: "grab" }); } });
    const live = () => { const now = performance.now(), dt = Math.min(0.1, (now - lastT) / 1000); lastT = now; zone();
      if (brain && W && size[0] && !NATIF.on && !gameHidden) { brain.dort = S["life.sleep"] !== false && (W.absent || 0) >= (S["life.away_min"] || 10) * 60; const o = brain.step(dt, ecrans(), surBatterie() ? { ...S, "move.walk": false } : S), x = Math.round(o.x - size[0] / 2), y = Math.round(o.y - size[1] * 0.97), k = x + "," + y; if (k !== sent) { sent = k; tell({ t: "pos", x, y }); } if (o.state !== STATE.state || o.dir !== STATE.dir) window.Desk.state(o); }
      requestAnimationFrame(live); };
    requestAnimationFrame(live);
    dbl: { const f = () => tell({ t: "clavier" }); prise.addEventListener("dblclick", f); input.addEventListener("pointerdown", f); menu.addEventListener("click", () => setTimeout(() => ask.classList.contains("on") && f(), 30)); }
  }

  // ---------------------------------------------------------------- mesures
  let frames = 0, t0 = performance.now();
  (function count() { frames++; requestAnimationFrame(count); })();
  setInterval(() => { const now = performance.now(); const real = Math.round(frames * 1000 / (now - t0)); frames = 0; t0 = now;
    if (S["general.auto_fps"] === false) F.lent = 0; else if (!document.hidden && !gameHidden && real > 0) F.lent = real < 30 ? Math.min(F.fps - 10, F.lent + 4) : real > 50 ? Math.max(0, F.lent - 1) : F.lent;      // le PC rame : il se fait plus léger
    if (S["general.metrics"]) { const mem = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) + " Mo" : ""; metrics.textContent = `${Math.min(real, F.fps)} ips · ${mem}`; } }, 1000);
  // zone du personnage pour les clics traversants (fractions de la fenêtre)
  setTimeout(() => py() && py().hit(0.22, 0.04, 0.56, 0.94), 2000);
})();
