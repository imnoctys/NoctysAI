// ===================================================================================
// Réseau : si le serveur ne répond plus (plantage, redémarrage, PC qui sort de veille), on ne laisse plus
// des pages vides. Les lectures (GET) sont réessayées toutes seules, un bandeau indique la reconnexion,
// et chaque page se recharge quand le serveur revient (événement « agent:reconnected »).
// ===================================================================================
(function () {
  const nativeFetch = window.fetch.bind(window);
  let down = false, pinger = null, banner = null;

  function sameOrigin(input) {
    try {
      const url = new URL(typeof input === "string" ? input : input.url, location.href);
      return url.origin === location.origin;
    } catch { return false; }
  }

  function showBanner(on) {
    if (!banner) {
      banner = document.createElement("div");
      banner.className = "net-banner";
      banner.setAttribute("role", "status");
      banner.innerHTML = '<span class="net-dot"></span><span class="net-text"></span>';
      const go = () => document.body && document.body.appendChild(banner);
      document.body ? go() : document.addEventListener("DOMContentLoaded", go);
    }
    banner.querySelector(".net-text").textContent =
      "Le serveur de l'IA ne répond pas — reconnexion automatique…";
    banner.classList.toggle("on", on);
  }

  function markDown() {
    if (down) return;
    down = true;
    showBanner(true);
    clearInterval(pinger);
    pinger = setInterval(async () => {
      try {
        const r = await nativeFetch("/health", { cache: "no-store" });
        if (r.ok) markUp();
      } catch { /* toujours hors ligne */ }
    }, 2000);
  }

  function markUp() {
    if (!down) return;
    down = false;
    clearInterval(pinger);
    showBanner(false);
    window.dispatchEvent(new CustomEvent("agent:reconnected"));
  }

  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

  window.fetch = async function (input, init) {
    if (!sameOrigin(input)) return nativeFetch(input, init);
    const method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
    const retries = method === "GET" ? 3 : 0;   // une action (POST…) n'est jamais rejouée toute seule
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await nativeFetch(input, init);
        if (down) markUp();
        return res;
      } catch (err) {
        if (err && err.name === "AbortError") throw err;
        if (attempt >= retries) { markDown(); throw new Error("Le serveur de l'IA ne répond pas (redémarrage en cours ?). Réessaie dans un instant."); }
        await sleep([700, 1600, 3200][attempt]);
      }
    }
  };

  // Quand le serveur revient : on rafraîchit la page affichée (les modules écoutent l'événement)
  window.addEventListener("agent:reconnected", () => {
    if (typeof window.toast === "function") window.toast("Reconnecté au serveur.", "success");
    const active = document.querySelector(".rail-btn.active");
    if (active) active.click();
  });
  window.AgentNet = { isDown: () => down };
})();
