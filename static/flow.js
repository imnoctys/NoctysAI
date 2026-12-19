// ===================================================================================
// Flow (2026.12.23) : ce qui rend la conversation plus fluide au quotidien.
//  • Rappels : « rappelle-moi dans 20 min… » (l'IA ou toi), carte + son + notification + voix, « Plus tard ».
//  • Réécrire la dernière réponse en un clic (plus court, plus détaillé, plus simple, en liste, plus pro, en anglais).
//  • Sélectionner un passage d'une réponse → « Expliquer » ou « Citer ».
//  • Sommaire des questions pour se déplacer dans une longue conversation.
//  • Pastille quand le début d'une longue conversation a été résumé (avec le résumé).
//  • Glisser un .vrm / .glb sur le chat → il devient l'avatar 3D.
// ===================================================================================
(function () {
  const chatEl = document.getElementById("chat");
  if (!chatEl) return;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const api = async (method, url, body) => {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
    return j;
  };
  const busy = () => { const s = document.getElementById("stop"); return s && s.style.display !== "none"; };
  const say = (t) => {
    if (busy()) { window.toast && toast("Attends la fin de la réponse en cours.", "info"); return false; }
    const i = document.getElementById("input"); if (!i) return false;
    i.value = t; i.dispatchEvent(new Event("input"));
    if (typeof send === "function") send();
    return true;
  };

  // =============================== Rappels ===============================
  let rmRoot = null, rmItems = [];
  const bell = el("button", "icon-btn rm-bell");
  bell.type = "button"; bell.title = "Rappels"; bell.setAttribute("aria-label", "Rappels");
  bell.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg><span class="rm-count" hidden></span>';
  bell.addEventListener("click", () => openReminders());
  const pal = document.getElementById("palette-btn");
  if (pal && pal.parentElement) pal.parentElement.insertBefore(bell, pal.nextSibling);

  async function refreshReminders() {
    try { rmItems = (await api("GET", "/reminders")).items || []; } catch (_) { return; }
    const c = bell.querySelector(".rm-count");
    c.hidden = !rmItems.length; c.textContent = rmItems.length;
    bell.classList.toggle("has", !!rmItems.length);
    if (rmRoot && rmRoot.classList.contains("visible")) renderReminders();
  }
  function buildReminders() {
    rmRoot = el("div", "arena rm-modal");
    rmRoot.setAttribute("role", "dialog"); rmRoot.setAttribute("aria-modal", "true"); rmRoot.setAttribute("aria-label", "Rappels");
    rmRoot.innerHTML = `<div class="ar-box rm-box">
      <header class="ar-head"><div><h2>Rappels</h2><p>L'IA te prévient à l'heure dite : carte, son, notification Windows et, si tu veux, à voix haute. Tu peux aussi lui dire « rappelle-moi… » dans le chat.</p></div>
        <button type="button" class="ar-x" aria-label="Fermer">×</button></header>
      <form class="rm-form">
        <input class="rm-text" maxlength="300" placeholder="De quoi dois-je te rappeler ? (ex. appeler le garage)" aria-label="Texte du rappel" required>
        <div class="rm-row">
          <input class="rm-when" placeholder="Quand ? dans 20 min, 18h30, demain 9h…" aria-label="Quand" required>
          <select class="rm-repeat" aria-label="Répétition"><option value="">Une fois</option><option value="jour">Chaque jour</option><option value="semaine">Chaque semaine</option></select>
          <button class="rm-add" type="submit">Ajouter</button>
        </div>
        <div class="rm-quick"></div>
        <p class="rm-err" role="alert" hidden></p>
      </form>
      <div class="rm-list" aria-live="polite"></div>
      <label class="rm-voice"><input type="checkbox"> Lire les rappels à voix haute</label></div>`;
    document.body.appendChild(rmRoot);
    rmRoot.querySelector(".ar-x").addEventListener("click", () => rmRoot.classList.remove("visible"));
    rmRoot.addEventListener("mousedown", (e) => { if (e.target === rmRoot) rmRoot.classList.remove("visible"); });
    rmRoot.addEventListener("keydown", (e) => { if (e.key === "Escape") rmRoot.classList.remove("visible"); });
    const when = rmRoot.querySelector(".rm-when");
    ["dans 10 min", "dans 30 min", "dans 1 h", "ce soir", "demain 9h", "lundi 9h"].forEach(q => {
      const b = el("button", "rm-chip", q); b.type = "button";
      b.addEventListener("click", () => { when.value = q; rmRoot.querySelector(".rm-text").focus(); });
      rmRoot.querySelector(".rm-quick").appendChild(b);
    });
    const voice = rmRoot.querySelector(".rm-voice input");
    voice.checked = localStorage.getItem("rmVoice") !== "0";
    voice.addEventListener("change", () => localStorage.setItem("rmVoice", voice.checked ? "1" : "0"));
    rmRoot.querySelector(".rm-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const err = rmRoot.querySelector(".rm-err"); err.hidden = true;
      const text = rmRoot.querySelector(".rm-text").value.trim();
      try {
        const r = await api("POST", "/reminders", { text, when: when.value, repeat: rmRoot.querySelector(".rm-repeat").value });
        rmRoot.querySelector(".rm-text").value = ""; when.value = "";
        window.toast && toast(`Rappel prévu ${r.human}.`, "success");
        if ("Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => {});
        refreshReminders();
      } catch (x) { err.textContent = x.message; err.hidden = false; }
    });
  }
  function renderReminders() {
    const list = rmRoot.querySelector(".rm-list");
    if (!rmItems.length) { list.replaceChildren(el("p", "rm-empty", "Aucun rappel prévu. Écris-en un au-dessus, ou dis à l'IA « rappelle-moi dans 1 h de… ».")); return; }
    list.replaceChildren(...rmItems.map(it => {
      const row = el("div", "rm-item");
      const tx = el("div", "rm-tx"); tx.append(el("b", "", it.text), el("small", "", it.human + (it.repeat ? ` · chaque ${it.repeat}` : "")));
      const del = el("button", "rm-del", "Supprimer"); del.type = "button";
      del.addEventListener("click", async () => { await api("DELETE", `/reminders/${it.id}`).catch(() => {}); refreshReminders(); });
      row.append(tx, del);
      return row;
    }));
  }
  async function openReminders(prefill) {
    if (!rmRoot) buildReminders();
    rmRoot.classList.add("visible");
    if (prefill) rmRoot.querySelector(".rm-text").value = prefill;
    rmRoot.querySelector(".rm-text").focus();
    renderReminders();
    await refreshReminders();
  }

  // Le rappel arrive
  function chime() {
    try {
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.18].forEach((t, i) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = "sine"; o.frequency.value = i ? 1046.5 : 784;
        g.gain.setValueAtTime(0.0001, ac.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.18, ac.currentTime + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + t + 0.9);
        o.connect(g).connect(ac.destination); o.start(ac.currentTime + t); o.stop(ac.currentTime + t + 1);
      });
      setTimeout(() => ac.close(), 1600);
    } catch (_) {}
  }
  let stack = null;
  function showReminder(it) {
    if (!stack) { stack = el("div", "rm-stack"); stack.setAttribute("aria-live", "assertive"); document.body.appendChild(stack); }
    const card = el("div", "rm-pop"); card.setAttribute("role", "alertdialog"); card.setAttribute("aria-label", "Rappel");
    const head = el("div", "rm-pop-head");
    head.append(el("span", "rm-pop-ic", "⏰"), el("span", "", it.late ? "Rappel (en retard)" : "Rappel"));
    const body = el("p", "rm-pop-text", it.text);
    const acts = el("div", "rm-pop-acts");
    const later = el("button", "", "Plus tard (10 min)"), ok = el("button", "rm-ok", "OK");
    later.type = ok.type = "button";
    const close = () => { card.classList.add("out"); setTimeout(() => card.remove(), 250); };
    later.addEventListener("click", async () => { await api("POST", `/reminders/${it.id}/snooze?minutes=10`).catch(() => {}); refreshReminders(); close(); });
    ok.addEventListener("click", close);
    acts.append(later, ok);
    card.append(head, body, acts);
    stack.appendChild(card);
    ok.focus({ preventScroll: true });
    chime();
    if ("Notification" in window && Notification.permission === "granted" && (document.hidden || !document.hasFocus())) {
      try { const n = new Notification("Rappel", { body: it.text, icon: "/static/icon-192.png", tag: "rm-" + it.id, requireInteraction: true }); n.onclick = () => { window.focus(); n.close(); }; } catch (_) {}
    }
    if (localStorage.getItem("rmVoice") !== "0" && window.Speech && window.Speech.speak) {
      try { window.Speech.speak("Petit rappel : " + it.text); } catch (_) {}
    }
    refreshReminders();
  }

  // ======================== Pastille « début résumé » ========================
  function contextNote(p) {
    if (!p || !p.summarized) return;
    chatEl.querySelectorAll(".ctx-note").forEach(x => x.remove());
    const d = el("details", "ctx-note");
    const s = el("summary", "", `🧠 Conversation longue : les ${p.summarized} premiers messages sont résumés pour l'IA (les ${p.kept} derniers restent mot pour mot).`);
    d.append(s);
    if (p.summary) d.append(el("pre", "ctx-sum", p.summary));
    const userBubbles = chatEl.querySelectorAll(".bubble.user");
    const last = userBubbles[userBubbles.length - 1];
    if (last && last.parentElement === chatEl) last.after(d); else chatEl.appendChild(d);
  }

  // ============================ Évènements serveur ============================
  const prevExtra = window.handleExtraEvent;
  window.handleExtraEvent = function (msg) {
    if (msg && msg.type === "reminder") { showReminder(msg.payload || {}); return true; }
    if (msg && msg.type === "reminders_changed") { refreshReminders(); return true; }
    if (msg && msg.type === "context") { contextNote(msg.payload); return true; }
    return prevExtra ? prevExtra(msg) : false;
  };

  // ============================ Réécrire ============================
  const REWRITES = [
    ["Plus court", "Réécris ta réponse précédente en beaucoup plus court : l'essentiel seulement."],
    ["Plus détaillé", "Réécris ta réponse précédente de façon plus détaillée, avec des exemples concrets."],
    ["Plus simple", "Réexplique ta réponse précédente plus simplement, comme à quelqu'un qui découvre le sujet."],
    ["En liste", "Reprends ta réponse précédente sous forme de liste claire et structurée."],
    ["Plus pro", "Réécris ta réponse précédente sur un ton professionnel, prête à être envoyée."],
    ["En anglais", "Traduis ta réponse précédente en anglais naturel."],
  ];
  let rwMenu = null;
  function closeRw() { if (rwMenu) { rwMenu.remove(); rwMenu = null; } }
  function openRw(btn) {
    closeRw();
    rwMenu = el("div", "rw-menu"); rwMenu.setAttribute("role", "menu");
    REWRITES.forEach(([label, prompt]) => {
      const b = el("button", "", label); b.type = "button"; b.setAttribute("role", "menuitem");
      b.addEventListener("click", () => { closeRw(); say(prompt); });
      rwMenu.appendChild(b);
    });
    document.body.appendChild(rwMenu);
    const r = btn.getBoundingClientRect();
    rwMenu.style.left = Math.min(r.left, innerWidth - rwMenu.offsetWidth - 8) + "px";
    rwMenu.style.top = (r.top - rwMenu.offsetHeight - 6 > 8 ? r.top - rwMenu.offsetHeight - 6 : r.bottom + 6) + "px";
    rwMenu.querySelector("button").focus();
  }
  document.addEventListener("mousedown", (e) => { if (rwMenu && !rwMenu.contains(e.target) && !e.target.closest(".rw-btn")) closeRw(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeRw(); });
  function decorate(w) {
    const acts = w.querySelector(".msg-actions");
    if (!acts || acts.querySelector(".rw-btn")) return;
    const b = el("button", "rw-btn"); b.type = "button";
    b.dataset.tip = "Réécrire la réponse"; b.setAttribute("aria-label", "Réécrire la réponse"); b.setAttribute("aria-haspopup", "menu");
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg><span>Réécrire</span>';
    b.addEventListener("click", () => (rwMenu ? closeRw() : openRw(b)));
    const regen = acts.querySelector('[data-act="regen"]');
    acts.insertBefore(b, regen || acts.querySelector(".msg-stats"));
  }
  function refreshLast() {
    const wraps = chatEl.querySelectorAll(".msg-wrap.agent");
    wraps.forEach((w, i) => { decorate(w); const b = w.querySelector(".rw-btn"); if (b) b.hidden = i !== wraps.length - 1; });
    refreshToc();
  }

  // ============================ Sommaire ============================
  const tocBtn = el("button", "toc-btn"); tocBtn.type = "button"; tocBtn.hidden = true;
  tocBtn.setAttribute("aria-label", "Sommaire de la conversation"); tocBtn.title = "Sommaire de la conversation";
  tocBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/></svg><span class="toc-n"></span>';
  const tocPanel = el("nav", "toc-panel"); tocPanel.hidden = true; tocPanel.setAttribute("aria-label", "Questions de la conversation");
  const col = chatEl.parentElement;
  col.style.position = col.style.position || "relative";
  col.append(tocBtn, tocPanel);
  tocBtn.addEventListener("click", () => { tocPanel.hidden = !tocPanel.hidden; if (!tocPanel.hidden) renderToc(); });
  document.addEventListener("mousedown", (e) => { if (!tocPanel.hidden && !tocPanel.contains(e.target) && !tocBtn.contains(e.target)) tocPanel.hidden = true; });
  function questions() { return [...chatEl.querySelectorAll(".bubble.user")]; }
  function refreshToc() {
    const n = questions().length;
    tocBtn.hidden = n < 4;
    tocBtn.querySelector(".toc-n").textContent = n;
    if (!tocPanel.hidden) renderToc();
  }
  function renderToc() {
    const qs = questions();
    const h = el("p", "toc-h", `${qs.length} questions`);
    const items = qs.map((q, i) => {
      const b = el("button", "toc-item"); b.type = "button";
      const txt = (q.dataset.text || q.innerText || "").replace(/\s+/g, " ").trim();
      b.append(el("span", "toc-i", String(i + 1)), el("span", "toc-t", txt.length > 90 ? txt.slice(0, 88) + "…" : txt));
      b.addEventListener("click", () => {
        q.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
        q.classList.remove("toc-flash"); void q.offsetWidth; q.classList.add("toc-flash");
        tocPanel.hidden = true;
      });
      return b;
    });
    tocPanel.replaceChildren(h, ...items);
  }
  new MutationObserver(() => setTimeout(refreshLast, 0)).observe(chatEl, { childList: true });

  // ======================= Sélection → Expliquer / Citer =======================
  const selBar = el("div", "sel-bar"); selBar.hidden = true; selBar.setAttribute("role", "toolbar");
  const bExp = el("button", "", "Expliquer"), bQuote = el("button", "", "Citer"), bCopy = el("button", "", "Copier");
  [bExp, bQuote, bCopy].forEach(b => { b.type = "button"; selBar.appendChild(b); });
  document.body.appendChild(selBar);
  let selText = "";
  const hideSel = () => { selBar.hidden = true; };
  document.addEventListener("mouseup", () => setTimeout(() => {
    const s = window.getSelection();
    const t = s ? String(s).trim() : "";
    if (!t || t.length < 3 || !s.rangeCount) return hideSel();
    const node = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement);
    if (!node || !node.closest("#chat .bubble.agent")) return hideSel();
    selText = t.slice(0, 1500);
    const r = s.getRangeAt(0).getBoundingClientRect();
    selBar.hidden = false;
    selBar.style.left = Math.max(8, Math.min(r.left + r.width / 2 - selBar.offsetWidth / 2, innerWidth - selBar.offsetWidth - 8)) + "px";
    selBar.style.top = Math.max(8, r.top - selBar.offsetHeight - 8) + "px";
  }, 0));
  selBar.addEventListener("mousedown", (e) => e.preventDefault());
  chatEl.addEventListener("scroll", hideSel, { passive: true });
  bExp.addEventListener("click", () => { hideSel(); say(`Explique-moi ce passage de ta réponse, plus en détail : « ${selText} »`); });
  bQuote.addEventListener("click", () => {
    hideSel();
    const i = document.getElementById("input"); if (!i) return;
    const quote = selText.split("\n").map(l => "> " + l).join("\n");
    i.value = quote + "\n\n" + i.value.replace(/^\s+/, "");
    i.dispatchEvent(new Event("input")); i.focus(); i.setSelectionRange(i.value.length, i.value.length);
  });
  bCopy.addEventListener("click", async () => { hideSel(); try { await navigator.clipboard.writeText(selText); window.toast && toast("Copié.", "success"); } catch (_) {} });

  // =================== Glisser un modèle 3D sur le chat ===================
  const panel = document.getElementById("panel-chat") || chatEl;
  panel.addEventListener("drop", (e) => {
    const files = [...(e.dataTransfer && e.dataTransfer.files || [])];
    if (!files.length || !files.every(f => /\.(vrm|glb)$/i.test(f.name)) || !window.Avatar) return;
    e.preventDefault(); e.stopImmediatePropagation();
    chatEl.classList.remove("dragging");
    window.Avatar.importFile(files[0], true);
    window.toast && toast(`« ${files[0].name} » devient l'avatar 3D de l'IA.`, "success");
  }, true);

  // ============================ Commandes ============================
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Rappels", icon: "⏰", label: "Rappels : voir et ajouter", run: () => openReminders() },
    { group: "Conversation", icon: "☰", label: "Sommaire de la conversation", run: () => { tocPanel.hidden = false; renderToc(); } },
    ...REWRITES.map(([l, p]) => ({ group: "Conversation", icon: "✎", label: `Réécrire la dernière réponse : ${l.toLowerCase()}`, run: () => say(p) })),
  ]);
  window.Reminders = { open: openReminders, refresh: refreshReminders, show: showReminder };
  refreshReminders();
  setInterval(refreshReminders, 60000);
  refreshLast();
})();
