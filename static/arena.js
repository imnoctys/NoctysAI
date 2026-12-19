// ===================================================================================
// Arène des modèles : la même question à 2, 3 ou 4 modèles côte à côte, avec leur vitesse réelle.
// À l'aveugle (noms cachés et ordre tiré au sort), juge IA qui note les réponses sans savoir qui est qui,
// vote, classement Elo et historique des duels — tout est gardé sur ce PC.
// Les modèles locaux passent l'un après l'autre (une seule carte graphique) ; les modèles par API en même temps.
// ===================================================================================
(function () {
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  const get = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } };
  const set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const LETTERS = ["A", "B", "C", "D"];
  const short = (m) => {
    if (!m) return "";
    if (m.startsWith("api:")) { const [, p, ...rest] = m.split(":"); const id = rest.join(":"); return `${id.split("/").pop()} · ${(window.ApiModels && window.ApiModels.providerName(p)) || p}`; }
    return m.split("/").pop();
  };
  const logo = (m, s) => { try { return window.Logo ? window.Logo.model(m.startsWith("api:") ? m.split(":").slice(2).join(":") : m, s) : el("i"); } catch (_) { return el("i"); } };
  const EXAMPLES = [
    ["Explication", "Explique la différence entre un processus et un thread, avec une analogie."],
    ["Code", "Écris une fonction Python qui trouve les doublons dans une liste, avec ses tests."],
    ["Conseil", "J'ai 1 500 € pour un PC de jeu en 1440p : propose une configuration et justifie chaque choix."],
    ["Créatif", "Écris un court poème sur la nuit, en alexandrins."],
    ["Logique", "Un train part à 14 h à 120 km/h, un autre à 15 h à 160 km/h sur la même voie. Quand le rattrape-t-il ?"],
    ["Piège", "Combien de fois la lettre « r » apparaît-elle dans « strawberry » ?"],
  ];

  let root = null, running = [], run = null, models = [];

  async function modelList() {
    const out = [];
    try {
      const d = await (await fetch("/models/smart")).json();
      (d.models || []).forEach(m => out.push({ id: m.name, label: (m.title ? m.title + (m.variant ? " " + m.variant : "") : short(m.name)), size: m.size_gb ? String(Math.round(m.size_gb * 10) / 10).replace(".", ",") : null,
        fit: (m.fit && m.fit.level) || "", fitText: (m.fit && (m.fit.label || m.fit.text)) || "" }));
    } catch (_) {
      try { const d = await (await fetch("/models")).json(); (d.installed || []).forEach(m => { const id = m.name || m; if (!/embed|nomic|bge/i.test(id)) out.push({ id, label: id }); }); } catch (_) {}
    }
    (window.ApiModels ? window.ApiModels.pinned() : []).forEach(id => out.push({ id, label: short(id), api: true, fit: "api" }));
    return out;
  }
  const FIT = { gpu: ["Carte graphique", "ok"], ok: ["Carte graphique", "ok"], mixte: ["GPU + RAM", "mid"], partiel: ["GPU + RAM", "mid"], cpu: ["Processeur (lent)", "mid"],
    trop: ["Trop gros maintenant", "bad"], api: ["En ligne", "api"] };
  const fitOf = (m) => FIT[m && m.fit] || (m && m.fitText ? [m.fitText, "mid"] : null);

  function build() {
    root = el("div", "arena");
    root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Arène des modèles");
    root.innerHTML = `
      <div class="ar-box">
        <header class="ar-head">
          <div><h2>Arène des modèles</h2><p>La même question à plusieurs modèles. Compare la qualité et la vitesse réelle, fais juger par une IA, vote.</p></div>
          <div class="ar-tabs"><button type="button" data-t="duel" class="on">Duel</button><button type="button" data-t="rank">Classement</button><button type="button" data-t="hist">Historique</button></div>
          <button type="button" class="ar-x" aria-label="Fermer">×</button>
        </header>
        <section class="ar-duel">
          <div class="ar-pick"></div>
          <div class="ar-ask">
            <textarea rows="3" placeholder="Pose ta question aux modèles… (Ctrl+Entrée pour lancer)"></textarea>
            <div class="ar-row">
              <div class="ar-ex"></div>
              <label class="ar-opt"><input type="checkbox" data-o="blind"> À l'aveugle</label>
              <label class="ar-opt"><input type="checkbox" data-o="think"> Réflexion</label>
              <label class="ar-opt"><input type="checkbox" data-o="judge"> Juge IA auto</label>
              <button type="button" class="ar-go">Lancer</button>
            </div>
          </div>
          <div class="ar-stage"></div>
          <div class="ar-cols"></div>
          <div class="ar-vote" hidden></div>
          <div class="ar-verdict" hidden></div>
        </section>
        <section class="ar-rank" hidden></section>
        <section class="ar-hist" hidden></section>
      </div>`;
    document.body.appendChild(root);
    const ex = root.querySelector(".ar-ex");
    EXAMPLES.forEach(([k, t]) => { const b = el("button", "ar-chip", k); b.type = "button"; b.title = t;
      b.addEventListener("click", () => { root.querySelector("textarea").value = t; root.querySelector("textarea").focus(); }); ex.appendChild(b); });
    root.querySelector(".ar-x").addEventListener("click", close);
    root.addEventListener("mousedown", (e) => { if (e.target === root) close(); });
    root.querySelector(".ar-go").addEventListener("click", duel);
    root.querySelector("textarea").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); duel(); } });
    root.querySelectorAll(".ar-tabs button").forEach(b => b.addEventListener("click", () => tab(b.dataset.t)));
    const opts = get("arenaOpts", {});
    root.querySelectorAll("[data-o]").forEach(c => { c.checked = !!opts[c.dataset.o]; c.addEventListener("change", () => {
      const o = get("arenaOpts", {}); o[c.dataset.o] = c.checked; set("arenaOpts", o); }); });
  }
  function tab(t) {
    root.querySelectorAll(".ar-tabs button").forEach(b => b.classList.toggle("on", b.dataset.t === t));
    root.querySelector(".ar-duel").hidden = t !== "duel";
    root.querySelector(".ar-rank").hidden = t !== "rank";
    root.querySelector(".ar-hist").hidden = t !== "hist";
    if (t === "rank") renderRank();
    if (t === "hist") renderHist();
  }

  // ---------- choix des modèles (2 à 4) : cartes avec logo, taille, place en mémoire, score ----------
  let picks = [];
  function defaultPicks() {
    const good = models.filter(m => m.fit !== "trop");
    const pool = (good.length >= 2 ? good : models).map(m => m.id);
    const two = [...new Set(pool)].slice(0, 2);
    while (two.length && two.length < 2) two.push(two[0]);   // un seul modèle : il affronte lui-même (ex. avec/sans réflexion)
    return two;
  }
  function renderPicks() {
    const box = root.querySelector(".ar-pick");
    box.innerHTML = "";
    picks = get("arenaSel", []).filter(id => models.some(m => m.id === id)).slice(0, 4);
    if (picks.length < 2) picks = defaultPicks();
    const elo = get("arenaElo", {});
    picks.slice(0, 4).forEach((id, i) => {
      const m = models.find(x => x.id === id) || { id, label: short(id) };
      const card = el("button", "ar-mcard"); card.type = "button"; card.title = "Changer de modèle";
      const lg = el("span", "ar-mlogo"); lg.appendChild(logo(id, 34));
      const txt = el("span", "ar-mtxt");
      txt.append(el("small", "", "Modèle " + LETTERS[i]), el("b", "", m.label || short(id)));
      const meta = el("span", "ar-mmeta");
      const f = fitOf(m); if (f) meta.appendChild(el("i", "ar-fit " + f[1], f[0]));
      if (m.size) meta.appendChild(el("i", "", m.size + " Go"));
      if (elo[id]) meta.appendChild(el("i", "", "Score " + elo[id].r));
      txt.appendChild(meta);
      card.append(lg, txt, el("span", "ar-mcaret", "▾"));
      card.addEventListener("click", () => pickPopover(card, i));
      const wrap = el("div", "ar-mwrap"); wrap.appendChild(card);
      if (i >= 2) {
        const rm = el("button", "ar-rm", "×"); rm.type = "button"; rm.title = "Retirer ce modèle"; rm.setAttribute("aria-label", "Retirer");
        rm.addEventListener("click", () => { picks.splice(i, 1); set("arenaSel", picks); renderPicks(); });
        wrap.appendChild(rm);
      }
      box.appendChild(wrap);
      if (i < picks.length - 1) box.appendChild(el("span", "ar-vs", "VS"));
    });
    if (picks.length < 4 && models.length > picks.length) {
      const add = el("button", "ar-add", "＋ Ajouter"); add.type = "button"; add.title = "Jusqu'à 4 modèles";
      add.addEventListener("click", () => { const n = models.find(m => !picks.includes(m.id) && m.fit !== "trop") || models.find(m => !picks.includes(m.id)); if (n) { picks.push(n.id); set("arenaSel", picks); renderPicks(); } });
      box.appendChild(add);
    }
    if (!models.length) box.appendChild(el("p", "ar-empty", "Aucun modèle : installe-en un (onglet Modèles) ou épingle un modèle par API."));
    renderStage();
  }
  function pickPopover(anchor, i) {
    document.querySelector(".ar-mpop")?.remove();
    const pop = el("div", "ar-mpop"); pop.setAttribute("role", "listbox");
    const q = el("input"); q.type = "search"; q.placeholder = "Chercher un modèle…";
    const list = el("div", "ar-mlist");
    const paint = () => {
      const t = q.value.toLowerCase();
      list.replaceChildren(...models.filter(m => !t || m.id.toLowerCase().includes(t)).map(m => {
        const r = el("button", "ar-mrow" + (m.id === picks[i] ? " on" : "") + (picks.includes(m.id) && m.id !== picks[i] ? " used" : "")); r.type = "button";
        const lg = el("span"); lg.appendChild(logo(m.id, 24));
        const tx = el("span", "ar-mrtxt"); tx.append(el("b", "", m.label || short(m.id)));
        const f = fitOf(m); const meta = el("small", "", [f && f[0], m.size && m.size + " Go"].filter(Boolean).join(" · ")); tx.appendChild(meta);
        r.append(lg, tx);
        if (f) r.appendChild(el("i", "ar-dot " + f[1]));
        r.addEventListener("click", () => { picks[i] = m.id; set("arenaSel", picks); pop.remove(); renderPicks(); });
        return r;
      }));
    };
    q.addEventListener("input", paint);
    q.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); pop.remove(); } if (e.key === "Enter") list.querySelector(".ar-mrow")?.click(); });
    pop.append(q, list); paint();
    root.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(r.left, innerWidth - 360)) + "px"; pop.style.top = (r.bottom + 6) + "px";
    setTimeout(() => q.focus(), 20);
    const off = (e) => { if (!pop.contains(e.target) && !anchor.contains(e.target)) { pop.remove(); document.removeEventListener("mousedown", off, true); } };
    document.addEventListener("mousedown", off, true);
  }
  // Scène d'accueil : le podium tant qu'aucun duel n'est lancé
  function renderStage() {
    const st = root.querySelector(".ar-stage");
    if (!st) return;
    const cols = root.querySelector(".ar-cols");
    st.hidden = !!cols.children.length;
    st.innerHTML = "";
    const rows = Object.entries(get("arenaElo", {})).sort((x, y) => y[1].r - x[1].r).slice(0, 3);
    if (rows.length) {
      const pod = el("div", "ar-podium");
      [1, 0, 2].forEach(k => { const r = rows[k]; if (!r) return;
        const c = el("div", "ar-pod p" + (k + 1)); const lg = el("span"); lg.appendChild(logo(r[0], 40));
        c.append(el("span", "ar-pod-rank", String(k + 1)), lg, el("b", "", short(r[0])), el("small", "", `${r[1].r} pts · ${r[1].w} victoire${r[1].w > 1 ? "s" : ""}`));
        pod.appendChild(c); });
      st.append(el("p", "ar-stage-t", "Ton classement"), pod);
    } else {
      st.append(el("p", "ar-stage-t", "Pose une question, lance le duel, puis vote ou fais juger par une IA : le classement se construit tout seul."));
    }
    const h = get("arenaHistory", [])[0];
    if (h) {
      const last = el("button", "ar-last"); last.type = "button";
      last.append(el("small", "", "Dernier duel"), el("span", "", h.prompt.slice(0, 120)));
      last.addEventListener("click", () => { root.querySelector("textarea").value = h.prompt; root.querySelector("textarea").focus(); });
      st.appendChild(last);
    }
  }
  const currentSel = () => picks.slice(0, 4);

  async function open(prompt) {
    if (!root) build();
    root.classList.add("visible");
    models = await modelList();
    renderPicks();
    if (prompt) root.querySelector("textarea").value = prompt;
    setTimeout(() => root.querySelector("textarea").focus(), 60);
  }
  function close() {
    if (!root) return;
    running.forEach(c => { try { c.abort(); } catch (_) {} });
    running = [];
    root.classList.remove("visible");
  }

  // ---------- un modèle répond ----------
  async function streamCol(col, model, prompt, think) {
    const out = col.querySelector(".ar-out"), state = col.querySelector(".ar-state"), met = col.querySelector(".ar-metrics");
    state.textContent = "Réponse en cours…"; col.classList.add("busy");
    const ctrl = new AbortController(); running.push(ctrl);
    let text = "", result = { ok: false };
    const t0 = performance.now(); let firstAt = 0;
    const live = setInterval(() => { if (!col.classList.contains("busy")) return;
      const secs = (performance.now() - t0) / 1000, tok = Math.round(text.length / 4);
      state.textContent = (firstAt ? "Écrit… " : "Réfléchit… ") + secs.toFixed(1).replace(".", ",") + " s" + (tok ? ` · ≈ ${tok} tokens` : ""); }, 200);
    try {
      const r = await fetch("/arena/stream", { method: "POST", headers: { "Content-Type": "application/json" }, signal: ctrl.signal,
        body: JSON.stringify({ model, prompt, think: think ? true : null }) });
      if (!r.body) throw new Error("pas de flux");
      const reader = r.body.getReader(), dec = new TextDecoder();
      let buf = "", painted = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const line = buf.slice(0, i).replace(/^data: /, ""); buf = buf.slice(i + 2);
          let ev; try { ev = JSON.parse(line); } catch (_) { continue; }
          if (ev.t === "chunk") { text += ev.d; firstAt = firstAt || performance.now(); }
          else if (ev.t === "think") state.textContent = "Réflexion…";
          else if (ev.t === "done") result = { ok: true, ...ev };
          else if (ev.t === "error") throw new Error(ev.d);
          else if (ev.error) throw new Error(ev.error);
        }
        if (text && performance.now() - painted > 90) { painted = performance.now(); setMarkdown(out, text); out.scrollTop = out.scrollHeight; }
      }
      setMarkdown(out, text || "(réponse vide)");
      if (result.ok) {
        state.textContent = "Terminé";
        met.innerHTML = "";
        [["1er mot", (result.first_ms / 1000).toFixed(1) + " s"], ["Total", (result.ms / 1000).toFixed(1) + " s"],
         ["Vitesse", `${result.tps} tok/s`], ["Longueur", `${result.approx ? "≈" : ""}${result.tokens} tokens`]]
          .forEach(([k, v]) => { const s = el("span", "ar-m"); s.append(el("i", "", k), el("b", "", v)); met.appendChild(s); });
      }
    } catch (e) {
      if (e.name === "AbortError") state.textContent = "Arrêté";
      else { state.textContent = "Erreur"; setMarkdown(out, "**Erreur :** " + e.message); }
    } finally { col.classList.remove("busy"); clearInterval(live); }
    return { ...result, text };
  }

  async function duel() {
    const prompt = root.querySelector("textarea").value.trim();
    let sel = currentSel();
    if (!prompt) { root.querySelector("textarea").focus(); return; }
    if (sel.length < 2) { toast("Choisis au moins deux modèles.", "info"); return; }
    const blind = root.querySelector('[data-o="blind"]').checked, think = root.querySelector('[data-o="think"]').checked;
    if (blind) sel = sel.map(v => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(x => x[1]);   // ordre tiré au sort
    run = { models: sel, prompt, blind, voted: false, results: [], judge: null, ts: Date.now() };
    const cols = root.querySelector(".ar-cols");
    cols.innerHTML = ""; cols.style.setProperty("--n", sel.length);
    sel.forEach((m, i) => {
      const c = el("article", "ar-col"); c.dataset.i = i;
      const h = el("header");
      const name = el("b", "ar-name");
      name.append(el("span", "ar-letter", LETTERS[i]));
      if (!blind) { const lg = el("span", "ar-logo"); lg.appendChild(logo(m, 20)); name.append(lg, document.createTextNode(short(m))); }
      else name.append(document.createTextNode("Modèle " + LETTERS[i]));
      const tools = el("span", "ar-ctools");
      const cp = el("button", "", "⧉"); cp.type = "button"; cp.title = "Copier la réponse";
      cp.addEventListener("click", () => { const t = (run && run.results[i] && run.results[i].text) || c.querySelector(".ar-out").innerText; navigator.clipboard && navigator.clipboard.writeText(t); toast("Réponse copiée.", "success"); });
      const wide = el("button", "", "⤢"); wide.type = "button"; wide.title = "Agrandir / réduire";
      wide.addEventListener("click", () => c.classList.toggle("wide"));
      tools.append(cp, wide);
      h.append(name, el("span", "ar-state"), tools);
      c.append(h, el("div", "ar-out bubble agent"), el("footer", "ar-metrics"));
      cols.appendChild(c);
    });
    root.querySelector(".ar-vote").hidden = true;
    root.querySelector(".ar-verdict").hidden = true;
    root.querySelector(".ar-stage").hidden = true;
    const go = root.querySelector(".ar-go"); go.disabled = true; go.textContent = "En cours…";
    const colEls = [...cols.children];
    const apiIdx = sel.map((m, i) => m.startsWith("api:") ? i : -1).filter(i => i >= 0);
    const localIdx = sel.map((m, i) => !m.startsWith("api:") ? i : -1).filter(i => i >= 0);
    localIdx.slice(1).forEach(i => { colEls[i].querySelector(".ar-state").textContent = "En attente (une seule carte graphique)"; });
    const results = new Array(sel.length);
    await Promise.all([
      ...apiIdx.map(async i => { results[i] = await streamCol(colEls[i], sel[i], prompt, think); }),
      (async () => { for (const i of localIdx) { if (!root.classList.contains("visible")) break; results[i] = await streamCol(colEls[i], sel[i], prompt, think); } })(),
    ]);
    run.results = results.map((r, i) => ({ model: sel[i], text: (r && r.text) || "", tps: r && r.tps, ms: r && r.ms }));
    // Comparaison immédiate : qui est le plus rapide, qui répond le plus vite, qui est le plus long
    const best = (k, low) => { const v = run.results.map(r => r[k]).filter(x => x != null); return v.length ? (low ? Math.min(...v) : Math.max(...v)) : null; };
    const fastTps = best("tps"), fastMs = best("ms", true);
    colEls.forEach((c, i) => { const r = run.results[i];
      const badges = el("div", "ar-badges");
      if (r.tps && r.tps === fastTps && run.results.length > 1) badges.appendChild(el("span", "ar-badge", "⚡ Plus rapide"));
      if (r.ms && r.ms === fastMs && run.results.length > 1) badges.appendChild(el("span", "ar-badge", "⏱ Fini en premier"));
      const tps = el("div", "ar-cbar"); const bi = el("i"); bi.style.width = (fastTps && r.tps ? r.tps / fastTps * 100 : 0) + "%"; tps.appendChild(bi);
      c.querySelector(".ar-metrics").append(tps, badges); });
    running = [];
    go.disabled = false; go.textContent = "Relancer";
    renderVote();
    if (root.querySelector('[data-o="judge"]').checked) judge();
  }

  function renderVote() {
    const v = root.querySelector(".ar-vote");
    v.innerHTML = "";
    v.appendChild(el("span", "", "La meilleure (touches 1 à " + run.models.length + ", 0 = égalité) :"));
    run.models.forEach((m, i) => { const b = el("button", "", LETTERS[i]); b.type = "button"; b.addEventListener("click", () => vote(i)); v.appendChild(b); });
    const tie = el("button", "btn-secondary", "Égalité"); tie.type = "button"; tie.addEventListener("click", () => vote(-1)); v.appendChild(tie);
    const j = el("button", "btn-secondary ar-judge-btn", "⚖ Faire juger par une IA"); j.type = "button"; j.addEventListener("click", judge); v.appendChild(j);
    v.hidden = false;
  }

  // ---------- juge IA (à l'aveugle) ----------
  async function judge() {
    if (!run) return;
    const box = root.querySelector(".ar-verdict");
    box.hidden = false; box.innerHTML = ""; box.appendChild(el("p", "ar-judging", "⚖ Le juge lit les réponses (il ne sait pas quel modèle a écrit quoi)…"));
    const r = await (await fetch("/arena/judge", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: run.prompt, answers: run.results.map((x, i) => ({ label: LETTERS[i], text: x.text })) }) })).json().catch(() => ({ error: "Serveur injoignable." }));
    box.innerHTML = "";
    if (r.error) { box.appendChild(el("p", "api-out bad", r.error)); return; }
    run.judge = r;
    const head = el("div", "ar-vhead");
    head.append(el("b", "", `Verdict du juge (${short(r.judge)}) : ${r.winner === "égalité" ? "égalité" : "réponse " + r.winner}`));
    box.append(head, el("p", "ar-vtext", r.verdict || ""));
    const grid = el("div", "ar-vgrid");
    (r.scores || []).forEach(sc => {
      const c = el("div", "ar-vcard" + (sc.label === r.winner ? " win" : ""));
      c.append(el("b", "", `${sc.label} · ${sc.note}/10`), el("p", "", "＋ " + (sc.forces || "")), el("p", "", "－ " + (sc.faiblesses || "")));
      grid.appendChild(c);
    });
    box.appendChild(grid);
    const idx = LETTERS.indexOf(r.winner);
    root.querySelectorAll(".ar-col").forEach((c, i) => c.classList.toggle("judged", i === idx));
    saveHistory();
  }

  // ---------- votes, classement, historique ----------
  function vote(winner) {
    if (!run || run.voted) return;
    run.voted = true; run.winner = winner;
    const elo = get("arenaElo", {});
    const R = (m) => (elo[m] = elo[m] || { r: 1000, w: 0, l: 0, t: 0, n: 0 });
    const ms = run.models;
    for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
      if (ms[i] === ms[j]) continue;
      const a = R(ms[i]), b = R(ms[j]);
      const ea = 1 / (1 + Math.pow(10, (b.r - a.r) / 400));
      const sa = winner === i ? 1 : winner === j ? 0 : 0.5;
      if (winner !== -1 && winner !== i && winner !== j) continue;   // seuls les duels du gagnant comptent
      const K = 24 / Math.max(1, ms.length - 1);
      a.r = Math.round(a.r + K * (sa - ea)); b.r = Math.round(b.r + K * ((1 - sa) - (1 - ea)));
    }
    ms.forEach((m, i) => { const s = R(m); s.n++; if (winner === -1) s.t++; else if (winner === i) s.w++; else s.l++; });
    set("arenaElo", elo);
    root.querySelectorAll(".ar-col").forEach((c, i) => {
      c.classList.toggle("win", winner === i); c.classList.toggle("lose", winner !== -1 && winner !== i);
      if (run.blind) { const n = c.querySelector(".ar-name"); n.innerHTML = ""; n.append(el("span", "ar-letter", LETTERS[i])); const lg = el("span", "ar-logo"); lg.appendChild(logo(ms[i], 20)); n.append(lg, document.createTextNode(short(ms[i]))); }
    });
    root.querySelector(".ar-vote").hidden = true;
    saveHistory();
    toast(winner === -1 ? "Égalité enregistrée." : `Vote enregistré : ${short(ms[winner])}.`, "success");
  }
  function saveHistory() {
    const h = get("arenaHistory", []).filter(x => x.ts !== run.ts);
    h.unshift({ ts: run.ts, prompt: run.prompt.slice(0, 300), models: run.models, winner: run.winner ?? null,
      judge: run.judge ? { winner: run.judge.winner, verdict: run.judge.verdict, by: run.judge.judge } : null,
      speed: run.results.map(r => r.tps || null) });
    set("arenaHistory", h.slice(0, 60));
  }
  function renderRank() {
    const box = root.querySelector(".ar-rank");
    box.innerHTML = "";
    const rows = Object.entries(get("arenaElo", {})).sort((x, y) => y[1].r - x[1].r);
    if (!rows.length) { box.appendChild(el("p", "ar-empty", "Pas encore de vote. Lance un duel, puis choisis la meilleure réponse : le classement se construit au fil de tes votes.")); return; }
    const t = el("table", "ar-table");
    t.innerHTML = "<thead><tr><th>#</th><th>Modèle</th><th>Score</th><th>Victoires</th><th>Égalités</th><th>Défaites</th></tr></thead>";
    const tb = el("tbody");
    rows.forEach(([m, s], i) => {
      const tr = el("tr");
      const td0 = el("td", "", String(i + 1)), td1 = el("td", "ar-tm"); const lg = el("span", "ar-logo"); lg.appendChild(logo(m, 18)); td1.append(lg, document.createTextNode(short(m)));
      tr.append(td0, td1);
      [String(s.r), String(s.w), String(s.t), String(s.l)].forEach((v, j) => tr.appendChild(el("td", j === 0 ? "ar-score" : "", v)));
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    const reset = el("button", "btn-danger-ghost btn-sm ar-reset", "Remettre le classement à zéro"); reset.type = "button";
    reset.addEventListener("click", () => { if (confirm("Effacer tous les votes de l'arène ?")) { set("arenaElo", {}); renderRank(); } });
    box.append(t, reset);
  }
  function renderHist() {
    const box = root.querySelector(".ar-hist");
    box.innerHTML = "";
    const h = get("arenaHistory", []);
    if (!h.length) { box.appendChild(el("p", "ar-empty", "Aucun duel pour l'instant.")); return; }
    h.forEach(x => {
      const c = el("article", "ar-hcard");
      const top = el("div", "ar-htop");
      top.append(el("span", "ar-hdate", new Date(x.ts).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })),
        el("span", "ar-hres", x.winner == null ? (x.judge ? `Juge : ${x.judge.winner}` : "sans vote") : x.winner === -1 ? "Égalité" : `Gagnant : ${short(x.models[x.winner])}`));
      const again = el("button", "btn-secondary btn-sm", "Rejouer"); again.type = "button";
      again.addEventListener("click", () => { set("arenaSel", [...new Set(x.models)]); tab("duel"); renderPicks(); root.querySelector("textarea").value = x.prompt; });
      top.appendChild(again);
      c.append(top, el("p", "ar-hq", x.prompt), el("p", "ar-hm", x.models.map((m, i) => `${LETTERS[i]} ${short(m)}${x.speed && x.speed[i] ? ` (${x.speed[i]} tok/s)` : ""}`).join(" · ")));
      if (x.judge && x.judge.verdict) c.appendChild(el("p", "ar-hj", "⚖ " + x.judge.verdict));
      box.appendChild(c);
    });
  }

  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && root && root.classList.contains("visible") && !document.querySelector(".ar-mpop")) close(); });
  // Vote au clavier : 1 à 4 pour la meilleure réponse, 0 pour égalité
  document.addEventListener("keydown", (e) => {
    if (!root || !root.classList.contains("visible") || root.querySelector(".ar-vote").hidden || /input|textarea|select/i.test(e.target.tagName)) return;
    if (e.key === "0") vote(-1);
    else if (/^[1-4]$/.test(e.key) && run && +e.key <= run.models.length) vote(+e.key - 1);
  });
  window.Arena = { open, close };
})();
