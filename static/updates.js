// ===================================================================================
// Mises à jour automatiques.
// - L'app repère toute seule une nouvelle version (zip NoctysAI dans tes Téléchargements, ou sur GitHub) ;
// - bandeau « Nouvelle version » avec ses nouveautés, « Installer maintenant » ou « Plus tard » ;
// - mode « Automatique » : installation dès que l'IA ne fait rien (compte à rebours, annulable) ;
// - après une mise à jour : « Mise à jour réussie » avec ce qui a changé, ou avertissement si l'ancienne version
//   a été remise automatiquement (la nouvelle ne démarrait pas) ;
// - centre des mises à jour : version, mode, vérifier maintenant, installer un zip, revenir en arrière.
// ===================================================================================
(function () {
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const api = async (method, url, body, raw) => {
    const r = await fetch(url, { method, headers: raw ? { "Content-Type": "application/zip" } : { "Content-Type": "application/json" }, body: raw || (body ? JSON.stringify(body) : undefined) });
    return r.json().catch(() => ({}));
  };
  const say = (m, k) => typeof toast === "function" && toast(m, k || "info");
  const fmtDate = (t) => new Date(t * 1000).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
  let banner = null, root = null, found = null, countdown = null;

  function md(target, text) { if (typeof setMarkdown === "function") setMarkdown(target, text || ""); else target.textContent = text || ""; }

  // ---------- bandeau ----------
  function showBanner(f) {
    found = f;
    if (localStorage.getItem("updLater") === f.version) return;
    if (!banner) { banner = el("div", "upd-banner"); banner.setAttribute("role", "status"); document.body.appendChild(banner); }
    banner.innerHTML = "";
    const ic = el("span", "upd-ic", "⬆");
    const tx = el("div", "upd-tx"); tx.append(el("b", "", `Nouvelle version ${f.version}`), el("small", "", `trouvée ${f.source_label || ""} · tu as la ${f.current || ""}`));
    const see = el("button", "btn-secondary btn-sm", "Voir les nouveautés"); see.type = "button"; see.addEventListener("click", () => center());
    const go = el("button", "btn-sm", "Installer maintenant"); go.type = "button"; go.addEventListener("click", install);
    const later = el("button", "btn-ghost-sm", "Plus tard"); later.type = "button"; later.title = "Ne plus proposer cette version";
    later.addEventListener("click", () => { localStorage.setItem("updLater", f.version); hideBanner(); });
    banner.append(ic, tx, see, go, later);
    banner.classList.add("visible");
    if (f.mode === "auto") autoInstall();
  }
  function hideBanner() { banner && banner.classList.remove("visible"); clearInterval(countdown); }
  let lastActivity = Date.now();
  ["keydown", "mousedown"].forEach(ev => addEventListener(ev, () => { lastActivity = Date.now(); }, true));
  const busy = () => { const s = document.getElementById("stop"); return s && s.style.display !== "none"; };
  function autoInstall() {
    // Mode automatique : on attend que l'IA ne fasse rien et que tu n'aies rien touché depuis 1 minute, puis 30 s pour annuler
    clearInterval(countdown);
    let left = 30, armed = false;
    countdown = setInterval(() => {
      if (!banner || !banner.classList.contains("visible")) return clearInterval(countdown);
      const idle = !busy() && Date.now() - lastActivity > 60000;
      if (!idle) { armed = false; left = 30; banner.querySelector(".upd-tx small").textContent = `installation automatique dès que l'IA ne fait rien`; return; }
      armed = true; left--;
      banner.querySelector(".upd-tx small").textContent = `installation automatique dans ${left} s (bouge la souris pour reporter)`;
      if (left <= 0) { clearInterval(countdown); install(); }
    }, 1000);
  }
  async function install() {
    hideBanner();
    if (busy()) { say("L'IA est en train de répondre : la mise à jour attend qu'elle ait fini.", "info"); window.addEventListener("agent-idle", install, { once: true }); return; }
    const r = await api("POST", "/update/install-found");
    if (r.error) return say(r.error, "error");
    say(r.result || "Mise à jour lancée.", "success");
    showRestarting();
  }
  // Avancement réel (étapes du serveur), puis attente de la nouvelle version : la page se recharge toute seule.
  function showRestarting() {
    const o = el("div", "upd-restart"); o.setAttribute("role", "alertdialog");
    const box = el("div", "upd-box");
    const title = el("b", "", "Mise à jour en cours…");
    const sub = el("span", "", "Quelques secondes : seul le code qui a changé est remplacé. Tes données ne bougent pas.");
    const list = el("ol", "upd-steps");
    const bar = el("div", "upd-bar"); const fill = el("i"); bar.append(fill);
    const label = el("small", "upd-label", "");
    box.append(el("div", "upd-spin"), title, sub, list, bar, label);
    o.append(box);
    document.body.appendChild(o);
    const t0 = Date.now(); let down = false, target = found && found.version;
    const ICON = { pending: "○", run: "◐", ok: "✓", skip: "–", fail: "✗" };
    const poll = setInterval(async () => {
      try {
        const p = await (await fetch("/update/progress", { cache: "no-store" })).json();
        if (p.to) target = p.to;
        if (p.steps && !down) {
          list.innerHTML = "";
          p.steps.forEach(st => { const li = el("li", "st-" + st.status, `${ICON[st.status] || "○"} ${st.label}${st.detail ? " — " + st.detail : ""}`); list.append(li); });
          fill.style.width = (p.pct || 0) + "%"; label.textContent = p.label || "";
        }
        if (p.status === "erreur") {
          clearInterval(poll); box.querySelector(".upd-spin").remove();
          title.textContent = "La mise à jour n'a pas été installée"; sub.textContent = p.error + " Ta version actuelle continue de fonctionner.";
          const c = el("button", "btn-sm", "Fermer"); c.type = "button"; c.addEventListener("click", () => o.remove()); box.append(c);
          return;
        }
        if (down && p.running && target && p.running === target) {
          title.textContent = "C'est fait !"; sub.textContent = `NoctysAI ${target} est installée. Rechargement…`;
          clearInterval(poll); setTimeout(() => location.reload(), 900);
        }
      } catch (_) { down = true; title.textContent = "Redémarrage…"; sub.textContent = "La nouvelle version démarre."; }
      if (Date.now() - t0 > 180000) { clearInterval(poll); location.reload(); }
    }, 900);
  }

  // ---------- après une mise à jour ----------
  async function afterUpdate() {
    let sc; try { sc = await (await fetch("/update/scan")).json(); } catch (_) { return; }
    const last = sc && sc.last;
    if (last && last.rollback && localStorage.getItem("updRollbackSeen") !== String(last.rollback_date)) {
      localStorage.setItem("updRollbackSeen", String(last.rollback_date));
      say(`La version ${last.version} ne démarrait pas : l'ancienne a été remise automatiquement. Rien n'est perdu.`, "error");
    }
    const prev = localStorage.getItem("updVersionSeen");
    if (prev && sc.current && prev !== sc.current && !(last && last.rollback)) {
      const n = await (await fetch("/update/notes?since=" + encodeURIComponent(prev))).json().catch(() => ({}));
      const t = el("div", "upd-done"); t.setAttribute("role", "status");
      t.append(el("b", "", `✓ Mise à jour réussie : version ${sc.current}`));
      const b = el("button", "btn-ghost-sm", "Ce qui a changé"); b.type = "button"; b.addEventListener("click", () => { t.remove(); center(n.notes); });
      const x = el("button", "btn-ghost-sm", "×"); x.type = "button"; x.setAttribute("aria-label", "Fermer"); x.addEventListener("click", () => t.remove());
      t.append(b, x); document.body.appendChild(t); setTimeout(() => t.remove(), 20000);
    }
    if (sc.current) localStorage.setItem("updVersionSeen", sc.current);
    if (sc.found) showBanner(Object.assign({ current: sc.current, mode: sc.mode }, sc.found));
  }

  // ---------- centre des mises à jour ----------
  async function center(notesOverride) {
    if (!root) {
      root = el("div", "arena upd-modal");
      root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Mises à jour");
      root.innerHTML = `<div class="ar-box upd-box"><header class="ar-head"><div><h2>Mises à jour</h2><p>L'app trouve toute seule les nouvelles versions (zip dans tes Téléchargements ou GitHub), vérifie leur code, sauvegarde l'actuelle et revient en arrière toute seule si la nouvelle ne démarre pas.</p></div><button type="button" class="ar-x" aria-label="Fermer">×</button></header><div class="upd-body"></div></div>`;
      document.body.appendChild(root);
      root.querySelector(".ar-x").addEventListener("click", () => root.classList.remove("visible"));
      root.addEventListener("mousedown", (e) => { if (e.target === root) root.classList.remove("visible"); });
      root.addEventListener("keydown", (e) => { if (e.key === "Escape") root.classList.remove("visible"); });
    }
    root.classList.add("visible");
    const body = root.querySelector(".upd-body"); body.innerHTML = "";
    body.appendChild(el("p", "hint", "Recherche…"));
    const [sc, info] = await Promise.all([api("GET", "/update/scan"), api("GET", "/update")]);
    body.innerHTML = "";
    // état
    const head = el("div", "upd-state");
    const now = el("div"); now.append(el("small", "", "Version installée"), el("b", "", sc.current || info.version || "?"));
    head.appendChild(now);
    if (sc.found) {
      const nv = el("div", "upd-new"); nv.append(el("small", "", `Nouvelle version (${sc.found.source_label || ""})`), el("b", "", sc.found.version));
      const go = el("button", "btn-sm", "Installer maintenant"); go.type = "button"; go.addEventListener("click", () => { root.classList.remove("visible"); found = sc.found; install(); });
      nv.appendChild(go); head.appendChild(nv);
    } else head.appendChild(el("p", "upd-ok", "✓ Tu as la dernière version trouvée."));
    body.appendChild(head);
    // nouveautés
    const notes = notesOverride || (sc.found && sc.found.notes) || "";
    if (notes) { const n = el("div", "upd-notes"); n.appendChild(el("h4", "", notesOverride ? "Ce qui a changé" : "Nouveautés de cette version")); const c = el("div", "upd-md"); md(c, notes); n.appendChild(c); body.appendChild(n); }
    // réglages
    const set = el("div", "upd-grid");
    const modeBox = el("section", "upd-card"); modeBox.appendChild(el("h4", "", "Quand une nouvelle version arrive"));
    [["demander", "Me demander", "Un bandeau te la propose, avec ses nouveautés."], ["auto", "Installer toute seule", "Dès que l'IA ne fait rien et que tu ne touches à rien (30 s pour annuler)."], ["jamais", "Ne pas chercher", "Tu passes par « Installer un zip » quand tu veux."]]
      .forEach(([v, l, d]) => {
        const lab = el("label", "upd-radio"); const i = el("input"); i.type = "radio"; i.name = "upd-mode"; i.value = v; i.checked = (sc.mode || "demander") === v;
        i.addEventListener("change", async () => { await api("POST", "/settings", { "update.mode": v }); say("Réglage enregistré.", "success"); });
        const t = el("span"); t.append(el("b", "", l), el("small", "", d)); lab.append(i, t); modeBox.appendChild(lab);
      });
    set.appendChild(modeBox);
    const src = el("section", "upd-card"); src.appendChild(el("h4", "", "Installer autrement"));
    const chk = el("button", "btn-secondary btn-sm", "Vérifier maintenant"); chk.type = "button"; chk.addEventListener("click", () => center());
    const up = el("button", "btn-secondary btn-sm", "Installer un zip…"); up.type = "button";
    up.addEventListener("click", () => { const f = el("input"); f.type = "file"; f.accept = ".zip"; f.addEventListener("change", async () => {
      if (!f.files[0]) return; say("Envoi du zip…"); const r = await api("POST", "/update/upload", null, f.files[0]); if (r.error) say(r.error, "error"); else { say(r.result, "success"); root.classList.remove("visible"); showRestarting(); } }); f.click(); });
    const gh = el("label", "upd-gh"); gh.append(el("span", "", "Dépôt GitHub (facultatif)"));
    const gi = el("input"); gi.placeholder = "utilisateur/NoctysAI"; gi.value = (info.source && info.source.github) || "";
    gi.addEventListener("change", async () => { const r = await api("POST", "/update/source", { github: gi.value }); say(r.result || r.error, r.error ? "error" : "success"); });
    gh.appendChild(gi);
    const row = el("div", "upd-row"); row.append(chk, up);
    src.append(row, el("p", "hint", "Astuce : télécharge simplement le nouveau NoctysAI.zip, l'app le trouve toute seule dans tes Téléchargements."), gh);
    set.appendChild(src);
    body.appendChild(set);
    // historique
    const hist = el("section", "upd-card upd-hist"); hist.appendChild(el("h4", "", "Revenir en arrière"));
    const last = sc.last || info.last;
    if (last) hist.appendChild(el("p", "hint", last.rollback ? `Dernière tentative : ${last.version}, annulée automatiquement (${last.rollback_reason}).` : `Dernière mise à jour : ${last.version}, le ${fmtDate(last.date)} (${last.written} fichiers changés).`));
    (info.backups || []).forEach(b => {
      const r = el("div", "upd-bk"); r.append(el("span", "", b.name.replace(/^avant-|\.zip$/g, "").replace(/-(\d{8})-(\d{6})$/, " · $1")), el("small", "", fmtDate(b.date)));
      const go = el("button", "btn-ghost-sm", "Remettre cette version"); go.type = "button";
      go.addEventListener("click", async () => { if (!confirm("Remettre cette version ? L'IA va redémarrer.")) return; const x = await api("POST", "/update/rollback", { name: b.name }); say(x.result || x.error, x.error ? "error" : "success"); if (!x.error) showRestarting(); });
      r.appendChild(go); hist.appendChild(r);
    });
    if (!(info.backups || []).length) hist.appendChild(el("p", "hint", "Aucune sauvegarde pour l'instant (elle est faite automatiquement avant chaque mise à jour)."));
    body.appendChild(hist);
  }

  const prev = window.handleExtraEvent;
  window.handleExtraEvent = function (msg) {
    if (msg && msg.type === "update_available" && msg.payload) { showBanner(msg.payload); return true; }
    return prev ? prev(msg) : false;
  };
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Application", icon: "⬆", label: "Mises à jour : vérifier, installer, revenir en arrière", run: () => center() },
  ]);
  window.Updates = { center, check: afterUpdate, progress: showRestarting };
  setTimeout(afterUpdate, 2500);
})();

// ---------- Serveur resté sur l'ancienne version (fichiers à jour mais pas redémarré) ----------
(function () {
  async function check() {
    let h;
    try { h = await (await fetch("/health", { cache: "no-store" })).json(); } catch (_) { return; }
    if (!h.running || !h.version || h.running === h.version) return;
    if (document.getElementById("stale-banner")) return;
    const b = document.createElement("div"); b.id = "stale-banner"; b.className = "upd-banner visible"; b.setAttribute("role", "alert");
    const tx = document.createElement("div"); tx.className = "upd-tx";
    const t1 = document.createElement("b"); t1.textContent = `La version ${h.version} est installée, mais c'est encore la ${h.running} qui tourne`;
    const t2 = document.createElement("small"); t2.textContent = "Redémarre le serveur pour activer les nouveautés (tes conversations sont gardées).";
    tx.append(t1, t2);
    const go = document.createElement("button"); go.className = "btn-sm"; go.type = "button"; go.textContent = "Redémarrer maintenant";
    go.addEventListener("click", async () => {
      go.disabled = true; go.textContent = "Redémarrage…";
      try { await fetch("/selfedit/restart", { method: "POST", headers: { "X-Agent-UI": "1" } }); } catch (_) {}
      const t0 = Date.now();
      const wait = setInterval(async () => {
        try { const x = await (await fetch("/health", { cache: "no-store" })).json(); if (x.running === x.version) { clearInterval(wait); location.reload(); } } catch (_) {}
        if (Date.now() - t0 > 90000) { clearInterval(wait); go.disabled = false; go.textContent = "Réessayer"; }
      }, 2000);
    });
    b.append(tx, go);
    document.body.appendChild(b);
  }
  setTimeout(check, 4000);
  setInterval(check, 5 * 60 * 1000);
})();
