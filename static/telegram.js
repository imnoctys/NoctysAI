// ===================================================================================
// Page Telegram (désactivée par défaut) : parler à l'IA de son PC depuis n'importe où.
// Activation : Réglages → Pages du menu → Telegram. Un téléphone se relie avec un code à 6 chiffres.
// ===================================================================================
(() => {
  const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const call = async (m, u, b) => {
    try { return await (await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined })).json(); }
    catch (_) { return { error: "NoctysAI ne répond pas." }; }
  };
  const say = (t, k) => window.toast?.(t, k || "info");
  const btn = document.querySelector('.rail-btn[data-tab="telegram"]');
  const panel = document.getElementById("panel-telegram");
  if (!btn || !panel) return;
  const api = (a, b) => call("POST", "/telegram/" + a, b);
  const load = async () => { const s = await call("GET", "/telegram/status"); return s.error && !("state" in s) ? null : s; };
  const show = (on) => on ? btn.removeAttribute("data-off") : btn.setAttribute("data-off", "1");
  const sig = (s) => JSON.stringify([s.state, s.running, s.log.length, s.error, s.allowed, s.code, s.bot]);
  let timer = null, last = "", models = null;

  function row(label, input, hint) {
    const r = mk("label", "dc-row"); r.append(mk("span", "dc-lab", label), input);
    if (hint) r.append(mk("small", "dc-hint", hint));
    return r;
  }
  function button(text, fn, cls) { const b = mk("button", "btn-sm" + (cls ? " " + cls : ""), text); b.type = "button"; b.onclick = fn; return b; }
  const link = (text, url) => { const a = mk("a", "", text); a.href = url; a.target = "_blank"; a.rel = "noopener"; return a; };
  async function act(action, body, ok) {
    const r = await api(action, body);
    if (r.error && !("state" in r)) say(r.error, "error"); else if (ok) say(ok, "success");
    await render(); return r;
  }

  async function render() {
    clearTimeout(timer);
    const s = await load();
    panel.replaceChildren();
    const inner = mk("div", "panel-inner dc-inner"); panel.append(inner);
    if (!s) return inner.append(mk("p", "", "NoctysAI ne répond pas."));
    last = sig(s);

    const head = mk("div", "dc-head"), title = mk("div", "dc-title");
    const kind = s.state === "en ligne" ? "on" : s.state === "erreur" ? "err" : s.running ? "wait" : "off";
    title.append(mk("h2", "", "Telegram"), mk("span", "dc-state dc-" + kind, s.state));
    head.append(title);
    if (s.has_token) head.append(s.running ? button("Arrêter le bot", () => act("stop", null, "Bot arrêté.")) : button("Démarrer le bot", () => act("start"), "primary"));
    inner.append(head, mk("p", "dc-intro", "Parle à l'IA de ton PC depuis ton téléphone, où que tu sois : texte, photos et messages vocaux. " +
      "NoctysAI doit rester ouvert sur le PC. Tes messages passent par les serveurs de Telegram."));
    if (s.error) inner.append(mk("div", "dc-err", s.error));

    // ---- le bot ----
    const b1 = mk("section", "mob-box");
    b1.append(mk("h3", "", s.has_token ? "Ton bot" : "Crée ton bot (1 minute)"));
    if (!s.has_token) {
      const ol = mk("ol", "dc-steps");
      const a = mk("li", "", "Dans Telegram, ouvre une discussion avec "); a.append(link("@BotFather", "https://t.me/BotFather"), ".");
      ol.append(a, mk("li", "", "Envoie /newbot, puis choisis un nom et un identifiant qui finit par « bot »."), mk("li", "", "Copie le jeton qu'il te donne et colle-le ici."));
      b1.append(ol);
    }
    const tok = mk("input"); tok.type = "password"; tok.autocomplete = "off"; tok.setAttribute("aria-label", "Jeton du bot");
    tok.placeholder = s.has_token ? "Jeton enregistré et chiffré. Colle un autre jeton pour le remplacer." : "123456789:ABC…";
    const line = mk("div", "dc-line");
    line.append(tok, button("Enregistrer", async () => {
      if (!tok.value.trim()) return say("Colle d'abord le jeton.", "error");
      const r = await api("config", { token: tok.value });
      if (r.error && !("state" in r)) return say(r.error, "error");
      const t = await api("test");
      if (t.error) { say(t.error, "error"); return render(); }
      say(`Bot reconnu : @${t.username}.`, "success");
      act("start");
    }));
    b1.append(line);
    if (s.has_token) {
      const l2 = mk("div", "dc-line");
      if (s.bot?.username) l2.append(link("Ouvrir @" + s.bot.username, "https://t.me/" + s.bot.username));
      l2.append(button("Effacer le jeton", () => { if (confirm("Effacer le jeton ? Le bot s'arrête.")) act("config", { token: "" }, "Jeton effacé."); }, "danger"));
      b1.append(l2);
    }
    inner.append(b1);

    // ---- téléphones ----
    if (s.has_token) {
      const b2 = mk("section", "mob-box"); b2.append(mk("h3", "", "Téléphones reliés"));
      if (!s.allowed.length) b2.append(mk("p", "dc-hint", "Aucun pour l'instant. Le bot ne répond qu'aux téléphones reliés."));
      s.allowed.forEach(a => {
        const r = mk("div", "tg-phone"); r.append(mk("span", "", a.name), button("Retirer", () => act("config", { remove: a.id }, `${a.name} est retiré.`)));
        b2.append(r);
      });
      if (s.code) {
        const c = mk("div", "tg-code"); c.append(mk("strong", "", s.code.slice(0, 3) + " " + s.code.slice(3)),
          mk("span", "", `Envoie ce code à ${s.bot?.username ? "@" + s.bot.username : "ton bot"} dans Telegram. Valable ${Math.ceil(s.code_left / 60)} min.`));
        b2.append(c);
        if (!s.running) b2.append(mk("p", "dc-hint", "Démarre d'abord le bot."));
      } else b2.append(button("Relier un téléphone", () => act("code")));
      inner.append(b2);
    }

    // ---- réglages ----
    const b3 = mk("section", "mob-box"); b3.append(mk("h3", "", "Réglages"));
    const model = mk("select"), opt = (v, t) => { const o = mk("option", "", t); o.value = v; model.append(o); };
    opt("", "Modèle principal de l'IA");
    if (!models) { try { models = ((await (await fetch("/models")).json()).installed || []).map(x => x.name || x); } catch (_) { models = null; } }
    (models || []).filter(n => !/embed|bge|minilm/i.test(n)).forEach(n => opt(n, n));
    if (s.model && ![...model.options].some(o => o.value === s.model)) opt(s.model, s.model);
    model.value = s.model;
    const persona = mk("textarea"); persona.rows = 3; persona.maxLength = 2000; persona.value = s.persona; persona.placeholder = "Ex : va droit au but, tutoie-moi, humour sec…";
    const mem = mk("input"); mem.type = "number"; mem.min = 0; mem.max = 60; mem.value = s.memory;
    const checks = {};
    const chk = (k, t) => { const l = mk("label", "dc-check"), c = checks[k] = mk("input"); c.type = "checkbox"; c.checked = !!s[k]; l.append(c, mk("span", "", t)); return l; };
    b3.append(row("Modèle", model), row("Personnalité", persona), row("Mémoire", mem, "Nombre de messages gardés pour suivre la discussion. Effacés à la fermeture."),
      chk("remote", "Commander le PC : /pause, /suivant, /volume 30, /verrouiller, /veille, /eteindre. Pour l'écran, la souris et les applis, utilise la page Téléphone"), chk("photos", "Lire les photos (avec ton modèle de vision)"), chk("voice", "Écouter les messages vocaux (Whisper, à installer dans Studio voix)"),
      chk("notify_reminders", "M'envoyer mes rappels"), chk("notify_tasks", "Me prévenir quand une tâche longue est finie"), chk("autostart", "Démarrer le bot avec NoctysAI"),
      button("Enregistrer les réglages", () => act("config", { model: model.value, persona: persona.value, memory: +mem.value,
        ...Object.fromEntries(Object.entries(checks).map(([k, c]) => [k, c.checked])) }, "Réglages Telegram enregistrés."), "primary"));
    inner.append(b3);

    const b4 = mk("section", "mob-box"); b4.append(mk("h3", "", "Activité"));
    const list = mk("div", "dc-log");
    if (!s.log.length) list.append(mk("p", "dc-hint", "Rien pour l'instant."));
    [...s.log].reverse().forEach(e => { const d = mk("div", "dc-log-row"); d.append(mk("time", "", new Date(e.t * 1000).toLocaleTimeString("fr-FR")), mk("span", "", e.text)); list.append(d); });
    b4.append(list); inner.append(b4);
    watch();
  }
  // Mise à jour en direct, sans jamais effacer ce que tu es en train de taper
  function watch() {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (!panel.classList.contains("active")) return;
      if (!document.hidden) {
        const s = await load(), typing = panel.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
        if (s && sig(s) !== last && !typing) return render();
      }
      watch();
    }, 3000);
  }
  btn.addEventListener("click", () => setTimeout(render, 30));
  (window.MENU_PAGES = window.MENU_PAGES || []).push({ api: "/telegram", name: "Telegram", label: "Telegram : parler à ton IA depuis n'importe où", show, load });
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([{ group: "Pouvoirs", icon: "✈", label: "Ouvrir la page Telegram", run: () => btn.hasAttribute("data-off") ? say("Active d'abord la page dans Réglages → Pages du menu.") : btn.click() }]);
  load().then(s => show(!!s?.enabled));
})();
