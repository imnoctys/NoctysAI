// ===================================================================================
// Labo : section « Labo » de la barre latérale (Arène, Canvas, Statistiques), commandes en plus
// pour Ctrl+K, recherche dans le texte de toutes les conversations, tableau de bord d'usage.
// ===================================================================================
(function () {
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  const svg = (p) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const ICONS = {
    arena: '<path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/><path d="M9.5 6.5L21 18v3h-3L6.5 9.5"/>',
    canvas: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 14l-2 2 2 2M16 14l2 2-2 2"/>',
    stats: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  };
  const PLAYGROUND = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<title>Bac à sable</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: system-ui, sans-serif;
         background: radial-gradient(circle at 30% 20%, #2b1d5c, #0b0b14); color: #f4f2ff; }
  button { font: inherit; padding: .8rem 1.4rem; border: 0; border-radius: 999px; background: #8f7dff; color: #fff; cursor: pointer; }
  h1 { font-size: clamp(2rem, 6vw, 4rem); margin: 0 0 1rem; }
</style>
</head>
<body>
  <main style="text-align:center">
    <h1 id="t">Bonjour !</h1>
    <button id="b">Clique-moi</button>
  </main>
  <script>
    let n = 0;
    document.getElementById("b").onclick = () => {
      n++;
      document.getElementById("t").textContent = n + (n > 1 ? " clics" : " clic");
      console.log("clic", n);
    };
  </script>
</body>
</html>`;

  // ---------- Section Labo dans la barre latérale ----------
  const nav = document.querySelector(".nav-list");
  if (nav) {
    let folded = {};
    try { folded = JSON.parse(localStorage.getItem("sbFolded") || "{}"); } catch (_) {}
    const g = el("div", "nav-group" + (folded.lab ? " folded" : ""));
    const head = el("button", "nav-group-head");
    head.type = "button";
    head.innerHTML = '<span class="ng-t">Labo</span><span class="ng-c">▾</span>';
    head.setAttribute("aria-expanded", String(!folded.lab));
    head.addEventListener("click", () => {
      folded.lab = !folded.lab; g.classList.toggle("folded", folded.lab); head.setAttribute("aria-expanded", String(!folded.lab));
      try { const f = JSON.parse(localStorage.getItem("sbFolded") || "{}"); f.lab = folded.lab; localStorage.setItem("sbFolded", JSON.stringify(f)); } catch (_) {}
    });
    const items = el("div", "nav-group-items");
    [["arena", "Arène des modèles", "Compare deux modèles sur la même question", () => window.Arena && window.Arena.open()],
     ["canvas", "Canvas", "Un bac à sable HTML/CSS/JS qui s'exécute en direct", () => window.Canvas && window.Canvas.open(PLAYGROUND, "html")],
     ["stats", "Statistiques", "Ton activité, tes modèles, leur vitesse", () => openStats()]].forEach(([k, label, tip, fn]) => {
      const b = el("button", "rail-btn lab-btn");
      b.type = "button"; b.title = tip; b.dataset.lab = k;
      b.innerHTML = `<span class="rail-icon">${svg(ICONS[k])}</span><span class="rail-label"></span>`;
      b.querySelector(".rail-label").textContent = label;
      b.addEventListener("click", fn);
      items.appendChild(b);
    });
    g.append(head, items);
    nav.appendChild(g);
  }

  // ---------- Commandes en plus pour Ctrl+K ----------
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Labo", icon: "⚔", label: "Arène : comparer deux modèles", run: () => window.Arena.open() },
    { group: "Labo", icon: "▶", label: "Canvas : bac à sable HTML/CSS/JS", run: () => window.Canvas.open(PLAYGROUND, "html") },
    { group: "Labo", icon: "▤", label: "Statistiques d'utilisation", run: () => openStats() },
    { group: "Conversation", icon: "🔊", label: "Lire la dernière réponse à voix haute", run: () => {
      const w = [...document.querySelectorAll(".msg-wrap.agent")].pop();
      if (w) window.Speech.speak(w.querySelector(".bubble").dataset.raw || w.innerText, w.querySelector('[data-act="speak"]'));
    } },
    { group: "Conversation", icon: "■", label: "Arrêter la lecture à voix haute", run: () => window.Speech.stop() },
  ]);

  // ---------- Recherche dans le texte de toutes les conversations ----------
  const filter = document.getElementById("conv-filter");
  const list = document.getElementById("conv-list");
  const select = document.getElementById("conversation-select");
  let timer = null, seq = 0;
  if (filter && list) {
    filter.placeholder = "Rechercher (titres et messages)…";
    filter.addEventListener("input", () => {
      clearTimeout(timer);
      const q = filter.value.trim();
      if (q.length < 3) return;
      const my = ++seq;
      timer = setTimeout(async () => {
        let res = [];
        try { res = (await (await fetch("/conversations/search?q=" + encodeURIComponent(q))).json()).results || []; } catch (_) { return; }
        if (my !== seq || filter.value.trim() !== q) return;
        list.querySelectorAll(".conv-hits, .conv-hits-head").forEach(x => x.remove());
        const hits = res.filter(r => r.match && r.match.role !== "title");
        if (!hits.length) return;
        list.querySelector(".conv-empty")?.remove();
        list.appendChild(el("div", "conv-group conv-hits-head", "Dans les messages"));
        const box = el("div", "conv-hits");
        hits.slice(0, 15).forEach(r => {
          const b = el("button", "conv-hit");
          b.type = "button";
          b.append(el("span", "ch-t", r.title || "Sans titre"), mark(el("span", "ch-s"), r.match.snippet, q));
          b.addEventListener("click", () => openAt(r.id, r.match.index));
          box.appendChild(b);
        });
        list.appendChild(box);
      }, 260);
    });
  }
  function mark(node, text, q) {
    const terms = q.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/\s+/).filter(Boolean);
    const folded = text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    let pos = 0;
    const spans = [];
    terms.forEach(t => { let i = folded.indexOf(t); while (i >= 0) { spans.push([i, i + t.length]); i = folded.indexOf(t, i + t.length); } });
    spans.sort((a, b) => a[0] - b[0]);
    spans.forEach(([a, b]) => { if (a < pos) return; node.append(text.slice(pos, a)); node.appendChild(el("mark", "", text.slice(a, b))); pos = b; });
    node.append(text.slice(pos));
    return node;
  }
  async function openAt(id, index) {
    const chatEl = document.getElementById("chat");
    if (select.value !== id) {
      select.value = id;
      select.dispatchEvent(new Event("change"));
      await new Promise(r => setTimeout(r, 700));
    }
    const bubbles = [...chatEl.querySelectorAll(".bubble.user, .msg-wrap.agent > .bubble")];
    const target = bubbles[index];
    if (!target) return;
    const box = target.closest(".msg-wrap") || target;
    box.scrollIntoView({ behavior: "smooth", block: "center" });
    box.classList.remove("hit-flash"); void box.offsetWidth; box.classList.add("hit-flash");
  }

  // ---------- Statistiques ----------
  let statsEl = null;
  async function openStats(days) {
    days = days || +(localStorage.getItem("statsDays") || 30);
    if (!statsEl) {
      statsEl = el("div", "arena stats-modal");
      statsEl.setAttribute("role", "dialog"); statsEl.setAttribute("aria-modal", "true"); statsEl.setAttribute("aria-label", "Statistiques");
      statsEl.innerHTML = `<div class="ar-box st-box"><header class="ar-head"><div><h2>Statistiques</h2><p>Calculées sur ce PC à partir de tes conversations. Rien n'est envoyé ailleurs.</p></div>
        <div class="ar-tabs st-days"><button type="button" data-d="7">7 jours</button><button type="button" data-d="30">30 jours</button><button type="button" data-d="365">1 an</button></div>
        <button type="button" class="ar-x" aria-label="Fermer">×</button></header><div class="st-body"></div></div>`;
      document.body.appendChild(statsEl);
      statsEl.querySelector(".ar-x").addEventListener("click", () => statsEl.classList.remove("visible"));
      statsEl.addEventListener("mousedown", (e) => { if (e.target === statsEl) statsEl.classList.remove("visible"); });
      statsEl.querySelectorAll(".st-days button").forEach(b => b.addEventListener("click", () => { localStorage.setItem("statsDays", b.dataset.d); openStats(+b.dataset.d); }));
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") statsEl.classList.remove("visible"); });
    }
    statsEl.querySelectorAll(".st-days button").forEach(b => b.classList.toggle("on", +b.dataset.d === days));
    statsEl.classList.add("visible");
    const body = statsEl.querySelector(".st-body");
    body.innerHTML = '<p class="ar-empty">Chargement…</p>';
    let d;
    try { d = await (await fetch("/usage/summary?days=" + days)).json(); } catch (_) { body.innerHTML = '<p class="ar-empty">Serveur injoignable.</p>'; return; }
    body.innerHTML = "";
    renderStats(body, d, days);
  }

  // ---------- Statistiques : menu de sections + graphiques dessinés en SVG ----------
  const fmtN = (n) => Number(n || 0).toLocaleString("fr-FR");
  const dec = (n) => String(n).replace(".", ",");
  const NS = "http://www.w3.org/2000/svg";
  function svgEl(tag, attrs) { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; }
  function sparkline(values, w = 120, h = 34) {
    const svg = svgEl("svg", { viewBox: `0 0 ${w} ${h}`, width: w, height: h, class: "st-spark", "aria-hidden": "true" });
    if (!values.length) return svg;
    const max = Math.max(...values, 1), stepX = w / Math.max(1, values.length - 1);
    const pts = values.map((v, i) => [i * stepX, h - 3 - (v / max) * (h - 6)]);
    const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
    svg.append(svgEl("path", { d: d + ` L ${w} ${h} L 0 ${h} Z`, class: "st-spark-a" }), svgEl("path", { d, class: "st-spark-l" }));
    return svg;
  }
  function areaChart(series, labels, h = 200) {
    const w = 760, padL = 34, padB = 22, max = Math.max(...series, 1);
    const svg = svgEl("svg", { viewBox: `0 0 ${w} ${h}`, class: "st-area", preserveAspectRatio: "none", role: "img", "aria-label": "Réponses par jour" });
    const ih = h - padB - 8, iw = w - padL - 8, stepX = iw / Math.max(1, series.length - 1);
    [0, .5, 1].forEach(f => { const y = 8 + ih * (1 - f); svg.append(svgEl("line", { x1: padL, x2: w - 8, y1: y, y2: y, class: "st-grid" }));
      const t = svgEl("text", { x: padL - 6, y: y + 4, class: "st-axis", "text-anchor": "end" }); t.textContent = Math.round(max * f); svg.append(t); });
    const pts = series.map((v, i) => [padL + i * stepX, 8 + ih * (1 - v / max)]);
    const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
    svg.append(svgEl("path", { d: line + ` L ${padL + iw} ${8 + ih} L ${padL} ${8 + ih} Z`, class: "st-area-a" }), svgEl("path", { d: line, class: "st-area-l" }));
    const every = Math.ceil(series.length / 8);
    const last = labels.length - 1;
    labels.forEach((l, i) => { if (i !== last && (i % every || last - i < every * 0.6)) return;
      const t = svgEl("text", { x: padL + i * stepX, y: h - 5, class: "st-axis", "text-anchor": "middle" }); t.textContent = l; svg.append(t); });
    pts.forEach((p, i) => { const c = svgEl("circle", { cx: p[0], cy: p[1], r: 9, class: "st-hit" });
      const tt = svgEl("title", {}); tt.textContent = `${labels[i]} : ${series[i]} réponse(s)`; c.append(tt); svg.append(c); });
    return svg;
  }
  function donut(parts, size = 120) {
    const svg = svgEl("svg", { viewBox: "0 0 42 42", width: size, height: size, class: "st-donut", role: "img" });
    const tot = parts.reduce((a, p) => a + p.v, 0) || 1;
    svg.append(svgEl("circle", { cx: 21, cy: 21, r: 15.9, class: "st-donut-bg" }));
    let off = 25;
    parts.forEach(p => { const pct = p.v / tot * 100;
      svg.append(svgEl("circle", { cx: 21, cy: 21, r: 15.9, class: "st-donut-s " + p.cls, "stroke-dasharray": `${pct} ${100 - pct}`, "stroke-dashoffset": off }));
      off -= pct; });
    return svg;
  }
  function ring(pct, label) {
    const w = el("span", "st-ring"); w.style.setProperty("--p", Math.max(0, Math.min(100, pct || 0)));
    w.append(el("b", "", pct == null ? "–" : pct + " %")); if (label) w.title = label; return w;
  }
  function heat(hours) {
    const wrap = el("div", "st-heat"), max = Math.max(...hours, 1);
    hours.forEach((v, h) => { const c = el("i"); c.style.setProperty("--v", (v / max).toFixed(2)); c.title = `${h} h : ${v} réponse(s)`; wrap.appendChild(c); });
    const axis = el("div", "st-heat-axis"); ["0 h", "6 h", "12 h", "18 h", "23 h"].forEach(t => axis.appendChild(el("span", "", t)));
    const box = el("div"); box.append(wrap, axis); return box;
  }
  function renderStats(body, d, days) {
    const S = [["session", "Cette session", "●"], ["overview", "Vue d'ensemble", "◎"], ["activity", "Activité", "▤"], ["models", "Modèles", "◆"], ["tools", "Outils", "⚙"], ["learning", "Apprentissage", "✦"]];
    const nav = el("nav", "st-nav"), main = el("div", "st-main");
    let cur = localStorage.getItem("statsSec") || "session";
    const show = (k) => { cur = k; try { localStorage.setItem("statsSec", k); } catch (_) {}
      nav.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.k === k));
      const r = SECTIONS[k]();
      if (r instanceof Promise) { main.replaceChildren(el("p", "ar-empty", "Chargement…")); r.then(n => { if (cur === k) main.replaceChildren(...n); }); }
      else main.replaceChildren(...r);
      main.scrollTop = 0; };
    S.forEach(([k, t, ic]) => { const b = el("button", "st-navb"); b.type = "button"; b.dataset.k = k; b.append(el("span", "st-navi", ic), el("span", "", t));
      b.addEventListener("click", () => show(k)); nav.appendChild(b); });
    const exp = el("a", "st-navb st-exp", "⤓ Exporter (CSV)"); exp.href = "/usage/export.csv"; exp.setAttribute("download", "noctysai-statistiques.csv"); nav.appendChild(exp);
    const series = (d.series || []).map(s => s.answers), labels = (d.series || []).map(s => s.day.slice(5).split("-").reverse().join("/"));
    const tokSeries = (d.series || []).map(s => s.tokens || 0);
    const empty = () => [el("p", "ar-empty", "Pas encore de données sur cette période : les statistiques se remplissent à chaque réponse de l'IA.")];
    const card = (title, cls) => { const c = el("section", "st-card" + (cls ? " " + cls : "")); if (title) c.appendChild(el("h3", "", title)); return c; };
    const dur = (sec) => { sec = Math.max(0, sec | 0); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60); return h ? `${h} h ${String(m).padStart(2, "0")}` : m ? `${m} min` : `${sec} s`; };
    const short = (m) => String(m || "").startsWith("api:") ? m.split(":").slice(2).join(":").split("/").pop() : String(m || "").split("/").pop();
    const SECTIONS = {
      async session() {
        let x; try { x = await (await fetch("/usage/session")).json(); } catch (_) { return [el("p", "ar-empty", "Serveur injoignable.")]; }
        const P = window.__pageStats || {};
        const tiles = el("div", "st-tiles");
        [["Allumée depuis", dur(x.uptime_s), null, "depuis " + new Date(x.started * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })],
         ["Réponses", fmtN(x.answers)], ["Tokens générés", fmtN(x.tokens), x.timeline.map(t => t.tokens)],
         ["Vitesse moyenne", x.avg_tps ? `${dec(x.avg_tps)} tok/s` : "–"], ["Temps moyen", x.avg_secs ? `${dec(x.avg_secs)} s` : "–", x.timeline.map(t => t.secs || 0)],
         ["Outils", x.tool_calls ? `${fmtN(x.tool_calls)} · ${Math.round(100 * x.tool_ok / x.tool_calls)} % OK` : "–"],
         ["Tes messages (cette fenêtre)", fmtN(P.sent || 0), null, P.chars ? `${fmtN(P.chars)} caractères tapés` : ""],
         ["Modèle actif", short(x.loaded) || "–"]]
          .forEach(([k, v, sp, sub]) => { const t = el("div", "st-tile"); t.append(el("span", "st-tk", k), el("b", "", v)); if (sub) t.appendChild(el("small", "", sub)); if (sp && sp.some(Boolean)) t.appendChild(sparkline(sp)); tiles.appendChild(t); });
        const out = [tiles];
        if (x.models.length || x.tools.length) {
          const g = el("div", "st-grid2");
          const m = card("Modèles utilisés"); x.models.forEach(r => { const row = el("div", "st-line"); const nm = el("span", "st-lname"); try { nm.appendChild(window.Logo.model(r.model, 20)); } catch (_) {} nm.append(short(r.model)); row.append(nm, el("b", "", `${r.answers} rép.`)); m.appendChild(row); });
          const t = card("Outils de la session"); x.tools.forEach(r => { const row = el("div", "st-line"); row.append(el("span", "", r.tool), el("b", "", `${r.calls} · ${Math.round(100 * r.ok / r.calls)} % OK`)); t.appendChild(row); });
          if (!x.tools.length) t.appendChild(el("p", "st-p", "Aucun outil utilisé depuis le lancement."));
          g.append(m, t); out.push(g);
        } else out.push(el("p", "ar-empty", "Rien encore depuis le lancement : pose une question à l'IA."));
        const R = x.records || {};
        if (R.total_answers) {
          const rc = card("Records et faits", "st-wide"); const g = el("div", "st-records");
          [["🏁", "Depuis le début", `${fmtN(R.total_answers)} réponses · ${fmtN(R.total_tokens)} tokens`, `depuis le ${new Date(R.first_day).toLocaleDateString("fr-FR")}`],
           ["📜", "Plus longue réponse", `${fmtN(R.longest_tokens)} tokens`, short(R.longest_model)],
           ["⚡", "Plus rapide", `${dec(R.fastest_tps)} tok/s`, short(R.fastest_model)],
           ["📅", "Ta plus grosse journée", `${fmtN(R.best_day_answers)} réponses`, new Date(R.best_day).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })],
           ["📚", "En pages de livre", `≈ ${fmtN(Math.round(R.total_tokens * 0.75 / 300))} pages`, "écrites par l'IA (300 mots par page)"]]
            .forEach(([ic, k, v, sub]) => { const c = el("div", "st-rec"); c.append(el("span", "st-reci", ic), el("small", "", k), el("b", "", v), el("span", "", sub)); g.appendChild(c); });
          rc.appendChild(g); out.push(rc);
        }
        return out;
      },
      overview() {
        const tiles = el("div", "st-tiles");
        const T = [["Réponses", fmtN(d.answers), series], ["Tokens générés", fmtN(d.tokens), tokSeries],
          ["Vitesse moyenne", d.avg_tps ? `${dec(d.avg_tps)} tok/s` : "–"], ["Temps de réponse", d.median_secs ? `${dec(d.median_secs)} s` : "–", null, "médiane"],
          ["Jours d'affilée", fmtN(d.streak)], ["Conversations", fmtN(d.conversations)]];
        T.forEach(([k, v, sp, sub]) => { const t = el("div", "st-tile"); t.append(el("span", "st-tk", k), el("b", "", v)); if (sub) t.appendChild(el("small", "", sub)); if (sp && sp.some(x => x)) t.appendChild(sparkline(sp)); tiles.appendChild(t); });
        if (!d.answers) return [tiles, ...empty()];
        const ch = card(`Réponses par jour · ${days} derniers jours`, "st-wide"); ch.appendChild(areaChart(series, labels));
        const q = card("Qualité"); const qr = el("div", "st-rings");
        const r1 = el("div", "st-ringc"); r1.append(ring(d.tool_ok_rate, "Outils réussis"), el("span", "", "outils réussis"));
        const r2 = el("div", "st-ringc"); r2.append(ring(d.feedback && d.feedback.rate, "Avis positifs"), el("span", "", "avis 👍"));
        qr.append(r1, r2); q.appendChild(qr);
        const LA = d.local_api || {}, tot = (LA.local || 0) + (LA.api || 0);
        const w = card("Sur ce PC ou en ligne"); const row = el("div", "st-donutrow");
        row.appendChild(donut([{ v: LA.local || 0, cls: "loc" }, { v: LA.api || 0, cls: "api" }]));
        const leg = el("div", "st-legend");
        leg.append(el("span", "loc", `Sur ce PC · ${tot ? Math.round(100 * (LA.local || 0) / tot) : 0} %`), el("span", "api", `En ligne · ${tot ? Math.round(100 * (LA.api || 0) / tot) : 0} %`));
        row.appendChild(leg); w.appendChild(row);
        const grid = el("div", "st-grid2"); grid.append(q, w);
        return [tiles, ch, grid];
      },
      activity() {
        if (!d.answers) return empty();
        const a = card("Réponses par jour", "st-wide"); a.appendChild(areaChart(series, labels));
        const t = card("Tokens générés par jour", "st-wide"); t.appendChild(areaChart(tokSeries, labels, 160));
        const h = card("À quelle heure tu travailles", "st-wide"); h.appendChild(heat(d.hours || []));
        return [a, h, t];
      },
      models() {
        if (!(d.models || []).length) return empty();
        const c = card("Tes modèles", "st-wide");
        const max = Math.max(...d.models.map(m => m.answers), 1), tmax = Math.max(...d.models.map(m => m.tps || 0), 1);
        const head = el("div", "st-mrow st-mhead"); ["", "Modèle", "Réponses", "Vitesse", "Temps moyen"].forEach(x => head.appendChild(el("span", "", x))); c.appendChild(head);
        d.models.forEach(m => {
          const id = m.model.startsWith("api:") ? m.model.split(":").slice(2).join(":") : m.model;
          const r = el("div", "st-mrow");
          const lg = el("span"); try { lg.appendChild(window.Logo.model(id, 26)); } catch (_) {}
          const nm = el("span", "st-mname"); nm.append(el("b", "", id.split("/").pop()), el("small", "", m.model.startsWith("api:") ? "en ligne" : "sur ce PC"));
          const ans = el("span", "st-meter"); const ai = el("i"); ai.style.width = (m.answers / max * 100) + "%"; ans.append(ai, el("em", "", fmtN(m.answers)));
          const sp = el("span", "st-meter alt"); const si = el("i"); si.style.width = ((m.tps || 0) / tmax * 100) + "%"; sp.append(si, el("em", "", m.tps ? m.tps + " tok/s" : "–"));
          r.append(lg, nm, ans, sp, el("span", "st-mt", m.avg_secs ? dec(m.avg_secs) + " s" : "–"));
          c.appendChild(r);
        });
        return [c];
      },
      tools() {
        if (!(d.tools || []).length) return [el("p", "ar-empty", "L'IA n'a pas encore utilisé d'outil sur cette période.")];
        const c = card(`Outils de l'IA · ${fmtN(d.tool_calls)} appels · ${d.tool_ok_rate} % réussis`, "st-wide");
        const g = el("div", "st-toolgrid");
        const tmax = Math.max(...d.tools.map(t => t.calls), 1);
        d.tools.forEach(t => {
          const b = el("div", "st-tool" + (t.ok_rate < 70 ? " warn" : ""));
          b.append(ring(t.ok_rate, "Taux de réussite"));
          const tx = el("div", "st-tooltx"); tx.append(el("b", "", t.tool), el("small", "", `${fmtN(t.calls)} appel(s) · ${dec(t.avg_secs)} s en moyenne`));
          const m = el("span", "st-meter"); const i = el("i"); i.style.width = (t.calls / tmax * 100) + "%"; m.appendChild(i); tx.appendChild(m);
          b.appendChild(tx); g.appendChild(b);
        });
        c.appendChild(g); return [c];
      },
      learning() {
        const L = d.learning || {}, F = d.feedback || {};
        const tiles = el("div", "st-tiles");
        [["Leçons apprises", fmtN(L.lessons || 0)], ["Niveau aux défis", L.title || "–", null, L.xp != null ? `${L.xp} XP` : ""],
         ["Défis réussis", L.total ? `${L.solved}/${L.total}` : "–"], ["Avis", `${F.up || 0} 👍 · ${F.down || 0} 👎`]]
          .forEach(([k, v, _, sub]) => { const t = el("div", "st-tile"); t.append(el("span", "st-tk", k), el("b", "", v)); if (sub) t.appendChild(el("small", "", sub)); tiles.appendChild(t); });
        const c = card("Comment l'IA progresse", "st-wide");
        c.appendChild(el("p", "st-p", "Chaque 👎, chaque correction (« non, c'est faux… ») et chaque défi raté devient une leçon qu'elle relit avant de répondre. Les défis mesurent ses progrès sur des exercices vérifiés automatiquement."));
        const go = el("button", "btn-secondary btn-sm", "Ouvrir les défis"); go.type = "button"; go.addEventListener("click", () => { statsEl.classList.remove("visible"); window.Challenges && window.Challenges.open(); });
        c.appendChild(go);
        return [tiles, c];
      },
    };
    const wrap = el("div", "st-layout"); wrap.append(nav, main); body.appendChild(wrap);
    show(SECTIONS[cur] ? cur : "session");
  }
  function bars(values, labels, compact) {
    const wrap = el("div", "st-bars" + (compact ? " compact" : ""));
    const max = Math.max(...values, 1);
    const step = Math.ceil(values.length / 15);
    values.forEach((v, i) => {
      const col = el("div", "st-col");
      col.title = `${labels[i] || i} : ${v}`;
      const b = el("i"); b.style.height = Math.max(v ? 4 : 1, v / max * 100) + "%"; if (!v) b.classList.add("zero");
      col.appendChild(b);
      col.appendChild(el("span", "", compact ? labels[i] : (i % step === 0 || i === values.length - 1 ? labels[i] : "")));
      wrap.appendChild(col);
    });
    return wrap;
  }
  // Compteurs de cette fenêtre (messages envoyés, caractères)
  window.__pageStats = { sent: 0, chars: 0, opened: Date.now() };
  new MutationObserver((ms) => ms.forEach(m => m.addedNodes.forEach(n => {
    if (n.nodeType === 1 && n.matches && n.matches(".bubble.user") && !n.classList.contains("from-history")) {
      setTimeout(() => { if (n.classList.contains("from-history")) return; window.__pageStats.sent++; window.__pageStats.chars += (n.textContent || "").length; }, 0);
    }
  }))).observe(document.getElementById("chat") || document.body, { childList: true });
  window.Lab = { openStats, PLAYGROUND };
})();
