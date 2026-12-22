// ===================================================================================
// Page Discord (désactivée par défaut) : un bot officiel piloté par l'IA locale.
// Activation : Réglages → Pages du menu → Discord. Le jeton est chiffré côté serveur et jamais renvoyé ici.
// ===================================================================================
(() => {
  const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const call = async (m, u, b) => {
    const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined });
    return r.json();
  };
  const say = (t, k) => window.toast ? window.toast(t, k || "info") : null;
  const btn = document.querySelector('.rail-btn[data-tab="discord"]');
  const panel = document.getElementById("panel-discord");
  let st = null, poll = null;

  function showInMenu(on) { if (btn) on ? btn.removeAttribute("data-off") : btn.setAttribute("data-off", "1"); }

  async function load() { try { st = await call("GET", "/discord/status"); } catch (_) { st = null; } return st; }

  function row(label, input, hint) {
    const r = mk("label", "dc-row");
    r.append(mk("span", "dc-lab", label), input);
    if (hint) r.append(mk("small", "dc-hint", hint));
    return r;
  }

  function stateBadge(s) {
    const b = mk("span", "dc-state dc-" + (s.running ? (s.state === "en ligne" ? "on" : "wait") : (s.state === "erreur" ? "err" : "off")),
      s.running ? s.state : (s.state === "erreur" ? "erreur" : "arrêté"));
    return b;
  }

  async function render() {
    if (!panel) return;
    const s = await load();
    if (!s) { panel.innerHTML = ""; panel.append(mk("div", "panel-inner", "Serveur injoignable.")); return; }
    panel.innerHTML = "";
    const inner = mk("div", "panel-inner dc-inner");
    panel.append(inner);

    const head = mk("div", "dc-head");
    const title = mk("div", "dc-title");
    title.append(mk("h2", "", "Discord"), stateBadge(s));
    const power = mk("div", "dc-power");
    const go = mk("button", "btn-sm primary", s.running ? "Arrêter le bot" : "Démarrer le bot");
    go.onclick = async () => {
      const r = s.running ? await call("POST", "/discord/stop") : await call("POST", "/discord/start");
      if (r.error) say(r.error, "error"); else say(s.running ? "Bot arrêté." : "Bot en cours de connexion…", "success");
      render();
    };
    power.append(go);
    head.append(title, power);
    inner.append(head);
    inner.append(mk("p", "dc-intro",
      "Ton IA répond sur tes serveurs Discord avec un compte bot officiel, le modèle et la personnalité que tu choisis. " +
      "Les comptes personnels ne sont pas pilotés : c'est interdit par Discord et le compte peut être banni."));
    if (s.error) inner.append(mk("div", "dc-err", s.error));

    // ---- Étape 1 : le bot ----
    const b1 = mk("section", "mob-box");
    b1.append(mk("h3", "", s.has_token ? "Ton bot" : "1. Crée ton bot (2 minutes)"));
    if (!s.has_token) {
      const ol = mk("ol", "dc-steps");
      [["Ouvre le portail développeur de Discord : ", "discord.com/developers/applications", "https://discord.com/developers/applications"],
       ["Clique « New Application », donne-lui un nom (ce sera le pseudo du bot)."],
       ["Onglet « Bot » : active « Message Content Intent », puis « Reset Token » et copie le jeton."],
       ["Colle le jeton ci-dessous et clique « Enregistrer »."]].forEach(([t, l, u]) => {
        const li = mk("li", "", t);
        if (u) { const a = mk("a", "", l); a.href = u; a.target = "_blank"; a.rel = "noopener"; li.append(a); }
        ol.append(li);
      });
      b1.append(ol);
    } else if (s.bot && s.bot.username) {
      b1.append(mk("p", "", `Connecté en tant que ${s.bot.username}.`));
    }
    const tok = mk("input"); tok.type = "password"; tok.autocomplete = "off"; tok.spellcheck = false;
    tok.placeholder = s.has_token ? "Jeton enregistré (chiffré). Colle un nouveau jeton pour le remplacer." : "Jeton du bot";
    const save = mk("button", "btn-sm", "Enregistrer");
    save.onclick = async () => {
      if (!tok.value.trim()) return say("Colle d'abord le jeton.", "error");
      const r = await call("POST", "/discord/config", { token: tok.value });
      tok.value = "";
      if (r.error) return say(r.error, "error");
      const t = await call("POST", "/discord/test");
      if (t.error) say(t.error, "error"); else say(`Bot reconnu : ${t.bot.username}.`, "success");
      render();
    };
    const line = mk("div", "dc-line"); line.append(tok, save);
    b1.append(line);
    if (s.has_token) {
      const acts = mk("div", "dc-line");
      const test = mk("button", "btn-sm", "Vérifier le jeton");
      test.onclick = async () => { const t = await call("POST", "/discord/test"); if (t.error) say(t.error, "error"); else { say(`Bot reconnu : ${t.bot.username}.`, "success"); render(); } };
      const invite = mk("button", "btn-sm", "Inviter le bot sur un serveur");
      invite.onclick = async () => {
        let url = s.invite;
        if (!url) { const t = await call("POST", "/discord/test"); if (t.error) return say(t.error, "error"); url = t.invite; }
        window.open(url, "_blank", "noopener");
      };
      const del = mk("button", "btn-sm danger", "Effacer le jeton");
      del.onclick = async () => { if (!confirm("Effacer le jeton du bot ? Le bot s'arrête.")) return; await call("POST", "/discord/stop"); await call("POST", "/discord/config", { token: "" }); render(); };
      acts.append(test, invite, del);
      b1.append(acts);
      if ((s.guilds || []).length) b1.append(mk("p", "dc-hint", "Serveurs : " + s.guilds.map(g => g.name).join(", ")));
    }
    inner.append(b1);

    // ---- Étape 2 : comportement ----
    const b2 = mk("section", "mob-box");
    b2.append(mk("h3", "", "Comment il répond"));
    const mode = mk("select");
    [["mention", "Quand on le mentionne ou qu'on lui répond"], ["salons", "Dans les salons choisis (+ mentions)"], ["tout", "À tous les messages qu'il peut lire"]]
      .forEach(([v, l]) => { const o = mk("option", "", l); o.value = v; o.selected = s.mode === v; mode.append(o); });
    const chans = mk("input"); chans.value = (s.channels || []).join(", "); chans.placeholder = "Identifiants de salons, séparés par des virgules";
    const chRow = row("Salons", chans, "Clic droit sur un salon → « Copier l'identifiant » (mode développeur dans les réglages de Discord).");
    chRow.hidden = s.mode !== "salons";
    mode.onchange = () => { chRow.hidden = mode.value !== "salons"; };
    const model = mk("select");
    const def = mk("option", "", "Modèle principal de l'IA"); def.value = ""; model.append(def);
    try {
      const ms = await (await fetch("/models")).json();
      (ms.models || ms.installed || ms || []).forEach(x => { const n = typeof x === "string" ? x : (x.name || x.model); if (!n) return; const o = mk("option", "", n); o.value = n; o.selected = s.model === n; model.append(o); });
    } catch (_) {}
    if (s.model && ![...model.options].some(o => o.value === s.model)) { const o = mk("option", "", s.model); o.value = s.model; o.selected = true; model.append(o); }
    const name = mk("input"); name.value = s.name || ""; name.placeholder = "Par défaut : le pseudo du bot"; name.maxLength = 40;
    const persona = mk("textarea"); persona.rows = 3; persona.value = s.persona || ""; persona.maxLength = 2000;
    persona.placeholder = "Ex : sarcastique, fan de jeux vidéo, répond en argot, tutoie tout le monde…";
    const know = mk("textarea"); know.rows = 4; know.value = s.knowledge || ""; know.maxLength = 6000;
    know.placeholder = "Ex : règles du serveur, horaires des soirées, qui est qui, réponses aux questions fréquentes…";
    const blocked = mk("input"); blocked.value = (s.blocked || []).join(", "); blocked.placeholder = "Identifiants d'utilisateurs, séparés par des virgules";
    const pm = mk("input"); pm.type = "number"; pm.min = 1; pm.max = 30; pm.value = s.per_minute;
    const mem = mk("input"); mem.type = "number"; mem.min = 0; mem.max = 40; mem.value = s.memory;
    const chk = (label, on) => { const l = mk("label", "dc-check"); const c = mk("input"); c.type = "checkbox"; c.checked = !!on; l.append(c, mk("span", "", label)); return [l, c]; };
    const [dmL, dm] = chk("Répondre en message privé", s.dm);
    const [imL, im] = chk("Regarder les images envoyées (avec ton modèle de vision)", s.images);
    const [tyL, ty] = chk("Afficher « est en train d'écrire… »", s.typing);
    const [auL, au] = chk("Démarrer le bot avec NoctysAI", s.autostart);
    b2.append(row("Quand", mode), chRow, row("Modèle", model, "Un petit modèle rapide répond plus vite (sélecteur trié dans le chat)."),
      row("Surnom", name), row("Personnalité", persona), row("Ce qu'il doit savoir", know, "Il s'en sert pour répondre. N'y mets rien de privé : il peut le répéter."), row("Personnes ignorées", blocked), row("Réponses par minute", pm, "Anti-spam : au-delà, les messages sont ignorés."),
      row("Mémoire par salon", mem, "Nombre de messages récents gardés pour suivre la discussion."), dmL, imL, tyL, auL, mk("p", "dc-hint", "Sur Discord : !aide montre l'aide, !oublie efface la discussion du salon."));
    const apply = mk("button", "btn-sm primary", "Enregistrer les réglages");
    apply.onclick = async () => {
      const r = await call("POST", "/discord/config", { mode: mode.value, channels: chans.value, model: model.value, name: name.value,
        persona: persona.value, per_minute: +pm.value, memory: +mem.value, knowledge: know.value, blocked: blocked.value, images: im.checked, dm: dm.checked, typing: ty.checked, autostart: au.checked });
      if (r.error) say(r.error, "error"); else say("Réglages Discord enregistrés.", "success");
    };
    b2.append(apply);
    inner.append(b2);

    // ---- Journal ----
    const b3 = mk("section", "mob-box");
    b3.append(mk("h3", "", "Activité"));
    const list = mk("div", "dc-log");
    const items = (s.log || []).slice().reverse();
    if (!items.length) list.append(mk("p", "dc-hint", "Rien pour l'instant."));
    items.forEach(e => { const d = mk("div", "dc-log-row"); d.append(mk("time", "", new Date(e.t * 1000).toLocaleTimeString("fr-FR")), mk("span", "", e.text)); list.append(d); });
    b3.append(list);
    inner.append(b3);

    clearTimeout(poll);
    if (panel.classList.contains("active")) poll = setTimeout(refreshLive, 4000);
  }

  async function refreshLive() {
    if (!panel.classList.contains("active")) return;
    const old = st && JSON.stringify([st.state, st.running, (st.log || []).length, st.error]);
    const s = await load();
    if (s && JSON.stringify([s.state, s.running, (s.log || []).length, s.error]) !== old && !panel.contains(document.activeElement)) render();
    else poll = setTimeout(refreshLive, 4000);
  }

  btn?.addEventListener("click", () => setTimeout(render, 30));

  // ---- Réglages → Pages du menu (Discord, Telegram…) ----
  const PAGES = window.MENU_PAGES = window.MENU_PAGES || [];
  PAGES.push({ api: "/discord", name: "Discord", label: "Discord : un bot officiel piloté par ton IA", show: showInMenu, load });
  async function settingsBox() {
    const host = document.querySelector("#panel-settings .panel-inner") || document.getElementById("panel-settings");
    if (!host) return;
    const states = await Promise.all(PAGES.map(p => p.load()));
    document.getElementById("menu-pages-settings")?.remove();
    const box = mk("section", "mob-box"); box.id = "menu-pages-settings";
    box.append(mk("h3", "", "Pages du menu"), mk("p", "", "Pages en plus, cachées par défaut."));
    PAGES.forEach((page, n) => {
      const l = mk("label", "dc-check"), c = mk("input"); c.type = "checkbox"; c.checked = !!states[n]?.enabled;
      l.append(c, mk("span", "", page.label));
      c.onchange = async () => {
        const r = await call("POST", page.api + "/config", { enabled: c.checked });
        if (r.error && !("state" in r)) { c.checked = !c.checked; return say(r.error, "error"); }
        if (!c.checked && r.running) await call("POST", page.api + "/stop");
        page.show(c.checked);
        say(c.checked ? `Page ${page.name} ajoutée au menu (Pouvoirs).` : `Page ${page.name} retirée du menu.`, "success");
      };
      box.append(l);
    });
    const about = document.getElementById("about-settings");
    about ? host.insertBefore(box, about) : host.append(box);
  }
  document.querySelector('.rail-btn[data-tab="settings"]')?.addEventListener("click", () => setTimeout(settingsBox, 100));

  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([{ group: "Pouvoirs", icon: "🎮", label: "Ouvrir la page Discord", run: () => { if (btn && !btn.hasAttribute("data-off")) btn.click(); else say("Active d'abord la page dans Réglages → Pages du menu.", "info"); } }]);

  load().then(s => showInMenu(!!(s && s.enabled)));
  window.NoctysDiscord = { render, load };
})();
