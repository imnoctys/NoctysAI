// ===================================================================================
// Photos d'avancement de la VM : quand l'IA construit ou teste un programme dans son bureau Linux, chaque capture
// arrive tout de suite dans le panneau d'activité (vignette cliquable) et en bandeau au-dessus de la zone de message.
// ===================================================================================
(() => {
  const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const url = (p) => "/workspace/raw?path=" + encodeURIComponent(p);
  let strip = null, hideT = null;
  function viewer(src, cap) {
    const ov = mk("div", "vmp-view"); ov.setAttribute("role", "dialog"); ov.setAttribute("aria-label", cap);
    const img = mk("img"); img.src = src; img.alt = cap;
    ov.append(img, mk("p", "", cap));
    ov.addEventListener("click", () => ov.remove());
    document.addEventListener("keydown", function esc(e) { if (e.key === "Escape") { ov.remove(); document.removeEventListener("keydown", esc); } });
    document.body.append(ov);
  }
  function show(p) {
    const src = url(p.path);
    // 1) panneau d'activité
    const log = document.getElementById("activity-log");
    if (log) {
      const it = mk("div", "activity-item vmp-item");
      it.append(mk("strong", "", "📸 " + (p.caption || "Écran de la VM")));
      const img = mk("img", "vmp-thumb"); img.src = src; img.alt = p.caption || ""; img.loading = "lazy";
      img.addEventListener("click", (e) => { e.stopPropagation(); viewer(src, p.caption || ""); });
      it.append(img);
      const follow = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
      log.append(it);
      if (follow) log.scrollTop = log.scrollHeight;
    }
    // 2) bandeau au-dessus du message (visible même si le panneau d'activité est fermé)
    if (!strip) {
      strip = mk("div", "vmp-strip"); strip.setAttribute("aria-live", "polite");
      const zone = document.querySelector(".composer") || document.body;
      zone.parentNode ? zone.parentNode.insertBefore(strip, zone) : document.body.append(strip);
    }
    const card = mk("button", "vmp-card"); card.type = "button"; card.title = p.caption || "";
    const im = mk("img"); im.src = src; im.alt = "";
    card.append(im, mk("span", "", p.caption || "Écran de la VM"));
    card.addEventListener("click", () => viewer(src, p.caption || ""));
    strip.append(card);
    while (strip.children.length > 6) strip.firstChild.remove();
    strip.classList.add("on");
    clearTimeout(hideT); hideT = setTimeout(() => strip && strip.classList.remove("on"), 45000);
  }
  const prev = window.handleExtraEvent;
  window.handleExtraEvent = function (msg) {
    if (msg && msg.type === "vm_shot" && msg.payload) { show(msg.payload); return true; }
    if (msg && msg.type === "idle" && strip) { clearTimeout(hideT); hideT = setTimeout(() => strip && strip.classList.remove("on"), 15000); }
    return prev ? prev(msg) : false;
  };
  window.VMPhotos = { show };
})();
