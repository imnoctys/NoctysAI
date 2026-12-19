// ===================================================================================
// Thèmes réactifs (désactivés par défaut, réglables dans la palette de commandes et la galerie de thèmes) :
// - l'accent suit l'émotion du personnage ;
// - le fond accélère quand une musique passe ;
// - les couleurs se réchauffent au crépuscule et s'adoucissent la nuit.
// Rien n'est enregistré dans le thème : on retire tout dès qu'on coupe l'option.
// ===================================================================================
(() => {
  const root = document.documentElement;
  const get = (k) => { try { return localStorage.getItem(k) === "1"; } catch (_) { return false; } };
  const set = (k, v) => { try { localStorage.setItem(k, v ? "1" : "0"); } catch (_) {} };
  const EMO = { joie: "#ffd166", tristesse: "#6c8cff", colere: "#ff4d4d", peur: "#9b8cff", surprise: "#ffb84d", tendresse: "#ff8fc7",
                fierte: "#c08bff", gene: "#ff9aa2", ennui: "#8a94a6", curiosite: "#4dd8ff" };
  let timer = null, lastEmo = "", musicOn = false;

  async function tick() {
    if (document.hidden) return;
    if (get("rxEmotion")) {
      try {
        const e = await (await fetch("/emotions")).json();
        const c = EMO[e.dominant];
        if (c && e.dominant !== lastEmo) { root.style.setProperty("--accent", c); root.style.setProperty("--fx-a", c); lastEmo = e.dominant; }
        if (!c && lastEmo) { root.style.removeProperty("--accent"); root.style.removeProperty("--fx-a"); lastEmo = ""; }
      } catch (_) {}
    }
    if (get("rxMusic")) {
      try {
        const m = await (await fetch("/music/now")).json();
        const playing = !!(m && (m.playing || (m.track && m.track.playing) || m.title));
        if (playing !== musicOn) { musicOn = playing; window.setBgSpeed && window.setBgSpeed(playing ? 1.8 : (parseFloat(localStorage.getItem("bgSpeed")) || 1)); }
      } catch (_) {}
    }
    if (get("rxTime")) {
      const h = new Date().getHours() + new Date().getMinutes() / 60;
      const warm = h >= 17 && h < 21 ? Math.sin((h - 17) / 4 * Math.PI) : 0;           // crépuscule
      const night = h >= 23 || h < 6 ? 1 : 0;
      root.style.filter = night ? "saturate(.82) brightness(.94)" : warm ? `sepia(${(warm * 0.18).toFixed(2)}) saturate(${(1 + warm * 0.15).toFixed(2)})` : "";
    }
  }
  function restart() {
    clearInterval(timer);
    if (!get("rxEmotion") && lastEmo) { root.style.removeProperty("--accent"); root.style.removeProperty("--fx-a"); lastEmo = ""; }
    if (!get("rxMusic") && musicOn) { musicOn = false; window.setBgSpeed && window.setBgSpeed(parseFloat(localStorage.getItem("bgSpeed")) || 1); }
    if (!get("rxTime")) root.style.filter = "";
    if (get("rxEmotion") || get("rxMusic") || get("rxTime")) { tick(); timer = setInterval(tick, 15000); }
  }
  const OPTS = [["rxEmotion", "L'accent suit l'émotion du personnage"], ["rxMusic", "Le fond accélère quand une musique passe"], ["rxTime", "Couleurs selon l'heure (crépuscule, nuit)"]];
  function toggle(k) { set(k, !get(k)); restart(); window.toast && window.toast(OPTS.find(o => o[0] === k)[1] + (get(k) ? " : activé" : " : désactivé"), "info"); }
  window.ReactiveTheme = { OPTS, get, toggle };
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat(OPTS.map(([k, l]) => ({ group: "Thème", icon: "◐", label: "Thème réactif : " + l.toLowerCase(), run: () => toggle(k) })));
  // cases à cocher dans la galerie de thèmes, quand elle s'ouvre
  new MutationObserver(() => {
    const top = document.querySelector("#themes .tg-bar-top");
    if (!top || top.querySelector(".rx-opts")) return;
    const box = document.createElement("div"); box.className = "rx-opts";
    OPTS.forEach(([k, l]) => {
      const lab = document.createElement("label"); const cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = get(k);
      cb.addEventListener("change", () => toggle(k)); lab.append(cb, " " + l); box.append(lab);
    });
    top.append(box);
  }).observe(document.getElementById("themes") || document.body, { childList: true, subtree: true });
  restart();
})();
