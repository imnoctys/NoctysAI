// ===================================================================================
// Aujourd'hui : ta journée d'un coup d'œil.
//  - bonjour, date, heure, météo de ta ville
//  - capture rapide : « rappelle-moi… » → rappel ; « chaque matin… » → routine ; sinon → question à l'IA
//  - au programme (rappels + prochaines routines), nouvelles de l'IA, pendant ton absence
//  - recettes (demandes à refaire en un clic, avec des {trous}), routines en langage naturel, reprendre
//  - « Demander sur mon écran » (Ctrl+Maj+Espace) : une capture de ce que tu regardes, jointe à ta question
// ===================================================================================
(function () {
  const root = document.getElementById("td-root");
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const api = async (m, u, b) => { const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined });
    const j = await r.json().catch(() => ({})); if (!r.ok && !j.error) j.error = `Erreur ${r.status}`; return j; };
  const say = (m, k) => typeof toast === "function" && toast(m, k || "info");
  const hm = (t) => new Date(t * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const dayOf = (t) => { const d = new Date(t * 1000), n = new Date(); const dd = Math.round((new Date(d.toDateString()) - new Date(n.toDateString())) / 864e5);
    return dd === 0 ? "aujourd'hui" : dd === 1 ? "demain" : d.toLocaleDateString("fr-FR", { weekday: "long" }); };
  const WICON = (c) => c == null ? "🌡" : c === 0 ? "☀️" : c <= 2 ? "🌤" : c === 3 ? "☁️" : c <= 48 ? "🌫" : c <= 67 ? "🌧" : c <= 77 ? "🌨" : c <= 82 ? "🌦" : c <= 86 ? "🌨" : "⛈";
  const LAST = "todaySeen";
  const fmtAt = (at) => { const [h, m] = at.split(":"); return `${+h} h` + (+m ? " " + m : ""); };
  let D = null, clockT = null;

  function chat(text, images) {
    document.querySelector('.rail-btn[data-tab="chat"]')?.click();
    const i = document.getElementById("input"); if (!i) return;
    i.value = text; i.dispatchEvent(new Event("input"));
    if (images && typeof addFiles === "function") addFiles(images);
    if (!images && typeof send === "function") send(); else i.focus();
  }

  // ---------------------------------------------------------------- squelette
  function build() {
    root.innerHTML = `
      <section class="td-hero">
        <div class="td-hello"><p class="td-date"></p><h1 class="td-greet">Bonjour</h1><p class="td-sub"></p></div>
        <div class="td-weather" aria-live="polite"></div>
        <form class="td-capture" autocomplete="off">
          <span class="td-cap-ic" aria-hidden="true">✦</span>
          <input type="text" class="td-cap-in" placeholder="Note, rappel, routine ou question… (« Rappelle-moi demain à 9 h d'appeler Léa »)" aria-label="Capture rapide">
          <button type="button" class="td-cap-screen" title="Demander sur mon écran (Ctrl+Maj+Espace)">📸</button>
          <button type="submit" class="btn-sm">Envoyer</button>
        </form>
        <div class="td-cap-hints"></div>
        <div class="td-cap-out" hidden></div>
      </section>
      <div class="td-grid">
        <section class="td-card td-agenda"><h2><span>🗓</span>Au programme</h2><div class="td-body"></div></section>
        <section class="td-card td-news"><h2><span>📣</span>Nouvelles de l'IA<b class="td-badge" hidden></b></h2><div class="td-body"></div></section>
        <section class="td-card td-away"><h2><span>🌙</span>Pendant ton absence</h2><div class="td-body"></div></section>
        <section class="td-card td-resume"><h2><span>↩</span>Reprendre</h2><div class="td-body"></div></section>
        <section class="td-card td-recipes td-wide"><h2><span>⚡</span>Recettes<small>tes demandes fréquentes, en un clic</small><button type="button" class="btn-ghost-sm td-add-recipe">＋ Nouvelle recette</button></h2><div class="td-body"></div></section>
        <section class="td-card td-routines td-wide"><h2><span>🔁</span>Routines<small>l'IA le fait toute seule, au bon moment</small></h2><div class="td-body"></div></section>
      </div>`;
    const f = root.querySelector(".td-capture"), inp = root.querySelector(".td-cap-in");
    f.addEventListener("submit", (e) => { e.preventDefault(); capture(inp.value); });
    root.querySelector(".td-cap-screen").addEventListener("click", () => screenAsk(inp.value));
    root.querySelector(".td-add-recipe").addEventListener("click", () => recipeDialog());
    const hints = root.querySelector(".td-cap-hints");
    [["⏰", "Rappelle-moi demain à 9 h de "], ["🔁", "Chaque matin à 8 h résume mes mails importants"], ["❓", "Qu'est-ce que je dois faire aujourd'hui ?"]].forEach(([ic, t]) => {
      const b = el("button", "td-hint"); b.type = "button"; b.append(el("span", "", ic), el("span", "", t.length > 38 ? t.slice(0, 36) + "…" : t));
      b.addEventListener("click", () => { inp.value = t; inp.focus(); inp.setSelectionRange(t.length, t.length); }); hints.appendChild(b); });
  }

  // ---------------------------------------------------------------- données
  async function load() {
    let since = 0; try { since = +localStorage.getItem(LAST) || 0; } catch (_) {}
    D = await api("GET", "/today?since=" + since);
    if (D.error) return;
    hero(); agenda(); news(); away(); resume(); recipes(); routines();
    try { localStorage.setItem(LAST, String(Date.now() / 1000)); } catch (_) {}
  }
  function hero() {
    const h = new Date().getHours();
    const hi = h < 5 ? "Bonne nuit" : h < 12 ? "Bonjour" : h < 18 ? "Bon après-midi" : "Bonsoir";
    root.querySelector(".td-greet").textContent = hi + (D.name ? ", " + D.name : "") + " 👋";
    const tick = () => { const n = new Date(); root.querySelector(".td-date").textContent = n.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }) + " · " + n.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }); };
    tick(); clearInterval(clockT); clockT = setInterval(tick, 15000);
    const nRem = (D.reminders || []).filter(r => r.at.slice(0, 10) === new Date().toISOString().slice(0, 10)).length;
    const unread = (D.news || []).filter(x => !x.read).length;
    root.querySelector(".td-sub").textContent = [nRem ? `${nRem} rappel${nRem > 1 ? "s" : ""} aujourd'hui` : "Aucun rappel aujourd'hui",
      unread ? `${unread} nouvelle${unread > 1 ? "s" : ""} de l'IA` : "", D.running && D.running.length ? `${D.running.length} tâche${D.running.length > 1 ? "s" : ""} en cours` : ""].filter(Boolean).join(" · ");
    const w = root.querySelector(".td-weather"); w.innerHTML = "";
    if (D.weather) {
      const x = D.weather;
      w.append(el("span", "td-wic", WICON(x.code)), (() => { const d = el("div"); d.append(el("b", "", `${Math.round(x.temp)}°`), el("span", "", x.label ? x.label[0].toUpperCase() + x.label.slice(1) : ""), el("small", "", `${x.city} · ${Math.round(x.min)}° / ${Math.round(x.max)}°${x.rain != null ? ` · pluie ${x.rain} %` : ""}`)); return d; })());
    } else {
      const b = el("button", "td-wcity"); b.type = "button"; b.append(el("span", "", "🌍"), el("span", "", D.city ? "Météo indisponible (hors ligne ?)" : "Ajoute ta ville pour la météo"));
      b.addEventListener("click", async () => { const c = prompt("Ta ville (pour la météo et les infos locales) :", D.city || ""); if (!c) return;
        await fetch("/user/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ city: c.trim() }) }).catch(() => {}); load(); });
      w.appendChild(b);
    }
  }
  function agenda() {
    const b = root.querySelector(".td-agenda .td-body"); b.innerHTML = "";
    const items = [];
    (D.reminders || []).forEach(r => items.push({ t: new Date(r.at).getTime() / 1000, ic: "⏰", title: r.text, sub: r.human || "", kind: "rem", id: r.id }));
    (D.routines || []).forEach(r => { if (r.next_run && r.next_run - Date.now() / 1000 < 36 * 3600) items.push({ t: r.next_run, ic: "🔁", title: r.name, sub: r.human, kind: "rout" }); });
    items.sort((a, b2) => a.t - b2.t);
    if (!items.length) { b.appendChild(el("p", "td-empty", "Rien de prévu. Écris « Rappelle-moi… » ou « Chaque matin… » en haut.")); return; }
    const ul = el("ol", "td-tl");
    items.slice(0, 8).forEach(x => {
      const li = el("li", "td-tli " + x.kind + (x.t < Date.now() / 1000 ? " past" : ""));
      li.append(el("time", "", hm(x.t)), el("span", "td-tldot", x.ic), (() => { const d = el("div"); d.append(el("b", "", x.title), el("small", "", x.kind === "rem" ? (x.sub || dayOf(x.t)) : dayOf(x.t) + (x.sub ? " · " + x.sub : ""))); return d; })());
      if (x.kind === "rem") { const done = el("button", "btn-ghost-sm", "✓"); done.type = "button"; done.title = "Fait";
        done.addEventListener("click", async () => { await fetch("/reminders/" + x.id, { method: "DELETE" }); li.remove(); }); li.appendChild(done); }
      ul.appendChild(li);
    });
    b.appendChild(ul);
  }
  function news() {
    const b = root.querySelector(".td-news .td-body"); b.innerHTML = "";
    const items = D.news || []; const unread = items.filter(x => !x.read).length;
    const badge = root.querySelector(".td-news .td-badge"); badge.hidden = !unread; badge.textContent = unread;
    if (!items.length) { b.appendChild(el("p", "td-empty", "Quand l'IA finit une tâche, une routine ou repère quelque chose pour toi, ça arrive ici (et en notification si tu les as activées).")); return; }
    const KIND = { done: "✅", alert: "⚠️", watch: "👀", routine: "🔁", info: "💬" };
    items.slice(0, 6).forEach(x => {
      const it = el("article", "td-new" + (x.read ? "" : " unread"));
      it.append(el("span", "td-newic", KIND[x.kind] || "💬"));
      const t = el("div"); t.append(el("b", "", x.title), el("small", "", new Date(x.t * 1000).toLocaleString("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit" })));
      if (x.body) { const p = el("p", "", x.body.length > 220 ? x.body.slice(0, 220) + "…" : x.body); t.appendChild(p); }
      it.appendChild(t);
      it.addEventListener("click", async () => { if (!x.read) { await api("POST", "/news/read", { id: x.id }); x.read = true; it.classList.remove("unread"); news(); } });
      b.appendChild(it);
    });
    if (unread > 1) { const all = el("button", "btn-ghost-sm", "Tout marquer comme lu"); all.type = "button"; all.addEventListener("click", async () => { await api("POST", "/news/read", {}); load(); }); b.appendChild(all); }
  }
  function away() {
    const b = root.querySelector(".td-away .td-body"); b.innerHTML = "";
    const a = D.activity || {};
    if (D.running && D.running.length) {
      const r = el("div", "td-running"); r.appendChild(el("b", "", "En cours"));
      D.running.forEach(t => r.appendChild(el("span", "td-run", (t.goal || t.id || "tâche").slice(0, 70))));
      b.appendChild(r);
    }
    if (!a.total) { b.appendChild(el("p", "td-empty", "L'IA n'a rien fait depuis ta dernière visite.")); }
    else {
      b.appendChild(el("p", "td-awayt", `${a.total} action${a.total > 1 ? "s" : ""} depuis ta dernière visite` + (a.errors ? `, dont ${a.errors} échec${a.errors > 1 ? "s" : ""}` : "") + "."));
      const chips = el("div", "td-chips");
      Object.entries(a.counts || {}).forEach(([k, n]) => chips.appendChild(el("span", "td-chip", `${k} · ${n}`)));
      b.appendChild(chips);
      const ul = el("ul", "td-hl");
      (a.highlights || []).forEach(h => { const li = el("li", h.ok ? "" : "bad"); li.append(el("time", "", new Date(h.t * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })), el("span", "", h.say + (h.n > 1 ? ` (${h.n} fois)` : "") + (h.ok ? "" : ", échec"))); ul.appendChild(li); });
      b.appendChild(ul);
      const more = el("button", "btn-ghost-sm", "Tout le journal →"); more.type = "button"; more.addEventListener("click", () => window.Safety && window.Safety.open()); b.appendChild(more);
    }
  }
  function resume() {
    const b = root.querySelector(".td-resume .td-body"); b.innerHTML = "";
    (D.conversations || []).forEach(c => {
      const x = el("button", "td-conv"); x.type = "button"; x.append(el("span", "", "💬"), el("b", "", c.title || "Conversation"), el("small", "", c.updated ? new Date((c.updated > 1e12 ? c.updated : c.updated * 1000)).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : ""));
      x.addEventListener("click", async () => { document.querySelector('.rail-btn[data-tab="chat"]')?.click(); await fetch(`/conversations/${c.id}/switch`, { method: "POST" });
        const sel = document.getElementById("conversation-select"); if (sel) sel.value = c.id; if (typeof loadConversationMessages === "function") loadConversationMessages(c.id); });
      b.appendChild(x);
    });
    if ((D.projects || []).length) {
      const p = el("div", "td-projects"); p.appendChild(el("small", "", "Projets"));
      D.projects.forEach(pr => { const x = el("button", "td-proj"); x.type = "button"; x.textContent = (pr.emoji || "📁") + " " + pr.name;
        x.addEventListener("click", () => { try { localStorage.setItem("activeProject", pr.id); } catch (_) {} document.querySelector('.rail-btn[data-tab="chat"]')?.click(); window.Projects && window.Projects.choose && window.Projects.choose(pr.id); });
        p.appendChild(x); });
      b.appendChild(p);
    }
    if (D.memories != null) { const m = el("button", "td-mem"); m.type = "button"; m.append(el("span", "", "🧠"), el("span", "", `Ce que l'IA sait de toi : ${D.memories} souvenir${D.memories > 1 ? "s" : ""}`));
      m.addEventListener("click", () => document.querySelector('.rail-btn[data-tab="memory"]')?.click()); b.appendChild(m); }
  }

  // ---------------------------------------------------------------- recettes
  function recipes() {
    const b = root.querySelector(".td-recipes .td-body"); b.innerHTML = "";
    const items = D.recipes || [];
    const grid = el("div", "td-rgrid");
    items.forEach(r => {
      const t = el("div", "td-recipe" + (r.pinned ? " pinned" : "")); t.tabIndex = 0; t.setAttribute("role", "button");
      t.append(el("span", "td-rem", r.emoji || "⚡"), (() => { const d = el("div"); d.append(el("b", "", r.name), el("small", "", r.params.length ? "à remplir : " + r.params.join(", ") : (r.runs ? `utilisée ${r.runs} fois` : "prête"))); return d; })());
      const ed = el("button", "td-redit", "✎"); ed.type = "button"; ed.title = "Modifier"; ed.addEventListener("click", (e) => { e.stopPropagation(); recipeDialog(r); }); t.appendChild(ed);
      const go = () => runRecipe(r); t.addEventListener("click", go); t.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
      grid.appendChild(t);
    });
    const add = el("button", "td-recipe td-radd"); add.type = "button"; add.append(el("span", "td-rem", "＋"), (() => { const d = el("div"); d.append(el("b", "", "Nouvelle recette"), el("small", "", "ou ⚡ sous un de tes messages")); return d; })());
    add.addEventListener("click", () => recipeDialog()); grid.appendChild(add);
    b.appendChild(grid);
    (D.suggestions || []).filter(s => s.kind === "recipe").forEach(s => b.appendChild(suggest(s)));
  }
  function runRecipe(r) {
    const fill = (vals) => { let p = r.prompt; r.params.forEach(k => { p = p.split("{" + k + "}").join(vals[k] || ""); }); api("POST", `/recipes/${r.id}/used`); chat(p); };
    if (!r.params.length) return fill({});
    dialog(`${r.emoji || "⚡"} ${r.name}`, (box) => {
      const ins = {};
      r.params.forEach((k, i) => { const l = el("label", "td-field"); l.appendChild(el("span", "", k)); const x = el("input", "td-input"); x.placeholder = k; l.appendChild(x); box.appendChild(l); ins[k] = x; if (!i) setTimeout(() => x.focus(), 50); });
      const prev = el("p", "td-preview"); const upd = () => { let p = r.prompt; r.params.forEach(k => { p = p.split("{" + k + "}").join(ins[k].value || `{${k}}`); }); prev.textContent = p; };
      Object.values(ins).forEach(x => x.addEventListener("input", upd)); upd(); box.appendChild(prev);
      const go = el("button", "btn-sm", "Lancer"); go.type = "button";
      go.addEventListener("click", () => { const v = {}; r.params.forEach(k => v[k] = ins[k].value.trim()); box.closest(".td-dlg").remove(); fill(v); });
      box.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.tagName === "INPUT") go.click(); });
      return go;
    });
  }
  function recipeDialog(r, seed) {
    r = r || {};
    dialog(r.id ? "Modifier la recette" : "Nouvelle recette", (box) => {
      box.appendChild(el("p", "td-tip", "Écris la demande comme tu l'écrirais dans le chat. Mets entre accolades ce qui change à chaque fois : « Résume {sujet} en {nombre} points »."));
      const row = el("div", "td-row");
      const em = el("input", "td-input td-emoji"); em.value = r.emoji || "⚡"; em.maxLength = 4; em.setAttribute("aria-label", "Emoji");
      const nm = el("input", "td-input"); nm.placeholder = "Nom (ex. Résumé express)"; nm.value = r.name || "";
      row.append(em, nm); box.appendChild(row);
      const pr = el("textarea", "td-input"); pr.rows = 4; pr.placeholder = "Résume {sujet} en 5 points clairs, avec les sources."; pr.value = r.prompt || seed || "";
      box.appendChild(pr);
      const ps = el("p", "td-params"); const up = () => { const p = [...new Set((pr.value.match(/\{([^{}]{1,30})\}/g) || []).map(x => x.slice(1, -1).trim()))]; ps.textContent = p.length ? "À remplir à chaque fois : " + p.join(", ") : "Aucun trou : la recette part telle quelle."; };
      pr.addEventListener("input", up); up(); box.appendChild(ps);
      const pin = el("label", "td-check"); const pi = el("input"); pi.type = "checkbox"; pi.checked = !!r.pinned; pin.append(pi, el("span", "", "Épingler en premier")); box.appendChild(pin);
      if (r.id) { const del = el("button", "btn-danger-ghost btn-sm", "Supprimer"); del.type = "button"; del.addEventListener("click", async () => { await api("DELETE", "/recipes/" + r.id); box.closest(".td-dlg").remove(); load(); }); box.appendChild(del); }
      setTimeout(() => (seed ? nm : pr).focus(), 50);
      const go = el("button", "btn-sm", "Enregistrer"); go.type = "button";
      go.addEventListener("click", async () => { const x = await api("POST", "/recipes", { id: r.id, name: nm.value, prompt: pr.value, emoji: em.value, pinned: pi.checked });
        if (x.error) return say(x.error, "error"); box.closest(".td-dlg").remove(); say("Recette enregistrée : elle est dans Aujourd'hui.", "success"); load(); });
      return go;
    });
  }

  // ---------------------------------------------------------------- routines
  function routines() {
    const b = root.querySelector(".td-routines .td-body"); b.innerHTML = "";
    const add = el("form", "td-radd-form"); add.autocomplete = "off";
    const inp = el("input", "td-input"); inp.placeholder = "Décris-la : « chaque matin à 8 h résume mes mails importants », « le lundi à 9 h prépare ma semaine »…";
    const go = el("button", "btn-sm", "Créer"); go.type = "submit"; add.append(inp, go);
    add.addEventListener("submit", (e) => { e.preventDefault(); proposeRoutine(inp.value, b); });
    b.appendChild(add);
    const list = el("div", "td-rlist");
    (D.routinesAll || D.routines || []).forEach(r => list.appendChild(routineRow(r)));
    b.appendChild(list);
    if (!(D.routines || []).length) list.appendChild(el("p", "td-empty", "Aucune routine. Exemples : « chaque soir à 21 h fais le point sur ma journée », « toutes les 2 heures vérifie le prix du vélo »."));
    (D.suggestions || []).filter(s => s.kind === "routine").forEach(s => b.appendChild(suggest(s, inp)));
    api("GET", "/routines").then(all => { if (Array.isArray(all)) { list.innerHTML = ""; all.forEach(r => list.appendChild(routineRow(r))); if (!all.length) list.appendChild(el("p", "td-empty", "Aucune routine pour l'instant.")); } });
  }
  function routineRow(r) {
    const row = el("div", "td-rrow" + (r.enabled ? "" : " off"));
    row.append(el("span", "td-rclock", r.at ? fmtAt(r.at) : "⟳"));
    const t = el("div"); t.append(el("b", "", r.name), el("small", "", (r.human || "") + (r.enabled && r.next_run ? ` · prochaine : ${dayOf(r.next_run)} ${hm(r.next_run)}` : r.enabled ? "" : " · en pause")));
    row.appendChild(t);
    const acts = el("span", "td-racts");
    const mk = (x, title, fn) => { const k = el("button", "btn-ghost-sm", x); k.type = "button"; k.title = title; k.addEventListener("click", fn); acts.appendChild(k); };
    mk("▶", "Lancer maintenant", async () => { const x = await api("POST", `/routines/${r.id}/run`); say(x.result || "Lancée.", "success"); });
    mk(r.enabled ? "⏸" : "⏵", r.enabled ? "Mettre en pause" : "Reprendre", async () => { await api("POST", `/routines/${r.id}/toggle`, { enabled: !r.enabled }); load(); });
    mk("✕", "Supprimer", async () => { if (!confirm(`Supprimer la routine « ${r.name} » ?`)) return; await api("DELETE", `/routines/${r.id}`); load(); });
    row.appendChild(acts);
    return row;
  }
  async function proposeRoutine(text, host) {
    if (!text.trim()) return;
    const p = await api("POST", "/routines/parse", { text });
    const out = el("div", "td-propose");
    if (!p.ok) { out.append(el("b", "", "Je n'ai pas compris quand la lancer."), el("small", "", "Précise un moment : « chaque matin à 8 h », « le lundi à 9 h », « toutes les 2 heures »…")); }
    else {
      out.append(el("span", "td-rclock big", p.at ? fmtAt(p.at) : "⟳"));
      const t = el("div"); t.append(el("b", "", p.goal), el("small", "", p.human)); out.appendChild(t);
      const ok = el("button", "btn-sm", "Créer la routine"); ok.type = "button";
      ok.addEventListener("click", async () => { const r = await api("POST", "/routines", { goal: p.goal, name: p.goal.slice(0, 50), at: p.at, days: p.days, every_minutes: p.every_minutes || 60 });
        say(r.result || r.error, r.error ? "error" : "success"); out.remove(); load(); });
      out.appendChild(ok);
    }
    host.querySelector(".td-propose")?.remove();
    host.querySelector(".td-radd-form").after(out);
  }
  function suggest(s, inp) {
    const x = el("div", "td-suggest"); x.append(el("span", "", "💡"), el("span", "", s.text));
    const b = el("button", "btn-ghost-sm", s.kind === "recipe" ? "Créer" : "Proposer"); b.type = "button";
    b.addEventListener("click", () => { if (s.kind === "recipe") recipeDialog(null, s.seed); else { const i = inp || root.querySelector(".td-routines .td-input"); i.value = s.seed; proposeRoutine(s.seed, root.querySelector(".td-routines .td-body")); } });
    x.appendChild(b); return x;
  }

  // ---------------------------------------------------------------- capture rapide
  async function capture(text) {
    text = (text || "").trim(); if (!text) return;
    const out = root.querySelector(".td-cap-out"); const inp = root.querySelector(".td-cap-in");
    const r = await api("POST", "/today/capture", { text });
    if (r.error) return say(r.error, "error");
    out.innerHTML = ""; out.hidden = false;
    if (r.kind === "reminder") { out.append(el("span", "", "⏰"), el("b", "", "Rappel créé : "), el("span", "", `${r.text || ""} — ${r.human || ""}`)); inp.value = ""; load(); setTimeout(() => { out.hidden = true; }, 6000); return; }
    if (r.kind === "routine") {
      const p = r.proposal; out.append(el("span", "", "🔁"), el("b", "", "Routine : "), el("span", "", `${p.goal} — ${p.human}`));
      const ok = el("button", "btn-sm", "Créer"); ok.type = "button";
      ok.addEventListener("click", async () => { const x = await api("POST", "/routines", { goal: p.goal, name: p.goal.slice(0, 50), at: p.at, days: p.days, every_minutes: p.every_minutes || 60 }); say(x.result || x.error, x.error ? "error" : "success"); out.hidden = true; inp.value = ""; load(); });
      const no = el("button", "btn-ghost-sm", "Plutôt demander à l'IA"); no.type = "button"; no.addEventListener("click", () => { out.hidden = true; inp.value = ""; chat(text); });
      out.append(ok, no); return;
    }
    inp.value = ""; out.hidden = true; chat(text);
  }

  // ---------------------------------------------------------------- demander sur mon écran
  async function screenAsk(question) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) return say("Ce navigateur ne sait pas capturer l'écran.", "error");
    let stream;
    try { stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: "monitor" }, audio: false }); }
    catch (_) { return; }   // annulé
    try {
      const v = document.createElement("video"); v.srcObject = stream; v.muted = true; await v.play();
      await new Promise(r => setTimeout(r, 350));
      const c = document.createElement("canvas"); const k = Math.min(1, 1920 / v.videoWidth); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
      c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
      const blob = await new Promise(r => c.toBlob(r, "image/jpeg", 0.88));
      const file = new File([blob], `ecran-${Date.now()}.jpg`, { type: "image/jpeg" });
      chat(question && question.trim() ? question.trim() : "Regarde mon écran : ", [file]);
      say("Capture jointe à ton message : écris ta question puis envoie.", "success");
    } finally { stream.getTracks().forEach(t => t.stop()); }
  }
  document.addEventListener("keydown", (e) => { if (e.ctrlKey && e.shiftKey && e.code === "Space") { e.preventDefault(); screenAsk(""); } });

  // ---------------------------------------------------------------- petite fenêtre
  function dialog(title, fill) {
    const m = el("div", "arena td-dlg visible"); m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true"); m.setAttribute("aria-label", title);
    const box = el("div", "ar-box td-dlg-box"); const h = el("header", "ar-head"); const x = el("button", "ar-x", "×"); x.type = "button"; x.setAttribute("aria-label", "Fermer");
    h.append(el("h2", "", title), x); const body = el("div", "td-dlg-body"); box.append(h, body); m.appendChild(box); document.body.appendChild(m);
    const close = () => m.remove();
    const act = fill(body); if (act) { const f = el("footer", "td-dlg-foot"); const c = el("button", "btn-ghost-sm", "Annuler"); c.type = "button"; c.addEventListener("click", close); f.append(c, act); box.appendChild(f); }
    x.addEventListener("click", close); m.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); }); m.addEventListener("mousedown", (e) => { if (e.target === m) close(); });
  }

  // ---------------------------------------------------------------- partout
  const prev = window.handleExtraEvent;
  window.handleExtraEvent = function (msg) {
    if (msg && msg.type === "ui_event" && msg.action === "news" && msg.item) {
      if (typeof notify === "function") notify(msg.item.title, (msg.item.body || "").slice(0, 160));
      if (document.getElementById("panel-today")?.classList.contains("active")) load();
      const b = document.querySelector('.rail-btn[data-tab="today"]'); if (b) b.classList.add("has-news");
      return true;
    }
    return prev ? prev(msg) : false;
  };
  window.Today = { open: () => document.querySelector('.rail-btn[data-tab="today"]')?.click(), reload: load, newRecipe: (t) => recipeDialog(null, t), screenAsk };
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Aujourd'hui", icon: "☀", label: "Ouvrir Aujourd'hui", run: () => window.Today.open() },
    { group: "Aujourd'hui", icon: "📸", label: "Demander sur mon écran (Ctrl+Maj+Espace)", run: () => screenAsk("") },
    { group: "Aujourd'hui", icon: "⚡", label: "Nouvelle recette", run: () => recipeDialog() },
  ]);
  if (root) {
    build();
    document.querySelector('.rail-btn[data-tab="today"]')?.addEventListener("click", (e) => { e.currentTarget.classList.remove("has-news"); load(); });
  }
})();
