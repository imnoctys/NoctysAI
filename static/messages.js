// ===================================================================================
// Messages : modifier un message déjà envoyé (et repartir de là), copier, heure d'envoi,
// lecture à voix haute des réponses (voix françaises de Windows, rien ne sort du PC).
// ===================================================================================
(function () {
  const chatEl = document.getElementById("chat");
  if (!chatEl) return;
  const ICON = {
    edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M14 6l4 4"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z"/>',
  };
  const svg = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const prefs = () => (window.UiPrefs ? window.UiPrefs.all() : {});

  function fmtTime(ts) {
    const d = new Date(+ts);
    if (isNaN(d)) return "";
    const now = new Date();
    const hm = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    if (d.toDateString() === now.toDateString()) return hm;
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return "hier " + hm;
    return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) + " " + hm;
  }

  // ---------- Lecture à voix haute ----------
  const synth = window.speechSynthesis;
  let speakingBtn = null;
  function plain(md) {
    return String(md || "")
      .replace(/```[\s\S]*?```/g, " (bloc de code) ")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/https?:\/\/\S+/g, "lien")
      .replace(/^\s{0,3}>\s?\[![A-Z]+\]\s*$/gm, "")
      .replace(/^\s*\|?\s*:?-{2,}.*$/gm, "")
      .replace(/[#*_~>|]+/g, " ")
      .replace(/\s+/g, " ").trim();
  }
  function pickVoice() {
    const all = synth ? synth.getVoices() : [];
    const want = prefs().voice;
    return all.find(v => v.name === want) || all.find(v => /^fr/i.test(v.lang) && /natural|neural|online/i.test(v.name))
      || all.find(v => /^fr-FR/i.test(v.lang)) || all.find(v => /^fr/i.test(v.lang)) || null;
  }
  function stop() {
    if (synth) synth.cancel();
    if (speakingBtn) { speakingBtn.classList.remove("speaking"); speakingBtn.dataset.tip = "Lire à voix haute"; speakingBtn = null; }
  }
  function speak(text, btn, onDone) {
    if (!synth) { if (typeof toast === "function") toast("La lecture vocale n'est pas disponible dans ce navigateur.", "error"); return; }
    stop();
    // Phrases courtes une par une : les longues lectures s'arrêtent net sinon (bogue connu de Chrome)
    const parts = plain(text).match(/[^.!?…:;]+[.!?…:;]*\s*/g) || [];
    const chunks = [];
    parts.forEach(p => { const last = chunks[chunks.length - 1]; if (last && (last + p).length < 220) chunks[chunks.length - 1] = last + p; else chunks.push(p); });
    if (!chunks.length) { if (onDone) onDone(); return; }
    const voice = pickVoice();
    const rate = +(prefs().voiceRate || 1);
    if (btn) { speakingBtn = btn; btn.classList.add("speaking"); btn.dataset.tip = "Arrêter la lecture"; }
    chunks.forEach((c, i) => {
      const u = new SpeechSynthesisUtterance(c);
      if (voice) u.voice = voice;
      u.lang = voice ? voice.lang : "fr-FR";
      u.rate = rate;
      if (i === chunks.length - 1) {
        u.onend = () => { if (speakingBtn === btn) stop(); if (onDone) onDone(); };
        u.onerror = () => { if (onDone) onDone(); };
      }
      synth.speak(u);
    });
  }
  window.Speech = {
    toggle(text, btn) { if (btn && btn.classList.contains("speaking")) stop(); else speak(text, btn); },
    speak, stop, voices: () => (synth ? synth.getVoices().filter(v => /^fr/i.test(v.lang)) : []),
  };
  window.addEventListener("agent-idle", () => {
    if (!prefs().autoSpeak || (window.VoiceMode && window.VoiceMode.on())) return;
    const wraps = chatEl.querySelectorAll(".msg-wrap.agent");
    const last = wraps[wraps.length - 1];
    if (!last) return;
    const b = last.querySelector(".bubble");
    window.Speech.speak(b.dataset.raw || b.innerText, last.querySelector('[data-act="speak"]'));
  });

  // ---------- Décorer les messages (nouveaux et chargés) ----------
  function decorateUser(b) {
    if (b.dataset.deco) return;
    b.dataset.deco = "1";
    b.dataset.text = b.dataset.text || (b.firstChild && b.firstChild.nodeType === 3 ? b.firstChild.textContent : b.textContent);
    const bar = document.createElement("div");
    bar.className = "ua";
    const mk = (act, tip, icon, fn) => {
      const x = document.createElement("button");
      x.type = "button"; x.dataset.act = act; x.dataset.tip = tip; x.setAttribute("aria-label", tip);
      x.innerHTML = svg(ICON[icon]);
      x.addEventListener("click", (e) => { e.stopPropagation(); fn(x); });
      bar.appendChild(x);
    };
    mk("copy", "Copier", "copy", async (x) => {
      try { await navigator.clipboard.writeText(b.dataset.text); x.dataset.tip = "Copié ✓"; setTimeout(() => (x.dataset.tip = "Copier"), 1300); } catch (_) {}
    });
    mk("edit", "Modifier et renvoyer", "edit", () => startEdit(b));
    mk("recipe", "Garder comme recette (à refaire en un clic)", "bolt", () => window.Today && window.Today.newRecipe(b.dataset.text || b.innerText));
    const t = document.createElement("span");
    t.className = "msg-time";
    t.textContent = b.dataset.ts ? fmtTime(b.dataset.ts) : "";
    bar.appendChild(t);
    b.appendChild(bar);
  }
  function decorateAgent(w) {
    if (w.dataset.deco) return;
    w.dataset.deco = "1";
    const b = w.querySelector(".bubble"), acts = w.querySelector(".msg-actions");
    if (!b || !acts || !b.dataset.ts) return;
    const t = document.createElement("span");
    t.className = "msg-time";
    t.textContent = fmtTime(b.dataset.ts);
    acts.insertBefore(t, acts.querySelector(".msg-stats"));
  }
  function scan(root) {
    (root.matches && root.matches(".bubble.user") ? [root] : root.querySelectorAll ? root.querySelectorAll(".bubble.user") : []).forEach(decorateUser);
    (root.matches && root.matches(".msg-wrap.agent") ? [root] : root.querySelectorAll ? root.querySelectorAll(".msg-wrap.agent") : []).forEach(decorateAgent);
  }
  new MutationObserver((muts) => muts.forEach(m => m.addedNodes.forEach(n => n.nodeType === 1 && setTimeout(() => scan(n), 0))))
    .observe(chatEl, { childList: true });
  scan(chatEl);

  // ---------- Propositions de suite (puces sous la dernière réponse) ----------
  function followups() {
    const wraps = [...chatEl.querySelectorAll(".msg-wrap.agent")];
    wraps.forEach(w => {
      const b = w.querySelector(".bubble");
      if (b && b.dataset.raw && /<suivi>/i.test(b.dataset.raw) && !b.classList.contains("streaming")) {
        w.dataset.followups = JSON.stringify(extractFollowups(b.dataset.raw));
        b.dataset.raw = stripFollowups(b.dataset.raw);
      }
    });
    chatEl.querySelectorAll(".followups").forEach(x => x.remove());
    const last = wraps[wraps.length - 1];
    if (!last || last !== chatEl.lastElementChild || !last.dataset.followups) return;
    if (prefs().followups === false) return;
    let items = [];
    try { items = JSON.parse(last.dataset.followups); } catch (_) {}
    if (!items.length) return;
    const box = document.createElement("div");
    box.className = "followups";
    items.forEach(t => {
      const x = document.createElement("button");
      x.type = "button"; x.className = "fu-chip"; x.textContent = t;
      x.addEventListener("click", () => {
        if (busy()) return;
        const inp = document.getElementById("input");
        inp.value = t; inp.dispatchEvent(new Event("input"));
        if (typeof send === "function") send();
      });
      box.appendChild(x);
    });
    last.appendChild(box);
  }
  window.addEventListener("agent-idle", () => setTimeout(followups, 60));
  new MutationObserver(() => setTimeout(followups, 0)).observe(chatEl, { childList: true });

  // ---------- Modifier un message ----------
  function busy() { const s = document.getElementById("stop"); return s && s.style.display !== "none"; }
  function startEdit(b) {
    if (busy()) { if (typeof toast === "function") toast("Attends la fin de la réponse (ou clique sur Stop) pour modifier un message.", "info"); return; }
    if (b.classList.contains("editing")) return;
    const original = b.dataset.text || "";
    b.classList.add("editing");
    const box = document.createElement("div");
    box.className = "ue-box";
    const ta = document.createElement("textarea");
    ta.value = original;
    ta.rows = Math.min(12, Math.max(2, original.split("\n").length + 1));
    const row = document.createElement("div");
    row.className = "ue-row";
    const hint = document.createElement("span");
    hint.className = "ue-hint";
    hint.textContent = "La suite de la conversation à partir d'ici sera remplacée.";
    const cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "btn-secondary"; cancel.textContent = "Annuler";
    const ok = document.createElement("button"); ok.type = "button"; ok.textContent = "Renvoyer";
    row.append(hint, cancel, ok);
    box.append(ta, row);
    b.after(box);
    ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
    const done = () => { box.remove(); b.classList.remove("editing"); };
    cancel.addEventListener("click", done);
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); done(); }
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey || !e.shiftKey)) { e.preventDefault(); ok.click(); }
    });
    ok.addEventListener("click", () => {
      const text = ta.value.trim();
      if (!text) return;
      if (!window._ws || window._ws.readyState !== WebSocket.OPEN) { if (typeof toast === "function") toast("Serveur injoignable.", "error"); return; }
      if (busy()) return;
      const users = [...chatEl.querySelectorAll(".bubble.user")];
      const index = users.indexOf(b);
      box.remove();
      // On retire ce message et tout ce qui suit, puis on renvoie la nouvelle version
      while (b.nextElementSibling) b.nextElementSibling.remove();
      b.remove();
      addBubble("user", text);
      thinkingBubble = addThinkingBubble();
      const opts = window.Composer ? window.Composer.take() : {};
      window._ws.send(JSON.stringify({ type: "edit", index, original, text, mode: window.currentMode ? window.currentMode() : undefined, ...opts }));
      setBusy(true);
    });
  }
})();
