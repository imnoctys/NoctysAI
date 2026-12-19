// ===================================================================================
// Bibliothèque : dépose tes documents (PDF, Word, Excel, PowerPoint, texte, code…), range-les en collections,
// cherche dedans, et choisis une collection « active » : l'IA la consulte d'elle-même et cite la page.
// ===================================================================================
(() => {
  const panel = document.getElementById("panel-library");
  if (!panel) return;
  const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const H = { "Content-Type": "application/json", "X-Agent-UI": "1" };
  const call = async (m, u, b) => (await fetch(u, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined })).json();
  const toast = (t, k) => window.toast && window.toast(t, k || "info");
  const size = (b) => b > 1e6 ? (b / 1e6).toFixed(1).replace(".", ",") + " Mo" : Math.round((b || 0) / 1e3) + " ko";
  let data = null, cur = localStorage.getItem("libCur") || "", timer = null, built = false;
  let list, side, results, drop, jobBox, q;

  function build() {
    built = true;
    const inner = mk("div", "panel-inner lib-inner");
    const hero = mk("div", "lib-hero");
    const t = mk("div"); t.append(mk("h1", "", "Bibliothèque"), mk("p", "hint", "Tes documents, lus en local. Pose une question dans le chat : si la collection est active, l'IA cherche dedans et cite la page. Rien n'est envoyé en ligne."));
    hero.append(t); inner.append(hero);
    const body = mk("div", "lib-body");
    side = mk("aside", "lib-side");
    const main = mk("div", "lib-main");
    body.append(side, main); inner.append(body);
    drop = mk("label", "lib-drop");
    const fi = mk("input"); fi.type = "file"; fi.multiple = true; fi.hidden = true;
    fi.accept = ".pdf,.docx,.xlsx,.pptx,.txt,.md,.csv,.json,.html,.py,.js,.ts,.java,.c,.cpp,.cs,.go,.rs,.php,.sql,.png,.jpg,.jpeg";
    drop.append(fi, mk("b", "", "Dépose des fichiers ici"), mk("span", "", "ou clique pour choisir · PDF, Word, Excel, PowerPoint, texte, code, images"));
    fi.addEventListener("change", () => upload([...fi.files]));
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); upload([...e.dataTransfer.files]); });
    jobBox = mk("div", "lib-job");
    const sb = mk("div", "lib-search");
    q = mk("input"); q.type = "search"; q.placeholder = "Chercher dans cette collection (ex. « préavis de résiliation », « facture 0412 »)";
    let st; q.addEventListener("input", () => { clearTimeout(st); st = setTimeout(search, 400); });
    sb.append(q);
    results = mk("div", "lib-results");
    list = mk("div", "lib-docs");
    main.append(drop, jobBox, sb, results, list);
    panel.append(inner);
  }

  async function load() {
    try { data = await call("GET", "/library"); } catch (_) { return; }
    if (!data.collections.length) { const c = await call("POST", "/library/collections", { name: "Mes documents" }); cur = c.id; data = await call("GET", "/library"); }
    if (!data.collections.some(c => c.id === cur)) cur = data.collections[0].id;
    localStorage.setItem("libCur", cur);
    paintSide(); paintDocs(); paintJob();
  }
  function paintSide() {
    side.innerHTML = "";
    side.append(mk("div", "lib-side-h", "Collections"));
    data.collections.forEach(c => {
      const b = mk("button", "lib-col" + (c.id === cur ? " on" : "")); b.type = "button";
      b.append(mk("b", "", c.name), mk("small", "", `${c.docs} document${c.docs > 1 ? "s" : ""}${c.active ? " · active" : ""}`));
      b.addEventListener("click", () => { cur = c.id; localStorage.setItem("libCur", cur); paintSide(); paintDocs(); results.innerHTML = ""; q.value = ""; });
      side.append(b);
    });
    const add = mk("button", "ghost-btn btn-sm lib-new", "+ Nouvelle collection"); add.type = "button";
    add.addEventListener("click", async () => { const n = prompt("Nom de la collection (ex. Cours de droit, Factures 2026) :"); if (!n) return; const r = await call("POST", "/library/collections", { name: n }); cur = r.id; load(); });
    side.append(add);
  }
  function paintDocs() {
    const c = data.collections.find(x => x.id === cur); if (!c) return;
    list.innerHTML = "";
    const head = mk("div", "lib-docs-h");
    head.append(mk("h3", "", `${c.name} · ${c.docs} document${c.docs > 1 ? "s" : ""}, ${c.chunks} passages`));
    const act = mk("button", c.active ? "btn-sm" : "ghost-btn btn-sm", c.active ? "✓ Active dans le chat" : "Utiliser dans le chat"); act.type = "button";
    act.title = "Une collection active est consultée automatiquement par l'IA à chaque question";
    act.addEventListener("click", async () => { await call("POST", "/library/active", { id: c.active ? "" : c.id }); toast(c.active ? "Collection désactivée pour le chat." : `« ${c.name} » est consultée par l'IA.`, "success"); load(); });
    const del = mk("button", "ghost-btn btn-sm danger", "Supprimer la collection"); del.type = "button";
    del.addEventListener("click", async () => { if (!confirm(`Supprimer « ${c.name} » et ses ${c.docs} documents de la bibliothèque ? (tes fichiers d'origine ne sont pas touchés)`)) return; await call("DELETE", "/library/collections/" + c.id); cur = ""; load(); });
    const btns = mk("div", "lib-btns"); btns.append(act, del); head.append(btns);
    list.append(head);
    if (!c.items.length) list.append(mk("div", "mk-empty", "Pas encore de document ici : dépose des fichiers ci-dessus."));
    c.items.forEach(d => {
      const r = mk("div", "lib-doc");
      const a = mk("a", "lib-doc-n", d.name); a.href = `/library/file?c=${encodeURIComponent(cur)}&d=${d.id}`; a.target = "_blank";
      r.append(a, mk("span", "hint", `${d.pages} page${d.pages > 1 ? "s" : ""} · ${d.chunks} passages · ${size(d.size)}`));
      const x = mk("button", "icon-btn", "✕"); x.type = "button"; x.title = "Retirer de la bibliothèque";
      x.addEventListener("click", async () => { await call("DELETE", `/library/${cur}/docs/${d.id}`); load(); });
      r.append(x); list.append(r);
    });
  }
  function paintJob() {
    const j = data.job || {};
    jobBox.innerHTML = "";
    if (j.status === "run") {
      jobBox.append(mk("span", "", `Lecture : ${j.current || "…"} (${j.done}/${j.total}) · ${j.chunks || 0} passages`));
      const bar = mk("div", "nf-bar"); const f = mk("i"); f.style.width = (j.total ? j.done / j.total * 100 : 5) + "%"; bar.append(f); jobBox.append(bar);
      clearTimeout(timer); timer = setTimeout(load, 1200);
    } else if (j.status === "ok" && j.errors && j.errors.length && Date.now() / 1000 - (j.ended || 0) < 120) {
      jobBox.append(mk("span", "lib-err", "Non lus : " + j.errors.join(" · ")));
    }
  }
  async function upload(files) {
    if (!files.length) return;
    for (const f of files) {
      jobBox.textContent = `Envoi de ${f.name}…`;
      const r = await (await fetch(`/library/${encodeURIComponent(cur)}/upload?name=${encodeURIComponent(f.name)}`, { method: "POST", headers: { "X-Agent-UI": "1" }, body: f })).json();
      if (!r.ok) toast(r.result || "Envoi impossible.", "error");
    }
    toast(`${files.length} fichier${files.length > 1 ? "s" : ""} en cours de lecture.`, "success");
    load();
  }
  async function search() {
    const text = q.value.trim(); results.innerHTML = "";
    if (text.length < 2) return;
    const d = await call("GET", `/library/search?q=${encodeURIComponent(text)}&c=${encodeURIComponent(cur)}`);
    if (!d.results.length) { results.append(mk("div", "hint", "Rien trouvé.")); return; }
    d.results.forEach((r, i) => {
      const it = mk("div", "lib-hit");
      const a = mk("a", "lib-cite", `[${i + 1}] ${r.cite}`); a.href = `/library/file?c=${encodeURIComponent(r.collection)}&d=${r.doc}` + (r.page && /^\d+$/.test(r.page) ? `#page=${r.page}` : ""); a.target = "_blank";
      it.append(a, mk("p", "", r.text.slice(0, 420) + (r.text.length > 420 ? "…" : "")));
      results.append(it);
    });
  }
  function show() { if (!built) build(); load(); }
  document.querySelector('.rail-btn[data-tab="library"]')?.addEventListener("click", () => setTimeout(show, 30));
  if (panel.classList.contains("active")) show();
  window.Library = { show };
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([{ group: "Documents", icon: "📚", label: "Ouvrir la Bibliothèque de documents", run: () => document.querySelector('.rail-btn[data-tab="library"]')?.click() }]);
})();
