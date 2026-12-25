// ===================================================================================
// Modèles → Profil de la machine : Légère, Standard, Puissante ou Station de travail (détecté tout seul, modifiable).
// Règle Ollama (modèles chargés, requêtes parallèles, plusieurs cartes), le contexte et les modèles conseillés.
// ===================================================================================
(() => {
  const host = document.getElementById("mdl-machine");
  if (!host) return;
  const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const call = async (m, u, b) => (await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined })).json();
  const box = mk("section", "mt-box"); host.after(box);
  async function render() {
    let d; try { d = await call("GET", "/machine/tier"); } catch (_) { box.innerHTML = ""; return; }
    box.innerHTML = "";
    const head = mk("div", "mt-head");
    const t = mk("div"); t.append(mk("h3", "", `Profil de la machine : ${d.label}`), mk("p", "hint", `${d.forced ? "Choisi à la main" : "Détecté"} (${d.why}). ${d.desc}`));
    head.append(t); box.append(head);
    const row = mk("div", "mt-row");
    d.choices.forEach(c => {
      const b = mk("button", "mt-choice" + (c.id === d.tier ? " on" : "")); b.type = "button";
      b.append(mk("b", "", c.label), mk("small", "", c.desc));
      b.addEventListener("click", async () => {
        if (!confirm(`Passer en profil « ${c.label} » ? Ollama va redémarrer (10 à 20 s) avec les nouveaux réglages.`)) return;
        b.disabled = true; const r = await call("POST", "/machine/tier", { tier: c.id, apply: true }); window.toast && window.toast(r.result, r.ok ? "success" : "error"); render();
      });
      row.append(b);
    });
    box.append(row);
    const facts = mk("p", "hint mt-facts", `${d.gpu ? d.gpu + " · " : ""}Contexte ${d.num_ctx.toLocaleString("fr-FR")}${d.ctx_auto ? " (calculé pour ta carte et ton modèle)" : " (choisi à la main)"} · ${d.loaded} modèle(s) en mémoire · ${d.parallel} requête(s) en parallèle` +
      (d.gpus > 1 ? ` · ${d.gpus} cartes partagées` : "") + (d.team_parallel ? " · équipe de modèles en parallèle" : "") +
      (d.noctys && d.noctys.length ? ` · NoctysIA conseillés : ${d.noctys.map(x => x.title.replace("NoctysIA:", "")).join(", ")}` : ""));
    box.append(facts);
    // Effets de l'interface : automatiques (selon la carte et la fluidité mesurée), complets ou légers
    const fx = mk("div", "mt-row mt-fx"); fx.append(mk("b", "", "Effets de l'interface"));
    [["auto", "Automatiques"], ["complets", "Complets"], ["legers", "Légers"]].forEach(([k, n]) => {
      const b = mk("button", "mt-fxb" + (d.effets === k ? " on" : ""), n); b.type = "button"; b.setAttribute("aria-pressed", d.effets === k);
      b.addEventListener("click", async () => { await call("POST", "/settings", { "interface.effets": k }); window.Materiel && Materiel.load(); render(); }); fx.append(b);
    });
    box.append(fx, mk("p", "hint", `En ce moment : ${document.documentElement.dataset.perf === "leger" ? "légers (sans flou, fonds animés ralentis)" : "complets"}.`));
  }
  document.querySelector('.rail-btn[data-tab="models"]')?.addEventListener("click", () => setTimeout(render, 80));
  if (document.getElementById("panel-models")?.classList.contains("active")) render();
  window.MachineTier = { render };
})();
