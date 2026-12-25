// ===================================================================================
// Fenêtre du personnage et lecteur de musique : ils ne couvrent jamais la zone de saisie. Déposés dessus, ils se
// rangent juste au-dessus, au même endroit horizontalement.
// ===================================================================================
(function () {
  const hits = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  function fix() {
    const c = [...document.querySelectorAll(".composer")].find(x => x.offsetParent); if (!c) return;
    const zone = c.getBoundingClientRect(); let limit = zone.top - 10;
    for (const e of document.querySelectorAll(".sp-pill:not(.hidden):not(.tucked):not(.dragging), .av-win:not([hidden]):not(.dragging)")) {
      const r = e.getBoundingClientRect(); if (!r.width || !hits(r, zone)) continue;
      const top = Math.max(60, limit - r.height); e.style.top = top + "px"; e.style.bottom = "auto";
    }
  }
  let t = 0; const soon = (ms) => { clearTimeout(t); t = setTimeout(fix, ms || 350); };
  addEventListener("pointerup", () => soon(450)); addEventListener("resize", () => soon()); setTimeout(fix, 2500); setInterval(() => { if (!document.hidden) fix(); }, 2000);
  // hors de la conversation, sa fenêtre se range (elle recouvrait les réglages) ; elle revient avec le chat
  const chat = document.getElementById("panel-chat"); const place = () => document.body.classList.toggle("hors-chat", !!chat && !chat.classList.contains("active"));
  if (chat) { new MutationObserver(place).observe(chat, { attributes: true, attributeFilter: ["class"] }); place(); }
  window.Placement = { fix };
})();
