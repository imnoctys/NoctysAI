// ===================================================================================
// Partage : exporte tes thèmes, personnages, modèles de conversation et recettes dans un fichier .noctys-pack,
// ou importe celui d'un ami (aperçu d'abord ; jamais de code, de clé ni de compte dans un pack).
// ===================================================================================
(() => {
  const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const KINDS = [["themes", "Thèmes"], ["personas", "Personnages"], ["templates", "Modèles de conversation"], ["recipes", "Recettes"]];
  let dlg;
  function open() {
    if (!dlg) { dlg = mk("dialog", "tp-dlg pk-dlg"); document.body.append(dlg); }
    dlg.innerHTML = "";
    const head = mk("div", "tp-head"); head.append(mk("h2", "", "Partager avec un pack"));
    const x = mk("button", "icon-btn", "✕"); x.type = "button"; x.addEventListener("click", () => dlg.close()); head.append(x);
    const cols = mk("div", "pk-cols");
    // Export
    const ex = mk("section", "pk-col"); ex.append(mk("h3", "", "Exporter"), mk("p", "hint", "Un fichier .noctys-pack avec ce que tu as créé. Jamais de clé, de compte ni de code."));
    const name = mk("input", "pk-name"); name.value = "Mon pack NoctysAI"; ex.append(name);
    const boxes = KINDS.map(([k, l]) => { const lab = mk("label", "pk-chk"); const c = mk("input"); c.type = "checkbox"; c.checked = true; c.value = k; lab.append(c, " " + l); ex.append(lab); return c; });
    const go = mk("button", "btn-sm", "Télécharger le pack"); go.type = "button";
    go.addEventListener("click", () => { const kinds = boxes.filter(b => b.checked).map(b => b.value).join(","); const a = mk("a"); a.href = `/packs/export?kinds=${kinds}&name=${encodeURIComponent(name.value)}`; a.download = ""; document.body.append(a); a.click(); a.remove(); });
    ex.append(go);
    // Import
    const im = mk("section", "pk-col"); im.append(mk("h3", "", "Importer"), mk("p", "hint", "Choisis un fichier .noctys-pack : tu vois son contenu avant d'importer. Rien n'est écrasé."));
    const fi = mk("input"); fi.type = "file"; fi.accept = ".noctys-pack,.zip";
    const prev = mk("div", "pk-prev");
    fi.addEventListener("change", async () => {
      const f = fi.files[0]; if (!f) return;
      const d = await (await fetch("/packs/preview", { method: "POST", body: f })).json();
      prev.innerHTML = "";
      if (!d.ok) { prev.append(mk("p", "lib-err", d.result)); return; }
      prev.append(mk("b", "", `« ${d.name} »`));
      const sel = [];
      Object.entries(d.contents).forEach(([k, items]) => {
        const lab = mk("label", "pk-chk"); const c = mk("input"); c.type = "checkbox"; c.checked = true; c.value = k; sel.push(c);
        lab.append(c, ` ${KINDS.find(x => x[0] === k)?.[1] || k} (${items.length}) : ${items.slice(0, 6).join(", ")}${items.length > 6 ? "…" : ""}`); prev.append(lab);
      });
      const ok = mk("button", "btn-sm", "Importer la sélection"); ok.type = "button";
      ok.addEventListener("click", async () => {
        const r = await (await fetch("/packs/import?kinds=" + sel.filter(c => c.checked).map(c => c.value).join(","), { method: "POST", headers: { "X-Agent-UI": "1" }, body: f })).json();
        window.toast && window.toast(r.result, r.ok ? "success" : "error"); if (r.ok) dlg.close();
      });
      prev.append(ok);
    });
    im.append(fi, prev);
    cols.append(ex, im);
    dlg.append(head, cols);
    dlg.showModal();
  }
  window.Packs = { open };
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([{ group: "Application", icon: "🎁", label: "Partager : exporter ou importer un pack (thèmes, personnages, modèles, recettes)", run: open }]);
})();
