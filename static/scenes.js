// ===================================================================================
// Scènes : plusieurs gestes sur le PC d'une seule touche (Contrôle, en haut). Et le minuteur d'arrêt.
// Les étapes viennent d'une liste fermée (backend/tools/scenes.py). Les mêmes scènes sont sur le téléphone, et l'IA sait les lancer.
// ===================================================================================
(() => {
  const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const call = async (m, u, b) => { try { return await (await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined })).json(); } catch (_) { return { ok: false, error: "NoctysAI ne répond pas." }; } };
  const say = (t, k) => window.toast?.(t, k || "info");
  const bouton = (t, fn, c) => { const b = mk("button", c || "btn-secondary btn-sm", t); b.type = "button"; b.addEventListener("click", async () => { b.disabled = true; try { await fn(b); } finally { b.disabled = false; } }); return b; };
  const TR = {
    film: '<rect x="3.5" y="5" width="17" height="14" rx="2.2"/><path d="M8 5v14M16 5v14M3.5 9.7H8M3.5 14.3H8M16 9.7h4.5M16 14.3h4.5"/>', manette: '<path d="M7.5 8h9a4.5 4.5 0 0 1 4.4 5.4l-.6 2.9a2.2 2.2 0 0 1-3.9.9L14.8 15H9.200l-1.600 2.200a2.200 2.200 0 0 1-3.900-.900l-.600-2.900A4.500 4.500 0 0 1 7.500 8z"/><path d="M8.500 10.500v2.600M7.200 11.800h2.600M15.500 11h.010M17 12.700h.010"/>',
    bureau: '<rect x="3" y="4.5" width="18" height="12.5" rx="2.2"/><path d="M3 13.5h18M9 20.5h6"/>', lune: '<path d="M19.5 14.2A8 8 0 0 1 9.800 4.500a8 8 0 1 0 9.700 9.700z"/>', musique: '<path d="M9 17.5V6l10-2v11.5"/><circle cx="6.7" cy="17.5" r="2.3"/><circle cx="16.7" cy="15.5" r="2.3"/>',
    soleil: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600L7 7M17 17l1.400 1.400M18.400 5.600L17 7M7 17l-1.400 1.400"/>', cafe: '<path d="M5 9h11v6a4.500 4.500 0 0 1-4.500 4.500h-2A4.500 4.500 0 0 1 5 15z"/><path d="M16 10.500h1.500a2.500 2.500 0 0 1 0 5H16M8.500 3.500v2.300M12.500 3.500v2.300"/>',
    etoile: '<path d="M12 3.800l2.500 5.200 5.700.8-4.100 4 1 5.700-5.100-2.700-5.100 2.700 1-5.700-4.100-4 5.700-.8z"/>', maison: '<path d="M4 11.500L12 4.500l8 7"/><path d="M6 10v9.500h12V10"/>', eclair: '<path d="M13 3L5.500 13.500H11L10 21l8-11h-5.500z"/>', minuteur: '<circle cx="12" cy="13.500" r="7"/><path d="M12 9.500v4l2.500 1.800M9.500 3.500h5"/>',
  };
  const NOMS = { film: "Film", manette: "Manette", bureau: "Écran", lune: "Lune", musique: "Musique", soleil: "Soleil", cafe: "Café", etoile: "Étoile", maison: "Maison", eclair: "Éclair" };
  const trait = (n, c) => { const s = mk("span", c || ""); s.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TR[n] || TR.etoile}</svg>`; return s; };
  const PC = { eteindre: "s'éteint", veille: "se met en veille", redemarrer: "redémarre" };
  let d = { items: [], steps: {}, icons: [], power: null };
  const charge = async () => { const r = await call("GET", "/pc/scenes"); if (r.items) { d = r; compte(); } return d; };

  // ---------- compte à rebours, visible partout ----------
  let pill = null, tic = 0;
  function compte() {
    clearInterval(tic); const p = d.power;
    if (!p) { pill && pill.remove(); pill = null; return peint(); }
    if (!pill) { pill = mk("div", "tl-pill sc-pill"); pill.setAttribute("role", "status"); pill.append(mk("span"), bouton("Annuler", async () => { await call("POST", "/pc/timer", { what: "annuler" }); say("Minuteur annulé.", "success"); await charge(); }, "btn-sm")); document.body.append(pill); }
    const maj = () => { const s = Math.max(0, Math.round(p.at - Date.now() / 1000)); pill.firstChild.textContent = `Ce PC ${PC[p.what] || "s'arrête"} dans ${s > 90 ? Math.round(s / 60) + " min" : s + " s"}`; pill.classList.toggle("vite", s <= 60); if (!s) { clearInterval(tic); setTimeout(charge, 3000); } };
    maj(); tic = setInterval(maj, 1000); peint();
  }

  // ---------- Contrôle : la rangée de scènes ----------
  const phrase = (st) => { const v = st.value, k = st.do; return { volume_set: `volume ${v} %`, app_open: `ouvrir ${v}`, app_close: `fermer ${v}`, open_url: "ouvrir un lien", desk: v ? "personnage affiché" : "personnage rangé", awake: v ? "écran allumé" : "veille normale", free: "carte graphique libérée", media_pause: "musique en pause", media_play: "lecture", show_desktop: "bureau", lock_pc: "verrouillé", timer: `${{ eteindre: "arrêt", veille: "veille", redemarrer: "redémarrage" }[st.what]} dans ${v} min` }[k] || k; };
  const majuscule = (t) => t && t[0].toUpperCase() + t.slice(1);
  function tuile(ic, nom, detail, on, ...droite) { const t = mk("article", "ctl-tile sc-tile" + (on ? " on" : "")), i = trait(ic, "ctl-icon"), x = mk("div", "ctl-text"), r = mk("div", "ctl-right"); x.append(mk("strong", "", nom), mk("span", "", detail)); r.append(...droite); t.append(i, x, r); return t; }
  const hote = document.getElementById("ctl-groups");
  function peint() {
    if (!hote || !hote.children.length || !d.items.length && !d.icons.length) return;
    let sec = hote.querySelector(".sc-sec"); const neuf = !sec; if (neuf) sec = mk("section", "ctl-group sc-sec");
    const h = mk("div", "sc-tete"); h.append(mk("h3", "", "Scènes"), bouton("Modifier", editer, "btn-ghost-sm"));
    const g = mk("div", "ctl-grid"), p = d.power;
    d.items.forEach(x => g.append(tuile(x.icon, x.name, majuscule(x.steps.map(phrase).join(", ")), false, bouton("Lancer", () => lance(x)))));
    g.append(tuile("minuteur", "Minuteur d'arrêt", p ? `Ce PC ${PC[p.what]} à ${new Date(p.at * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}.` : "Éteindre ou mettre en veille plus tard.", !!p, bouton(p ? "Changer" : "Régler", minuteur)));
    sec.replaceChildren(h, g); if (neuf) hote.prepend(sec);
  }
  async function lance(x) { const r = await call("POST", "/pc/scenes/run", { id: x.id }); if (!r.ok) return say(r.error || "La scène n'a pas pu se lancer.", "error"); say(r.message, r.failed && r.failed.length ? "error" : "success"); await charge(); }
  if (hote) new MutationObserver(() => { if (hote.children.length && !hote.querySelector(".sc-sec")) { d.icons.length ? peint() : charge(); } }).observe(hote, { childList: true });

  // ---------- fenêtres ----------
  function fenetre(titre, corps, large) {
    const m = mk("div", "arena ch-dlg visible cp-dlg sc-dlg" + (large ? " large" : "")), b = mk("div", "ar-box ch-box"), h = mk("div", "ar-head"), avant = document.activeElement; m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true"); m.setAttribute("aria-label", titre);
    const ferme = () => { document.removeEventListener("keydown", esc, true); m.remove(); avant && avant.focus && avant.focus(); }, esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); ferme(); } }; document.addEventListener("keydown", esc, true);
    const x = mk("button", "ar-x", "×"); x.type = "button"; x.setAttribute("aria-label", "Fermer"); x.onclick = ferme; h.append(mk("h2", "", titre), x); const c = mk("div", "ch-body sc-corps"); b.append(h, c); m.append(b); m.addEventListener("pointerdown", (e) => { if (e.target === m) ferme(); }); document.body.append(m); corps(c, ferme); (c.querySelector("input, select, button") || x).focus(); return m;
  }
  function minuteur() {
    fenetre("Minuteur d'arrêt", (c, ferme) => {
      let quoi = (d.power || {}).what || "eteindre"; const seg = mk("div", "sc-seg"); seg.setAttribute("role", "group"); const s = () => seg.replaceChildren(...[["eteindre", "Éteindre"], ["veille", "Mettre en veille"], ["redemarrer", "Redémarrer"]].map(([k, t]) => { const b = mk("button", quoi === k ? "on" : "", t); b.type = "button"; b.setAttribute("aria-pressed", String(quoi === k)); b.onclick = () => { quoi = k; s(); }; return b; })); s();
      const pose = async (m) => { const r = await call("POST", "/pc/timer", { what: quoi, minutes: m }); if (!r.ok) return say(r.error, "error"); ferme(); await charge(); }, g = mk("div", "sc-min"); [15, 30, 45, 60, 90, 120].forEach(m => g.append(bouton(m < 60 ? m + " min" : m === 90 ? "1 h 30" : m / 60 + " h", () => pose(m), "btn-secondary")));
      const l = mk("div", "sc-autre"), n = mk("input"); n.type = "number"; n.min = 1; n.max = 720; n.placeholder = "Autre durée, en minutes"; n.setAttribute("aria-label", "Autre durée, en minutes"); n.addEventListener("keydown", (e) => { if (e.key === "Enter" && +n.value) pose(+n.value); }); l.append(n, bouton("Régler", () => +n.value ? pose(+n.value) : n.focus(), "btn-sm"));
      c.append(seg, g, l, mk("p", "sc-note", "NoctysAI doit rester ouvert. Une minute avant, un message te prévient et tu peux annuler. Un document pas enregistré retient Windows : rien n'est perdu.")); if (d.power) c.append(bouton("Annuler le minuteur en cours", async () => { await call("POST", "/pc/timer", { what: "annuler" }); ferme(); await charge(); }, "btn-danger-ghost btn-sm"));
    });
  }
  function valeur(st, info, change) {      // le champ qui va avec l'étape
    const k = info.value; if (!k) return mk("span", "sc-vide");
    if (k === "pourcent") { const w = mk("span", "sc-vol"), i = mk("input"), o = mk("output", "", (st.value ?? 50) + " %"); i.type = "range"; i.min = 0; i.max = 100; i.step = 5; i.value = st.value ?? 50; st.value = +i.value; i.setAttribute("aria-label", "Volume"); i.oninput = () => { st.value = +i.value; o.textContent = i.value + " %"; change(); }; w.append(i, o); return w; }
    if (k === "oui") { const s = mk("select"); s.setAttribute("aria-label", info.label); [["1", st.do === "desk" ? "Afficher" : "Oui"], ["", st.do === "desk" ? "Ranger" : "Non"]].forEach(([v, t]) => { const o = mk("option", "", t); o.value = v; s.append(o); }); s.value = st.value ? "1" : ""; st.value = !!st.value; s.onchange = () => { st.value = !!s.value; change(); }; return s; }
    if (k === "minuteur") { const w = mk("span", "sc-vol"), s = mk("select"), n = mk("input"); s.setAttribute("aria-label", "À la fin"); [["veille", "Veille"], ["eteindre", "Éteindre"], ["redemarrer", "Redémarrer"]].forEach(([v, t]) => { const o = mk("option", "", t); o.value = v; s.append(o); }); s.value = st.what = st.what || "veille"; s.onchange = () => { st.what = s.value; change(); }; n.type = "number"; n.min = 1; n.max = 720; n.value = st.value = st.value || 30; n.setAttribute("aria-label", "Minutes"); n.oninput = () => { st.value = +n.value || 1; change(); }; w.append(s, n, mk("span", "", "min")); return w; }
    const i = mk("input"); i.type = k === "lien" ? "url" : "text"; i.value = st.value || ""; i.placeholder = k === "lien" ? "https://…" : "Nom dans le menu Démarrer"; i.setAttribute("aria-label", i.placeholder); i.oninput = () => { st.value = i.value; change(); }; return i;
  }
  function editer() {
    const items = JSON.parse(JSON.stringify(d.items)); let ouvert = 0;
    fenetre("Mes scènes", (c, ferme) => {
      const corps = mk("div", "sc-liste"), bas = mk("div", "sc-bas"); let change = false;
      const peins = () => corps.replaceChildren(...items.map((x, n) => {
        const a = mk("article", "sc-une" + (n === ouvert ? " ouverte" : "")), t = mk("button", "sc-nom"); t.type = "button"; t.setAttribute("aria-expanded", String(n === ouvert)); t.append(trait(x.icon), mk("b", "", x.name || "Sans nom"), mk("small", "", x.steps.map(phrase).join(", ") || "Aucune étape")); t.onclick = () => { ouvert = n === ouvert ? -1 : n; peins(); }; a.append(t); if (n !== ouvert) return a;
        const f = mk("div", "sc-edit"), l1 = mk("div", "sc-l"), nom = mk("input"), ic = mk("div", "sc-icones"); nom.value = x.name; nom.maxLength = 40; nom.setAttribute("aria-label", "Nom de la scène"); nom.oninput = () => { x.name = nom.value; change = true; $1(t, "b").textContent = x.name || "Sans nom"; };
        d.icons.forEach(k => { const b = mk("button", x.icon === k ? "on" : ""); b.type = "button"; b.setAttribute("aria-label", NOMS[k] || k); b.setAttribute("aria-pressed", String(x.icon === k)); b.append(trait(k)); b.onclick = () => { x.icon = k; change = true; peins(); }; ic.append(b); }); l1.append(nom, ic); f.append(l1);
        x.steps.forEach((st, i) => { const r = mk("div", "sc-etape"), s = mk("select"); s.setAttribute("aria-label", "Étape " + (i + 1)); for (const [k, v] of Object.entries(d.steps)) { const o = mk("option", "", v.label); o.value = k; s.append(o); } s.value = st.do; s.onchange = () => { x.steps[i] = { do: s.value }; change = true; peins(); };
          const haut = mk("button", "sc-b", "↑"), x_ = mk("button", "sc-b", "×"); haut.type = x_.type = "button"; haut.setAttribute("aria-label", "Monter"); x_.setAttribute("aria-label", "Retirer cette étape"); haut.disabled = !i; haut.onclick = () => { [x.steps[i - 1], x.steps[i]] = [x.steps[i], x.steps[i - 1]]; change = true; peins(); }; x_.onclick = () => { x.steps.splice(i, 1); change = true; peins(); };
          r.append(s, valeur(st, d.steps[st.do] || {}, () => { change = true; }), haut, x_); f.append(r); });
        const l2 = mk("div", "sc-l"); l2.append(bouton("Ajouter une étape", () => { x.steps.push({ do: "volume_set", value: 50 }); change = true; peins(); }, "btn-ghost-sm"), bouton("Supprimer la scène", () => { items.splice(n, 1); ouvert = -1; change = true; peins(); }, "btn-danger-ghost btn-sm")); f.append(l2); a.append(f); return a;
      }));
      peins(); bas.append(bouton("Nouvelle scène", () => { items.push({ name: "Nouvelle scène", icon: "etoile", steps: [{ do: "volume_set", value: 50 }] }); ouvert = items.length - 1; change = true; peins(); corps.lastChild.scrollIntoView({ block: "nearest" }); }), bouton("Scènes d'origine", async () => { if (!confirm("Remettre les quatre scènes d'origine ? Les tiennes seront effacées.")) return; await call("POST", "/pc/scenes/reset"); ferme(); await charge(); }, "btn-ghost-sm"), mk("span", "sc-vide"),
        bouton("Enregistrer", async () => { const r = await call("POST", "/pc/scenes/save", { items }); if (!r.ok) return say(r.error || "Pas enregistré.", "error"); const perdu = items.length - r.items.length; say(perdu ? `Enregistré, sauf ${perdu === 1 ? "une scène vide" : perdu + " scènes vides"}.` : "Scènes enregistrées.", "success"); ferme(); await charge(); }, "btn-sm"));
      c.append(corps, bas);
    }, true);
  }
  const $1 = (r, s) => r.querySelector(s);

  window.addEventListener("agent-ui", (e) => {
    const m = e.detail || {};
    if (m.kind === "scene" && m.power !== undefined) { d.power = m.power; compte(); }
    if (m.kind === "power") { d.power = { what: m.what, at: m.at }; compte(); say(m.text); if (typeof notify === "function") notify("Minuteur d'arrêt", m.text); }
  });
  window.Scenes = { open: editer, timer: minuteur, load: charge, run: (n) => { const x = d.items.find(i => i.id === n || i.name === n); return x && lance(x); }, list: () => d.items };
  setTimeout(charge, 2500);
})();
