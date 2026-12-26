// ===================================================================================
// Barre de saisie : jauge de la mémoire de travail (contexte utilisé par le modèle) et mode
// conversation vocale mains libres (tu parles → envoyé tout seul → réponse lue → elle t'écoute à nouveau).
// ===================================================================================
(function () {
  const anchor = document.getElementById("plan-btn");
  if (!anchor) return;
  function el(tag, cls) { const e = document.createElement(tag); if (cls) e.className = cls; return e; }

  // ---------- Jauge de contexte ----------
  const gauge = el("button", "ctx-gauge");
  gauge.type = "button";
  gauge.setAttribute("aria-label", "Mémoire de travail utilisée");
  gauge.innerHTML = '<svg viewBox="0 0 36 36"><circle class="cg-bg" cx="18" cy="18" r="14"/><circle class="cg-fg" cx="18" cy="18" r="14" stroke-dasharray="0 88"/></svg><span class="cg-pc"></span>';
  gauge.hidden = true;
  anchor.after(gauge);
  function setGauge(used, max) {
    if (!used || !max) return;
    const pc = Math.min(100, Math.round(used / max * 100));
    gauge.hidden = false;
    gauge.querySelector(".cg-fg").setAttribute("stroke-dasharray", `${(pc / 100 * 88).toFixed(1)} 88`);
    gauge.querySelector(".cg-pc").textContent = pc + "%";
    gauge.classList.toggle("warn", pc >= 70 && pc < 90);
    gauge.classList.toggle("full", pc >= 90);
    gauge.dataset.tip = `Mémoire de travail : ${used.toLocaleString("fr-FR")} / ${max.toLocaleString("fr-FR")} tokens (${pc} %).` +
      (pc >= 70 ? " Presque pleine : les vieux messages seront résumés automatiquement. Une nouvelle conversation repart à zéro." : "");
    gauge.title = gauge.dataset.tip;
  }
  gauge.addEventListener("click", () => toast(gauge.dataset.tip || "", "info"));
  const prev = window.handleExtraEvent;
  window.handleExtraEvent = function (msg) {
    if (msg && msg.type === "stats" && msg.payload) {
      const p = msg.payload;
      setGauge((p.prompt_tokens || 0) + (p.tokens || 0), p.num_ctx || 0);
    }
    return prev ? prev.call(this, msg) : false;
  };
  document.getElementById("new-conversation-btn")?.addEventListener("click", () => { gauge.hidden = true; });

  // ---------- Mode conversation vocale ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if ((!SR && !window.MediaRecorder) || !window.speechSynthesis) return;
  const btn = el("button", "cb-toggle voice-mode");
  btn.type = "button";
  btn.setAttribute("aria-pressed", "false");
  btn.title = "Conversation vocale : parle, ta phrase part toute seule, la réponse est lue, puis elle t'écoute à nouveau";
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 13v-1a8 8 0 0 1 16 0v1"/><rect x="3" y="13" width="4" height="7" rx="1.5"/><rect x="17" y="13" width="4" height="7" rx="1.5"/></svg><span>Vocal</span>';
  gauge.after(btn);
  const input = document.getElementById("input");
  let on = false, rec = null, waiting = false, fromWake = false;      // fromWake : elle a été appelée (son nom, ou la touche maintenue), pas le bouton 🎧
  // Réglages « Écoute » de la page Compagnon
  const L = { mode: null, timeout: 8, name: "", ptt: "", mine: false, learn: true, jeu: true, enJeu: false };
  const status = el("div", "voice-status");
  status.hidden = true;
  document.querySelector(".chat-col")?.appendChild(status);
  function say(t, cls) { status.hidden = !on; status.textContent = t; status.className = "voice-status " + (cls || ""); }
  let wrec = null;
  async function listenLocal() {
    if (!on || wrec || waiting) return;
    say("Je t'écoute… (parle, puis fais une pause)", "listening");
    try {
      wrec = LocalSTT.record({ silenceMs: 1100, waitMs: fromWake ? L.timeout * 1000 : 12000, onSpeech: () => say("Je t'entends…", "hearing") });
      const blob = await wrec.done; wrec = null;
      if (!on) return;
      if (!blob) return fromWake ? backToWake() : setTimeout(listenLocal, 200);      // silence : la conversation est finie
      if (!await mine(blob)) return setTimeout(listenLocal, 200);
      say("Transcription sur ton PC…", "thinking");
      const text = await LocalSTT.transcribe(blob);
      if (!on) return;
      if (text.length > 1) { input.value = text; input.dispatchEvent(new Event("input")); waiting = true; silentRounds = 0; say("« " + text + " »", "thinking"); beginStream(); if (typeof send === "function") send(); }
      else if (++silentRounds >= 3 && wakeOn) backToWake(); else setTimeout(listenLocal, 200);
    } catch (e) { wrec = null; toast(e.message || "Micro indisponible.", "error"); stop(); }
  }
  function listen() {
    if (window.LocalSTT && LocalSTT.enabled()) return listenLocal();
    if (!SR) { toast("Choisis « Whisper (sur ce PC) » dans le Studio voix pour la conversation vocale.", "error"); return stop(); }
    if (!on || rec || waiting) return;
    rec = new SR();
    rec.lang = "fr-FR"; rec.interimResults = true; rec.continuous = false;
    let finalText = "";
    rec.onresult = (e) => {
      let t = "";
      for (let i = 0; i < e.results.length; i++) { t += e.results[i][0].transcript; if (e.results[i].isFinal) finalText = t; }
      input.value = t; input.dispatchEvent(new Event("input"));
      say("« " + t + " »", "hearing");
    };
    rec.onerror = (e) => { if (e.error === "not-allowed") { toast("Autorise le micro pour le mode vocal.", "error"); stop(); } };
    rec.onend = () => {
      rec = null;
      if (!on) return;
      const text = (finalText || input.value).trim();
      if (text.length > 1) {
        input.value = text;
        waiting = true; silentRounds = 0;
        say("Elle réfléchit…", "thinking");
        beginStream();
        if (typeof send === "function") send();
      } else if (++silentRounds >= 3 && wakeOn) backToWake(); else setTimeout(listen, 250);
    };
    try { rec.start(); say("Je t'écoute… (parle, puis fais une pause)", "listening"); } catch (_) { rec = null; setTimeout(listen, 600); }
  }
  // ---------- Réponse lue pendant qu'elle s'écrit (phrase par phrase) + tu peux lui couper la parole ----------
  let silentRounds = 0, Q = [], spokenLen = 0, playing = false, finished = false, baseCount = 0, obs = null, bargeStop = null;
  const lastAgent = () => { const all = document.querySelectorAll("#chat .msg-wrap.agent"); return all.length > baseCount ? all[all.length - 1] : null; };
  const textOf = (w) => { const b = w && w.querySelector(".bubble"); return b ? (b.dataset.raw || b.innerText || "").replace(/<suivi>[\s\S]*?<\/suivi>/g, "").replace(/```[\s\S]*?(```|$)/g, " (code) ") : ""; };
  function harvest(all) {
    const w = lastAgent(); if (!w) return;
    const t = textOf(w), rest = t.slice(spokenLen);
    let cut = -1; const rx = /[.!?…:](\s|$)|\n\n/g; let m; while ((m = rx.exec(rest))) cut = m.index + m[0].length;
    if (all) cut = rest.length;
    if (cut > 0) { const piece = rest.slice(0, cut).trim(); spokenLen += cut; if (piece.replace(/[\s*_#>`-]/g, "").length > 1) Q.push(piece); pump(); }
  }
  function beginStream() {
    Q = []; spokenLen = 0; playing = false; finished = false; baseCount = document.querySelectorAll("#chat .msg-wrap.agent").length;
    if (obs) obs.disconnect();
    obs = new MutationObserver(() => { if (on && waiting) harvest(false); });
    const chat = document.getElementById("chat"); if (chat) obs.observe(chat, { childList: true, subtree: true, characterData: true });
  }
  function pump() {
    if (!on) return;
    if (playing) return;
    if (!Q.length) { if (finished) apres(); return; }
    playing = true; say("Elle te répond… (parle pour l'interrompre)", "speaking"); startBarge();
    const piece = Q.shift();
    if (window.Speech) window.Speech.speak(piece, null, () => { playing = false; pump(); }); else { playing = false; pump(); }
  }
  // couper la parole : le micro reste ouvert pendant qu'elle parle ; si tu parles fort plus de 0,35 s, elle se tait et t'écoute
  async function startBarge() {
    if (bargeStop || !navigator.mediaDevices) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const ac = new (window.AudioContext || window.webkitAudioContext)(); const an = ac.createAnalyser(); an.fftSize = 1024; ac.createMediaStreamSource(stream).connect(an);
      const buf = new Float32Array(an.fftSize); let loud = 0, noise = 0.02, raf = 0, t0 = performance.now();
      const tick = () => {
        an.getFloatTimeDomainData(buf); let e = 0; for (const v of buf) e += v * v; const rms = Math.sqrt(e / buf.length);
        if (performance.now() - t0 < 600) noise = Math.max(noise, rms * 1.2);          // calibrage : sa propre voix dans les haut-parleurs
        if (rms > Math.max(0.05, noise * 3.2)) loud += 16; else loud = Math.max(0, loud - 8);
        if (loud > 350 && playing) { interrupt(); return; }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      bargeStop = () => { cancelAnimationFrame(raf); stream.getTracks().forEach(t => t.stop()); ac.close().catch(() => {}); bargeStop = null; };
    } catch (_) { bargeStop = null; }
  }
  function stopBarge() { if (bargeStop) bargeStop(); }
  function interrupt() {
    Q = []; finished = true; playing = false; spokenLen = 1e9; stopBarge();
    window.Speech && window.Speech.stop();
    waiting = false; say("Je t'écoute…", "listening"); setTimeout(listen, 150);
  }
  window.addEventListener("agent-idle", () => {
    if (!on || !waiting) return;
    finished = true; harvest(true);
    if (!Q.length && !playing) apres();
  });
  // elle a répondu : en conversation elle t'écoute encore, sinon elle attend que tu redises son nom
  function apres() { stopBarge(); waiting = false; if (fromWake && L.mode !== "conversation") return backToWake(); setTimeout(listen, 300); }

  // ---------- Réveil à la voix : « Hey Nyx », « Dis Nyx »… (sans toucher le clavier) ----------
  let wakeOn = false, wakeRec = null, wakeLoop = false;
  const wakeName = () => (L.name || (window.Avatar && window.Avatar.config && window.Avatar.config().name) || "Nyx").toLowerCase();
  const wakeRx = () => new RegExp("(?:^|\\b)(?:hey|he|eh|dis|ok|salut|coucou)?\\s*,?\\s*" + wakeName().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, "") + "\\b[\\s,!.]*(.*)$", "i");
  const fold = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const post = async (u, b) => { try { return await (await fetch(u, { method: "POST", headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: JSON.stringify(b) })).json(); } catch (_) { return {}; } };
  // A-t-on dit son nom ? Le serveur tolère les façons de le prononcer apprises avec ta voix, et ignore « On va chez Nyxie »
  const appelee = async (t) => { const r = await post("/listen/match", { text: t, name: wakeName() }); if (r.match) return String(r.match.rest || ""); if (r.match === null) return null; const m = fold(t).match(wakeRx()); return m ? t.slice(t.length - m[1].length) : null; };
  let averti = false; async function mine(blob) {      // « Ne réagir qu'à ma voix »
    if (!L.mine) return true; const r = await LocalSTT.identify(blob, L.learn).catch(() => null); if (r && r.ok) return !!(r.speaker && (r.speaker.owner || r.speaker.can_wake));
    if (!averti) { averti = true; toast("Apprends-lui d'abord ta voix (page Compagnon, Écoute) : en attendant, elle répond à tout le monde.", "info"); } return true;
  }
  function onWake(rest) {
    stopWake(); fromWake = true;
    toast(`${wakeName()[0].toUpperCase() + wakeName().slice(1)} t'écoute.`, "info");
    // « Hey Nyx, quel temps fait-il ? » : la question part directement ; sinon elle écoute
    const q = (rest || "").trim();
    if (q.length > 2) { waiting = true; start(true); input.value = q; input.dispatchEvent(new Event("input")); say("« " + q + " »", "thinking"); beginStream(); if (typeof send === "function") send(); }
    else start(true);
  }
  async function wakeListen() {
    if (!wakeOn || on || wakeRec || wakeLoop) return;
    wakeLoop = true;
    if (window.LocalSTT && LocalSTT.enabled()) {
      let flux = null; const ferme = () => { flux && flux.getTracks().forEach(t => t.stop()); flux = null; };      // un seul micro ouvert, au lieu d'un clignotement à chaque phrase
      while (wakeOn && !on && wakeLoop) {
        if (L.enJeu && !L.jeu) { ferme(); await new Promise(r => setTimeout(r, 3000)); continue; }      // réglage « Rester joignable à la voix pendant les jeux »
        try {
          if (!flux || !flux.active) flux = await LocalSTT.micro(); if (!wakeOn || on || !wakeLoop) break;
          const r = LocalSTT.record({ silenceMs: 700, maxMs: 9000, waitMs: 20000, stream: flux }); wakeRec = r; const blob = await r.done; wakeRec = null;
          if (!wakeOn || on || !blob) continue;
          const raw = (await LocalSTT.transcribe(blob)).normalize("NFC"), suite = raw ? await appelee(raw) : null;
          if (suite !== null && await mine(blob)) { wakeLoop = false; ferme(); return onWake(suite); }
        } catch (_) { ferme(); await new Promise(r => setTimeout(r, 1500)); }
      }
      ferme(); wakeLoop = false;
      return;
    }
    if (!SR) return;
    const r = new SR(); wakeRec = r; r.lang = "fr-FR"; r.continuous = true; r.interimResults = true;
    r.onresult = (e) => { for (let i = e.resultIndex; i < e.results.length; i++) { const raw = e.results[i][0].transcript.normalize("NFC"); const m = fold(raw).match(wakeRx()); if (m && e.results[i].isFinal) return onWake(raw.slice(raw.length - m[1].length)); } };
    r.onend = () => { wakeRec = null; wakeLoop = false; if (wakeOn && !on) setTimeout(wakeListen, 400); };
    r.onerror = (e) => { if (e.error === "not-allowed") { wakeOn = false; paintWake(); toast("Autorise le micro pour le réveil à la voix.", "error"); } };
    try { r.start(); } catch (_) {}
  }
  function stopWake() { wakeLoop = false; try { wakeRec && (wakeRec.abort ? wakeRec.abort() : wakeRec.stop()); } catch (_) {} wakeRec = null; }
  function backToWake() { stop(); }
  const wbtn = el("button", "cb-toggle wake-mode"); wbtn.type = "button";
  const wakeLabel = () => { const n = wakeName(); return n[0].toUpperCase() + n.slice(1); };
  const paintWake = () => { wbtn.classList.toggle("on", wakeOn); wbtn.setAttribute("aria-pressed", String(wakeOn)); wbtn.title = wakeOn ? `Réveil à la voix actif : dis « Hey ${wakeLabel()} »` : `Réveil à la voix : dis « Hey ${wakeLabel()} » pour lui parler sans toucher le clavier`; };
  wbtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 9a5.8 5.8 0 0 1 11.6 0c0 4.6-4.7 5.2-4.9 9a3.2 3.2 0 0 1-6.1 1.3"/><path d="M9.6 9.2a2.7 2.7 0 0 1 5.4 0c0 1.8-1.7 2.1-1.7 3.9"/></svg>';
  btn.after(wbtn); paintWake();
  // Un seul réglage, deux endroits : ce bouton et « Mode d'écoute » de la page Compagnon
  const regle = (m) => post("/companion/settings", { key: "listen.mode", value: m }).then(() => configure({ "listen.mode": m }));
  async function prete() {      // Whisper transcrit sur ce PC. Un navigateur classique a aussi sa propre reconnaissance ; la fenêtre de NoctysAI, non.
    if (!window.LocalSTT) return false; if (LocalSTT.enabled()) return true;
    const st = await LocalSTT.status().catch(() => ({})); if (st.installed) { LocalSTT.set({ engine: "whisper" }); return true; }
    if (SR && !(window.chrome && window.chrome.webview)) return true;
    toast("Pour t'écouter, il lui faut Whisper (gratuit, sur ton PC) : page Compagnon, onglet Écoute, « Installer Whisper ».", "error"); return false;
  }
  wbtn.addEventListener("click", async () => { if (!wakeOn && !await prete()) return; await regle(wakeOn ? "off" : "wake"); if (wakeOn) toast(`Dis « Hey ${wakeLabel()} » (ou « Dis ${wakeLabel()} »), avec ta question ou non : elle t'écoute.`, "info"); });
  async function configure(v) {
    const lit = (k, d) => v[k] === undefined ? d : v[k]; L.timeout = +lit("listen.timeout", L.timeout); L.name = String(lit("listen.wake_name", L.name) || "").trim(); L.ptt = String(lit("listen.ptt_key", L.ptt)); L.mine = !!lit("listen.only_me", L.mine); L.learn = lit("listen.learn", L.learn) !== false; L.jeu = lit("game.voice", L.jeu) !== false; if (v.enJeu !== undefined) L.enJeu = !!v.enJeu;
    if (window.LocalSTT && v["listen.sensitivity"]) LocalSTT.prefs().sensitivity = +v["listen.sensitivity"]; if (window.LocalSTT) LocalSTT.prefs().hint = wakeLabel();
    let m = lit("listen.mode", L.mode) || "off"; if (L.mode === null && m === "off" && localStorage.getItem("wakeWord") === "1") { localStorage.removeItem("wakeWord"); return regle("wake"); }      // ancien réglage du bouton 👂
    if (m === L.mode) return paintWake(); L.mode = m; const w = m === "wake" || m === "conversation"; if (w && !await prete()) { L.mode = null; wakeOn = false; return paintWake(); } if (m === "ptt") prete();
    wakeOn = w; paintWake(); if (w) setTimeout(wakeListen, 600); else stopWake();
  }
  // ---------- Appuyer pour parler : maintenir le raccourci, parler, relâcher ----------
  const NOMS = { espace: "Space", space: "Space", "échap": "Escape", echap: "Escape", "entrée": "Enter", entree: "Enter", tab: "Tab" };
  const raccourci = () => { const t = L.ptt.toLowerCase().split("+").map(x => x.trim()).filter(Boolean), m = { ctrl: false, alt: false, maj: false }; let k = ""; t.forEach(x => { if (x === "ctrl") m.ctrl = true; else if (x === "alt") m.alt = true; else if (x === "maj" || x === "shift") m.maj = true; else k = x; }); return { ...m, k }; };
  const touche = (e, k) => e.code === NOMS[k] || e.key.toLowerCase() === k || e.code.toLowerCase() === "key" + k;
  let ptt = null;
  document.addEventListener("keydown", async (e) => {
    if (L.mode !== "ptt" || ptt || e.repeat || !window.LocalSTT) return; const c = raccourci(); if (!c.k || !touche(e, c.k) || e.ctrlKey !== c.ctrl || e.altKey !== c.alt || e.shiftKey !== c.maj) return; e.preventDefault(); if (on) stop();
    try { const p = ptt = LocalSTT.record({ auto: false, maxMs: 60000 }); on = true; fromWake = true; say("Je t'écoute… (relâche pour envoyer)", "listening"); const blob = await p.done; ptt = null; say("Transcription sur ton PC…", "thinking"); const t = await LocalSTT.transcribe(blob); if (!on) return; if (t.length < 2) return stop(); input.value = t; input.dispatchEvent(new Event("input")); waiting = true; say("« " + t + " »", "thinking"); beginStream(); if (typeof send === "function") send(); }
    catch (x) { ptt = null; toast(x.message || "Micro indisponible.", "error"); stop(); }
  }, true);
  document.addEventListener("keyup", (e) => { if (ptt && (touche(e, raccourci().k) || /Control|Alt|Shift/.test(e.key))) ptt.stop(); }, true);
  addEventListener("blur", () => ptt && ptt.stop());
  function start(appel) {
    stopWake(); silentRounds = 0; fromWake = appel === true;
    on = true; btn.classList.add("on"); btn.setAttribute("aria-pressed", "true");
    listen();
  }
  function stop() {
    on = false; waiting = false; btn.classList.remove("on"); btn.setAttribute("aria-pressed", "false");
    Q = []; playing = false; stopBarge(); if (obs) { obs.disconnect(); obs = null; }
    if (wakeOn) setTimeout(wakeListen, 800);   // réveil à la voix : retour en veille
    try { rec && rec.abort(); } catch (_) {}
    try { wrec && wrec.stop(); } catch (_) {}
    rec = null; wrec = null;
    window.Speech && window.Speech.stop();
    status.hidden = true;
  }
  btn.addEventListener("click", () => (on ? stop() : start()));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && on) stop(); });
  window.VoiceMode = { on: () => on, start, stop, wake: (v) => { if (v !== wakeOn) wbtn.click(); }, interrupt, configure, etat: () => ({ ...L, wakeOn, on, fromWake }) };
  document.dispatchEvent(new CustomEvent("voicemode-pret"));
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Conversation", icon: "🎧", label: "Conversation vocale mains libres", run: () => (on ? stop() : start()) },
  ]);
})();
