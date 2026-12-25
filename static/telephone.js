// ===================================================================================
// Écran étroit (téléphone, petite fenêtre), interface V1 : le menu devient un tiroir ouvert par ☰, avec toutes les pages et les conversations.
// La V2 a déjà son dock en bas.
// ===================================================================================
(function () {
  const bar = document.querySelector("header.topbar"), side = document.getElementById("sidebar"); if (!bar || !side) return;
  const b = document.createElement("button"); b.type = "button"; b.className = "icon-btn tel-menu"; b.setAttribute("aria-label", "Ouvrir le menu"); b.setAttribute("aria-controls", "sidebar"); b.setAttribute("aria-expanded", "false");
  b.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
  const fond = document.createElement("div"); fond.className = "tel-fond";
  const set = (on) => { document.body.classList.toggle("tel-ouvert", on); b.setAttribute("aria-expanded", String(on)); if (on) (side.querySelector(".rail-btn.active") || side.querySelector("button")).focus({ preventScroll: true }); };
  b.addEventListener("click", () => set(!document.body.classList.contains("tel-ouvert")));
  fond.addEventListener("click", () => set(false));
  addEventListener("keydown", (e) => { if (e.key === "Escape" && document.body.classList.contains("tel-ouvert")) { set(false); b.focus(); } });
  side.addEventListener("click", (e) => { if (e.target.closest(".rail-btn, .conv-item, .new-chat")) set(false); });
  bar.prepend(b); (document.getElementById("app") || document.body).appendChild(fond);
})();
