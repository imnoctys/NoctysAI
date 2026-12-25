// ===================================================================================
// Voix de l'IA : de vraies voix IA (Edge neuronales, Piper hors ligne, ElevenLabs, Google Gemini) ou celles de Windows,
// et le « Studio voix » pour tout essayer sans quitter la page.
// - moteur + voix + réglages propres à chaque moteur (stabilité, style, expressivité, « comment parler »…) ;
// - vitesse, volume, pause, voix anglaise automatique, prononciations personnalisées ;
// - lecture en flux : la phrase suivante est préparée pendant que la précédente est lue ;
// - événements voice-start / voice-chunk / voice-word / voice-end : l'avatar 3D bouge les lèvres au bon moment
//   (minutage exact des mots avec Edge et ElevenLabs, estimé pour les autres) ;
// - si un moteur en ligne ne répond pas (pas d'Internet, quota épuisé), la voix de Windows prend le relais.
// ===================================================================================
(function () {
  const synth = window.speechSynthesis;
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  const KEY = "voiceProfile";
  const DEF = { engine: "edge", voice: "", voiceEn: "", rate: 1, pitch: 1, volume: 1, pause: 120, autoLang: true, readCode: false, readLinks: false,
    readEmoji: false, readLists: true, dict: [["NoctysAI", "Noctis A I"], ["IA", "I A"], ["API", "A P I"], ["VM", "V M"], ["GPU", "G P U"]], preset: "naturelle",
    voices: { edge: "fr-FR-VivienneMultilingualNeural", piper: "", elevenlabs: "", gemini: "Kore", fish: "", cartesia: "", inworld: "", kokoro: "ff_siwis" },
    opts: { edge: { pitch_hz: 0 }, piper: { expressive: 0.667, variation: 0.8, speaker: "" },
      elevenlabs: { model: "eleven_flash_v2_5", stability: 0.5, similarity: 0.75, style: 0 }, fish: { temperature: 0.7 }, gemini: { style_prompt: "", model: "gemini-2.5-flash-preview-tts" },
      cartesia: { model: "sonic-3.6", emotion: "auto" }, inworld: { model: "inworld-tts-2", temperature: 1 }, kokoro: {} } };
  const ENGINE_IDS = ["edge", "piper", "kokoro", "elevenlabs", "gemini", "fish", "cartesia", "inworld"];
  // Bibliothèques en ligne : « Bibliothèque » (recherche sur le site) et « Mes voix »
  const LIBS = { fish: { q: "", name: "Bibliothèque Fish Audio", def: "library" }, elevenlabs: { q: "library", name: "Bibliothèque ElevenLabs", def: "mine" },
    cartesia: { q: "", name: "Bibliothèque Cartesia", def: "library" } };
  // Émotion « auto » (Cartesia) : devinée phrase par phrase
  function guessEmotion(t) {
    const x = (t || "").toLowerCase();
    if (/(désolé|triste|dommage|malheureusement|pardon|hélas)/.test(x)) return "sad";
    if (/(génial|super|bravo|trop bien|incroyable|youpi|parfait)/.test(x) || /!{1,}\s*$/.test(x)) return "excited";
    if (/\?\s*$/.test(x)) return "curious";
    if (/(calme|doucement|respire|tranquille|bonne nuit)/.test(x)) return "calm";
    return "content";
  }
  let V = JSON.parse(JSON.stringify(DEF));
  try {
    const old = JSON.parse(localStorage.getItem("uiPrefs") || "{}");   // reprise des anciens réglages
    if (old.voice) V.voice = old.voice; if (old.voiceRate) V.rate = +old.voiceRate;
    const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
    Object.assign(V, saved);
    V.voices = Object.assign({}, DEF.voices, saved.voices || {});
    V.opts = Object.assign({}, DEF.opts, saved.opts || {});
    Object.keys(DEF.opts).forEach(k => { V.opts[k] = Object.assign({}, DEF.opts[k], (saved.opts || {})[k] || {}); });
  } catch (_) {}
  if (!V.engine || V.engine === "browser") { V.engine = "edge"; try { localStorage.setItem(KEY, JSON.stringify(V)); } catch (_) {} }   // plus de voix de Windows
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(V)); } catch (_) {} };
  const PRESETS = {
    naturelle: { label: "Naturelle", rate: 1, pitch: 1, pause: 120 },
    calme: { label: "Calme", rate: 0.88, pitch: 0.95, pause: 260 },
    energique: { label: "Énergique", rate: 1.15, pitch: 1.1, pause: 60 },
    grave: { label: "Grave", rate: 0.95, pitch: 0.7, pause: 150 },
    conteur: { label: "Conteur", rate: 0.88, pitch: 0.92, pause: 380 },
    rapide: { label: "Lecture rapide", rate: 1.45, pitch: 1, pause: 30 },
  };
  const api = async (method, url, body) => {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || `Erreur ${r.status}`); e.data = j; throw e; }
    return j;
  };
  const say = (m, k) => typeof toast === "function" && toast(m, k || "info");

  // ---------- texte → phrases à lire ----------
  function clean(md) {
    let t = String(md || "").replace(/<suivi>[\s\S]*?(<\/suivi>|$)/g, "").replace(/<think>[\s\S]*?<\/think>/g, "");
    t = V.readCode ? t.replace(/```\w*\n?([\s\S]*?)```/g, " $1 ") : t.replace(/```[\s\S]*?```/g, " (voir le code) ");
    t = t.replace(/`([^`]+)`/g, "$1").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]+)\]\(([^)]*)\)/g, V.readLinks ? "$1 ($2)" : "$1");
    if (!V.readLinks) t = t.replace(/https?:\/\/\S+/g, "lien");
    if (!V.readEmoji) t = t.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}\u{FE0F}]/gu, "");
    t = t.replace(/^\s{0,3}>\s?\[![A-Z]+\]\s*$/gm, "").replace(/^\s*\|?\s*:?-{2,}.*$/gm, "");
    t = V.readLists ? t.replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, ". ") : t;
    t = t.replace(/[#*_~>|]+/g, " ");
    (V.dict || []).forEach(([a, b]) => { if (a) t = t.replace(new RegExp("\\b" + a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "g"), b); });
    return t.replace(/\s+/g, " ").trim();
  }
  const looksEnglish = (s) => { const w = s.toLowerCase().match(/[a-zà-ÿ']+/g) || []; if (w.length < 4) return false;
    const en = w.filter(x => /^(the|and|is|are|you|of|to|in|that|it|with|for|this|what|how|your|was|be|have|not|on)$/.test(x)).length;
    const fr = w.filter(x => /^(le|la|les|et|est|des|un|une|du|que|qui|pour|dans|pas|ce|il|elle|vous|tu|je|sur|avec)$/.test(x)).length;
    return en >= 2 && en > fr * 1.5; };
  function voices() { return synth ? synth.getVoices() : []; }
  function pick(name, lang) {
    const all = voices();
    return all.find(v => v.name === name) || all.find(v => v.lang.toLowerCase().startsWith(lang) && /natural|neural|online/i.test(v.name))
      || all.find(v => v.lang.toLowerCase().startsWith(lang)) || null;
  }
  function chunksOf(text, max) {
    const parts = clean(text).match(/[^.!?…:;]+[.!?…:;]*\s*/g) || [];
    const out = [];
    parts.forEach(p => { const last = out[out.length - 1]; if (last && (last + p).length < max) out[out.length - 1] = last + p; else out.push(p); });
    return out.map(s => s.trim()).filter(Boolean);
  }

  // ---------- lecture ----------
  let speakingBtn = null, session = 0, audio = null, raf = 0, fellBack = false;
  const emit = (n, d) => window.dispatchEvent(new CustomEvent(n, { detail: d }));
  function stop() {
    session++;
    if (synth) synth.cancel();
    if (audio) { try { audio.pause(); } catch (_) {} audio = null; }
    cancelAnimationFrame(raf);
    if (speakingBtn) { speakingBtn.classList.remove("speaking"); speakingBtn.dataset.tip = "Lire à voix haute"; speakingBtn = null; }
    emit("voice-end", {});
  }
  function finish(btn, onDone) {
    if (speakingBtn === btn) { btn && btn.classList.remove("speaking"); speakingBtn = null; }
    emit("voice-end", {}); onDone && onDone();
  }
  // « Les émotions changent sa voix » (page Compagnon) : un peu plus vive ou plus lente, plus haute ou plus grave. [débit, hauteur en Hz]
  const TON = { joie: [0.05, 8], tristesse: [-0.1, -8], colere: [0.04, -6], peur: [0.06, 6], surprise: [0.06, 14], tendresse: [-0.06, 2], fierte: [-0.02, -2], gene: [-0.05, 4], ennui: [-0.1, -6], curiosite: [0.02, 6] };
  let emo = null, ressent = true;
  window.addEventListener("agent-ui", (e) => { const m = e.detail || {}; if (m.emotion && m.emotion.dominant) emo = m.emotion; });
  function colore(P) {
    const t = ressent && emo && TON[emo.dominant]; if (!t) return P; const k = Math.max(0, Math.min(1, +emo.intensity || 0.5)), o = Object.assign({}, P.opts);
    if (P.engine === "edge") o.edge = Object.assign({}, o.edge, { pitch_hz: (+(o.edge || {}).pitch_hz || 0) + Math.round(t[1] * k) }); return Object.assign(P, { rate: (+P.rate || 1) * (1 + t[0] * k), opts: o });
  }
  function speak(text, btn, onDone, override) {
    stop();
    const P = Object.assign({}, V, override || {});
    if (override && override.voices) P.voices = Object.assign({}, V.voices, override.voices);
    if (override && override.opts) P.opts = Object.assign({}, V.opts, override.opts);
    if (!P.engine || P.engine === "browser") P.engine = "edge";
    // si la voix choisie est indisponible (quota, clé, Internet), relais par une voix neuronale gratuite, jamais Windows
    if (fellBack && P.engine !== "edge") P.engine = "edge";
    return speakNeural(text, btn, onDone, override ? P : colore(P));
  }
  function speakBrowser(text, btn, onDone, P) {
    if (!synth) { say("La lecture vocale n'est pas disponible dans ce navigateur.", "error"); onDone && onDone(); return; }
    const my = ++session;
    const chunks = chunksOf(text, 200);
    if (!chunks.length) { onDone && onDone(); return; }
    if (btn) { speakingBtn = btn; btn.classList.add("speaking"); btn.dataset.tip = "Arrêter la lecture"; }
    const vFr = pick(P.voice, "fr"), vEn = pick(P.voiceEn, "en");
    emit("voice-start", { text: chunks.join(" ") });
    let i = 0;
    const next = () => {
      if (my !== session) return;
      if (i >= chunks.length) return finish(btn, onDone);
      const c = chunks[i++];
      const u = new SpeechSynthesisUtterance(c);
      const v = P.autoLang && looksEnglish(c) && vEn ? vEn : vFr;
      if (v) u.voice = v;
      u.lang = v ? v.lang : "fr-FR";
      u.rate = Math.max(0.1, Math.min(4, +P.rate || 1)); u.pitch = Math.max(0, Math.min(2, +P.pitch || 1)); u.volume = Math.max(0, Math.min(1, +P.volume));
      let gotBoundary = false;
      u.onstart = () => emit("voice-chunk", { text: c, rate: u.rate });
      u.onboundary = (e) => { if (e.name && e.name !== "word") return; gotBoundary = true;
        const rest = c.slice(e.charIndex); const word = (rest.match(/^[^\s]+/) || [""])[0];
        emit("voice-word", { word, rate: u.rate, charIndex: e.charIndex }); };
      u.onend = () => { if (!gotBoundary) emit("voice-word", { word: "", rate: u.rate, end: true }); setTimeout(next, P.pause || 0); };
      u.onerror = () => setTimeout(next, 0);
      synth.speak(u);
    };
    next();
  }
  // Voix IA : chaque phrase est demandée au serveur ; la suivante est préparée pendant la lecture.
  function synthOne(P, text) {
    const engine = P.engine;
    const opts = Object.assign({ rate: P.rate, volume: 1, auto_lang: P.autoLang !== false, ctx: P._ctx || "" }, P.opts[engine] || {});
    if (engine === "cartesia" && (!opts.emotion || opts.emotion === "auto")) opts.emotion = guessEmotion(text);
    return api("POST", "/tts/speak", { engine, voice: P.voices[engine] || "", text, opts });
  }
  function speakNeural(text, btn, onDone, P) {
    const my = ++session;
    P._ctx = clean(text).slice(0, 300);
    const chunks = chunksOf(text, P.engine === "gemini" || P.engine === "elevenlabs" ? 420 : 240);
    if (!chunks.length) { onDone && onDone(); return; }
    if (btn) { speakingBtn = btn; btn.classList.add("speaking"); btn.dataset.tip = "Arrêter la lecture"; }
    emit("voice-start", { text: chunks.join(" "), engine: P.engine });
    const pending = new Map();
    const get = (i) => { if (i < chunks.length && !pending.has(i)) pending.set(i, synthOne(P, chunks[i])); return pending.get(i); };
    let i = 0;
    const next = async () => {
      if (my !== session) return;
      if (i >= chunks.length) return finish(btn, onDone);
      const idx = i++;
      let res;
      try { res = await get(idx); get(idx + 1); }
      catch (e) {
        if (my !== session) return;
        const d = (e && e.data) || {};
        if (d.quota || /quota|limite|crédit|clé|joindre|Internet|install/i.test(e.message || "")) fellBack = true;
        if (P.engine !== "edge") {
          // moteur sans clé : on repasse durablement sur la voix gratuite (plus de message à chaque réponse)
          if (/clé|key|token/i.test(e.message || "") && V.engine === P.engine) {
            const was = P.engine; V.engine = "edge"; try { localStorage.setItem(KEY, JSON.stringify(V)); } catch (_) {}
            say(`${was} n'a pas de clé : je passe sur la voix neuronale gratuite (Edge). Ajoute ta clé dans le Studio voix pour y revenir.`, "info");
          } else say((e.message || "Voix indisponible") + " Une voix neuronale gratuite prend le relais.", "error");
          return speakNeural(chunks.slice(idx).join(" "), btn, onDone, Object.assign({}, P, { engine: "edge" }));
        }
        // hors ligne : une voix qui tourne sur ce PC prend le relais si elle est prête
        const local = !P._local && ((engines.find(x => x.id === "kokoro" && x.ready) && "kokoro") || (P.voices.piper && engines.find(x => x.id === "piper" && x.ready) && "piper"));
        if (local) {
          say("Pas d'Internet pour la voix : une voix installée sur ce PC prend le relais.", "info");
          return speakNeural(chunks.slice(idx).join(" "), btn, onDone, Object.assign({}, P, { engine: local, _local: true }));
        }
        say((e.message || "Voix indisponible") + " Vérifie ta connexion, ou installe une voix hors ligne (Kokoro ou Piper) dans le Studio voix.", "error");
        return finish(btn, onDone);
      }
      if (my !== session) return;
      playChunk(res, chunks[idx], P, my, () => setTimeout(next, P.pause || 0));
    };
    next();
  }
  function playChunk(res, text, P, my, done) {
    const bin = Uint8Array.from(atob(res.audio), c => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bin], { type: res.mime || "audio/mpeg" }));
    const a = new Audio(url);
    audio = a;
    a.volume = Math.max(0, Math.min(1, +P.volume));
    if (P.engine === "gemini") { a.preservesPitch = true; a.playbackRate = Math.max(0.5, Math.min(2, +P.rate || 1)); }
    let words = (res.words || []).filter(w => w.w);
    const rate = +P.rate || 1;
    a.addEventListener("loadedmetadata", () => {
      if (!words.length && isFinite(a.duration)) {   // pas de minutage fourni : on répartit les mots selon leur longueur
        const ws = text.split(/\s+/).filter(Boolean);
        const total = ws.reduce((s, w) => s + w.length + 1, 0) || 1;
        let t = 0; const span = a.duration * 0.96;
        words = ws.map(w => { const d = span * (w.length + 1) / total; const o = { t, d, w }; t += d; return o; });
      }
    });
    let wi = 0;
    const tick = () => {
      if (my !== session || audio !== a) return;
      const now = a.currentTime;
      while (wi < words.length && words[wi].t <= now) { emit("voice-word", { word: words[wi].w, rate, t: words[wi].t, d: words[wi].d }); wi++; }
      raf = requestAnimationFrame(tick);
    };
    a.addEventListener("play", () => { emit("voice-chunk", { text, rate }); tick(); });
    const end = () => { cancelAnimationFrame(raf); URL.revokeObjectURL(url); emit("voice-word", { word: "", rate, end: true }); if (my === session) done(); };
    a.addEventListener("ended", end);
    a.addEventListener("error", end);
    a.play().catch(() => { say("Le navigateur a bloqué le son : clique une fois dans la page puis réessaie.", "error"); end(); });
  }
  window.Speech = {
    toggle(text, btn) { if (btn && btn.classList.contains("speaking")) stop(); else speak(text, btn); },
    speak, stop, clean,
    voices: () => voices().filter(v => /^fr/i.test(v.lang)),
    speaking: () => !!((synth && synth.speaking) || (audio && !audio.paused)),
    profile: () => V,
    ressens(e, actif) { if (e && e.dominant) emo = e; if (actif !== undefined) ressent = !!actif; return { emo, ressent }; },
    // L'IA change sa voix (outil voice_set) ou un autre module règle la voix
    set(p) {
      p = p || {};
      const eng = ENGINE_IDS.includes(p.engine) ? p.engine : (p.voice && /Neural$/.test(p.voice) ? "edge" : V.engine);
      V.engine = eng; fellBack = false;
      if (p.voice) V.voices[eng] = p.voice;
      if (p.style) { V.opts.gemini = Object.assign({}, V.opts.gemini, { style_prompt: p.style }); }
      save();
      if (root && root.classList.contains("visible")) { renderEngines(); renderEngineBox(); loadVoices(); }
      return V;
    },
  };
  const prevExtraV = window.handleExtraEvent;
  window.handleExtraEvent = function (msg) {
    if (msg && msg.type === "voice_set" && msg.payload) {
      window.Speech.set(msg.payload);
      typeof toast === "function" && toast("Nouvelle voix : " + (msg.payload.voice || msg.payload.engine || msg.payload.style), "success");
      setTimeout(() => speak("Voilà, c'est ma nouvelle voix. Elle te plaît ?"), 300);
      return true;
    }
    return prevExtraV ? prevExtraV(msg) : false;
  };

  // ======================= Studio voix =======================
  let root = null, engines = [], list = [], quota = null, filter = { q: "", lang: "fr", gender: "" }, loading = false;
  // état des moteurs connu dès le démarrage (pour le relais hors ligne), sans ouvrir le Studio
  setTimeout(() => { api("GET", "/tts/engines").then(r => { if (!engines.length) engines = (r.engines || []).filter(e => e.id !== "browser"); }).catch(() => {}); }, 3000);
  const ENG_ICON = { edge: "🌐", piper: "💻", kokoro: "🎐", elevenlabs: "✨", gemini: "◆", fish: "🐟", cartesia: "⚡", inworld: "🎭" };
  const ENG_LOGO = { elevenlabs: "lobe:elevenlabs|fav:elevenlabs.io", gemini: "lobe:gemini-color|si:googlegemini", fish: "lobe:fishaudio|fav:fish.audio", edge: "lobe:microsoft-color|fav:microsoft.com",
    cartesia: "fav:cartesia.ai", inworld: "fav:inworld.ai", kokoro: "lobe:huggingface-color|fav:huggingface.co" };
  const SAMPLES = [["Accueil", "Bonjour ! Je suis NoctysAI, ton assistante. Qu'est-ce qu'on fait aujourd'hui ?"],
    ["Chiffres", "J'ai trouvé trois résultats. Le premier coûte 129 euros, le deuxième est en rupture de stock."],
    ["Alerte", "Attention : cette commande va supprimer des fichiers. Tu es sûr de vouloir continuer ?"],
    ["Histoire", "Il était une fois, dans une ville où il ne faisait jamais nuit, une petite intelligence qui rêvait d'étoiles."],
    ["Émotion", "Non… c'est vrai ? Tu as réussi ? C'est génial, je suis tellement contente pour toi !"],
    ["Anglais", "The quick brown fox jumps over the lazy dog. Et maintenant, je repasse en français."]];
  const STYLES = ["Dis-le joyeusement", "Dis-le calmement, d'une voix douce", "Chuchote", "Comme une conteuse, avec du suspense",
    "Avec enthousiasme", "Sur un ton sérieux et professionnel", "Avec un léger sourire dans la voix"];

  function build() {
    root = el("div", "arena vs-modal");
    root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Studio voix");
    root.innerHTML = `<div class="ar-box vs-box">
      <header class="ar-head"><div><h2>Studio voix</h2><p>De vraies voix IA : neuronales gratuites, hors ligne, ou des milliers de voix de la communauté (Fish Audio, ElevenLabs), et même ta propre voix clonée.</p></div>
        <button type="button" class="ar-x" aria-label="Fermer">×</button></header>
      <nav class="vs-engines" aria-label="Moteurs de voix"></nav>
      <div class="vs-layout">
        <section class="vs-left">
          <div class="vs-say">
            <label for="vs-text">Fais dire ceci à l'IA</label>
            <textarea id="vs-text" rows="3"></textarea>
            <div class="vs-say-row"><button type="button" class="vs-play">▶ Dire</button><button type="button" class="btn-secondary vs-stop">■ Stop</button>
              <span class="vs-now" aria-live="polite"></span></div>
            <div class="vs-samples"></div>
            <div class="vs-wave" aria-hidden="true"></div>
          </div>
          <div class="vs-engine-box"></div>
          <details class="vs-more vs-stt"><summary>Dictée : ce que tu dis à l'IA</summary><div class="vs-stt-box"></div></details>
          <details class="vs-more"><summary>Ce qui est lu, prononciations</summary>
            <div class="vs-presets"><small>Préréglages de rythme</small><div class="vs-chips"></div></div>
            <div class="vs-opts"></div>
            <div class="vs-dict"><small>Prononciations : comment lire certains mots</small><div class="vs-drows"></div><button type="button" class="btn-ghost-sm vs-dadd">＋ Ajouter un mot</button></div>
          </details>
        </section>
        <section class="vs-right">
          <div class="vs-vhead">
            <input type="search" placeholder="Chercher une voix (nom, accent, style…)" class="vs-filter" aria-label="Chercher une voix">
            <select class="vs-lang" aria-label="Langue"><option value="fr">Français</option><option value="en">Anglais</option><option value="">Toutes les langues</option></select>
            <select class="vs-gender" aria-label="Genre"><option value="">Toutes</option><option value="f">Féminines</option><option value="m">Masculines</option></select>
          </div>
          <div class="vs-voices" aria-live="polite"></div>
        </section>
      </div></div>`;
    document.body.appendChild(root);
    root.querySelector(".ar-x").addEventListener("click", close);
    root.addEventListener("mousedown", (e) => { if (e.target === root) close(); });
    const ta = root.querySelector("#vs-text"); ta.value = SAMPLES[0][1];
    root.querySelector(".vs-play").addEventListener("click", () => { fellBack = false; speak(ta.value || SAMPLES[0][1]); });
    root.querySelector(".vs-stop").addEventListener("click", stop);
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); fellBack = false; speak(ta.value); } });
    const sm = root.querySelector(".vs-samples");
    SAMPLES.forEach(([l, t]) => { const b = el("button", "ar-chip", l); b.type = "button";
      b.addEventListener("click", () => { ta.value = t; fellBack = false; speak(t); }); sm.appendChild(b); });
    root.querySelector(".vs-filter").addEventListener("input", (e) => {
      filter.q = e.target.value.toLowerCase();
      const en = cur();
      // bibliothèques en ligne : la recherche se fait sur le site (des milliers de voix)
      if ((LIBS[en.id] && scope[en.id] === "library") || en.id === "inworld") { clearTimeout(qTimer); qTimer = setTimeout(loadVoices, 450); }
      else renderVoices();
    });
    root.querySelector(".vs-lang").addEventListener("change", (e) => { filter.lang = e.target.value; renderVoices(); });
    root.querySelector(".vs-gender").addEventListener("change", (e) => { filter.gender = e.target.value; renderVoices(); });
    root.querySelector(".vs-dadd").addEventListener("click", () => { V.dict.push(["", ""]); save(); renderDict(); });
    const wave = root.querySelector(".vs-wave"); for (let i = 0; i < 40; i++) wave.appendChild(el("i"));
    const now = root.querySelector(".vs-now");
    window.addEventListener("voice-start", (e) => { wave.classList.add("on"); now.textContent = (e.detail && e.detail.engine) ? "Génération…" : ""; });
    window.addEventListener("voice-chunk", () => { now.textContent = "Lecture"; });
    window.addEventListener("voice-end", () => { wave.classList.remove("on"); now.textContent = ""; [...wave.children].forEach(b => b.style.setProperty("--h", ".12")); });
    window.addEventListener("voice-word", (e) => { [...wave.children].forEach(b => b.style.setProperty("--h", (0.2 + Math.random() * (e.detail.word ? 0.8 : 0.3)).toFixed(2))); });
  }

  // ---------- moteurs ----------
  async function loadEngines() {
    try { engines = ((await api("GET", "/tts/engines")).engines || []).filter(e => e.id !== "browser"); } catch (_) { engines = [{ id: "edge", name: "Voix neuronales Edge", ready: true, where: "En ligne", price: "Gratuit", desc: "" }]; }
    renderEngines();
  }
  function renderEngines() {
    const nav = root.querySelector(".vs-engines"); nav.innerHTML = "";
    engines.forEach(e => {
      const b = el("button", "vs-eng" + (V.engine === e.id ? " on" : "")); b.type = "button";
      b.setAttribute("aria-pressed", V.engine === e.id ? "true" : "false");
      const st = e.ready ? (V.engine === e.id ? "Utilisé" : "Prêt") : (e.key ? "Clé gratuite à ajouter" : "À installer");
      b.innerHTML = `<span class="vs-eng-ic" aria-hidden="true">${ENG_ICON[e.id] || "🔊"}</span><span class="vs-eng-tx"><b></b><small></small></span><span class="vs-eng-st ${e.ready ? "ok" : ""}"></span>`;
      if (ENG_LOGO[e.id] && window.Logo) { const ic = b.querySelector(".vs-eng-ic"); const em = el("span", "vs-eng-em", ic.textContent); ic.textContent = ""; ic.append(em, window.Logo.tile(ENG_LOGO[e.id], e.name, 26)); }
      b.querySelector("b").textContent = e.name; b.querySelector("small").textContent = `${e.where} · ${e.price}`; b.querySelector(".vs-eng-st").textContent = st;
      b.addEventListener("click", () => { V.engine = e.id; fellBack = false; save(); renderEngines(); renderEngineBox(); loadVoices(); });
      nav.appendChild(b);
    });
  }
  const cur = () => engines.find(e => e.id === V.engine) || engines[0] || { id: "edge", ready: true };
  function slider(label, get, set, min, max, step, fmt, hint) {
    const w = el("label", "vs-sl"); const top = el("span"); const v = el("b", "", fmt(get())); top.append(label, v);
    const i = el("input"); i.type = "range"; i.min = min; i.max = max; i.step = step; i.value = get();
    i.addEventListener("input", () => { set(+i.value); v.textContent = fmt(+i.value); save(); });
    i.addEventListener("change", () => { fellBack = false; speak(root.querySelector("#vs-text").value.split(/(?<=[.!?])\s/)[0] || SAMPLES[0][1]); });
    w.append(top, i); if (hint) w.append(el("small", "vs-hint", hint)); return w;
  }
  function keyBox(e) {
    const box = el("div", "vs-key");
    box.innerHTML = `<label><span></span><input type="password" autocomplete="off" spellcheck="false"></label><div class="vs-key-row"><button type="button" class="vs-key-save">Enregistrer</button><a target="_blank" rel="noopener">Créer une clé gratuite</a></div><p class="vs-key-msg" role="status"></p>`;
    box.querySelector("span").textContent = e.has_key ? `Clé ${e.name} enregistrée (chiffrée sur ce PC). Pour la changer :` : `Colle ta clé ${e.name} :`;
    box.querySelector("input").placeholder = e.has_key ? "••••••••••••" : ({ gemini: "AIza…", cartesia: "sk_car_…", inworld: "clé Base64 du portail Inworld" }[e.id] || "sk_…");
    box.querySelector("a").href = e.key_url;
    box.querySelector(".vs-key-save").addEventListener("click", async () => {
      const msg = box.querySelector(".vs-key-msg"); msg.textContent = "Vérification…";
      try { await api("POST", "/tts/key", { engine: e.id, key: box.querySelector("input").value }); msg.textContent = "Clé enregistrée."; await loadEngines(); renderEngineBox(); loadVoices(); }
      catch (x) { msg.textContent = x.message; }
    });
    return box;
  }
  function renderEngineBox() {
    const box = root.querySelector(".vs-engine-box"); box.innerHTML = "";
    const e = cur();
    const head = el("div", "vs-eb-head"); head.append(el("b", "", e.name || "Voix"), el("p", "", e.desc || ""));
    box.appendChild(head);
    if (!e.ready && e.pip) {
      const ins = el("div", "vs-install");
      const b = el("button", "", `Installer ${e.name}`); b.type = "button";
      const p = el("small", "", e.id === "piper" ? "Environ 1 minute (≈ 60 Mo). Ensuite chaque voix se télécharge en un clic."
        : e.id === "kokoro" ? "Modèle de 340 Mo téléchargé une fois (2 à 5 minutes), puis tout marche sans Internet." : "Quelques secondes. Rien d'autre à faire.");
      b.addEventListener("click", async () => {
        b.disabled = true; b.textContent = "Installation…";
        // progression du téléchargement (Kokoro : modèle de 340 Mo)
        const poll = setInterval(async () => { try { const r = await api("GET", "/tts/engines"); const me = (r.engines || []).find(x => x.id === e.id); if (me && me.installing) b.textContent = "Installation… " + (me.installing === "en cours" ? "" : me.installing); } catch (_) {} }, 1500);
        try { const r = await api("POST", "/tts/install", { engine: e.id }); say(r.msg, r.ok ? "success" : "error"); }
        catch (x) { say(x.message, "error"); }
        clearInterval(poll);
        await loadEngines(); renderEngineBox(); loadVoices();
      });
      ins.append(b, p); box.appendChild(ins);
    }
    if (e.key) box.appendChild(keyBox(e));
    const sl = el("div", "vs-sliders");
    sl.append(slider("Vitesse", () => V.rate, x => { V.rate = x; V.preset = ""; }, 0.5, 2, 0.05, x => "×" + (+x).toFixed(2)),
      slider("Volume", () => V.volume, x => { V.volume = x; }, 0, 1, 0.05, x => Math.round(x * 100) + " %"),
      slider("Pause entre les phrases", () => V.pause, x => { V.pause = x; }, 0, 800, 10, x => x + " ms"));
    const o = V.opts[e.id] || {};
    if (e.id === "browser") sl.append(slider("Hauteur", () => V.pitch, x => { V.pitch = x; }, 0, 2, 0.05, x => (+x).toFixed(2)));
    if (e.id === "edge") sl.append(slider("Hauteur", () => o.pitch_hz, x => { o.pitch_hz = x; }, -60, 60, 2, x => (x > 0 ? "+" : "") + x + " Hz"));
    if (e.id === "piper") {
      sl.append(slider("Expressivité", () => o.expressive, x => { o.expressive = x; }, 0, 1.2, 0.02, x => Math.round(x * 100) + " %", "Plus haut : plus vivant, plus bas : plus régulier."),
        slider("Variation du rythme", () => o.variation, x => { o.variation = x; }, 0, 1.2, 0.02, x => Math.round(x * 100) + " %"));
      const v = list.find(x => x.id === V.voices.piper);
      if (v && v.speakers > 1) {
        const w = el("label", "vs-sl"); w.append(el("span", "", `Locuteur (${v.speakers} voix dans ce modèle)`));
        const s = el("select", "vs-select");
        for (let k = 0; k < v.speakers; k++) { const op = el("option", "", (v.speaker_names && v.speaker_names[k]) || `Voix ${k + 1}`); op.value = k; s.appendChild(op); }
        s.value = o.speaker || 0; s.addEventListener("change", () => { o.speaker = s.value; save(); fellBack = false; speak(SAMPLES[0][1]); });
        w.append(s); sl.append(w);
      }
    }
    if (e.id === "elevenlabs") {
      const w = el("label", "vs-sl"); w.append(el("span", "", "Modèle"));
      const s = el("select", "vs-select");
      [["eleven_flash_v2_5", "Flash v2.5 : rapide, 2× moins de crédits"], ["eleven_multilingual_v2", "Multilingual v2 : la plus naturelle"], ["eleven_v3", "v3 : la plus expressive"]]
        .forEach(([id, l]) => { const op = el("option", "", l); op.value = id; s.appendChild(op); });
      s.value = o.model; s.addEventListener("change", () => { o.model = s.value; save(); });
      w.append(s);
      sl.append(w, slider("Stabilité", () => o.stability, x => { o.stability = x; }, 0, 1, 0.05, x => Math.round(x * 100) + " %", "Bas : plus d'émotion. Haut : plus constant."),
        slider("Ressemblance", () => o.similarity, x => { o.similarity = x; }, 0, 1, 0.05, x => Math.round(x * 100) + " %"),
        slider("Exagération du style", () => o.style, x => { o.style = x; }, 0, 1, 0.05, x => Math.round(x * 100) + " %"));
      if (quota && quota.limit) {
        const q = el("div", "vs-quota");
        const left = Math.max(0, quota.limit - quota.used);
        q.innerHTML = `<span></span><i><b style="width:${Math.min(100, quota.used / quota.limit * 100).toFixed(1)}%"></b></i>`;
        q.querySelector("span").textContent = `${left.toLocaleString("fr-FR")} caractères restants ce mois-ci sur ${quota.limit.toLocaleString("fr-FR")}`;
        box.appendChild(q);
      }
    }
    const pickRow = (label, items, get, set2) => {
      const w = el("label", "vs-sl"); w.append(el("span", "", label));
      const s2 = el("select", "vs-select");
      items.forEach(([id, l]) => { const op = el("option", "", l); op.value = id; s2.appendChild(op); });
      s2.value = get(); s2.addEventListener("change", () => { set2(s2.value); save(); fellBack = false; speak(root.querySelector("#vs-text").value.split(/(?<=[.!?])\s/)[0] || SAMPLES[0][1]); });
      w.append(s2); return w;
    };
    if (e.id === "cartesia") {
      sl.append(pickRow("Modèle", [["sonic-3.6", "Sonic 3.6 : la plus naturelle"], ["sonic-3.5", "Sonic 3.5"], ["sonic-3", "Sonic 3 : stable"]], () => o.model, x => { o.model = x; }),
        pickRow("Émotion", [["auto", "Automatique (selon la phrase)"], ["neutral", "Neutre"], ["content", "Contente"], ["happy", "Joyeuse"], ["excited", "Enthousiaste"],
          ["calm", "Calme"], ["curious", "Curieuse"], ["sad", "Triste"], ["angry", "En colère"]], () => o.emotion || "auto", x => { o.emotion = x; }));
    }
    if (e.id === "inworld") {
      sl.append(pickRow("Modèle", [["inworld-tts-2", "TTS 2 : la plus expressive"], ["inworld-tts-1.5-max", "TTS 1.5 Max"], ["inworld-tts-1.5-mini", "TTS 1.5 Mini : rapide"]], () => o.model, x => { o.model = x; }),
        slider("Créativité", () => o.temperature, x => { o.temperature = x; }, 0.3, 1.6, 0.05, x => (+x).toFixed(2), "Pour TTS 1.5 : plus haut = plus varié, plus bas = plus posé."));
    }
    if (e.id === "gemini") {
      const w = el("label", "vs-sl vs-style"); w.append(el("span", "", "Comment parler"));
      const t = el("input", "vs-style-in"); t.placeholder = "ex. Dis-le joyeusement, comme une amie"; t.value = o.style_prompt || "";
      t.addEventListener("input", () => { o.style_prompt = t.value; save(); });
      const chips = el("div", "vs-chips");
      STYLES.forEach(st => { const c = el("button", "tg-chip" + (o.style_prompt === st ? " on" : ""), st); c.type = "button";
        c.addEventListener("click", () => { o.style_prompt = o.style_prompt === st ? "" : st; t.value = o.style_prompt; save(); renderEngineBox(); fellBack = false; speak(root.querySelector("#vs-text").value); }); chips.appendChild(c); });
      w.append(t, chips); sl.append(w);
    }
    box.appendChild(sl);
  }

  // ---------- voix ----------
  async function loadVoices() {
    const e = cur(); const box = root.querySelector(".vs-voices");
    quota = null;
    if (!e.ready) { list = []; box.replaceChildren(el("p", "vs-empty", e.key ? `Ajoute une clé ${e.name} gratuite (à gauche) pour voir et tester ses voix.` : `Installe ${e.name} (à gauche) pour voir ses voix.`)); return; }
    loading = true; box.replaceChildren(el("p", "vs-empty", "Chargement des voix…"));
    const L = LIBS[e.id];
    const lib = L ? (scope[e.id] || L.def) : "";
    const qs = lib === "library" || e.id === "inworld" ? filter.q || "" : "";
    try { const r = await api("GET", `/tts/voices?engine=${e.id}&scope=${lib === "library" ? L.q : lib}&q=${encodeURIComponent(qs)}`); list = r.voices || []; quota = r.quota || null; }
    catch (x) { list = []; box.replaceChildren(el("p", "vs-empty", x.message)); loading = false; return; }
    loading = false;
    if (e.id === "piper" && !V.voices.piper) { const d = list.find(v => v.downloaded && /^fr/.test(v.lang)); if (d) { V.voices.piper = d.id; save(); } }
    renderVoices(); if (e.id === "elevenlabs" || e.id === "piper") renderEngineBox();
  }
  function langOk(l) { if (!filter.lang) return true; return (l || "").toLowerCase().startsWith(filter.lang) || (l === "multi"); }
  const LANG = { "fr-FR": "France", "fr-BE": "Belgique", "fr-CH": "Suisse", "fr-CA": "Canada", "en-US": "États-Unis", "en-GB": "Royaume-Uni", multi: "Multilingue" };
  const scope = { fish: "library", elevenlabs: "mine", cartesia: "library" };
  let qTimer = 0;
  function libBar(e, box) {
    // bibliothèques en ligne : « Bibliothèque » (voix de la communauté, recherche sur le site) / « Mes voix » (clonées ou ajoutées)
    const bar = el("div", "vs-libbar");
    [["library", LIBS[e.id].name], ["mine", "Mes voix"]].forEach(([k, n]) => {
      const b = el("button", "tg-chip" + ((scope[e.id] || "") === k ? " on" : ""), n); b.type = "button";
      b.addEventListener("click", () => { scope[e.id] = k; loadVoices(); }); bar.appendChild(b); });
    if (e.clone) { const c = el("button", "btn-sm vs-clone-btn", "🎙 Cloner ma voix"); c.type = "button"; c.addEventListener("click", () => clonePanel(e)); bar.appendChild(c); }
    box.appendChild(bar);
  }
  // ---- voix favorites (★), tous moteurs confondus : un clic pour revenir à une voix aimée
  let FAVS = []; try { FAVS = JSON.parse(localStorage.getItem("voiceFavs") || "[]"); } catch (_) {}
  const isFav = (e, id) => FAVS.some(f => f.e === e && f.id === id);
  function toggleFav(e, v) {
    if (isFav(e, v.id)) FAVS = FAVS.filter(f => !(f.e === e && f.id === v.id));
    else FAVS.unshift({ e, id: v.id, name: v.name, lang: v.lang || "", gender: v.gender || "", cover: v.cover || "" });
    FAVS = FAVS.slice(0, 24); try { localStorage.setItem("voiceFavs", JSON.stringify(FAVS)); } catch (_) {}
  }
  const engIcon = (id, sz) => { const w = el("span", "vs-fav-em", ENG_ICON[id] || "🔊");
    if (ENG_LOGO[id] && window.Logo) { try { const t = window.Logo.tile(ENG_LOGO[id], id, sz); const x = el("span"); x.append(w, t); return x; } catch (_) {} } return w; };
  function favBar(box) {
    if (!FAVS.length) return;
    const bar = el("div", "vs-favs"); bar.appendChild(el("small", "", "★ Tes favorites"));
    FAVS.forEach(f => {
      const on = V.engine === f.e && V.voices[f.e] === f.id;
      const c = el("button", "vs-fav" + (on ? " on" : "")); c.type = "button";
      const en = engines.find(x => x.id === f.e); c.title = `${f.name} — ${en ? en.name : f.e}${en && !en.ready ? " (moteur à configurer)" : ""}`;
      const ic = el("span", "vs-fav-ic"); ic.appendChild(engIcon(f.e, 16)); c.append(ic, el("span", "", f.name));
      c.addEventListener("click", () => { V.engine = f.e; V.voices[f.e] = f.id; fellBack = false; save(); renderEngines(); renderEngineBox(); loadVoices(); speak("C'est noté, je parlerai avec cette voix."); });
      bar.appendChild(c);
    });
    box.appendChild(bar);
  }
  function renderVoices() {
    const box = root.querySelector(".vs-voices"); box.innerHTML = "";
    favBar(box);
    const e = cur();
    const online = !!LIBS[e.id] && e.ready;
    if (online) libBar(e, box);
    const serverQ = (online && scope[e.id] === "library") || e.id === "inworld";
    const items = list.filter(v => (serverQ || langOk(v.lang)) && (!filter.gender || !v.gender || v.gender === filter.gender) &&
      (serverQ || !filter.q || (v.name + " " + (v.tags || []).join(" ") + " " + v.lang + " " + (v.desc || "")).toLowerCase().includes(filter.q)))
      .sort((a, b) => (b.id === V.voices[e.id]) - (a.id === V.voices[e.id]) || (!!b.downloaded - !!a.downloaded) || (/^fr-FR/.test(b.lang) - /^fr-FR/.test(a.lang)) || a.name.localeCompare(b.name));
    if (!items.length) { box.appendChild(el("p", "vs-empty", loading ? "Chargement…" : online && scope[e.id] === "mine" ? (e.clone ? "Aucune voix à toi pour l'instant : « Cloner ma voix » en crée une à partir de ton micro." : "Aucune voix ajoutée : ajoute-en depuis la bibliothèque.") : "Aucune voix ne correspond. Essaie un autre mot (en anglais aussi : anime, narrator, calm…).")); return; }
    box.appendChild(el("p", "vs-count", `${items.length} voix`));
    items.slice(0, 300).forEach(v => {
      const on = V.voices[e.id] === v.id;
      const r = el("div", "vs-voice" + (on ? " on" : ""));
      const av = el("span", "vs-vav " + (v.gender === "f" ? "f" : "m"), (v.name || "?").trim()[0].toUpperCase()); av.setAttribute("aria-hidden", "true");
      if (v.cover) { const im = el("img"); im.src = v.cover; im.alt = ""; im.loading = "lazy"; im.decoding = "async"; im.onerror = () => im.remove(); av.appendChild(im); av.classList.add("has-img"); }
      const tx = el("div", "vs-vtx");
      const meta = [LANG[v.lang] || v.lang, ...(v.tags || []).filter(Boolean)].filter(Boolean).join(" · ");
      tx.append(el("b", "", v.name), el("small", "", meta + (v.size_mb ? ` · ${v.size_mb} Mo` : "") + (v.speakers > 1 ? ` · ${v.speakers} locuteurs` : "")
        + (v.author ? ` · par ${v.author}` : "") + (v.uses ? ` · ${v.uses > 999 ? Math.round(v.uses / 1000) + " k" : v.uses} utilisations` : "")));
      if (v.desc && (online || e.id === "inworld")) tx.appendChild(el("small", "vs-vdesc", v.desc));
      const play = el("button", "btn-ghost-sm vs-try", "▶"); play.type = "button"; play.title = "Écouter cette voix"; play.setAttribute("aria-label", `Écouter ${v.name}`);
      play.addEventListener("click", () => tryVoice(e, v, play));
      const star = el("button", "btn-ghost-sm vs-star" + (isFav(e.id, v.id) ? " on" : ""), isFav(e.id, v.id) ? "★" : "☆"); star.type = "button";
      star.title = isFav(e.id, v.id) ? "Retirer des favorites" : "Ajouter aux favorites"; star.setAttribute("aria-pressed", isFav(e.id, v.id) ? "true" : "false");
      star.addEventListener("click", () => { toggleFav(e.id, v); renderVoices(); });
      r.append(av, tx, star, play);
      if (e.id === "piper" && !v.downloaded) {
        const dl = el("button", "btn-secondary btn-sm", "Télécharger"); dl.type = "button";
        dl.addEventListener("click", async () => {
          dl.disabled = true; dl.textContent = "Téléchargement…";
          try { await api("POST", "/tts/piper/download", { voice: v.id }); v.downloaded = true; V.voices.piper = v.id; save(); say(`Voix « ${v.name} » prête.`, "success"); renderVoices(); renderEngineBox(); fellBack = false; speak(SAMPLES[0][1]); }
          catch (x) { say(x.message, "error"); dl.disabled = false; dl.textContent = "Télécharger"; }
        });
        r.append(dl);
      } else if (v.library && v.owner) {
        // ElevenLabs : une voix de la bibliothèque s'ajoute d'abord à tes voix
        const add = el("button", "btn-secondary btn-sm", "Ajouter"); add.type = "button";
        add.addEventListener("click", async () => {
          add.disabled = true; add.textContent = "Ajout…";
          try { const r = await api("POST", "/tts/eleven/add", { owner: v.owner, voice: v.id, name: v.name }); V.voices.elevenlabs = r.id; V.engine = "elevenlabs"; save(); say(`Voix « ${v.name} » ajoutée et choisie.`, "success"); renderEngines(); speak("C'est noté, je parlerai avec cette voix."); }
          catch (x) { say(x.message, "error"); add.disabled = false; add.textContent = "Ajouter"; }
        });
        r.append(add);
      } else {
        const use = el("button", on ? "btn-sm" : "btn-secondary btn-sm", on ? "Choisie" : "Choisir"); use.type = "button";
        use.addEventListener("click", () => { V.voices[e.id] = v.id; V.engine = e.id; fellBack = false; save(); renderVoices(); renderEngines(); renderEngineBox(); speak("C'est noté, je parlerai avec cette voix."); });
        r.append(use);
      }
      box.appendChild(r);
    });
  }
  // ---- Cloner sa voix (Fish Audio) : enregistrement au micro ou fichier audio
  const CLONE_TEXT = "Bonjour ! Je m'appelle comme je veux, et voici ma voix. J'aime les longues discussions, les histoires bien racontées et les journées ensoleillées. Un, deux, trois : on commence quand tu veux.";
  function clonePanel(e) {
    const box = root.querySelector(".vs-voices");
    box.querySelector(".vs-clone")?.remove();
    const p = el("div", "vs-clone");
    p.innerHTML = `<b>Ta propre voix</b><p class="hint">Lis ce texte à voix haute, dans un endroit calme (au moins 10 secondes, idéalement 20 à 30) :</p>
      <blockquote></blockquote>
      <div class="vs-clone-row"><input type="text" class="vs-clone-name" placeholder="Nom de la voix" value="Ma voix"><button type="button" class="btn-sm vs-rec">● Enregistrer</button>
      <label class="btn-secondary btn-sm vs-file">Fichier audio…<input type="file" accept="audio/*" hidden></label></div>
      <p class="vs-clone-msg" role="status"></p><p class="hint">La voix est créée en privé sur ton compte Fish Audio. Ne clone que ta voix ou celle d'une personne qui est d'accord.</p>`;
    p.querySelector("blockquote").textContent = CLONE_TEXT;
    const msg = p.querySelector(".vs-clone-msg"), rec = p.querySelector(".vs-rec");
    let mr = null, chunks = [], t0 = 0, tick = 0;
    const send = async (blob, name) => {
      msg.textContent = "Création de la voix…";
      try {
        const r = await fetch("/tts/fish/clone", { method: "POST", body: blob, headers: { "X-Agent-UI": "1", "X-Title": encodeURIComponent(p.querySelector(".vs-clone-name").value || "Ma voix"), "X-Filename": encodeURIComponent(name), "X-Text": encodeURIComponent(mr ? CLONE_TEXT : "") } });
        const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status);
        V.voices.fish = j.id; V.engine = "fish"; save(); msg.textContent = "Ta voix est prête et choisie."; say("Ta voix clonée est prête.", "success");
        scope.fish = "mine"; renderEngines(); loadVoices(); speak("Bonjour ! C'est moi, avec ta voix. Ça te plaît ?");
      } catch (x) { msg.textContent = x.message; }
    };
    rec.addEventListener("click", async () => {
      if (mr && mr.state === "recording") { mr.stop(); return; }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        chunks = []; mr = new MediaRecorder(stream);
        mr.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
        mr.onstop = () => { stream.getTracks().forEach(t => t.stop()); clearInterval(tick); rec.textContent = "● Enregistrer"; rec.classList.remove("rec");
          const secs = (Date.now() - t0) / 1000; if (secs < 10) { msg.textContent = `Seulement ${Math.round(secs)} s : il en faut au moins 10.`; return; }
          send(new Blob(chunks, { type: mr.mimeType || "audio/webm" }), "voix.webm"); };
        mr.start(); t0 = Date.now(); rec.classList.add("rec");
        tick = setInterval(() => { const s2 = Math.round((Date.now() - t0) / 1000); rec.textContent = `■ Arrêter (${s2} s)`; if (s2 >= 60) mr.stop(); }, 250);
      } catch (_) { msg.textContent = "Micro inaccessible : autorise-le, ou envoie un fichier audio."; }
    });
    p.querySelector("input[type=file]").addEventListener("change", (ev) => { const f = ev.target.files[0]; if (f) { mr = null; send(f, f.name); } });
    box.prepend(p);
  }
  let sampleAudio = null;
  function tryVoice(e, v, btn) {
    stop(); if (sampleAudio) { sampleAudio.pause(); sampleAudio = null; }
    // Échantillons gratuits quand ils existent (ElevenLabs : ne consomme pas de crédits ; Piper : avant téléchargement)
    if (v.sample && (e.id !== "piper" || !v.downloaded)) {
      sampleAudio = new Audio(v.sample); sampleAudio.volume = V.volume;
      btn.classList.add("speaking"); sampleAudio.addEventListener("ended", () => btn.classList.remove("speaking"));
      sampleAudio.play().catch(() => { btn.classList.remove("speaking"); say("Échantillon indisponible : télécharge la voix pour l'écouter.", "error"); });
      return;
    }
    fellBack = false;
    const t = /^en/.test(v.lang) ? "Hello! This is how I sound. Do you like my voice?" : "Bonjour ! Voici ma voix. Elle te plaît ?";
    speak(t, btn, null, { engine: e.id, voices: { [e.id]: v.id } });
  }
  function renderBrowserVoices(box) {
    const curFr = pick(V.voice, "fr"), curEn = pick(V.voiceEn, "en");
    const items = voices().filter(v => langOk(v.lang.replace("_", "-")) && (!filter.q || (v.name + " " + v.lang).toLowerCase().includes(filter.q)))
      .sort((a, b) => (/^fr/i.test(b.lang) - /^fr/i.test(a.lang)) || (/natural|online|neural/i.test(b.name) - /natural|online|neural/i.test(a.name)) || a.name.localeCompare(b.name));
    if (!items.length) { box.appendChild(el("p", "vs-empty", "Aucune voix trouvée (les voix de Windows arrivent parfois une seconde après l'ouverture).")); return; }
    items.forEach(v => {
      const fr = /^fr/i.test(v.lang);
      const on = (fr && curFr && curFr.name === v.name) || (!fr && curEn && curEn.name === v.name);
      const r = el("div", "vs-voice" + (on ? " on" : ""));
      const av = el("span", "vs-vav", "W"); av.setAttribute("aria-hidden", "true");
      const tx = el("div", "vs-vtx"); tx.append(el("b", "", v.name.replace(/Microsoft |Google |Online \(Natural\) - /g, "")), el("small", "", `${v.lang}${/natural|online|neural/i.test(v.name) ? " · naturelle" : ""}${v.localService ? " · sur ce PC" : " · en ligne"}`));
      const play = el("button", "btn-ghost-sm vs-try", "▶"); play.type = "button"; play.title = "Écouter cette voix";
      play.addEventListener("click", () => { const k = fr ? "voice" : "voiceEn"; speak(fr ? "Bonjour, voici ma voix. Elle te plaît ?" : "Hello, this is how I sound in English.", play, null, { engine: "browser", [k]: v.name, autoLang: true }); });
      const use = el("button", on ? "btn-sm" : "btn-secondary btn-sm", on ? (fr ? "Choisie" : "Voix anglaise") : "Choisir"); use.type = "button";
      use.addEventListener("click", () => { if (fr) V.voice = v.name; else V.voiceEn = v.name; V.engine = "browser"; save(); renderVoices(); renderEngines(); speak(fr ? "C'est noté, je parlerai avec cette voix." : "Got it, I'll use this voice for English."); });
      r.append(av, tx, play, use); box.appendChild(r);
    });
  }

  // ---------- options, préréglages, prononciations ----------
  function paintPresets() {
    const c = root.querySelector(".vs-chips"); c.innerHTML = "";
    Object.entries(PRESETS).forEach(([k, p]) => { const b = el("button", "tg-chip" + (V.preset === k ? " on" : ""), p.label); b.type = "button";
      b.addEventListener("click", () => { Object.assign(V, { rate: p.rate, pitch: p.pitch, pause: p.pause, preset: k }); save(); renderEngineBox(); paintPresets(); fellBack = false; speak(SAMPLES[0][1]); });
      c.appendChild(b); });
  }
  function renderOpts() {
    const box = root.querySelector(".vs-opts"); box.innerHTML = "";
    const sw = (k, label) => { const l = el("label", "vs-opt"); const i = el("input"); i.type = "checkbox"; i.checked = !!V[k];
      i.addEventListener("change", () => { V[k] = i.checked; save(); }); l.append(i, el("span", "", label)); return l; };
    const auto = el("label", "vs-opt"); const ai = el("input"); ai.type = "checkbox";
    try { ai.checked = !!JSON.parse(localStorage.getItem("uiPrefs") || "{}").autoSpeak; } catch (_) {}
    ai.addEventListener("change", () => window.UiPrefs && window.UiPrefs.set("autoSpeak", ai.checked)); auto.append(ai, el("span", "", "Lire chaque réponse automatiquement"));
    box.append(auto, sw("readLists", "Marquer une pause à chaque point de liste"),
      sw("readCode", "Lire le code"), sw("readLinks", "Lire les adresses des liens"), sw("readEmoji", "Lire les émojis"));
  }
  function renderDict() {
    const box = root.querySelector(".vs-drows"); box.innerHTML = "";
    V.dict.forEach((pair, i) => {
      const r = el("div", "vs-drow");
      const a = el("input"); a.placeholder = "mot écrit"; a.value = pair[0]; a.setAttribute("aria-label", "Mot écrit");
      const b = el("input"); b.placeholder = "se lit comme"; b.value = pair[1]; b.setAttribute("aria-label", "Se lit comme");
      const t = el("button", "btn-ghost-sm", "▶"); t.type = "button"; t.title = "Écouter";
      const x = el("button", "btn-ghost-sm", "×"); x.type = "button"; x.title = "Retirer";
      const upd = () => { V.dict[i] = [a.value, b.value]; save(); };
      a.addEventListener("input", upd); b.addEventListener("input", upd);
      t.addEventListener("click", () => speak(a.value || b.value));
      x.addEventListener("click", () => { V.dict.splice(i, 1); save(); renderDict(); });
      r.append(a, b, t, x); box.appendChild(r);
    });
  }
  async function open(text, engine) {
    if (!root) build();
    root.classList.add("visible");
    if (text) root.querySelector("#vs-text").value = text;
    if (engine) { V.engine = engine; save(); }
    paintPresets(); renderOpts(); renderDict(); renderStt();
    await loadEngines(); renderEngineBox(); loadVoices();
    if (synth && !voices().length) synth.addEventListener?.("voiceschanged", () => V.engine === "browser" && renderVoices(), { once: true });
  }
  async function renderStt() {
    const box = root.querySelector(".vs-stt-box"); if (!box || !window.LocalSTT) return;
    const P = LocalSTT.prefs();
    let st = {}; try { st = await LocalSTT.status(); } catch (_) {}
    box.innerHTML = "";
    const row = el("div", "vs-chips");
    [["browser", "Navigateur (en ligne)"], ["whisper", "Whisper (sur ce PC, hors ligne)"]].forEach(([k, l]) => {
      const b = el("button", "tg-chip" + (P.engine === k ? " on" : ""), l); b.type = "button";
      b.addEventListener("click", () => { LocalSTT.set({ engine: k }); renderStt(); }); row.appendChild(b);
    });
    box.appendChild(row);
    if (P.engine !== "whisper") { box.appendChild(el("p", "vs-hint", "La reconnaissance du navigateur passe par Internet. Whisper transcrit sur ta carte graphique, sans rien envoyer.")); return; }
    if (!st.installed) {
      const ins = el("div", "vs-install"); const b = el("button", "", "Installer Whisper"); b.type = "button";
      b.addEventListener("click", async () => { b.disabled = true; b.textContent = "Installation… (1 à 3 min)"; const r = await LocalSTT.install().catch(() => ({ ok: false, msg: "Serveur injoignable." })); say(r.msg, r.ok ? "success" : "error"); renderStt(); });
      ins.append(b, el("small", "", "Gratuit et open source (faster-whisper). Le modèle se télécharge au premier usage.")); box.appendChild(ins); return;
    }
    box.appendChild(el("p", "vs-hint", st.gpu ? "✓ Prêt, sur ta carte graphique." : "✓ Prêt, sur le processeur (carte graphique non détectée par Whisper)."));
    const w = el("label", "vs-sl"); w.append(el("span", "", "Modèle"));
    const s = el("select", "vs-select");
    s.appendChild(new Option("Automatique (Turbo sur carte graphique, Petit sinon)", ""));
    (st.models || []).forEach(m => s.appendChild(new Option(m.desc, m.id)));
    s.value = P.model || ""; s.addEventListener("change", () => LocalSTT.set({ model: s.value }));
    w.appendChild(s); box.appendChild(w);
    const test = el("button", "btn-secondary btn-sm", "🎙 Tester : parle quelques secondes"); test.type = "button";
    const out = el("p", "vs-hint");
    test.addEventListener("click", async () => {
      test.disabled = true; out.textContent = "J'écoute…";
      try { const r = LocalSTT.record({ silenceMs: 1200 }); const blob = await r.done; out.textContent = "Transcription…"; const t0 = performance.now();
        const t = await LocalSTT.transcribe(blob); out.textContent = t ? `« ${t} » (${((performance.now() - t0) / 1000).toFixed(1)} s)` : "Je n'ai rien entendu."; }
      catch (e) { out.textContent = e.message; } finally { test.disabled = false; }
    });
    box.append(test, out);
  }
  function close() { root && root.classList.remove("visible"); stop(); if (sampleAudio) { sampleAudio.pause(); sampleAudio = null; } }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && root && root.classList.contains("visible")) close(); });
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Voix", icon: "🔊", label: "Studio voix : choisir et tester une vraie voix IA", run: () => open() },
    { group: "Voix", icon: "■", label: "Arrêter la voix", run: stop },
  ]);
  window.VoiceStudio = { open, close, current: () => ({ engine: V.engine, voice: V.voices[V.engine] || "" }),
    setVoice(engine, voice) { if (!ENGINE_IDS.includes(engine)) return; V.engine = engine; if (voice) V.voices[engine] = voice; fellBack = false; save(); } };
})();
