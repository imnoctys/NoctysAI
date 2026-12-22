// ===================================================================================
// Barre de discussion : modes avec curseur glissant et fiches, modèle actif en un clic,
// commandes « / », états en direct (l'IA écrit, fichiers déposés), raccourcis visibles.
// S'appuie sur les éléments existants (#input, #mode-switch, #send, #stop) sans changer leur rôle.
// ===================================================================================
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const api = async (method, url, body) => (await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json();
  const composer = $(".composer"), input = $("#input"), sw = $("#mode-switch"), bar = $(".composer-bar");
  if (!composer || !input || !sw || !bar) return;

  // ---------------- modes : curseur glissant + fiche au survol ----------------
  const MODES = {
    rapide: { icon: '<path d="M13 3L5 13.5h6L10 21l8-10.5h-6z"/>', title: "Rapide", line: "Répond tout de suite, sans réfléchir avant.",
      best: "questions simples, reformulations, petites corrections", speed: "le plus rapide" },
    auto: { icon: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>', title: "Auto",
      line: "Réfléchit seulement quand la question le demande.", best: "l'usage de tous les jours", speed: "équilibré" },
    ultra: { icon: '<path d="M12 3l1.8 5.4L19 10l-5.2 1.6L12 17l-1.8-5.4L5 10l5.2-1.6z"/><path d="M18.5 16l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
      title: "Ultra", line: "Réfléchit, recoupe ses recherches, teste son code et se relit.",
      best: "code complexe, recherches sérieuses, décisions", speed: "plus lent, plus précis" },
  };
  const svg = (p) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  sw.querySelectorAll("button[data-mode]").forEach((b, i) => {
    const m = MODES[b.dataset.mode];
    if (!m) return;
    b.innerHTML = `${svg(m.icon)}<b>${m.title}</b>`;
    b.setAttribute("role", "radio");
    b.removeAttribute("title");
    b.setAttribute("aria-label", `${m.title} : ${m.line} (Alt+${i + 1})`);
  });
  const thumb = mk("i", "mode-thumb"); sw.prepend(thumb);
  function moveThumb() {
    const a = sw.querySelector("button.active");
    if (!a) return;
    thumb.style.width = a.offsetWidth + "px";
    thumb.style.transform = `translateX(${a.offsetLeft - 3}px)`;
    sw.querySelectorAll("button[data-mode]").forEach(b => b.setAttribute("aria-checked", String(b === a)));
    composer.dataset.mode = a.dataset.mode;
  }
  new MutationObserver(moveThumb).observe(sw, { attributes: true, subtree: true, attributeFilter: ["class"] });
  new ResizeObserver(moveThumb).observe(sw);
  setTimeout(moveThumb, 50);

  const card = mk("div", "mode-card"); card.setAttribute("role", "tooltip"); document.body.appendChild(card);
  let cardTimer = null;
  sw.addEventListener("mouseover", (e) => {
    const b = e.target.closest("button[data-mode]");
    if (!b) return;
    clearTimeout(cardTimer);
    cardTimer = setTimeout(() => {
      const m = MODES[b.dataset.mode], i = [...sw.querySelectorAll("button[data-mode]")].indexOf(b) + 1;
      card.innerHTML = "";
      const h = mk("div", "mc-head"); h.innerHTML = svg(m.icon); h.append(mk("strong", "", m.title), mk("kbd", "", "Alt " + i));
      const best = mk("p", "mc-row"); best.append(mk("span", "", "Idéal pour "), document.createTextNode(m.best));
      card.append(h, mk("p", "", m.line), best, mk("p", "mc-speed", m.speed));
      card.dataset.mode = b.dataset.mode;
      const r = b.getBoundingClientRect();
      card.style.left = Math.max(8, Math.min(innerWidth - 290, r.left + r.width / 2 - 140)) + "px";
      card.style.top = (r.top - 10) + "px";
      card.classList.add("show");
    }, 350);
  });
  sw.addEventListener("mouseleave", () => { clearTimeout(cardTimer); card.classList.remove("show"); });
  sw.addEventListener("click", () => { clearTimeout(cardTimer); card.classList.remove("show"); });

  // ---------------- modèle actif ----------------
  const chip = mk("button", "model-chip"); chip.type = "button"; chip.setAttribute("aria-haspopup", "true");
  chip.innerHTML = '<i class="mc-dot"></i><span>…</span>';
  sw.after(chip);
  const menu = mk("div", "model-menu"); menu.hidden = true; document.body.appendChild(menu);
  let status = null;
  // « huihui_ai/Qwen3.8-abliterated:27b-q3_K » → « Qwen 3.8 27B, 3 bits »
  const short = (n) => {
    if ((n || "").startsWith("api:")) {   // « api:zai:glm-4.7-flash » → « glm-4.7-flash · Z.ai »
      const rest = n.slice(4), i = rest.indexOf(":");
      const pid = rest.slice(0, i), mid = rest.slice(i + 1);
      return `${mid} · ${window.ApiModels ? window.ApiModels.providerName(pid) : pid}`;
    }
    let [base, tag = ""] = (n || "").split("/").pop().split(":");
    base = base.replace(/-?abliterated?/i, "").replace(/^qwen/i, "Qwen ").replace(/^gemma-?/i, "Gemma ").replace(/^gpt-oss/i, "gpt-oss").replace(/\s+/g, " ").trim();
    const size = (tag.match(/(\d+b)/i) || [])[1];
    const bits = /q3/i.test(tag) ? "3 bits" : /q4|qat/i.test(tag) ? "4 bits" : /q8/i.test(tag) ? "8 bits" : "";
    return [base + (size ? " " + size.toUpperCase() : ""), bits].filter(Boolean).join(", ");
  };
  async function refreshStatus() {
    try { status = await api("GET", "/status"); } catch (_) { return; }
    const name = status.active_model_name || "";
    const loaded = (status.loaded_models || []).some(m => m.name === name || m.name === name + ":latest");
    chip.querySelector("span").textContent = short(name) || "aucun modèle";
    chip.classList.toggle("loaded", loaded);
    chip.classList.toggle("off", !status.ollama && !name.startsWith("api:"));
    const st = status.last_stats;
    chip.title = (status.ollama ? (loaded ? "Modèle chargé dans la carte graphique" : "Se chargera au prochain message") : "Ollama est arrêté") +
      (st?.tokens_per_s ? ` · dernière réponse à ${st.tokens_per_s} mots-machine/s` : "") + "\nClic : changer de modèle";
  }
  // Menu des modèles : jugés selon la mémoire LIBRE en ce moment, avec logos, badges et le meilleur par usage
  const USE_ICON = { chat: "💬", code: "⌨", reasoning: "∑", vision: "◉", speed: "⚡" };
  const FIT = { gpu: ["Sur la carte", "ok"], mixte: ["En partie en RAM", "mid"], cpu: ["Processeur seul", "mid"], trop: ["Trop gros maintenant", "bad"] };
  const gb = (x) => (Math.round(x * 10) / 10).toLocaleString("fr-FR") + " Go";
  async function choose(name) {
    for (const role of ["general", "coder"]) await api("POST", "/models/role", { role, model_name: name });
    menu.hidden = true; chip.setAttribute("aria-expanded", "false");
    toast(`${short(name)} répond maintenant.`, "success"); refreshStatus();
  }
  function logo(name, size) {
    try { return window.Logo ? window.Logo.model(name, size) : mk("i", "mm-logo-fallback"); } catch (_) { return mk("i", "mm-logo-fallback"); }
  }
  function row(m, d) {
    const b = mk("button", "mm-row" + (m.active ? " on" : "") + (m.fit.level === "trop" ? " dim" : "")); b.type = "button";
    b.setAttribute("role", "menuitemradio"); b.setAttribute("aria-checked", String(!!m.active));
    b.dataset.search = (m.name + " " + short(m.name) + " " + (m.title || "")).toLowerCase();
    const sc = m.scores || {};
    const unc = !!m.uncensored || /abliterat|uncensored|noctysia|dolphin|hermes/i.test(m.name);
    Object.assign(b.dataset, { tps: m.tps || 0, speed: sc.speed || Math.max(5, 100 - (m.size_gb || 0) * 5), iq: Math.round(((sc.chat || 0) + (sc.code || 0) + (sc.reasoning || 0)) / 3) || Math.min(95, 30 + (m.size_gb || 0) * 4),
      size: m.size_gb || 0, unc: unc ? "1" : "", vision: (m.vision || sc.vision > 0) ? "1" : "", code: (sc.code || 0) >= 70 ? "1" : "", fitok: m.fit && m.fit.level === "gpu" ? "1" : "" });
    const ic = mk("span", "mm-ic"); ic.appendChild(logo(m.name, 30));
    const body = mk("span", "mm-body");
    const top = mk("span", "mm-top"); top.append(mk("strong", "", short(m.name)));
    if (m.uncensored) top.appendChild(mk("em", "mm-tag unc", "Non censuré"));
    if (m.vision) top.appendChild(mk("em", "mm-tag", "Images"));
    (m.best_for || []).slice(0, 2).forEach(u => top.appendChild(mk("em", "mm-tag best", "★ " + d.uses[u])));
    const meta = mk("span", "mm-meta", [m.params, m.quant, gb(m.size_gb), m.tps ? `${m.tps} mots/s mesurés` : "", m.loaded ? "chargé" : ""].filter(Boolean).join(" · "));
    body.append(top, meta);
    const [label, cls] = FIT[m.fit.level] || ["", "mid"];
    const fit = mk("span", "mm-fit " + cls, label); fit.title = m.fit.text;
    b.append(ic, body, fit);
    if (m.active) b.appendChild(mk("span", "mm-check", "✓"));
    b.addEventListener("click", () => {
      if (m.fit.level === "trop" && !confirm(`${short(m.name)} ne tient pas dans la mémoire libre actuelle (${m.fit.text}). Le choisir quand même ?`)) return;
      choose(m.name);
    });
    return b;
  }
  async function openMenu() {
    menu.innerHTML = "";
    menu.setAttribute("role", "menu");
    const head = mk("div", "mm-header");
    head.append(mk("b", "", "Modèle"), mk("span", "mm-mem", "Mesure de la mémoire…"));
    const rf = mk("button", "mm-refresh", "⟳"); rf.type = "button"; rf.title = "Remesurer la mémoire libre";
    head.appendChild(rf);
    const search = mk("input", "mm-search"); search.type = "search"; search.placeholder = "Rechercher un modèle…";
    search.setAttribute("aria-label", "Rechercher un modèle");
    const list = mk("div", "mm-list");
    // Trier et filtrer les modèles installés : rapidité, intelligence, taille ; sans filtre, images, code, tient sur la carte
    const tools = mk("div", "mm-tools");
    const sortSel = mk("select", "mm-sort"); sortSel.setAttribute("aria-label", "Trier les modèles");
    [["", "Tri : conseillé"], ["speed", "Les plus rapides"], ["iq", "Les plus intelligents"], ["size", "Les plus légers"]].forEach(([v, l]) => { const o = mk("option", "", l); o.value = v; sortSel.appendChild(o); });
    sortSel.value = localStorage.getItem("mmSort") || "";
    const FILTERS = [["unc", "Sans filtre"], ["fitok", "Tient sur la carte"], ["vision", "Images"], ["code", "Code"]];
    const active = new Set(JSON.parse(localStorage.getItem("mmFilters") || "[]"));
    tools.appendChild(sortSel);
    FILTERS.forEach(([k, l]) => {
      const c = mk("button", "mm-filter" + (active.has(k) ? " on" : ""), l); c.type = "button"; c.setAttribute("aria-pressed", String(active.has(k)));
      c.addEventListener("click", () => { active.has(k) ? active.delete(k) : active.add(k); c.classList.toggle("on"); c.setAttribute("aria-pressed", String(active.has(k)));
        localStorage.setItem("mmFilters", JSON.stringify([...active])); filter(); });
      tools.appendChild(c);
    });
    sortSel.addEventListener("change", () => { localStorage.setItem("mmSort", sortSel.value); filter(); });
    menu.append(head, search, tools, list);
    position(); menu.hidden = false; chip.setAttribute("aria-expanded", "true");
    setTimeout(() => search.focus(), 30);
    const paint = async (force) => {
      let d;
      try { d = await api("GET", "/models/smart" + (force ? "?refresh=1" : "")); } catch (_) { d = null; }
      list.innerHTML = "";
      if (!d) { list.appendChild(mk("p", "mm-empty", "Ollama ne répond pas. Les modèles par API restent disponibles.")); }
      const mc = d ? d.machine : null;
      if (mc) head.querySelector(".mm-mem").textContent = mc.vram_total
        ? `Libre : ${gb(mc.gpu_room)} sur la carte · ${gb(mc.ram_room)} de RAM`
        : `Libre : ${gb(mc.ram_room)} de RAM (pas de carte détectée)`;
      if (mc) head.querySelector(".mm-mem").title = `${mc.gpu || "Carte graphique"} : ${gb(mc.vram_free)} libres sur ${gb(mc.vram_total)} · RAM : ${gb(mc.ram_free)} libres sur ${gb(mc.ram_total)}.\nLa mémoire du modèle déjà chargé est comptée comme libre (il serait remplacé).`;
      if (d && d.models.length) {
        // Le meilleur par usage, d'un clic
        const picks = mk("div", "mm-picks");
        Object.keys(d.uses).forEach(u => {
          const name = d.best[u];
          if (!name) return;
          const c = mk("button", "mm-pick" + (d.active && name === d.active ? " on" : "")); c.type = "button";
          c.title = `Meilleur modèle installé pour « ${d.uses[u]} » avec la mémoire libre actuelle : ${short(name)}`;
          c.append(mk("span", "mm-pick-u", `${USE_ICON[u] || ""} ${d.uses[u]}`), mk("span", "mm-pick-n", short(name)));
          c.addEventListener("click", () => choose(name));
          picks.appendChild(c);
        });
        if (picks.children.length) list.append(mk("div", "mm-sec", "Le meilleur pour ta machine, maintenant"), picks);
        else list.appendChild(mk("p", "mm-empty", "Aucun modèle installé ne tient dans la mémoire libre en ce moment : ferme une application gourmande (jeu, montage vidéo), ou installe un modèle plus léger."));
        list.appendChild(mk("div", "mm-sec", "Installés sur ce PC"));
        const inst = mk("div", "mm-installed");
        d.models.forEach((m, i) => { const r = row(m, d); r.dataset.order = i; inst.appendChild(r); });
        list.appendChild(inst);
      } else if (d) list.appendChild(mk("p", "mm-empty", "Aucun modèle installé : ouvre l'onglet Modèles pour en installer un (« Choisir pour moi »)."));
      if (d && d.suggest) {
        const sg = mk("button", "mm-suggest"); sg.type = "button";
        sg.append(mk("b", "", `À installer : ${d.suggest.title} (${d.suggest.variant})`), mk("span", "", d.suggest.why));
        sg.addEventListener("click", () => { menu.hidden = true; document.querySelector('.rail-btn[data-tab="models"]')?.click(); });
        list.appendChild(sg);
      }
      const apiList = window.ApiModels ? window.ApiModels.pinned() : [];
      if (apiList.length) {
        list.appendChild(mk("div", "mm-sec", "En ligne (API)"));
        apiList.forEach(full => {
          const mid = full.split(":").slice(2).join(":");
          const m = { name: full, active: d && full === d.active, fit: { level: "gpu", text: "Calculé chez le fournisseur" },
            uncensored: window.ApiModels.isUncensored ? window.ApiModels.isUncensored(mid) : false, size_gb: 0 };
          const b = row(m, d || { uses: {} });
          const pid = full.split(":")[1];
          b.querySelector("strong").textContent = `${mid.split("/").pop().replace(/:free$/, "")} · ${window.ApiModels.providerName(pid)}`;
          b.querySelector("strong").title = mid;
          b.querySelector(".mm-meta").textContent = "par API : ce que tu écris part chez le fournisseur";
          b.querySelector(".mm-ic").replaceChildren(logo(mid, 30));
          const f = b.querySelector(".mm-fit"); f.textContent = "En ligne"; f.className = "mm-fit api";
          list.appendChild(b);
        });
      }
      const foot = mk("div", "mm-foot");
      const auto = mk("label", "mm-auto");
      const cb = mk("input"); cb.type = "checkbox"; cb.checked = !!(d && d.auto_pick);
      auto.append(cb, mk("span", "", "Choisir tout seul à chaque message"));
      auto.title = "Avant chaque message, prend le meilleur modèle installé pour la demande (code, images, raisonnement…) selon la mémoire libre";
      cb.addEventListener("change", async () => { await api("POST", "/settings", { "model.auto_pick": cb.checked }); toast(cb.checked ? "Choix automatique activé." : "Choix automatique désactivé.", "info"); });
      if (window.ModelPicker) {
        const all = mk("button", "mm-more mm-all", "Tous les modèles (PC + API)…"); all.type = "button";
        all.addEventListener("click", () => { const cur = d && d.active; menu.hidden = true; ModelPicker.open(chip, cur, (id) => choose(id)); });
        foot.appendChild(all);
      }
      const more = mk("button", "mm-more", "Gérer les modèles…"); more.type = "button";
      more.addEventListener("click", () => { menu.hidden = true; document.querySelector('.rail-btn[data-tab="models"]')?.click(); });
      foot.append(auto, more);
      list.appendChild(foot);
      filter();
    };
    const filter = () => {
      const q = search.value.trim().toLowerCase();
      list.querySelectorAll(".mm-row").forEach(r => {
        const okFilters = [...active].every(k => r.dataset[k] === "1" || (r.dataset[k] === undefined));
        r.hidden = (!!q && !r.dataset.search?.includes(q)) || !okFilters;
      });
      const inst = list.querySelector(".mm-installed");
      if (inst) {
        const key = sortSel.value;
        // Rapidité : ce qui a été mesuré sur ce PC passe avant les estimations
        const rows = [...inst.children].sort((a, b) => key === "speed" && (+a.dataset.tps || +b.dataset.tps) ? (+b.dataset.tps - +a.dataset.tps)
          : key === "size" ? (+a.dataset.size - +b.dataset.size) : key ? (+b.dataset[key] - +a.dataset[key]) : (+a.dataset.order - +b.dataset.order));
        rows.forEach(r => inst.appendChild(r));
      }
      const narrowed = !!q || active.size > 0 || !!sortSel.value;
      list.querySelectorAll(".mm-picks, .mm-suggest").forEach(x => { x.hidden = narrowed; });
    };
    search.addEventListener("input", filter);
    search.addEventListener("keydown", (e) => {
      const rows = [...list.querySelectorAll(".mm-row:not([hidden])")];
      if (e.key === "ArrowDown" && rows.length) { e.preventDefault(); rows[0].focus(); }
      if (e.key === "Enter" && rows.length === 1) rows[0].click();
      if (e.key === "Escape") { menu.hidden = true; chip.focus(); }
    });
    list.addEventListener("keydown", (e) => {
      const rows = [...list.querySelectorAll(".mm-row:not([hidden])")], i = rows.indexOf(document.activeElement);
      if (e.key === "ArrowDown") { e.preventDefault(); rows[Math.min(rows.length - 1, i + 1)]?.focus(); }
      if (e.key === "ArrowUp") { e.preventDefault(); i <= 0 ? search.focus() : rows[i - 1].focus(); }
      if (e.key === "Escape") { menu.hidden = true; chip.focus(); }
    });
    rf.addEventListener("click", () => paint(true));
    await paint(false);
    position();
  }
  function position() {
    const r = chip.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(innerWidth - 440, r.left - 40)) + "px";
    menu.style.bottom = (innerHeight - r.top + 10) + "px";
  }
  chip.setAttribute("aria-expanded", "false");
  chip.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!menu.hidden) { menu.hidden = true; chip.setAttribute("aria-expanded", "false"); return; }
    openMenu();
  });
  document.addEventListener("click", (e) => { if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true; });
  refreshStatus();
  setInterval(() => { if (!document.hidden && $("#panel-chat")?.classList.contains("active")) refreshStatus(); }, 20000);

  // ---------------- commandes « / » ----------------
  const CMDS = [
    { c: "python", d: "Programme Python complet, avec ses tests", t: "Écris un programme Python complet, propre et testé (pytest), qui ", mode: "ultra" },
    { c: "corrige", d: "Trouver et corriger un bug", t: "Ce code plante. Trouve la vraie cause, corrige-la et prouve que ça marche :\n\n" },
    { c: "recherche", d: "Recherche approfondie et recoupée", t: "Fais une recherche approfondie et recoupée sur : ", mode: "ultra" },
    { c: "explique", d: "Explication simple avec un exemple", t: "Explique-moi simplement, avec un exemple concret : " },
    { c: "resume", d: "Résumé en points clés", t: "Résume en 10 points clés, puis liste les actions à faire : " },
    { c: "tache", d: "Lancer une tâche de fond", t: "Lance une tâche de fond (sans limite si besoin) pour : " },
    { c: "web", d: "L'IA fait une tâche sur un site (tu la vois en direct)", t: "Avec web_do, dans le navigateur : " },
    { c: "vm", d: "Agir dans le bureau virtuel", t: "Dans ta machine virtuelle, " },
    { c: "theme", d: "Créer un thème pour l'interface", t: "Crée-moi un thème pour l'interface et applique-le : " },
    { c: "traduis", d: "Traduire un texte", t: "Traduis en anglais, en gardant le ton : " },
    { c: "outil", d: "Trouver une extension (MCP, skill, plugin)", t: "Cherche dans le marketplace une extension pour : " },
    { c: "securite", d: "Bilan de sécurité de mes comptes", t: "Fais le bilan de sécurité de mes comptes et dis-moi quoi corriger en premier." },
    { c: "marketplace", d: "Ouvrir le marketplace", run: () => { document.querySelector('.rail-btn[data-tab="extensions"]')?.click(); document.querySelector('.ext-tab[data-ext="market"]')?.click(); } },
    { c: "fichier", d: "Joindre un fichier ou une image", run: () => $("#attach-btn")?.click() },
    { c: "modeles", d: "Ouvrir l'onglet Modèles", run: () => document.querySelector('.rail-btn[data-tab="models"]')?.click() },
    { c: "nouveau", d: "Nouvelle conversation", run: () => $("#new-conversation-btn")?.click() },
  ];
  const slash = mk("div", "slash-menu"); slash.hidden = true; slash.setAttribute("role", "listbox");
  composer.appendChild(slash);
  let sel = 0, matches = [];
  function updateSlash() {
    const m = /^\/([\wéèàç]*)$/i.exec(input.value);
    if (!m) { slash.hidden = true; return; }
    const q = m[1].normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    matches = CMDS.filter(x => x.c.startsWith(q) || x.d.toLowerCase().includes(q));
    if (!matches.length) { slash.hidden = true; return; }
    sel = Math.min(sel, matches.length - 1);
    slash.innerHTML = "";
    matches.forEach((x, i) => {
      const r = mk("button", "slash-item" + (i === sel ? " on" : "")); r.type = "button"; r.setAttribute("role", "option");
      r.append(mk("b", "", "/" + x.c), mk("span", "", x.d));
      if (x.mode) r.appendChild(mk("em", "", MODES[x.mode].title));
      r.addEventListener("mousedown", (e) => { e.preventDefault(); pick(i); });
      slash.appendChild(r);
    });
    slash.hidden = false;
  }
  function pick(i) {
    const x = matches[i];
    slash.hidden = true;
    if (!x) return;
    if (x.run) { input.value = ""; x.run(); return; }
    input.value = x.t;
    if (x.mode) sw.querySelector(`button[data-mode="${x.mode}"]`)?.click();
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus(); input.setSelectionRange(input.value.length, input.value.length);
  }
  input.addEventListener("input", () => { sel = 0; updateSlash(); updateCount(); });
  input.addEventListener("keydown", (e) => {
    if (slash.hidden) return;
    if (e.key === "ArrowDown") { e.preventDefault(); sel = (sel + 1) % matches.length; updateSlash(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = (sel - 1 + matches.length) % matches.length; updateSlash(); }
    else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); e.stopImmediatePropagation(); pick(sel); }
    else if (e.key === "Escape") { e.preventDefault(); slash.hidden = true; }
  }, true);
  input.addEventListener("blur", () => setTimeout(() => { slash.hidden = true; }, 120));

  // ---------------- compteur, aide, états ----------------
  const count = mk("span", "composer-count"); count.setAttribute("aria-live", "polite");
  $("#send")?.before(count);
  function updateCount() {
    const n = input.value.length;
    count.textContent = n > 400 ? `${n.toLocaleString("fr-FR")} caractères` : "";
    composer.classList.toggle("has-text", n > 0);
  }
  const hints = mk("div", "composer-hints");
  hints.innerHTML = "<span><kbd>Entrée</kbd> envoyer</span><span><kbd>Maj</kbd>+<kbd>Entrée</kbd> à la ligne</span><span><kbd>/</kbd> commandes</span><span><kbd>Alt</kbd>+<kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> modes</span>";
  composer.after(hints);
  const stop = $("#stop");
  if (stop) new MutationObserver(() => composer.classList.toggle("busy", stop.style.display !== "none")).observe(stop, { attributes: true, attributeFilter: ["style"] });
  const chatPanel = $("#panel-chat");
  if (chatPanel) {
    let depth = 0;
    chatPanel.addEventListener("dragenter", (e) => { if (e.dataTransfer?.types?.includes("Files")) { depth++; composer.classList.add("dropping"); } });
    chatPanel.addEventListener("dragleave", () => { depth = Math.max(0, depth - 1); if (!depth) composer.classList.remove("dropping"); });
    chatPanel.addEventListener("drop", () => { depth = 0; composer.classList.remove("dropping"); });
  }
  updateCount();
})();
