// Vue en direct quand l'IA pilote le navigateur ou la VM depuis le chat : une petite fenêtre flottante montre l'écran
// de la VM et chaque étape (ouvrir, cliquer, taper…). « Prendre la main » : tu cliques et tapes toi-même dedans.
(function () {
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const KEY = "liveDock";
  let pref = { on: true, big: false }; try { Object.assign(pref, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (_) {}
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(pref)); } catch (_) {} };
  let dock = null, hideT = 0, url = "";
  const LABEL = { web_open: "Ouvre", web_click: "Clique", web_type: "Écrit", web_press: "Appuie", web_scroll: "Fait défiler", web_back: "Revient en arrière",
    web_snapshot: "Lit la page", web_do: "Pilote le navigateur", vm_click: "Clique", vm_type: "Écrit", vm_key: "Touche", vm_open_app: "Ouvre l'application", vm_look: "Regarde l'écran", vm_run: "Lance une commande" };
  function build() {
    dock = el("aside", "live-dock" + (pref.big ? " big" : "")); dock.setAttribute("aria-label", "L'IA navigue en direct");
    dock.innerHTML = `<header><span class="ld-dot" aria-hidden="true"></span><b>L'IA navigue</b><span class="ld-goal"></span><span class="ld-n" title="Étapes faites"></span>
      <button type="button" class="ld-b ld-stop" data-a="stop" title="Arrêter le pilote du navigateur">■ Arrêter</button>
      <button type="button" class="ld-b" data-a="size" title="Agrandir / réduire">⤢</button><button type="button" class="ld-b" data-a="tab" title="Ouvrir l'onglet Machine virtuelle">↗</button><button type="button" class="ld-b" data-a="x" title="Masquer">×</button></header>
      <div class="ld-screen"><iframe title="Écran de la VM en direct"></iframe><div class="ld-cover">Prendre la main</div></div><ol class="ld-steps" aria-live="polite"></ol>`;
    document.body.appendChild(dock);
    dock.querySelector("[data-a=x]").addEventListener("click", () => hide(true));
    dock.querySelector("[data-a=stop]").addEventListener("click", async (e) => {
      const b = e.currentTarget; b.disabled = true; b.textContent = "Arrêt…";
      try { await fetch("/web/stop", { method: "POST", headers: { "X-Agent-UI": "1" } }); step("■ Arrêt demandé"); } catch (_) {}
      setTimeout(() => { b.disabled = false; b.textContent = "■ Arrêter"; }, 4000);
    });
    dock.querySelector("[data-a=size]").addEventListener("click", () => { pref.big = !pref.big; keep(); dock.classList.toggle("big", pref.big); });
    dock.querySelector("[data-a=tab]").addEventListener("click", () => document.querySelector('.rail-btn[data-tab="vm"]')?.click());
    // l'écran est en lecture seule tant que tu ne cliques pas « Prendre la main » (évite les clics par erreur)
    dock.querySelector(".ld-cover").addEventListener("click", (e) => { e.currentTarget.hidden = true; toast("Tu as la main : clique et tape dans l'écran. L'IA voit ce que tu fais.", "info"); });
  }
  async function show(goal) {
    if (!pref.on) return;
    if (!dock) build();
    clearTimeout(hideT);
    dock.classList.add("visible");
    if (goal) dock.querySelector(".ld-goal").textContent = "— " + goal;
    if (!url) { try { const s = await (await fetch("/vm/status")).json(); if (s.vnc_web_url) url = s.vnc_web_url; } catch (_) {} }
    const f = dock.querySelector("iframe"); if (url && f.src !== url) f.src = url;
  }
  function step(text) {
    if (!dock) return;
    const ol = dock.querySelector(".ld-steps"); const li = el("li", "", text); ol.appendChild(li);
    nSteps++; const n = dock.querySelector(".ld-n"); if (n) n.textContent = nSteps + " étape" + (nSteps > 1 ? "s" : "");
    while (ol.children.length > 6) ol.firstChild.remove();
  }
  let nSteps = 0;
  function hide(now) { if (!dock) return; clearTimeout(hideT); nSteps = 0; hideT = setTimeout(() => { dock.classList.remove("visible"); dock.querySelector(".ld-steps").innerHTML = ""; dock.querySelector(".ld-cover").hidden = false; }, now ? 0 : 12000); }
  const prev = window.handleExtraEvent;
  window.handleExtraEvent = function (msg) {
    try {
      if (msg && msg.type === "tool_start" && msg.payload && /^(web_(?!search|profiles)|vm_(click|type|key|open_app|look|run|scroll|double_click|drag))/.test(msg.payload.tool)) {
        const a = msg.payload.args || {};
        show(msg.payload.tool === "web_do" ? String(a.goal || "").slice(0, 80) : "");
        step(`${LABEL[msg.payload.tool] || msg.payload.tool}${a.url ? " " + String(a.url).replace(/^https?:\/\//, "").slice(0, 40) : a.ref != null ? " [" + a.ref + "]" : a.text ? " « " + String(a.text).slice(0, 30) + " »" : ""}`);
      }
      if (msg && msg.type === "web_step" && msg.payload) {
        const p = msg.payload; show(p.goal);
        if (p.kind === "action") step(`${({ click: "Clique", type: "Écrit", press: "Appuie", scroll: "Défile", open: "Ouvre", back: "Retour", select: "Choisit", wait: "Attend", note: "📝 Note" })[p.action] || p.action}${p.ref != null ? " [" + p.ref + "]" : ""}${p.text ? " « " + p.text + " »" : ""}`);
        if (p.kind === "handoff") { step(p.reason === "captcha" ? "⚠ Vérification humaine : à toi de jouer" : p.reason === "stop" ? "■ Arrêté" : "⚠ L'IA a besoin de toi"); dock && dock.classList.add("need"); }
        if (p.kind === "done") { step("✓ Terminé"); dock && dock.classList.remove("need"); hide(false); }
      }
      if (msg && msg.type === "idle") hide(false);
    } catch (_) {}
    return prev ? prev(msg) : false;
  };
  window.LiveDock = { show, hide, setEnabled: (v) => { pref.on = !!v; keep(); if (!v) hide(true); }, enabled: () => pref.on };
})();
