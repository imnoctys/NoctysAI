// ===================================================================================
// Barre de saisie, version propre : une seule ligne, trois zones.
//   gauche : « + » (joindre un fichier, modèles de messages, commandes)
//   milieu : mode (Rapide/Auto/Ultra) · modèle · Réflexion · Plan
//   droite : jauge de mémoire · dictée · conversation vocale · envoyer
// Les boutons existants sont déplacés tels quels (leurs actions restent branchées). Les libellés se
// replient en icônes quand la place manque, sans jamais passer sur deux lignes.
// ===================================================================================
(function () {
  const bar = document.querySelector(".composer-bar");
  if (!bar || bar.classList.contains("cb-v2")) return;
  const $ = (s) => document.querySelector(s);
  function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  const svg = (p, s = 18) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;

  const left = el("div", "cb-zone cb-left"), mid = el("div", "cb-zone cb-mid"), right = el("div", "cb-zone cb-right");
  const attach = $("#attach-btn"), prompts = $("#prompts-btn"), mic = bar.querySelector(".mic-btn");
  const modes = $("#mode-switch"), model = bar.querySelector(".model-chip"), think = $("#think-ctl"), plan = $("#plan-btn");
  const gauge = bar.querySelector(".ctx-gauge"), voice = bar.querySelector(".voice-mode");
  const send = $("#send"), stop = $("#stop"), count = bar.querySelector(".composer-count"), fileInput = $("#attach-input");

  // ---------- « + » : un seul bouton pour joindre, réutiliser un message, ouvrir les commandes ----------
  const plus = el("button", "cb-icon cb-plus", svg('<path d="M12 5v14M5 12h14"/>', 19));
  plus.type = "button"; plus.title = "Ajouter : fichier, image, modèle de message, commande";
  plus.setAttribute("aria-haspopup", "menu"); plus.setAttribute("aria-expanded", "false");
  const menu = el("div", "cb-menu"); menu.setAttribute("role", "menu"); menu.hidden = true;
  const item = (icon, label, hint, fn) => {
    const b = el("button", "", `${svg(icon, 17)}<span><b></b><small></small></span>`);
    b.type = "button"; b.setAttribute("role", "menuitem");
    b.querySelector("b").textContent = label; b.querySelector("small").textContent = hint;
    b.addEventListener("click", () => { close(); fn(); });
    menu.appendChild(b);
  };
  item('<path d="M21 12.5l-8.5 8.5a5 5 0 0 1-7-7L14 5.5a3.3 3.3 0 0 1 4.7 4.7L10.2 18.7a1.7 1.7 0 0 1-2.4-2.4L15.5 8.6"/>',
    "Joindre des fichiers", "images, PDF, code… (ou glisse-les, ou colle une image)", () => (fileInput ? fileInput.click() : attach && attach.click()));
  item('<path d="M7 7h4v4H7zM13 7h4v4h-4M7 13h4v4"/><path d="M15 15h2v2"/>', "Modèles de messages", "tes messages enregistrés, réutilisables", () => prompts && prompts.click());
  item('<path d="M9 18l6-12"/>', "Commandes", "tape / pour la liste (nouveau, mode, thème…)", () => {
    const i = $("#input"); if (!i) return; if (!i.value.startsWith("/")) i.value = "/" + i.value; i.focus(); i.dispatchEvent(new Event("input"));
  });
  item('<path d="M4 6h16M4 12h10M4 18h7"/><path d="M18 15l3 3-3 3"/>', "Palette de commandes", "tout NoctysAI au clavier (Ctrl+K)", () => document.getElementById("palette-btn")?.click());
  function open() { menu.hidden = false; plus.setAttribute("aria-expanded", "true"); plus.classList.add("on"); menu.querySelector("button")?.focus(); }
  function close() { menu.hidden = true; plus.setAttribute("aria-expanded", "false"); plus.classList.remove("on"); }
  plus.addEventListener("click", (e) => { e.stopPropagation(); menu.hidden ? open() : close(); });
  document.addEventListener("mousedown", (e) => { if (!menu.hidden && !menu.contains(e.target) && !plus.contains(e.target)) close(); });
  menu.addEventListener("keydown", (e) => {
    const items = [...menu.querySelectorAll("button")], i = items.indexOf(document.activeElement);
    if (e.key === "Escape") { close(); plus.focus(); }
    if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  });
  left.append(plus, menu);
  [attach, prompts].forEach(b => { if (b) { b.hidden = true; b.tabIndex = -1; left.appendChild(b); } });   // gardés pour leurs actions

  // ---------- milieu ----------
  const sep = () => el("span", "cb-sep");
  if (modes) mid.appendChild(modes);
  if (model) { mid.appendChild(sep()); mid.appendChild(model); }
  if (think || plan) mid.appendChild(sep());
  if (think) mid.appendChild(think);
  if (plan) mid.appendChild(plan);

  // ---------- droite ----------
  if (count) right.appendChild(count);
  if (gauge) right.appendChild(gauge);
  if (mic) { mic.classList.add("cb-icon"); mic.title = "Dicter (clique, parle, reclique pour finir)"; right.appendChild(mic); }
  if (voice) {
    voice.classList.add("cb-icon");
    voice.querySelector("span")?.remove();
    voice.setAttribute("aria-label", "Conversation vocale mains libres");
    right.appendChild(voice);
  }
  if (send) right.appendChild(send);
  if (stop) right.appendChild(stop);

  bar.querySelector(".composer-spacer")?.remove();
  bar.querySelectorAll(":scope > *").forEach(n => { if (n.nodeType === 1 && n !== fileInput) left.appendChild(n); });
  if (fileInput) left.appendChild(fileInput);
  bar.append(left, mid, right);
  bar.classList.add("cb-v2");

  // Libellés repliés un cran après l'autre, tant que quelque chose dépasse : on mesure, car le nom du modèle et les boutons présents changent
  const LEVELS = ["cb-compact", "cb-tight", "cb-tiny", "cb-mini"];
  const fit = () => {
    bar.classList.remove(...LEVELS);
    for (const c of LEVELS) { if (mid.scrollWidth <= mid.clientWidth + 1 && bar.scrollWidth <= bar.clientWidth + 1) return; bar.classList.add(c); }
  };
  let raf = 0; const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fit); };
  const ro = new ResizeObserver(later); [bar, left, right, modes, model, think].forEach(x => x && ro.observe(x));
  fit();
})();
