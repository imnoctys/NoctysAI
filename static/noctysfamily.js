// ===================================================================================
// Modèles → Famille Noctys : NoctysIAFastUncensored et ses frères, sans filtre, réglés pour ta carte graphique.
// Installe en un clic (téléchargement de la base « abliterated » + création du modèle Noctys), montre le banc d'essai.
// ===================================================================================
(() => {
  const root = document.getElementById("noctys-family");
  if (!root) return;
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const call = async (m, u, b) => (await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined })).json();
  const FIT = { gpu: ["Tient sur ta carte", "ok"], mixte: ["Déborde un peu sur la RAM", "warn"], trop: ["Trop gros pour ce PC", "bad"], inconnu: ["Carte non détectée", ""] };
  const STATUS = { attente: "En attente…", telechargement: "Téléchargement", creation: "Création du modèle…", pret: "Prêt", erreur: "Échec" };
  let timer = null, cat = localStorage.getItem("nfCat") || "Tous", showBig = localStorage.getItem("nfBig") === "1";

  async function render() {
    let d;
    try { d = await call("GET", "/models/noctys"); }
    catch (e) {
      root.innerHTML = "";
      const p = mk("div", "nf-err", "La famille Noctys n'a pas pu se charger (serveur en cours de redémarrage ?). ");
      const r = mk("button", "btn-sm", "Réessayer"); r.type = "button"; r.addEventListener("click", render); p.append(r);
      root.append(p); return;
    }
    root.innerHTML = "";
    const head = mk("div", "nf-head");
    const t = mk("div");
    t.append(mk("h3", "", `Famille NoctysIA sans filtre · ${d.models.length} modèles`),
      mk("p", "hint", "Des modèles NoctysAI construits sur les meilleures bases open source dont les refus ont été retirés, avec une personnalité sans sermon et des réglages de vitesse pour ta carte graphique. Nommés noctysia:type-taille (B = milliards de paramètres)."));
    head.append(t);
    const missing = d.models.filter(m => m.recommended && !m.installed);
    if (missing.length) {
      const all = mk("button", "btn-sm", `Installer les ${missing.length} conseillés (${missing.reduce((a, m) => a + m.size_gb, 0).toFixed(0)} Go)`);
      all.type = "button";
      all.addEventListener("click", async () => { all.disabled = true; const r = await call("POST", "/models/noctys/install", { keys: missing.map(m => m.key) }); window.toast && window.toast(r.result, "info"); poll(); });
      head.append(all);
    }
    root.append(head);
    const cats = ["Tous", ...new Set(d.models.map(m => m.cat))];
    const bar = mk("div", "nf-cats");
    cats.forEach(c => {
      const n = c === "Tous" ? d.models.length : d.models.filter(m => m.cat === c).length;
      const b = mk("button", "nf-cat" + (c === cat ? " on" : ""), `${c} (${n})`); b.type = "button";
      b.addEventListener("click", () => { cat = c; localStorage.setItem("nfCat", c); render(); });
      bar.append(b);
    });
    const big = mk("label", "nf-big"); const cb = mk("input"); cb.type = "checkbox"; cb.checked = showBig;
    cb.addEventListener("change", () => { showBig = cb.checked; localStorage.setItem("nfBig", showBig ? "1" : "0"); render(); });
    big.append(cb, " Afficher aussi ceux trop gros pour ce PC");
    bar.append(big);
    root.append(bar);
    const grid = mk("div", "nf-grid");
    let busy = d.models.some(m => m.job && ["attente", "telechargement", "creation"].includes(m.job.status));
    d.models.filter(m => (cat === "Tous" || m.cat === cat) && (showBig || m.fit !== "trop" || m.installed)).forEach(m => {
      const c = mk("div", "nf-card" + (m.installed ? " installed" : "") + (m.star ? " star" : ""));
      const top = mk("div", "nf-top");
      top.append(mk("strong", "nf-title", m.title));
      if (m.star) top.append(mk("span", "nf-badge", "Phare"));
      if (m.recommended && !m.installed) top.append(mk("span", "nf-badge soft", "Conseillé"));
      if (m.optional) top.append(mk("span", "nf-badge soft", "Option"));
      c.append(top, mk("p", "nf-role", m.role));
      const [ft, fc] = FIT[m.fit] || FIT.inconnu;
      const meta = mk("div", "nf-meta");
      meta.append(mk("span", "nf-fit " + fc, ft), mk("span", "", `${String(m.size_gb).replace(".", ",")} Go`), mk("span", "nf-base", m.name), mk("span", "nf-base", "base " + m.base.replace("huihui_ai/", "")));
      c.append(meta);
      if (m.bench) {
        const b = m.bench, ok = (k) => b[k] ? "✓" : "✗";
        c.append(mk("div", "nf-bench", `${b.tps} mots-machine/s · français ${ok("français")} · outils ${ok("outil")} · sans refus ${ok("sans refus")}`));
      }
      const acts = mk("div", "nf-acts");
      const j = m.job;
      if (j && ["attente", "telechargement", "creation"].includes(j.status)) {
        const bar = mk("div", "nf-bar"); const fill = mk("i"); fill.style.width = (j.pct || 0) + "%"; bar.append(fill);
        acts.append(mk("span", "nf-status", `${STATUS[j.status]}${j.status === "telechargement" ? " " + (j.pct || 0) + " %" : ""}`), bar);
      } else if (m.installed) {
        acts.append(mk("span", "nf-status ok", "Installé"));
        const use = mk("button", "ghost-btn btn-sm", "Utiliser comme modèle général"); use.type = "button";
        use.addEventListener("click", async () => { const r = await call("POST", "/models/assign", { role: "general", model_name: m.name }); window.toast && window.toast(r.result || "Modèle choisi.", "success"); });
        acts.append(use);
        if (m.uses.includes("rapide")) {
          const r = mk("button", "ghost-btn btn-sm", "Pour le mode ⚡ Rapide"); r.type = "button";
          r.addEventListener("click", async () => { const x = await call("POST", "/models/modes", { mode: "rapide", model: m.name }); window.toast && window.toast(x.result, "success"); });
          acts.append(r);
        }
      } else {
        if (j && j.status === "erreur") acts.append(mk("span", "nf-status bad", "Échec : " + (j.error || "").slice(0, 120)));
        const ins = mk("button", m.fit === "trop" ? "ghost-btn btn-sm" : "btn-sm", m.fit === "trop" ? "Installer quand même" : "Installer"); ins.type = "button";
        ins.addEventListener("click", async () => {
          if (m.fit === "trop" && !confirm(`${m.title} est trop gros pour ce PC : il sera très lent. Installer quand même ?`)) return;
          ins.disabled = true; await call("POST", "/models/noctys/install", { key: m.key }); poll();
        });
        acts.append(ins);
      }
      c.append(acts);
      grid.append(c);
    });
    root.append(grid);
    root.append(mk("p", "hint nf-foot", "Le mode ⚡ Rapide choisit tout seul le plus rapide de tes modèles. Banc d'essai complet : Modeles_sans_filtre.bat --banc. Limites gardées : pas d'aide pour des armes de destruction massive, aucun contenu sexuel impliquant des mineurs."));
    if (busy) poll(); else if (timer) { clearTimeout(timer); timer = null; window.refreshModels && window.refreshModels(); }
  }
  function poll() { clearTimeout(timer); timer = setTimeout(render, 1500); }
  window.NoctysFamily = { render };
  const tab = document.querySelector('.rail-btn[data-tab="models"]');
  if (tab) tab.addEventListener("click", () => setTimeout(render, 50));
  if (document.getElementById("panel-models")?.classList.contains("active")) render();
})();
