// ===================================================================================
// Extensions → Langages : la bibliothèque des langages de la sandbox (C, Go, Rust, Java, JS, PHP, Haskell…).
// Cocher puis « Installer » reconstruit l'image de la sandbox ; « Vérifier » lit les versions installées.
// ===================================================================================
(function () {
  const grid = document.getElementById("lg-grid");
  if (!grid) return;
  const q = document.getElementById("lg-q");
  const jobBox = document.getElementById("lg-job");
  let data = { items: [] }, picked = null, timer = null;

  function card(l) {
    const c = h("label", "lg-card" + (picked.has(l.id) ? " on" : "") + (l.builtin ? " locked" : ""));
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = picked.has(l.id);
    box.disabled = !!l.builtin;
    box.addEventListener("change", () => {
      box.checked ? picked.add(l.id) : picked.delete(l.id);
      c.classList.toggle("on", box.checked);
      dirty();
    });
    const logo = l.logo ? Logo.tile(l.logo, l.name, 34) : Logo.tile("", l.name, 34);
    const t = h("div", "lg-titles");
    t.append(h("strong", "", l.name), h("span", "", l.builtin ? "intégré" : (l.packages || []).join(", ") || "téléchargement officiel"));
    c.append(box, logo, t);
    if (l.version) c.appendChild(h("span", "lg-ver" + (l.version === "absent" ? " miss" : ""), l.version === "absent" ? "absent" : l.version.replace(/^[^0-9]*/, "").split(" ")[0] || "ok"));
    return c;
  }

  function dirty() {
    const was = new Set(data.items.filter(i => i.selected).map(i => i.id));
    const changed = was.size !== picked.size || [...picked].some(i => !was.has(i));
    const b = document.getElementById("lg-save");
    b.textContent = changed ? `Installer la sélection (${picked.size})` : "Réinstaller";
    b.classList.toggle("pulse", changed);
  }

  function render() {
    const text = (q.value || "").trim().toLowerCase();
    grid.innerHTML = "";
    const groups = {};
    data.items.forEach(l => {
      if (text && !(l.name + " " + l.id + " " + (l.group || "") + " " + (l.ext || "")).toLowerCase().includes(text)) return;
      (groups[l.group || "Autres"] = groups[l.group || "Autres"] || []).push(l);
    });
    Object.entries(groups).forEach(([g, list]) => {
      const sec = h("div", "lg-group");
      sec.appendChild(h("div", "lg-group-title", `${g} · ${list.length}`));
      const row = h("div", "lg-row");
      list.forEach(l => row.appendChild(card(l)));
      sec.appendChild(row);
      grid.appendChild(sec);
    });
    if (!grid.childElementCount) grid.appendChild(h("div", "ext-empty", "Aucun langage ne correspond."));
    const n = data.items.filter(i => i.selected).length;
    const cnt = document.getElementById("count-languages");
    if (cnt) cnt.textContent = n ? String(n) : "";
  }

  function renderJob(job) {
    clearTimeout(timer);
    if (!job || job.status === "idle") { jobBox.hidden = true; return; }
    jobBox.hidden = false;
    jobBox.className = "lg-job " + job.status;
    jobBox.innerHTML = "";
    const title = { running: "Installation des langages en cours…", done: "Langages installés.", error: "L'installation a rencontré un problème." }[job.status] || "";
    jobBox.append(h("strong", "", title), h("pre", "", (job.log || []).join("\n")));
    if (job.status === "running") timer = setTimeout(load, 2500);
  }

  async function load() {
    try { data = await call("GET", "/languages"); } catch (e) { grid.innerHTML = ""; grid.appendChild(h("div", "ext-empty", "Le serveur ne répond pas.")); return; }
    if (!picked || data.job?.status === "done") picked = new Set(data.items.filter(i => i.selected).map(i => i.id));
    render();
    dirty();
    renderJob(data.job);
  }

  document.getElementById("lg-save").addEventListener("click", (e) => withBusy(e.currentTarget, async () => {
    const r = await call("POST", "/languages", { selected: [...picked], rebuild: true });
    toast(r.result || r.error, r.error ? "error" : (r.docker_down ? "info" : "success"));
    if (r.docker_down && window.openDockerRepair) window.openDockerRepair(r.result);
    picked = null;
    load();
  }));
  document.getElementById("lg-check").addEventListener("click", (e) => withBusy(e.currentTarget, async () => {
    const r = await call("POST", "/languages/check");
    const n = Object.values(r.versions || {}).filter(v => v && v !== "absent").length;
    toast(`${n} langage(s) prêt(s) dans la sandbox.`, "success");
    load();
  }));
  q.addEventListener("input", render);
  document.querySelector('.ext-tab[data-ext="languages"]')?.addEventListener("click", load);
  document.querySelector('.rail-btn[data-tab="extensions"]')?.addEventListener("click", () => { if (!picked) load(); });
  if (localStorage.getItem("extTab") === "languages") load();
})();
