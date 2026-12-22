// ===================================================================================
// Interface V2 : dock, page « Tout », menu du haut, accueil, apparence. La V1 reste disponible, intacte.
// Rien n'est dupliqué : les boutons d'origine sont déplacés (puis rendus à la V1) ou actionnés à distance.
//   <html data-ui="v2" data-v2tone="dark|light"> est posé avant l'affichage par un petit script dans index.html.
// ===================================================================================
(function () {
  const root = document.documentElement, $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; if (t === "button") e.type = "button"; return e; };
  const get = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (_) { return d; } };
  const put = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
  const ico = (p, s = 20) => `<svg class="ico" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const on = () => root.dataset.ui === "v2";

  // Icônes au trait pour les entrées qui n'avaient qu'un émoji
  const I = {
    today: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/>',
    library: '<path d="M5 4h4v16H5zM9 4h4v16H9z"/><path d="M14 5.2l3.8-1 3.8 14.8-3.8 1z"/>',
    companion: '<circle cx="12" cy="7.5" r="3.6"/><path d="M5 20.5c.6-4.2 3.3-6.5 7-6.5s6.4 2.3 7 6.5"/>',
    discord: '<path d="M4 6.5h16v9.5H13l-4.5 4v-4H4z"/><path d="M9 11.2h.01M15 11.2h.01"/>',
    telegram: '<path d="M21 4L3 11.2l5.6 2.1L18 7l-6.8 7.8L17 19.5z"/><path d="M8.6 13.3V19l2.9-3"/>',
    aistore: '<path d="M4 9.5l1.4-5h13.2l1.4 5"/><path d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0M5.5 12.5V20h13v-7.5"/>',
    safety: '<path d="M12 3l7.5 3v5.5c0 4.6-3.1 7.9-7.5 9.5-4.4-1.6-7.5-4.9-7.5-9.5V6z"/><path d="M9 12l2.2 2.2L15.2 10"/>',
    "vs-rail": '<rect x="3" y="5.5" width="13" height="13" rx="2.2"/><path d="M16 10.5l5-3v9l-5-3"/>',
    all: '<circle cx="6" cy="6" r="1.7"/><circle cx="12" cy="6" r="1.7"/><circle cx="18" cy="6" r="1.7"/><circle cx="6" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18" cy="12" r="1.7"/><circle cx="6" cy="18" r="1.7"/><circle cx="12" cy="18" r="1.7"/><circle cx="18" cy="18" r="1.7"/>',
    more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>', panel: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15"/>',
    pin: '<path d="M9 4h6l-.8 6 3.3 3.5h-11L9.8 10z"/><path d="M12 13.5V20"/>', look: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/>',
  };
  const keyOf = (b) => b.dataset.tab || [...b.classList].find(c => !/^(rail-btn|active|s2-on.*)$/.test(c)) || "";
  const labelOf = (b) => (b.querySelector(".rail-label") || b).textContent.trim();
  const iconOf = (b, s = 20) => { const k = keyOf(b); if (I[k]) return ico(I[k], s); const v = b.querySelector(".rail-icon svg"); return v ? ico(v.innerHTML, s) : ico('<circle cx="12" cy="12" r="7"/>', s); };
  const entries = () => $$(".sidebar .nav-list .rail-btn").filter(b => keyOf(b) && b.dataset.off !== "1" || b.classList.contains("active"));
  const DESC = { chat: "Parler à ton IA", today: "Ta journée, tes recettes et routines", tasks: "Confier un objectif, l'IA le mène seule", library: "Tes documents, retrouvés à la bonne page",
    files: "Les fichiers de l'IA et leur historique", memory: "Ce que l'IA retient de toi", companion: "Ton personnage 3D et sa vie", extensions: "Connecteurs, skills et plugins", accounts: "Les comptes que tu lui confies",
    vm: "L'ordinateur Linux de l'IA", discord: "Un bot sur tes serveurs", telegram: "Ton IA dans ta poche", control: "Allumer, éteindre, vérifier", aistore: "Des milliers de modèles à installer", models: "Les cerveaux de ton IA",
    system: "RAM, processeur, carte graphique", safety: "Sauvegardes, coffre et journal", code: "Couleurs, fonds et matière", "vs-rail": "Une vidéo sous-titrée à partir d'images" };
  const descOf = (b) => { const d = DESC[keyOf(b)] || (b.title || "").replace(/^[^:]*:\s*/, "").split(/[.(]/)[0].slice(0, 60).trim(); return d.charAt(0).toUpperCase() + d.slice(1); };

  // ---------- Le chat du logo, en vrai dessin : il regarde la souris et montre l'état de l'IA ----------
  const CAT = {"head": "M472.8 109.8L471.5 109.8L362.5 165L350.2 159.2L337 154L321 149L309.5 146.2L282.5 142.2L270.8 141.5L251.2 141.5L225.5 144L201 149L181.8 155L169 160L154.2 166.8L38.2 114.2L36 113.8L35.8 114.8L43.2 135.8L55 165.5L84 228.5L84 230.2L57.2 278.5L56.8 281L65.2 294.2L80 314.2L94.2 331.2L111.5 349.5L111.2 350.5L87.5 350.2L66.2 352L39 357L36.5 358.2L66.8 355.8L89.5 355.8L105.8 357L122 359.5L127.5 363.8L128.2 365.2L103 373.2L84.5 380.2L75.2 384.5L79 384L104.8 377L135.5 371L153 383.8L170 394.8L194.8 407.8L209.2 413.8L221 417.5L233.5 420.5L249.5 422.5L263 422.5L277 420.8L294.5 416.5L311 410.5L330.5 401.2L343.8 393.8L359.2 383.8L376.2 371.2L381.5 371.8L403.2 376L436.8 384.5L433.8 382.8L417.5 376.2L402.8 371L385.5 366L384.5 364.8L391.2 359.2L417.5 356L446 355.8L476 358.2L473.2 357L460.5 354.2L446 352L425 350.2L402.2 350.5L401.5 349.8L420 330.5L436.8 309.8L449.5 291L457 276.8L456.8 274.8L428.8 228L428.8 226.2L437.8 206.5L454.5 166.8L463.8 140.2Z", "eye": "M414.2 280.5L413 287.2L408 299.8L402.8 309.5L392.8 322.5L390.2 325L382.8 330L372.8 335L365.2 337.8L351.5 340.8L334 341.5L322.8 340.8L314.5 339.2L314.5 338L327.5 324L338 315L348.5 307.8L381.5 291.2L395.2 285L411 279.8L413 279.5Z", "cross": "M116 268L118 266.8L119.5 266.8L124.8 269.8L159 299.5L166.2 294.5L190.2 275.5L191.8 275.8L194.2 278.2L198.2 286L198 287.8L170 308L169.2 309.5L199.5 341.5L200 343.2L199.2 344.5L196.8 346.8L194.5 347.5L192.5 347.5L189 346L170 329.8L157.2 317.8L155.2 318.2L131.2 334.5L128.5 334L125.5 331.2L125 329.2L147.5 309.5L147.8 308.2L133 292.5L119.5 276.8L115.5 271L115.2 269.5Z", "nose": "M237 374L238.8 372L244 369.2L249 367.8L256.2 367L262.8 367.8L268.5 369.5L274.2 372.8L275.2 374.8L272.2 378L265.2 382.8L258.5 386.2L255.8 386.8L250.8 384.8L244.2 380.8L238 376Z", "slit": "M346 278L350 308.8L356.8 330.2L357.5 330.5L362.5 321.2L366.5 311L370 299.5L374 278Z"};
  let n = 0;
  function cat(cls) {
    const id = "v2eye" + (++n), w = el("span", "v2-cat " + (cls || ""));
    w.innerHTML = `<svg viewBox="30 100 452 332" aria-hidden="true"><defs><clipPath id="${id}"><path d="${CAT.eye}"/></clipPath></defs><path class="c-h" d="${CAT.head}"/><path class="c-d" d="${CAT.cross}"/><path class="c-d" d="${CAT.nose}"/><g class="c-lid"><path class="c-d" d="${CAT.eye}"/><g clip-path="url(#${id})"><path class="c-h c-slit" d="${CAT.slit}"/></g></g></svg>`;
    return w;
  }
  let raf = 0;
  addEventListener("pointermove", (e) => {
    if (raf || !on()) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      $$(".v2-cat").forEach(c => { const r = c.getBoundingClientRect(); if (!r.width) return; const x = Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / 420)), y = Math.max(-1, Math.min(1, (e.clientY - r.top - r.height / 2) / 360)); $(".c-slit", c).setAttribute("transform", `translate(${(x * 20 - 2).toFixed(1)} ${(y * 5).toFixed(1)})`); });
    });
  }, { passive: true });

  // ---------- Dock ----------
  const dock = el("nav", "v2-dock"); dock.setAttribute("aria-label", "Navigation principale");
  const home = el("button", "v2-home"); home.title = "Nouvelle conversation (Alt+N)"; home.setAttribute("aria-label", "Nouvelle conversation"); home.appendChild(cat());
  home.addEventListener("click", () => { $("#new-conversation-btn").click(); $('.rail-btn[data-tab="chat"]').click(); });
  const pinsBox = el("div", "v2-pins"), foot = el("div", "v2-foot");
  let pins; try { pins = JSON.parse(get("v2Pins", "null")); } catch (_) {} if (!Array.isArray(pins)) pins = ["chat", "today", "tasks", "files", "memory"];
  const dockBtn = (key, label, icon, run, title) => { const b = el("button", "v2-d"); b.dataset.k = key; b.innerHTML = icon; b.appendChild(el("span", "", label)); b.title = title || label; b.addEventListener("click", run); return b; };
  function drawDock() {
    const all = entries(); pinsBox.replaceChildren();
    pins.map(k => all.find(b => keyOf(b) === k)).filter(Boolean).forEach(b => { const d = dockBtn(keyOf(b), labelOf(b), iconOf(b), () => b.click(), descOf(b)); const g = b.querySelector(".rail-badge"); if (g && g.textContent) d.appendChild(el("i", "v2-badge", g.textContent)); pinsBox.appendChild(d); });
    const allB = dockBtn("all", "Tout", ico(I.all), () => launcher(true), "Toutes les pages (Ctrl+Espace)"); allB.setAttribute("aria-haspopup", "dialog"); pinsBox.appendChild(allB);
    mark();
  }
  function mark() {
    const a = $(".rail-btn.active"), k = a ? keyOf(a) : "chat"; root.dataset.tab = k; let hit = false;
    $$(".v2-d").forEach(d => { const c = d.dataset.k === k; d.classList.toggle("on", c); if (c) { d.setAttribute("aria-current", "page"); hit = true; } else d.removeAttribute("aria-current"); });
    $('.v2-d[data-k="all"]')?.classList.toggle("on", !hit); if (k === "settings") setTimeout(toc, 60);
  }

  // ---------- Page « Tout » ----------
  let L = null, lastFocus = null;
  function launcher(show) {
    if (!show) { if (L) { L.remove(); L = null; $('.v2-d[data-k="all"]')?.setAttribute("aria-expanded", "false"); lastFocus && lastFocus.focus?.(); } return; }
    if (L) return launcher(false);
    lastFocus = document.activeElement; L = el("div", "v2-all"); L.setAttribute("role", "dialog"); L.setAttribute("aria-modal", "true"); L.setAttribute("aria-label", "Toutes les pages");
    const box = el("div", "v2-all-box"), q = el("input", "v2-all-q"); q.type = "text"; q.placeholder = "Où veux-tu aller ?"; q.setAttribute("aria-label", "Chercher une page"); q.autocomplete = "off";
    const body = el("div", "v2-all-body"), foot2 = el("footer", "v2-all-foot"); foot2.append(el("span", "", "Épingle une page pour la garder dans la barre de gauche.")); const ed = el("button", "v2-text", "Masquer ou renommer des pages"); ed.addEventListener("click", () => { launcher(false); window.MenuCustom && MenuCustom.open(); }); foot2.appendChild(ed);
    box.append(q, body, foot2); L.appendChild(box); document.body.appendChild(L);
    const draw = () => {
      body.replaceChildren(); const f = q.value.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); let any = false;
      const groups = $$(".sidebar .nav-list > .nav-group:not(.nav-fav)").map(g => [$(".ng-t", g)?.textContent || "", $$(".rail-btn", g)]); const loose = entries().filter(b => !b.closest(".nav-group") || b.closest(".nav-fav")); if (loose.length) groups[1] ? groups[1][1].push(...loose) : groups.push(["", loose]);
      groups.forEach(([t, list]) => {
        const l = list.filter(b => (!b.hidden || f) && b.dataset.off !== "1" && (!f || norm(labelOf(b) + " " + descOf(b)).includes(f))); if (!l.length) return; any = true;
        const s = el("section"); s.appendChild(el("h2", "", t)); const g = el("div", "v2-all-grid");
        l.forEach(b => { const k = keyOf(b), c = el("div", "v2-app"), go = el("button", "v2-go"); go.innerHTML = iconOf(b, 22); const tx = el("span"); tx.append(el("b", "", labelOf(b)), el("small", "", descOf(b))); go.appendChild(tx); go.addEventListener("click", () => { launcher(false); b.click(); });
          const p = el("button", "v2-pin" + (pins.includes(k) ? " on" : "")); p.innerHTML = ico(I.pin, 16); const lab = () => { const o = pins.includes(k); p.title = o ? "Retirer de la barre" : "Épingler dans la barre"; p.setAttribute("aria-label", p.title + " : " + labelOf(b)); p.setAttribute("aria-pressed", String(o)); p.classList.toggle("on", o); }; lab();
          p.addEventListener("click", () => { if (pins.includes(k)) pins = pins.filter(x => x !== k); else { if (pins.length >= 8) { window.toast && toast("La barre est pleine : retire d'abord une page.", "info"); return; } pins.push(k); } put("v2Pins", JSON.stringify(pins)); lab(); drawDock(); });
          c.append(go, p); g.appendChild(c); });
        s.appendChild(g); body.appendChild(s);
      });
      if (!any) body.appendChild(el("p", "v2-none", "Aucune page ne correspond. Ctrl+K cherche aussi dans les commandes et tes conversations."));
    };
    draw(); q.addEventListener("input", draw); q.focus();
    L.addEventListener("mousedown", (e) => { if (e.target === L) launcher(false); });
    L.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.stopPropagation(); launcher(false); return; } if (e.key === "Enter" && e.target === q) { e.preventDefault(); $(".v2-go", body)?.click(); return; }
      const go = $$(".v2-go", body), i = go.indexOf(document.activeElement); const step = { ArrowDown: 3, ArrowUp: -3, ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (step && (i >= 0 || e.key === "ArrowDown")) { e.preventDefault(); const j = i < 0 ? 0 : i + step; if (j < 0) q.focus(); else go[Math.min(go.length - 1, j)]?.focus(); }
      if (e.key === "Tab") { const f = $$("button, input", L), a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
    });
  }

  // ---------- Haut de page : un seul menu, avec des mots ----------
  const more = el("button", "icon-btn v2-more"); more.innerHTML = ico(I.more); more.title = "Plus"; more.setAttribute("aria-label", "Plus d'actions"); more.setAttribute("aria-haspopup", "menu"); more.setAttribute("aria-expanded", "false");
  const menu = el("div", "v2-menu"); menu.hidden = true;
  const side = el("button", "icon-btn v2-side"); side.innerHTML = ico(I.panel, 19); side.title = "Afficher ou cacher les conversations (Ctrl+B)"; side.setAttribute("aria-label", side.title); const phone = matchMedia("(max-width: 720px)");
  side.addEventListener("click", (e) => { if (phone.matches) { e.stopPropagation(); root.classList.toggle("v2-drawer"); } else $("#sidebar-toggle").click(); });
  document.addEventListener("click", (e) => { if (root.classList.contains("v2-drawer") && (!e.target.closest(".sidebar") || e.target.closest(".conv-item, .new-chat"))) root.classList.remove("v2-drawer"); });
  const MOVES = [[".rm-bell:not(.s2-btn)", "Rappels"], ["#activity-toggle", "Activité de l'IA"], [".vd-toggle", "Écran de la machine virtuelle"], [".s2-btn", "Deuxième écran"], [".av-toggle", "Personnage 3D"], [".sp-top-btn", "Musique"], [".off-toggle", "Hors connexion"], ["#export-conversation-btn", "Exporter la conversation"], ["#delete-conversation-btn", "Supprimer la conversation"], ["#help-btn", "Aide"], ["#power-btn", "Arrêter l'IA"]];
  const TOOLS = [[".team-btn", "Équipe de modèles"], [".pcc-btn", "Contrôle de mon PC"], [".wake-mode", "Réveil à la voix"], ["#plan-btn", "Proposer un plan d'abord"], [".voice-mode", "Conversation vocale"]];
  const homes = [];
  function move(node, to, label) { if (!node || homes.some(h => h.node === node)) return; const m = document.createComment("v2"); node.before(m); const l = el("span", "v2-lab", label); node.appendChild(l); to.appendChild(node); homes.push({ node, m, l }); }
  function closeMenu() { menu.hidden = true; more.setAttribute("aria-expanded", "false"); }
  more.addEventListener("click", (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; more.setAttribute("aria-expanded", String(!menu.hidden)); if (!menu.hidden) menu.querySelector("button")?.focus(); });
  document.addEventListener("mousedown", (e) => { if (!menu.hidden && !menu.contains(e.target) && !more.contains(e.target)) closeMenu(); });
  menu.addEventListener("click", () => setTimeout(closeMenu, 0));
  menu.addEventListener("keydown", (e) => { const l = $$("button", menu).filter(b => b.offsetParent), i = l.indexOf(document.activeElement); if (e.key === "Escape") { closeMenu(); more.focus(); } if (e.key === "ArrowDown") { e.preventDefault(); l[(i + 1) % l.length].focus(); } if (e.key === "ArrowUp") { e.preventDefault(); l[(i - 1 + l.length) % l.length].focus(); } });
  const looks = el("button", "v2-item"); looks.innerHTML = ico(I.look, 18); looks.appendChild(el("span", "v2-lab", "Apparence")); looks.addEventListener("click", () => appearance());
  const sepTools = el("div", "v2-tools");

  function build() {
    if (!dock.isConnected) { dock.append(home, pinsBox, foot); $("#app").prepend(dock); }
    foot.replaceChildren(); const up = $(".up-chip"), st = $('.rail-btn[data-tab="settings"]');
    foot.append(dockBtn("settings", "Réglages", ico(st?.querySelector(".rail-icon svg")?.innerHTML || I.look), () => st.click()));
    if (up) { const b = el("button", "v2-me"); b.title = "Mon profil"; b.setAttribute("aria-label", "Mon profil"); b.appendChild(up.querySelector(".up-face").cloneNode(true)); b.addEventListener("click", () => up.click()); foot.appendChild(b); }
    const hr = $(".header-right"); if (!more.isConnected) { hr.append(more, menu); menu.appendChild(looks); $(".page-title").prepend(side); }
    MOVES.forEach(([s, l]) => move($(s), menu, l));
    const cm = $(".cb-menu"); if (cm) { if (!sepTools.isConnected) cm.appendChild(sepTools); TOOLS.forEach(([s, l]) => move($(".composer-bar " + s), sepTools, l)); }
    drawDock(); hero();
    if (!get("v2Act")) { put("v2Act", "1"); if (!$("#app").classList.contains("activity-closed")) $("#activity-toggle").click(); }      // panneau d'activité fermé au premier passage : menu ⋯ ou Ctrl+J
  }
  function unbuild() { homes.splice(0).reverse().forEach(({ node, m, l }) => { l.remove(); m.replaceWith(node); }); [dock, more, menu, side, sepTools].forEach(x => x.remove()); launcher(false); $$(".v2-hero").forEach(x => x.remove()); $(".v2-toc")?.remove(); }

  // ---------- Accueil ----------
  function hero() { const e = $(".chat-empty"); if (e && !$(".v2-hero", e)) { const c = cat("v2-hero"); e.prepend(c); } }
  new MutationObserver(() => on() && hero()).observe($("#chat"), { childList: true });

  // ---------- Réglages : sommaire ----------
  function toc() {
    const p = $("#panel-settings"), inner = $(".panel-inner", p); if (!on() || !inner) return; $(".v2-toc", p)?.remove();
    const t = el("nav", "v2-toc"); t.setAttribute("aria-label", "Sections des réglages"); const hs = $$("h2", inner).filter(h => h.offsetParent && h.textContent.trim());
    hs.forEach(h => { const b = el("button", "", h.childNodes[0].textContent.trim().slice(0, 34) || h.textContent.trim().slice(0, 34)); b.addEventListener("click", () => { h.scrollIntoView({ behavior: "smooth", block: "start" }); }); b._h = h; t.appendChild(b); });
    p.prepend(t); const sc = p.scrollHeight > p.clientHeight ? p : inner;
    const spy = () => { const top = sc.getBoundingClientRect().top + 90; let cur = null; $$("button", t).forEach(b => { if (b._h.getBoundingClientRect().top <= top) cur = b; }); $$("button", t).forEach(b => b.classList.toggle("on", b === (cur || t.firstChild))); };
    p.onscroll = inner.onscroll = spy; spy();
  }

  // Émojis placés devant un libellé (« 🎵 Musique ») : enveloppés pour que la V2 les cache. Le texte lui-même ne change pas.
  const EMO = /^\s*(?:[\p{Extended_Pictographic}\u2190-\u21ff\u2300-\u23ff\u25a0-\u27bf\u2b00-\u2bff]\ufe0f?(?:\u200d\p{Extended_Pictographic}\ufe0f?)*)\s+(?=\S)/u;
  function deEmoji() {
    if (!on()) return; const w = document.createTreeWalker($("main"), NodeFilter.SHOW_TEXT, { acceptNode: (n) => EMO.test(n.data) && !n.parentElement.closest("#panel-chat, .v2-emo, pre, textarea, script, .xterm, [contenteditable]") && n.parentElement.closest("button, h1, h2, h3, h4, a, summary, .cp-chip, [class*=chip], [class*=pill], [class*=tab]") ? 1 : 3 }); const l = []; while (w.nextNode()) l.push(w.currentNode);
    l.forEach(n => { if (n.previousSibling) return; const m = n.data.match(EMO)[0], e = el("span", "v2-emo", m); n.data = n.data.slice(m.length); n.before(e); });
  }
  new MutationObserver(() => { if (!deEmoji.t) deEmoji.t = setTimeout(() => { deEmoji.t = 0; deEmoji(); }, 120); }).observe($("main"), { childList: true, subtree: true });

  // ---------- Apparence : version, clair ou sombre, couleur ----------
  const ACC = [["violet", "Violet", "#8f79ff", "#5b3fd9"], ["bleu", "Bleu", "#5aa2ff", "#1b62d1"], ["vert", "Vert", "#4cc38a", "#0b7a4b"], ["rose", "Rose", "#ff7eb6", "#c22a73"], ["ambre", "Ambre", "#f5b544", "#8f5a00"], ["neutre", "Neutre", "#f5f5f7", "#0c0c0e"]];
  const media = matchMedia("(prefers-color-scheme: light)");
  function applyLook() {
    const t = get("v2Tone", "dark"), tone = t === "auto" ? (media.matches ? "light" : "dark") : t; root.dataset.v2tone = tone; root.dataset.v2acc = get("v2Acc", "violet");
    if (on()) { if (root.getAttribute("data-tone") !== tone) { if (root.dataset.v1tone == null) root.dataset.v1tone = root.getAttribute("data-tone") || "dark"; root.setAttribute("data-tone", tone); } $('meta[name="theme-color"]')?.setAttribute("content", "#000000"); }
    root.classList.toggle("v2-nophoto", /^(none)?$/.test(root.style.getPropertyValue("--user-photo").trim()));
    $$("[data-look]").forEach(b => { const [k, v] = b.dataset.look.split(":"); const cur = { ui: root.dataset.ui, tone: t, acc: root.dataset.v2acc }[k]; b.classList.toggle("on", cur === v); b.setAttribute("aria-pressed", String(cur === v)); });
    $$(".v2-only").forEach(x => { x.hidden = !on(); });
  }
  media.addEventListener("change", applyLook);
  new MutationObserver(() => { if (on()) applyLook(); }).observe(root, { attributes: true, attributeFilter: ["data-tone"] });
  let bgWas = null;
  function setUi(v, say) {
    v = v === "v1" ? "v1" : "v2"; const change = root.dataset.ui !== v; root.dataset.ui = v; put("uiMode", v);
    if (v === "v2") { build(); bg(true); } else { unbuild(); bg(false); root.setAttribute("data-tone", root.dataset.v1tone || "dark"); delete root.dataset.v1tone; }
    applyLook(); mark(); dispatchEvent(new Event("resize")); if (change && say && window.toast) toast(v === "v2" ? "Interface V2" : "Interface V1 : ton thème et ton fond sont de retour.", "success");
  }
  // Le fond animé ne se voit pas en V2 : on l'arrête (il use la carte graphique), sans toucher à ton choix
  function bg(stop) { if (!window.setBackground) return; const K = "bgFx"; const keep = Object.fromEntries(Object.keys(localStorage).filter(k => /^bg/.test(k)).map(k => [k, localStorage.getItem(k)])); if (stop) { if (root.dataset.bg && root.dataset.bg !== "aucun") { bgWas = root.dataset.bg; setBackground("aucun"); } } else if (bgWas) { setBackground(bgWas); bgWas = null; } Object.entries(keep).forEach(([k, v]) => put(k, v)); }

  const opt = (look, label, inner) => { const b = el("button", "v2-opt"); b.dataset.look = look; if (inner) b.innerHTML = inner; b.appendChild(el("span", "", label)); b.addEventListener("click", () => { const [k, v] = look.split(":"); if (k === "ui") setUi(v, true); else { put(k === "tone" ? "v2Tone" : "v2Acc", v); applyLook(); } }); return b; };
  const mini = (v) => `<svg viewBox="0 0 150 92" class="v2-mini" aria-hidden="true">${v === "v1"
    ? '<defs><linearGradient id="mg"><stop stop-color="#8f79ff"/><stop offset="1" stop-color="#5cb8ff"/></linearGradient></defs><rect width="150" height="92" rx="6" fill="#0a0a10"/><rect width="34" height="92" rx="6" fill="#13131a"/><rect x="5" y="12" width="24" height="7" rx="3" fill="url(#mg)"/><path d="M6 27h20M6 34h16M6 41h21M6 48h15M6 55h19M6 62h17M6 69h20" stroke="#3a3a48" stroke-width="2.5"/><path d="M80 6h64" stroke="#2c2c38" stroke-width="5" stroke-dasharray="5 4"/><circle cx="92" cy="30" r="8" fill="#23233a"/><rect x="62" y="46" width="28" height="12" rx="3" fill="#181822"/><rect x="94" y="46" width="28" height="12" rx="3" fill="#181822"/><rect x="46" y="72" width="92" height="13" rx="5" fill="#181822" stroke="#3b3560"/>'
    : '<rect width="150" height="92" rx="6" fill="#1e1e22"/><rect width="15" height="92" rx="6" fill="#000"/><path d="M4 8l2 1.5h3L11 8v5l-3.5 3L4 13z" fill="#fff"/><path d="M5 28h5M5 37h5M5 46h5" stroke="#777" stroke-width="2.5"/><rect x="15" width="33" height="92" fill="#17171a"/><path d="M20 14h20M20 22h16M20 30h22" stroke="#3a3a42" stroke-width="2.5"/><path d="M62 30h46" stroke="#f5f5f7" stroke-width="5"/><rect x="62" y="42" width="72" height="17" rx="4" fill="#2a2a30"/><circle cx="127" cy="50.5" r="4" fill="#fff"/><path d="M62 68h40M62 75h52" stroke="#4a4a54" stroke-width="2"/>'}</svg>`;
  function card() {
    const c = el("div", "v2-look"), a = el("div", "v2-look-ui"); a.append(opt("ui:v1", "V1, l'interface d'origine", mini("v1")), opt("ui:v2", "V2, la nouvelle interface", mini("v2")));
    const only = el("div", "v2-only"), t = el("div", "v2-seg"); t.append(opt("tone:dark", "Sombre"), opt("tone:light", "Clair"), opt("tone:auto", "Comme Windows"));
    const cs = el("div", "v2-acc"); ACC.forEach(([k, l, d, li]) => { const b = opt("acc:" + k, l, `<i style="background:linear-gradient(90deg,${d} 50%,${li} 50%)"></i>`); b.title = l; cs.appendChild(b); });
    only.append(el("h4", "", "Luminosité"), t, el("h4", "", "Couleur"), cs, el("p", "hint", "Les thèmes et fonds animés de la page Personnalisation s'appliquent à la V1. Ils sont gardés pour quand tu y reviens.")); c.append(a, only); return c;
  }
  let pop = null;
  function appearance() {
    if (pop) { pop.remove(); pop = null; return; } pop = el("div", "v2-pop"); pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", "Apparence"); const h = el("header"); h.append(el("h3", "", "Apparence")); const x = el("button", "v2-x", "×"); x.setAttribute("aria-label", "Fermer"); x.addEventListener("click", appearance); h.appendChild(x); pop.append(h, card()); document.body.appendChild(pop); applyLook(); x.focus();
    const out = (e) => { if (pop && !pop.contains(e.target) && !e.target.closest(".v2-look")) { document.removeEventListener("mousedown", out); appearance(); } }; setTimeout(() => document.addEventListener("mousedown", out), 0); pop.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); appearance(); } });
  }

  // ---------- Branchements ----------
  function cards() {
    const s = $("#panel-settings .panel-inner"); if (s && !$(".v2-look", s)) { const h = el("h2", "", "Version de l'interface"); s.prepend(h, card()); }
    const c = $("#panel-code .panel-inner"); if (c && !$(".v2-look", c)) c.prepend(card());
  }
  $(".nav-list") && new MutationObserver((ms) => { if (!on()) return; if (ms.some(m => m.type === "childList" && m.target.closest && m.target.closest(".rail-btn, .nav-list"))) { clearTimeout(drawDock.t); drawDock.t = setTimeout(drawDock, 80); } else mark(); }).observe($("#sidebar"), { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "hidden"] });
  const bm = $("#brand-mark"); const state = () => { dock.dataset.state = bm.dataset.state || "idle"; root.dataset.agent = bm.dataset.state || "idle"; home.title = "Nouvelle conversation (Alt+N). " + ($("#brand-status")?.textContent || ""); }; if (bm) { new MutationObserver(state).observe(bm, { attributes: true }); state(); }
  $("#theme-btn")?.addEventListener("click", (e) => { if (on()) { e.stopImmediatePropagation(); e.preventDefault(); appearance(); } }, true);
  document.addEventListener("keydown", (e) => { if (e.ctrlKey && !e.altKey && !e.shiftKey && e.code === "Space" && on()) { e.preventDefault(); launcher(true); } if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "u") { e.preventDefault(); setUi(on() ? "v1" : "v2", true); } });
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Apparence", icon: "◐", label: "Passer de la V1 à la V2 (ou l'inverse)", keys: "Ctrl Maj U", run: () => setUi(on() ? "v1" : "v2", true) },
    { group: "Apparence", icon: "☀", label: "Interface V2 claire", run: () => { put("v2Tone", "light"); setUi("v2"); } }, { group: "Apparence", icon: "☾", label: "Interface V2 sombre", run: () => { put("v2Tone", "dark"); setUi("v2"); } }]);
  window.UiMode = { set: setUi, get: () => root.dataset.ui, appearance, launcher };
  setUi(root.dataset.ui); setTimeout(() => { cards(); applyLook(); }, 300);
  [800, 1800, 3500].forEach(t => setTimeout(() => { cards(); applyLook(); if (on()) { build(); bg(true); } }, t));      // boutons ajoutés après coup par les autres modules
})();
