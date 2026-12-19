// ===================================================================================
// Gestionnaire de comptes : recherche, tags, codes 2FA en direct, copie, accès de l'IA, journal.
// Réutilise les briques de l'onglet Extensions (openModal, mono, call...).
// ===================================================================================
(() => {
  const PRESETS = [
    { service: "GitHub", label: "GitHub", url: "https://github.com/login", logo: "si:github", hint: "code, dépôts", tags: "dev" },
    { service: "Google", label: "Google", url: "https://accounts.google.com/", logo: "si:google", hint: "Gmail, Drive, AI Studio", domains: "google.com, aistudio.google.com", tags: "perso" },
    { service: "Groq", label: "Groq", url: "https://console.groq.com/login", logo: "lobe:groq", hint: "clés API gratuites", tags: "api" },
    { service: "OpenRouter", label: "OpenRouter", url: "https://openrouter.ai/", logo: "lobe:openrouter", hint: "modèles gratuits", tags: "api" },
    { service: "Hugging Face", label: "Hugging Face", url: "https://huggingface.co/login", logo: "si:huggingface", hint: "modèles, Spaces", tags: "api, dev" },
    { service: "Discord", label: "Discord", url: "https://discord.com/login", logo: "si:discord", hint: "messages, serveurs", tags: "perso" },
  ];
  const $ = (s, r = document) => r.querySelector(s);
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  let accounts = [], activeTag = "", totpTimer = null, audit = { issues: [], score: 100, counts: {} }, auditOpen = false;
  const LEVEL = { haut: "Important", moyen: "À voir", info: "Conseil" };

  async function load() {
    const [list, au] = await Promise.all([call("GET", "/accounts"), call("GET", "/accounts/audit").catch(() => null)]);
    accounts = asArray(list);
    if (au && au.issues) audit = au;
    render();
  }

  // Confie une action à l'IA : elle passe par le chat, l'utilisateur voit tout ce qu'elle fait
  function askAgent(text) {
    const chatBtn = document.querySelector('.rail-btn[data-tab="chat"]');
    if (chatBtn) chatBtn.click();
    input.value = text;
    input.dispatchEvent(new Event("input"));
    send();
  }

  function renderAudit() {
    const box = $("#acc-audit");
    box.innerHTML = "";
    if (!accounts.length) return;
    const s = audit.score;
    const tone = s >= 85 ? "good" : s >= 60 ? "mid" : "bad";
    const head = mk("div", `aa-head ${tone}`);
    const ring = mk("div", "aa-ring");
    ring.style.setProperty("--p", `${s}%`);
    ring.appendChild(mk("b", "", String(s)));
    const txt = mk("div", "aa-text");
    const hi = audit.counts.haut || 0, mid = audit.counts.moyen || 0;
    txt.appendChild(mk("strong", "", hi ? `${hi} point${hi > 1 ? "s" : ""} important${hi > 1 ? "s" : ""} à corriger`
      : mid ? `${mid} point${mid > 1 ? "s" : ""} à vérifier` : "Tes comptes sont bien protégés"));
    txt.appendChild(mk("span", "", "Bilan de sécurité calculé sur ton PC : mots de passe faibles ou réutilisés, 2FA, sites manquants."));
    head.append(ring, txt);
    const actions = mk("div", "aa-actions");
    if (hi + mid) {
      const fix = mk("button", "btn-secondary btn-sm", "Faire corriger par l'IA");
      fix.type = "button";
      fix.addEventListener("click", () => askAgent("Fais le bilan de sécurité de mes comptes (account_audit) et propose-moi un plan pour corriger les points importants. Pour chaque mot de passe à changer, demande-moi avant de commencer."));
      actions.appendChild(fix);
    }
    if (audit.issues.length) {
      const more = mk("button", "btn-ghost-sm", auditOpen ? "Masquer le détail" : `Voir le détail (${audit.issues.length})`);
      more.type = "button";
      more.addEventListener("click", () => { auditOpen = !auditOpen; renderAudit(); });
      actions.appendChild(more);
    }
    head.appendChild(actions);
    box.appendChild(head);
    if (auditOpen) {
      const list = mk("div", "aa-list");
      audit.issues.forEach(i => {
        const r = mk("button", `aa-item lvl-${i.level}`);
        r.type = "button";
        r.append(mk("span", "aa-lvl", LEVEL[i.level] || i.level), mk("strong", "", i.name), mk("span", "aa-msg", i.text));
        r.addEventListener("click", () => {
          const a = accounts.find(x => x.id === i.id);
          if (a) editAccount(a);
        });
        list.appendChild(r);
      });
      box.appendChild(list);
    }
  }

  const host = (url) => { if (!url) return ""; try { return new URL(/^https?:/.test(url) ? url : "https://" + url).hostname.replace(/^www\./, ""); } catch (_) { return ""; } };
  const ago = (t) => {
    if (!t) return "jamais";
    const s = Date.now() / 1000 - t;
    return s < 3600 ? `il y a ${Math.max(1, Math.round(s / 60))} min` : s < 86400 ? `il y a ${Math.round(s / 3600)} h` : new Date(t * 1000).toLocaleDateString("fr-FR");
  };
  async function copy(text, button, label) {
    try {
      await navigator.clipboard.writeText(text);
      const old = button.innerHTML;
      button.textContent = "Copié ✓";
      setTimeout(() => { button.innerHTML = old; }, 1300);
    } catch (_) { toast("Copie impossible.", "error"); }
  }

  // ---- sélection multiple : agir sur plusieurs comptes d'un coup
  let bulk = false; const sel = new Set();
  function bulkBar(list) {
    let bar = $("#acc-bulk");
    if (!bulk) { if (bar) bar.remove(); return; }
    if (!bar) { bar = mk("div", "acc-bulk"); bar.id = "acc-bulk"; bar.setAttribute("role", "toolbar"); bar.setAttribute("aria-label", "Actions sur la sélection"); $("#panel-accounts").appendChild(bar); }
    bar.innerHTML = "";
    const n = sel.size;
    bar.appendChild(mk("b", "", n ? `${n} compte${n > 1 ? "s" : ""} sélectionné${n > 1 ? "s" : ""}` : "Coche des comptes"));
    const b = (t, fn, cls, dis) => { const x = mk("button", cls || "btn-ghost-sm", t); x.type = "button"; x.disabled = !!dis; x.addEventListener("click", fn); bar.appendChild(x); };
    const ids = () => [...sel];
    const run = async (fn, msg) => { for (const id of ids()) { try { await fn(id); } catch (_) {} } toast(msg, "success"); sel.clear(); load(); };
    b(n === list.length ? "Tout désélectionner" : "Tout sélectionner", () => { if (sel.size === list.length) sel.clear(); else list.forEach(a => sel.add(a.id)); render(); });
    b("Autoriser l'IA", () => run(id => call("POST", `/accounts/${id}/ai`, { allowed: true }), "L'IA peut utiliser ces comptes."), "", !n);
    b("Interdire à l'IA", () => run(id => call("POST", `/accounts/${id}/ai`, { allowed: false }), "L'IA ne peut plus utiliser ces comptes."), "", !n);
    b("＋ Étiquette", async () => { const t = (prompt("Étiquette à ajouter (ex. perso, travail) :") || "").trim(); if (!t) return;
      run(id => { const a = accounts.find(x => x.id === id); return call("POST", "/accounts", { id, tags: [...new Set([...(a.tags || []), t])] }); }, `Étiquette « ${t} » ajoutée.`); }, "", !n);
    b("Archiver", () => run(id => call("POST", "/accounts", { id, status: "archivé" }), "Comptes archivés."), "", !n);
    b("Supprimer", () => { if (!confirm(`Retirer ${n} compte(s) du gestionnaire ? (les comptes sur les sites ne sont pas supprimés)`)) return; run(id => call("DELETE", `/accounts/${id}`), "Comptes retirés."); }, "btn-danger-ghost btn-sm", !n);
    b("Terminé", () => { bulk = false; sel.clear(); render(); }, "btn-sm");
  }
  function history(a) {
    const name = a.label || a.service || "Compte";
    const m = mk("div", "arena acc-hist visible"); m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true"); m.setAttribute("aria-label", "Historique de " + name);
    const box = mk("div", "ar-box acc-hist-box");
    const head = mk("header", "ar-head"); const t = mk("div"); t.append(mk("h2", "", "Historique · " + name), mk("p", "", "Chaque utilisation par l'IA (jamais le mot de passe lui-même)."));
    const x = mk("button", "ar-x", "×"); x.type = "button"; x.setAttribute("aria-label", "Fermer"); head.append(t, x);
    const ul = mk("ol", "acc-hist-list");
    const log = (a.log || []).slice().reverse();
    if (!log.length) ul.appendChild(mk("li", "hint", "Pas encore utilisé par l'IA."));
    log.slice(0, 100).forEach(l => { const li = mk("li"); li.append(mk("time", "", new Date((l.time > 1e12 ? l.time : l.time * 1000) || Date.now()).toLocaleString("fr-FR")), mk("span", "", l.what || "")); ul.appendChild(li); });
    const meta = mk("p", "hint", [a.created ? "Ajouté le " + new Date(a.created * 1000).toLocaleDateString("fr-FR") : "", a.updated ? "modifié le " + new Date(a.updated * 1000).toLocaleDateString("fr-FR") : "", a.author === "IA" ? "créé par l'IA" : ""].filter(Boolean).join(" · "));
    box.append(head, meta, ul); m.appendChild(box); document.body.appendChild(m);
    const close = () => m.remove(); x.addEventListener("click", close); m.addEventListener("click", (e) => { if (e.target === m) close(); });
    m.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); }); x.focus();
  }
  let sortBy = "recent"; try { sortBy = localStorage.getItem("accSort") || "recent"; } catch (_) {}
  function render() {
    const q = ($("#acc-search").value || "").toLowerCase();
    const archived = accounts.filter(a => a.status === "archivé").length;
    const tags = [...new Set(accounts.flatMap(a => a.tags || []))].sort().concat(archived ? ["Archivés"] : []);
    const tagBox = $("#acc-tags");
    tagBox.innerHTML = "";
    if (tags.length) {
      ["", ...tags].forEach(t => {
        const b = mk("button", "bg-choice" + (t === activeTag ? " active" : ""), t || "Tous");
        b.type = "button";
        b.addEventListener("click", () => { activeTag = t; render(); });
        tagBox.appendChild(b);
      });
    }
    renderAudit();
    const list = accounts.filter(a => (activeTag === "Archivés" ? a.status === "archivé" : a.status !== "archivé") &&
      (!activeTag || activeTag === "Archivés" || (a.tags || []).includes(activeTag)) &&
      (!q || [a.label, a.service, a.username, a.email, a.url, (a.tags || []).join(" ")].join(" ").toLowerCase().includes(q)));
    const stats = $("#acc-stats");
    stats.innerHTML = "";
    [[accounts.length, "comptes"], [accounts.filter(a => a.has_totp).length, "avec 2FA"],
     [accounts.filter(a => a.ai_allowed !== false).length, "utilisables par l'IA"]].forEach(([n, l]) => {
      const s = mk("div", "ext-stat"); s.append(mk("b", "", String(n)), mk("span", "", l)); stats.appendChild(s);
    });
    const grid = $("#acc-grid");
    grid.innerHTML = "";
    if (!list.length) {
      if (accounts.length) { grid.appendChild(mk("div", "ext-empty", "Aucun compte ne correspond.")); return; }
      // Premier lancement : des raccourcis pour les services courants (adresse et domaines déjà remplis)
      const w = mk("div", "acc-start");
      const head = mk("div", "acc-start-head");
      head.append(mk("b", "", "Confie un premier compte à l'IA"),
        mk("span", "", "Elle s'y connectera dans sa machine virtuelle sans jamais voir le mot de passe : il est chiffré avec ta session Windows et tapé seulement sur le bon site."));
      const tiles = mk("div", "acc-quick");
      PRESETS.forEach(pr => {
        const t = mk("button", "acc-qt"); t.type = "button";
        const ic = mk("span", "acc-qi"); try { ic.appendChild(window.Logo.tile(pr.logo, pr.service[0], 30)); } catch (_) { ic.textContent = pr.service[0]; }
        t.append(ic, mk("b", "", pr.service), mk("small", "", pr.hint));
        // tu te connectes dans le navigateur de l'IA, le compte s'enregistre tout seul
        t.addEventListener("click", () => (window.AccCapture ? window.AccCapture.open(pr.url) : editAccount(null, pr)));
        tiles.appendChild(t);
      });
      const other = mk("button", "acc-qt acc-qother"); other.type = "button"; other.append(mk("span", "acc-qi", "＋"), mk("b", "", "Autre site"), mk("small", "", "n'importe quel service"));
      other.addEventListener("click", () => (window.AccCapture ? window.AccCapture.open() : editAccount(null))); tiles.appendChild(other);
      w.append(head, tiles); grid.appendChild(w);
      return;
    }
    const quick = mk("div", "acc-quickbar");
    const sort = mk("select", "acc-sort"); sort.setAttribute("aria-label", "Trier les comptes");
    [["recent", "Récents d'abord"], ["az", "A → Z"], ["alert", "Alertes d'abord"]].forEach(([v, n]) => { const o = mk("option", "", n); o.value = v; sort.appendChild(o); });
    sort.value = sortBy; sort.addEventListener("change", () => { sortBy = sort.value; try { localStorage.setItem("accSort", sortBy); } catch (_) {} render(); });
    quick.appendChild(mk("span", "acc-qb-lab", "Se connecter à"));
    PRESETS.forEach(pr => { const b = mk("button", "acc-qb"); b.type = "button"; b.title = `Te connecter à ${pr.service} : le compte s'enregistre tout seul`;
      try { b.appendChild(window.Logo.tile(pr.logo, pr.service[0], 20)); } catch (_) {} b.appendChild(mk("span", "", pr.service));
      b.addEventListener("click", () => (window.AccCapture ? window.AccCapture.open(pr.url) : editAccount(null, pr))); quick.appendChild(b); });
    const any = mk("button", "acc-qb acc-qb-any", "＋ Autre site"); any.type = "button"; any.addEventListener("click", () => (window.AccCapture ? window.AccCapture.open() : editAccount(null))); quick.appendChild(any);
    const pickB = mk("button", "acc-qb acc-qb-sel" + (bulk ? " on" : ""), bulk ? "☑ Sélection en cours" : "☐ Sélectionner"); pickB.type = "button";
    pickB.title = "Cocher plusieurs comptes pour les archiver, les étiqueter, les autoriser à l'IA…";
    pickB.addEventListener("click", () => { bulk = !bulk; sel.clear(); render(); });
    quick.append(pickB, sort);
    // la barre de connexion passe en haut de la page, juste sous la recherche
    const top = $("#acc-quicktop"); if (top) { top.innerHTML = ""; top.appendChild(quick); } else grid.appendChild(quick);
    const alerts = (a) => audit.issues.filter(i => i.id === a.id && i.level !== "info").length;
    const last = (a) => { const l = (a.log || []).slice(-1)[0]; return l ? +new Date(l.time) || 0 : +new Date(a.updated || a.created || 0) || 0; };
    const sorted = list.slice().sort(sortBy === "az" ? (x, y) => (x.label || x.service || "").localeCompare(y.label || y.service || "", "fr")
      : sortBy === "alert" ? (x, y) => alerts(y) - alerts(x) || (x.label || "").localeCompare(y.label || "", "fr") : (x, y) => last(y) - last(x));
    sorted.forEach(a => grid.appendChild(accountCard(a)));
    bulkBar(sorted);
    tickTotp();
  }

  function accountCard(a) {
    const name = a.label || a.service || "Compte";
    const c = mk("article", "acc-card" + (a.ai_allowed === false ? " locked" : "") + (bulk ? " selecting" : "") + (sel.has(a.id) ? " picked" : ""));
    if (bulk) {
      const cb = mk("input", "acc-pick"); cb.type = "checkbox"; cb.checked = sel.has(a.id); cb.setAttribute("aria-label", "Sélectionner " + (a.label || a.service || "ce compte"));
      cb.addEventListener("change", () => { cb.checked ? sel.add(a.id) : sel.delete(a.id); render(); });
      c.appendChild(cb);
      c.addEventListener("click", (e) => { if (e.target.closest("button, input, a, select")) return; sel.has(a.id) ? sel.delete(a.id) : sel.add(a.id); render(); });
    }
    const head = mk("div", "acc-head");
    const icon = mk("div", "acc-icon");
    const h = host(a.url);
    if (h && window.Logo) {
      // vrai logo du service (Simple Icons, Lobe, sinon icône du site), initiale en couleur si rien ne répond
      const base = (a.service || h.split(".")[0] || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      icon.appendChild(window.Logo.tile(`si:${base}|lobe:${base}|fav:${h}`, name, 34)); icon.classList.add("has-logo");
    } else if (h) {
      const img = mk("img");
      img.src = `https://icons.duckduckgo.com/ip3/${h}.ico`;
      img.alt = "";
      img.onerror = () => { img.remove(); icon.textContent = name.slice(0, 1).toUpperCase(); };
      icon.appendChild(img);
    } else icon.textContent = name.slice(0, 1).toUpperCase();
    icon.style.setProperty("--h", hue(name));
    const titles = mk("div", "acc-titles");
    titles.append(mk("strong", "", name), mk("span", "", h || a.service || ""));
    const mine = audit.issues.filter(i => i.id === a.id && i.level !== "info");
    if (mine.length) {
      const flag = mk("span", `acc-flag lvl-${mine[0].level}`, mine.length > 1 ? `${mine.length} alertes` : { faible: "Faible", reutilise: "Réutilisé", sans_site: "Sans site", rotation: "Changement en cours", illisible: "Illisible" }[mine[0].kind] || "Alerte");
      flag.title = mine.map(i => i.text).join("\n");
      titles.firstChild.appendChild(flag);
    }
    const ai = toggle(a.ai_allowed !== false, async (on) => {
      await call("POST", `/accounts/${a.id}/ai`, { allowed: on });
      toast(on ? `L'IA peut utiliser « ${name} ».` : `L'IA ne peut plus utiliser « ${name} ».`, "success");
      load();
    }, "L'IA peut utiliser ce compte");
    ai.classList.add("acc-ai");
    head.append(icon, titles, ai);
    c.appendChild(head);

    const rows = mk("div", "acc-rows");
    const row = (label, value, opts = {}) => {
      const r = mk("div", "acc-row");
      r.appendChild(mk("span", "acc-label", label));
      const v = mk("span", "acc-value" + (opts.secret ? " secret" : ""), value);
      r.appendChild(v);
      if (opts.copy) {
        const b = mk("button", "acc-copy", "Copier");
        b.type = "button";
        b.addEventListener("click", async () => copy(typeof opts.copy === "function" ? await opts.copy() : opts.copy, b));
        r.appendChild(b);
      }
      if (opts.reveal) {
        const b = mk("button", "acc-copy", "Voir");
        b.type = "button";
        b.addEventListener("click", async () => {
          if (v.dataset.shown) { v.textContent = value; delete v.dataset.shown; b.textContent = "Voir"; return; }
          v.textContent = await opts.reveal(); v.dataset.shown = "1"; b.textContent = "Masquer";
          setTimeout(() => { if (v.dataset.shown) { v.textContent = value; delete v.dataset.shown; b.textContent = "Voir"; } }, 20000);
        });
        r.insertBefore(b, r.lastChild);
      }
      rows.appendChild(r);
      return r;
    };
    const reveal = (field) => async () => (await call("POST", "/accounts/reveal", { id: a.id, field })).value || "";
    if (a.username) row("Identifiant", a.username, { copy: a.username });
    if (a.email && a.email !== a.username) row("E-mail", a.email, { copy: a.email });
    if (a.has_password) row("Mot de passe", "••••••••••", { secret: true, copy: reveal("password"), reveal: reveal("password") });
    if (a.has_totp) {
      const r = row("Code 2FA", "······", { copy: reveal("totp") });
      r.classList.add("acc-totp");
      r.dataset.id = a.id;
      const ring = mk("span", "totp-ring");
      r.insertBefore(ring, r.querySelector(".acc-value").nextSibling);
    }
    (a.custom || []).forEach(f => row(f.name, f.value, f.secret ? { secret: true, copy: reveal(f.name), reveal: reveal(f.name) } : { copy: f.value }));
    c.appendChild(rows);

    if ((a.tags || []).length || a.notes) {
      const meta = mk("div", "acc-meta");
      (a.tags || []).forEach(t => meta.appendChild(mk("span", "tool-chip", t)));
      if (a.notes) meta.appendChild(mk("p", "acc-notes", a.notes));
      c.appendChild(meta);
    }
    const foot = mk("div", "acc-foot");
    const last = (a.log || []).slice(-1)[0];
    foot.appendChild(mk("span", "acc-used", last ? `Utilisé par l'IA ${ago(last.time)} : ${last.what}` : (a.author === "IA" ? "Créé par l'IA" : "Pas encore utilisé")));
    if (a.url && a.has_password && a.ai_allowed !== false) {
      const go = mk("button", "btn-sm acc-login", "Se connecter");
      go.title = "L'IA ouvre le site dans sa machine virtuelle et s'y connecte avec ce compte (sans voir le mot de passe). Elle te passe la main pour un code ou un captcha.";
      go.addEventListener("click", () => askAgent(`Connecte-toi à ${name} avec mon compte ${a.id} : web_do vers ${a.url}, l'identifiant et le mot de passe tapés par web_type(account="${a.id}"). Si on te demande un code, un captcha ou une confirmation, passe-moi la main.`));
      foot.appendChild(go);
    }
    if (a.url) {
      const open = mk("button", "btn-ghost-sm", "Ouvrir ↗");
      open.addEventListener("click", () => window.open(/^https?:/.test(a.url) ? a.url : "https://" + a.url, "_blank"));
      foot.appendChild(open);
    }
    if (a.has_password && a.url && a.ai_allowed !== false) {
      const rot = mk("button", "btn-ghost-sm", a.rotating ? "Finir le changement" : "Changer le mot de passe");
      rot.title = "L'IA ouvre le site dans la machine virtuelle et change le mot de passe sans jamais le voir";
      rot.addEventListener("click", () => askAgent(a.rotating
        ? `Termine le changement de mot de passe du compte ${a.id} (${name}) : vérifie s'il a été accepté par le site, puis account_rotate step=confirm ou cancel.`
        : `Change le mot de passe de mon compte ${a.id} (${name}) : account_rotate step=start, puis fais-le sur le site dans le navigateur de la VM, puis confirme. Passe-moi la main pour toute vérification (code, captcha).`));
      foot.appendChild(rot);
    }
    if (a.status === "archivé") {
      const un = mk("button", "btn-ghost-sm", "Désarchiver");
      un.addEventListener("click", async () => { await call("POST", "/accounts", { id: a.id, status: "actif" }); load(); });
      foot.appendChild(un);
    }
    const hist = mk("button", "btn-ghost-sm", "Historique"); hist.title = "Quand et pour quoi l'IA a utilisé ce compte";
    hist.addEventListener("click", () => history(a)); foot.appendChild(hist);
    const edit = mk("button", "btn-ghost-sm", "Modifier");
    edit.addEventListener("click", () => editAccount(a));
    const del = mk("button", "btn-danger-ghost btn-sm", "Supprimer");
    del.addEventListener("click", async () => {
      if (!confirm(`Retirer « ${name} » du gestionnaire ? (le compte sur le site n'est pas supprimé)`)) return;
      toast((await call("DELETE", `/accounts/${a.id}`)).result, "success"); load();
    });
    foot.append(edit, del);
    c.appendChild(foot);
    return c;
  }

  // Codes 2FA en direct, avec un anneau qui se vide
  async function tickTotp() {
    clearTimeout(totpTimer);
    const rows = [...document.querySelectorAll(".acc-totp")];
    if (!rows.length || !$("#panel-accounts").classList.contains("active")) return;
    await Promise.all(rows.map(async r => {
      const t = await call("GET", `/accounts/${r.dataset.id}/totp`);
      r.querySelector(".acc-value").textContent = t.code ? `${t.code.slice(0, 3)} ${t.code.slice(3)}` : "—";
      r.querySelector(".totp-ring").style.setProperty("--p", `${Math.round((t.remaining / 30) * 100)}%`);
      r.classList.toggle("ending", t.remaining <= 5);
    }));
    totpTimer = setTimeout(tickTotp, 1000);
  }

  function editAccount(a, preset) {
    const isNew = !a;
    const pv = preset || {};
    openModal({
      monoEl: mono(a ? (a.label || a.service) : "compte", a ? a.id : "nouveau", isNew ? "⚿" : null),
      title: isNew ? "Ajouter un compte" : `Modifier « ${a.label || a.service} »`,
      sub: "Les secrets sont chiffrés sur ton PC. L'IA ne les voit jamais et ne les tape que sur le site du compte.",
      fields: [
        { key: "label", label: "Nom affiché", value: a ? a.label || "" : (pv.label || ""), placeholder: "ex : GitHub perso" },
        { key: "service", label: "Service", value: a ? a.service || "" : (pv.service || ""), placeholder: "ex : GitHub" },
        { key: "url", label: "Adresse de connexion", value: a ? a.url || "" : (pv.url || ""), placeholder: "https://github.com/login",
          help: "obligatoire pour que l'IA puisse taper les secrets (anti-hameçonnage)" },
        { key: "username", label: "Identifiant", value: a ? a.username || "" : "" },
        { key: "email", label: "E-mail", value: a ? a.email || "" : "" },
        { key: "password", label: "Mot de passe", type: "password", value: "",
          help: a && a.has_password ? "laisse vide pour garder l'actuel" : "ou génère-en un ci-dessous" },
        { key: "totp", label: "Clé 2FA (facultatif)", type: "password", value: "",
          help: a && a.has_totp ? "enregistrée — laisse vide pour la garder" : "la clé texte affichée sous le QR code, ou le lien otpauth://" },
        { key: "tags", label: "Tags", value: a ? (a.tags || []).join(", ") : (pv.tags || ""), placeholder: "perso, hébergement, jeux" },
        { key: "domains", label: "Autres domaines autorisés", value: a ? (a.domains || []).join(", ") : (pv.domains || ""), group: "advanced",
          placeholder: "ex : accounts.google.com", help: "si la connexion passe par un autre site" },
        { key: "notes", label: "Notes", type: "textarea", rows: 2, value: a ? a.notes || "" : "" },
        { key: "ai_allowed", label: "L'IA peut utiliser ce compte", type: "switch", value: a ? a.ai_allowed !== false : true },
      ],
      onSave: async (v) => {
        const custom = [...document.querySelectorAll("#acc-custom .acc-cf")].map(r => ({
          name: r.querySelector(".cf-name").value, value: r.querySelector(".cf-value").value, secret: r.querySelector(".cf-secret").checked,
        })).filter(f => f.name.trim());
        const res = await call("POST", "/accounts", { ...v, id: a ? a.id : "", custom, generate: false });
        if (res.ok) load();
        return res;
      },
    });
    // Générateur de mot de passe à côté du champ
    const pwd = [...document.querySelectorAll("#ext-modal-form .ext-field")].find(f => f.textContent.startsWith("Mot de passe"));
    if (pwd) {
      const gen = mk("button", "btn-ghost-sm", "Générer");
      gen.type = "button";
      gen.addEventListener("click", async () => {
        const input = pwd.querySelector("input");
        input.value = (await call("POST", "/accounts/generate", { length: 20 })).password;
        input.type = "text";
      });
      pwd.querySelector(".secret-wrap").appendChild(gen);
    }
    // Champs personnalisés (jeton d'API, code de récupération, question secrète...)
    const box = mk("div", "ext-field");
    box.id = "acc-custom";
    box.appendChild(mk("label", "", "Champs personnalisés"));
    const list = mk("div", "acc-cf-list");
    const addRow = (f = { name: "", value: "", secret: false }) => {
      const r = mk("div", "acc-cf");
      const n = mk("input", "cf-name"); n.placeholder = "nom (ex : Jeton API)"; n.value = f.name;
      const val = mk("input", "cf-value"); val.placeholder = "valeur"; val.value = f.value; val.type = f.secret ? "password" : "text";
      const lab = mk("label", "cf-secret-lab");
      const sec = mk("input", "cf-secret"); sec.type = "checkbox"; sec.checked = !!f.secret;
      sec.addEventListener("change", () => { val.type = sec.checked ? "password" : "text"; });
      lab.append(sec, document.createTextNode(" secret"));
      const del = mk("button", "btn-danger-ghost btn-sm", "✕"); del.type = "button"; del.addEventListener("click", () => r.remove());
      r.append(n, val, lab, del);
      list.appendChild(r);
    };
    (a ? a.custom || [] : []).forEach(addRow);
    const add = mk("button", "btn-ghost-sm", "＋ Ajouter un champ"); add.type = "button"; add.addEventListener("click", () => addRow());
    box.append(list, add);
    const notes = [...document.querySelectorAll("#ext-modal-form .ext-field")].find(f => f.textContent.startsWith("Notes"));
    document.getElementById("ext-modal-form").insertBefore(box, notes || null);
  }

  // « Ajouter un compte » : le navigateur de l'IA s'ouvre, tu te connectes, le compte s'enregistre tout seul
  $("#acc-new").addEventListener("click", () => (window.AccCapture ? window.AccCapture.open() : editAccount(null)));
  window.AccManual = () => editAccount(null);
  document.addEventListener("accounts-changed", () => load());
  $("#acc-import").addEventListener("click", () => $("#acc-import-file").click());
  $("#acc-import-file").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    const text = await f.text();
    const r = await call("POST", "/accounts/import", { csv: text });
    toast(r.result || r.error || "Import terminé.", r.added ? "success" : "");
    load();
    if (r.added) toast("Pense à supprimer le fichier CSV exporté : il contient tes mots de passe en clair.", "");
  });
  $("#acc-search").addEventListener("input", render);
  document.querySelector('.rail-btn[data-tab="accounts"]').addEventListener("click", () => {
    document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
    $("#panel-accounts").classList.add("active");
    document.getElementById("chat-footer").style.display = "none";
    load();
  });
})();
