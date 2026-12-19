// ===================================================================================
// Ctrl+K cherche partout : en plus des commandes, conversations, mémoire, documents de la Bibliothèque et fichiers.
// ===================================================================================
(() => {
  const input = document.getElementById("palette-input");
  if (!input) return;
  let t = null, seq = 0;
  const ICON = { conversations: "💬", memoire: "◈", documents: "📚", fichiers: "▤" };
  function action(g, it) {
    if (g.id === "conversations") return () => { document.querySelector('.rail-btn[data-tab="chat"]')?.click(); const s = document.getElementById("conversation-select"); if (s) { s.value = it.id; s.dispatchEvent(new Event("change")); } };
    if (g.id === "memoire") return () => document.querySelector('.rail-btn[data-tab="memory"]')?.click();
    if (g.id === "documents") return () => window.open(`/library/file?c=${encodeURIComponent(it.collection)}&d=${it.doc}` + (/^\d+$/.test(it.page || "") ? `#page=${it.page}` : ""), "_blank");
    if (g.id === "fichiers") return () => window.open("/workspace/raw?path=" + encodeURIComponent(it.path), "_blank");
    return () => {};
  }
  input.addEventListener("input", () => {
    clearTimeout(t);
    const q = input.value.trim();
    if (q.length < 3) { window.DYNAMIC_COMMANDS = []; return; }
    t = setTimeout(async () => {
      const my = ++seq;
      let d; try { d = await (await fetch("/search/all?q=" + encodeURIComponent(q))).json(); } catch (_) { return; }
      if (my !== seq || input.value.trim() !== q) return;
      window.DYNAMIC_COMMANDS = (d.groups || []).flatMap(g => g.items.map(it => ({ group: g.label, icon: ICON[g.id] || "•", label: it.title, hint: it.hint || "", always: true, run: action(g, it) })));
      if (typeof renderPalette === "function") renderPalette();
    }, 280);
  });
})();
