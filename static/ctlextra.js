// Contrôle → « Personnage, voix et écrans » : tout ce qui est visible et audible, au même endroit que les services.
// Mode 3D, modèle 3D, chambre, lecture à voix haute, conversation vocale, double écran, studio images.
(function () {
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const sw = (checked, onChange, title) => {
    const l = el("label", "switch"); if (title) l.title = title;
    const i = el("input"); i.type = "checkbox"; i.checked = !!checked; i.addEventListener("change", () => onChange(i.checked)); l.append(i, el("span")); return l;
  };
  const btn = (label, fn, cls) => { const b = el("button", cls || "btn-secondary btn-sm", label); b.type = "button"; b.addEventListener("click", fn); return b; };
  const TINT = { "Mode 3D": "#a855f7", "Modèle 3D": "#ec4899", "Sa chambre 3D": "#f59e0b", "Lire les réponses": "#06b6d4", "Conversation vocale": "#22c55e", "Double écran": "#3b82f6", "Studio images": "#f43f5e" };
  function tile(icon, name, detail, on, ...controls) {
    const t = el("article", "ctl-tile" + (on ? " on" : ""));
    t.style.setProperty("--ct", TINT[name] || "var(--fx-a)");
    const ic = el("div", "ctl-icon ctl-emoji", icon);
    const tx = el("div", "ctl-text"); tx.append(el("strong", "", name), el("span", "", detail || ""));
    const r = el("div", "ctl-right"); controls.filter(Boolean).forEach(c => r.appendChild(c));
    t.append(ic, tx, r); return t;
  }
  async function modelName() {
    try { const id = window.Avatar && window.Avatar.config().model; if (!id || !window.VRM) return ""; const r = await window.VRM.store.get(id); return r ? r.name : ""; } catch (_) { return ""; }
  }
  let busy = false;
  async function render(wrap) {
    if (!wrap || busy) return;
    busy = true;
    try { await renderNow(wrap); } finally { busy = false; }
  }
  async function renderNow(wrap) {
    wrap.querySelector(".ctl-group.ctl-perso")?.remove();
    const sec = el("section", "ctl-group ctl-perso");
    sec.appendChild(el("h3", "", "Personnage, voix et écrans"));
    const grid = el("div", "ctl-grid"); sec.appendChild(grid);
    const A = window.Avatar, on3d = !!(A && A.on());
    const name = await modelName();
    grid.appendChild(tile("🧍", "Mode 3D", on3d ? "Ton personnage est affiché et réagit." : "Affiche ton personnage 3D à côté du chat.", on3d,
      sw(on3d, (v) => { A && A.on(v); setTimeout(() => render(wrap), 200); }, "Allumer / éteindre le mode 3D")));
    grid.appendChild(tile("🎭", "Modèle 3D", name ? `En ce moment : ${name}` : "Aucun personnage choisi.", !!name,
      btn("Changer", () => window.Market && window.Market.open("reco")), btn("Personnaliser", () => A && A.studio && A.studio(), "btn-ghost-sm")));
    const rc = (window.Room && window.Room.config()) || {};
    grid.appendChild(tile("🏠", "Sa chambre 3D", rc.on === false ? "Elle reste où tu la mets." : (rc.active_model && rc.brain !== "regles" ? `Elle vit sa vie (décidé par ${rc.active_model}).` : "Elle vit sa vie (règles simples)."), rc.on !== false,
      sw(rc.on !== false, async (v) => { await fetch("/room/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on: v }) }); window.Room && await window.Room.reload(); render(wrap); }, "Elle vit sa vie toute seule"),
      btn("Ouvrir", () => window.Room && window.Room.open())));
    let auto = false; try { auto = !!JSON.parse(localStorage.getItem("uiPrefs") || "{}").autoSpeak; } catch (_) {}
    grid.appendChild(tile("🔊", "Lire les réponses", auto ? "Chaque réponse est lue à voix haute." : "Silencieux : clique 🔊 sur une réponse pour l'écouter.", auto,
      sw(auto, (v) => { window.UiPrefs && window.UiPrefs.set("autoSpeak", v); render(wrap); }, "Lire chaque réponse automatiquement"),
      btn("Voix", () => window.VoiceStudio && window.VoiceStudio.open(), "btn-ghost-sm")));
    const vm = !!(window.VoiceMode && window.VoiceMode.on());
    grid.appendChild(tile("🎧", "Conversation vocale", vm ? "Elle t'écoute et te répond à voix haute." : "Parle-lui sans clavier, mains libres.", vm,
      sw(vm, (v) => { window.VoiceMode && (v ? window.VoiceMode.start() : window.VoiceMode.stop()); setTimeout(() => render(wrap), 300); })));
    const s2 = window.Screen2 && window.Screen2.status && window.Screen2.status();
    const s2on = !!(s2 && Date.now() - s2.at < 12000);
    grid.appendChild(tile("🖥", "Double écran", s2on ? "Ouvert sur ton deuxième écran." : "Personnage, chambre, réponses… sur un 2e écran.", s2on,
      btn(s2on ? "Fermer" : "Ouvrir", () => { if (!window.Screen2) return; s2on ? window.Screen2.close() : window.Screen2.open(); setTimeout(() => render(wrap), 800); }),
      btn("Régler", () => window.Screen2 && window.Screen2.config(), "btn-ghost-sm")));
    grid.appendChild(tile("🖼", "Studio images", "Créer des images, retoucher tes photos.", false,
      btn("Ouvrir", () => window.ImageStudio && window.ImageStudio.open())));
    wrap.prepend(sec);
  }
  const wrap = document.getElementById("ctl-groups");
  if (wrap) new MutationObserver(() => { if (!wrap.querySelector(".ctl-perso") && wrap.children.length) render(wrap); }).observe(wrap, { childList: true });
  window.ControlExtra = { render: () => render(document.getElementById("ctl-groups")) };
})();
