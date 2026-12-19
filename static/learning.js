// ===================================================================================
// Apprentissage : 👍 / 👎 sous chaque réponse (un 👎 devient une leçon), et la liste des leçons
// apprises dans l'onglet Mémoire (ajouter, modifier, activer, supprimer).
// ===================================================================================
(function () {
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  const svg = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const UP = '<path d="M7 10v11H4V10h3zM7 10l4-7a2 2 0 0 1 3 2l-1 5h6a2 2 0 0 1 2 2l-2 7a2 2 0 0 1-2 2H7"/>';
  const DOWN = '<path d="M17 14V3h3v11h-3zM17 14l-4 7a2 2 0 0 1-3-2l1-5H5a2 2 0 0 1-2-2l2-7a2 2 0 0 1 2-2h10"/>';
  async function api(method, url, body) {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return r.json();
  }
  const chatEl = document.getElementById("chat");

  // ---------- 👍 / 👎 ----------
  function questionFor(wrap) {
    let n = wrap.previousElementSibling;
    while (n && !(n.matches && n.matches(".bubble.user"))) n = n.previousElementSibling;
    return n ? (n.dataset.text || n.textContent) : "";
  }
  function addVotes(wrap) {
    const acts = wrap.querySelector(".msg-actions");
    if (!acts || acts.querySelector('[data-act="up"]')) return;
    const bubble = wrap.querySelector(".bubble");
    const mk = (act, tip, icon, fn) => {
      const b = el("button");
      b.type = "button"; b.dataset.act = act; b.dataset.tip = tip; b.setAttribute("aria-label", tip);
      b.innerHTML = svg(icon);
      b.addEventListener("click", () => fn(b));
      acts.insertBefore(b, acts.querySelector(".msg-time") || acts.querySelector(".msg-stats"));
      return b;
    };
    const up = mk("up", "Bonne réponse", UP, async (b) => {
      if (b.classList.contains("voted")) return;
      b.classList.add("voted"); down.disabled = true;
      await api("POST", "/feedback", { vote: "up", question: questionFor(wrap), answer: bubble.dataset.raw || bubble.innerText });
      if (typeof toast === "function") toast("Merci ! Noté comme bonne réponse.", "success");
    });
    const down = mk("down", "Mauvaise réponse : elle en tirera une leçon", DOWN, (b) => {
      if (b.classList.contains("voted") || wrap.querySelector(".fb-box")) return;
      const box = el("div", "fb-box");
      const inp = el("input"); inp.type = "text"; inp.placeholder = "Qu'est-ce qui n'allait pas ? (facultatif : faux, trop long, pas ce que je voulais…)";
      const send = el("button", "", "Envoyer"); send.type = "button";
      const cancel = el("button", "btn-secondary", "Annuler"); cancel.type = "button";
      box.append(inp, cancel, send);
      acts.after(box);
      inp.focus();
      const go = async () => {
        box.remove(); b.classList.add("voted"); up.disabled = true;
        const r = await api("POST", "/feedback", { vote: "down", question: questionFor(wrap), answer: bubble.dataset.raw || bubble.innerText, comment: inp.value.trim() });
        if (typeof toast === "function") toast(r.result || "Noté.", "info");
      };
      send.addEventListener("click", go);
      cancel.addEventListener("click", () => box.remove());
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); if (e.key === "Escape") box.remove(); });
    });
  }
  if (chatEl) {
    const scan = () => chatEl.querySelectorAll(".msg-wrap.agent").forEach(addVotes);
    let q = false;
    new MutationObserver(() => { if (q) return; q = true; requestAnimationFrame(() => { q = false; scan(); }); }).observe(chatEl, { childList: true });
    scan();
  }

  // ---------- Liste des leçons (onglet Mémoire) ----------
  const CAT_LABEL = { code: "Code", maths: "Maths", recherche: "Recherche", style: "Style", "méthode": "Méthode", outils: "Outils",
    faits: "Faits", "français": "Français", "général": "Général" };
  async function refresh() {
    const list = document.getElementById("lessons-list");
    if (!list) return;
    let d;
    try { d = await api("GET", "/lessons"); } catch (_) { return; }
    const st = document.getElementById("lessons-stats");
    st.innerHTML = "";
    st.append(el("b", "", String(d.stats.total)), el("span", "", d.stats.total > 1 ? "leçons" : "leçon"));
    list.innerHTML = "";
    if (!d.items.length) {
      list.appendChild(el("p", "lessons-empty", "Aucune leçon pour l'instant. Corrige-la quand elle se trompe, note une réponse 👎, ou lance des défis (Labo → Défis) : elle apprendra de ses erreurs."));
      return;
    }
    d.items.forEach(it => {
      const row = el("div", "lesson" + (it.enabled === false ? " off" : ""));
      const cat = el("span", "lesson-cat", CAT_LABEL[it.category] || it.category);
      const text = el("p", "lesson-text", it.text);
      text.contentEditable = "true"; text.spellcheck = false;
      text.title = "Clique pour modifier";
      text.addEventListener("blur", async () => { const t = text.textContent.trim(); if (t && t !== it.text) { await api("POST", `/lessons/${it.id}`, { text: t }); it.text = t; } });
      text.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); text.blur(); } });
      const meta = el("span", "lesson-meta", [it.source && `appris par ${it.source}`, it.weight > 1 && `renforcée ×${it.weight}`, it.uses && `utilisée ${it.uses} fois`].filter(Boolean).join(" · "));
      const tools = el("div", "lesson-tools");
      const tog = el("label", "switch sm"); const cb = el("input"); cb.type = "checkbox"; cb.checked = it.enabled !== false; tog.append(cb, el("span"));
      tog.title = "Activer ou désactiver cette leçon";
      cb.addEventListener("change", async () => { await api("POST", `/lessons/${it.id}`, { enabled: cb.checked }); row.classList.toggle("off", !cb.checked); });
      const del = el("button", "btn-danger-ghost btn-sm", "Supprimer"); del.type = "button";
      del.addEventListener("click", async () => { await api("DELETE", `/lessons/${it.id}`); refresh(); });
      tools.append(tog, del);
      const body = el("div", "lesson-body"); body.append(text, meta);
      row.append(cat, body, tools);
      list.appendChild(row);
    });
  }
  document.getElementById("lesson-add")?.addEventListener("click", async () => {
    const i = document.getElementById("lesson-text");
    const r = await api("POST", "/lessons", { text: i.value, category: "général" });
    if (typeof toast === "function") toast(r.result, r.ok ? "success" : "error");
    if (r.ok) { i.value = ""; refresh(); }
  });
  document.getElementById("lesson-text")?.addEventListener("keydown", (e) => { if (e.key === "Enter") document.getElementById("lesson-add").click(); });
  document.querySelector('.rail-btn[data-tab="memory"]')?.addEventListener("click", refresh);
  window.addEventListener("agent-ui", (e) => { if ((e.detail || {}).text && /Leçon retenue/.test(e.detail.text)) refresh(); });
  window.Lessons = { refresh };
})();
