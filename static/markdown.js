// Rendu markdown riche et sûr, sans dépendance (l'appli reste 100 % locale).
// Tout le texte est échappé AVANT la mise en forme : une réponse du modèle ne peut pas injecter de HTML.
// Gère : titres, gras/italique/barré, listes (et cases à cocher), citations et encadrés, tableaux,
// images, intégrations (YouTube, vidéo, son, image seule sur sa ligne), cartes « embed », graphiques
// « chart », blocs de code colorés.

function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// Adresse d'un média : http(s) uniquement, ou un fichier du workspace (servi par /workspace/raw)
function mediaUrl(url) {
  url = String(url || "").trim();
  if (/^https?:\/\//i.test(url)) return url;
  const ws = url.replace(/^\.?\/?(workspace\/)?/, "");
  if (ws && !ws.includes("..") && !/^[a-z]+:/i.test(ws)) return "/workspace/raw?path=" + encodeURIComponent(ws);
  return null;
}

function renderInline(s) {
  // s est déjà échappé
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = s.replace(/!\[([^\]]*)\]\(([^\s)]+)\)/g, (m, alt, src) => {
    const url = mediaUrl(src.replace(/&amp;/g, "&"));
    if (url && /\.(mp4|webm|mov)(\?|$)/i.test(src)) return `<video class="md-video" src="${escapeHtml(url)}" controls preload="metadata" title="${alt}"></video>`;
    return url ? `<img class="md-img" src="${escapeHtml(url)}" alt="${alt}" loading="lazy">` : m;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*\w])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)"]*[^\s<).,;:!?"])/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[+i]}</code>`);
  return s;
}

// ---------- coloration syntaxique légère ----------
const KEYWORDS = {
  python: "False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield self print",
  js: "async await break case catch class const continue default delete do else export extends false finally for function if import in instanceof let new null return super switch this throw true try typeof undefined var void while yield of",
  bash: "if then else elif fi for while do done case esac function in echo export cd ls sudo pip python npm git cat grep",
  sql: "select from where insert into values update set delete create table drop alter join left right inner on group by order having limit as and or not null primary key",
};
const LANG_ALIAS = { py: "python", python: "python", javascript: "js", js: "js", ts: "js", typescript: "js", json: "js", jsx: "js",
  bash: "bash", sh: "bash", shell: "bash", powershell: "bash", ps1: "bash", bat: "bash", cmd: "bash", sql: "sql",
  html: "js", css: "js", c: "js", cpp: "js", java: "js", rust: "js", go: "js", php: "js", lua: "js", luau: "js", csharp: "js", cs: "js" };

function mdHighlight(code, lang) {
  const family = LANG_ALIAS[(lang || "").toLowerCase()];
  if (!family || code.length > 60000) return escapeHtml(code);
  const kw = new Set(KEYWORDS[family].split(" "));
  const comment = family === "python" || family === "bash" ? "#[^\\n]*" : family === "sql" ? "--[^\\n]*" : "\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/";
  const re = new RegExp(`(${comment})|("""[\\s\\S]*?"""|'''[\\s\\S]*?'''|"(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\.|[^\`\\\\])*\`)|(\\b\\d+(?:\\.\\d+)?\\b)|([A-Za-z_]\\w*)`, "g");
  let out = "", last = 0, m;
  while ((m = re.exec(code))) {
    out += escapeHtml(code.slice(last, m.index));
    const [tok] = m;
    if (m[1]) out += `<span class="tk-c">${escapeHtml(tok)}</span>`;
    else if (m[2]) out += `<span class="tk-s">${escapeHtml(tok)}</span>`;
    else if (m[3]) out += `<span class="tk-n">${tok}</span>`;
    else if (kw.has(family === "sql" ? tok.toLowerCase() : tok)) out += `<span class="tk-k">${tok}</span>`;
    else if (code[re.lastIndex] === "(") out += `<span class="tk-f">${tok}</span>`;
    else out += tok;
    last = re.lastIndex;
  }
  return out + escapeHtml(code.slice(last));
}

// ---------- cartes « embed » ----------
function renderEmbed(json) {
  let e;
  try { e = JSON.parse(json); } catch (_) { return null; }
  if (!e || typeof e !== "object") return null;
  const color = /^#[0-9a-f]{3,8}$/i.test(e.color || "") ? e.color : "var(--accent)";
  const url = e.url && /^https?:\/\//.test(e.url) ? e.url : null;
  const thumb = e.thumbnail ? mediaUrl(e.thumbnail) : null;
  const image = e.image ? mediaUrl(e.image) : null;
  const t = (x) => renderInline(escapeHtml(String(x ?? "")));
  let h = `<div class="md-embed" style="--embed:${escapeHtml(color)}"><div class="embed-main">`;
  if (e.author) h += `<div class="embed-author">${t(e.author)}</div>`;
  if (e.title) h += `<div class="embed-title">${url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${t(e.title)}</a>` : t(e.title)}</div>`;
  if (e.description) h += `<div class="embed-desc">${String(e.description).split("\n").map(l => t(l)).join("<br>")}</div>`;
  if (Array.isArray(e.fields) && e.fields.length) {
    h += `<div class="embed-fields">` + e.fields.slice(0, 25).map(f =>
      `<div class="embed-field${f.inline ? " inline" : ""}"><div class="ef-name">${t(f.name)}</div><div class="ef-value">${t(f.value)}</div></div>`).join("") + `</div>`;
  }
  if (image) h += `<img class="embed-image" src="${escapeHtml(image)}" alt="" loading="lazy">`;
  if (e.footer) h += `<div class="embed-footer">${t(e.footer)}</div>`;
  h += `</div>`;
  if (thumb) h += `<img class="embed-thumb" src="${escapeHtml(thumb)}" alt="" loading="lazy">`;
  return h + `</div>`;
}

// ---------- graphiques « chart » (SVG, couleurs du thème) ----------
const CHART_COLORS = ["var(--accent)", "var(--info)", "var(--success)", "#f2c94c", "var(--danger)", "var(--accent-soft)"];

function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  return [1, 2, 2.5, 5, 10].map(m => m * p).find(x => x >= v);
}

function renderChart(json) {
  let c;
  try { c = JSON.parse(json); } catch (_) { return null; }
  const labels = (c.labels || []).map(String).slice(0, 40);
  let series = Array.isArray(c.series) ? c.series : [{ name: c.name || "", data: c.data || [] }];
  series = series.slice(0, 6).map(s => ({ name: String(s.name || ""), data: (s.data || []).map(Number).slice(0, labels.length || 40) }));
  if (!series.length || !series[0].data.length) return null;
  const n = labels.length || series[0].data.length;
  const type = ["bar", "line", "pie"].includes(c.type) ? c.type : "bar";
  const title = c.title ? `<div class="chart-title">${escapeHtml(c.title)}</div>` : "";
  const fmt = (v) => Math.abs(v) >= 1000 ? v.toLocaleString("fr-FR") : String(+v.toFixed(2));
  let svg = "";
  if (type === "pie") {
    const data = series[0].data;
    const total = data.reduce((a, b) => a + Math.max(0, b), 0) || 1;
    let angle = -Math.PI / 2;
    const parts = data.map((v, i) => {
      const a0 = angle, a1 = angle + (Math.max(0, v) / total) * Math.PI * 2;
      angle = a1;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (a, r) => `${100 + r * Math.cos(a)},${100 + r * Math.sin(a)}`;
      const d = data.length === 1 ? "M100,20 A80,80 0 1 1 99.99,20 L99.99,52 A48,48 0 1 0 100,52 Z"
        : `M${p(a0, 80)} A80,80 0 ${large} 1 ${p(a1, 80)} L${p(a1, 48)} A48,48 0 ${large} 0 ${p(a0, 48)} Z`;
      return `<path d="${d}" fill="${CHART_COLORS[i % CHART_COLORS.length]}" style="--i:${i}"><title>${escapeHtml(labels[i] || "")} : ${fmt(v)}</title></path>`;
    }).join("");
    const legend = data.map((v, i) => `<span><i style="background:${CHART_COLORS[i % CHART_COLORS.length]}"></i>${escapeHtml(labels[i] || "")} — ${Math.round(v / total * 100)} %</span>`).join("");
    return `<div class="md-chart pie">${title}<div class="pie-wrap"><svg viewBox="0 0 200 200" class="chart-svg">${parts}</svg><div class="chart-legend col">${legend}</div></div></div>`;
  }
  const W = 560, H = 240, L = 44, B = 34, T = 12, R = 10;
  const all = series.flatMap(s => s.data);
  const max = niceMax(Math.max(...all, 0));
  const min = Math.min(0, ...all);
  const y = (v) => T + (H - T - B) * (1 - (v - min) / (max - min || 1));
  const xStep = (W - L - R) / n;
  let grid = "";
  for (let k = 0; k <= 4; k++) {
    const v = min + (max - min) * k / 4;
    grid += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 6}" y="${y(v) + 4}" class="axis" text-anchor="end">${fmt(v)}</text>`;
  }
  const step = Math.ceil(n / 12);
  const xl = Array.from({ length: n }, (_, i) => i % step ? "" :
    `<text x="${L + xStep * (i + 0.5)}" y="${H - B + 18}" class="axis" text-anchor="middle">${escapeHtml((labels[i] || String(i + 1)).slice(0, 12))}</text>`).join("");
  if (type === "bar") {
    const bw = Math.max(3, (xStep * 0.72) / series.length);
    svg = series.map((s, si) => s.data.map((v, i) => {
      const x = L + xStep * i + xStep * 0.14 + bw * si;
      const y0 = y(Math.max(0, v)), h = Math.abs(y(v) - y(0));
      return `<rect x="${x}" y="${y0}" width="${bw - 1}" height="${Math.max(1, h)}" rx="3" fill="${CHART_COLORS[si % CHART_COLORS.length]}" style="--i:${i}"><title>${escapeHtml(s.name || labels[i] || "")} : ${fmt(v)}</title></rect>`;
    }).join("")).join("");
  } else {
    svg = series.map((s, si) => {
      const pts = s.data.map((v, i) => `${L + xStep * (i + 0.5)},${y(v)}`);
      const color = CHART_COLORS[si % CHART_COLORS.length];
      return `<polyline points="${pts.join(" ")}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" class="line"/>` +
        s.data.map((v, i) => `<circle cx="${L + xStep * (i + 0.5)}" cy="${y(v)}" r="3.5" fill="${color}"><title>${escapeHtml(labels[i] || "")} : ${fmt(v)}</title></circle>`).join("");
    }).join("");
  }
  const legend = series.length > 1 || series[0].name
    ? `<div class="chart-legend">${series.map((s, i) => `<span><i style="background:${CHART_COLORS[i % CHART_COLORS.length]}"></i>${escapeHtml(s.name)}</span>`).join("")}</div>` : "";
  return `<div class="md-chart ${type}">${title}<svg viewBox="0 0 ${W} ${H}" class="chart-svg">${grid}${svg}${xl}</svg>${legend}</div>`;
}

// ---------- intégrations d'une ligne seule ----------
function renderStandaloneLink(url) {
  const raw = url.replace(/&amp;/g, "&");
  const yt = raw.match(/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/);
  if (yt) {
    return `<div class="md-media video"><iframe src="https://www.youtube-nocookie.com/embed/${yt[1]}" title="Vidéo YouTube" ` +
      `allow="accelerometer; encrypted-media; gyroscope; picture-in-picture" allowfullscreen loading="lazy"></iframe></div>`;
  }
  const path = raw.split(/[?#]/)[0].toLowerCase();
  if (/\.(png|jpe?g|gif|webp|svg|avif)$/.test(path)) return `<img class="md-img" src="${escapeHtml(raw)}" alt="" loading="lazy">`;
  if (/\.(mp4|webm|mov)$/.test(path)) return `<div class="md-media"><video src="${escapeHtml(raw)}" controls preload="metadata"></video></div>`;
  if (/\.(mp3|wav|ogg|m4a|flac)$/.test(path)) return `<audio class="md-audio" src="${escapeHtml(raw)}" controls preload="metadata"></audio>`;
  let host = "";
  try { host = new URL(raw).hostname.replace(/^www\./, ""); } catch (_) { return null; }
  return `<a class="md-linkcard" href="${escapeHtml(raw)}" target="_blank" rel="noopener noreferrer">` +
    `<img src="https://icons.duckduckgo.com/ip3/${escapeHtml(host)}.ico" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` +
    `<span><strong>${escapeHtml(host)}</strong><small>${escapeHtml(raw.length > 90 ? raw.slice(0, 90) + "…" : raw)}</small></span><b>↗</b></a>`;
}

// ---------- tableaux ----------
function splitRow(line) {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  return s.split("|").map(c => c.trim());
}

function renderTable(rows) {
  const head = splitRow(rows[0]);
  const aligns = splitRow(rows[1]).map(c => c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : "left");
  const body = rows.slice(2).map(splitRow);
  const cell = (tag, c, i) => `<${tag} style="text-align:${aligns[i] || "left"}">${renderInline(c)}</${tag}>`;
  return `<div class="md-table"><table><thead><tr>${head.map((c, i) => cell("th", c, i)).join("")}</tr></thead>` +
    `<tbody>${body.map(r => `<tr>${head.map((_, i) => cell("td", r[i] || "", i)).join("")}</tr>`).join("")}</tbody></table></div>`;
}

const CALLOUTS = { NOTE: ["Note", "ℹ"], TIP: ["Astuce", "✦"], IMPORTANT: ["Important", "❖"], WARNING: ["Attention", "⚠"], DANGER: ["Danger", "⛔"], CAUTION: ["Attention", "⚠"] };

// Langages qu'on peut exécuter en direct dans le Canvas
const PREVIEW_LANGS = new Set(["html", "htm", "svg", "xhtml", "vue-html"]);

// Propositions de suite (<suivi>a | b | c</suivi>) : jamais affichées dans le texte, ni à moitié pendant le flux
function stripFollowups(text) {
  return String(text || "").replace(/<suivi>[\s\S]*?<\/suivi>/gi, "").replace(/<suivi>[\s\S]*$/i, "").replace(/<s(u(i(v(i)?)?)?)?$/i, "").trimEnd();
}
function extractFollowups(text) {
  const m = String(text || "").match(/<suivi>([\s\S]*?)<\/suivi>/i);
  if (!m || /\|\s*:?-{3,}/.test(m[1])) return [];      // un tableau à la place des propositions : rien à en tirer
  return m ? m[1].split(/\||\n/).map(s => s.trim().replace(/^[-•\d.)\s]+/, "")).filter(s => s.length > 5 && s.length < 110 && /\p{L}{2}/u.test(s) && !/\*\*|`|→|<|^#/.test(s) && !/^(relance|demande|suite|question) ?\d$|^(Et sans œufs \?|Une garniture salée|Combien de temps au frigo \?)$/i.test(s)).slice(0, 4) : [];      // l'exemple de la consigne, recopié tel quel
}

function renderMarkdown(text) {
  text = stripFollowups(text);
  const blocks = [];
  // 1. Blocs de code ``` mis de côté, pour ne pas les retoucher
  let src = String(text || "").replace(/```([\w+-]*)[^\n]*\n?([\s\S]*?)```/g, (_, lang, code) => {
    blocks.push({ lang: lang || "texte", code: code.replace(/\n$/, "") });
    return `\n\u0001${blocks.length - 1}\u0001\n`;
  });

  const lines = escapeHtml(src).split("\n");
  const out = [];
  let list = null; // "ul" | "ol"
  let para = [];
  let quote = null; // { lines: [], callout }

  const flushPara = () => { if (para.length) { out.push(`<p>${renderInline(para.join("<br>"))}</p>`); para = []; } };
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  const flushQuote = () => {
    if (!quote) return;
    const inner = renderMarkdown(quote.lines.join("\n").replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")).html;
    if (quote.callout) {
      const [label, icon] = CALLOUTS[quote.callout];
      out.push(`<div class="md-callout ${quote.callout.toLowerCase()}"><div class="callout-title"><span>${icon}</span>${label}</div>${inner}</div>`);
    } else out.push(`<blockquote>${inner}</blockquote>`);
    quote = null;
  };

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx].trimEnd();
    let m;
    if (quote && !/^&gt;/.test(line)) flushQuote();
    if ((m = line.match(/^\u0001(\d+)\u0001$/))) {
      flushPara(); closeList();
      const b = blocks[+m[1]];
      const special = b.lang === "embed" ? renderEmbed(b.code) : b.lang === "chart" ? renderChart(b.code) : null;
      if (special) { out.push(special); continue; }
      out.push(
        `<div class="code-block"><div class="code-head"><span>${escapeHtml(b.lang)}</span>` +
        `<span class="code-btns">${PREVIEW_LANGS.has(b.lang.toLowerCase()) ? `<button type="button" class="code-preview" data-preview="${+m[1]}" data-lang="${escapeHtml(b.lang)}" title="Voir le résultat en direct dans le Canvas (modifiable)">▶ Aperçu</button>` : ""}<button type="button" data-dl="${+m[1]}" data-lang="${escapeHtml(b.lang)}" title="Télécharger ce code dans un fichier">Télécharger</button>` +
        `<button type="button" data-copy="${+m[1]}">Copier</button></span></div>` +
        `<pre><code>${mdHighlight(b.code, b.lang)}</code></pre></div>`
      );
    } else if (/^\s*\|.*\|\s*$/.test(line) && idx + 1 < lines.length && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[idx + 1])) {
      flushPara(); closeList();
      const rows = [line, lines[idx + 1]];
      idx += 2;
      while (idx < lines.length && /^\s*\|.*\|\s*$/.test(lines[idx])) rows.push(lines[idx++]);
      idx--;
      out.push(renderTable(rows));
    } else if ((m = line.match(/^(#{1,4})\s+(.*)$/))) {
      flushPara(); closeList();
      out.push(`<h${m[1].length}>${renderInline(m[2])}</h${m[1].length}>`);
    } else if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) {
      flushPara(); closeList();
      out.push("<hr>");
    } else if ((m = line.match(/^\s*[-*•]\s+\[( |x|X)\]\s+(.*)$/))) {
      flushPara();
      if (list !== "ul") { closeList(); out.push('<ul class="tasks">'); list = "ul"; }
      out.push(`<li class="${m[1] === " " ? "" : "done"}"><span class="check">${m[1] === " " ? "" : "✓"}</span>${renderInline(m[2])}</li>`);
    } else if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) {
      flushPara();
      if (list !== "ul") { closeList(); out.push("<ul>"); list = "ul"; }
      out.push(`<li${/^\s{2,}/.test(lines[idx]) ? ' class="sub"' : ""}>${renderInline(m[1])}</li>`);
    } else if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) {
      flushPara();
      if (list !== "ol") { closeList(); out.push("<ol>"); list = "ol"; }
      out.push(`<li>${renderInline(m[1])}</li>`);
    } else if ((m = line.match(/^&gt;\s?(.*)$/))) {
      flushPara(); closeList();
      const c = m[1].match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|DANGER|CAUTION)\]\s*$/i);
      if (!quote) quote = { lines: [], callout: c ? c[1].toUpperCase() : null };
      if (!c) quote.lines.push(m[1]);
    } else if ((m = line.match(/^\s*(https?:\/\/\S+)\s*$/)) && renderStandaloneLink(m[1])) {
      flushPara(); closeList();
      out.push(renderStandaloneLink(m[1]));
    } else if (line.trim() === "") {
      flushPara(); closeList();
    } else {
      closeList();
      para.push(line);
    }
  }
  flushQuote(); flushPara(); closeList();
  return { html: out.join("\n"), codeBlocks: blocks.map(b => b.code) };
}

// Insère le markdown rendu dans un élément et branche les boutons « Copier »
function setMarkdown(el, text) {
  const { html, codeBlocks } = renderMarkdown(text);
  el.innerHTML = html;
  el.querySelectorAll("button[data-copy]").forEach(btn => {
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(codeBlocks[+btn.dataset.copy]);
        btn.textContent = "Copié ✓";
      } catch (e) {
        btn.textContent = "Échec";
      }
      setTimeout(() => (btn.textContent = "Copier"), 1500);
    });
  });
  el.querySelectorAll("button[data-dl]").forEach(btn => {
    btn.addEventListener("click", () => downloadText(codeBlocks[+btn.dataset.dl], "code." + codeExt(btn.dataset.lang)));
  });
  el.querySelectorAll("button[data-preview]").forEach(btn => {
    btn.addEventListener("click", () => window.Canvas && window.Canvas.open(codeBlocks[+btn.dataset.preview], btn.dataset.lang,
      { css: codeBlocksOf(text, ["css"]), js: codeBlocksOf(text, ["js", "javascript"]) }));
  });
  el.querySelectorAll("img.md-img").forEach(img => img.addEventListener("click", () => window.open(img.src, "_blank")));
}


// Tous les blocs d'un langage donné dans un texte markdown (pour assembler HTML + CSS + JS dans le Canvas)
function codeBlocksOf(text, langs) {
  return [...String(text).matchAll(/```([\w+#.-]*)[^\n]*\n([\s\S]*?)```/g)]
    .filter(m => langs.includes((m[1] || "").toLowerCase())).map(m => m[2]);
}

// Extension de fichier d'après le langage d'un bloc de code (« bash » → .sh, « python » → .py…)
function codeExt(lang) {
  const l = String(lang || "").toLowerCase();
  const map = { python: "py", py: "py", javascript: "js", js: "js", typescript: "ts", ts: "ts", bash: "sh", sh: "sh", shell: "sh",
    zsh: "sh", powershell: "ps1", ps1: "ps1", ps: "ps1", bat: "bat", cmd: "bat", batch: "bat", html: "html", css: "css", json: "json",
    yaml: "yml", yml: "yml", toml: "toml", sql: "sql", c: "c", cpp: "cpp", "c++": "cpp", csharp: "cs", cs: "cs", java: "java",
    go: "go", rust: "rs", rs: "rs", php: "php", ruby: "rb", rb: "rb", lua: "lua", r: "R", kotlin: "kt", swift: "swift",
    markdown: "md", md: "md", xml: "xml", dockerfile: "Dockerfile", ini: "ini", haskell: "hs", scala: "scala", dart: "dart" };
  return map[l] || "txt";
}

function downloadText(text, filename) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
