// ===================================================================================
// Sûreté : un seul endroit pour dormir tranquille.
//  - indice de sûreté (anneau) + actions rapides
//  - sauvegardes .noctys (auto chaque jour, portables chiffrées, restauration)
//  - coffre verrouillé par code PIN (l'IA attend que tu déverrouilles)
//  - modes : invité, hors ligne, économie d'énergie
//  - check-up avec « Réparer », journal d'activité de l'IA, rapport de test anonymisé
// ===================================================================================
(function () {
  const root = document.getElementById("sf-root");
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const api = async (m, u, b, raw) => {
    const r = await fetch(u, { method: m, headers: Object.assign({ "X-Agent-UI": "1" }, raw ? {} : { "Content-Type": "application/json" }), body: raw || (b ? JSON.stringify(b) : undefined) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok && !j.error) j.error = `Erreur ${r.status}`;
    return j;
  };
  const say = (m, k) => typeof toast === "function" && toast(m, k || "info");
  const size = (n) => n > 1e9 ? (n / 1e9).toFixed(1).replace(".", ",") + " Go" : n > 1e6 ? (n / 1e6).toFixed(1).replace(".", ",") + " Mo" : Math.max(1, Math.round(n / 1e3)) + " Ko";
  const ago = (t) => { const s = Date.now() / 1000 - t; return s < 90 ? "à l'instant" : s < 3600 ? `il y a ${Math.round(s / 60)} min` : s < 86400 ? `il y a ${Math.round(s / 3600)} h` : `il y a ${Math.round(s / 86400)} j`; };
  const CAT = { fichiers: ["📄", "#3fa7ff"], web: ["🌐", "#22c3a6"], comptes: ["🔑", "#f4c542"], commandes: ["⌨", "#ff8a4c"], vm: ["🖥", "#b07cff"],
    "mémoire": ["🧠", "#ef5da8"], extensions: ["🧩", "#7c6cff"], "e-mails": ["✉", "#8bd450"], PC: ["🖱", "#5ec8f2"], "téléphone": ["📱", "#9aa7ff"], autre: ["•", "#8a8aa0"] };
  let S = null, diag = null, auditF = { q: "", cat: "", days: 7, errors: false }, tick = null;

  // ---------------------------------------------------------------- squelette
  function build() {
    root.innerHTML = `
      <section class="sf-hero">
        <div class="sf-ring" aria-hidden="true"><svg viewBox="0 0 120 120"><defs><linearGradient id="sfg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--accent)"/><stop offset="1" stop-color="#22c3a6"/></linearGradient></defs>
          <circle cx="60" cy="60" r="50" class="sf-ring-bg"/><circle cx="60" cy="60" r="50" class="sf-ring-fg" stroke="url(#sfg)"/></svg>
          <div class="sf-ring-t"><b class="sf-score">–</b><span>sûreté</span></div></div>
        <div class="sf-hero-t"><h1>Sûreté</h1><p class="sf-verdict">Vérification…</p><div class="sf-facts"></div>
          <div class="sf-quick"></div></div>
      </section>
      <div class="sf-grid">
        <section class="sf-card sf-backup"><header><span class="sf-ic">💾</span><div><h2>Sauvegardes</h2><p>Mémoire, conversations, comptes chiffrés, chambre, voix, thèmes, réglages.</p></div></header><div class="sf-body"></div></section>
        <section class="sf-card sf-vault"><header><span class="sf-ic">🔐</span><div><h2>Coffre</h2><p>Un code pour voir un mot de passe et pour laisser l'IA utiliser tes comptes.</p></div></header><div class="sf-body"></div></section>
        <section class="sf-card sf-modes"><header><span class="sf-ic">🎚</span><div><h2>Modes</h2><p>Qui utilise l'IA, ce qui sort sur Internet, ce que consomme ta carte graphique.</p></div></header><div class="sf-body"></div></section>
        <section class="sf-card sf-check"><header><span class="sf-ic">🩺</span><div><h2>Check-up</h2><p>Tout vérifier, et réparer en un clic ce qui peut l'être.</p></div></header><div class="sf-body"></div></section>
        <section class="sf-card sf-audit sf-wide"><header><span class="sf-ic">🧾</span><div><h2>Journal de l'IA</h2><p>Tout ce que l'IA a fait : fichiers, sites, comptes, commandes. Jamais les secrets.</p></div></header><div class="sf-body"></div></section>
        <section class="sf-card sf-report sf-wide"><header><span class="sf-ic">🧪</span><div><h2>Rapport de test</h2><p>Coche ce que tu as essayé, note ce qui cloche : un fichier anonymisé à envoyer pour corriger.</p></div></header><div class="sf-body"></div></section>
      </div>`;
  }

  // ---------------------------------------------------------------- données
  async function load() {
    S = await api("GET", "/safety/status");
    if (S.error) return;
    paintHero(); paintBackup(); paintVault(); paintModes(); paintAudit(); if (!root.querySelector(".sf-report .sf-body").childElementCount) paintReport();
    if (!diag) paintCheck();
    guestBanner();
  }
  function score() {
    let s = 0; const tips = [];
    const last = (S.backups || [])[0];
    if (last && Date.now() / 1000 - last.date < 26 * 3600) s += 30; else tips.push("faire une sauvegarde");
    if (S.auto_backup) s += 10; else tips.push("activer la sauvegarde quotidienne");
    if (S.lock.enabled) s += 25; else tips.push("mettre un code au coffre");
    const ratio = diag ? diag.ok / Math.max(1, diag.total) : 0.8;
    s += Math.round(25 * ratio);
    if (diag && diag.ok < diag.total) tips.push(`régler ${diag.total - diag.ok} point(s) du check-up`);
    s += S.audit.errors > 20 ? 2 : 10;
    return { s: Math.min(100, s), tips };
  }
  function paintHero() {
    const { s, tips } = score();
    const fg = root.querySelector(".sf-ring-fg"); const C = 2 * Math.PI * 50;
    fg.style.strokeDasharray = C; fg.style.strokeDashoffset = C * (1 - s / 100);
    root.querySelector(".sf-score").textContent = s;
    root.querySelector(".sf-ring").dataset.level = s >= 80 ? "ok" : s >= 50 ? "mid" : "low";
    root.querySelector(".sf-verdict").textContent = s >= 85 ? "Tout est sous contrôle." : "Pour être tranquille : " + tips.slice(0, 3).join(", ") + ".";
    const f = root.querySelector(".sf-facts"); f.innerHTML = "";
    const last = (S.backups || [])[0];
    [[last ? "Sauvegarde " + ago(last.date) : "Aucune sauvegarde", last ? "ok" : "warn"],
     [S.lock.enabled ? (S.lock.locked ? "Coffre verrouillé" : "Coffre ouvert") : "Coffre sans code", S.lock.enabled ? "ok" : "warn"],
     [`${S.audit.total} action${S.audit.total > 1 ? "s" : ""} de l'IA cette semaine`, S.audit.errors ? "mid" : "ok"],
     [S.guest ? "Mode invité" : S.offline ? "Hors ligne" : "En ligne", S.guest ? "mid" : "ok"]].forEach(([t, k]) => f.appendChild(el("span", "sf-fact " + k, t)));
    const q = root.querySelector(".sf-quick"); q.innerHTML = "";
    const b = (ic, t, fn, cls) => { const x = el("button", "sf-qbtn" + (cls ? " " + cls : "")); x.type = "button"; x.append(el("span", "", ic), el("b", "", t)); x.addEventListener("click", fn); q.appendChild(x); return x; };
    b("💾", "Sauvegarder maintenant", (e) => createBackup(e.currentTarget, {}));
    if (S.lock.enabled) b(S.lock.locked ? "🔓" : "🔒", S.lock.locked ? "Déverrouiller" : "Verrouiller le coffre", () => S.lock.locked ? unlockPrompt() : lockNow());
    b(S.guest ? "🚪" : "🕶", S.guest ? "Quitter le mode invité" : "Mode invité", () => setGuest(!S.guest), S.guest ? "on" : "");
    b("🩺", "Lancer le check-up", () => paintCheck(true));
  }

  // ---------------------------------------------------------------- sauvegardes
  async function createBackup(btn, opts) {
    if (btn) { btn.disabled = true; btn.classList.add("busy"); }
    const r = await api("POST", "/safety/backup/create", opts);
    if (btn) { btn.disabled = false; btn.classList.remove("busy"); }
    if (r.error) return say(r.error, "error");
    say(`Sauvegarde créée : ${r.files} fichiers, ${size(r.size)}${opts.passphrase ? ", portable et chiffrée" : ""}.`, "success");
    load();
  }
  async function download(name) {
    const r = await fetch("/safety/backup/file/" + encodeURIComponent(name), { headers: { "X-Agent-UI": "1" } });
    if (!r.ok) return say("Téléchargement impossible.", "error");
    const a = el("a"); a.href = URL.createObjectURL(await r.blob()); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  function paintBackup() {
    const b = root.querySelector(".sf-backup .sf-body"); b.innerHTML = "";
    const auto = el("label", "sf-switch"); const ai = el("input"); ai.type = "checkbox"; ai.checked = !!S.auto_backup;
    ai.addEventListener("change", async () => { await api("POST", "/safety/settings", { auto_backup: ai.checked }); load(); });
    auto.append(ai, el("i"), el("span", "", "Sauvegarde automatique chaque jour (les 7 dernières sont gardées)"));
    b.appendChild(auto);
    // créer
    const make = el("div", "sf-make");
    const ws = el("label", "sf-check"); const wi = el("input"); wi.type = "checkbox"; ws.append(wi, el("span", "", "Inclure le workspace (tes fichiers de travail)"));
    const port = el("label", "sf-check"); const pi = el("input"); pi.type = "checkbox"; port.append(pi, el("span", "", "Pour un autre PC (mots de passe rechiffrés avec une phrase secrète)"));
    const pass = el("input", "sf-input"); pass.type = "password"; pass.placeholder = "Phrase secrète (8 caractères au moins, à ne pas oublier)"; pass.hidden = true; pass.autocomplete = "new-password";
    if (!S.crypto) { pi.disabled = true; port.title = "Module de chiffrement manquant : relance Setup-NoctysAI."; }
    pi.addEventListener("change", () => { pass.hidden = !pi.checked; if (pi.checked) pass.focus(); });
    const go = el("button", "btn-sm", "Créer une sauvegarde"); go.type = "button";
    go.addEventListener("click", () => { if (pi.checked && pass.value.length < 8) { say("Phrase secrète : 8 caractères au moins.", "error"); return pass.focus(); } createBackup(go, { workspace: wi.checked, passphrase: pi.checked ? pass.value : "" }); });
    make.append(ws, port, pass, go); b.appendChild(make);
    // liste
    const list = el("ol", "sf-blist");
    const items = S.backups || [];
    if (!items.length) list.appendChild(el("li", "sf-empty", "Pas encore de sauvegarde : la première se fait toute seule dans la minute, ou clique « Créer »."));
    items.slice(0, 8).forEach(x => {
      const li = el("li");
      const t = el("div", "sf-bt"); t.append(el("b", "", new Date(x.date * 1000).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })),
        el("small", "", [size(x.size), `${x.files} fichiers`, x.version ? "v" + x.version : ""].filter(Boolean).join(" · ")));
      const tags = el("span", "sf-btags"); if (x.auto) tags.appendChild(el("i", "auto", "auto")); if (x.portable) tags.appendChild(el("i", "port", "portable")); if (x.workspace) tags.appendChild(el("i", "ws", "workspace"));
      const acts = el("span", "sf-bacts");
      const mk = (txt, title, fn, cls) => { const k = el("button", cls || "btn-ghost-sm", txt); k.type = "button"; k.title = title; k.addEventListener("click", fn); acts.appendChild(k); };
      mk("⤓", "Télécharger (à garder sur une clé USB ou un cloud)", () => download(x.name));
      mk("Restaurer", "Revenir à cet état (l'état actuel est d'abord sauvegardé)", () => restore({ name: x.name, portable: x.portable }));
      mk("✕", "Supprimer cette sauvegarde", async () => { if (!confirm("Supprimer cette sauvegarde ?")) return; await api("POST", "/safety/backup/delete", { name: x.name }); load(); });
      li.append(t, tags, acts); list.appendChild(li);
    });
    b.appendChild(list);
    // restaurer depuis un fichier
    const drop = el("label", "sf-drop"); const fi = el("input"); fi.type = "file"; fi.accept = ".noctys,.zip"; fi.hidden = true;
    drop.append(fi, el("span", "", "⤒"), el("b", "", "Restaurer depuis un fichier .noctys"), el("small", "", "Glisse-le ici, ou clique. Tout ce que tu as maintenant est d'abord sauvegardé."));
    const pick = async (f) => { if (!f) return; const buf = await f.arrayBuffer(); const info = await api("POST", "/safety/backup/inspect", null, buf);
      if (info.error) return say(info.error, "error"); restore({ data: buf, portable: info.manifest.portable, label: f.name, info }); };
    fi.addEventListener("change", () => pick(fi.files[0]));
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); }); drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); pick(e.dataTransfer.files[0]); });
    b.appendChild(drop);
    b.appendChild(el("p", "sf-note", "Les sauvegardes sont dans « " + (S.backup_dir || "sauvegardes") + " ». Les mots de passe y restent chiffrés : une sauvegarde normale ne s'ouvre que sur ce PC avec ta session Windows, une sauvegarde « pour un autre PC » avec ta phrase secrète."));
  }
  function restore(o) {
    dialog("Restaurer cette sauvegarde ?", (box, close) => {
      box.appendChild(el("p", "", "Tes conversations, ta mémoire, tes comptes et tes réglages reviennent à cet état. Ce que tu as maintenant est sauvegardé juste avant (sauvegarde « auto »), tu peux donc revenir en arrière."));
      let pass = null;
      if (o.portable) { pass = el("input", "sf-input"); pass.type = "password"; pass.placeholder = "Phrase secrète de cette sauvegarde"; box.appendChild(pass); setTimeout(() => pass.focus(), 50); }
      const go = el("button", "btn-sm", "Restaurer"); go.type = "button";
      go.addEventListener("click", async () => {
        go.disabled = true; go.textContent = "Restauration…";
        const h = { "X-Agent-UI": "1" };
        if (pass) h["X-Noctys-Pass"] = btoa(unescape(encodeURIComponent(pass.value)));
        if (o.name) h["X-Noctys-Name"] = o.name;
        const r = await (await fetch("/safety/backup/restore", { method: "POST", headers: h, body: o.data || "" })).json().catch(() => ({ error: "Serveur injoignable." }));
        if (r.error) { say(r.error, "error"); go.disabled = false; go.textContent = "Restaurer"; return; }
        close(); say(`Restauré (${r.files} fichiers). Redémarre NoctysAI pour tout recharger.`, "success"); load();
      });
      return go;
    });
  }

  // ---------------------------------------------------------------- coffre
  function paintVault() {
    const b = root.querySelector(".sf-vault .sf-body"); b.innerHTML = "";
    const L = S.lock;
    const state = el("div", "sf-lockstate " + (!L.enabled ? "none" : L.locked ? "locked" : "open"));
    state.append(el("span", "sf-lockic", !L.enabled ? "🔓" : L.locked ? "🔒" : "🔓"),
      el("div", "", null));
    const st = state.lastChild;
    st.append(el("b", "", !L.enabled ? "Pas de code" : L.locked ? "Verrouillé" : "Ouvert"),
      el("small", "sf-count", !L.enabled ? "Tout le monde qui utilise ce PC peut voir tes mots de passe." : L.locked ? "Les mots de passe sont cachés et l'IA attend ton code." : ""));
    b.appendChild(state);
    clearInterval(tick);
    if (L.enabled && !L.locked) tick = setInterval(() => { const left = Math.max(0, Math.round(L.until - Date.now() / 1000)); const c = b.querySelector(".sf-count");
      if (c) c.textContent = left ? `Se reverrouille tout seul dans ${Math.floor(left / 60)} min ${String(left % 60).padStart(2, "0")} s.` : "Verrouillé."; if (!left) { clearInterval(tick); load(); } }, 1000);
    const row = el("div", "sf-row");
    const btn = (t, fn, cls) => { const x = el("button", cls || "btn-secondary btn-sm", t); x.type = "button"; x.addEventListener("click", fn); row.appendChild(x); return x; };
    if (!L.enabled) btn("Choisir un code", () => pinDialog(false), "btn-sm");
    else {
      if (L.locked) btn("Déverrouiller", unlockPrompt, "btn-sm"); else btn("Verrouiller maintenant", lockNow, "btn-sm");
      btn("Changer le code", () => pinDialog(true));
      btn("Retirer le code", () => pinDialog(true, true), "btn-ghost-sm");
    }
    b.appendChild(row);
    if (L.enabled) {
      const sl = el("label", "sf-slider"); const r = el("input"); r.type = "range"; r.min = 1; r.max = 120; r.value = L.minutes;
      const o = el("output", "", L.minutes + " min"); r.addEventListener("input", () => o.textContent = r.value + " min");
      r.addEventListener("change", async () => { await api("POST", "/safety/lock/settings", { minutes: +r.value }); load(); });
      sl.append(el("span", "", "Se reverrouille après"), r, o); b.appendChild(sl);
      const ai = el("label", "sf-switch"); const ci = el("input"); ci.type = "checkbox"; ci.checked = L.ai_needs_unlock;
      ci.addEventListener("change", async () => { await api("POST", "/safety/lock/settings", { ai: ci.checked }); load(); });
      ai.append(ci, el("i"), el("span", "", "Coffre verrouillé = l'IA ne peut pas utiliser tes comptes (elle te demande le code)")); b.appendChild(ai);
    }
    b.appendChild(el("p", "sf-note", "Le code est gardé haché sur ton PC (jamais en clair). 5 erreurs = 1 minute d'attente. Windows Hello n'est pas proposé : les navigateurs ne l'autorisent pas sur l'adresse 127.0.0.1 de l'app."));
  }
  function pinDialog(change, remove) {
    dialog(remove ? "Retirer le code du coffre" : change ? "Changer le code" : "Choisir un code pour le coffre", (box, close) => {
      const mk = (ph) => { const i = el("input", "sf-input sf-pin"); i.type = "password"; i.inputMode = "numeric"; i.maxLength = 12; i.placeholder = ph; i.autocomplete = "off"; box.appendChild(i); return i; };
      const old = change ? mk("Code actuel") : null;
      const a = remove ? null : mk("Nouveau code (4 à 12 chiffres)"), c = remove ? null : mk("Le même, encore une fois");
      setTimeout(() => (old || a).focus(), 50);
      const go = el("button", remove ? "btn-danger-ghost btn-sm" : "btn-sm", remove ? "Retirer le code" : "Enregistrer"); go.type = "button";
      go.addEventListener("click", async () => {
        if (!remove && a.value !== c.value) return say("Les deux codes ne sont pas pareils.", "error");
        const r = await api("POST", "/safety/lock/pin", { pin: remove ? "" : a.value, old: old ? old.value : "", minutes: S.lock.minutes || 15, ai: S.lock.ai_needs_unlock !== false });
        if (r.error) return say(r.error, "error");
        close(); say(r.result, "success"); load();
      });
      box.addEventListener("keydown", (e) => { if (e.key === "Enter") go.click(); });
      return go;
    });
  }
  async function lockNow() { await api("POST", "/safety/lock/lock"); say("Coffre verrouillé.", "success"); load(); }
  let unlocking = null;
  function unlockPrompt(reason) {
    if (unlocking) return unlocking;
    unlocking = new Promise((resolve) => {
      dialog("Déverrouiller le coffre", (box, close) => {
        if (reason) box.appendChild(el("p", "", reason));
        const dots = el("div", "sf-dots"); for (let i = 0; i < 6; i++) dots.appendChild(el("i"));
        const i = el("input", "sf-input sf-pin sf-pin-big"); i.type = "password"; i.inputMode = "numeric"; i.maxLength = 12; i.placeholder = "Code"; i.autocomplete = "off";
        i.addEventListener("input", () => [...dots.children].forEach((d, k) => d.classList.toggle("on", k < i.value.length)));
        box.append(dots, i); setTimeout(() => i.focus(), 50);
        const go = el("button", "btn-sm", "Déverrouiller"); go.type = "button";
        go.addEventListener("click", async () => {
          const r = await api("POST", "/safety/lock/unlock", { pin: i.value });
          if (r.error) { say(r.error, "error"); i.value = ""; dots.classList.remove("shake"); void dots.offsetWidth; dots.classList.add("shake"); [...dots.children].forEach(d => d.classList.remove("on")); return; }
          close(true); say("Coffre ouvert.", "success"); if (S) load();
        });
        i.addEventListener("keydown", (e) => { if (e.key === "Enter") go.click(); });
        return go;
      }, (ok) => { unlocking = null; resolve(!!ok); });
    });
    return unlocking;
  }

  // ---------------------------------------------------------------- modes
  async function setGuest(on) {
    if (on && !confirm("Mode invité : une conversation à part, sans ta mémoire, tes comptes, tes e-mails ni ton profil. Tout est effacé en sortant. Continuer ?")) return;
    const r = await api("POST", "/safety/guest", { on });
    if (r.error) return say(r.error, "error");
    say(on ? "Mode invité : rien de ce qui se dit ici ne sera gardé." : "Mode invité terminé : la session a été effacée.", "success");
    try { if (typeof refreshConversations === "function") await refreshConversations();
      if (r.conversation && typeof loadConversationMessages === "function") { const sel = document.getElementById("conversation-select"); if (sel) sel.value = r.conversation; await loadConversationMessages(r.conversation); } } catch (_) {}
    document.dispatchEvent(new CustomEvent("conversations-changed"));
    load();
  }
  function guestBanner() {
    let ban = document.getElementById("sf-guest-ban");
    if (!S || !S.guest) { if (ban) ban.remove(); document.documentElement.classList.remove("guest-mode"); return; }
    document.documentElement.classList.add("guest-mode");
    if (ban) return;
    ban = el("div", "sf-guest-ban"); ban.id = "sf-guest-ban"; ban.setAttribute("role", "status");
    ban.append(el("span", "", "🕶"), el("b", "", "Mode invité"), el("small", "", "rien n'est retenu, comptes et mémoire coupés"));
    const q = el("button", "btn-ghost-sm", "Quitter"); q.type = "button"; q.addEventListener("click", () => setGuest(false)); ban.appendChild(q);
    document.body.appendChild(ban);
  }
  function paintModes() {
    const b = root.querySelector(".sf-modes .sf-body"); b.innerHTML = "";
    const mode = (ic, title, desc, on, fn, extra) => {
      const m = el("div", "sf-mode" + (on ? " on" : ""));
      const t = el("div", "sf-mode-t"); t.append(el("span", "sf-mode-ic", ic), (() => { const d = el("div"); d.append(el("b", "", title), el("small", "", desc)); return d; })());
      m.appendChild(t);
      if (fn) { const sw = el("label", "sf-switch big"); const i = el("input"); i.type = "checkbox"; i.checked = on; i.setAttribute("aria-label", title); i.addEventListener("change", () => fn(i.checked)); sw.append(i, el("i")); m.appendChild(sw); }
      if (extra) m.appendChild(extra);
      b.appendChild(m);
    };
    mode("🕶", "Mode invité", "Pour quelqu'un d'autre sur ton PC : conversation à part, sans ta mémoire ni tes comptes, effacée en sortant.", S.guest, setGuest);
    mode("✈", "Hors ligne garanti", "Rien ne sort sur Internet : outils web coupés, modèles en ligne remplacés par ton modèle local.", S.offline,
      async (v) => { if (window.Offline) await window.Offline.set(v); load(); });
    const sel = el("select", "sf-select"); sel.setAttribute("aria-label", "Économie d'énergie");
    [[0, "Jamais"], [5, "après 5 min"], [15, "après 15 min"], [30, "après 30 min"], [60, "après 1 h"]].forEach(([v, n]) => { const o = el("option", "", n); o.value = v; sel.appendChild(o); });
    sel.value = String(S.idle_unload || 0);
    sel.addEventListener("change", async () => { await api("POST", "/safety/settings", { idle_unload: +sel.value }); say(+sel.value ? "Le modèle libérera la carte graphique quand tu ne t'en sers pas." : "Le modèle reste chargé.", "success"); load(); });
    mode("🌙", "Économie d'énergie", "Libère la carte graphique quand tu ne parles pas à l'IA (pour jouer, par exemple). Elle se recharge toute seule à ton prochain message.", !!S.idle_unload, null, sel);
  }

  // ---------------------------------------------------------------- check-up
  async function paintCheck(run) {
    const b = root.querySelector(".sf-check .sf-body");
    if (!run && !diag) { b.innerHTML = ""; const go = el("button", "btn-sm", "Lancer le check-up"); go.type = "button"; go.addEventListener("click", () => paintCheck(true)); b.append(el("p", "sf-note", "Vérifie l'IA, les modèles, la carte graphique, Docker, la VM, Internet, les voix, les extensions, les comptes et le disque."), go); return; }
    if (run) { b.innerHTML = ""; const w = el("div", "sf-scan"); w.append(el("i"), el("span", "", "Vérification en cours…")); b.appendChild(w); diag = await api("GET", "/system/diagnostic"); paintHero(); }
    b.innerHTML = "";
    const head = el("div", "sf-chead"); head.append(el("b", "", `${diag.ok}/${diag.total}`), el("span", "", diag.ok === diag.total ? "Tout est en ordre." : "Points à regarder :"));
    const fixable = (diag.checks || []).filter(c => c.status !== "ok" && c.repair);
    if (fixable.length > 1) { const all = el("button", "btn-sm", `Tout réparer (${fixable.length})`); all.type = "button"; all.addEventListener("click", async () => { all.disabled = true; for (const c of fixable) await repair(c, null); paintCheck(true); }); head.appendChild(all); }
    const again = el("button", "btn-ghost-sm", "Relancer"); again.type = "button"; again.addEventListener("click", () => paintCheck(true)); head.appendChild(again);
    b.appendChild(head);
    const list = el("ul", "sf-clist");
    (diag.checks || []).slice().sort((x, y) => ({ fail: 0, warn: 1, ok: 2 })[x.status] - ({ fail: 0, warn: 1, ok: 2 })[y.status]).forEach(c => {
      const li = el("li", "sf-c " + c.status);
      li.append(el("i", "", c.status === "ok" ? "✓" : c.status === "warn" ? "!" : "✕"));
      const t = el("div"); t.append(el("b", "", c.name), el("small", "", c.detail)); if (c.status !== "ok" && c.fix) t.appendChild(el("small", "sf-fix", c.fix)); li.appendChild(t);
      if (c.status !== "ok" && c.repair) { const r = el("button", "btn-secondary btn-sm", "Réparer"); r.type = "button"; r.addEventListener("click", () => repair(c, r).then(() => paintCheck(true))); li.appendChild(r); }
      list.appendChild(li);
    });
    b.appendChild(list);
  }
  async function repair(c, btn) {
    if (btn) { btn.disabled = true; btn.textContent = "Réparation…"; }
    const r = await api("POST", "/system/repair", { id: c.repair });
    say(`${c.name} : ${r.result || r.error}`, r.ok ? "success" : "error");
  }

  // ---------------------------------------------------------------- journal
  async function paintAudit() {
    const b = root.querySelector(".sf-audit .sf-body");
    if (!b.querySelector(".sf-afilters")) {
      b.innerHTML = "";
      const f = el("div", "sf-afilters");
      const q = el("input", "sf-input"); q.type = "search"; q.placeholder = "Chercher (un fichier, un site, un outil…)"; q.setAttribute("aria-label", "Chercher dans le journal");
      let t; q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { auditF.q = q.value.trim(); paintAudit(); }, 300); });
      const d = el("select", "sf-select"); [[1, "Aujourd'hui"], [7, "7 jours"], [30, "30 jours"], [90, "3 mois"]].forEach(([v, n]) => { const o = el("option", "", n); o.value = v; d.appendChild(o); }); d.value = "7";
      d.addEventListener("change", () => { auditF.days = +d.value; paintAudit(); });
      const er = el("label", "sf-check"); const ei = el("input"); ei.type = "checkbox"; ei.addEventListener("change", () => { auditF.errors = ei.checked; paintAudit(); }); er.append(ei, el("span", "", "Échecs seulement"));
      const csv = el("button", "btn-ghost-sm", "⤓ Exporter (CSV)"); csv.type = "button";
      csv.addEventListener("click", async () => { const r = await fetch(`/safety/audit.csv?days=${auditF.days}&cat=${encodeURIComponent(auditF.cat)}&q=${encodeURIComponent(auditF.q)}`, { headers: { "X-Agent-UI": "1" } });
        const a = el("a"); a.href = URL.createObjectURL(await r.blob()); a.download = "activite-noctys.csv"; document.body.appendChild(a); a.click(); a.remove(); });
      f.append(q, d, er, csv);
      b.append(f, el("div", "sf-acats"), el("div", "sf-tl"));
    }
    const r = await api("GET", `/safety/audit?q=${encodeURIComponent(auditF.q)}&cat=${encodeURIComponent(auditF.cat)}&days=${auditF.days}&errors=${auditF.errors}`);
    const cats = b.querySelector(".sf-acats"); cats.innerHTML = "";
    const all = el("button", "sf-acat" + (!auditF.cat ? " on" : ""), `Tout · ${auditF.cat ? "" : r.total}`); all.type = "button"; all.addEventListener("click", () => { auditF.cat = ""; paintAudit(); }); cats.appendChild(all);
    Object.entries(CAT).forEach(([k, [ic, col]]) => { const n = (r.counts || {})[k]; if (!n && auditF.cat !== k) return;
      const c = el("button", "sf-acat" + (auditF.cat === k ? " on" : "")); c.type = "button"; c.style.setProperty("--c", col); c.append(el("span", "", ic), el("b", "", k), el("small", "", n ? String(n) : ""));
      c.addEventListener("click", () => { auditF.cat = auditF.cat === k ? "" : k; paintAudit(); }); cats.appendChild(c); });
    const tl = b.querySelector(".sf-tl"); tl.innerHTML = "";
    const items = r.items || [];
    if (!items.length) { tl.appendChild(el("p", "sf-empty", auditF.q || auditF.cat || auditF.errors ? "Rien ne correspond." : "L'IA n'a encore rien fait sur cette période.")); return; }
    let day = "";
    items.slice(0, 250).forEach(x => {
      const dt = new Date(x.t * 1000), dkey = dt.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
      if (dkey !== day) { day = dkey; tl.appendChild(el("h4", "sf-day", dkey)); }
      const [ic, col] = CAT[x.cat] || CAT.autre;
      const row = el("div", "sf-ev" + (x.ok ? "" : " bad") + (x.guest ? " guest" : "")); row.style.setProperty("--c", col);
      row.append(el("time", "", dt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })), el("span", "sf-evdot", ic));
      const t = el("div", "sf-evt"); t.append(el("b", "", x.say || x.tool), el("small", "", x.ok ? "" : x.res || "")); t.title = [x.tool, x.args, x.res].filter(Boolean).join("\n");
      row.append(t, el("span", "sf-evms", x.ok ? (x.ms > 999 ? (x.ms / 1000).toFixed(1) + " s" : x.ms + " ms") : "échec"));
      tl.appendChild(row);
    });
  }

  // ---------------------------------------------------------------- rapport de test
  const CHECKS = [
    ["install", "L'installation (Setup-NoctysAI) est allée au bout"], ["chat", "Le chat répond (et le mode Rapide aussi)"], ["voice", "La voix lit une réponse ; le micro comprend"],
    ["avatar", "Le personnage 3D s'affiche, bouge les lèvres"], ["room", "La chambre s'ouvre, les meubles se chargent, « Disposer » marche"],
    ["web", "/web : l'IA fait une tâche sur un site dans la VM"], ["vm", "La machine virtuelle démarre et s'affiche"], ["accounts", "Ajouter un compte (« Se connecter à ») marche"],
    ["ext", "Installer une extension (marketplace ou lien GitHub)"], ["images", "Le Studio images crée une image"], ["backup", "Une sauvegarde se crée et se restaure"],
    ["perf", "Ça reste fluide (pas de ralentissement du PC)"],
  ];
  function paintReport() {
    const b = root.querySelector(".sf-report .sf-body"); b.innerHTML = "";
    let saved = {}; try { saved = JSON.parse(localStorage.getItem("sfReport") || "{}"); } catch (_) {}
    const keep = () => { try { localStorage.setItem("sfReport", JSON.stringify(saved)); } catch (_) {} };
    const grid = el("div", "sf-rgrid");
    const prog = el("div", "sf-rprog"); const bar = el("i"); prog.appendChild(bar); const pt = el("small");
    const upd = () => { const n = CHECKS.filter(([k]) => saved[k]).length; bar.style.width = (100 * n / CHECKS.length) + "%"; pt.textContent = `${n}/${CHECKS.length} essayés`; };
    CHECKS.forEach(([k, label]) => {
      const r = el("div", "sf-ritem " + (saved[k] || ""));
      r.appendChild(el("span", "", label));
      const seg = el("div", "sf-seg");
      [["ok", "✓ Marche"], ["ko", "✕ Problème"]].forEach(([v, n]) => { const x = el("button", saved[k] === v ? "on" : "", n); x.type = "button";
        x.addEventListener("click", () => { saved[k] = saved[k] === v ? "" : v; keep(); r.className = "sf-ritem " + saved[k]; [...seg.children].forEach(c => c.classList.remove("on")); if (saved[k]) x.classList.add("on"); upd(); }); seg.appendChild(x); });
      r.appendChild(seg); grid.appendChild(r);
    });
    const notes = el("textarea", "sf-input sf-notes"); notes.rows = 3; notes.placeholder = "Ce qui cloche, ce qui manque, ce qui t'a plu… (les détails aident beaucoup)"; notes.value = saved._notes || "";
    notes.addEventListener("input", () => { saved._notes = notes.value; keep(); });
    const go = el("button", "btn-sm", "Créer le rapport (.zip anonymisé)"); go.type = "button";
    go.addEventListener("click", async () => {
      go.disabled = true; go.textContent = "Création…";
      const r = await fetch("/safety/report", { method: "POST", headers: { "X-Agent-UI": "1", "Content-Type": "application/json" },
        body: JSON.stringify({ checklist: CHECKS.map(([k, l]) => ({ test: l, resultat: saved[k] === "ok" ? "marche" : saved[k] === "ko" ? "problème" : "pas essayé" })), notes: notes.value }) });
      go.disabled = false; go.textContent = "Créer le rapport (.zip anonymisé)";
      if (!r.ok) return say("Rapport impossible.", "error");
      const a = el("a"); a.href = URL.createObjectURL(await r.blob()); a.download = `rapport-noctys-${new Date().toISOString().slice(0, 10)}.zip`; document.body.appendChild(a); a.click(); a.remove();
      say("Rapport créé : e-mails, chemins personnels, clés et adresses IP sont masqués ; aucune conversation ni mot de passe dedans.", "success");
    });
    const foot = el("div", "sf-rfoot"); foot.append(prog, pt, el("span", "sf-sp"), go);
    b.append(grid, notes, foot); upd();
  }

  // ---------------------------------------------------------------- petite fenêtre réutilisable
  function dialog(title, fill, onClose) {
    const m = el("div", "arena sf-dlg visible"); m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true"); m.setAttribute("aria-label", title);
    const box = el("div", "ar-box sf-dlg-box"); const h = el("header", "ar-head"); const x = el("button", "ar-x", "×"); x.type = "button"; x.setAttribute("aria-label", "Fermer");
    h.append(el("h2", "", title), x); const body = el("div", "sf-dlg-body"); box.append(h, body); m.appendChild(box); document.body.appendChild(m);
    let done = false; const close = (ok) => { if (done) return; done = true; m.remove(); onClose && onClose(ok); };
    const act = fill(body, close); if (act) { const f = el("footer", "sf-dlg-foot"); const c = el("button", "btn-ghost-sm", "Annuler"); c.type = "button"; c.addEventListener("click", () => close(false)); f.append(c, act); box.appendChild(f); }
    x.addEventListener("click", () => close(false)); m.addEventListener("keydown", (e) => { if (e.key === "Escape") close(false); }); m.addEventListener("mousedown", (e) => { if (e.target === m) close(false); });
  }

  // ---------------------------------------------------------------- partout dans l'app
  // un mot de passe demandé alors que le coffre est verrouillé : la fenêtre du code s'ouvre
  const _fetch = window.fetch;
  window.fetch = async function (u, o) {
    const r = await _fetch(u, o);
    if (r.status === 423 && typeof u === "string" && u.includes("/accounts")) {
      const ok = await unlockPrompt("Ton coffre est verrouillé : tape ton code pour continuer.");
      if (ok) return _fetch(u, o);
    }
    return r;
  };
  const prev = window.handleExtraEvent;
  window.handleExtraEvent = function (msg) {
    if (msg && msg.type === "ui_event" && msg.action === "vault_locked") { unlockPrompt("L'IA veut utiliser un de tes comptes : déverrouille le coffre pour qu'elle continue."); return true; }
    return prev ? prev(msg) : false;
  };
  window.Safety = { open: () => document.querySelector('.rail-btn[data-tab="safety"]')?.click(), unlock: unlockPrompt, lock: lockNow, backup: () => createBackup(null, {}), guest: setGuest, reload: load };
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Sûreté", icon: "💾", label: "Sauvegarder maintenant", run: () => createBackup(null, {}) },
    { group: "Sûreté", icon: "🔒", label: "Verrouiller le coffre", run: lockNow },
    { group: "Sûreté", icon: "🕶", label: "Mode invité (oui/non)", run: () => api("GET", "/safety/status").then(s => setGuest(!s.guest)) },
    { group: "Sûreté", icon: "🩺", label: "Check-up et réparation", run: () => { window.Safety.open(); setTimeout(() => paintCheck(true), 200); } },
  ]);
  if (root) {
    build();
    document.querySelector('.rail-btn[data-tab="safety"]')?.addEventListener("click", load);
    setTimeout(() => api("GET", "/safety/status").then(s => { if (!s.error) { S = s; guestBanner(); } }), 2500);
  }
})();
