// ===================================================================================
// Panneau Activité déplaçable : à droite, à gauche ou en fenêtre flottante qu'on glisse où on veut ;
// largeur réglable à la souris ; bouton « ↓ Nouveau » quand on a remonté pour lire.
// ===================================================================================
(function () {
  const act = document.getElementById("activity"), log = document.getElementById("activity-log");
  const head = act && act.querySelector(".activity-head");
  if (!act || !head) return;
  const app = document.querySelector(".app");
  const get = (k, d) => { try { return localStorage.getItem(k) || d; } catch (_) { return d; } };
  const put = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
  const svg = (p) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;

  // Boutons d'en-tête
  const tools = document.createElement("div"); tools.className = "act-tools";
  const SIDES = [
    ["left", "Coller à gauche du chat", svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>')],
    ["right", "Coller à droite du chat", svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>')],
    ["float", "Fenêtre flottante (glisse l'en-tête pour la déplacer)", svg('<rect x="7" y="7" width="13" height="12" rx="2"/><path d="M4 15V6a2 2 0 0 1 2-2h9"/>')],
  ];
  SIDES.forEach(([k, t, ic]) => {
    const b = document.createElement("button"); b.type = "button"; b.className = "act-side"; b.dataset.side = k; b.title = t; b.setAttribute("aria-label", t); b.innerHTML = ic;
    b.addEventListener("click", () => setSide(k)); tools.appendChild(b);
  });
  const clear = document.getElementById("activity-clear");
  head.insertBefore(tools, clear);
  const close = document.createElement("button"); close.type = "button"; close.className = "act-side act-close"; close.title = "Fermer"; close.textContent = "×";
  close.addEventListener("click", () => document.getElementById("activity-toggle")?.click());
  head.appendChild(close);

  // Poignée de redimensionnement
  const grip = document.createElement("div"); grip.className = "act-grip"; grip.title = "Glisse pour changer la largeur";
  act.appendChild(grip);
  grip.addEventListener("pointerdown", (e) => {
    e.preventDefault(); grip.setPointerCapture(e.pointerId); act.classList.add("resizing");
    const side = act.dataset.side, r0 = act.getBoundingClientRect(), x0 = e.clientX;
    const move = (ev) => {
      const dx = ev.clientX - x0;
      const w = Math.max(260, Math.min(760, side === "left" ? r0.width + dx : r0.width - dx));
      document.documentElement.style.setProperty("--act-w", w + "px");
    };
    const up = () => { grip.removeEventListener("pointermove", move); act.classList.remove("resizing"); put("actW", getComputedStyle(document.documentElement).getPropertyValue("--act-w").trim()); };
    grip.addEventListener("pointermove", move); grip.addEventListener("pointerup", up, { once: true });
  });

  // Déplacement de la fenêtre flottante par l'en-tête
  head.addEventListener("pointerdown", (e) => {
    if (act.dataset.side !== "float" || e.target.closest("button")) return;
    e.preventDefault(); head.setPointerCapture(e.pointerId);
    const r = act.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
    const move = (ev) => {
      const x = Math.max(0, Math.min(innerWidth - 120, ev.clientX - ox)), y = Math.max(0, Math.min(innerHeight - 60, ev.clientY - oy));
      act.style.left = x + "px"; act.style.top = y + "px";
    };
    const up = () => { head.removeEventListener("pointermove", move); put("actPos", JSON.stringify([parseInt(act.style.left), parseInt(act.style.top)])); };
    head.addEventListener("pointermove", move); head.addEventListener("pointerup", up, { once: true });
  });

  function setSide(side, start) {
    act.dataset.side = side; put("actSide", side);
    app && app.classList.toggle("act-left", side === "left");
    app && app.classList.toggle("act-float", side === "float");
    tools.querySelectorAll(".act-side").forEach(b => b.classList.toggle("on", b.dataset.side === side));
    if (side === "float") {
      let pos = null; try { pos = JSON.parse(get("actPos", "null")); } catch (_) {}
      const [x, y] = pos || [innerWidth - 420, 90];
      act.style.left = Math.min(Math.max(0, x), innerWidth - 200) + "px"; act.style.top = Math.min(Math.max(0, y), innerHeight - 120) + "px";
    } else { act.style.left = ""; act.style.top = ""; }
    if (!start && app && app.classList.contains("activity-closed")) document.getElementById("activity-toggle")?.click();
  }

  // « ↓ Nouveau » quand des événements arrivent pendant qu'on lit plus haut
  const jump = document.createElement("button"); jump.type = "button"; jump.className = "act-jump"; jump.textContent = "↓ Nouveau"; jump.hidden = true;
  act.appendChild(jump);
  jump.addEventListener("click", () => { log.scrollTo({ top: log.scrollHeight, behavior: "smooth" }); jump.hidden = true; });
  document.addEventListener("activity-new", () => { jump.hidden = false; });
  log.addEventListener("scroll", () => { if (log.scrollHeight - log.scrollTop - log.clientHeight < 60) jump.hidden = true; }, { passive: true });

  const w = get("actW", ""); if (w) document.documentElement.style.setProperty("--act-w", w);
  setSide(get("actSide", "right"), true);      // au démarrage : replacé, sans rouvrir un panneau que tu avais fermé
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Affichage", icon: "≋", label: "Activité à gauche", run: () => setSide("left") },
    { group: "Affichage", icon: "≋", label: "Activité à droite", run: () => setSide("right") },
    { group: "Affichage", icon: "≋", label: "Activité en fenêtre flottante", run: () => setSide("float") },
  ]);
  window.ActivityDock = { setSide };
})();
