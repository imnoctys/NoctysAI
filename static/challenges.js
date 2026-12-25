// ===================================================================================
// Défis (Labo → Défis) : ce que l'IA sait vraiment faire, vérifié automatiquement (code testé, résultats exacts, consignes comptées).
// Une panne du moteur n'est jamais comptée comme un échec, et tes messages passent toujours avant les défis.
// ===================================================================================
(function () {
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; if (t === "button") e.type = "button"; return e; };
  const api = async (m, u, b) => (await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined })).json();
  const CATS = { code: "Code", maths: "Maths", logique: "Logique", outils: "Outils", "français": "Français", consignes: "Consignes", perso: "Mes défis" };
  const nice = (m) => String(m || "").replace(/^huihui_ai\//, "").replace(/^api:/, "En ligne : ").replace(/:latest$/, "");
  const secs = (s) => s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
  let root = null, data = null, filter = "all", picked = new Set(), opened = new Set(), live = {}, poll = 0, models = null, model = "auto", sig = "";

  function build() {
    root = el("div", "arena df"); root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Défis");
    root.innerHTML = `<div class="df-box">
      <header class="df-head"><div><h2>Défis</h2><p>Des exercices corrigés automatiquement, pour voir ce que ton IA sait vraiment faire et comparer tes modèles. Quand elle se trompe, elle en tire une leçon et réessaie.</p></div><button type="button" class="ar-x df-x" aria-label="Fermer">×</button></header>
      <div class="df-run"><label>Modèle <select class="df-model"></select></label><label><input type="checkbox" class="df-retry" checked> 2e essai après une leçon</label><button type="button" class="df-b main df-go"></button><button type="button" class="df-b stop df-stop" hidden>Arrêter</button></div>
      <div class="df-body"><aside class="df-side"></aside><section class="df-main"><div class="df-state"></div><div class="df-tabs" role="group" aria-label="Catégorie"></div><div class="df-list"></div></section></div>
      <footer class="df-foot"><span>Tu peux continuer à discuter : les défis se mettent en pause pendant que l'IA te répond.</span><button type="button" class="df-b df-new">Créer un défi</button><button type="button" class="df-b df-reset">Remettre à zéro</button></footer></div>`;
    document.body.appendChild(root); const $ = (s) => root.querySelector(s);
    $(".df-x").onclick = close; root.addEventListener("mousedown", (e) => { if (e.target === root) close(); });
    $(".df-go").onclick = () => run(picked.size ? { ids: [...picked] } : data.items.every(i => i.solved) ? { ids: data.items.map(i => i.id) } : { all_unsolved: true });
    $(".df-stop").onclick = async () => { const r = await api("POST", "/challenges/stop"); toast(r.result, "info"); };
    $(".df-new").onclick = form;
    $(".df-reset").onclick = async () => { if (!confirm("Effacer les résultats des défis ? Les leçons apprises sont gardées.")) return; const r = await api("POST", "/challenges/reset"); toast(r.result, "success"); refresh(); };
    $(".df-model").onchange = async (e) => { model = e.target.value; await api("POST", "/settings", { "challenges.model": model }); };
  }
  async function loadModels() {
    const s = await api("GET", "/settings").catch(() => ({}));
    model = ((s.values || {})["challenges.model"]) || "auto"; models = (s.installed_models || []).filter(n => !/embed|bge-/i.test(n));
    const sel = root.querySelector(".df-model"); sel.replaceChildren(new Option("Celui de la conversation (mode Rapide)", "auto"), ...models.map(n => new Option(nice(n), n))); if (model !== "auto" && !models.includes(model)) sel.add(new Option(nice(model), model)); sel.value = model;
  }
  async function run(body) { const r = await api("POST", "/challenges/run", { ...body, retry: root.querySelector(".df-retry").checked }); toast(r.result, r.ok ? "success" : "error"); picked.clear(); live = {}; refresh(); }

  function side() {
    const s = root.querySelector(".df-side"), sc = el("div", "df-score", String(data.solved)); sc.append(el("small", "", ` sur ${data.total} réussis`));
    s.replaceChildren(sc, el("p", "df-title", `Niveau : ${data.title}${data.next ? `. Prochain : ${data.next.title} dans ${data.next.xp - data.xp} points` : ""}`));
    s.append(el("h3", "", "Par matière"));
    Object.keys(CATS).forEach(c => { const l = data.items.filter(i => i.cat === c); if (!l.length) return; const ok = l.filter(i => i.solved).length, row = el("div", "df-cat"), bar = el("i"), b = el("b"); b.style.width = ok / l.length * 100 + "%"; bar.append(b); row.append(el("span", "", CATS[c]), bar, el("span", "", `${ok}/${l.length}`)); s.append(row); });
    s.append(el("h3", "", "Tes modèles comparés"));
    if (!(data.models || []).length) s.append(el("p", "df-title", "Lance des défis avec un modèle, puis avec un autre : ils seront classés ici."));
    (data.models || []).forEach(m => { const d = el("div", "df-mod"); d.append(el("b", "", nice(m.model)), el("span", "", `${m.ok} sur ${m.tried} (${m.rate} %), ${secs(m.secs)} par défi`)); s.append(d); });
  }
  function state() {
    const st = data.state || {}, box = root.querySelector(".df-state"), cur = data.items.find(i => i.id === st.current); box.replaceChildren();
    if (st.error) box.append(el("div", "df-err", st.error));
    if (st.running) {
      const d = el("div", "df-now"), bar = el("i"), b = el("b"), n = st.total || 1, done = n - (st.queue || []).length - (cur ? 1 : 0), ok = new Set((st.done || []).filter(x => x.ok).map(x => x.id)).size;
      b.style.width = done / n * 100 + "%"; bar.append(b);
      d.append(el("h3", "", cur ? cur.title : "Préparation"), el("p", "", live.note || st.note || `${done} sur ${n} terminés, ${ok} réussis, avec ${nice(st.model) || "le modèle choisi"}${live.attempt > 1 ? ". Deuxième essai" : ""}`), bar, el("pre", "", live.answer || (live.steps || []).slice(-3).join("\n") || (live.think ? "Réfléchit : " + live.think.slice(-400) : "")));
      box.append(d); const pre = d.querySelector("pre"); pre.scrollTop = pre.scrollHeight;
    } else if ((st.done || []).length && !st.error) {
      const ids = new Set(st.done.filter(x => !x.skipped).map(x => x.id)), ok = new Set(st.done.filter(x => x.ok).map(x => x.id)); const d = el("div", "df-now"); d.append(el("h3", "", `Terminé : ${ok.size} sur ${ids.size} réussis`), el("p", "", `Avec ${nice(st.model)}. Ouvre un défi raté pour voir sa réponse et ce qui était attendu.`)); box.append(d);
    }
    const go = root.querySelector(".df-go"), left = data.items.filter(i => !i.solved).length; go.disabled = !!st.running; go.textContent = st.running ? "En cours…" : picked.size ? `Lancer ${picked.size} défi${picked.size > 1 ? "s" : ""}` : left ? `Lancer les ${left} défis restants` : "Tout relancer"; root.querySelector(".df-stop").hidden = !st.running; root.querySelector(".df-model").disabled = !!st.running;
  }
  function list() {
    const st = data.state || {}, tabs = root.querySelector(".df-tabs"), l = root.querySelector(".df-list");
    tabs.replaceChildren(...[["all", "Tous"], ["ko", "Ratés"], ...Object.entries(CATS).filter(([c]) => data.items.some(i => i.cat === c))].map(([k, n]) => { const b = el("button", "", n); b.setAttribute("aria-pressed", filter === k); b.onclick = () => { filter = k; list(); }; return b; }));
    const items = data.items.filter(i => filter === "all" || (filter === "ko" ? i.attempts && !i.solved : i.cat === filter));
    l.replaceChildren(...items.map(i => {
      const cur = st.current === i.id, wait = (st.queue || []).includes(i.id), d = el("details", "df-item" + (cur ? " cur" : i.solved ? " ok" : i.attempts ? " ko" : "")), s = el("summary"), c = el("input"); d.open = opened.has(i.id); d.ontoggle = () => d.open ? opened.add(i.id) : opened.delete(i.id);
      c.type = "checkbox"; c.checked = picked.has(i.id); c.setAttribute("aria-label", "Choisir " + i.title); c.onclick = (e) => { e.stopPropagation(); c.checked ? picked.add(i.id) : picked.delete(i.id); state(); };
      s.append(c, el("span", "", i.title), el("small", "", CATS[i.cat] || i.cat), el("small", "", ["Facile", "Moyen", "Difficile"][i.level - 1] || ""), el("span", "df-st", cur ? "En cours" : wait ? "En attente" : i.solved ? "Réussi" : i.attempts ? "Raté" : "À faire"));
      const m = el("div", "df-more"); m.append(el("p", "", i.prompt));
      if (i.last_detail) { const p = el("p"); p.append(el("b", "", "Correction : "), i.last_detail); m.append(p); }
      if (i.last_answer) { m.append(el("b", "", "Sa dernière réponse")); m.append(el("pre", "", i.last_answer)); }
      const row = el("div"), one = el("button", "df-b", i.attempts ? "Refaire ce défi" : "Lancer ce défi"); one.disabled = !!st.running; one.onclick = () => run({ ids: [i.id] }); row.append(one);
      if (i.custom) { const x = el("button", "df-b stop", "Supprimer"); x.style.marginLeft = ".5rem"; x.onclick = async () => { await api("DELETE", "/challenges/custom/" + i.id); refresh(); }; row.append(x); }
      m.append(row); d.append(s, m); return d;
    })); if (!items.length) l.append(el("p", "df-title", "Aucun défi ici pour l'instant."));
  }
  async function refresh() {
    if (!root || !root.classList.contains("visible")) return; try { data = await api("GET", "/challenges"); } catch (_) { return; }
    state(); const k = JSON.stringify([data.items.map(i => [i.id, i.attempts, i.solved]), (data.state || {}).current, (data.state || {}).queue, (data.state || {}).running]); if (k !== sig) { sig = k; side(); list(); }
    clearTimeout(poll); if ((data.state || {}).running) poll = setTimeout(refresh, 3000);
  }
  function form() {
    const w = el("div", "df-formwrap"); w.innerHTML = `<form class="df-form"><h3>Créer un défi</h3><label>Titre<input name="title" required maxlength="80"></label><label>Énoncé<textarea name="prompt" rows="4" required></textarea></label>
      <label>Correction<select name="kind"><option value="number">Un nombre exact</option><option value="text">Un mot ou une expression</option><option value="python">Une fonction Python, avec des tests</option></select></label>
      <label class="a">Réponse attendue (pour un texte, sépare les réponses possibles par |)<input name="answer"></label><label class="t" hidden>Tests Python<textarea name="tests" rows="4" placeholder="assert ma_fonction(2) == 4"></textarea></label>
      <label>Difficulté<select name="level"><option value="1">Facile</option><option value="2">Moyen</option><option value="3">Difficile</option></select></label><div><button type="button" class="df-b no">Annuler</button><button class="df-b main">Créer</button></div></form>`;
    root.appendChild(w); const f = w.querySelector("form"), e = f.elements; e.kind.onchange = () => { const py = e.kind.value === "python"; f.querySelector(".t").hidden = !py; f.querySelector(".a").hidden = py; }; f.querySelector(".no").onclick = () => w.remove();
    f.onsubmit = async (ev) => { ev.preventDefault(); const r = await api("POST", "/challenges/custom", { title: e.title.value, prompt: e.prompt.value, kind: e.kind.value, answer: e.answer.value, tests: e.tests.value, level: +e.level.value }); toast(r.result, r.ok ? "success" : "error"); if (r.ok) { w.remove(); filter = "perso"; refresh(); } }; e.title.focus();
  }
  function open() { if (!root) build(); root.classList.add("visible"); sig = ""; refresh(); loadModels(); }
  function close() { if (root) root.classList.remove("visible"); clearTimeout(poll); }

  addEventListener("agent-ui", (e) => {
    const d = e.detail || {}; if (d.action !== "challenge") return; const seen = root && root.classList.contains("visible");
    if (d.event === "live") { live = { steps: d.steps, think: d.think, answer: d.answer, attempt: d.attempt }; if (seen && data) state(); return; }
    if (d.event === "note") { live.note = d.detail; if (seen && data) state(); return; } if (d.event === "start") live = {};
    if (!seen && d.event === "end") toast(d.detail || `Défis terminés : ${d.ok} sur ${d.total} réussis.`, d.detail ? "error" : "success");      // un seul message à la fin, pas un par défi
    refresh();
  });
  document.addEventListener("keydown", (e) => { if (e.key !== "Escape" || !root || !root.classList.contains("visible")) return; const w = root.querySelector(".df-formwrap"); w ? w.remove() : close(); });
  const items = [...document.querySelectorAll(".lab-btn")].pop()?.parentElement;
  if (items) { const b = el("button", "rail-btn lab-btn"); b.dataset.lab = "challenges"; b.title = "Voir ce que l'IA sait vraiment faire"; b.innerHTML = '<span class="rail-icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg></span><span class="rail-label">Défis</span>'; b.addEventListener("click", open); items.insertBefore(b, items.children[1] || null); }
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([{ group: "Labo", icon: "🏆", label: "Défis : voir ce que l'IA sait faire et comparer tes modèles", run: open }]);
  window.Challenges = { open, refresh };
})();
