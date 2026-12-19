// ===================================================================================
// Personnaliser le menu de gauche : masquer des entrées, les réordonner (glisser ou flèches), épingler des favoris
// en haut, menu compact (icônes seules) ou confortable. Clic droit sur le menu, ou Personnalisation → Menu.
// Gardé sur ce PC. Rien n'est supprimé : une entrée masquée reste dans Ctrl+K.
// ===================================================================================
(function () {
  const nav = document.querySelector(".nav-list");
  if (!nav) return;
  const KEY = "menuLayout";
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  let L = { hidden: [], fav: [], order: {}, density: "normal", labels: {} };
  try { Object.assign(L, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (_) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(L)); } catch (_) {} };
  const keyOf = (b) => b.dataset.tab || [...b.classList].find(c => c !== "rail-btn" && c !== "active" && !c.startsWith("s2-on")) || "";
  const labelOf = (b) => (b.querySelector(".rail-label") || b).textContent.trim();
  const items = () => [...document.querySelectorAll(".sidebar .rail-btn")].filter(b => keyOf(b) && b.closest(".nav-list, .sidebar"));
  let favBox = null;

  function apply() {
    document.documentElement.dataset.menu = L.density;
    // favoris tout en haut
    if (!favBox) {
      favBox = el("div", "nav-group nav-fav"); favBox.innerHTML = '<div class="nav-group-head nav-fav-head"><span class="ng-t">★ Favoris</span></div><div class="nav-group-items"></div>';
      nav.prepend(favBox);
    }
    const favItems = favBox.querySelector(".nav-group-items");
    // remettre les favoris d'avant dans leur groupe d'origine
    [...favItems.children].forEach(b => { const home = document.querySelector(`.nav-group-items[data-home="${b.dataset.home}"]`) || nav; home.appendChild(b); });
    nav.querySelectorAll(".nav-group:not(.nav-fav) .nav-group-items").forEach((g, gi) => { g.dataset.home = g.dataset.home || "g" + gi;
      [...g.querySelectorAll(":scope > .rail-btn")].forEach(b => { b.dataset.home = g.dataset.home; }); });
    // ordre dans chaque groupe
    nav.querySelectorAll(".nav-group:not(.nav-fav) .nav-group-items").forEach(g => {
      const ord = L.order[g.dataset.home];
      if (!ord) return;
      [...g.children].sort((a, b) => { const ia = ord.indexOf(keyOf(a)), ib = ord.indexOf(keyOf(b)); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib); }).forEach(b => g.appendChild(b));
    });
    L.fav.forEach(k => { const b = items().find(x => keyOf(x) === k); if (b) favItems.appendChild(b); });
    favBox.hidden = !L.fav.length;
    items().forEach(b => {
      const k = keyOf(b);
      b.hidden = L.hidden.includes(k) && !b.classList.contains("active");
      const lab = b.querySelector(".rail-label");
      if (lab) { if (!lab.dataset.orig) lab.dataset.orig = lab.textContent; lab.textContent = L.labels[k] || lab.dataset.orig; }
      if (!b.title || b.dataset.titleOrig === undefined) b.dataset.titleOrig = b.title || "";
      if (L.density === "compact") b.title = b.dataset.titleOrig || labelOf(b);
    });
    nav.querySelectorAll(".nav-group:not(.nav-fav)").forEach(g => { g.hidden = ![...g.querySelectorAll(".rail-btn")].some(b => !b.hidden); });
  }

  // ---------- éditeur ----------
  let root = null;
  function open() {
    if (!root) {
      root = el("div", "arena mc-modal");
      root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Personnaliser le menu");
      root.innerHTML = `<div class="ar-box mc-box"><header class="ar-head"><div><h2>Personnaliser le menu</h2><p>Masque ce que tu n'utilises pas, épingle tes favoris en haut, glisse pour réordonner, renomme. Rien n'est supprimé : tout reste dans Ctrl+K.</p></div><button type="button" class="ar-x" aria-label="Fermer">×</button></header><div class="mc-body"></div></div>`;
      document.body.appendChild(root);
      root.querySelector(".ar-x").addEventListener("click", () => root.classList.remove("visible"));
      root.addEventListener("mousedown", (e) => { if (e.target === root) root.classList.remove("visible"); });
      root.addEventListener("keydown", (e) => { if (e.key === "Escape") root.classList.remove("visible"); });
    }
    root.classList.add("visible");
    render();
  }
  function render() {
    const body = root.querySelector(".mc-body"); body.innerHTML = "";
    const dens = el("div", "mc-dens"); dens.appendChild(el("span", "", "Affichage du menu"));
    [["compact", "Icônes seules"], ["normal", "Normal"], ["large", "Confortable"]].forEach(([k, l]) => {
      const b = el("button", "tg-chip" + (L.density === k ? " on" : ""), l); b.type = "button";
      b.addEventListener("click", () => { L.density = k; save(); apply(); render(); }); dens.appendChild(b);
    });
    body.appendChild(dens);
    nav.querySelectorAll(".nav-group:not(.nav-fav)").forEach(g => {
      const title = (g.querySelector(".ng-t") || {}).textContent || "";
      const list = el("div", "mc-group"); list.appendChild(el("h4", "", title));
      const gi = g.querySelector(".nav-group-items"); const home = gi.dataset.home;
      const btns = [...document.querySelectorAll(`.sidebar .rail-btn[data-home="${home}"]`)];
      const ord = L.order[home] || btns.map(keyOf);
      btns.sort((a, b) => ord.indexOf(keyOf(a)) - ord.indexOf(keyOf(b))).forEach((b, i, arr) => {
        const k = keyOf(b);
        const row = el("div", "mc-row" + (L.hidden.includes(k) ? " off" : "")); row.draggable = true; row.dataset.k = k;
        const ic = el("span", "mc-ic"); ic.innerHTML = (b.querySelector(".rail-icon") || {}).innerHTML || "•";
        const name = el("input", "mc-name"); name.value = L.labels[k] || (b.querySelector(".rail-label") || {}).dataset?.orig || labelOf(b); name.setAttribute("aria-label", "Nom affiché");
        name.addEventListener("change", () => { const orig = (b.querySelector(".rail-label") || {}).dataset.orig; if (!name.value.trim() || name.value === orig) delete L.labels[k]; else L.labels[k] = name.value.trim().slice(0, 24); save(); apply(); });
        const fav = el("button", "mc-fav" + (L.fav.includes(k) ? " on" : ""), "★"); fav.type = "button"; fav.title = "Favori (en haut du menu)"; fav.setAttribute("aria-pressed", L.fav.includes(k));
        fav.addEventListener("click", () => { L.fav = L.fav.includes(k) ? L.fav.filter(x => x !== k) : L.fav.concat(k); save(); apply(); render(); });
        const vis = el("label", "switch mc-vis"); const ci = el("input"); ci.type = "checkbox"; ci.checked = !L.hidden.includes(k); ci.setAttribute("aria-label", "Afficher " + labelOf(b));
        ci.addEventListener("change", () => { L.hidden = ci.checked ? L.hidden.filter(x => x !== k) : L.hidden.concat(k); save(); apply(); row.classList.toggle("off", !ci.checked); });
        vis.append(ci, el("span"));
        const up = el("button", "btn-ghost-sm", "↑"); up.type = "button"; up.disabled = i === 0; up.setAttribute("aria-label", "Monter");
        const dn = el("button", "btn-ghost-sm", "↓"); dn.type = "button"; dn.disabled = i === arr.length - 1; dn.setAttribute("aria-label", "Descendre");
        const move = (to) => { const o = arr.map(keyOf); o.splice(to, 0, o.splice(i, 1)[0]); L.order[home] = o; save(); apply(); render(); };
        up.addEventListener("click", () => move(i - 1)); dn.addEventListener("click", () => move(i + 1));
        row.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/plain", k); row.classList.add("drag"); });
        row.addEventListener("dragend", () => row.classList.remove("drag"));
        row.addEventListener("dragover", (e) => { e.preventDefault(); row.classList.add("over"); });
        row.addEventListener("dragleave", () => row.classList.remove("over"));
        row.addEventListener("drop", (e) => { e.preventDefault(); const from = e.dataTransfer.getData("text/plain"); const fi = arr.map(keyOf).indexOf(from); if (fi >= 0 && fi !== i) { const o = arr.map(keyOf); o.splice(i, 0, o.splice(fi, 1)[0]); L.order[home] = o; save(); apply(); render(); } });
        row.append(el("span", "mc-grip", "⋮⋮"), ic, name, fav, up, dn, vis);
        list.appendChild(row);
      });
      body.appendChild(list);
    });
    const reset = el("button", "btn-ghost-sm mc-reset", "Remettre le menu d'origine"); reset.type = "button";
    reset.addEventListener("click", () => { L = { hidden: [], fav: [], order: {}, density: "normal", labels: {} }; save(); apply(); render(); });
    body.appendChild(reset);
  }

  document.querySelector(".sidebar")?.addEventListener("contextmenu", (e) => { if (e.target.closest(".nav-list")) { e.preventDefault(); open(); } });
  setTimeout(apply, 600);   // après l'ajout des entrées dynamiques (Assistants, Images, Double écran…)
  // un bouton discret en bas du menu (en plus du clic droit), pour le trouver sans le savoir
  const edit = el("button", "nav-edit"); edit.type = "button"; edit.title = "Masquer, réordonner, renommer, épingler les entrées du menu";
  edit.append(el("span", "nav-edit-ic", "✎"), el("span", "nav-edit-t", "Personnaliser le menu")); edit.addEventListener("click", open);
  setTimeout(() => nav.appendChild(edit), 1500);
  window.MenuCustom = { open, apply };
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([{ group: "Personnalisation", icon: "☰", label: "Personnaliser le menu de gauche", run: open }]);
})();
