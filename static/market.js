// ===================================================================================
// Marketplace : intégrations (Gmail, Vercel, Notion...), skills, plugins, registre MCP, APIs publiques.
// Le serveur garde les fiches : la page n'envoie qu'un identifiant pour installer.
// Tout le texte distant passe par textContent.
// ===================================================================================

const mk = { q: "", kind: "all", cat: "", items: [], seq: 0, loaded: false };
const MK_KIND = {
  integration: { label: "Intégration", glyph: "⧉", cls: "k-int" },
  mcp: { label: "MCP", glyph: "⌬", cls: "k-mcp" },
  skill: { label: "Skill", glyph: "✦", cls: "k-skill" },
  plugin: { label: "Plugin", glyph: "▣", cls: "k-plugin" },
  api: { label: "API", glyph: "⇄", cls: "k-api" },
};
const MK_POPULAR = [
  ["int:gmail", "si:gmail", "Gmail"], ["int:github", "si:github", "GitHub"], ["int:notion", "si:notion", "Notion"],
  ["int:vercel", "si:vercel", "Vercel"], ["int:google-drive", "si:googledrive", "Drive"], ["int:slack", "si:slack|fav:slack.com", "Slack"],
  ["int:figma", "si:figma", "Figma"], ["int:stripe", "si:stripe", "Stripe"], ["int:google-calendar", "si:googlecalendar", "Agenda"],
  ["int:supabase", "si:supabase", "Supabase"], ["int:linear", "si:linear", "Linear"], ["int:home-assistant", "si:homeassistant", "Maison"],
];

function mkLogo(it, size) {
  const k = MK_KIND[it.kind] || MK_KIND.plugin;
  if (it.logo) return Logo.tile(it.logo, it.title, size);
  const t = Logo.tile("", it.title, size);
  t.dataset.l = it.glyph || k.glyph;
  t.classList.add("is-glyph", k.cls);
  return t;
}

function mkSkeleton(grid) {
  grid.innerHTML = "";
  for (let i = 0; i < 9; i++) grid.appendChild(h("div", "mk-card mk-ghost"));
}

async function mkSearch() {
  const grid = document.getElementById("mk-grid");
  const note = document.getElementById("mk-note");
  const seq = ++mk.seq;
  mkSkeleton(grid);
  note.textContent = "";
  let data;
  try {
    data = await call("GET", `/market/search?q=${encodeURIComponent(mk.q)}&kind=${mk.kind}`);
  } catch (e) {
    data = { items: [], errors: [String(e)] };
  }
  if (seq !== mk.seq) return;  // une recherche plus récente a été lancée
  mk.loaded = true;
  mk.items = asArray(data.items);
  const errs = asArray(data.errors);
  // message lisible : le nom des sources, le détail technique au survol
  const names = errs.map(e => String(e).split(/\s[:—-]\s|:\s?</)[0].trim()).filter(Boolean);
  note.textContent = errs.length ? `Hors ligne pour l'instant : ${[...new Set(names)].join(", ")}. Le reste du catalogue fonctionne.` : "";
  note.title = errs.join("\n");
  mkRenderCats();
  mkRender();
}

function mkCategory(it) {
  if (it.kind === "mcp") return "Registre MCP";
  return it.category || "Autre";
}

function mkRenderCats() {
  const box = document.getElementById("mk-cats");
  box.innerHTML = "";
  const counts = {};
  mk.items.forEach(it => { const c = mkCategory(it); counts[c] = (counts[c] || 0) + 1; });
  const cats = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
  if (cats.length < 2) { mk.cat = ""; return; }
  if (mk.cat && !counts[mk.cat]) mk.cat = "";
  [["", `Toutes (${mk.items.length})`], ...cats.map(c => [c, `${c} (${counts[c]})`])].forEach(([c, label]) => {
    const b = h("button", "mk-cat" + (mk.cat === c ? " active" : ""), label);
    b.type = "button";
    b.addEventListener("click", () => { mk.cat = c; mkRenderCats(); mkRender(); });
    box.appendChild(b);
  });
}

// tri et filtre rapides (gardés sur ce PC)
let mkSort = "", mkNoKey = false;
try { mkSort = localStorage.getItem("extSort") || ""; mkNoKey = localStorage.getItem("extNoKey") === "1"; } catch (_) {}
const mkNeedsKey = (it) => it.kind === "api" ? !/aucune|sans|no auth|none/i.test(it.auth_label || "") : asArray(it.env).some(e => e.required);
function mkTools() {
  let bar = document.getElementById("mk-tools");
  const cats = document.getElementById("mk-cats");
  if (!bar && cats) {
    bar = h("div", "mk-tools"); bar.id = "mk-tools";
    const sel = h("select", "mk-sort"); sel.setAttribute("aria-label", "Trier");
    [["", "Pertinence"], ["stars", "Les plus populaires"], ["az", "A → Z"], ["installed", "Installés d'abord"]].forEach(([v, n]) => { const o = h("option", "", n); o.value = v; sel.appendChild(o); });
    sel.value = mkSort; sel.addEventListener("change", () => { mkSort = sel.value; try { localStorage.setItem("extSort", mkSort); } catch (_) {} mkRender(); });
    const lab = h("label", "mk-nokey"); const cb = h("input"); cb.type = "checkbox"; cb.checked = mkNoKey;
    cb.addEventListener("change", () => { mkNoKey = cb.checked; try { localStorage.setItem("extNoKey", mkNoKey ? "1" : "0"); } catch (_) {} mkRender(); });
    lab.append(cb, h("span", "", "Seulement sans clé (prêts en un clic)"));
    const count = h("span", "mk-count"); count.id = "mk-count";
    bar.append(count, h("span", "mk-spacer"), lab, sel);
    cats.after(bar);
  }
}
function mkRender() {
  mkTools();
  const grid = document.getElementById("mk-grid");
  grid.innerHTML = "";
  let list = mk.items.filter(it => (!mk.cat || mkCategory(it) === mk.cat) && (!mkNoKey || !mkNeedsKey(it)));
  if (mkSort === "stars") list = list.slice().sort((a, b) => (b.stars || 0) - (a.stars || 0));
  else if (mkSort === "az") list = list.slice().sort((a, b) => (a.title || "").localeCompare(b.title || "", "fr"));
  else if (mkSort === "installed") list = list.slice().sort((a, b) => (!!b.installed - !!a.installed));
  const cnt = document.getElementById("mk-count"); if (cnt) cnt.textContent = `${list.length} résultat${list.length > 1 ? "s" : ""}`;
  if (!list.length) {
    const empty = h("div", "mk-empty");
    empty.appendChild(h("strong", "", mk.kind === "installed" ? "Rien d'installé depuis le marketplace pour l'instant." : "Aucun résultat."));
    empty.appendChild(h("span", "", mk.kind === "installed"
      ? "Choisis « Tout » et installe un premier élément."
      : "Essaie un mot plus général (en anglais pour le registre MCP et les APIs publiques : weather, database, music...)."));
    grid.appendChild(empty);
    return;
  }
  list.forEach(it => grid.appendChild(mkCard(it)));
}

function mkCard(it) {
  const k = MK_KIND[it.kind] || MK_KIND.plugin;
  const c = h("article", `mk-card ${k.cls}` + (it.installed ? " is-installed" : ""));
  c.tabIndex = 0;
  const top = h("div", "mk-top");
  top.appendChild(mkLogo(it, 42));
  const titles = h("div", "mk-titles");
  titles.appendChild(h("strong", "mk-title", it.title));
  const meta = h("div", "mk-meta");
  meta.appendChild(h("span", `mk-kindtag ${k.cls}`, k.label));
  meta.appendChild(h("span", "mk-source", it.kind === "api" ? it.category : it.source));
  if (it.stars) meta.appendChild(h("span", "mk-stars", `★ ${it.stars >= 1000 ? (it.stars / 1000).toFixed(1) + " k" : it.stars}`));
  titles.appendChild(meta);
  top.appendChild(titles);
  c.appendChild(top);
  c.appendChild(h("p", "mk-desc", it.description || "Pas de description."));
  const foot = h("div", "mk-foot");
  const needs = asArray(it.env).filter(e => e.required);
  let hintText = "";
  if (it.kind === "api") hintText = it.auth_label;
  else if (it.builtin) hintText = "Déjà intégré";
  else if (it.oauth) hintText = "Connexion par le navigateur";
  else if (needs.length) hintText = `🔑 ${needs.length} clé${needs.length > 1 ? "s" : ""}`;
  else if (it.collection) hintText = "Collection";
  else if (it.launch) hintText = { npm: "Node.js", pypi: "Python", oci: "Docker", remote: "Serveur distant" }[it.launch.kind] || "";
  else if (it.kind === "skill" || it.kind === "plugin") hintText = "Sans clé";
  foot.appendChild(h("span", "mk-key", hintText));
  foot.appendChild(h("span", "mk-spacer"));
  if (it.installed) {
    foot.appendChild(h("span", "mk-done", "Installé"));
    if (it.kind === "integration" || it.kind === "mcp") {
      foot.appendChild(btn(it.oauth ? "Se connecter" : "Tester", "btn-ghost-sm", (e) => { e.stopPropagation(); mkConnect(it, e.currentTarget); }));
    }
    foot.appendChild(btn("Retirer", "btn-ghost-sm", (e) => { e.stopPropagation(); mkUninstall(it, e.currentTarget); }));
  } else {
    const label = it.builtin ? "Ouvrir" : it.kind === "api" ? "Ajouter" : "Installer";
    foot.appendChild(btn(label, "mk-install", (e) => {
      e.stopPropagation();
      needs.length ? mkOpen(it) : mkInstall(it, {}, e.currentTarget);
    }));
  }
  c.appendChild(foot);
  c.addEventListener("click", () => mkOpen(it));
  c.addEventListener("keydown", (e) => { if (e.key === "Enter") mkOpen(it); });
  return c;
}

// Ouvre ce qui est déjà intégré à NoctysAI (onglet e-mails, connecteurs, Spotify)
function mkOpenBuiltin(target) {
  if (target === "spotify") { document.querySelector(".sp-top-btn")?.click(); return; }
  if (target.startsWith("ext:")) showExt(target.slice(4));
}

async function mkAfterInstall(it, r, quiet) {
  if (r.open) { mkOpenBuiltin(r.open); toast(r.result, ""); return; }
  if (r.prefill) { editConnector(null, r.prefill); return; }
  if (r.ok) {
    if (!quiet) toast(r.result, "success");
    it.installed = true;
    mkRender();
    refreshExtensions();
    if (r.oauth) mkConnect(it);
  } else if (r.needs_env) {
    mkOpen(it);
  } else {
    toast(r.result || "Installation impossible.", "error");
  }
}

async function mkInstall(it, env, button) {
  const run = async () => { const r = await call("POST", "/market/install", { id: it.id, env }); await mkAfterInstall(it, r); return r; };
  return button ? withBusy(button, run) : run();
}

// Démarre le serveur maintenant : pour un service avec connexion, le navigateur s'ouvre sur sa page de connexion
async function mkConnect(it, button) {
  const run = async () => {
    toast(it.oauth ? `Connexion à ${it.title} : termine-la dans la page qui s'ouvre (tu as 5 minutes).` : `Test de ${it.title}…`, "");
    const r = await call("POST", `/extensions/mcp/${encodeURIComponent(it.install_name)}/test`);
    toast(r.ok ? `${it.title} : connecté, ${asArray(r.tools).length} outil(s) disponibles pour l'IA.` : (r.result || "Échec de la connexion."),
      r.ok ? "success" : "error");
    refreshExtensions();
  };
  return button ? withBusy(button, run) : run();
}

async function mkUninstall(it, button) {
  await withBusy(button, async () => {
    const r = await call("POST", "/market/uninstall", { id: it.id });
    toast(r.result, r.ok ? "success" : "error");
    if (r.ok) { it.installed = false; mkRender(); refreshExtensions(); }
  });
}

async function mkOpen(itOrId) {
  const id = typeof itOrId === "string" ? itOrId : itOrId.id;
  const d = await call("GET", `/market/item?id=${encodeURIComponent(id)}`);
  if (d.error) { toast(d.error, "error"); return; }
  const k = MK_KIND[d.kind] || MK_KIND.plugin;
  const fields = [];
  if (d.description) fields.push({ key: "_desc", label: "Description", type: "textarea", value: d.description, readonly: true, rows: 3 });
  if (d.note) fields.push({ key: "_note", label: "À savoir", type: "textarea", value: d.note, readonly: true, rows: 2 });
  if (d.url) fields.push({ key: "_url", label: d.kind === "api" ? "Documentation" : "Source", type: "text", value: d.url, readonly: true });
  if (d.kind === "api") fields.push({ key: "_auth", label: "Accès", type: "text", value: `${d.auth_label}${d.https ? " · HTTPS" : ""}`, readonly: true });
  asArray(d.env).forEach(e => fields.push({
    key: `env:${e.name}`, label: e.name + (e.required ? " (obligatoire)" : ""), help: e.description || "",
    type: e.secret ? "password" : "text", value: e.default || "", placeholder: e.secret ? "Collée ici, jamais montrée à l'IA" : "",
  }));
  if (d.command_preview) fields.push({ key: "_cmd", label: "Commande lancée sur ton PC", type: "text", value: d.command_preview, readonly: true, group: "advanced" });
  if (d.parameters) fields.push({ key: "_params", label: "Paramètres", type: "text", value: d.parameters, readonly: true });
  if (d.code) fields.push({ key: "_code", label: "Code du plugin (exécuté dans la sandbox)", type: "code", value: d.code, readonly: true, rows: 12, group: "advanced" });
  if (d.preview) fields.push({ key: "_prev", label: "Contenu du SKILL.md", type: "code", value: d.preview, readonly: true, rows: 14, group: "advanced" });
  const sub = `${k.label} · ${d.kind === "api" ? d.category : d.source}${d.version ? " · v" + d.version : ""}`;
  openModal({
    monoEl: mkLogo(d, 44), title: d.title, sub, fields,
    saveLabel: d.builtin ? "Ouvrir" : d.kind === "api" ? "Créer le connecteur" : d.installed ? "Réinstaller" : (d.collection ? "Installer la collection" : "Installer"),
    onSave: async (values) => {
      const env = {};
      Object.entries(values).forEach(([key, v]) => { if (key.startsWith("env:") && String(v).trim()) env[key.slice(4)] = String(v).trim(); });
      const r = await call("POST", "/market/install", { id: d.id, env });
      const local = mk.items.find(x => x.id === d.id) || d;
      if (r.ok || r.open || r.prefill) setTimeout(() => mkAfterInstall(local, r, true), 50);
      return (r.open || r.prefill) ? { ok: true, result: r.open ? "Ouverture…" : "Connecteur pré-rempli : vérifie et enregistre." } : r;
    },
  });
}

// ---------- ajout depuis un lien (GitHub, npm, PyPI) ----------
const MK_LINK_RX = /^(https?:\/\/)?((www\.)?(github\.com|npmjs\.com|pypi\.org)\/|raw\.githubusercontent\.com\/)|^(npx\s|uvx\s|npm:|pypi:)|^[\w.-]+\/[\w.-]+$/i;
async function mkFromLink(url) {
  let box = document.getElementById("mk-link");
  if (!box) { box = h("section", "mk-link"); box.id = "mk-link"; box.setAttribute("aria-live", "polite"); document.getElementById("mk-cats").before(box); }
  box.innerHTML = ""; box.hidden = false;
  box.appendChild(h("p", "mk-link-wait", "Lecture du lien… (dépôt, SKILL.md, serveur MCP, plugin)"));
  let r;
  try { r = await call("POST", "/market/from-link", { url }); } catch (e) { r = { error: String(e.message || e) }; }
  box.innerHTML = "";
  const head = h("div", "mk-link-head");
  const close = h("button", "btn-ghost-sm", "×"); close.type = "button"; close.title = "Fermer"; close.addEventListener("click", () => { box.hidden = true; });
  if (r.error) { head.append(h("b", "", "Lien"), h("span", "mk-link-err", r.error), close); box.appendChild(head); return; }
  const src = r.source || {};
  const t = h("div", "mk-link-t");
  t.append(h("b", "", src.title || url), h("span", "", [src.description, src.stars ? `★ ${src.stars}` : "", src.license, src.updated ? "mis à jour " + src.updated : ""].filter(Boolean).join(" · ")));
  if (src.logo) { try { head.appendChild(Logo.tile(src.logo, src.title || "?", 36)); } catch (_) {} }
  head.append(t, close); box.appendChild(head);
  const items = asArray(r.items);
  if (!items.length) {
    const p = h("p", "mk-link-none", r.hint || "Rien d'installable tel quel.");
    if (/github/.test(src.url || "")) {
      const gen = btn("Créer un outil avec l'IA", "btn-secondary btn-sm", () => { showExt("plugins"); const i = document.getElementById("gh-input"); if (i) { i.value = src.url; i.scrollIntoView({ block: "center" }); } if (window.GhTools) window.GhTools.analyze(src.url); });
      p.appendChild(gen);
    }
    box.appendChild(p); return;
  }
  const list = h("div", "mk-link-list");
  items.forEach(it => {
    const row = h("div", "mk-link-row" + (it.installed ? " is-installed" : ""));
    const k = MK_KIND[it.kind] || MK_KIND.plugin;
    const tx = h("div", "mk-link-tx");
    tx.append(h("b", "", it.title), h("span", `mk-kindtag ${k.cls}`, k.label), h("small", "", it.why || ""));
    if (it.description) tx.appendChild(h("small", "mk-link-desc", it.description));
    row.appendChild(tx);
    if (it.installed) row.appendChild(h("span", "mk-done", "Installé"));
    else row.appendChild(btn(asArray(it.env).length ? "Installer…" : "Installer", "mk-install", (e) => asArray(it.env).length ? mkOpen(it) : mkInstall(it, {}, e.currentTarget).then(() => { it.installed = true; row.classList.add("is-installed"); })));
    list.appendChild(row);
  });
  box.appendChild(list);
  const skills = items.filter(x => x.kind === "skill" && !x.installed);
  if (skills.length > 1) {
    box.appendChild(btn(`Installer les ${skills.length} skills`, "btn-secondary btn-sm", async (e) => {
      for (const it of skills) { try { await call("POST", "/market/install", { id: it.id, env: {} }); } catch (_) {} }
      toast(`${skills.length} skills installés.`, "success"); refreshExtensions(); mkFromLink(url);
    }));
  }
}

function mkRenderOrbit() {
  const box = document.getElementById("mk-orbit");
  if (!box || box.childElementCount) return;
  MK_POPULAR.forEach(([id, logo, name], i) => {
    const b = h("button", "mk-orb");
    b.type = "button";
    b.title = name;
    b.style.setProperty("--i", i);
    b.style.setProperty("--n", MK_POPULAR.length);
    b.appendChild(Logo.tile(logo, name, 46));
    b.addEventListener("click", () => mkOpen(id));
    box.appendChild(b);
  });
}

// ---------- branchements ----------
(function () {
  const q = document.getElementById("mk-q");
  let timer = null;
  const first = () => { mkRenderOrbit(); if (!mk.loaded) mkSearch(); };
  q.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => { if (MK_LINK_RX.test(q.value.trim()) && /[/:]/.test(q.value)) return; mk.q = q.value.trim(); mkSearch(); }, 450);
  });
  q.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    clearTimeout(timer);
    const v = q.value.trim();
    if (MK_LINK_RX.test(v)) { mkFromLink(v); return; }   // un lien : on regarde ce qu'il contient au lieu de chercher
    mk.q = v; mkSearch();
  });
  q.addEventListener("paste", () => setTimeout(() => { const v = q.value.trim(); if (/^(https?:\/\/|npx\s|uvx\s)/.test(v) && MK_LINK_RX.test(v)) { clearTimeout(timer); mkFromLink(v); } }, 0));
  document.querySelectorAll("#mk-kinds .mk-kind").forEach(b => b.addEventListener("click", () => {
    document.querySelectorAll("#mk-kinds .mk-kind").forEach(x => x.classList.toggle("active", x === b));
    mk.kind = b.dataset.kind;
    mk.cat = "";
    mkSearch();
  }));
  document.querySelector('.ext-tab[data-ext="market"]').addEventListener("click", first);
  const rail = document.querySelector('.rail-btn[data-tab="extensions"]');
  if (rail) rail.addEventListener("click", () => { if ((localStorage.getItem("extTab") || "market") === "market") first(); });
  // L'IA a installé quelque chose, ou demande à l'utilisateur de saisir une clé
  window.addEventListener("agent-ui", (e) => {
    const d = e.detail || {};
    if (d.action === "extensions_changed") { if (mk.loaded) mkSearch(); }
    if (d.action === "market_open" && d.id) {
      if (rail) rail.click();
      showExt("market");
      first();
      mkOpen(d.id);
    }
  });
})();

window.MarketLink = mkFromLink;
