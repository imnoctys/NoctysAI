// ===================================================================================
// Machine virtuelle → Projets : les programmes que l'IA construit et teste dans sa VM (dossier partagé vm_shared),
// leurs fichiers, les photos d'avancement, et « Récupérer sur mon PC » (.zip).
// ===================================================================================
(() => {
  const host = document.querySelector("#panel-vm .panel-inner");
  if (!host) return;
  const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const size = (b) => b > 1e6 ? (b / 1e6).toFixed(1).replace(".", ",") + " Mo" : Math.max(1, Math.round(b / 1e3)) + " ko";
  const box = mk("section", "cp-proj"); host.prepend(box);
  let open = "";
  async function render() {
    let d; try { d = await (await fetch("/codeproj")).json(); } catch (_) { return; }
    box.innerHTML = "";
    const h = mk("div", "cpj-head"); h.append(mk("h3", "", "Projets de code"), mk("span", "hint", "Demande « crée et teste … dans la VM » : l'IA range le projet ici et t'envoie des photos à chaque étape."));
    box.append(h);
    if (d.photos.length) {
      const strip = mk("div", "cpj-photos");
      d.photos.slice(0, 12).forEach(p => { const a = mk("a"); a.href = "/workspace/raw?path=" + encodeURIComponent(p); a.target = "_blank"; const im = mk("img"); im.src = a.href; im.loading = "lazy"; im.alt = "Photo de la VM"; a.append(im); strip.append(a); });
      box.append(strip);
    }
    if (!d.projects.length) { box.append(mk("p", "hint", "Aucun projet pour l'instant.")); return; }
    d.projects.forEach(p => {
      const r = mk("div", "cpj-row");
      const n = mk("button", "cpj-name", (open === p.name ? "▾ " : "▸ ") + p.name); n.type = "button";
      n.addEventListener("click", () => { open = open === p.name ? "" : p.name; render(); });
      const meta = mk("span", "hint", `${p.files} fichiers · ${size(p.size)} · ${new Date(p.updated * 1000).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}`);
      const z = mk("a", "btn-sm cpj-zip", "Récupérer sur mon PC (.zip)"); z.href = "/codeproj/zip?name=" + encodeURIComponent(p.name);
      r.append(n, meta, z); box.append(r);
      if (open === p.name) tree(p.name, r);
    });
  }
  async function tree(name, after) {
    const d = await (await fetch("/codeproj/tree?name=" + encodeURIComponent(name))).json();
    const ul = mk("ul", "cpj-tree");
    (d.files || []).slice(0, 300).forEach(f => {
      const li = mk("li"); const a = mk("a", "", f.path); a.href = "/workspace/raw?path=" + encodeURIComponent("vm_shared/" + name + "/" + f.path); a.target = "_blank";
      li.append(a, mk("span", "hint", " " + size(f.size))); ul.append(li);
    });
    after.after(ul);
  }
  document.querySelector('.rail-btn[data-tab="vm"]')?.addEventListener("click", () => setTimeout(render, 60));
  const prev = window.handleExtraEvent;
  window.handleExtraEvent = function (msg) { if (msg && msg.type === "vm_shot" && document.getElementById("panel-vm")?.classList.contains("active")) setTimeout(render, 300); return prev ? prev(msg) : false; };
  if (document.getElementById("panel-vm")?.classList.contains("active")) render();
})();
