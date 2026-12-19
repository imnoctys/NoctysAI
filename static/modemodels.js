// Modèles → « Modèle par mode » : Rapide prend un modèle rapide ET intelligent, Ultra le plus fort, Auto l'habituel.
// Automatique par défaut (vitesse mesurée sur ton PC + intelligence), ou choix exact avec le sélecteur complet.
(function () {
  const box = document.getElementById("mdl-modes");
  if (!box) return;
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const MODES = [["rapide", "⚡ Rapide", "Réponses immédiates : un modèle rapide mais malin."], ["auto", "◐ Auto", "Le modèle habituel, qui s'adapte."], ["ultra", "✦ Ultra", "Précision maximale : le plus fort qui tient en mémoire."]];
  async function load() {
    let d; try { d = await (await fetch("/models/modes")).json(); } catch (_) { return; }
    box.innerHTML = "";
    MODES.forEach(([k, title, desc]) => {
      const m = (d.modes || {})[k] || {};
      const c = el("article", "mm-card" + (m.manual ? " manual" : ""));
      c.append(el("b", "", title), el("small", "", desc));
      const row = el("div", "mm-row");
      if (window.ModelPicker) {
        const b = ModelPicker.button(m.model || "", async (id) => { await fetch("/models/modes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: k, model: id }) }); load(); });
        row.appendChild(b);
      }
      if (m.manual) { const a = el("button", "btn-ghost-sm", "Automatique"); a.type = "button"; a.title = "Laisser l'app choisir";
        a.addEventListener("click", async () => { await fetch("/models/modes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: k, model: "" }) }); load(); }); row.appendChild(a); }
      c.append(row, el("p", "mm-why", (m.manual ? "Choisi à la main" : "Automatique") + " · " + (m.why || "")));
      const tps = Object.entries(d.speeds || {}).find(([n]) => n === m.model);
      if (tps) c.appendChild(el("span", "mm-tps", `${Math.round(tps[1])} mots-machine/s mesurés`));
      box.appendChild(c);
    });
    pilotCard();
  }
  // Pilote du navigateur (outil web_do) : un modèle qui suit bien un format JSON court
  async function pilotCard() {
    let cur = ""; try { const st = await (await fetch("/settings")).json(); cur = (st.values || st)["browser.pilot_model"] || ""; } catch (_) {}
    const c = el("article", "mm-card" + (cur ? " manual" : ""));
    c.append(el("b", "", "🌐 Pilote du navigateur"), el("small", "", "Quand l'IA fait une tâche sur un site (/web). Conseillé : qwen3 8B ou plus, ou un modèle API rapide."));
    const row = el("div", "mm-row");
    const set = async (id) => { await fetch("/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ "browser.pilot_model": id }) }); load(); };
    if (window.ModelPicker) row.appendChild(ModelPicker.button(cur || "", set));
    if (cur) { const a = el("button", "btn-ghost-sm", "Comme la conversation"); a.type = "button"; a.addEventListener("click", () => set("")); row.appendChild(a); }
    c.append(row, el("p", "mm-why", cur ? "Choisi à la main" : "Automatique · le même modèle que la conversation"));
    box.appendChild(c);
  }
  const panel = document.getElementById("panel-models");
  if (panel) new MutationObserver(() => { if (panel.classList.contains("active")) load(); }).observe(panel, { attributes: true, attributeFilter: ["class"] });
  // Le chat montre quel modèle le mode a pris
  const prev = window.handleExtraEvent;
  window.handleExtraEvent = function (msg) {
    if (msg && msg.type === "mode_model" && msg.payload) {
      const chat = document.getElementById("chat"); const p = msg.payload;
      if (chat) { const users = chat.querySelectorAll(".bubble.user"); const last = users[users.length - 1];
        const chip = el("span", "mm-chip", `${p.mode === "rapide" ? "⚡" : p.mode === "ultra" ? "✦" : "◐"} ${p.model.replace(/^api:[^:]+:/, "")}`); chip.title = "Choisi pour le mode " + p.mode + " : " + p.why;
        if (last && last.parentElement === chat) last.after(chip); }
      return true;
    }
    return prev ? prev(msg) : false;
  };
  window.ModeModels = { load };
})();
