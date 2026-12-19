// ===================================================================================
// Mini-lecteur Spotify en verre liquide.
//  - Bulle compacte : pochette, titre, artiste, progression, ⏮ ⏯ ⏭, volume, ＋ (menu).
//  - Clic sur la pochette : mode étendu (grande pochette, aléatoire, répétition).
//  - Couleurs d'ambiance tirées de la pochette (halo, teinte, progression).
//  - Se déplace partout (élan + aimant aux bords), se replie en une flèche, raccourcis clavier.
// Léger : un relevé toutes les 4 s en lecture (12 s en pause), rien quand la fenêtre est cachée ;
// la progression avance toute seule entre deux relevés.
// ===================================================================================
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const get = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (_) { return d; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
  const api = async (method, url, body) => {
    const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
    return r.json();
  };
  const fmt = (ms) => { const s = Math.max(0, Math.floor((ms || 0) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const ic = {
    prev: '<path d="M6.5 5.5v13"/><path d="M19 6v12l-9.5-6z" fill="currentColor"/>',
    next: '<path d="M17.5 5.5v13"/><path d="M5 6v12l9.5-6z" fill="currentColor"/>',
    play: '<path d="M8 5.2v13.6L19 12z" fill="currentColor"/>',
    pause: '<rect x="6.5" y="5" width="3.6" height="14" rx="1.2" fill="currentColor"/><rect x="13.9" y="5" width="3.6" height="14" rx="1.2" fill="currentColor"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    shuffle: '<path d="M4 7h3.5c4 0 5 10 9 10H20M4 17h3.5c1.6 0 2.7-1.6 3.6-3.6M14 8.6c.8-1 1.7-1.6 2.5-1.6H20M17.5 4.5 20 7l-2.5 2.5M17.5 14.5 20 17l-2.5 2.5"/>',
    repeat: '<path d="M5 11V9a3 3 0 0 1 3-3h11M16 3l3 3-3 3M19 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3"/>',
    heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
    note: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
    restart: '<path d="M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    chevL: '<path d="M14.5 6 8.5 12l6 6"/>',
    chevR: '<path d="M9.5 6l6 6-6 6"/>',
    vol: '<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z" fill="currentColor" stroke-linejoin="round"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
    mute: '<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z" fill="currentColor" stroke-linejoin="round"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
    expand: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>',
    lyrics: '<path d="M5 4.5h14a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2h-6.5L8 20.5V17H5a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2z"/><path d="M7.5 9h9M7.5 12.5h6"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    pc: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M8.5 20h7M12 16.5V20"/>',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
    speaker: '<rect x="5.5" y="2.5" width="13" height="19" rx="3"/><circle cx="12" cy="14.5" r="3.2"/><circle cx="12" cy="7" r="1.2"/>',
    tv: '<rect x="2.5" y="5" width="19" height="12.5" rx="2"/><path d="M8 21h8"/>',
  };
  const svg = (k, sw = 1.8) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${ic[k]}</svg>`;
  const coverSrc = (url) => !url ? "" : /^https:/.test(url) ? "/spotify/cover?u=" + encodeURIComponent(url) : url;

  // ---------- Construction ----------
  const pill = mk("div", "sp-pill");
  pill.innerHTML = `
    <div class="sp-art" aria-hidden="true"></div>
    <button class="sp-tuck" data-a="tuck" title="Replier sur le côté (il reste une flèche)" aria-label="Replier le lecteur"></button>
    <div class="sp-cover" data-a="expand" role="button" tabindex="0" aria-label="Agrandir ou réduire le lecteur"
         title="Clic : agrandir / réduire · Glisser : déplacer">
      <img class="sp-img" alt="" draggable="false"><img class="sp-img" alt="" draggable="false">
      <span class="sp-cover-ph">${svg("note", 1.6)}</span>
      <span class="sp-vinyl" aria-hidden="true"></span>
      <div class="sp-lyrics" aria-label="Paroles"><div class="sp-lyrics-in"></div></div>
      <span class="sp-cover-hint">${svg("expand", 2)}</span>
    </div>
    <div class="sp-col">
      <div class="sp-head-row">
        <div class="sp-title"><div class="sp-title-in"><b class="sp-name"></b></div></div>
        <span class="sp-sleep" title="Minuteur de sommeil">${svg("moon", 2)}<span class="sp-sleep-t"></span></span>
        <button class="sp-btn sp-lyr-btn" data-a="lyrics" title="Paroles (Ctrl+Alt+L)" aria-label="Paroles">${svg("lyrics", 1.7)}</button>
        <button class="sp-btn sp-like" data-a="like" title="Ajouter à tes titres likés" aria-label="J'aime">${svg("heart", 1.9)}</button>
      </div>
      <div class="sp-sub-row"><span class="sp-artist"></span><span class="sp-eqm" aria-hidden="true"><i></i><i></i><i></i></span><span class="sp-lyric-line"></span></div>
      <div class="sp-prog">
        <span class="sp-t sp-cur">0:00</span>
        <div class="sp-bar"><i></i><b></b><em class="sp-tip">0:00</em></div>
        <span class="sp-t sp-dur">0:00</span>
      </div>
      <div class="sp-ctl-row">
        <div class="sp-ctrls">
          <button class="sp-btn sp-small" data-a="shuffle" title="Aléatoire" aria-label="Aléatoire">${svg("shuffle")}</button>
          <button class="sp-btn" data-a="previous" title="Précédent (double-clic : début du morceau)" aria-label="Précédent">${svg("prev")}</button>
          <button class="sp-btn sp-main" data-a="toggle" title="Lecture / pause (Ctrl+Alt+Espace)" aria-label="Lecture">${svg("play")}</button>
          <button class="sp-btn" data-a="next" title="Suivant (Ctrl+Alt+→)" aria-label="Suivant">${svg("next")}</button>
          <button class="sp-btn sp-small" data-a="repeat" title="Répétition" aria-label="Répétition">${svg("repeat")}</button>
        </div>
        <div class="sp-vol">
          <button class="sp-btn sp-mute" data-a="mute" title="Couper / remettre le son" aria-label="Muet">${svg("vol")}</button>
          <div class="sp-vol-track">
            <input type="range" min="0" max="100" value="50" class="sp-vol-range" aria-label="Volume">
            <span class="sp-vol-val">50 %</span>
          </div>
        </div>
        <button class="sp-btn sp-plus" data-a="menu" title="Playlists, file d'attente, recherche, appareils, apparence" aria-label="Menu">${svg("plus", 2)}</button>
      </div>
      <div class="sp-next" title="Passer au morceau suivant"></div>
    </div>
    <div class="sp-connect"><button class="sp-connect-btn">${svg("note")}<span>Connecter Spotify</span></button></div>`;
  const menu = mk("div", "sp-menu");
  // Languette laissée au bord de l'écran quand le lecteur est replié
  const edge = mk("button", "sp-edge");
  edge.type = "button";
  edge.setAttribute("aria-label", "Ressortir le lecteur");
  edge.innerHTML = `<span class="sp-edge-cover"></span><span class="sp-edge-arrow"></span><span class="sp-eq"><i></i><i></i><i></i></span>`;
  document.body.append(menu, pill, edge);

  // ---------- Apparence : verre liquide ----------
  const LOOK_DEFAULT = { style: "clair", refraction: 55, transparence: 85, forme: "capsule", reflet: true, ambiance: true };
  const STYLES = {
    clair: { label: "Liquide clair", blur: 0.6, sat: 1.7, bright: 1.06, dim: 0.06 },
    givre: { label: "Givré", blur: 14, sat: 1.8, bright: 1.08, dim: 0.10 },
    fume: { label: "Fumé", blur: 3, sat: 1.25, bright: 0.72, dim: 0.22 },
  };
  let look = { ...LOOK_DEFAULT };
  try { look = { ...LOOK_DEFAULT, ...JSON.parse(get("spLook", "{}") || "{}") }; } catch (_) {}
  let mode = get("spMode", "compact") === "grand" ? "grand" : "compact";
  const G = window.LiquidGlass;
  const pillGlass = G ? G.attach(pill, { shape: look.forme, bezel: 22, thickness: 26 }) : null;
  const menuGlass = G ? G.attach(menu, { radius: 24, bezel: 16, thickness: 20 }) : null;
  const edgeGlass = G ? G.attach(edge, { radius: 16, bezel: 9, thickness: 12 }) : null;
  function glassShape() {
    if (mode === "grand") return { shape: "capsule", radius: 30 };
    return { shape: look.forme, radius: undefined };
  }
  function applyLook() {
    const st = STYLES[look.style] || STYLES.clair;
    const t = Math.max(0, Math.min(100, +look.transparence)) / 100;
    for (const el of [pill, edge]) {
      el.style.setProperty("--lg-blur", (st.blur + (1 - t) * 10).toFixed(1) + "px");
      el.style.setProperty("--lg-sat", st.sat);
      el.style.setProperty("--lg-bright", st.bright);
      el.style.setProperty("--lg-dim", (st.dim + (1 - t) * 0.5 + (el === pill && mode === "grand" ? 0.14 : 0)).toFixed(3));
      el.dataset.look = look.style;
    }
    // Le menu est plein de texte : verre plus dépoli et plus sombre pour rester lisible sur n'importe quel fond
    menu.style.setProperty("--lg-blur", Math.max(18, st.blur + 10 + (1 - t) * 10).toFixed(1) + "px");
    menu.style.setProperty("--lg-sat", Math.max(1.5, st.sat));
    menu.style.setProperty("--lg-bright", Math.min(st.bright, 0.95));
    menu.style.setProperty("--lg-dim", (0.32 + st.dim + (1 - t) * 0.3).toFixed(3));
    menu.dataset.look = look.style;
    pill.dataset.shape = look.forme;
    pill.dataset.mode = mode;
    pill.classList.toggle("no-ambiance", !look.ambiance);
    const k = Math.max(0, Math.min(100, +look.refraction)) / 100;
    pillGlass?.update({ ...glassShape(), strength: k });
    menuGlass?.update({ strength: k * 0.8 });
    edgeGlass?.update({ strength: k });
    if (!look.reflet) for (const el of [pill, menu, edge]) el.style.setProperty("--la", "-40deg");
  }
  function saveLook(change) {
    look = { ...look, ...change };
    set("spLook", JSON.stringify(look));
    applyLook();
    if (change.forme) requestAnimationFrame(() => { keepInView(); applyTuck(false); if (menuOpen) placeMenu(); });
    if ("ambiance" in change) paintAmbiance();
  }
  // Le reflet suit la souris (une variable CSS par image au plus, rien n'est recalculé)
  let lightRaf = 0, lx = 0, ly = 0;
  window.addEventListener("pointermove", (e) => {
    if (!look.reflet || !visible) return;
    lx = e.clientX; ly = e.clientY;
    if (lightRaf) return;
    lightRaf = requestAnimationFrame(() => {
      lightRaf = 0;
      for (const el of [pill, menu]) {
        if (el === menu && !menuOpen) continue;
        const r = el.getBoundingClientRect();
        const a = Math.atan2(ly - (r.top + r.height / 2), lx - (r.left + r.width / 2)) * 180 / Math.PI + 90;
        el.style.setProperty("--la", a.toFixed(1) + "deg");
      }
    });
  }, { passive: true });

  // Bouton d'affichage dans la barre du haut
  const topBtn = mk("button", "icon-btn sp-top-btn");
  topBtn.type = "button";
  topBtn.title = "Mini-lecteur Spotify";
  topBtn.innerHTML = svg("note");
  const anchor = $("#theme-btn");
  if (anchor) anchor.before(topBtn);

  let st = { active: false }, status = { configured: false, connected: false }, pollT = null, tickT = null, volT = null;
  let visible = get("spVisible", "1") === "1", tab = get("spTab", "playlists"), menuOpen = false;
  let tucked = get("spTucked", "0") === "1";
  let lastVolume = 50, likedUri = "", liked = false, lastPct = 0;
  let lyricsOn = get("spLyrics", "0") === "1", lyrics = { key: "", lines: [], synced: false, state: "" }, lyricIdx = -2, lyricT = 0;
  let nextUri = "", sleep = null;  // sleep = { until: horodatage } ou { endOf: uri du morceau }

  function show(v) {
    visible = v;
    set("spVisible", v ? "1" : "0");
    pill.classList.toggle("hidden", !v);
    topBtn.classList.toggle("active", v);
    if (!v) closeMenu();
    applyTuck(false);
    schedule(0);
  }

  // ---------- Couleurs d'ambiance tirées de la pochette ----------
  let ambiance = null;
  function extractColors(img) {
    try {
      const c = document.createElement("canvas");
      c.width = c.height = 28;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(img, 0, 0, 28, 28);
      const d = g.getImageData(0, 0, 28, 28).data;
      const bins = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i] / 255, gg = d[i + 1] / 255, b = d[i + 2] / 255;
        const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), s = mx ? (mx - mn) / mx : 0;
        if (mx < 0.12) continue;
        let h = 0;
        if (mx !== mn) h = mx === r ? ((gg - b) / (mx - mn)) % 6 : mx === gg ? (b - r) / (mx - mn) + 2 : (r - gg) / (mx - mn) + 4;
        const bin = bins[Math.floor(((h * 60 + 360) % 360) / 30)];
        const w = 0.05 + s * s * mx;
        bin.w += w; bin.r += d[i] * w; bin.g += d[i + 1] * w; bin.b += d[i + 2] * w;
      }
      const order = bins.map((b, i) => ({ ...b, i })).filter(b => b.w > 0).sort((a, b) => b.w - a.w);
      if (!order.length) return null;
      const col = (b) => [b.r / b.w, b.g / b.w, b.b / b.w];
      const c1 = col(order[0]);
      const far = order.find(b => Math.min(Math.abs(b.i - order[0].i), 12 - Math.abs(b.i - order[0].i)) >= 2 && b.w > order[0].w * 0.12);
      const c2 = far ? col(far) : c1.map(v => v * 0.7);
      return [vivid(c1), vivid(c2)];
    } catch (_) { return null; }  // image d'une autre origine : on garde les couleurs du thème
  }
  // Rend une couleur assez lumineuse et saturée pour briller sur un fond sombre
  function vivid([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    let h = 0, s = 0, l = (mx + mn) / 2;
    if (mx !== mn) {
      const dd = mx - mn;
      s = l > 0.5 ? dd / (2 - mx - mn) : dd / (mx + mn);
      h = mx === r ? (g - b) / dd + (g < b ? 6 : 0) : mx === g ? (b - r) / dd + 2 : (r - g) / dd + 4;
      h /= 6;
    }
    s = Math.max(s, 0.55); l = Math.min(0.68, Math.max(0.55, l));
    return `hsl(${Math.round(h * 360)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`;
  }
  function paintAmbiance() {
    for (const el of [pill, menu, edge]) {
      if (ambiance && look.ambiance) { el.style.setProperty("--sp-c1", ambiance[0]); el.style.setProperty("--sp-c2", ambiance[1]); }
      else { el.style.removeProperty("--sp-c1"); el.style.removeProperty("--sp-c2"); }
    }
  }

  // ---------- Pochette : fondu enchaîné à chaque changement de morceau ----------
  const imgs = [...pill.querySelectorAll(".sp-img")];
  let imgIdx = 0, coverUrl = null, coverDir = "", coverDirT = 0;
  function nudgeCover(dir) {  // « next » : la nouvelle pochette arrive par la droite ; « prev » : par la gauche
    coverDir = dir;
    clearTimeout(coverDirT);
    coverDirT = setTimeout(() => { coverDir = ""; }, 5000);
  }
  function setCover(url) {
    if (url === coverUrl) return;
    coverUrl = url;
    const edgeCover = $(".sp-edge-cover", edge);
    if (!url) {
      imgs.forEach(i => i.classList.remove("on"));
      pill.classList.add("no-cover");
      edgeCover.style.backgroundImage = "";
      ambiance = null; paintAmbiance();
      return;
    }
    const next = imgs[1 - imgIdx];
    const dir = coverDir;
    coverDir = "";
    if (dir) {  // position de départ, sans animation
      next.style.transition = "none";
      next.style.transform = `translateX(${dir === "prev" ? -30 : 30}%) scale(0.96)`;
      void next.offsetWidth;
    }
    next.onload = () => {
      if (coverUrl !== url) return;
      const old = imgs[imgIdx];
      next.style.transition = ""; next.style.transform = "";
      if (dir) {
        old.style.transform = `translateX(${dir === "prev" ? 30 : -30}%) scale(0.96)`;
        setTimeout(() => { old.style.transform = ""; }, 900);
      }
      old.classList.remove("on");
      next.classList.add("on");
      imgIdx = 1 - imgIdx;
      pill.classList.remove("no-cover");
      pill.classList.remove("cover-pop"); void pill.offsetWidth; pill.classList.add("cover-pop");
      edgeCover.style.backgroundImage = `url("${next.src}")`;
      ambiance = extractColors(next);
      paintAmbiance();
    };
    next.onerror = () => {
      if (coverUrl !== url) return;
      if (next.src.includes("/spotify/cover?")) { next.crossOrigin = null; next.src = url; return; }  // relais indisponible : image directe
      pill.classList.add("no-cover");
    };
    next.crossOrigin = /^\/|^data:/.test(coverSrc(url)) ? null : "anonymous";
    next.src = coverSrc(url);
  }

  // ---------- Replier contre le bord (il ne reste qu'une flèche) ----------
  function sideOf() {
    const r = pill.getBoundingClientRect();
    return r.left + r.width / 2 > window.innerWidth / 2 ? "right" : "left";
  }
  function applyTuck(animate = true) {
    const side = sideOf();
    const r = pill.getBoundingClientRect();
    pill.dataset.side = edge.dataset.side = side;
    $(".sp-tuck", pill).innerHTML = svg(side === "right" ? "chevR" : "chevL", 2);
    $(".sp-edge-arrow", edge).innerHTML = svg(side === "right" ? "chevL" : "chevR", 2.2);
    pill.style.setProperty("--tuck-x", (side === "right" ? window.innerWidth - r.left + 24 : -(r.right + 24)) + "px");
    edge.style.top = Math.min(Math.max(8, r.top + r.height / 2 - 46), window.innerHeight - 100) + "px";
    pill.classList.toggle("no-anim", !animate);
    pill.classList.toggle("tucked", tucked && visible);
    edge.classList.toggle("show", tucked && visible);
    if (!animate) requestAnimationFrame(() => pill.classList.remove("no-anim"));
  }
  function tuck(v) {
    tucked = v;
    set("spTucked", v ? "1" : "0");
    if (v) closeMenu();
    applyTuck(true);
    schedule(v ? 0 : 150);
  }
  edge.addEventListener("click", () => tuck(false));
  topBtn.addEventListener("click", () => { set("spChosen", "1"); show(!visible); });

  // ---------- Position : glisser avec élan, aimant aux bords ----------
  const M = 14;  // marge aux bords de la fenêtre
  function setXY(x, y) {
    const w = pill.offsetWidth, h = pill.offsetHeight;
    x = Math.min(Math.max(M, x), window.innerWidth - w - M);
    y = Math.min(Math.max(M, y), window.innerHeight - h - M);
    pill.style.left = x + "px"; pill.style.top = y + "px";
    pill.style.right = pill.style.bottom = "auto";
    return [x, y];
  }
  function savePos() {
    const r = pill.getBoundingClientRect();
    const fx = (r.left - M) / Math.max(1, window.innerWidth - r.width - 2 * M);
    const fy = (r.top - M) / Math.max(1, window.innerHeight - r.height - 2 * M);
    set("spPos2", JSON.stringify({ fx: Math.min(1, Math.max(0, fx)), fy: Math.min(1, Math.max(0, fy)) }));
  }
  function place() {
    let pos = null;
    try { pos = JSON.parse(get("spPos2", "null") || "null"); } catch (_) {}
    const w = pill.offsetWidth, h = pill.offsetHeight;
    if (pos) setXY(M + pos.fx * (window.innerWidth - w - 2 * M), M + pos.fy * (window.innerHeight - h - 2 * M));
    else setXY(window.innerWidth - w - 26, window.innerHeight - h - 112);
  }
  // Après un changement de taille : on garde le coin le plus proche à sa place
  function keepInView(before) {
    const b = before || pill.getBoundingClientRect();
    requestAnimationFrame(() => {
      const w = pill.offsetWidth, h = pill.offsetHeight;
      const right = b.left + b.width / 2 > window.innerWidth / 2, low = b.top + b.height / 2 > window.innerHeight / 2;
      setXY(right ? b.right - w : b.left, low ? b.bottom - h : b.top);
      savePos();
      applyTuck(false);
      if (menuOpen) placeMenu();
    });
  }
  let fling = 0;
  pill.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || tucked || e.target.closest("button, input")) return;
    if (lyricsOn && mode === "grand" && e.target.closest(".sp-lyrics")) return;  // les lignes de paroles se cliquent
    cancelAnimationFrame(fling);
    const r = pill.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    const sx = e.clientX, sy = e.clientY;
    let moved = false, samples = [];
    pill.setPointerCapture(e.pointerId);
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
      if (!moved) { moved = true; pill.classList.add("dragging"); }
      setXY(ev.clientX - dx, ev.clientY - dy);
      samples.push([ev.clientX, ev.clientY, performance.now()]);
      if (samples.length > 6) samples.shift();
      if (menuOpen) placeMenu();
    };
    const up = (ev) => {
      pill.removeEventListener("pointermove", move);
      pill.removeEventListener("pointerup", up);
      pill.removeEventListener("pointercancel", up);
      if (!moved) {
        if (ev.type === "pointerup" && e.target.closest(".sp-cover") && !(lyricsOn && mode === "grand" && e.target.closest(".sp-lyrics"))) toggleMode();
        return;
      }
      pill.classList.remove("dragging");
      // Élan : la bulle continue un peu sur sa lancée, puis s'aimante au bord le plus proche
      savePos();
      let vx = 0, vy = 0;
      const now0 = performance.now(), recent = samples.filter(sm => now0 - sm[2] < 90);
      if (recent.length > 1) {
        const a = recent[0], b = recent[recent.length - 1], dt = Math.max(16, b[2] - a[2]);
        vx = (b[0] - a[0]) / dt; vy = (b[1] - a[1]) / dt;
        const sp = Math.hypot(vx, vy);
        if (sp > 3) { vx *= 3 / sp; vy *= 3 / sp; }  // pas de lancer démesuré
      }
      let last = performance.now();
      const step = (now) => {
        const dt = Math.min(32, now - last); last = now;
        const rr = pill.getBoundingClientRect();
        const [nx, ny] = setXY(rr.left + vx * dt, rr.top + vy * dt);
        if (Math.abs(nx - (rr.left + vx * dt)) > 0.5) vx = 0;   // bord atteint
        if (Math.abs(ny - (rr.top + vy * dt)) > 0.5) vy = 0;
        vx *= Math.pow(0.88, dt / 16); vy *= Math.pow(0.88, dt / 16);
        if (Math.hypot(vx, vy) > 0.05) { fling = requestAnimationFrame(step); return; }
        snap();
      };
      fling = requestAnimationFrame(step);
    };
    pill.addEventListener("pointermove", move);
    pill.addEventListener("pointerup", up);
    pill.addEventListener("pointercancel", up);
  });
  function snap() {
    const r = pill.getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight, S = 48;
    let x = r.left, y = r.top;
    if (x - M < S) x = M; else if (W - r.right - M < S) x = W - r.width - M;
    if (y - M < S) y = M; else if (H - r.bottom - M < S) y = H - r.height - M;
    pill.classList.add("snapping");
    setXY(x, y);
    setTimeout(() => { pill.classList.remove("snapping"); savePos(); applyTuck(false); }, 260);
  }
  pill.addEventListener("dblclick", (e) => {
    if (e.target.closest("button, input, .sp-cover")) return;
    set("spPos2", "null");
    pill.classList.add("snapping"); place(); setTimeout(() => pill.classList.remove("snapping"), 260);
  });
  const onViewport = () => { place(); applyTuck(false); if (menuOpen) placeMenu(); };
  window.addEventListener("resize", onViewport);
  // Filet de sécurité : certains changements de taille n'envoient pas d'événement « resize »
  let vpW = window.innerWidth, vpH = window.innerHeight;
  new ResizeObserver(() => {
    if (window.innerWidth === vpW && window.innerHeight === vpH) return;
    vpW = window.innerWidth; vpH = window.innerHeight;
    onViewport();
  }).observe(document.documentElement);
  function ensureVisible() {
    if (tucked || !visible || pill.classList.contains("dragging") || pill.classList.contains("snapping")) return;
    const r = pill.getBoundingClientRect();
    if (r.right > window.innerWidth + 1 || r.bottom > window.innerHeight + 1 || r.left < -1 || r.top < -1) onViewport();
  }

  // ---------- Mode compact / étendu ----------
  function toggleMode(force) {
    const before = pill.getBoundingClientRect();
    mode = force || (mode === "grand" ? "compact" : "grand");
    set("spMode", mode);
    pill.classList.add("morphing");
    applyLook();
    keepInView(before);
    setTimeout(() => { pill.classList.remove("morphing"); marquee(); lyricIdx = -2; updateLyric(); loadNext(); }, 420);
  }
  $(".sp-cover", pill).addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleMode(); } });

  // ---------- Paroles synchronisées (LRCLIB, une demande par morceau, seulement si les paroles sont affichées) ----------
  const lyrBox = $(".sp-lyrics", pill), lyrIn = $(".sp-lyrics-in", pill), lyrLine = $(".sp-lyric-line", pill);
  function setLyricsOn(v) {
    lyricsOn = v;
    set("spLyrics", v ? "1" : "0");
    pill.classList.toggle("lyr", v);
    $(".sp-lyr-btn", pill).classList.toggle("on", v);
    if (v) { if (lyrics.state && lyrics.state !== "loading") lyrics.key = ""; loadLyrics(); }
    lyricIdx = -2; updateLyric();
  }
  async function loadLyrics() {
    const t = st.track;
    if (!lyricsOn || !t) return;
    const key = t.uri || t.name + t.artists;
    // Même morceau : pas de nouvelle demande, sauf après une erreur réseau (nouvel essai au bout de 15 s)
    if (lyrics.key === key && !(lyrics.state === "error" && Date.now() - (lyrics.at || 0) > 15000)) return;
    lyrics = { key, lines: [], synced: false, state: "loading" };
    paintLyrics();
    const q = new URLSearchParams({ title: t.name, artist: t.artists, album: t.album || "", duration: Math.round((t.duration || 0) / 1000) });
    let r = null;
    try { r = await api("GET", "/spotify/lyrics?" + q); } catch (_) {}
    if (lyrics.key !== key) return;
    if (!r) lyrics = { key, lines: [], synced: false, state: "error", error: "Le serveur ne répond pas : nouvel essai dans un instant." };
    else if (!r.found) lyrics = { key, lines: [], synced: false, state: r.error ? "error" : "none", error: r.error };
    else if (r.instrumental) lyrics = { key, lines: [], synced: false, state: "instrumental" };
    else lyrics = { key, lines: r.lines || [], synced: !!r.synced, state: "ok" };
    lyrics.at = Date.now();
    paintLyrics();
    // En mode compact, seule la ligne en cours s'affiche : on dit clairement quand il n'y a rien à montrer
    if (mode === "compact") {
      const why = { none: "Pas de paroles trouvées pour ce titre.", error: lyrics.error, instrumental: "Morceau instrumental : pas de paroles." }[lyrics.state]
        || (lyrics.state === "ok" && !lyrics.synced ? "Paroles non synchronisées : passe en mode étendu pour les lire." : "");
      if (why) toast(why, lyrics.state === "error" ? "error" : "info");
    }
  }
  function paintLyrics() {
    lyrIn.innerHTML = "";
    lyrBox.querySelector(".sp-lyrics-msg")?.remove();
    lyrBox.classList.toggle("plain", lyrics.state === "ok" && !lyrics.synced);
    const msg = { loading: "Recherche des paroles…", none: "Pas de paroles trouvées pour ce titre.", instrumental: "Morceau instrumental ♪", error: lyrics.error }[lyrics.state];
    if (msg) { const m = mk("div", "sp-lyrics-msg", msg); lyrBox.appendChild(m); }
    lyrics.lines.forEach((l, i) => {
      const d = mk("div", "sp-ly", l.text);
      if (lyrics.synced) d.addEventListener("click", (e) => { e.stopPropagation(); seekTo(Math.max(0, l.t)); });
      lyrIn.appendChild(d);
    });
    lyricIdx = -2;
    updateLyric();
  }
  function updateLyric() {
    clearTimeout(lyricT);
    const has = lyricsOn && lyrics.synced && lyrics.lines.length;
    pill.classList.toggle("has-line", !!has && lyricIdx >= 0);
    if (!has) return;
    const p = progress() + 250;  // léger temps d'avance : la ligne s'allume quand on l'entend
    let i = -1;
    for (let k = 0; k < lyrics.lines.length; k++) { if (lyrics.lines[k].t <= p) i = k; else break; }
    if (i !== lyricIdx) {
      lyricIdx = i;
      const els = lyrIn.children;
      for (let k = 0; k < els.length; k++) { els[k].classList.toggle("cur", k === i); els[k].classList.toggle("past", k < i); }
      const cur = els[Math.max(0, i)];
      if (cur && mode === "grand") lyrIn.style.transform = `translateY(${lyrBox.clientHeight * 0.42 - cur.offsetTop - cur.offsetHeight / 2}px)`;
      const text = i >= 0 ? lyrics.lines[i].text : "";
      pill.classList.toggle("has-line", i >= 0 && !!text);
      if (lyrLine.textContent !== text) { lyrLine.textContent = text; lyrLine.style.animation = "none"; void lyrLine.offsetWidth; lyrLine.style.animation = ""; }
    }
    // réveil précis pour la ligne suivante (pas de boucle permanente)
    const nxt = lyrics.lines[lyricIdx + 1];
    if (st.playing && nxt) lyricT = setTimeout(updateLyric, Math.max(60, Math.min(5000, nxt.t - p + 10)));
  }

  // ---------- À suivre (mode étendu, une demande par morceau) ----------
  async function loadNext() {
    const t = st.track;
    if (mode !== "grand" || !t || t.uri === nextUri) return;
    nextUri = t.uri;
    const box = $(".sp-next", pill);
    try {
      const q = await api("GET", "/spotify/queue");
      const n = q.queue?.[0];
      box.innerHTML = "";
      if (n) { box.append("À suivre · "); box.appendChild(mk("b", "", n.name)); box.append(" — " + n.artists); }
    } catch (_) { box.innerHTML = ""; }
  }
  $(".sp-next", pill).addEventListener("click", () => { nudgeCover("next"); cmd("next"); });

  // ---------- Minuteur de sommeil ----------
  const SLEEP_STEPS = [null, 15, 30, 45, 60, "fin"];
  function cycleSleep() {
    const curIdx = !sleep ? 0 : sleep.endOf ? 5 : SLEEP_STEPS.indexOf(sleep.step);
    const next = SLEEP_STEPS[(curIdx + 1) % SLEEP_STEPS.length];
    if (next === null) sleep = null;
    else if (next === "fin") sleep = { endOf: st.track?.uri || "", step: "fin" };
    else sleep = { until: Date.now() + next * 60000, step: next };
    toast(!sleep ? "Minuteur de sommeil désactivé." : sleep.endOf ? "La musique s'arrêtera à la fin de ce morceau." : `La musique s'arrêtera dans ${next} min.`, "success");
    paintSleep();
    if (menuOpen) renderHeader();
  }
  function paintSleep() {
    pill.classList.toggle("sleeping", !!sleep);
    if (!sleep) return;
    $(".sp-sleep-t", pill).textContent = sleep.endOf ? "fin" : Math.max(1, Math.ceil((sleep.until - Date.now()) / 60000)) + " min";
  }
  function checkSleep() {
    if (!sleep || !st.playing) return;
    const dur = st.track?.duration || 0;
    const done = sleep.until ? Date.now() >= sleep.until
      : (st.track?.uri !== sleep.endOf) || (dur && progress() >= dur - 1200);
    if (done) {
      sleep = null; paintSleep();
      st.progress = progress(); st.playing = false; st._t = Date.now(); render();
      cmd("pause");
      toast("Minuteur : musique en pause. Bonne nuit.", "success");
    } else paintSleep();
  }
  setInterval(checkSleep, 5000);

  // ---------- Affichage ----------
  function render() {
    const connected = status.connected;
    pill.classList.toggle("off", !connected);
    pill.classList.toggle("idle", connected && !st.active);
    const t = st.track;
    const playing = !!st.playing;
    pill.classList.toggle("playing", playing);
    edge.classList.toggle("playing", playing);
    $(".sp-main", pill).innerHTML = svg(playing ? "pause" : "play");
    $(".sp-main", pill).title = !connected || st.active ? "Lecture / pause (Ctrl+Alt+Espace)" : "Choisir un appareil (PC, téléphone, enceinte)";
    $(".sp-main", pill).setAttribute("aria-label", playing ? "Pause" : "Lecture");
    const art = $(".sp-art", pill);
    const src = coverSrc(t?.image || "");
    if (art.dataset.url !== src) { art.dataset.url = src; art.style.backgroundImage = src ? `url("${src}")` : ""; }
    setCover(t?.image || "");
    edge.title = t ? `${t.name} — ${t.artists}` : "Ressortir le lecteur";
    const name = $(".sp-name", pill), artist = $(".sp-artist", pill);
    const newName = t ? t.name : (connected ? (st.error ? "Aucun appareil actif" : "Rien en lecture") : "");
    const newArtist = t ? t.artists : (connected ? (st.active ? "＋ pour choisir une playlist" : "▶ pour choisir où écouter") : "");
    if (name.textContent !== newName || artist.textContent !== newArtist) {
      name.textContent = newName;
      artist.textContent = newArtist;
      $(".sp-title", pill).title = t ? `${t.name} — ${t.artists}${t.album ? "\n" + t.album : ""}${st.device?.name ? "\nSur : " + st.device.name : ""}` : "";
      marquee();
    }
    if (!document.activeElement?.classList.contains("sp-vol-range") && st.volume != null) {
      $(".sp-vol-range", pill).value = st.volume;
      volLabel(st.volume);
      if (st.volume > 0) lastVolume = st.volume;
    }
    $(".sp-mute", pill).innerHTML = svg(st.volume === 0 ? "mute" : "vol", 1.6);
    $(".sp-vol", pill).classList.toggle("disabled", !!(st.device && st.device.volume_ok === false));
    const sh = $('[data-a="shuffle"]', pill), rp = $('[data-a="repeat"]', pill);
    sh.classList.toggle("on", !!st.shuffle);
    rp.classList.toggle("on", !!st.repeat && st.repeat !== "off");
    rp.classList.toggle("one", st.repeat === "track");
    rp.title = { off: "Répétition : non", context: "Répète la playlist", track: "Répète le morceau" }[st.repeat || "off"];
    // Titre liké ? (une seule question par morceau)
    if (t?.uri && t.uri !== likedUri) {
      likedUri = t.uri; liked = false;
      api("GET", "/spotify/liked?uri=" + encodeURIComponent(t.uri)).then(r => { if (likedUri === t.uri) { liked = !!r.liked; paintLike(); } }).catch(() => {});
    }
    paintLike();
    tick();
    ensureVisible();
    if (lyricsOn && t) loadLyrics();
    if (t) loadNext();
    checkSleep();
    if (menuOpen) renderHeader();
  }
  function paintLike() { $(".sp-like", pill).classList.toggle("on", liked); }
  // Le titre défile doucement s'il est trop long (animation CSS, rien à calculer à chaque image)
  function marquee() {
    const box = $(".sp-title", pill), inner = $(".sp-title-in", pill);
    inner.classList.remove("scroll");
    requestAnimationFrame(() => {
      const over = inner.scrollWidth - box.clientWidth;
      if (over > 4) {
        inner.style.setProperty("--shift", -(over + 14) + "px");
        inner.style.setProperty("--dur", Math.max(6, over / 16) + "s");
        inner.classList.add("scroll");
      }
    });
  }
  function volLabel(v) {
    const r = $(".sp-vol-range", pill);
    const lab = $(".sp-vol-val", pill);
    lab.textContent = v + " %";
    lab.style.left = `calc(${v}% + ${(0.5 - v / 100) * 10}px)`;
    r.style.setProperty("--v", v + "%");
  }
  function progress() {
    if (!st.track) return 0;
    const p = st.progress + (st.playing ? Date.now() - st._t : 0);
    return Math.min(p, st.track.duration || p);
  }
  function tick() {
    const dur = st.track?.duration || 0, p = progress();
    $(".sp-cur", pill).textContent = fmt(p);
    $(".sp-dur", pill).textContent = "-" + fmt(Math.max(0, dur - p));
    const pct = dur ? (100 * p / dur) : 0;
    const barEl = $(".sp-bar", pill);
    const jump = Math.abs(pct - lastPct) > 4 || !st.playing;
    barEl.classList.toggle("jump", jump);
    lastPct = pct;
    // en lecture, on vise la position d'ici une seconde : la barre glisse en continu jusqu'au prochain tic
    const glide = st.playing && dur && !jump && !pill.classList.contains("seeking");
    const ahead = glide ? Math.min(100, 100 * Math.min(dur, p + 1000) / dur) : pct;
    $(".sp-bar i", pill).style.width = ahead + "%";
    $(".sp-bar b", pill).style.left = ahead + "%";
    if (st.playing && dur && p >= dur - 300) schedule(700);  // fin du morceau : on relit tout de suite le suivant
    if (lyricsOn) updateLyric();
  }

  // ---------- Relevés ----------
  async function refresh() {
    try {
      status = await api("GET", "/spotify/status");
      // pas encore configuré : pas de grosse pastille par-dessus tout ; le bouton ♫ du haut l'ouvre quand tu veux
      if (!status.configured && !status.connected && visible && get("spChosen", "0") !== "1") show(false);
      if (status.connected) {
        const s = await api("GET", "/spotify/state");
        if (s.error) { st = { active: false, error: s.error }; }
        else { st = s; st._t = Date.now(); }
      }
    } catch (_) {}
    render();
  }
  function schedule(delay) {
    clearTimeout(pollT);
    clearInterval(tickT);
    if (!visible || document.hidden) return;
    pollT = setTimeout(async () => {
      await refresh();
      schedule(!status.connected ? 60000 : tucked ? (st.playing ? 10000 : 30000) : st.playing ? 4000 : 12000);
    }, delay);
    if (st.playing && !tucked) tickT = setInterval(tick, 1000);
  }
  document.addEventListener("visibilitychange", () => schedule(document.hidden ? 0 : 200));
  window.addEventListener("message", (e) => { if (e.data === "spotify-connected") { schedule(300); toast("Spotify connecté.", "success"); } });

  // ---------- Reconnexion automatique ----------
  // L'identifiant de l'appli et la connexion sont gardés (chiffrés) même après une mise à jour. Si Spotify a quand
  // même coupé la connexion, on la refait toute seule au premier clic dans l'app (une fenêtre s'ouvre et se referme :
  // Spotify ne redemande rien puisque l'accès a déjà été accordé). Désactivable : localStorage spAutoReconnect = "0".
  let autoTried = false;
  document.addEventListener("pointerdown", (e) => {
    if (autoTried || !status || !status.configured || status.connected) return;
    let pref = "1"; try { pref = localStorage.getItem("spAutoReconnect") || "1"; } catch (_) {}
    if (pref !== "1" || e.target.closest(".sp-pill, .sp-menu, input, textarea")) return;
    autoTried = true;
    const w = window.open("/spotify/login", "spotify-login", "width=520,height=760");
    if (w) toast("Reconnexion à Spotify…", "info");
  }, true);

  async function cmd(action, extra = {}, quiet = true) {
    const r = await api("POST", "/spotify/cmd", { action, ...extra });
    if (r.error) toast(r.error, "error");
    else if (!quiet) toast(r.result, "success");
    schedule(350);
    return r;
  }

  // ---------- Commandes ----------
  function togglePlay() {
    st.playing ? (st.progress = progress(), st.playing = false) : (st.playing = true);
    st._t = Date.now();
    render();
    return cmd(st.playing ? "play" : "pause");
  }
  function setVolume(v) {
    v = Math.max(0, Math.min(100, Math.round(v)));
    st.volume = v;
    $(".sp-vol-range", pill).value = v;
    volLabel(v);
    $(".sp-mute", pill).innerHTML = svg(v === 0 ? "mute" : "vol", 1.6);
    clearTimeout(volT);
    volT = setTimeout(() => cmd("volume", { volume: v }), 220);
  }
  pill.addEventListener("click", (e) => {
    const b = e.target.closest(".sp-btn, .sp-tuck");
    if (!b) return;
    const a = b.dataset.a;
    if (a === "tuck") return tuck(true);
    if (a === "lyrics") return setLyricsOn(!lyricsOn);
    if (a === "menu") return menuOpen ? closeMenu() : openMenu();
    if (!status.connected) return openMenu();
    if (a === "toggle") {
      if (!st.active) return openMenuAt("devices");  // rien ne joue nulle part : on choisit un appareil
      return togglePlay();
    }
    if ((a === "next" || a === "previous") && st.active) nudgeCover(a === "next" ? "next" : "prev");
    if (a === "mute") { if (st.volume > 0) { lastVolume = st.volume; setVolume(0); } else setVolume(lastVolume || 50); return; }
    if (a === "like") {
      if (!st.track?.uri) return;
      liked = !liked; paintLike();
      b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop");
      return cmd("like", { uri: st.track.uri, state: liked });
    }
    if (a === "shuffle") { st.shuffle = !st.shuffle; render(); return cmd("shuffle", { state: st.shuffle }); }
    if (a === "repeat") { st.repeat = { off: "context", context: "track", track: "off" }[st.repeat || "off"]; render(); return cmd("repeat", { state: st.repeat }); }
    cmd(a);
  });
  $('[data-a="previous"]', pill).addEventListener("dblclick", (e) => { e.stopPropagation(); cmd("restart"); });
  // Barre de progression : clic ou glisser pour se déplacer dans le morceau
  const bar = $(".sp-bar", pill);
  bar.addEventListener("pointerdown", (e) => {
    if (!st.track?.duration) return;
    e.stopPropagation();
    bar.setPointerCapture(e.pointerId);
    pill.classList.add("seeking");
    const at = (ev) => {
      const r = bar.getBoundingClientRect();
      return Math.round(st.track.duration * Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)));
    };
    const move = (ev) => { st.progress = at(ev); st._t = Date.now(); tick(); };
    const up = (ev) => {
      bar.removeEventListener("pointermove", move);
      pill.classList.remove("seeking");
      st.progress = at(ev); st._t = Date.now(); tick();
      cmd("seek", { position_ms: st.progress });
    };
    move(e);
    bar.addEventListener("pointermove", move);
    bar.addEventListener("pointerup", up, { once: true });
  });
  function seekTo(ms) {
    if (!st.track?.duration) return;
    st.progress = Math.max(0, Math.min(st.track.duration - 500, ms)); st._t = Date.now();
    lastPct = -100; tick(); lyricIdx = -2; updateLyric();
    clearTimeout(seekT);
    seekT = setTimeout(() => cmd("seek", { position_ms: Math.round(st.progress + (st.playing ? Date.now() - st._t : 0)) }), 250);
  }
  let seekT = 0;
  // Molette sur la barre : ±5 secondes
  bar.addEventListener("wheel", (e) => { e.preventDefault(); seekTo(progress() + (e.deltaY < 0 ? 5000 : -5000)); }, { passive: false });
  const tip = $(".sp-tip", pill);
  bar.addEventListener("pointermove", (e) => {
    if (!st.track?.duration) return;
    const r = bar.getBoundingClientRect(), k = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    tip.textContent = fmt(st.track.duration * k);
    tip.style.left = (k * 100) + "%";
  });
  const vol = $(".sp-vol-range", pill);
  vol.addEventListener("input", () => setVolume(+vol.value));
  $(".sp-vol", pill).addEventListener("wheel", (e) => { e.preventDefault(); setVolume((+vol.value) + (e.deltaY < 0 ? 5 : -5)); }, { passive: false });
  $(".sp-connect-btn", pill).addEventListener("click", openMenu);
  // Raccourcis clavier (partout dans l'interface)
  document.addEventListener("keydown", (e) => {
    if (!e.ctrlKey || !e.altKey || !status.connected) return;
    const k = e.key;
    if (k === " ") { e.preventDefault(); togglePlay(); }
    else if (k === "ArrowRight") { e.preventDefault(); cmd("next"); }
    else if (k === "ArrowLeft") { e.preventDefault(); cmd("previous"); }
    else if (k === "ArrowUp") { e.preventDefault(); setVolume((st.volume ?? 50) + 10); }
    else if (k === "ArrowDown") { e.preventDefault(); setVolume((st.volume ?? 50) - 10); }
    else if (k.toLowerCase() === "l") { e.preventDefault(); setLyricsOn(!lyricsOn); }
  });

  // ---------- Menu ----------
  function placeMenu() {
    const r = pill.getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight, gap = 10, m = 8;
    const w = Math.min(410, W - 2 * m);
    const want = Math.min(520, H * 0.7);
    const above = r.top - gap - m, below = H - r.bottom - gap - m;
    menu.style.width = w + "px";
    menu.style.top = menu.style.bottom = "auto";
    if (Math.max(above, below) >= Math.min(want, 300)) {
      // au-dessus ou en dessous, du côté où il y a le plus de place
      const up = above >= below;
      menu.style.left = Math.min(Math.max(m, r.left + r.width / 2 - w / 2), W - w - m) + "px";
      menu.style.maxHeight = Math.min(want, up ? above : below) + "px";
      if (up) menu.style.bottom = (H - r.top + gap) + "px"; else menu.style.top = (r.bottom + gap) + "px";
      menu.classList.toggle("below", !up);
    } else {
      // pas de place au-dessus ni en dessous (carte étendue) : à côté
      const left = r.left + r.width / 2 > W / 2 ? r.left - gap - w : r.right + gap;
      menu.style.left = Math.min(Math.max(m, left), W - w - m) + "px";
      const h = Math.min(want, H - 2 * m);
      menu.style.maxHeight = h + "px";
      menu.style.top = Math.min(Math.max(m, r.top + r.height / 2 - h / 2), H - h - m) + "px";
      menu.classList.remove("below");
    }
  }
  function openMenu() {
    menuOpen = true;
    pill.classList.add("menu-open");
    menu.classList.add("open");
    placeMenu();
    buildMenu();
    menuGlass?.refresh();
  }
  function openMenuAt(t) {
    tab = t; set("spTab", t);
    if (menuOpen) buildMenu(); else openMenu();
  }
  function closeMenu() {
    menuOpen = false;
    pill.classList.remove("menu-open");
    menu.classList.remove("open");
  }
  document.addEventListener("pointerdown", (e) => { if (menuOpen && !menu.contains(e.target) && !pill.contains(e.target)) closeMenu(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && menuOpen) closeMenu(); });

  function buildMenu() {
    [...menu.children].forEach(c => { if (!c.classList.contains("lg-refract")) c.remove(); });  // garde la couche de verre
    if (!status.connected) return buildSetup();
    const head = mk("div", "sp-head");
    menu.appendChild(head);
    renderHeader();
    const tabs = mk("div", "sp-tabs");
    [["playlists", "Playlists"], ["queue", "File"], ["recent", "Récents"], ["search", "Recherche"], ["devices", "Appareils"], ["look", "Apparence"]].forEach(([k, l]) => {
      const b = mk("button", "sp-tab" + (k === tab ? " active" : ""), l);
      b.type = "button";
      b.addEventListener("click", () => { tab = k; set("spTab", k); tabs.querySelectorAll(".sp-tab").forEach(x => x.classList.toggle("active", x === b)); loadTab(); });
      tabs.appendChild(b);
    });
    const body = mk("div", "sp-body");
    const foot = mk("div", "sp-foot");
    const hide = mk("button", "sp-link", "Masquer le lecteur");
    hide.addEventListener("click", () => show(false));
    const out = mk("button", "sp-link", "Déconnecter");
    out.addEventListener("click", async () => { if (!confirm("Déconnecter Spotify ?")) return; await api("POST", "/spotify/logout"); closeMenu(); schedule(0); });
    foot.append(hide, out);
    menu.append(tabs, body, foot);
    loadTab();
  }

  async function renderHeader() {
    const head = $(".sp-head", menu);
    if (!head) return;
    const t = st.track;
    head.innerHTML = "";
    const cover = mk("div", "sp-hcover");
    if (t?.image) cover.style.backgroundImage = `url("${t.image}")`; else cover.innerHTML = svg("note");
    const txt = mk("div", "sp-now");
    txt.append(mk("strong", "", t ? t.name : "Rien en lecture"), mk("span", "", t ? t.artists : (st.error || "Choisis une playlist ou un appareil")));
    if (st.device?.name) txt.appendChild(mk("small", "", "Sur " + st.device.name));
    const tools = mk("div", "sp-tools");
    const tbtn = (k, title, on, fn) => { const b = mk("button", "sp-mini" + (on ? " on" : "")); b.type = "button"; b.title = title; b.innerHTML = svg(k); b.addEventListener("click", fn); tools.appendChild(b); return b; };
    tbtn("shuffle", st.shuffle ? "Aléatoire : activé" : "Aléatoire : désactivé", st.shuffle, () => cmd("shuffle", { state: !st.shuffle }, false));
    const rep = tbtn("repeat", { off: "Répétition : non", context: "Répète la playlist", track: "Répète le morceau" }[st.repeat || "off"], st.repeat && st.repeat !== "off",
      () => cmd("repeat", { state: { off: "context", context: "track", track: "off" }[st.repeat || "off"] }, false));
    if (st.repeat === "track") rep.classList.add("one");
    tbtn("restart", "Revenir au début du morceau", false, () => cmd("restart"));
    tbtn("lyrics", lyricsOn ? "Masquer les paroles" : "Afficher les paroles", lyricsOn, () => { setLyricsOn(!lyricsOn); renderHeader(); });
    const sl = tbtn("moon", "Minuteur de sommeil : clique pour choisir (15, 30, 45, 60 min, fin du morceau)", !!sleep, cycleSleep);
    if (sleep) { sl.classList.add("sleep-on"); sl.append(sleep.endOf ? "fin" : Math.max(1, Math.ceil((sleep.until - Date.now()) / 60000)) + " min"); }
    if (t?.uri) {
      const like = tbtn("heart", "Ajouter à tes titres likés", false, async () => {
        const now = !like.classList.contains("on");
        like.classList.toggle("on", now);
        await cmd("like", { uri: t.uri, state: now }, false);
      });
      api("GET", "/spotify/liked?uri=" + encodeURIComponent(t.uri)).then(r => { if (r.liked) like.classList.add("on"); }).catch(() => {});
    }
    head.append(cover, txt, tools);
  }

  function row(item, sub, onPlay, onQueue) {
    const r = mk("div", "sp-row");
    const img = mk("div", "sp-thumb");
    const thumb = item.thumb || item.image;
    if (thumb) img.style.backgroundImage = `url("${thumb}")`; else img.innerHTML = svg(item.icon || "note");
    const t = mk("div", "sp-row-txt");
    t.append(mk("strong", "", item.name), mk("span", "", sub || ""));
    r.append(img, t);
    if (onQueue) {
      const q = mk("button", "sp-mini", "");
      q.type = "button"; q.title = "Ajouter à la file d'attente"; q.innerHTML = svg("plus", 2);
      q.addEventListener("click", (e) => { e.stopPropagation(); onQueue(); });
      r.appendChild(q);
    }
    if (st.track && item.uri === st.track.uri) r.classList.add("current");
    r.addEventListener("click", onPlay);
    return r;
  }
  const empty = (body, text) => { body.innerHTML = ""; body.appendChild(mk("p", "sp-empty", text)); };

  async function loadTab() {
    const body = $(".sp-body", menu);
    if (!body) return;
    if (tab !== "search") empty(body, "Chargement…");
    if (tab === "playlists") {
      const pls = await api("GET", "/spotify/playlists");
      if (pls.error) return empty(body, pls.error);
      body.innerHTML = "";
      if (!pls.length) return empty(body, "Aucune playlist.");
      pls.forEach(p => {
        const r = row(p, `${p.count ?? "?"} titres${p.owner ? " · " + p.owner : ""}`, () => cmd("play", { context_uri: p.uri }, false));
        if (st.context === p.uri) r.classList.add("current");
        const more = mk("button", "sp-mini sp-more", "›");
        more.type = "button"; more.title = "Voir les titres";
        more.addEventListener("click", async (e) => {
          e.stopPropagation();
          const tr = await api("GET", `/spotify/playlist/${p.id}`);
          body.innerHTML = "";
          const back = mk("button", "sp-back", "‹ " + p.name);
          back.addEventListener("click", loadTab);
          body.appendChild(back);
          if (tr.error || !tr.length) { body.appendChild(mk("p", "sp-empty", tr.error || "Spotify ne donne les titres que de tes propres playlists. Clique sur la playlist pour la lancer.")); return; }
          tr.forEach(t => body.appendChild(row(t, t.artists, () => cmd("play", { context_uri: p.uri, offset: t.position }), () => cmd("queue", { uri: t.uri }, false))));
        });
        r.appendChild(more);
        body.appendChild(r);
      });
    }
    if (tab === "queue") {
      const q = await api("GET", "/spotify/queue");
      if (q.error) return empty(body, q.error);
      body.innerHTML = "";
      if (q.current) { body.appendChild(mk("h4", "sp-sub", "En cours")); body.appendChild(row(q.current, q.current.artists, () => {})); }
      body.appendChild(mk("h4", "sp-sub", "Ensuite"));
      if (!q.queue?.length) body.appendChild(mk("p", "sp-empty", "La file est vide."));
      (q.queue || []).forEach(t => body.appendChild(row(t, t.artists, () => cmd("play", { uri: t.uri }))));
    }
    if (tab === "recent") {
      const list = await api("GET", "/spotify/recent");
      if (list.error) return empty(body, list.error);
      body.innerHTML = "";
      list.forEach(t => body.appendChild(row(t, t.artists, () => cmd("play", { uri: t.uri }), () => cmd("queue", { uri: t.uri }, false))));
    }
    if (tab === "search") {
      body.innerHTML = "";
      const input = mk("input", "sp-search");
      input.placeholder = "Titre, artiste, album, playlist…";
      const res = mk("div");
      body.append(input, res);
      let t = null;
      input.addEventListener("input", () => {
        clearTimeout(t);
        t = setTimeout(async () => {
          const q = input.value.trim();
          if (!q) { res.innerHTML = ""; return; }
          const r = await api("GET", "/spotify/search?q=" + encodeURIComponent(q));
          res.innerHTML = "";
          if (r.error) return res.appendChild(mk("p", "sp-empty", r.error));
          if (r.tracks?.length) res.appendChild(mk("h4", "sp-sub", "Titres"));
          (r.tracks || []).forEach(x => res.appendChild(row(x, x.artists, () => cmd("play", { uri: x.uri }), () => cmd("queue", { uri: x.uri }, false))));
          if (r.albums?.length) res.appendChild(mk("h4", "sp-sub", "Albums"));
          (r.albums || []).slice(0, 5).forEach(x => res.appendChild(row(x, x.artists, () => cmd("play", { context_uri: x.uri }, false))));
          if (r.playlists?.length) res.appendChild(mk("h4", "sp-sub", "Playlists"));
          (r.playlists || []).slice(0, 5).forEach(x => res.appendChild(row(x, "Playlist", () => cmd("play", { context_uri: x.uri }, false))));
          if (!r.tracks?.length && !r.albums?.length && !r.playlists?.length) res.appendChild(mk("p", "sp-empty", "Aucun résultat."));
        }, 350);
      });
      setTimeout(() => input.focus(), 50);
    }
    if (tab === "look") {
      body.innerHTML = "";
      const wrap = mk("div", "sp-look");
      const group = (title, opts, key) => {
        const g = mk("div", "sp-look-group");
        g.appendChild(mk("span", "sp-look-label", title));
        const row = mk("div", "sp-seg");
        opts.forEach(([v, l]) => {
          const cur = key === "__mode" ? mode : look[key];
        const b = mk("button", "sp-seg-btn" + (cur === v ? " on" : ""), l);
          b.type = "button";
          b.addEventListener("click", () => {
            if (key === "__mode") toggleMode(v); else saveLook({ [key]: v });
            row.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
          });
          row.appendChild(b);
        });
        g.appendChild(row);
        wrap.appendChild(g);
      };
      const slider = (title, key, hint) => {
        const g = mk("div", "sp-look-group");
        const head = mk("div", "sp-look-head");
        const val = mk("b", "", look[key] + " %");
        head.append(mk("span", "sp-look-label", title), val);
        const r = mk("input", "sp-look-range");
        r.type = "range"; r.min = 0; r.max = 100; r.value = look[key];
        r.style.setProperty("--v", look[key] + "%");
        r.addEventListener("input", () => { val.textContent = r.value + " %"; r.style.setProperty("--v", r.value + "%"); saveLook({ [key]: +r.value }); });
        g.append(head, r);
        if (hint) g.appendChild(mk("small", "sp-look-hint", hint));
        wrap.appendChild(g);
      };
      group("Matière", Object.entries(STYLES).map(([k, v]) => [k, v.label]), "style");
      slider("Transparence", "transparence", "À 100 %, on voit tout le fond à travers.");
      slider("Réfraction", "refraction", G?.supported ? "Le fond se courbe sur les bords, comme à travers du vrai verre." : "La réfraction demande Edge ou Chrome.");
      group("Forme", [["capsule", "Capsule"], ["ovale", "Ovale (disque vinyle)"]], "forme");
      group("Couleurs", [[true, "De la pochette"], [false, "Du thème"]], "ambiance");
      group("Taille", [["compact", "Compacte"], ["grand", "Étendue"]], "__mode");
      group("Reflet", [[true, "Suit la souris"], [false, "Fixe"]], "reflet");
      const reset = mk("button", "sp-wide", "Revenir aux réglages d'origine");
      reset.addEventListener("click", () => { saveLook({ ...LOOK_DEFAULT }); loadTab(); });
      wrap.appendChild(reset);
      body.appendChild(wrap);
      return;
    }
    if (tab === "devices") {
      body.innerHTML = "";
      // Ce PC : le lecteur intégré, toujours en tête, avec son état et de quoi le réparer
      const web = window.spWeb;
      if (web) {
        web.ensure();
        const card = mk("div", "sp-pc sp-pc-" + web.status);
        const head = mk("div", "sp-pc-head");
        head.append(mk("span", "sp-pc-dot"), mk("strong", "", "Ce PC — lecteur intégré"));
        card.append(head, mk("p", "sp-pc-text", web.text));
        const acts = mk("div", "sp-pc-acts");
        const action = (label, fn, cls = "") => { const b = mk("button", "sp-wide " + cls, label); b.addEventListener("click", fn); acts.appendChild(b); };
        if (web.status === "ready") action("Lire sur ce PC", async () => { await web.activate(); await cmd("transfer", { device_id: web.device, play: true }, false); setTimeout(loadTab, 1200); }, "sp-here");
        if (web.status === "reconnect") action("Reconnecter Spotify", async () => { await api("POST", "/spotify/logout"); location.reload(); });
        if (["error", "blocked", "drm", "starting"].includes(web.status)) action("Réessayer", async () => { await web.retry(); loadTab(); });
        if (web.status === "drm") card.appendChild(mk("small", "sp-pc-help",
          "Le navigateur télécharge ce module tout seul au premier lancement (1 à 2 min). Sinon : ouvre edge://components "
          + "(ou chrome://components) dans le navigateur de l'app, « Widevine Content Decryption Module » → « Rechercher une mise à jour », puis Réessayer."));
        if (web.status === "premium") card.appendChild(mk("small", "sp-pc-help", "Sans Premium, Spotify n'autorise pas la lecture dans une page web. Tes autres appareils restent pilotables ci-dessous."));
        card.appendChild(acts);
        body.appendChild(card);
        const off = web.onChange(() => { off(); if (tab === "devices") loadTab(); });
      }
      const list = await api("GET", "/spotify/devices");
      if (list.error) { body.appendChild(mk("p", "sp-empty", list.error)); return; }
      const others = list.filter(d => !d.web);
      body.appendChild(mk("div", "sp-sep", others.length ? "Autres appareils" : "Aucun autre appareil Spotify ouvert (téléphone, TV, enceinte)."));
      others.forEach(d => {
        const kind = /smartphone|tablet/i.test(d.type) ? "phone" : /computer/i.test(d.type) ? "pc" : /tv|castvideo/i.test(d.type) ? "tv" : /speaker|castaudio|avr|stb|audio/i.test(d.type) ? "speaker" : "note";
        const label = { Computer: "Ordinateur", Smartphone: "Téléphone", Tablet: "Tablette", Speaker: "Enceinte", TV: "Télévision", CastAudio: "Enceinte Cast", CastVideo: "Chromecast", AVR: "Ampli", GameConsole: "Console" }[d.type] || d.type;
        const r = row({ name: d.name, image: "", icon: kind }, `${label}${d.active ? " · en cours" : ""}${d.volume != null ? " · " + d.volume + " %" : ""}`,
          () => cmd("transfer", { device_id: d.id, play: true }, false));
        if (d.active) r.classList.add("current");
        body.appendChild(r);
      });
      const webDev = list.find(d => d.web);
      if (webDev?.active) body.querySelector(".sp-pc")?.classList.add("current");
    }
  }

  function buildSetup() {
    const box = mk("div", "sp-setup");
    box.append(mk("h3", "", "Connecter Spotify"),
      mk("p", "", "Une seule fois, 2 minutes. Spotify demande un compte Premium pour piloter la lecture."));
    const ol = mk("ol");
    const li1 = mk("li");
    li1.append("Ouvre ");
    const a = mk("a", "", "developer.spotify.com/dashboard");
    a.href = "https://developer.spotify.com/dashboard"; a.target = "_blank"; a.rel = "noopener";
    li1.append(a, " et clique sur « Create app » (nom et description au choix).");
    const li2 = mk("li");
    li2.append("Dans « Redirect URIs », ajoute exactement :");
    const uri = mk("div", "sp-copy");
    const code = mk("code", "", status.redirect_uri || "http://127.0.0.1:8787/spotify/callback");
    const cp = mk("button", "sp-mini", "");
    cp.type = "button"; cp.title = "Copier"; cp.textContent = "Copier";
    cp.addEventListener("click", async () => { try { await navigator.clipboard.writeText(code.textContent); cp.textContent = "Copié ✓"; } catch (_) {} });
    uri.append(code, cp);
    li2.appendChild(uri);
    li2.append("Coche « Web API », puis enregistre.");
    const li3 = mk("li", "", "Copie le « Client ID » de l'application ici :");
    ol.append(li1, li2, li3);
    const input = mk("input", "sp-search");
    input.placeholder = "Client ID (32 caractères)";
    input.value = status.client_id || "";
    const go = mk("button", "sp-wide primary", status.configured ? "Se connecter à Spotify" : "Enregistrer et se connecter");
    go.addEventListener("click", async () => {
      const id = input.value.trim();
      if (id !== status.client_id) {
        const r = await api("POST", "/spotify/config", { client_id: id });
        if (r.error) return toast(r.error, "error");
        status = r;
      }
      window.open("/spotify/login", "spotify-login", "width=520,height=760");
    });
    box.append(ol, input, go);
    menu.appendChild(box);
  }

  // ---------- Démarrage ----------
  applyLook();
  pill.classList.add("no-cover");
  pill.classList.toggle("lyr", lyricsOn);
  $(".sp-lyr-btn", pill).classList.toggle("on", lyricsOn);
  show(visible);
  requestAnimationFrame(() => { place(); applyTuck(false); });
  refresh();
})();
