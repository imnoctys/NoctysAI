// ===================================================================================
// Onglet Extensions : connecteurs API, serveurs MCP, skills, plugins, API locale, emails.
// Tout le texte venant du serveur passe par textContent (jamais innerHTML) : un nom ou une
// description de plugin GitHub ne peut donc pas injecter de code dans l'interface.
// ===================================================================================

const MASK = "••••••••";
const ext = { connectors: [], connectorTemplates: [], authTypes: {}, mcp: [], mcpTemplates: [], skills: [], plugins: [] };

// ---------- petits utilitaires ----------
function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

async function call(method, url, body) {
  const opts = { method, headers: { "X-Agent-UI": "1" } };
  if (body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  const type = res.headers.get("content-type") || "";
  return type.includes("json") ? res.json() : res.text();
}

function hue(name) {
  let x = 0;
  for (const c of String(name)) x = (x * 31 + c.charCodeAt(0)) % 360;
  return x;
}

// Logos connus (modèles de connecteurs, serveurs MCP courants) ; sinon l'icône du site de l'API
const EXT_LOGOS = {
  github: "si:github", notion: "si:notion", telegram: "si:telegram", openai_compat: "lobe:openai", "ia-externe": "lobe:openai",
  home_assistant: "si:homeassistant", maison: "si:homeassistant", filesystem: "gh:modelcontextprotocol", fetch: "gh:modelcontextprotocol",
  memory: "gh:modelcontextprotocol", git: "si:git", playwright: "fav:playwright.dev", brave: "si:brave", "brave-search": "si:brave",
  sqlite: "si:sqlite", postgres: "si:postgresql", puppeteer: "si:puppeteer", slack: "si:slack|fav:slack.com", time: "gh:modelcontextprotocol",
};
fetch("/market/logos").then(r => r.json()).then(m => { Object.assign(EXT_LOGOS, m || {}); if (typeof refreshExtensions === "function") refreshExtensions(); }).catch(() => {});
function extLogo(item, fallbackLabel, glyph) {
  const key = String(item.id || item.name || "").toLowerCase();
  let chain = item.logo || EXT_LOGOS[key] || "";
  if (!chain && item.base_url) {
    const m = /^https?:\/\/([^/{}:]+)/.exec(item.base_url);
    if (m && !/^(localhost|127\.|192\.168\.)/.test(m[1])) chain = "fav:" + m[1].replace(/^api\./, "");
  }
  return chain ? Logo.tile(chain, fallbackLabel || item.title || item.name, 40) : mono(fallbackLabel || item.name, key, glyph);
}

function mono(label, seed, glyph) {
  const m = h("span", "ext-mono" + (glyph ? " glyph" : ""), glyph || String(label).replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "•");
  m.style.setProperty("--h", hue(seed || label));
  return m;
}

function btn(label, cls, onClick, icon) {
  const b = h("button", cls || "");
  b.type = "button";
  if (icon) b.appendChild(h("span", "btn-icon", icon));
  b.appendChild(document.createTextNode(label));
  b.addEventListener("click", onClick);
  return b;
}

function toggle(checked, onChange, title) {
  const label = h("label", "switch");
  if (title) label.title = title;
  const input = h("input");
  input.type = "checkbox";
  input.checked = !!checked;
  input.addEventListener("change", () => onChange(input.checked, input));
  label.append(input, h("span"));
  return label;
}

function badge(text, kind) { return h("span", `ext-badge ${kind || ""}`, text); }

function emptyState(container, text) {
  container.innerHTML = "";
  container.appendChild(h("div", "ext-empty", text));
}

async function withBusy(button, fn) {
  const old = button.innerHTML;
  button.disabled = true;
  button.classList.add("busy");
  try { return await fn(); } finally {
    button.disabled = false;
    button.classList.remove("busy");
    button.innerHTML = old;
  }
}

function resultBox(text, ok) {
  const pre = h("pre", `ext-result ${ok ? "ok" : "fail"}`, text);
  return pre;
}

// Carte générique : en-tête (monogramme, titre, sous-titre, badges, interrupteur), corps, actions
function card({ monoEl, title, subtitle, badges = [], enabled, onToggle, description, actions = [], disabled }) {
  const c = h("article", "ext-card" + (disabled ? " is-off" : ""));
  const head = h("div", "ext-card-head");
  const titles = h("div", "ext-card-titles");
  const t = h("div", "ext-card-title");
  t.appendChild(h("strong", "", title));
  badges.forEach(b => t.appendChild(b));
  titles.appendChild(t);
  if (subtitle) titles.appendChild(h("div", "ext-card-sub", subtitle));
  head.append(monoEl, titles);
  if (onToggle) head.appendChild(toggle(enabled, onToggle, enabled ? "Désactiver" : "Activer"));
  c.appendChild(head);
  if (description) c.appendChild(h("p", "ext-card-desc", description));
  const body = h("div", "ext-card-body");
  c.appendChild(body);
  if (actions.length) {
    const row = h("div", "ext-actions");
    actions.forEach(a => row.appendChild(a));
    c.appendChild(row);
  }
  c.body = body;
  return c;
}

// ---------- fenêtre d'édition générique ----------
const modal = {
  el: document.getElementById("ext-modal"),
  form: document.getElementById("ext-modal-form"),
  result: document.getElementById("ext-modal-result"),
  saveBtn: document.getElementById("ext-modal-save"),
  onSave: null,
  fields: [],
};

function closeModal() { modal.el.classList.remove("visible"); modal.onSave = null; }
document.getElementById("ext-modal-close").addEventListener("click", closeModal);
document.getElementById("ext-modal-cancel").addEventListener("click", closeModal);
modal.el.addEventListener("mousedown", (e) => { if (e.target === modal.el) closeModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && modal.el.classList.contains("visible")) closeModal(); });

function modalValues() {
  const values = {};
  modal.fields.forEach(f => {
    if (f.type === "switch") values[f.key] = f.input.checked;
    else values[f.key] = f.input.value;
  });
  return values;
}

function refreshVisibility() {
  const values = modalValues();
  modal.fields.forEach(f => { if (f.showIf) f.row.style.display = f.showIf(values) ? "" : "none"; });
}

// fields : [{key, label, type: text|password|select|textarea|code|switch, value, placeholder, help, options, rows, showIf, readonly, group}]
function openModal({ monoEl, title, sub, fields, saveLabel = "Enregistrer", onSave }) {
  const m = document.getElementById("ext-modal-mono");
  m.replaceWith(monoEl);
  monoEl.id = "ext-modal-mono";
  document.getElementById("ext-modal-title").textContent = title;
  document.getElementById("ext-modal-sub").textContent = sub || "";
  modal.form.innerHTML = "";
  modal.result.innerHTML = "";
  modal.fields = [];
  let advanced = null;
  fields.forEach(f => {
    const row = h("div", `ext-field ${f.type === "switch" ? "is-switch" : ""}`);
    const label = h("label", "", f.label);
    if (f.help) label.appendChild(h("small", "", f.help));
    let input;
    if (f.type === "select") {
      input = h("select");
      Object.entries(f.options).forEach(([v, text]) => {
        const o = h("option", "", text); o.value = v; input.appendChild(o);
      });
      input.value = f.value ?? "";
    } else if (f.type === "textarea" || f.type === "code") {
      input = h("textarea", f.type === "code" ? "code-input" : "");
      input.rows = f.rows || 3;
      input.spellcheck = f.type !== "code";
      input.value = f.value ?? "";
      if (f.type === "code") {
        input.addEventListener("keydown", (e) => {  // Tab = 4 espaces dans l'éditeur de code
          if (e.key === "Tab") {
            e.preventDefault();
            const { selectionStart: a, selectionEnd: b } = input;
            input.setRangeText("    ", a, b, "end");
          }
        });
      }
    } else if (f.type === "switch") {
      const sw = toggle(f.value !== false, () => refreshVisibility());
      input = sw.querySelector("input");
      row.append(label, sw);
    } else {
      input = h("input");
      input.type = f.type === "password" ? "password" : "text";
      input.value = f.value ?? "";
      input.spellcheck = false;
    }
    if (f.placeholder) input.placeholder = f.placeholder;
    if (f.readonly) input.readOnly = true;
    if (f.type !== "switch") {
      row.appendChild(label);
      if (f.type === "password") {
        const wrap = h("div", "secret-wrap");
        const eye = btn("", "btn-ghost-sm eye", () => {
          input.type = input.type === "password" ? "text" : "password";
        }, "👁");
        eye.title = "Afficher / masquer";
        input.addEventListener("focus", () => { if (input.value === MASK) input.select(); });
        wrap.append(input, eye);
        row.appendChild(wrap);
      } else {
        row.appendChild(input);
      }
    }
    input.addEventListener("input", refreshVisibility);
    input.addEventListener("change", refreshVisibility);
    modal.fields.push({ ...f, input, row });
    if (f.group === "advanced") {
      if (!advanced) {
        advanced = h("details", "ext-advanced");
        advanced.appendChild(h("summary", "", "Réglages avancés"));
        if (fields.every(x => x.group === "advanced" || x.type === "switch")) advanced.open = true;
        modal.form.appendChild(advanced);
      }
      advanced.appendChild(row);
    } else {
      modal.form.appendChild(row);
    }
  });
  modal.saveBtn.textContent = saveLabel;
  modal.onSave = onSave;
  refreshVisibility();
  modal.el.classList.add("visible");
  const first = modal.fields.find(f => !f.readonly && f.type !== "switch" && f.row.style.display !== "none");
  if (first) setTimeout(() => first.input.focus(), 50);
}

modal.saveBtn.addEventListener("click", async () => {
  if (!modal.onSave) return;
  await withBusy(modal.saveBtn, async () => {
    const res = await modal.onSave(modalValues());
    if (res && res.ok) {
      toast(res.result || "Enregistré.", "success");
      closeModal();
    } else if (res) {
      modal.result.innerHTML = "";
      modal.result.appendChild(resultBox(res.result || "Erreur.", false));
    }
  });
});
modal.form.addEventListener("submit", (e) => e.preventDefault());

// ---------- sous-onglets ----------
let currentExt = localStorage.getItem("extTab") || "market";
function showExt(name) {
  currentExt = name;
  try { localStorage.setItem("extTab", name); } catch (_) {}
  document.querySelectorAll(".ext-tab[data-ext]").forEach(t => t.classList.toggle("active", t.dataset.ext === name));
  document.querySelectorAll(".ext-section").forEach(s => s.classList.toggle("active", s.id === `ext-${name}`));
}
document.querySelectorAll(".ext-tab[data-ext]").forEach(t => t.addEventListener("click", () => showExt(t.dataset.ext)));

async function refreshExtensions() {
  showExt(currentExt);
  await Promise.allSettled([loadConnectors(), loadMCP(), loadSkills(), loadPlugins(), loadApi()]);
  refreshEmailStatus();
  updateStats();
}

function setCount(id, n) {
  const e = document.getElementById(id);
  e.textContent = n ? String(n) : "";
}

function updateStats() {
  const on = (list) => list.filter(x => x.enabled !== false && !x.error).length;
  setCount("count-connectors", ext.connectors.length);
  setCount("count-mcp", ext.mcp.length);
  setCount("count-skills", ext.skills.length);
  setCount("count-plugins", ext.plugins.length);
  const stats = document.getElementById("ext-stats");
  stats.innerHTML = "";
  [
    [on(ext.connectors), "connecteurs actifs"], [ext.mcp.filter(m => m.running).length + "/" + on(ext.mcp), "MCP connectés"],
    [on(ext.skills), "skills actifs"], [on(ext.plugins), "plugins actifs"],
  ].forEach(([n, label]) => {
    const s = h("div", "ext-stat");
    s.append(h("b", "", String(n)), h("span", "", label));
    stats.appendChild(s);
  });
}

// =================================================================================
// Connecteurs API
// =================================================================================
async function loadConnectors() {
  const data = await call("GET", "/extensions/connectors");
  ext.connectors = asArray(data.items);
  ext.connectorTemplates = asArray(data.templates);
  ext.authTypes = data.auth_types || {};
  renderConnectorTemplates();
  renderConnectors();
}

function renderConnectorTemplates() {
  const g = document.getElementById("connector-templates");
  g.innerHTML = "";
  ext.connectorTemplates.forEach(t => {
    const tile = h("button", "ext-tile");
    tile.type = "button";
    tile.append(t.id === "custom" ? mono(t.title, t.id, "＋") : extLogo(t, t.title));
    const txt = h("div", "ext-tile-text");
    txt.append(h("strong", "", t.title), h("span", "", t.description));
    tile.appendChild(txt);
    tile.addEventListener("click", () => editConnector(null, t));
    g.appendChild(tile);
  });
}

function editConnector(item, template) {
  const src = item || template || {};
  const isNew = !item;
  let name = src.name || "";
  if (isNew && ext.connectors.some(c => c.name === name)) name = `${name}-2`;
  openModal({
    monoEl: mono(template ? template.title : src.name, template ? template.id : src.name, template && template.id === "custom" ? "＋" : null),
    title: isNew ? `Ajouter : ${template.title}` : `Modifier « ${src.name} »`,
    sub: (template && template.description) || src.description || "",
    fields: [
      { key: "name", label: "Nom", help: "court, utilisé par l'IA : call_api(\"nom\", ...)", value: name, readonly: !isNew },
      { key: "base_url", label: "Adresse de base", value: src.base_url || "", placeholder: "https://api.exemple.com/v1",
        help: "mets {secret} à l'endroit de la clé si elle fait partie de l'adresse" },
      { key: "auth", label: "Authentification", type: "select", options: ext.authTypes, value: src.auth || "bearer" },
      { key: "auth_name", label: "Nom de l'en-tête / du paramètre", value: src.auth_name || "",
        placeholder: "X-API-Key ou api_key", showIf: v => v.auth === "header" || v.auth === "query" },
      { key: "secret", label: "Clé / jeton", type: "password", value: src.secret || "",
        help: "gardée sur ton PC, jamais montrée à l'IA", showIf: v => v.auth !== "none" },
      { key: "description", label: "À quoi il sert", type: "textarea", rows: 2, value: src.description || "",
        help: "l'IA lit cette description pour savoir quand l'utiliser" },
      { key: "headers", label: "En-têtes supplémentaires (JSON)", type: "code", rows: 3, group: "advanced",
        value: Object.keys(src.headers || {}).length ? JSON.stringify(src.headers, null, 2) : "", placeholder: '{"Accept": "application/json"}' },
      { key: "enabled", label: "Activé", type: "switch", value: item ? item.enabled !== false : true },
    ],
    onSave: async (v) => {
      const res = await call("POST", "/extensions/connectors", v);
      if (res.ok) await loadConnectors().then(updateStats);
      return res;
    },
  });
}

function renderConnectors() {
  const list = document.getElementById("connectors-list");
  if (!ext.connectors.length) return emptyState(list, "Aucun connecteur pour l'instant — choisis un modèle ci-dessus.");
  list.innerHTML = "";
  ext.connectors.forEach(c => {
    const badges = [badge(ext.authTypes[c.auth] ? (c.auth === "none" ? "sans clé" : c.auth) : c.auth)];
    if (c.auth !== "none") badges.push(c.secret ? badge("clé enregistrée", "ok") : badge("clé manquante", "warn"));
    let consoleOpen = false;
    const k = card({
      monoEl: extLogo(c, c.name), title: c.name, subtitle: c.base_url, badges,
      enabled: c.enabled !== false, disabled: c.enabled === false, description: c.description,
      onToggle: async (on) => {
        const r = await call("POST", `/extensions/connectors/${encodeURIComponent(c.name)}/toggle`, { enabled: on });
        toast(r.result, "success"); await loadConnectors(); updateStats();
      },
      actions: [
        btn("Console", "btn-secondary btn-sm", () => {
          consoleOpen = !consoleOpen;
          k.body.innerHTML = "";
          if (consoleOpen) k.body.appendChild(connectorConsole(c));
        }, "▶"),
        btn("Modifier", "btn-secondary btn-sm", () => editConnector(c), "✎"),
        btn("Supprimer", "btn-danger-ghost btn-sm", async () => {
          if (!confirm(`Supprimer le connecteur « ${c.name} » et sa clé ?`)) return;
          const r = await call("DELETE", `/extensions/connectors/${encodeURIComponent(c.name)}`);
          toast(r.result, "success"); await loadConnectors(); updateStats();
        }, "✕"),
      ],
    });
    list.appendChild(k);
  });
}

function connectorConsole(c) {
  const box = h("div", "api-console");
  const row = h("div", "api-console-row");
  const method = h("select");
  ["GET", "POST", "PUT", "PATCH", "DELETE"].forEach(m => { const o = h("option", "", m); o.value = m; method.appendChild(o); });
  const path = h("input");
  path.placeholder = "/chemin (ex : /user)";
  path.spellcheck = false;
  const body = h("textarea", "code-input");
  body.rows = 3;
  body.placeholder = '{"corps": "JSON optionnel"}';
  body.style.display = "none";
  method.addEventListener("change", () => { body.style.display = method.value === "GET" || method.value === "DELETE" ? "none" : ""; });
  const out = h("div");
  const send = btn("Envoyer", "btn-sm", () => withBusy(send, async () => {
    const r = await call("POST", `/extensions/connectors/${encodeURIComponent(c.name)}/test`,
      { method: method.value, path: path.value.trim(), body: body.value });
    out.innerHTML = "";
    out.appendChild(resultBox(r.result, r.ok));
  }));
  path.addEventListener("keydown", (e) => { if (e.key === "Enter") send.click(); });
  row.append(method, path, send);
  box.append(row, body, out);
  setTimeout(() => path.focus(), 30);
  return box;
}

// =================================================================================
// Serveurs MCP
// =================================================================================
async function loadMCP() {
  const data = await call("GET", "/extensions/mcp");
  ext.mcp = asArray(data.items);
  ext.mcpTemplates = asArray(data.templates);
  renderMCPTemplates();
  renderMCP();
}

function renderMCPTemplates() {
  const g = document.getElementById("mcp-templates");
  g.innerHTML = "";
  ext.mcpTemplates.forEach(t => {
    const tile = h("button", "ext-tile");
    tile.type = "button";
    tile.append(t.id === "custom" ? mono(t.title, t.id, "＋") : extLogo(t, t.title));
    const txt = h("div", "ext-tile-text");
    const title = h("strong", "", t.title);
    if (t.needs) title.appendChild(badge(t.needs, "need"));
    txt.append(title, h("span", "", t.description));
    tile.appendChild(txt);
    tile.addEventListener("click", () => editMCP(null, t));
    g.appendChild(tile);
  });
}

function envToText(env) { return Object.entries(env || {}).map(([k, v]) => `${k}=${v}`).join("\n"); }
function textToEnv(text) {
  const env = {};
  String(text).split("\n").forEach(line => {
    const i = line.indexOf("=");
    if (i > 0) env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  });
  return env;
}

function editMCP(item, template) {
  const src = item || template || {};
  const isNew = !item;
  const tplFields = (template && template.fields) || [];
  let name = src.name || "";
  if (isNew && ext.mcp.some(c => c.name === name)) name = `${name}-2`;
  const fields = [
    { key: "name", label: "Nom", value: name, readonly: !isNew, help: "les outils apparaîtront à l'IA sous ce nom" },
  ];
  tplFields.forEach((f, i) => {
    const value = f.env !== undefined ? (src.env || {})[f.env] || "" : (src.args || [])[f.arg_index] || "";
    fields.push({ key: `tpl_${i}`, label: f.label, type: f.secret ? "password" : "text", value });
  });
  const advanced = tplFields.length || (template && template.id !== "custom") ? "advanced" : undefined;
  fields.push(
    { key: "command", label: "Commande", value: src.command || "", placeholder: "npx, uvx, docker, python...", group: advanced },
    { key: "args", label: "Arguments", help: "un par ligne", type: "code", rows: 4, value: (src.args || []).join("\n"), group: advanced },
    { key: "env", label: "Variables d'environnement", help: "NOM=valeur, une par ligne (les valeurs existantes restent masquées)",
      type: "code", rows: 3, value: envToText(src.env), group: advanced },
    { key: "description", label: "Description", type: "textarea", rows: 2, value: src.description || (template ? template.description : "") },
    { key: "enabled", label: "Activé", type: "switch", value: item ? item.enabled !== false : true },
  );
  openModal({
    monoEl: mono(template ? template.title : src.name, template ? template.id : src.name, template && template.id === "custom" ? "＋" : null),
    title: isNew ? `Ajouter : ${template.title}` : `Modifier « ${src.name} »`,
    sub: template && template.needs ? `Nécessite ${template.needs} sur ce PC.` : "Serveur MCP local (stdio).",
    fields,
    saveLabel: "Enregistrer et tester",
    onSave: async (v) => {
      const args = v.args.split("\n").map(s => s.trim()).filter(Boolean);
      const env = textToEnv(v.env);
      tplFields.forEach((f, i) => {
        const val = v[`tpl_${i}`];
        if (f.env !== undefined) env[f.env] = val;
        else if (val) args[f.arg_index] = val;
      });
      const res = await call("POST", "/extensions/mcp", { name: v.name, command: v.command, args, env, description: v.description, enabled: v.enabled });
      if (!res.ok) return res;
      const saved = res.result.match(/« (.+) »/);
      if (v.enabled && saved) {
        modal.result.innerHTML = "";
        modal.result.appendChild(h("div", "hint", "Connexion au serveur... (le premier lancement peut télécharger le serveur)"));
        const t = await call("POST", `/extensions/mcp/${encodeURIComponent(saved[1])}/test`);
        await loadMCP(); updateStats();
        if (!t.ok) return { ok: false, result: `Enregistré, mais la connexion a échoué :\n${t.result}` };
        return { ok: true, result: t.result };
      }
      await loadMCP(); updateStats();
      return res;
    },
  });
}

document.getElementById("mcp-import-btn").addEventListener("click", () => {
  openModal({
    monoEl: mono("JSON", "json", "{ }"),
    title: "Importer des serveurs MCP",
    sub: "Colle la configuration donnée par la documentation d'un serveur (format Claude Desktop, Cursor ou VS Code).",
    fields: [{ key: "json", label: "Configuration", type: "code", rows: 12,
      placeholder: '{\n  "mcpServers": {\n    "mon-serveur": {\n      "command": "npx",\n      "args": ["-y", "paquet-du-serveur"],\n      "env": {"CLE": "..."}\n    }\n  }\n}' }],
    saveLabel: "Importer",
    onSave: async (v) => {
      let data;
      try { data = JSON.parse(v.json); } catch (e) { return { ok: false, result: `JSON invalide : ${e.message}` }; }
      const res = await call("POST", "/extensions/mcp/import", data);
      await loadMCP(); updateStats();
      return { ok: /^[1-9]/.test(res.result), result: res.result };
    },
  });
});

function renderMCP() {
  const list = document.getElementById("mcp-list");
  if (!ext.mcp.length) return emptyState(list, "Aucun serveur MCP — choisis-en un ci-dessus, ou importe une configuration JSON.");
  list.innerHTML = "";
  ext.mcp.forEach(m => {
    const state = m.enabled === false ? badge("désactivé") : m.running ? badge(`connecté · ${m.tools.length} outils`, "ok") : badge("démarre au premier usage");
    const k = card({
      monoEl: extLogo(m, m.name), title: m.name, subtitle: [m.command, ...(m.args || [])].join(" "),
      badges: [state], enabled: m.enabled !== false, disabled: m.enabled === false, description: m.description,
      onToggle: async (on) => {
        const r = await call("POST", `/extensions/mcp/${encodeURIComponent(m.name)}/toggle`, { enabled: on });
        toast(r.result, "success"); await loadMCP(); updateStats();
      },
      actions: [],
    });
    if (m.running && m.tools.length) k.body.appendChild(toolChips(m.tools.map(name => ({ name }))));
    const actions = h("div", "ext-actions");
    const test = btn("Tester", "btn-secondary btn-sm", () => withBusy(test, async () => {
      const r = await call("POST", `/extensions/mcp/${encodeURIComponent(m.name)}/test`);
      k.body.innerHTML = "";
      k.body.appendChild(resultBox(r.ok ? r.result : `${r.result}\n\nJournal du serveur : logs/mcp_${m.name}.log`, r.ok));
      if (r.ok && r.tools.length) k.body.appendChild(toolChips(r.tools));
      const fresh = await call("GET", "/extensions/mcp");
      ext.mcp = asArray(fresh.items); updateStats();
      const now = ext.mcp.find(x => x.name === m.name);
      const pill = k.querySelector(".ext-card-title .ext-badge");
      if (now && pill) {
        pill.textContent = now.running ? `connecté · ${now.tools.length} outils` : "arrêté";
        pill.className = `ext-badge ${now.running ? "ok" : "bad"}`;
      }
    }), "▶");
    test.disabled = m.enabled === false;
    actions.append(
      test,
      btn("Modifier", "btn-secondary btn-sm", () => editMCP(m), "✎"),
      btn("Supprimer", "btn-danger-ghost btn-sm", async () => {
        if (!confirm(`Supprimer le serveur MCP « ${m.name} » ?`)) return;
        const r = await call("DELETE", `/extensions/mcp/${encodeURIComponent(m.name)}`);
        toast(r.result, "success"); await loadMCP(); updateStats();
      }, "✕"),
    );
    k.appendChild(actions);
    list.appendChild(k);
  });
}

function toolChips(tools) {
  const wrap = h("div", "tool-chips");
  tools.forEach(t => {
    const chip = h("span", "tool-chip", t.name);
    if (t.description) chip.title = t.description;
    wrap.appendChild(chip);
  });
  return wrap;
}

// =================================================================================
// Skills
// =================================================================================
async function loadSkills() {
  ext.skills = asArray(await call("GET", "/extensions/skills"));
  renderSkills();
}

const SKILL_TEMPLATE = `# Titre de la méthode

1. Première étape, précise et vérifiable.
2. Deuxième étape (quels outils utiliser, dans quel ordre).
3. Comment vérifier que le résultat est bon avant de répondre.
`;

async function editSkill(item) {
  const isNew = !item;
  const full = item ? await call("GET", `/extensions/skills/${encodeURIComponent(item.folder || item.name)}`) : {};
  openModal({
    monoEl: mono("SK", item ? item.name : "nouveau", "✦"),
    title: isNew ? "Nouveau skill" : `Modifier « ${item.name} »`,
    sub: "Une méthode de travail en markdown. L'IA la charge quand la demande correspond à la description.",
    fields: [
      { key: "name", label: "Nom", value: full.name || "", placeholder: "ex : style-de-code", readonly: !isNew },
      { key: "description", label: "Quand l'utiliser", type: "textarea", rows: 2, value: full.description || "",
        placeholder: "Quand l'utilisateur demande...", help: "c'est ce que l'IA lit pour décider de charger le skill" },
      { key: "body", label: "Instructions", type: "code", rows: 14, value: full.body || SKILL_TEMPLATE },
      { key: "enabled", label: "Activé", type: "switch", value: item ? item.enabled !== false : true },
    ],
    onSave: async (v) => {
      const res = await call("POST", "/extensions/skills", v);
      if (res.ok) await loadSkills().then(updateStats);
      return res;
    },
  });
}
document.getElementById("skill-new-btn").addEventListener("click", () => editSkill(null));
document.getElementById("skill-builtins-btn")?.addEventListener("click", async (e) => {
  const b = e.currentTarget;
  b.disabled = true;
  const r = await call("POST", "/extensions/skills/install-builtins");
  toast(r.result, "success");
  b.disabled = false;
  await loadSkills(); updateStats();
});

function renderSkills() {
  const list = document.getElementById("skills-list");
  if (!ext.skills.length) return emptyState(list, "Aucun skill. Crée le premier avec « Nouveau skill ».");
  list.innerHTML = "";
  ext.skills.forEach(s => {
    const k = card({
      monoEl: extLogo({ name: s.folder || s.name }, s.name, "✦"), title: s.name, subtitle: `${s.size} caractères d'instructions`,
      enabled: s.enabled, disabled: !s.enabled, description: s.description,
      onToggle: async (on) => {
        const r = await call("POST", `/extensions/skills/${encodeURIComponent(s.folder || s.name)}/toggle`, { enabled: on });
        toast(r.result, "success"); await loadSkills(); updateStats();
      },
      actions: [
        btn("Modifier", "btn-secondary btn-sm", () => editSkill(s), "✎"),
        btn("Supprimer", "btn-danger-ghost btn-sm", async () => {
          if (!confirm(`Supprimer le skill « ${s.name} » ?`)) return;
          const r = await call("DELETE", `/extensions/skills/${encodeURIComponent(s.folder || s.name)}`);
          toast(r.result, "success"); await loadSkills(); updateStats();
        }, "✕"),
      ],
    });
    list.appendChild(k);
  });
}

// =================================================================================
// Plugins
// =================================================================================
document.getElementById("plugin-install").addEventListener("click", async (e) => {
  const input = document.getElementById("plugin-repo");
  const repo_url = input.value.trim();
  if (!repo_url) { input.focus(); return; }
  await withBusy(e.currentTarget, async () => {
    const data = await call("POST", "/plugins/install", { repo_url });
    if (/^NO_MANIFEST/.test(data.result || "") && window.GhTools) {
      // Pas un plugin tout fait : l'IA lit le projet et écrit l'outil (à vérifier puis ajouter)
      toast("Ce dépôt n'est pas un plugin tout fait : l'IA va en écrire un outil à partir du projet.", "info");
      const gi = document.getElementById("gh-input"); if (gi) { gi.value = repo_url; gi.scrollIntoView({ behavior: "smooth", block: "center" }); }
      window.GhTools.analyze(repo_url);
      input.value = "";
      return;
    }
    toast(data.result || data.error || "Terminé.", /chec|Erreur|invalide|existe|manquant|introuvable/.test(data.result || data.error || "") ? "error" : "success");
    input.value = "";
    await loadPlugins(); updateStats();
  });
});
document.getElementById("plugin-repo").addEventListener("keydown", (e) => {
  if (e.key === "Enter") document.getElementById("plugin-install").click();
});

const PLUGIN_TEMPLATE = `def run(texte: str = "bonjour", fois: int = 1):
    """Ce que renvoie cette fonction est donné à l'IA (texte ou données JSON)."""
    return " ".join([texte] * int(fois))
`;

async function editPlugin(p) {
  const isNew = !p;
  const code = p ? await call("GET", `/plugins/${encodeURIComponent(p.folder || p.name)}/code`) : PLUGIN_TEMPLATE;
  openModal({
    monoEl: mono("PY", p ? p.name : "nouveau"),
    title: isNew ? "Écrire un plugin" : `Code de « ${p.name} »`,
    sub: "Une fonction Python run(...) exécutée dans la sandbox. L'ancienne version est gardée en run.py.bak.",
    fields: [
      { key: "name", label: "Nom", value: p ? (p.folder || p.name) : "", readonly: !isNew, placeholder: "ex : meteo" },
      { key: "description", label: "Ce qu'il fait", type: "textarea", rows: 2, value: p ? p.description || "" : "",
        help: "l'IA lit cette description pour savoir quand l'utiliser" },
      { key: "parameters", label: "Paramètres", value: p ? p.parameters || "" : "texte: str, fois: int = 1", placeholder: "ville: str, jours: int = 3" },
      { key: "code", label: "Code (run.py)", type: "code", rows: 16, value: typeof code === "string" ? code : "" },
    ],
    onSave: async (v) => {
      const res = await call("POST", "/plugins/save", { ...v, new: isNew });
      if (res.ok) { await loadPlugins(); updateStats(); }
      return res;
    },
  });
}
document.getElementById("plugin-new-btn").addEventListener("click", () => editPlugin(null));

async function loadPlugins() {
  ext.plugins = asArray(await call("GET", "/plugins"));
  renderPlugins();
}

function renderPlugins() {
  const list = document.getElementById("plugins-list");
  if (!ext.plugins.length) return emptyState(list, "Aucun plugin installé.");
  list.innerHTML = "";
  ext.plugins.forEach(p => {
    const key = encodeURIComponent(p.folder || p.name);
    const badges = [];
    if (p.error) badges.push(badge("erreur", "bad"));
    else badges.push(badge(p.self_created ? "créé par l'IA" : "installé"));
    const k = card({
      monoEl: extLogo({ name: p.name }, p.name, "▣"), title: p.name,
      subtitle: p.parameters ? `paramètres : ${p.parameters}` : (p.folder && p.folder !== p.name ? `dossier : ${p.folder}` : ""),
      badges, enabled: p.enabled !== false, disabled: p.enabled === false || !!p.error,
      description: p.error ? p.error : p.description,
      onToggle: p.error ? null : async (on) => {
        const r = await call("POST", `/plugins/${key}/toggle`, { enabled: on });
        toast(r.result, "success"); await loadPlugins(); updateStats();
      },
    });
    let testOpen = false;
    const actions = h("div", "ext-actions");
    const testBtn = btn("Tester", "btn-secondary btn-sm", () => {
      testOpen = !testOpen;
      k.body.innerHTML = "";
      if (testOpen) k.body.appendChild(pluginTester(p, key));
    }, "▶");
    testBtn.disabled = p.enabled === false || !!p.error;
    actions.append(
      testBtn,
      btn("Code", "btn-secondary btn-sm", () => editPlugin(p), "✎"),
      btn("Supprimer", "btn-danger-ghost btn-sm", async () => {
        if (!confirm(`Supprimer le plugin « ${p.name} » et son dossier ?`)) return;
        const r = await call("DELETE", `/plugins/${key}`);
        toast(r.result, "success"); await loadPlugins(); updateStats();
      }, "✕"),
    );
    k.appendChild(actions);
    list.appendChild(k);
  });
}

function pluginTester(p, key) {
  const box = h("div", "api-console");
  const args = h("textarea", "code-input");
  args.rows = 3;
  args.spellcheck = false;
  args.value = "{}";
  args.placeholder = '{"argument": "valeur"}';
  const out = h("div");
  const run = btn("Lancer dans la sandbox", "btn-sm", () => withBusy(run, async () => {
    let parsed;
    try { parsed = args.value.trim() ? JSON.parse(args.value) : {}; } catch (e) {
      out.innerHTML = ""; out.appendChild(resultBox(`Arguments : JSON invalide (${e.message})`, false)); return;
    }
    const r = await call("POST", `/plugins/${key}/test`, { arguments: parsed });
    out.innerHTML = "";
    out.appendChild(resultBox(r.result, String(r.result).startsWith("✓")));
  }), "▶");
  box.append(h("label", "hint", "Arguments (JSON)"), args, h("div", "ext-actions", null), out);
  box.children[2].appendChild(run);
  return box;
}

// =================================================================================
// API locale (compatible OpenAI)
// =================================================================================
function apiBase() { return `${location.protocol}//${location.host}/v1`; }

function renderSnippets() {
  const key = document.getElementById("api-key").value.trim();
  const shownKey = key || "pas-de-cle";
  document.getElementById("api-base").textContent = apiBase();
  document.getElementById("snippet-py").textContent =
`from openai import OpenAI

client = OpenAI(base_url="${apiBase()}", api_key="${shownKey}")
reponse = client.chat.completions.create(
    model="agent-ia",
    messages=[{"role": "user", "content": "Liste les fichiers de ton workspace"}],
)
print(reponse.choices[0].message.content)`;
  document.getElementById("snippet-curl").textContent =
`curl ${apiBase()}/chat/completions \\
  -H "Content-Type: application/json" \\${key ? `\n  -H "Authorization: Bearer ${key}" \\` : ""}
  -d '{"model": "agent-ia", "messages": [{"role": "user", "content": "Bonjour"}]}'`;
}

async function loadApi() {
  const data = await call("GET", "/settings");
  const values = data.values || {};
  document.getElementById("api-enabled").checked = values["api.enabled"] !== false;
  document.getElementById("api-key").value = values["api.key"] || "";
  renderSnippets();
}

document.getElementById("api-key").addEventListener("input", renderSnippets);
document.getElementById("api-key-gen").addEventListener("click", () => {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  document.getElementById("api-key").value = "sk-local-" + Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  renderSnippets();
  document.getElementById("api-state").textContent = "Pense à enregistrer.";
});

document.getElementById("api-save").addEventListener("click", async (e) => {
  await withBusy(e.currentTarget, async () => {
    const r = await call("POST", "/settings", {
      "api.enabled": document.getElementById("api-enabled").checked,
      "api.key": document.getElementById("api-key").value.trim(),
    });
    toast(r.result, asArray(r.errors).length ? "error" : "success");
    document.getElementById("api-state").textContent = "";
  });
});

document.getElementById("api-test").addEventListener("click", async (e) => {
  await withBusy(e.currentTarget, async () => {
    const key = document.getElementById("api-key").value.trim();
    const res = await fetch("/v1/models", { headers: key ? { Authorization: `Bearer ${key}` } : {} });
    const data = await res.json().catch(() => ({}));
    const state = document.getElementById("api-state");
    if (res.ok && data.data) state.textContent = `✓ L'API répond (modèle : ${data.data[0].id}).`;
    else state.textContent = `✗ ${(data.error && data.error.message) || res.status}${res.status === 401 ? " — enregistre d'abord la nouvelle clé." : ""}`;
  });
});

document.querySelectorAll("[data-copy]").forEach(b => {
  b.addEventListener("click", async () => {
    const target = document.getElementById(b.dataset.copy);
    const text = target.value !== undefined && target.tagName === "INPUT" ? target.value : target.textContent;
    try {
      await navigator.clipboard.writeText(text);
      const old = b.textContent;
      b.textContent = "Copié ✓";
      setTimeout(() => { b.textContent = old; }, 1400);
    } catch (_) {
      toast("Copie impossible : sélectionne le texte à la main.", "error");
    }
  });
});
