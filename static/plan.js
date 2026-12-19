// ===================================================================================
// Plan visible : quand l'IA appelle update_plan, une carte « Plan » apparaît dans la conversation
// et se coche en direct (à faire, en cours, fait, ignoré), avec une barre de progression.
// ===================================================================================
(function () {
  const chatEl = document.getElementById("chat");
  if (!chatEl) return;
  let card = null;
  const ICON = { todo: "", doing: "", done: "✓", skipped: "–" };
  function render(steps) {
    const fresh = !card || !card.isConnected;
    if (fresh) {
      if (typeof clearEmptyState === "function") clearEmptyState();
      card = document.createElement("section");
      card.className = "plan-card";
      card.setAttribute("aria-label", "Plan de l'IA");
      card.innerHTML = '<header><span class="pc-t">Plan</span><span class="pc-n"></span><button type="button" class="pc-fold" aria-label="Replier">▾</button></header>' +
        '<div class="pc-bar"><i></i></div><ol class="pc-steps"></ol>';
      card.querySelector(".pc-fold").addEventListener("click", () => card.classList.toggle("folded"));
      // juste avant la ligne « en cours » si elle existe, sinon à la fin
      const live = chatEl.querySelector(".live-row");
      live ? chatEl.insertBefore(card, live) : chatEl.appendChild(card);
    }
    const done = steps.filter(s => s.status === "done" || s.status === "skipped").length;
    card.querySelector(".pc-n").textContent = `${done}/${steps.length}`;
    card.querySelector(".pc-bar i").style.width = (steps.length ? done / steps.length * 100 : 0) + "%";
    card.classList.toggle("complete", done === steps.length);
    const ol = card.querySelector(".pc-steps");
    const old = [...ol.children].map(li => li.dataset.status);
    ol.innerHTML = "";
    steps.forEach((s, i) => {
      const li = document.createElement("li");
      li.dataset.status = s.status;
      if (old[i] && old[i] !== s.status && s.status === "done") li.classList.add("just-done");
      const mark = document.createElement("span"); mark.className = "pc-mark"; mark.textContent = ICON[s.status] || "";
      const t = document.createElement("span"); t.className = "pc-text"; t.textContent = s.text;
      li.append(mark, t);
      ol.appendChild(li);
    });
    if (fresh) chatEl.scrollTop = chatEl.scrollHeight;
  }
  // « L'IA travaille dans ta VM » : un raccourci pour la regarder faire en direct
  function vmPill(state) {
    const pill = document.createElement("div");
    pill.className = "vm-pill";
    const t = document.createElement("span");
    t.textContent = "L'IA travaille dans ta machine virtuelle" + (state ? " · " + state.toLowerCase() : "");
    const b = document.createElement("button");
    b.type = "button"; b.textContent = "Regarder en direct";
    b.addEventListener("click", () => document.querySelector('.rail-btn[data-tab="vm"]')?.click());
    pill.append(t, b);
    const live = chatEl.querySelector(".live-row");
    live ? chatEl.insertBefore(pill, live) : chatEl.appendChild(pill);
  }
  const prev = window.handleExtraEvent;
  window.handleExtraEvent = function (msg) {
    if (msg && msg.type === "plan") { render((msg.payload && msg.payload.steps) || []); return true; }
    if (msg && msg.type === "vm_active") { vmPill((msg.payload || {}).state || ""); return true; }
    if (msg && msg.type === "idle" && card) { card.classList.add("ended"); card = null; }
    return prev ? prev.call(this, msg) : false;
  };
  // Une nouvelle question = un nouveau plan
  new MutationObserver((ms) => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1 && n.matches(".bubble.user")) card = null; })))
    .observe(chatEl, { childList: true });
  window.Plan = { render };
})();
