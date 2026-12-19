// ===================================================================================
// Onglet Modèles → « Chercher sur Hugging Face » : dépôts GGUF, tailles par quantification,
// estimation de la place (carte graphique / RAM) et téléchargement par Ollama (hf.co/dépôt:quant).
// ===================================================================================
(function () {
  const q = document.getElementById("hf-q");
  const unc = document.getElementById("hf-unc");
  const box = document.getElementById("hf-results");
  if (!q || !box) return;
  let machine = null, seq = 0, timer = null, opened = "";

  const fmtN = (n) => n >= 1e6 ? (n / 1e6).toFixed(1).replace(".", ",") + " M" : n >= 1e3 ? Math.round(n / 1e3) + " k" : String(n);

  // Même calcul que le serveur : Go décimaux (fichier) → Go binaires + mémoire de travail, contre la VRAM utile
  function fit(sizeGb) {
    if (!machine || !machine.vram_gb) return { level: "inconnu", text: "" };
    const need = sizeGb * 1e9 / 1024 ** 3 + 1.2;
    const room = machine.vram_gb - 0.9;
    if (need <= room) return { level: "gpu", text: "tient sur la carte graphique" };
    const over = need - room;
    if (over <= Math.max(0, (machine.ram_gb || 0) - 8)) return { level: "mixte", text: `${over.toFixed(1).replace(".", ",")} Go dans la RAM` };
    return { level: "trop", text: "trop gros pour ta machine" };
  }

  let catalog = null;
  async function ensureMachine() {
    if (machine && catalog) return;
    // Catalogue local (rapide, sans Ollama ni internet) : sert aussi de résultats « de base »
    try {
      const d = await call("GET", "/models/catalog");
      machine = d.machine || {};
      catalog = asArray(d.catalog);
    } catch (_) { machine = machine || {}; catalog = catalog || []; }
  }

  // Modèles du catalogue intégré qui correspondent à la recherche : toujours affichés, même hors ligne
  function localMatches(text) {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    return (catalog || []).filter(m => {
      if (unc.checked && !m.uncensored && (m.roles || [])[0] !== "embedding") return false;
      const hay = [m.name, m.title, m.variant, m.description, (m.roles || []).join(" ")].join(" ").toLowerCase();
      return words.every(w => hay.includes(w));
    }).slice(0, 12);
  }

  function localRow(m) {
    const r = h("div", "hf-row hf-local");
    const head = h("div", "hf-head");
    head.appendChild(Logo.model(m.name, 36));
    const t = h("div", "hf-titles");
    t.append(h("strong", "", m.title || m.name), h("span", "", `${m.name} · ${String(m.size_gb).replace(".", ",")} Go${m.fit?.text ? " · " + m.fit.text : ""}`));
    head.appendChild(t);
    if (m.uncensored) head.appendChild(h("span", "mdl-kind free", "non censuré"));
    head.appendChild(m.installed ? h("span", "sys-tag on", "installé") : btn("Télécharger", m.fit?.level === "trop" ? "ghost-btn btn-sm" : "btn-sm", (e) => withBusy(e.currentTarget, async () => {
      const res = await call("POST", "/models/pull", { name: m.name });
      toast(res.result || res.error || "Téléchargement lancé.", res.error ? "error" : "success");
    })));
    r.appendChild(head);
    return r;
  }

  async function search() {
    const my = ++seq;
    box.innerHTML = "";
    for (let i = 0; i < 4; i++) box.appendChild(h("div", "hf-row mk-ghost"));
    await ensureMachine();
    const text = q.value.trim();
    const local = localMatches(text);
    let d;
    try { d = await call("GET", `/market/models?q=${encodeURIComponent(text)}&uncensored=${unc.checked}`); }
    catch (e) { d = { error: "Hugging Face ne répond pas pour l'instant (" + (e.message || e) + ")." }; }
    if (my !== seq) return;
    box.innerHTML = "";
    if (local.length) {
      box.appendChild(h("div", "hf-sep", text ? "Dans le catalogue de l'app" : "Catalogue de l'app"));
      local.forEach(m => box.appendChild(localRow(m)));
    }
    const items = asArray(d.items);
    if (items.length || d.error) box.appendChild(h("div", "hf-sep", "Sur Hugging Face"));
    if (d.error) box.appendChild(h("div", "mk-note", d.error));
    items.forEach(m => box.appendChild(row(m)));
    if (!items.length && !local.length && !d.error) box.appendChild(h("div", "mk-empty", "Aucun modèle trouvé : essaie un autre nom (ex. qwen, gemma, llama, mistral)."));
  }

  function row(m) {
    const r = h("div", "hf-row" + (opened === m.id ? " open" : ""));
    const head = h("button", "hf-head");
    head.type = "button";
    head.appendChild(Logo.model(m.id, 36));
    const t = h("div", "hf-titles");
    const [owner, name] = m.id.split("/");
    t.append(h("strong", "", name), h("span", "", `${owner} · ${fmtN(m.downloads)} téléchargements · ♥ ${fmtN(m.likes)}${m.updated ? " · " + m.updated : ""}`));
    head.appendChild(t);
    if (m.uncensored) head.appendChild(h("span", "mdl-kind free", "non censuré"));
    head.appendChild(h("span", "hf-caret", "▾"));
    r.appendChild(head);
    const body = h("div", "hf-body");
    r.appendChild(body);
    head.addEventListener("click", async () => {
      const open = !r.classList.contains("open");
      box.querySelectorAll(".hf-row.open").forEach(x => x.classList.remove("open"));
      opened = open ? m.id : "";
      if (!open) return;
      r.classList.add("open");
      if (!body.childElementCount) await files(m, body);
    });
    return r;
  }

  async function files(m, body) {
    body.appendChild(h("p", "hint", "Lecture des fichiers…"));
    const d = await call("GET", `/market/model-files?repo=${encodeURIComponent(m.id)}`);
    body.innerHTML = "";
    if (d.error) { body.appendChild(h("p", "mk-note", d.error)); return; }
    const info = [d.license && `licence ${d.license}`, d.base && `base ${asArray(d.base).join ? asArray(d.base).join(", ") : d.base}`].filter(Boolean).join(" · ");
    if (info) body.appendChild(h("p", "hint", info));
    const quants = asArray(d.quants);
    if (!quants.length) { body.appendChild(h("p", "hint", "Aucun fichier GGUF dans ce dépôt.")); return; }
    const grid = h("div", "hf-quants");
    const best = [...quants].reverse().find(x => fit(x.size_gb).level === "gpu");
    quants.forEach(x => {
      const f = fit(x.size_gb);
      const c = h("div", `hf-q fit-${f.level}` + (best && best.quant === x.quant ? " best" : ""));
      c.append(h("b", "", x.quant), h("span", "", `${String(x.size_gb).replace(".", ",")} Go`), h("small", "", f.text + (x.split ? " · fichier découpé" : "")));
      if (best && best.quant === x.quant) c.appendChild(h("i", "hf-best", "conseillé"));
      const dl = btn("Télécharger", f.level === "trop" ? "ghost-btn btn-sm" : "btn-sm", (e) => withBusy(e.currentTarget, async () => {
        const res = await call("POST", "/models/pull", { name: x.pull });
        toast(res.result || res.error || "Téléchargement lancé.", res.error ? "error" : "success");
        document.getElementById("pulls-list")?.scrollIntoView({ behavior: "smooth", block: "center" });
      }));
      c.appendChild(dl);
      grid.appendChild(c);
    });
    body.appendChild(grid);
    const link = h("a", "hint", "Voir sur Hugging Face ↗");
    link.href = m.url;
    link.target = "_blank";
    link.rel = "noopener";
    body.appendChild(link);
  }

  q.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(search, 500); });
  q.addEventListener("keydown", (e) => { if (e.key === "Enter") { clearTimeout(timer); search(); } });
  unc.addEventListener("change", search);
  let started = false;
  const start = () => { if (!started) { started = true; search(); } };
  document.querySelector('.rail-btn[data-tab="models"]')?.addEventListener("click", start);
  if (document.getElementById("panel-models")?.classList.contains("active")) start();
})();
