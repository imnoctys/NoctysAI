// ===================================================================================
// Onglet Tâches : composeur (maintenant / plus tard / régulièrement), tableau des tâches
// avec journal en direct, routines, programmes et apprentissage libre.
// Remplace les rendus simples d'app.js (mêmes noms de fonctions, mêmes éléments).
// ===================================================================================

const tk = { filter: "all", when: "now", openLog: new Set(), openNb: new Set() };
const TK_STATUS = {
  running: ["En cours", "run"], done: ["Terminée", "ok"], stopped: ["Arrêtée", "off"], error: ["Erreur", "bad"],
  timeout: ["Limite atteinte", "bad"], interrupted_by_restart: ["Interrompue", "bad"], scheduled: ["Programmée", "wait"],
};
const TK_TEMPLATES = [
  ["Veille", "Fais une veille sur [sujet] : les 10 nouveautés les plus importantes de la semaine, avec sources, dans workspace/veille.md"],
  ["Comparatif", "Compare [produit] sur au moins 3 sites (prix, livraison, avis), puis écris un tableau récapitulatif dans workspace/comparatif.md"],
  ["Projet de code", "Crée un projet Python [description] dans workspace/projet : code, tests qui passent et README. C'est fini quand les tests passent."],
  ["Rapport", "Écris un rapport complet sur [sujet] (plan, sources vérifiées, conclusion) dans workspace/rapport.md"],
  ["Ranger mes fichiers", "Range le dossier workspace/[dossier] : classe par type et par date, renomme proprement, et liste ce que tu as fait dans workspace/rangement.md"],
];

function tkEl(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function tkJson(method, url, body) {
  return fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined })
    .then(r => r.json()).catch(() => ({}));
}
function tkDur(sec) {
  sec = Math.max(0, Math.round(sec));
  if (sec < 60) return `${sec} s`;
  if (sec < 3600) return `${Math.floor(sec / 60)} min`;
  if (sec < 86400) return `${Math.floor(sec / 3600)} h ${String(Math.floor(sec % 3600 / 60)).padStart(2, "0")}`;
  return `${Math.floor(sec / 86400)} j ${Math.floor(sec % 86400 / 3600)} h`;
}
function tkWhen(t) {
  const d = new Date(t * 1000), now = new Date();
  const same = d.toDateString() === now.toDateString();
  return same ? d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
function tkTitle(goal) {
  const first = String(goal || "").split("\n")[0].trim();
  return first.length > 110 ? first.slice(0, 107) + "…" : first;
}

// ---------- composeur ----------
(function setupComposer() {
  const start = document.getElementById("task-start");
  const fresh = start.cloneNode(true);       // retire le gestionnaire d'app.js
  start.replaceWith(fresh);
  const goal = document.getElementById("task-goal");
  const at = document.getElementById("tk-at");
  const every = document.getElementById("tk-every");
  const label = () => document.getElementById("tk-start-label");

  const box = document.getElementById("tk-templates");
  TK_TEMPLATES.forEach(([name, text]) => {
    const b = tkEl("button", "mk-cat", name);
    b.type = "button";
    b.addEventListener("click", () => {
      goal.value = text;
      goal.focus();
      const i = text.indexOf("[");
      if (i >= 0) goal.setSelectionRange(i, text.indexOf("]", i) + 1);
    });
    box.appendChild(b);
  });

  document.querySelectorAll("#tk-when .mk-kind").forEach(b => b.addEventListener("click", () => {
    tk.when = b.dataset.when;
    document.querySelectorAll("#tk-when .mk-kind").forEach(x => x.classList.toggle("active", x === b));
    at.hidden = tk.when !== "later";
    every.hidden = tk.when !== "repeat";
    document.querySelector(".tk-opt").hidden = tk.when === "repeat";
    if (tk.when === "later" && !at.value) {
      const d = new Date(Date.now() + 3600e3);
      d.setMinutes(0, 0, 0);
      at.value = new Date(d - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
    }
    label().textContent = { now: "Lancer", later: "Programmer", repeat: "Créer la routine" }[tk.when];
  }));

  const launch = async () => {
    const text = goal.value.trim();
    if (!text) { goal.focus(); return; }
    let r;
    if (tk.when === "repeat") {
      r = await tkJson("POST", "/routines", { goal: text, every_minutes: parseInt(every.value, 10) || 60 });
      toast(r.result || r.error, r.error ? "error" : "success");
      refreshRoutines();
    } else {
      const body = { goal: text, infinite: document.getElementById("task-infinite").checked };
      if (tk.when === "later") {
        const when = new Date(at.value).getTime() / 1000;
        if (!when || when < Date.now() / 1000 + 30) { toast("Choisis une heure dans le futur.", "error"); return; }
        body.start_at = when;
      }
      r = await tkJson("POST", "/tasks/start", body);
      if (r.error) { toast(r.error, "error"); return; }
      toast(tk.when === "later" ? `Tâche programmée pour ${tkWhen(body.start_at)}.` : "Tâche lancée en arrière-plan.", "success");
      refreshTasks();
    }
    goal.value = "";
  };
  fresh.addEventListener("click", launch);
  goal.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) launch(); });

  document.querySelectorAll("#tk-filter .mk-kind").forEach(b => b.addEventListener("click", () => {
    tk.filter = b.dataset.f;
    document.querySelectorAll("#tk-filter .mk-kind").forEach(x => x.classList.toggle("active", x === b));
    refreshTasks();
  }));
  document.getElementById("tk-clear").addEventListener("click", async () => {
    const r = await tkJson("POST", "/tasks/clear");
    toast(r.result || "Fait.", "success");
    refreshTasks();
  });
  document.getElementById("tk-learning-log").addEventListener("click", () => {
    const v = document.getElementById("learning-log-viewer");
    v.hidden = !v.hidden;
  });
})();

// ---------- tableau des tâches ----------
async function refreshTasks() {
  let all = [];
  try { all = asArray(await (await fetch("/tasks")).json()); } catch (_) { return; }
  const tasks = all.filter(t => t.mode !== "learning" && !String(t.id).startsWith("routine_"));
  const count = (f) => tasks.filter(f).length;
  const problem = (t) => ["error", "timeout", "interrupted_by_restart", "stopped"].includes(t.status);
  const stats = document.getElementById("tk-stats");
  stats.innerHTML = "";
  [[count(t => t.status === "running"), "en cours"], [count(t => t.status === "scheduled"), "programmées"],
   [count(t => t.status === "done"), "terminées"], [all.filter(t => String(t.id).startsWith("routine_") && t.status === "running").length, "routines actives"]]
    .forEach(([n, l]) => { const s = tkEl("div", "ext-stat"); s.append(tkEl("b", "", String(n)), tkEl("span", "", l)); stats.appendChild(s); });

  const list = tasks.filter(t => tk.filter === "all" || (tk.filter === "problem" ? problem(t) : t.status === tk.filter))
    .sort((a, b) => (a.status === "running" ? -1 : 0) - (b.status === "running" ? -1 : 0) || (b.updated_at || 0) - (a.updated_at || 0));
  const box = document.getElementById("tasks-list");
  const keepScroll = new Map([...box.querySelectorAll(".tk-log")].map(e => [e.dataset.id, e.scrollTop]));
  box.innerHTML = "";
  if (!list.length) {
    const e = tkEl("div", "mk-empty");
    e.append(tkEl("strong", "", tasks.length ? "Rien dans ce filtre." : "Aucune tâche pour l'instant."),
      tkEl("span", "", tasks.length ? "" : "Écris un objectif ci-dessus ou choisis un modèle, puis lance-le."));
    box.appendChild(e);
    return;
  }
  for (const t of list) box.appendChild(await taskCard(t, keepScroll));
}

async function taskCard(t, keepScroll) {
  const [label, tone] = TK_STATUS[t.status] || [t.status, "off"];
  const c = tkEl("article", `tk-card tone-${tone}`);
  const head = tkEl("div", "tk-head");
  const pill = tkEl("span", `tk-pill tone-${tone}`, label);
  head.appendChild(pill);
  head.appendChild(tkEl("strong", "tk-title", tkTitle(t.goal)));
  c.appendChild(head);
  if (String(t.goal).length > 110 || String(t.goal).includes("\n")) {
    const full = tkEl("p", "tk-goal", t.goal);
    c.appendChild(full);
  }
  const meta = tkEl("div", "tk-meta");
  const now = Date.now() / 1000;
  if (t.status === "scheduled") meta.appendChild(tkEl("span", "", `Démarre ${tkWhen(t.scheduled_at)}`));
  else {
    if (t.started_at) meta.appendChild(tkEl("span", "", `Lancée ${tkWhen(t.started_at)}`));
    if (t.started_at) meta.appendChild(tkEl("span", "", `Durée ${tkDur((t.status === "running" ? now : t.updated_at || now) - t.started_at)}`));
    meta.appendChild(tkEl("span", "", `${t.steps || 0} étape${(t.steps || 0) > 1 ? "s" : ""}`));
  }
  if (t.infinite) meta.appendChild(tkEl("span", "tk-inf", "sans limite"));
  c.appendChild(meta);
  const plan = asArray(t.plan);
  if (plan.length) {
    const done = plan.filter(x => x.done).length;
    const pw = tkEl("details", "tk-plan");
    const sum = tkEl("summary");
    const bar = tkEl("span", "tk-plan-bar"); const fill = tkEl("i"); fill.style.width = Math.round(100 * done / plan.length) + "%"; bar.appendChild(fill);
    sum.append(tkEl("span", "tk-plan-n", `Plan : ${done}/${plan.length} étapes`), bar);
    pw.appendChild(sum);
    const ul = tkEl("ul");
    plan.forEach(x => ul.appendChild(tkEl("li", x.done ? "done" : "", x.text)));
    pw.appendChild(ul);
    c.appendChild(pw);
  } else if (t.status === "running") c.appendChild(tkEl("div", "tk-bar-run"));
  const last = [...(t.log || [])].reverse().find(e => ["progress", "done", "error", "notebook", "timeout", "stopped", "user_note"].includes(e.type));
  if (last) c.appendChild(tkEl("p", "tk-last", String(last.payload).slice(0, 300)));

  const actions = tkEl("div", "tk-actions");
  const act = (text, cls, fn) => { const b = tkEl("button", cls, text); b.type = "button"; b.addEventListener("click", fn); actions.appendChild(b); return b; };
  const id = encodeURIComponent(t.id);
  if (t.status === "running") act("Arrêter", "btn-danger-ghost btn-sm", async () => { await tkJson("POST", `/tasks/${id}/stop`); setTimeout(refreshTasks, 300); });
  if (["stopped", "error", "timeout", "interrupted_by_restart"].includes(t.status)) act("Reprendre", "btn-secondary btn-sm", async () => {
    const r = await tkJson("POST", `/tasks/${id}/resume`);
    toast(r.error || "Tâche reprise depuis son carnet de bord.", r.error ? "error" : "success");
    setTimeout(refreshTasks, 300);
  });
  if (t.status === "scheduled") act("Lancer maintenant", "btn-secondary btn-sm", async () => {
    await tkJson("DELETE", `/tasks/${id}`);
    await tkJson("POST", "/tasks/start", { goal: t.goal, infinite: !!t.infinite });
    refreshTasks();
  });
  if (["done", "stopped", "error", "timeout"].includes(t.status)) act("Relancer", "btn-ghost-sm", async () => {
    await tkJson("POST", "/tasks/start", { goal: t.goal, infinite: !!t.infinite });
    toast("Nouvelle exécution lancée.", "success");
    refreshTasks();
  });
  act("Modifier l'objectif", "btn-ghost-sm", () => {
    const g = document.getElementById("task-goal");
    g.value = t.goal;
    g.focus();
    g.scrollIntoView({ behavior: "smooth", block: "center" });
  });
  const logBtn = act(tk.openLog.has(t.id) ? "Masquer le journal" : "Journal", "btn-ghost-sm", () => {
    tk.openLog.has(t.id) ? tk.openLog.delete(t.id) : tk.openLog.add(t.id);
    refreshTasks();
  });
  if (t.status !== "scheduled") act(tk.openNb.has(t.id) ? "Masquer le carnet" : "Carnet de bord", "btn-ghost-sm", () => {
    tk.openNb.has(t.id) ? tk.openNb.delete(t.id) : tk.openNb.add(t.id);
    refreshTasks();
  });
  if (t.status !== "running") act("Supprimer", "btn-ghost-sm tk-del", async () => {
    if (!confirm("Supprimer cette tâche, son journal et son carnet ?")) return;
    const r = await tkJson("DELETE", `/tasks/${id}`);
    toast(r.result || r.error, r.error ? "error" : "success");
    refreshTasks();
  });
  c.appendChild(actions);
  if (t.status === "running") {
    // Guider la tâche pendant qu'elle travaille
    const say = tkEl("div", "tk-say");
    const inp = tkEl("input"); inp.type = "text"; inp.placeholder = "Donner une consigne à cette tâche (lue à la prochaine étape)…";
    const go = tkEl("button", "btn-sm", "Envoyer"); go.type = "button";
    const send = async () => {
      const text = inp.value.trim(); if (!text) return;
      const r = await tkJson("POST", `/tasks/${id}/message`, { text });
      toast(r.result || r.error, r.error ? "error" : "success"); inp.value = "";
    };
    go.addEventListener("click", send);
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") send(); });
    say.append(inp, go);
    c.appendChild(say);
  }

  if (tk.openLog.has(t.id)) {
    const ev = asArray(await tkJson("GET", `/tasks/${id}/events?limit=150`));
    const log = tkEl("div", "tk-log");
    log.dataset.id = t.id;
    const ICON = { tool_start: "⚙", tool_result: "↳", progress: "•", done: "✓", error: "✗", notebook: "✎", stopped: "■", timeout: "⏱",
      plan: "☰", user_note: "✉", learned: "✦" };
    ev.forEach(e => {
      const row = tkEl("div", `tk-ev ev-${e.type}`);
      row.appendChild(tkEl("span", "tk-ev-t", new Date(e.t * 1000).toLocaleTimeString("fr-FR")));
      row.appendChild(tkEl("span", "tk-ev-i", ICON[e.type] || "·"));
      let text = e.payload;
      if (e.type === "tool_start") text = e.payload.say || `${e.payload.tool} ${JSON.stringify(e.payload.args || {}).slice(0, 180)}`;
      else if (e.type === "tool_result") text = String(e.payload.result || "").slice(0, 260);
      else if (e.type === "plan") text = "Plan : " + asArray(e.payload).map(x => (x.done ? "✓ " : "○ ") + x.text).join(" · ");
      else if (e.type === "user_note") text = "Ta consigne : " + e.payload;
      else if (e.type === "learned") text = `Appris : ${e.payload.topic} — ${e.payload.text}`;
      row.appendChild(tkEl("span", "tk-ev-x", String(text)));
      log.appendChild(row);
    });
    if (!ev.length) log.appendChild(tkEl("div", "hint", "Journal vide pour l'instant."));
    c.appendChild(log);
    requestAnimationFrame(() => { log.scrollTop = keepScroll.has(t.id) ? keepScroll.get(t.id) : log.scrollHeight; });
  }
  if (tk.openNb.has(t.id)) {
    const nb = tkEl("pre", "tk-nb", await (await fetch(`/tasks/${id}/notebook`)).text());
    c.appendChild(nb);
  }
  return c;
}

// ---------- routines ----------
async function refreshRoutines() {
  const routines = asArray(await tkJson("GET", "/routines"));
  const box = document.getElementById("routines-list");
  box.innerHTML = "";
  if (!routines.length) {
    box.appendChild(tkEl("p", "hint", "Aucune routine. Choisis « Régulièrement » dans le composeur pour en créer une."));
    return;
  }
  routines.forEach(r => {
    const row = tkEl("div", "tk-mini" + (r.enabled ? "" : " is-off"));
    const txt = tkEl("div", "tk-mini-text");
    txt.append(tkEl("strong", "", r.name), tkEl("span", "", `${formatEvery(r.every_minutes)} · ${r.last_run ? "dernière " + tkWhen(r.last_run) : "jamais lancée"}`));
    row.appendChild(txt);
    const run = tkEl("button", "btn-ghost-sm", "Lancer");
    run.type = "button";
    run.addEventListener("click", async () => { const x = await tkJson("POST", `/routines/${r.id}/run`); toast(x.result, "success"); refreshRoutines(); });
    const sw = toggle(r.enabled, async (on) => { await tkJson("POST", `/routines/${r.id}/toggle`, { enabled: on }); refreshRoutines(); }, r.enabled ? "Mettre en pause" : "Activer");
    const del = tkEl("button", "btn-ghost-sm tk-del", "✕");
    del.type = "button";
    del.title = "Supprimer";
    del.addEventListener("click", async () => {
      if (!confirm(`Supprimer la routine « ${r.name} » ?`)) return;
      await tkJson("DELETE", `/routines/${r.id}`);
      refreshRoutines();
    });
    row.append(run, sw, del);
    box.appendChild(row);
  });
}

// ---------- programmes longue durée ----------
async function refreshProcesses() {
  const list = asArray(await tkJson("GET", "/processes"));
  const box = document.getElementById("processes-list");
  box.innerHTML = "";
  if (!list.length) { box.appendChild(tkEl("p", "hint", "Aucun programme en cours.")); return; }
  list.forEach(p => {
    const row = tkEl("div", "tk-mini tk-proc");
    const txt = tkEl("div", "tk-mini-text");
    txt.append(tkEl("strong", "", p.name || p.id), tkEl("span", "tk-mono", p.command || ""));
    const dot = tkEl("span", "tk-dot" + (p.status === "running" ? " on" : ""));
    dot.title = p.status === "running" ? "en cours" : "terminé";
    row.append(dot, txt);
    const logs = tkEl("button", "btn-ghost-sm", openLogs.has(p.id) ? "Masquer" : "Logs");
    logs.type = "button";
    logs.addEventListener("click", () => { openLogs.has(p.id) ? openLogs.delete(p.id) : openLogs.add(p.id); refreshProcesses(); });
    const stop = tkEl("button", "btn-ghost-sm tk-del", "Arrêter");
    stop.type = "button";
    stop.addEventListener("click", async () => { const r = await tkJson("POST", `/processes/${encodeURIComponent(p.id)}/stop`); toast(r.result); refreshProcesses(); });
    row.append(logs, stop);
    box.appendChild(row);
    if (openLogs.has(p.id)) {
      const pre = tkEl("pre", "tk-nb");
      fetch(`/processes/${encodeURIComponent(p.id)}/logs`).then(r => r.text()).then(t => { pre.textContent = t; pre.scrollTop = pre.scrollHeight; });
      box.appendChild(pre);
    }
  });
}


// ---------- apprentissage : axes choisis et journal de ce que l'IA a appris ----------
(function learningBox() {
  const box = document.querySelector(".tk-learning");
  if (!box) return;
  const focusRow = tkEl("div", "tk-say tk-focus");
  const fin = tkEl("input"); fin.type = "text"; fin.placeholder = "Axes à privilégier (facultatif) : ex. Rust, physique, cybersécurité défensive…";
  const fsave = tkEl("button", "btn-secondary btn-sm", "Enregistrer"); fsave.type = "button";
  fsave.addEventListener("click", async () => { const r = await tkJson("POST", "/learning/focus", { focus: fin.value }); toast(r.result, "success"); });
  focusRow.append(fin, fsave);
  const journal = tkEl("div", "tk-journal");
  box.querySelector(".learning-controls").before(focusRow);
  box.appendChild(journal);
  // Le bouton Démarrer d'app.js : on y joint les axes saisis
  const start = document.getElementById("learning-start");
  const fresh = start.cloneNode(true); start.replaceWith(fresh);
  fresh.addEventListener("click", async () => {
    const r = await tkJson("POST", "/learning/start", { focus: fin.value });
    toast(r.error || "Apprentissage libre démarré.", r.error ? "error" : "success");
    if (typeof refreshLearning === "function") refreshLearning();
    load();
  });
  async function load() {
    const d = await tkJson("GET", "/learning/journal");
    if (d.focus && document.activeElement !== fin) fin.value = d.focus;
    journal.innerHTML = "";
    const items = asArray(d.topics);
    journal.appendChild(tkEl("div", "tk-journal-head", items.length ? `${d.count} sujet(s) appris` : "Rien d'appris pour l'instant."));
    items.slice(0, 12).forEach(t => {
      const r = tkEl("details", "tk-learned");
      const sm = tkEl("summary");
      sm.append(tkEl("b", "", t.topic), tkEl("span", "", tkWhen(t.t) + (t.reviews ? ` · révisé ${t.reviews}×` : "")));
      r.append(sm, tkEl("p", "", t.text));
      journal.appendChild(r);
    });
  }
  load();
  setInterval(() => { if (document.getElementById("panel-tasks")?.classList.contains("active")) load(); }, 15000);
})();
