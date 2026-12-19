// ===================================================================================
// Mode hors connexion : un interrupteur dans la barre du haut. Rien ne sort sur internet :
// outils web coupés, modèles en ligne remplacés par le modèle local, logos pris du cache seulement.
// ===================================================================================
(function () {
  const anchor = document.getElementById("activity-toggle");
  if (!anchor) return;
  const svg = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12.5 9.5 10 13 3.5c.4-.8 1.6-.5 1.6.4V10l6.4 2.4c.6.2.6 1.1 0 1.3L14.6 16v4l1.8 1.2M14.6 16 9.5 14 2 12.5"/></svg>';
  const b = document.createElement("button");
  b.type = "button"; b.className = "icon-btn off-toggle"; b.innerHTML = svg;
  anchor.before(b);
  let on = false;
  function paint() {
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
    b.title = on ? "Hors connexion : rien ne sort sur internet (clic pour repasser en ligne)" : "En ligne (clic pour passer hors connexion)";
    b.setAttribute("aria-label", b.title);
    document.documentElement.classList.toggle("offline-mode", on);
  }
  async function load() {
    try { const d = await (await fetch("/settings")).json(); on = !!(d.values && d.values["app.offline"]); } catch (_) {}
    paint();
  }
  async function setOffline(v) {
    const r = await (await fetch("/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ "app.offline": v }) })).json().catch(() => ({ error: "Serveur injoignable." }));
    if (r.error || (r.errors && r.errors.length)) { toast(r.error || r.errors.join(" · "), "error"); return; }
    on = v; paint();
    toast(on ? "Hors connexion : outils internet coupés, modèles en ligne remplacés par ton modèle local." : "De nouveau en ligne.", on ? "info" : "success");
  }
  b.addEventListener("click", () => setOffline(!on));
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Affichage", icon: "✈", label: "Mode hors connexion (oui/non)", run: () => setOffline(!on) },
  ]);
  window.Offline = { get: () => on, set: setOffline };
  load();
})();
