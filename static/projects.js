// ===================================================================================
// Projets (espaces de travail) : des puces au-dessus des conversations pour filtrer par projet,
// créer et régler un projet (nom, emoji, consignes pour l'IA), ranger une conversation.
// Une nouvelle conversation est créée dans le projet actif ; l'IA reçoit ses consignes à chaque message.
// ===================================================================================
(function () {
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  async function api(method, url, body) {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return r.json();
  }
  const get = () => { try { return localStorage.getItem("activeProject") || null; } catch (_) { return null; } };
  const set = (v) => { try { v ? localStorage.setItem("activeProject", v) : localStorage.removeItem("activeProject"); } catch (_) {} };
  const EMOJIS = ["📁", "💼", "🚀", "🎮", "🧪", "📚", "🎨", "💻", "🏠", "🎵", "✍️", "📈", "🤖", "🌍", "🔧", "❤️"];
  let list = [];
  let active = get();

  const search = document.querySelector(".conv-search");
  const bar = el("div", "proj-bar");
  bar.setAttribute("role", "tablist");
  bar.setAttribute("aria-label", "Projets");
  if (search) search.before(bar);

  async function load() {
    try { list = (await api("GET", "/projects")).projects || []; } catch (_) { list = []; }
    if (active && !list.some(p => p.id === active)) { active = null; set(null); }
    render();
  }
  function render() {
    bar.innerHTML = "";
    const chip = (id, label, title) => {
      const b = el("button", "proj-chip" + ((active || null) === id ? " on" : ""));
      b.type = "button"; b.title = title; b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String((active || null) === id));
      b.innerHTML = label;
      b.addEventListener("click", () => { if (active === id && id) { edit(list.find(p => p.id === id)); return; } choose(id); });
      b.addEventListener("dblclick", () => id && edit(list.find(p => p.id === id)));
      return b;
    };
    bar.appendChild(chip(null, "Tout", "Toutes les conversations"));
    list.forEach(p => {
      const c = chip(p.id, "", `${p.name} — ${p.conversations} conversation(s). Re-clique pour régler le projet.`);
      c.append(el("span", "pe", p.emoji), el("span", "pn", p.name));
      if (p.color) c.style.setProperty("--pc", p.color);
      bar.appendChild(c);
    });
    const add = el("button", "proj-chip proj-add", "＋"); add.type = "button"; add.title = "Nouveau projet";
    add.addEventListener("click", () => edit(null));
    bar.appendChild(add);
    const cur = list.find(p => p.id === active);
    document.documentElement.dataset.project = cur ? cur.name : "";
    const btn = document.getElementById("new-conversation-btn");
    if (btn) btn.title = cur ? `Nouvelle conversation dans « ${cur.name} »` : "Nouvelle conversation";
  }
  function choose(id) {
    active = id; set(id);
    render();
    if (window.renderConvs) window.renderConvs();
  }

  // ---------- Créer / régler un projet ----------
  function edit(p) {
    document.querySelector(".proj-modal")?.remove();
    const m = el("div", "news-modal proj-modal");
    m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true");
    const box = el("form", "proj-box");
    box.innerHTML = `<h2>${p ? "Régler le projet" : "Nouveau projet"}</h2>
      <p class="hint">Un projet regroupe des conversations. L'IA reçoit ses consignes à chaque message, et range ses fichiers dans son dossier.</p>
      <div class="proj-row"><label class="proj-emoji-l">Emoji<select name="emoji"></select></label>
      <label class="proj-name-l">Nom<input name="pname" required maxlength="60" placeholder="Ex. : Mon jeu Godot"></label>
      <label>Couleur<input name="color" type="color" value="#8f7dff"></label></div>
      <label>Consignes pour l'IA dans ce projet<textarea name="instructions" rows="7" placeholder="Ex. : C'est un jeu 2D en Godot 4 (GDScript). Le code est dans projets/mon-jeu. Réponds avec du code complet et explique brièvement. Style : pixel art 16×16."></textarea></label>
      <p class="hint proj-folder"></p>
      <div class="ch-form-row">${p ? '<button type="button" class="btn-danger-ghost p-del">Supprimer le projet</button><span style="flex:1"></span>' : ""}<button type="button" class="btn-secondary p-cancel">Annuler</button><button type="submit">${p ? "Enregistrer" : "Créer le projet"}</button></div>`;
    m.appendChild(box);
    document.body.appendChild(m);
    const f = box.elements;
    EMOJIS.forEach(e => { const o = el("option", "", e); o.value = e; f.emoji.appendChild(o); });
    if (p) {
      if (!EMOJIS.includes(p.emoji)) { const o = el("option", "", p.emoji); o.value = p.emoji; f.emoji.prepend(o); }
      f.emoji.value = p.emoji; f.pname.value = p.name; f.instructions.value = p.instructions || ""; if (p.color) f.color.value = p.color;
      box.querySelector(".proj-folder").textContent = `Dossier : workspace/projets/${p.folder}/ · ${p.conversations} conversation(s)`;
    }
    const close = () => m.remove();
    box.querySelector(".p-cancel").addEventListener("click", close);
    m.addEventListener("mousedown", (e) => { if (e.target === m) close(); });
    m.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
    box.querySelector(".p-del")?.addEventListener("click", async () => {
      if (!confirm(`Supprimer le projet « ${p.name} » ? Ses conversations sont gardées (elles reviennent dans « Tout »).`)) return;
      await api("DELETE", "/projects/" + p.id);
      close(); if (active === p.id) choose(null); load();
    });
    box.addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = { name: f.pname.value, emoji: f.emoji.value, color: f.color.value, instructions: f.instructions.value };
      const r = p ? await api("POST", "/projects/" + p.id, body) : await api("POST", "/projects", body);
      if (!r.ok) { toast(r.result || "Impossible d'enregistrer.", "error"); return; }
      close();
      await load();
      if (!p && r.project) { choose(r.project.id); toast(`Projet « ${r.project.name} » créé. Les nouvelles conversations iront dedans.`, "success"); }
    });
    f.pname.focus();
  }

  // ---------- Ranger une conversation ----------
  function moveMenu(convId, anchor) {
    document.querySelector(".proj-move")?.remove();
    const menu = el("div", "proj-move");
    const cur = (window.__convProjects || {})[convId] || null;
    const item = (id, label) => {
      const b = el("button", id === cur ? "on" : "", label); b.type = "button";
      b.addEventListener("click", async () => {
        await api("POST", `/conversations/${encodeURIComponent(convId)}/meta`, { project: id });
        menu.remove();
        if (window.renderConvs) await window.renderConvs();
        load();
      });
      menu.appendChild(b);
    };
    menu.appendChild(el("div", "pm-t", "Ranger dans…"));
    item(null, "Aucun projet");
    list.forEach(p => item(p.id, `${p.emoji} ${p.name}`));
    if (!list.length) menu.appendChild(el("div", "pm-e", "Crée d'abord un projet avec ＋."));
    document.body.appendChild(menu);
    const r = anchor.getBoundingClientRect();
    menu.style.left = Math.min(window.innerWidth - 230, r.left) + "px";
    menu.style.top = Math.min(window.innerHeight - menu.offsetHeight - 8, r.bottom + 4) + "px";
    setTimeout(() => document.addEventListener("mousedown", function h(e) { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener("mousedown", h); } }), 0);
  }

  window.Projects = { active: () => active, load, choose, edit, moveMenu };
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Projets", icon: "＋", label: "Nouveau projet (espace de travail)", run: () => edit(null) },
    { group: "Projets", icon: "▣", label: "Voir toutes les conversations (quitter le projet)", run: () => choose(null) },
  ]);
  load();
  if (window.renderConvs) window.renderConvs();
})();
