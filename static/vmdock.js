// ===================================================================================
// Bureau de l'IA à côté du chat : la machine virtuelle en direct dans un panneau (sans quitter la conversation),
// avec démarrer/arrêter, applications en un clic, barre d'adresse pour son navigateur, plein écran.
// S'ouvre tout seul quand l'IA se met à travailler dans la VM (bouton « Regarder en direct »).
// ===================================================================================
(function () {
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  async function api(method, url, body) {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return r.json();
  }
  const svg = (p) => `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  let dock = null, timer = null, lastUrl = "";

  function build() {
    dock = el("aside", "canvas-panel vm-dock");
    dock.setAttribute("aria-label", "Bureau de l'IA");
    dock.innerHTML = `
      <div class="cv-resize" title="Glisse pour redimensionner"></div>
      <header class="cv-head">
        <span class="vd-dot"></span><strong class="cv-title">Bureau de l'IA</strong>
        <span class="vd-state hint">…</span>
        <span class="cv-spacer"></span>
        <button type="button" class="cv-ic" data-a="power" title="Démarrer / arrêter la VM">${svg('<path d="M12 3v9"/><path d="M6.3 7a8 8 0 1 0 11.4 0"/>')}</button>
        <button type="button" class="cv-ic" data-a="full" title="Plein écran">${svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>')}</button>
        <button type="button" class="cv-ic" data-a="tab" title="Ouvrir l'onglet Machine virtuelle complet">${svg('<path d="M14 4h6v6M20 4l-9 9"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>')}</button>
        <button type="button" class="cv-ic cv-close" data-a="close" title="Fermer (Échap)">×</button>
      </header>
      <div class="vd-bar">
        <form class="vd-url"><input type="text" placeholder="Ouvrir un site dans le navigateur de la VM (ex. github.com)" aria-label="Adresse"><button type="submit">Ouvrir</button></form>
        <div class="vd-apps">
          <button type="button" data-app="chromium" title="Navigateur">${svg('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>')}</button>
          <button type="button" data-app="terminal" title="Terminal">${svg('<path d="M4 17l6-5-6-5M12 19h8"/>')}</button>
          <button type="button" data-app="files" title="Fichiers">${svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>')}</button>
          <button type="button" data-app="vscode" title="VS Code">${svg('<path d="M16 3l5 3v12l-5 3L6 12z"/><path d="M6 12L3 9.5M6 12l-3 2.5"/>')}</button>
        </div>
      </div>
      <div class="vd-body"><div class="vd-empty"><p class="vd-msg">La machine virtuelle est éteinte.</p><button type="button" class="vd-start">Démarrer la VM</button>
        <p class="hint">Un bureau Linux isolé où l'IA peut tout faire sans toucher à ton PC. Tu la regardes ici, et tu peux prendre la souris quand elle te le demande.</p></div>
        <iframe class="vd-frame" title="Écran de la machine virtuelle" hidden></iframe></div>`;
    document.body.appendChild(dock);
    dock.querySelectorAll("[data-a]").forEach(b => b.addEventListener("click", () => act(b.dataset.a)));
    dock.querySelector(".vd-start").addEventListener("click", () => act("start"));
    dock.querySelectorAll("[data-app]").forEach(b => b.addEventListener("click", async () => {
      const r = await api("POST", "/vm/open", { app: b.dataset.app });
      toast(r.result || r.error, r.error ? "error" : "info");
    }));
    dock.querySelector(".vd-url").addEventListener("submit", async (e) => {
      e.preventDefault();
      const i = dock.querySelector(".vd-url input");
      if (!i.value.trim()) return;
      const r = await api("POST", "/vm/web", { url: i.value.trim() });
      toast(r.result || r.error, r.error ? "error" : "info");
      refresh();
    });
    const grip = dock.querySelector(".cv-resize");
    grip.addEventListener("pointerdown", (e) => {
      e.preventDefault(); grip.setPointerCapture(e.pointerId); dock.classList.add("resizing");
      const move = (ev) => { dock.style.width = Math.max(380, Math.min(innerWidth - 300, innerWidth - ev.clientX)) + "px"; };
      const up = () => { grip.removeEventListener("pointermove", move); dock.classList.remove("resizing"); try { localStorage.setItem("vmDockW", dock.style.width); } catch (_) {} };
      grip.addEventListener("pointermove", move); grip.addEventListener("pointerup", up, { once: true });
    });
    try { dock.style.width = localStorage.getItem("vmDockW") || ""; } catch (_) {}
  }

  async function refresh() {
    if (!dock) return;
    let st = {};
    try { st = await api("GET", "/vm/status"); } catch (_) {}
    const on = !!st.running, ready = !!st.ready;
    dock.classList.toggle("on", on);
    dock.querySelector(".vd-state").textContent = st.build && st.build.status === "running" ? "construction en cours…" : on ? (ready ? "allumée" : "démarrage…") : "éteinte";
    const frame = dock.querySelector(".vd-frame"), empty = dock.querySelector(".vd-empty");
    if (on && st.vnc_web_url) {
      if (lastUrl !== st.vnc_web_url) { frame.src = st.vnc_web_url; lastUrl = st.vnc_web_url; }
      frame.hidden = false; empty.hidden = true;
    } else {
      frame.hidden = true; empty.hidden = false; lastUrl = ""; frame.removeAttribute("src");
      dock.querySelector(".vd-msg").textContent = st.build && st.build.status === "running"
        ? "Construction du bureau virtuel (première fois, 10 à 20 min)…" : "La machine virtuelle est éteinte.";
    }
  }
  async function act(a) {
    if (a === "close") return close();
    if (a === "tab") { close(); document.querySelector('.rail-btn[data-tab="vm"]')?.click(); return; }
    if (a === "full") { const f = dock.querySelector(".vd-frame"); if (!f.hidden) (f.requestFullscreen || f.webkitRequestFullscreen)?.call(f); return; }
    if (a === "start" || (a === "power" && !dock.classList.contains("on"))) {
      dock.querySelector(".vd-msg").textContent = "Démarrage…";
      const r = await api("POST", "/vm/start");
      toast(r.result || r.error, r.error ? "error" : "info");
    } else if (a === "power") {
      if (!confirm("Arrêter la machine virtuelle ? (ses fichiers sont gardés)")) return;
      await api("POST", "/vm/stop");
    }
    setTimeout(refresh, 1500); setTimeout(refresh, 5000);
  }
  function open() {
    if (!dock) build();
    document.querySelector(".canvas-panel.visible:not(.vm-dock)")?.classList.remove("visible");
    requestAnimationFrame(() => dock.classList.add("visible"));
    refresh();
    clearInterval(timer); timer = setInterval(refresh, 8000);
  }
  function close() { if (!dock) return; dock.classList.remove("visible", "full"); clearInterval(timer); }

  // Bouton dans la barre du haut, à côté de « Activité »
  const anchor = document.getElementById("activity-toggle");
  if (anchor) {
    const b = el("button", "icon-btn vd-toggle"); b.type = "button"; b.title = "Bureau de l'IA (machine virtuelle) à côté du chat";
    b.setAttribute("aria-label", "Bureau de l'IA");
    b.innerHTML = svg('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>');
    b.addEventListener("click", () => { autoOpened = false; dock && dock.classList.contains("visible") ? close() : open(); });
    anchor.before(b);
  }
  // « Regarder en direct » dans la conversation ouvre ce panneau plutôt que l'onglet
  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".vm-pill button");
    if (btn) { e.preventDefault(); e.stopImmediatePropagation(); open(); }
  }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && dock && dock.classList.contains("visible") && !document.fullscreenElement) close(); });
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Machine virtuelle", icon: "🖥", label: "Bureau de l'IA à côté du chat", run: open },
    { group: "Machine virtuelle", icon: "🖥", label: "Ouvrir le bureau tout seul quand l'IA travaille dedans (oui/non)", run: () => {
      const on = (localStorage.getItem("vmDockAuto") || "1") === "1"; localStorage.setItem("vmDockAuto", on ? "0" : "1");
      toast(on ? "Le bureau ne s'ouvrira plus tout seul." : "Le bureau s'ouvrira dès que l'IA travaille dans la VM.", "info"); } },
  ]);
  // Ouverture automatique : dès que l'IA agit dans sa VM ou son navigateur, le bureau s'affiche à côté du chat
  // (désactivable : localStorage vmDockAuto = "0")
  const prevExtra = window.handleExtraEvent;
  let autoShown = 0, autoOpened = false;
  // Ouvert tout seul : il se range quand tu changes d'onglet (ouvert par toi : il reste)
  document.addEventListener("click", (e) => {
    const r = e.target.closest(".rail-btn[data-tab]");
    if (r && r.dataset.tab !== "chat" && autoOpened) { autoOpened = false; close(); }
  }, true);
  window.handleExtraEvent = function (msg) {
    try {
      const auto = (localStorage.getItem("vmDockAuto") || "1") === "1";
      const t = msg && msg.type, tool = t === "tool_start" && msg.payload && msg.payload.tool;
      const vmTool = tool && /^(vm_|web_)/.test(tool) && !/^vm_status$/.test(tool);
      const onChat = !!document.querySelector("#panel-chat.active");
      if (auto && onChat && (vmTool || t === "vm_active") && (!dock || !dock.classList.contains("visible")) && Date.now() - autoShown > 20000) {
        autoShown = Date.now(); open(); autoOpened = true;
      } else if (vmTool && dock && dock.classList.contains("visible")) { setTimeout(refresh, 1200); }
    } catch (_) {}
    return prevExtra ? prevExtra(msg) : false;
  };
  window.VmDock = { open, close, refresh };
})();
