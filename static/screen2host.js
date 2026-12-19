// ===================================================================================
// Double écran : une deuxième fenêtre pour ton autre écran, que tu pilotes entièrement d'ici.
//  • ouvrir / fermer / recharger / plein écran / « identifier » à distance, état en direct (ouvert, sur quel écran, taille) ;
//  • choisir l'écran (détection des écrans du PC) et y placer la fenêtre en un clic ;
//  • éditeur visuel : glisser les cadres pour les réordonner, les agrandir, les retirer, ajouter des modules ;
//  • options propres à chaque module (taille du texte, sous-titres, diaporama, message…) ;
//  • dispositions prêtes + tes dispositions enregistrées ; apparence (fond, texte, opacité, espacement, coins).
// Tout est relayé en direct à la deuxième fenêtre (BroadcastChannel) et gardé sur ce PC (localStorage).
// ===================================================================================
(function () {
  const KEY = "screen2Cfg", SAVED = "screen2Saved";
  const MODULES = [
    ["avatar", "Personnage 3D", "l'IA qui parle, te regarde et réagit", "🧍"],
    ["chambre", "Sa chambre 3D", "elle vit sa vie dans sa chambre quand tu ne lui parles pas", "🏠"],
    ["reponse", "Réponse en direct", "ce que l'IA écrit, en grand", "💬"],
    ["reflexion", "Réflexion", "ce qu'elle pense pendant qu'elle travaille", "💭"],
    ["activite", "Activité", "recherches, outils, fichiers, en direct", "⚡"],
    ["conversation", "Conversation", "les derniers échanges", "🗨"],
    ["systeme", "Système", "carte graphique, mémoire, processeur", "📈"],
    ["horloge", "Horloge et rappels", "heure, date, prochains rappels", "🕒"],
    ["images", "Images", "la dernière image créée, ou un diaporama", "🖼"],
    ["taches", "Tâches de fond", "ce que l'IA fait en arrière-plan", "🗂"],
    ["musique", "Musique", "le titre Spotify en cours", "🎵"],
    ["message", "Message", "un texte à toi, en grand", "📝"],
    ["notes", "Bloc-notes", "tes notes, gardées sur ce PC", "🗒"],
  ];
  const MOD_OPTS = {   // [clé, libellé, type, défaut, min, max, pas]
    avatar: [["subtitles", "Sous-titres quand elle parle", "bool", true], ["transparent", "Sans cadre (le personnage flotte)", "bool", false]],
    reponse: [["size", "Taille du texte", "range", 1.15, 0.8, 2.4, 0.05], ["question", "Afficher la question", "bool", true]],
    reflexion: [["size", "Taille du texte", "range", 0.92, 0.7, 1.8, 0.05]],
    activite: [["compact", "Affichage compact", "bool", false]],
    conversation: [["count", "Nombre de messages", "range", 10, 2, 30, 1]],
    horloge: [["seconds", "Secondes", "bool", false], ["h24", "Format 24 h", "bool", true], ["reminders", "Prochains rappels", "bool", true]],
    images: [["mode", "Affichage", "select", "derniere", [["derniere", "La dernière image"], ["diaporama", "Diaporama de la galerie"]]], ["interval", "Changer toutes les (s)", "range", 12, 4, 120, 1]],
    message: [["text", "Texte", "text", "Bienvenue !"], ["size", "Taille", "range", 3, 1, 8, 0.1]],
  };
  const LAYOUTS = {
    avatar: { label: "Personnage seul", cols: 1, tiles: [["avatar", 1, 1]] },
    duo: { label: "Personnage + réponse", cols: 2, tiles: [["avatar", 1, 2], ["reponse", 1, 2]] },
    studio: { label: "Studio", cols: 3, tiles: [["avatar", 2, 2], ["reponse", 1, 1], ["activite", 1, 1]] },
    bord: { label: "Tableau de bord", cols: 3, tiles: [["reponse", 2, 2], ["activite", 1, 1], ["systeme", 1, 1], ["reflexion", 2, 1], ["horloge", 1, 1]] },
    travail: { label: "Travail", cols: 2, tiles: [["reflexion", 1, 1], ["activite", 1, 1], ["reponse", 2, 1]] },
    salon: { label: "Salon", cols: 3, tiles: [["avatar", 2, 2], ["horloge", 1, 1], ["musique", 1, 1]] },
    chambre: { label: "Sa chambre", cols: 3, tiles: [["chambre", 2, 2], ["reponse", 1, 1], ["horloge", 1, 1]] },
    galerie: { label: "Galerie", cols: 3, tiles: [["images", 2, 2], ["horloge", 1, 1], ["taches", 1, 1]] },
  };
  const DEF = { layout: "duo", cols: 2, tiles: LAYOUTS.duo.tiles.map(t => t.slice()), gap: 14, bg: "theme", bgColor: "#05060a", scale: 1, opacity: 0.85,
    titles: true, radius: 20, mopts: {}, subtitles: true, clock24: true };
  let C = JSON.parse(JSON.stringify(DEF));
  try { Object.assign(C, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (_) {}
  C.mopts = C.mopts || {};
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(C)); } catch (_) {} };
  const savedLayouts = () => { try { return JSON.parse(localStorage.getItem(SAVED) || "[]"); } catch (_) { return []; } };
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const say = (m, k) => typeof toast === "function" && toast(m, k || "info");
  const modName = (id) => (MODULES.find(m => m[0] === id) || [id, id])[1];
  const mopt = (id, k) => { const o = (C.mopts[id] || {})[k]; if (o !== undefined) return o; const d = (MOD_OPTS[id] || []).find(x => x[0] === k); return d ? d[3] : undefined; };

  // ---------------- relais vers la deuxième fenêtre ----------------
  const bc = "BroadcastChannel" in window ? new BroadcastChannel("noctys-screen2") : null;
  let win2 = null, status = null;
  const post = (m) => { try { bc && bc.postMessage(m); } catch (_) {} };
  const THEME_VARS = ["--bg", "--panel", "--panel-raised", "--border", "--text", "--text-dim", "--accent", "--accent-soft", "--fx-a", "--fx-b", "--fx-c",
    "--user-bubble", "--agent-bubble", "--success", "--danger", "--info"];
  function theme() {
    const cs = getComputedStyle(document.documentElement);
    const vars = {}; THEME_VARS.forEach(v => { const x = cs.getPropertyValue(v).trim(); if (x) vars[v] = x; });
    vars["font-family"] = getComputedStyle(document.body).fontFamily;
    return vars;
  }
  function snapshot() {
    const items = [...document.querySelectorAll("#chat .bubble.user, #chat .msg-wrap.agent .bubble")].slice(-30)
      .map(b => ({ role: b.classList.contains("user") ? "user" : "agent", text: (b.dataset.text || b.dataset.raw || b.innerText || "").slice(0, 4000) }));
    return { kind: "snapshot", theme: theme(), items };
  }
  const isOpen = () => !!(status && Date.now() - status.at < 12000);
  if (bc) bc.onmessage = (e) => {
    const m = e.data || {};
    if (m.kind === "hello") post(snapshot());
    if (m.kind === "config") config();
    if (m.kind === "market" && window.Market) window.Market.open("reco");
    if (m.kind === "status") { status = Object.assign({}, m, { at: Date.now() }); paintStatus(); }
    if (m.kind === "bye") { status = null; paintStatus(); }
  };
  setInterval(paintStatus, 6000);
  new MutationObserver(() => post({ kind: "theme", theme: theme() })).observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class", "data-theme"] });
  ["voice-start", "voice-chunk", "voice-word", "voice-end"].forEach(n => addEventListener(n, (e) => post({ kind: "voice", name: n, detail: e.detail || {} })));
  addEventListener("agent-idle", () => post({ kind: "idle" }));
  const chat = document.getElementById("chat");
  if (chat) new MutationObserver((ms) => ms.forEach(m => m.addedNodes.forEach(n => {
    if (n.nodeType === 1 && n.matches(".bubble.user") && !n.classList.contains("from-history")) setTimeout(() => post({ kind: "user", text: n.dataset.text || n.innerText }), 0);
  }))).observe(chat, { childList: true });

  // ---------------- fenêtre et écrans ----------------
  let screens = null;
  async function detectScreens() {
    if (!("getScreenDetails" in window)) { say("Ce navigateur ne sait pas lister les écrans : glisse la fenêtre sur ton autre écran, elle s'en souviendra.", "info"); return null; }
    try { const d = await window.getScreenDetails(); screens = d; d.addEventListener?.("screenschange", () => render()); return d; }
    catch (_) { say("Autorisation « Gestion des fenêtres » refusée : glisse la fenêtre à la main.", "error"); return null; }
  }
  function ref() {
    if (win2 && !win2.closed) return win2;
    try { const w = window.open("", "noctys-screen2"); if (w && (w.location.href === "about:blank" || !w.document.querySelector("#s2"))) { w.close(); return null; } win2 = w; return w; } catch (_) { return null; }
  }
  function featsFor(s) { return s ? `popup=yes,left=${s.availLeft},top=${s.availTop},width=${s.availWidth},height=${s.availHeight}` : "popup=yes,width=1280,height=800"; }
  async function open2(targetIdx) {
    let target = null;
    if (screens || "getScreenDetails" in window) {
      const d = screens || await detectScreens();
      if (d) target = typeof targetIdx === "number" ? d.screens[targetIdx] : (d.screens.find(s => s !== d.currentScreen) || null);
    }
    if (target) { C.screenLabel = target.label || ""; save(); }
    win2 = window.open("/static/screen2.html", "noctys-screen2", featsFor(target));
    if (!win2) { say("La fenêtre a été bloquée : autorise les fenêtres pop-up pour NoctysAI.", "error"); return; }
    if (target) setTimeout(() => { try { win2.moveTo(target.availLeft, target.availTop); win2.resizeTo(target.availWidth, target.availHeight); } catch (_) {} }, 400);
    say("Deuxième écran ouvert. Pour le plein écran : bouton « Plein écran » ici, puis un clic sur l'autre écran.", "success");
    setTimeout(render, 900);
  }
  function placeOn(i) {
    const w = ref();
    if (!w) return open2(i);
    const s = screens.screens[i];
    try { w.moveTo(s.availLeft, s.availTop); w.resizeTo(s.availWidth, s.availHeight); C.screenLabel = s.label || ""; save(); say(`Déplacé sur « ${s.label || "écran " + (i + 1)} ».`, "success"); }
    catch (_) { say("Le navigateur refuse de déplacer la fenêtre : ferme-la puis rouvre-la depuis ici.", "error"); }
  }
  const cmd = (action, extra) => post(Object.assign({ kind: "cmd", action }, extra || {}));
  function close2() { const w = ref(); cmd("close"); try { w && w.close(); } catch (_) {} status = null; setTimeout(render, 300); }

  // ---------------- gestionnaire ----------------
  let root = null, sel = null;
  function config() {
    if (!root) build();
    root.classList.add("visible");
    render();
  }
  function build() {
    root = el("div", "arena s2-modal");
    root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Double écran");
    root.innerHTML = `<div class="ar-box s2-box">
      <header class="ar-head"><div><h2>Double écran</h2><p>Une deuxième fenêtre pour ton autre écran, pilotée d'ici. Tout ce que tu changes s'applique en direct.</p></div>
        <button type="button" class="ar-x" aria-label="Fermer">×</button></header>
      <div class="s2-layout">
        <section class="s2-left"></section>
        <section class="s2-right">
          <div class="s2-edhead"><h4>Disposition</h4><span class="hint">Glisse un cadre pour le déplacer, clique pour le régler.</span></div>
          <div class="s2-preview" role="list" aria-label="Aperçu du deuxième écran"></div>
          <div class="s2-addrow"></div>
          <div class="s2-opts" aria-live="polite"></div>
        </section>
      </div></div>`;
    document.body.appendChild(root);
    root.querySelector(".ar-x").addEventListener("click", () => root.classList.remove("visible"));
    root.addEventListener("mousedown", (e) => { if (e.target === root) root.classList.remove("visible"); });
    root.addEventListener("keydown", (e) => { if (e.key === "Escape") root.classList.remove("visible"); });
  }
  const change = () => { save(); render(); };
  function paintStatus() {
    const on = isOpen();
    document.querySelectorAll(".s2-btn, .s2-rail").forEach(b => b.classList.toggle("s2-on", on));
    if (!root || !root.classList.contains("visible")) return;
    const st = root.querySelector(".s2-status"); if (!st) return;
    st.querySelector(".s2-dot").classList.toggle("on", on);
    st.querySelector(".s2-st-tx").textContent = on
      ? `Ouvert · ${status.w}×${status.h}${status.full ? " · plein écran" : ""}${C.screenLabel ? " · " + C.screenLabel : ""}`
      : "Fermé";
    st.querySelectorAll("[data-need-open]").forEach(b => { b.disabled = !on; });
    const ob = st.querySelector(".s2-openbtn"); ob.textContent = on ? "Fermer" : "Ouvrir le deuxième écran"; ob.classList.toggle("btn-secondary", on);
  }
  function render() {
    const L = root.querySelector(".s2-left"); L.innerHTML = "";
    // --- état + commandes
    const st = el("div", "s2-block s2-status");
    st.innerHTML = `<div class="s2-st-row"><i class="s2-dot"></i><b>Deuxième écran</b><span class="s2-st-tx"></span></div><div class="s2-st-btns"></div>`;
    const btns = st.querySelector(".s2-st-btns");
    const mkb = (label, fn, cls, need) => { const b = el("button", cls || "btn-secondary btn-sm", label); b.type = "button"; if (need) b.dataset.needOpen = "1"; b.addEventListener("click", fn); btns.appendChild(b); return b; };
    mkb("Ouvrir le deuxième écran", () => (isOpen() ? close2() : open2()), "btn-sm s2-openbtn");
    mkb("⛶ Plein écran", () => { cmd("fullscreen"); say("Clique une fois sur le deuxième écran pour passer en plein écran (le navigateur l'exige).", "info"); }, null, true);
    mkb("Identifier", () => cmd("identify"), null, true);
    mkb("Recharger", () => cmd("reload"), null, true);
    L.appendChild(st);
    // --- écrans
    const sc = el("div", "s2-block");
    sc.appendChild(el("h4", "", "Écran"));
    if (screens && screens.screens.length) {
      const list = el("div", "s2-screens");
      screens.screens.forEach((s, i) => {
        const r = el("div", "s2-screen" + (s === screens.currentScreen ? " cur" : ""));
        const ic = el("span", "s2-scr-ic"); ic.style.aspectRatio = `${s.width} / ${s.height}`;
        const tx = el("span", "s2-scr-tx"); tx.append(el("b", "", s.label || `Écran ${i + 1}`), el("small", "", `${s.width}×${s.height}${s.isPrimary ? " · principal" : ""}${s === screens.currentScreen ? " · celui-ci" : ""}`));
        const b = el("button", "btn-secondary btn-sm", isOpen() ? "Mettre ici" : "Ouvrir ici"); b.type = "button";
        b.addEventListener("click", () => (isOpen() ? placeOn(i) : open2(i)));
        r.append(ic, tx, b); list.appendChild(r);
      });
      sc.appendChild(list);
    } else {
      const b = el("button", "btn-secondary btn-sm", "Détecter mes écrans"); b.type = "button";
      b.addEventListener("click", async () => { await detectScreens(); render(); });
      sc.append(el("p", "hint", "L'app peut lister tes écrans et y placer la fenêtre toute seule (Chrome ou Edge, autorisation « Gestion des fenêtres »)."), b);
    }
    L.appendChild(sc);
    // --- dispositions
    const ly = el("div", "s2-block");
    ly.appendChild(el("h4", "", "Dispositions prêtes"));
    const lb = el("div", "s2-layouts");
    Object.entries(LAYOUTS).forEach(([k, D]) => {
      const b = el("button", "tg-chip" + (C.layout === k ? " on" : ""), D.label); b.type = "button";
      b.addEventListener("click", () => { C.layout = k; C.cols = D.cols; C.tiles = D.tiles.map(t => t.slice()); sel = null; change(); });
      lb.appendChild(b);
    });
    ly.appendChild(lb);
    const mine = savedLayouts();
    ly.appendChild(el("h4", "s2-h4b", "Mes dispositions"));
    const ml = el("div", "s2-layouts");
    mine.forEach((m, i) => {
      const w = el("span", "s2-saved");
      const b = el("button", "tg-chip" + (C.layout === "mine:" + m.name ? " on" : ""), m.name); b.type = "button";
      b.addEventListener("click", () => { Object.assign(C, JSON.parse(JSON.stringify(m.cfg))); C.layout = "mine:" + m.name; sel = null; change(); });
      const x = el("button", "btn-ghost-sm", "×"); x.type = "button"; x.title = "Supprimer « " + m.name + " »";
      x.addEventListener("click", () => { mine.splice(i, 1); localStorage.setItem(SAVED, JSON.stringify(mine)); render(); });
      w.append(b, x); ml.appendChild(w);
    });
    const sv = el("button", "btn-ghost-sm", "＋ Enregistrer l'actuelle"); sv.type = "button";
    sv.addEventListener("click", () => {
      const name = (prompt("Nom de cette disposition :", "Ma disposition") || "").trim().slice(0, 30); if (!name) return;
      const cfg = JSON.parse(JSON.stringify(C)); delete cfg.layout;
      const list = savedLayouts().filter(x => x.name !== name); list.push({ name, cfg }); localStorage.setItem(SAVED, JSON.stringify(list.slice(-12)));
      C.layout = "mine:" + name; change(); say(`Disposition « ${name} » enregistrée.`, "success");
    });
    ml.appendChild(sv);
    ly.appendChild(ml);
    L.appendChild(ly);
    // --- apparence
    const ap = el("div", "s2-block"); ap.appendChild(el("h4", "", "Apparence"));
    const row = (label, ctl) => { const l = el("label", "s2-row"); l.append(el("span", "", label), ctl); ap.appendChild(l); };
    const selc = (k, opts) => { const s = el("select"); opts.forEach(([v, t]) => { const o = el("option", "", t); o.value = v; s.appendChild(o); }); s.value = C[k]; s.addEventListener("change", () => { C[k] = isNaN(+s.value) ? s.value : +s.value; change(); }); return s; };
    const rng = (k, min, max, step, fmt) => { const w = el("span", "s2-rng"); const i = el("input"); i.type = "range"; i.min = min; i.max = max; i.step = step; i.value = C[k]; const b = el("b", "", fmt(C[k]));
      i.addEventListener("input", () => { C[k] = +i.value; b.textContent = fmt(+i.value); save(); paintPreview(); }); w.append(i, b); return w; };
    const sw = (k) => { const l = el("label", "switch"); const i = el("input"); i.type = "checkbox"; i.checked = !!C[k]; i.addEventListener("change", () => { C[k] = i.checked; change(); }); l.append(i, el("span")); return l; };
    row("Colonnes", selc("cols", [[1, "1"], [2, "2"], [3, "3"], [4, "4"], [5, "5"], [6, "6"]]));
    row("Fond", selc("bg", [["theme", "Celui du thème"], ["noir", "Noir (OLED)"], ["transparent", "Fondu léger"], ["couleur", "Couleur au choix"]]));
    if (C.bg === "couleur") { const c = el("input"); c.type = "color"; c.value = C.bgColor; c.addEventListener("input", () => { C.bgColor = c.value; save(); paintPreview(); }); row("Couleur du fond", c); }
    row("Taille du texte", rng("scale", 0.7, 2.5, 0.05, x => Math.round(x * 100) + " %"));
    row("Opacité des cadres", rng("opacity", 0, 1, 0.05, x => Math.round(x * 100) + " %"));
    row("Espace entre les cadres", rng("gap", 0, 48, 1, x => x + " px"));
    row("Arrondi des coins", rng("radius", 0, 40, 1, x => x + " px"));
    row("Titres des cadres", sw("titles"));
    L.appendChild(ap);
    paintPreview(); paintAdd(); paintOpts(); paintStatus();
  }
  // --- éditeur visuel
  function paintPreview() {
    const p = root.querySelector(".s2-preview"); p.innerHTML = "";
    const ar = status && status.w ? `${status.w} / ${status.h}` : "16 / 9";
    p.style.aspectRatio = ar;
    p.style.gridTemplateColumns = `repeat(${C.cols}, 1fr)`; p.style.gap = Math.round(C.gap / 3) + "px";
    p.style.background = C.bg === "noir" ? "#000" : C.bg === "couleur" ? C.bgColor : "";
    const rows = Math.max(1, Math.ceil(C.tiles.reduce((s, t) => s + Math.min(t[1], C.cols) * t[2], 0) / C.cols));
    p.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
    let dragI = -1;
    C.tiles.forEach((t, i) => {
      const [id, w, h] = t; const m = MODULES.find(x => x[0] === id);
      const d = el("div", "s2-pt" + (sel === i ? " sel" : "")); d.setAttribute("role", "listitem"); d.tabIndex = 0; d.draggable = true;
      d.style.gridColumn = `span ${Math.min(w, C.cols)}`; d.style.gridRow = `span ${h}`; d.style.opacity = 0.4 + C.opacity * 0.6; d.style.borderRadius = Math.round(C.radius / 2.5) + "px";
      d.append(el("span", "s2-pt-ic", m ? m[3] : "•"), el("span", "s2-pt-n", m ? m[1] : id), el("small", "", `${Math.min(w, C.cols)}×${h}`));
      d.setAttribute("aria-label", `${m ? m[1] : id}, ${w} colonnes sur ${h} lignes`);
      d.addEventListener("click", () => { sel = i; paintPreview(); paintOpts(); });
      d.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); sel = i; paintPreview(); paintOpts(); }
        if ((e.key === "ArrowLeft" || e.key === "ArrowUp") && i > 0) { e.preventDefault(); move(i, i - 1); }
        if ((e.key === "ArrowRight" || e.key === "ArrowDown") && i < C.tiles.length - 1) { e.preventDefault(); move(i, i + 1); }
        if (e.key === "Delete") { C.tiles.splice(i, 1); sel = null; C.layout = "perso"; change(); }
      });
      d.addEventListener("dragstart", (e) => { dragI = i; d.classList.add("drag"); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i)); });
      d.addEventListener("dragend", () => d.classList.remove("drag"));
      d.addEventListener("dragover", (e) => { e.preventDefault(); d.classList.add("over"); });
      d.addEventListener("dragleave", () => d.classList.remove("over"));
      d.addEventListener("drop", (e) => { e.preventDefault(); const from = +e.dataTransfer.getData("text/plain"); if (!isNaN(from) && from !== i) move(from, i); });
      p.appendChild(d);
    });
    if (!C.tiles.length) p.appendChild(el("p", "hint s2-noprev", "Aucun module : ajoute-en un ci-dessous."));
    function move(from, to) { const t = C.tiles.splice(from, 1)[0]; C.tiles.splice(to, 0, t); sel = to; C.layout = "perso"; change(); }
  }
  function paintAdd() {
    const a = root.querySelector(".s2-addrow"); a.innerHTML = "";
    const used = new Set(C.tiles.map(t => t[0]));
    const free = MODULES.filter(m => !used.has(m[0]));
    if (!free.length) return;
    a.appendChild(el("span", "hint", "Ajouter :"));
    free.forEach(m => { const b = el("button", "tg-chip", `${m[3]} ${m[1]}`); b.type = "button"; b.title = m[2];
      b.addEventListener("click", () => { C.tiles.push([m[0], 1, 1]); sel = C.tiles.length - 1; C.layout = "perso"; change(); }); a.appendChild(b); });
  }
  function paintOpts() {
    const o = root.querySelector(".s2-opts"); o.innerHTML = "";
    if (sel == null || !C.tiles[sel]) { o.appendChild(el("p", "hint", "Clique sur un cadre de l'aperçu pour le régler (taille, options, retirer).")); return; }
    const t = C.tiles[sel], [id] = t, m = MODULES.find(x => x[0] === id);
    const head = el("div", "s2-o-head"); head.append(el("b", "", `${m ? m[3] : ""} ${modName(id)}`), el("small", "", m ? m[2] : ""));
    o.appendChild(head);
    const size = el("div", "s2-o-size");
    const step = (label, i, d, max) => { const w = el("span", "s2-step"); w.appendChild(el("span", "", label));
      const minus = el("button", "btn-ghost-sm", "−"), v = el("b", "", String(t[i])), plus = el("button", "btn-ghost-sm", "+");
      minus.type = plus.type = "button"; minus.setAttribute("aria-label", label + " moins"); plus.setAttribute("aria-label", label + " plus");
      minus.disabled = t[i] <= 1; plus.disabled = t[i] >= max;
      minus.addEventListener("click", () => { t[i] = Math.max(1, t[i] - 1); C.layout = "perso"; change(); });
      plus.addEventListener("click", () => { t[i] = Math.min(max, t[i] + 1); C.layout = "perso"; change(); });
      w.append(minus, v, plus); return w; };
    size.append(step("Largeur", 1, 1, C.cols), step("Hauteur", 2, 1, 4));
    const rm = el("button", "btn-danger-ghost btn-sm", "Retirer"); rm.type = "button";
    rm.addEventListener("click", () => { C.tiles.splice(sel, 1); sel = null; C.layout = "perso"; change(); });
    size.appendChild(rm);
    o.appendChild(size);
    (MOD_OPTS[id] || []).forEach(([k, label, type, def, a, b, c]) => {
      const set = (v) => { C.mopts[id] = Object.assign({}, C.mopts[id], { [k]: v }); save(); };
      const r = el("label", "s2-row"); r.appendChild(el("span", "", label));
      const cur = mopt(id, k);
      if (type === "bool") { const l = el("span", "switch"); const i = el("input"); i.type = "checkbox"; i.checked = !!cur; i.addEventListener("change", () => set(i.checked)); l.append(i, el("span")); r.appendChild(l); }
      else if (type === "range") { const w = el("span", "s2-rng"); const i = el("input"); i.type = "range"; i.min = a; i.max = b; i.step = c; i.value = cur; const v = el("b", "", String(cur)); i.addEventListener("input", () => { set(+i.value); v.textContent = i.value; }); w.append(i, v); r.appendChild(w); }
      else if (type === "select") { const s = el("select"); a.forEach(([v, tx]) => { const op = el("option", "", tx); op.value = v; s.appendChild(op); }); s.value = cur; s.addEventListener("change", () => set(s.value)); r.appendChild(s); }
      else { const i = el("input", "s2-txt"); i.value = cur; i.maxLength = 200; i.addEventListener("input", () => set(i.value)); r.appendChild(i); }
      o.appendChild(r);
    });
  }

  // ---------------- entrées ----------------
  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="9" height="12" rx="1.5"/><rect x="13" y="4" width="9" height="12" rx="1.5"/><path d="M6.5 20h11"/></svg>';
  const anchor = document.getElementById("palette-btn");
  if (anchor && anchor.parentElement) {
    const b = el("button", "icon-btn rm-bell s2-btn"); b.type = "button"; b.title = "Double écran"; b.setAttribute("aria-label", "Double écran");
    b.innerHTML = ICON; b.addEventListener("click", config);
    anchor.parentElement.insertBefore(b, anchor.nextSibling);
  }
  const railAnchor = document.querySelector('.rail-btn[data-tab="vm"]');
  if (railAnchor) {
    const r = el("button", "rail-btn s2-rail"); r.type = "button"; r.title = "Double écran : gérer la deuxième fenêtre (Ctrl+Maj+2)";
    r.innerHTML = `<span class="rail-icon">${ICON.replace("<svg ", '<svg width="18" height="18" ')}</span><span class="rail-label">Double écran</span>`;
    r.addEventListener("click", config);
    railAnchor.after(r);
  }
  document.addEventListener("keydown", (e) => { if (e.ctrlKey && e.shiftKey && (e.key === "2" || e.code === "Digit2")) { e.preventDefault(); isOpen() ? config() : open2(); } });
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Double écran", icon: "🖥", label: "Double écran : gérer", run: config },
    { group: "Double écran", icon: "🖥", label: "Double écran : ouvrir la deuxième fenêtre", run: () => open2() },
    { group: "Double écran", icon: "🖥", label: "Double écran : fermer", run: close2 },
    ...Object.entries(LAYOUTS).map(([k, D]) => ({ group: "Double écran", icon: "▦", label: `Double écran : disposition « ${D.label} »`,
      run: () => { C.layout = k; C.cols = D.cols; C.tiles = D.tiles.map(t => t.slice()); save(); root && render(); } })),
  ]);
  window.Screen2 = { config, open: open2, close: close2, relay: (msg) => post({ kind: "ws", msg }), cfg: () => C, status: () => status };
})();
