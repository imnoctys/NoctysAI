// ===================================================================================
// Garde-fou des pages : une page ne reste jamais blanche. Si elle est vide quelques secondes après son ouverture
// (route du serveur absente, erreur de script), on explique pourquoi et on propose de réessayer ou de redémarrer.
// ===================================================================================
(() => {
  const errors = [];
  addEventListener("error", (e) => { errors.push(String(e.message || e.error || "erreur")); if (errors.length > 20) errors.shift(); });
  addEventListener("unhandledrejection", (e) => { errors.push(String((e.reason && e.reason.message) || e.reason || "promesse rejetée")); if (errors.length > 20) errors.shift(); });

  const visibleText = (p) => (p.innerText || "").replace(/\s+/g, " ").trim();
  function isBlank(p) {
    if (!p || p.querySelector(".pg-blank")) return false;
    const txt = visibleText(p);
    const hasControls = p.querySelectorAll("button:not([hidden]), input:not([type=hidden]), canvas, select, textarea, iframe, img").length;
    return txt.length < 40 && hasControls < 2 || /^(Chargement|Vérification)…?$/.test(txt);
  }

  async function diagnose(p) {
    let h = null;
    try { h = await (await fetch("/health", { cache: "no-store" })).json(); } catch (_) {}
    if (!h) return "Le serveur NoctysAI ne répond pas. Il redémarre peut-être : attends quelques secondes.";
    if (h.running && h.version && h.running !== h.version)
      return `Le serveur tourne encore en ${h.running} alors que la ${h.version} est installée : redémarre-le pour activer cette page.`;
    if (errors.length) return "Une erreur a empêché la page de s'afficher : " + errors[errors.length - 1].slice(0, 160);
    return "Cette page n'a rien affiché. Réessaie ; si ça continue, redémarre le serveur.";
  }

  async function guard(name) {
    const p = document.getElementById("panel-" + name);
    if (!p) return;
    await new Promise(r => setTimeout(r, 3500));
    if (!p.classList.contains("active") || !isBlank(p)) return;
    const box = document.createElement("div"); box.className = "pg-blank"; box.setAttribute("role", "alert");
    const t = document.createElement("p"); t.textContent = await diagnose(p);
    const acts = document.createElement("div"); acts.className = "pg-acts";
    const retry = document.createElement("button"); retry.type = "button"; retry.className = "btn-sm"; retry.textContent = "Réessayer";
    retry.addEventListener("click", () => location.reload());
    const rs = document.createElement("button"); rs.type = "button"; rs.className = "ghost-btn btn-sm"; rs.textContent = "Redémarrer le serveur";
    rs.addEventListener("click", async () => {
      rs.disabled = true; rs.textContent = "Redémarrage…";
      try { await fetch("/selfedit/restart", { method: "POST", headers: { "X-Agent-UI": "1" } }); } catch (_) {}
      setTimeout(() => location.reload(), 8000);
    });
    acts.append(retry, rs);
    box.append(t, acts);
    (p.querySelector(".panel-inner") || p).prepend(box);
  }

  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest(".rail-btn[data-tab]");
    if (b) guard(b.dataset.tab);
  }, true);
  window.PanelGuard = { check: guard, errors };
})();
