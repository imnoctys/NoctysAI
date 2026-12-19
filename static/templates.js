// ===================================================================================
// Modèles de conversation : Prof, Correcteur, Brainstorming, Traducteur, Coach, Revue de code, Entretien… et les tiens.
// Bouton « ▾ » à côté de « Nouvelle conversation », et dans Ctrl+K.
// ===================================================================================
(() => {
  const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const call = async (m, u, b) => (await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined })).json();
  let dlg;
  async function start(t) {
    dlg && dlg.close();
    await call("POST", "/conversations/new", { template: t.id, project: window.Projects ? window.Projects.active() : null });
    document.querySelector('.rail-btn[data-tab="chat"]')?.click();
    if (typeof refreshConversations === "function") { const id = await refreshConversations(); if (id && typeof loadConversationMessages === "function") await loadConversationMessages(id); }
    if (t.mode && typeof setMode === "function") setMode(t.mode);
    document.getElementById("input")?.focus();
  }
  function editor(t) {
    const f = mk("form", "tp-form");
    const name = mk("input"); name.placeholder = "Nom (ex. Prof de maths)"; name.value = t?.name || "";
    const icon = mk("input"); icon.placeholder = "Icône"; icon.value = t?.icon || "⭐"; icon.maxLength = 4; icon.className = "tp-icon-in";
    const prompt = mk("textarea"); prompt.rows = 5; prompt.placeholder = "Consigne gardée toute la conversation (rôle, ton, format des réponses…)"; prompt.value = t?.prompt || "";
    const first = mk("textarea"); first.rows = 2; first.placeholder = "Premier message de l'IA (facultatif)"; first.value = t?.first || "";
    const mode = mk("select"); [["rapide", "⚡ Rapide"], ["auto", "◐ Auto"], ["ultra", "✦ Ultra"]].forEach(([v, l]) => { const o = mk("option", "", l); o.value = v; if ((t?.mode || "auto") === v) o.selected = true; mode.append(o); });
    const row = mk("div", "tp-row"); row.append(icon, name, mode);
    const ok = mk("button", "btn-sm", "Enregistrer le modèle"); ok.type = "submit";
    f.append(row, prompt, first, ok);
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const r = await call("POST", "/templates", { id: t && !t.builtin ? t.id : "", name: name.value, icon: icon.value, prompt: prompt.value, first: first.value, mode: mode.value });
      window.toast && window.toast(r.ok ? "Modèle enregistré." : r.result, r.ok ? "success" : "error");
      if (r.ok) open();
    });
    return f;
  }
  async function open() {
    if (!dlg) { dlg = mk("dialog", "tp-dlg"); document.body.append(dlg); }
    dlg.innerHTML = "";
    const head = mk("div", "tp-head"); head.append(mk("h2", "", "Commencer avec un modèle"));
    const x = mk("button", "icon-btn", "✕"); x.type = "button"; x.addEventListener("click", () => dlg.close()); head.append(x);
    dlg.append(head);
    const grid = mk("div", "tp-grid");
    const d = await call("GET", "/templates");
    d.templates.forEach(t => {
      const c = mk("div", "tp-card");
      const b = mk("button", "tp-go"); b.type = "button";
      b.append(mk("span", "tp-ic", t.icon || "⭐"), mk("b", "", t.name), mk("small", "", t.prompt.slice(0, 110) + (t.prompt.length > 110 ? "…" : "")));
      b.addEventListener("click", () => start(t));
      const tools = mk("div", "tp-tools");
      const dup = mk("button", "tg-tool", t.builtin ? "Copier et modifier" : "Modifier"); dup.type = "button";
      dup.addEventListener("click", () => { grid.replaceWith(editor(t.builtin ? { ...t, name: t.name + " (perso)" } : t)); });
      tools.append(dup);
      if (!t.builtin) { const del = mk("button", "tg-tool danger", "Supprimer"); del.type = "button"; del.addEventListener("click", async () => { await call("DELETE", "/templates/" + encodeURIComponent(t.id)); open(); }); tools.append(del); }
      c.append(b, tools); grid.append(c);
    });
    const add = mk("button", "tp-card tp-new", "+ Créer un modèle"); add.type = "button"; add.addEventListener("click", () => grid.replaceWith(editor(null)));
    grid.append(add);
    dlg.append(grid);
    if (!dlg.open) dlg.showModal();
  }
  const nb = document.getElementById("new-conversation-btn");
  if (nb) {
    const b = mk("button", "new-chat-more", "▾"); b.type = "button"; b.title = "Commencer avec un modèle (Prof, Correcteur, Revue de code…)";
    b.setAttribute("aria-label", "Modèles de conversation");
    b.addEventListener("click", (e) => { e.stopPropagation(); open(); });
    nb.after(b);
  }
  window.ConvTemplates = { open };
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([{ group: "Conversation", icon: "❖", label: "Nouvelle conversation à partir d'un modèle", run: open }]);
})();
