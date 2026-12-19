// ===================================================================================
// Copie des préférences de l'interface sur le serveur (memory/interface.json) : thème, fond, panneaux, nouveautés vues…
// Dans une nouvelle fenêtre (application native, autre navigateur, profil vidé), elles sont remises automatiquement.
// ===================================================================================
(() => {
  const SKIP = /^(prefsRestoredAt|__|debug)/;
  const H = { "Content-Type": "application/json", "X-Agent-UI": "1" };
  function snapshot() {
    const items = {};
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && !SKIP.test(k)) items[k] = localStorage.getItem(k); } } catch (_) {}
    return items;
  }
  let last = "";
  async function push() {
    const items = snapshot(); const s = JSON.stringify(items);
    if (s === last || Object.keys(items).length < 3) return;
    last = s;
    try { await fetch("/ui/prefs", { method: "POST", headers: H, body: JSON.stringify({ items }), keepalive: s.length < 60000 }); } catch (_) {}
  }
  async function restore() {
    let count = 0; try { count = localStorage.length; } catch (_) { return; }
    if (count > 4 || localStorage.getItem("prefsRestoredAt")) return;      // profil déjà rempli : rien à faire
    let d; try { d = await (await fetch("/ui/prefs", { cache: "no-store" })).json(); } catch (_) { return; }
    const items = d && d.items || {};
    if (Object.keys(items).length < 3) return;
    try { Object.entries(items).forEach(([k, v]) => localStorage.setItem(k, v)); localStorage.setItem("prefsRestoredAt", String(Date.now())); } catch (_) { return; }
    location.reload();
  }
  restore();
  setTimeout(push, 8000);
  setInterval(push, 60000);
  addEventListener("pagehide", push);
})();
