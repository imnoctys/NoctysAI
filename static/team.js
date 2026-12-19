// ===================================================================================
// Mode Équipe (bouton 👥 à côté de Rapide/Auto/Ultra) : un modèle planifie, le modèle habituel exécute avec ses outils,
// un troisième relit et fait corriger si besoin. Plus lent, plus fiable pour les demandes longues ou délicates.
// ===================================================================================
(() => {
  const ms = document.getElementById("mode-switch");
  if (!ms) return;
  const b = document.createElement("button");
  b.type = "button"; b.className = "team-btn"; b.setAttribute("aria-pressed", "false");
  b.title = "Équipe : un modèle planifie, un autre exécute, un troisième relit et fait corriger (plus lent, plus fiable)";
  b.innerHTML = "<span>👥</span>Équipe";
  let on = localStorage.getItem("teamMode") === "1";
  const paint = () => { b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); };
  b.addEventListener("click", () => { on = !on; localStorage.setItem("teamMode", on ? "1" : "0"); paint();
    window.toast && window.toast(on ? "Mode Équipe : planificateur + exécutant + relecteur." : "Mode Équipe désactivé.", "info"); });
  ms.after(b); paint();
  // Ajoute team:true aux messages envoyés quand le mode est actif (sans toucher au reste de l'envoi)
  const orig = WebSocket.prototype.send;
  WebSocket.prototype.send = function (data) {
    if (on && typeof data === "string" && this.url && this.url.endsWith("/ws/chat")) {
      try { const p = JSON.parse(data); if (p && typeof p.text === "string" && (!p.type || p.type === "edit" || p.type === "regenerate")) { p.team = true; data = JSON.stringify(p); } } catch (_) {}
    }
    return orig.call(this, data);
  };
  window.TeamMode = { get: () => on, set: (v) => { on = !!v; paint(); } };
})();
