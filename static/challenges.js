// ===================================================================================
// Défis (Labo → Défis) : l'IA résout des exercices vérifiés automatiquement (code testé, résultats
// exacts, contraintes comptées). Après un échec, elle en tire une leçon et retente. Niveau, XP,
// taux de réussite, et tes propres défis.
// ===================================================================================
(function () {
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  async function api(method, url, body) {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return r.json();
  }
  const CATS = { code: "Code", maths: "Maths", logique: "Logique", outils: "Outils", "français": "Français", perso: "Mes défis" };
  let root = null, data = null, filter = "all", selected = new Set(), poll = null;

  function build() {
    root = el("div", "arena challenges");
    root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Défis");
    root.innerHTML = `
      <div class="ar-box ch-box">
        <header class="ar-head">
          <div><h2>Défis</h2><p>Des exercices dont la réponse est vérifiée automatiquement. Quand l'IA échoue, elle en tire une leçon et retente : elle progresse pour de vrai.</p></div>
          <button type="button" class="ar-x" aria-label="Fermer">×</button>
        </header>
        <div class="ch-body">
          <section class="ch-level"></section>
          <div class="ch-bar">
            <div class="ch-filters"></div>
            <span class="ch-spacer"></span>
            <label class="ar-opt"><input type="checkbox" class="ch-retry" checked> 2e essai après une leçon</label>
            <button type="button" class="btn-secondary btn-sm ch-new">＋ Mon défi</button>
            <button type="button" class="btn-secondary btn-sm ch-sel">Lancer la sélection</button>
            <button type="button" class="ch-go">Lancer les défis non réussis</button>
            <button type="button" class="btn-danger-ghost btn-sm ch-stop" hidden>Arrêter</button>
          </div>
          <div class="ch-live" hidden></div>
          <div class="ch-grid"></div>
          <footer class="ch-foot"><button type="button" class="btn-ghost-sm ch-reset">Remettre la progression à zéro</button>
            <span class="hint">Les défis occupent l'IA : laisse-la finir avant de discuter, ou arrête-les.</span></footer>
        </div>
      </div>`;
    document.body.appendChild(root);
    root.querySelector(".ar-x").addEventListener("click", close);
    root.addEventListener("mousedown", (e) => { if (e.target === root) close(); });
    root.querySelector(".ch-go").addEventListener("click", () => run({ all_unsolved: true }));
    root.querySelector(".ch-sel").addEventListener("click", () => {
      if (!selected.size) { toast("Coche d'abord des défis (case en haut à droite de chaque carte).", "info"); return; }
      run({ ids: [...selected] });
    });
    root.querySelector(".ch-stop").addEventListener("click", async () => { const r = await api("POST", "/challenges/stop"); toast(r.result, "info"); });
    root.querySelector(".ch-reset").addEventListener("click", async () => {
      if (!confirm("Remettre la progression des défis à zéro ? Les leçons apprises sont gardées.")) return;
      const r = await api("POST", "/challenges/reset"); toast(r.result, "success"); refresh();
    });
    root.querySelector(".ch-new").addEventListener("click", customForm);
  }
  async function run(body) {
    const r = await api("POST", "/challenges/run", { ...body, retry: root.querySelector(".ch-retry").checked });
    toast(r.result, r.ok ? "success" : "error");
    selected.clear();
    refresh();
  }

  function renderLevel() {
    const box = root.querySelector(".ch-level");
    box.innerHTML = "";
    const prev = data.next ? 0 : data.xp;
    const pct = data.next ? Math.min(100, Math.round(data.xp / data.next.xp * 100)) : 100;
    const badge = el("div", "ch-badge");
    badge.append(el("span", "ch-badge-t", data.title), el("b", "", data.xp + " XP"));
    const prog = el("div", "ch-prog");
    const bar = el("div", "ch-progbar"); const fill = el("i"); fill.style.width = pct + "%"; bar.appendChild(fill);
    prog.append(el("span", "", data.next ? `Prochain niveau : ${data.next.title} à ${data.next.xp} XP` : "Niveau maximal atteint !"), bar);
    const kpis = el("div", "ch-kpis");
    [["Réussis", `${data.solved} / ${data.total}`], ["Taux de réussite récent", data.success_rate == null ? "–" : data.success_rate + " %"]]
      .forEach(([k, v]) => { const c = el("div", "ch-kpi"); c.append(el("b", "", v), el("span", "", k)); kpis.appendChild(c); });
    const dots = el("div", "ch-dots");
    dots.title = "Les 40 derniers essais (vert = réussi)";
    data.history.slice(-40).forEach(h => { const d = el("i", h.ok ? "ok" : "ko"); d.title = `${h.id} : ${h.ok ? "réussi" : "raté"}${h.attempt > 1 ? " (2e essai)" : ""}`; dots.appendChild(d); });
    box.append(badge, prog, kpis, dots);
    void prev;
  }
  function renderFilters() {
    const f = root.querySelector(".ch-filters");
    f.innerHTML = "";
    const cats = ["all", ...Object.keys(CATS).filter(c => data.items.some(i => i.cat === c))];
    cats.forEach(c => {
      const b = el("button", "tg-chip" + (filter === c ? " on" : ""), c === "all" ? "Tous" : CATS[c] || c);
      b.type = "button";
      b.addEventListener("click", () => { filter = c; renderFilters(); renderGrid(); });
      f.appendChild(b);
    });
  }
  function renderGrid() {
    const g = root.querySelector(".ch-grid");
    g.innerHTML = "";
    const st = data.state || {};
    data.items.filter(i => filter === "all" || i.cat === filter).forEach(i => {
      const c = el("article", "ch-card" + (i.solved ? " solved" : i.attempts ? " failed" : "") + (st.current === i.id ? " running" : "")
        + ((st.queue || []).includes(i.id) ? " queued" : ""));
      const head = el("div", "ch-card-head");
      head.append(el("span", "ch-cat", CATS[i.cat] || i.cat), el("span", "ch-lvl", "★".repeat(i.level) + "☆".repeat(3 - i.level)));
      const cb = el("input"); cb.type = "checkbox"; cb.className = "ch-check"; cb.checked = selected.has(i.id);
      cb.title = "Sélectionner"; cb.setAttribute("aria-label", "Sélectionner " + i.title);
      cb.addEventListener("change", () => { cb.checked ? selected.add(i.id) : selected.delete(i.id); });
      head.appendChild(cb);
      const status = st.current === i.id ? "En cours…" : (st.queue || []).includes(i.id) ? "En attente" :
        i.solved ? (i.first_try ? "Réussi du premier coup" : "Réussi") : i.attempts ? "Raté" : "Jamais tenté";
      c.append(head, el("h3", "", i.title), el("p", "ch-prompt", i.prompt));
      const foot = el("div", "ch-card-foot");
      foot.append(el("span", "ch-status", status), el("span", "ch-att", i.attempts ? `${i.attempts} essai(s)` : ""));
      c.appendChild(foot);
      if (i.last_detail && !i.last_ok) { const d = el("details", "ch-detail"); d.append(el("summary", "", "Pourquoi c'est raté"), el("pre", "", i.last_detail)); c.appendChild(d); }
      const actions = el("div", "ch-card-actions");
      const one = el("button", "btn-secondary btn-sm", i.solved ? "Refaire" : "Lancer"); one.type = "button";
      one.disabled = !!st.running;
      one.addEventListener("click", () => run({ ids: [i.id] }));
      actions.appendChild(one);
      if (i.custom) {
        const del = el("button", "btn-danger-ghost btn-sm", "Supprimer"); del.type = "button";
        del.addEventListener("click", async () => { await api("DELETE", "/challenges/custom/" + i.id); refresh(); });
        actions.appendChild(del);
      }
      c.appendChild(actions);
      g.appendChild(c);
    });
  }
  let liveData = null;
  // Direct : ce que fait l'IA sur le défi en cours (étapes, réflexion, réponse qui s'écrit)
  function paintLive() {
    if (!root || !root.classList.contains("visible")) return;
    const box = root.querySelector(".ch-watch");
    if (!box) return;
    const d = liveData || {};
    const st = (data && data.state) || {};
    box.hidden = !st.running;
    if (!st.running) return;
    box.querySelector(".chw-steps").replaceChildren(...(d.steps || st.live || []).map(t => el("li", t.startsWith("✗") ? "ko" : t.startsWith("✓") ? "ok" : "", t)));
    const th = box.querySelector(".chw-think"), an = box.querySelector(".chw-answer");
    th.textContent = d.think || st.live_think || "";
    an.textContent = d.answer || st.live_answer || "";
    th.parentElement.hidden = !th.textContent; an.parentElement.hidden = !an.textContent;
    th.scrollTop = th.scrollHeight; an.scrollTop = an.scrollHeight;
    box.querySelector(".chw-att").textContent = d.attempt > 1 ? "2e essai (après une leçon tirée du 1er)" : "";
  }
  function renderLive() {
    const st = data.state || {};
    let watch = root.querySelector(".ch-watch");
    if (!watch) {
      watch = el("section", "ch-watch");
      watch.innerHTML = `<header><b>En direct</b><span class="chw-att hint"></span></header>
        <div class="chw-cols"><ol class="chw-steps"></ol>
        <div class="chw-col"><div class="chw-sec"><small>Réflexion</small><pre class="chw-think"></pre></div>
        <div class="chw-sec"><small>Réponse en cours</small><pre class="chw-answer"></pre></div></div></div>`;
      root.querySelector(".ch-live").after(watch);
    }
    // Résultats de la session, avec la raison de chaque échec
    let res = root.querySelector(".ch-results");
    if (!res) { res = el("ul", "ch-results"); watch.after(res); }
    res.replaceChildren(...(st.done || []).slice().reverse().map(r => {
      const item = data.items.find(i => i.id === r.id);
      const li = el("li", r.ok ? "ok" : "ko");
      li.append(el("b", "", (r.ok ? "✓ " : "✗ ") + (item ? item.title : r.id) + (r.attempt > 1 ? " · 2e essai" : "")), el("span", "", r.detail || ""), el("small", "", `${r.secs} s`));
      return li;
    }));
    setTimeout(paintLive);
    root.querySelector(".ch-stop").hidden = !st.running;
    root.querySelector(".ch-go").disabled = !!st.running;
    root.querySelector(".ch-sel").disabled = !!st.running;
    const live = root.querySelector(".ch-live");
    live.hidden = !st.running && !(st.done || []).length;
    live.innerHTML = "";
    if (st.running) {
      const cur = data.items.find(i => i.id === st.current);
      live.append(el("span", "ch-spin"), el("b", "", cur ? `L'IA résout « ${cur.title} »…` : "Préparation…"),
        el("span", "hint", `${(st.queue || []).length} en attente · ${(st.done || []).filter(d => d.ok).length} réussi(s) sur ${(st.done || []).length} essai(s)`));
    } else if ((st.done || []).length) {
      const ok = st.done.filter(d => d.ok).length;
      live.append(el("b", "", `Session terminée : ${ok} réussite(s) sur ${st.done.length} essai(s).`),
        el("span", "hint", "Les erreurs sont devenues des leçons (onglet Mémoire)."));
    }
  }
  async function refresh() {
    if (!root || !root.classList.contains("visible")) return;
    try { data = await api("GET", "/challenges"); } catch (_) { return; }
    renderLevel(); renderFilters(); renderGrid(); renderLive();
    clearInterval(poll);
    if (data.state && data.state.running) poll = setInterval(refresh, 4000);
  }
  function customForm() {
    const m = el("div", "ch-form-wrap");
    m.innerHTML = `<form class="ch-form">
      <h3>Nouveau défi</h3>
      <label>Titre<input name="title" required maxlength="80" placeholder="Ex. : Moyenne pondérée"></label>
      <label>Énoncé<textarea name="prompt" rows="4" required placeholder="La question posée à l'IA, complète et sans ambiguïté."></textarea></label>
      <label>Vérification<select name="kind"><option value="number">Un nombre exact</option><option value="text">Un mot ou une expression</option><option value="python">Une fonction Python (tests)</option></select></label>
      <label class="f-answer">Réponse attendue<input name="answer" placeholder="Ex. : 42   (pour un texte : plusieurs réponses possibles séparées par |)"></label>
      <label class="f-tests" hidden>Tests cachés (Python)<textarea name="tests" rows="4" placeholder="assert ma_fonction(2) == 4&#10;assert ma_fonction(0) == 0"></textarea></label>
      <label>Difficulté<select name="level"><option value="1">★ Facile</option><option value="2">★★ Moyen</option><option value="3">★★★ Difficile</option></select></label>
      <div class="ch-form-row"><button type="button" class="btn-secondary f-cancel">Annuler</button><button type="submit">Ajouter le défi</button></div>
    </form>`;
    root.querySelector(".ch-box").appendChild(m);
    const form = m.querySelector("form");
    const f = form.elements;
    f.kind.addEventListener("change", () => { const py = f.kind.value === "python"; m.querySelector(".f-tests").hidden = !py; m.querySelector(".f-answer").hidden = py; });
    m.querySelector(".f-cancel").addEventListener("click", () => m.remove());
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const r = await api("POST", "/challenges/custom", { title: f.title.value, prompt: f.prompt.value, kind: f.kind.value,
        answer: f.answer.value, tests: f.tests.value, level: +f.level.value });
      toast(r.result, r.ok ? "success" : "error");
      if (r.ok) { m.remove(); filter = "perso"; refresh(); }
    });
    f.title.focus();
  }
  function open() {
    if (!root) build();
    root.classList.add("visible");
    refresh();
  }
  function close() { if (root) root.classList.remove("visible"); clearInterval(poll); }

  window.addEventListener("agent-ui", (e) => {
    const d = e.detail || {};
    if (d.action !== "challenge") return;
    if (d.event === "result") toast(`${d.ok ? "✓" : "✗"} Défi « ${d.title} »${d.attempt > 1 ? " (2e essai)" : ""} : ${d.ok ? "réussi" : "raté"}`, d.ok ? "success" : "error");
    if (d.event === "end") toast("Défis terminés.", "info");
    if (d.event === "error") toast(d.detail, "error");
    if (d.event === "info") toast(d.detail, "info");
    if (d.event === "live") { liveData = d; paintLive(); return; }   // direct : pas besoin de tout recharger
    refresh();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && root && root.classList.contains("visible") && !root.querySelector(".ch-form-wrap")) close(); });

  // Entrées : Labo (barre latérale) et Ctrl+K
  const items = [...document.querySelectorAll('.lab-btn')].pop()?.parentElement;
  if (items) {
    const b = el("button", "rail-btn lab-btn");
    b.type = "button"; b.dataset.lab = "challenges"; b.title = "Exercices vérifiés : l'IA apprend de ses erreurs";
    b.innerHTML = '<span class="rail-icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg></span><span class="rail-label">Défis</span>';
    b.addEventListener("click", open);
    items.insertBefore(b, items.children[1] || null);
  }
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Labo", icon: "🏆", label: "Défis : entraîner l'IA sur des exercices vérifiés", run: open },
  ]);
  window.Challenges = { open, refresh };
})();
