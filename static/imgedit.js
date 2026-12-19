// ===================================================================================
// Éditeur d'images : n'importe quelle photo (PNG, JPG, WebP, GIF, BMP, AVIF…) ou image créée par l'IA.
// Recadrage libre ou au format (carré, 16:9, 9:16…), rotation, miroir, réglages (lumière, contraste, saturation,
// teinte, température, netteté douce, flou, vignette, grain), filtres prêts, texte par-dessus, cadre et coins
// arrondis, export PNG / JPG / WebP. Tout se fait dans le navigateur : la photo ne quitte pas le PC.
// ImgEdit.open(source, { name, onSave }) — source : URL, Blob ou File.
// ===================================================================================
(function () {
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const ADJ = [["light", "Luminosité", -100, 100], ["contrast", "Contraste", -100, 100], ["sat", "Saturation", -100, 100],
    ["hue", "Teinte", -180, 180], ["temp", "Température", -100, 100], ["blur", "Flou", 0, 20], ["vignette", "Vignette", 0, 100],
    ["grain", "Grain", 0, 100], ["sepia", "Sépia", 0, 100], ["gray", "Noir et blanc", 0, 100]];
  const PRESETS = [["Aucun", {}], ["Vif", { contrast: 18, sat: 35 }], ["Doux", { light: 8, contrast: -15, sat: -10, blur: 0 }],
    ["Ciné", { contrast: 22, sat: -18, temp: -12, vignette: 45 }], ["Rétro", { sepia: 45, contrast: -8, grain: 35, vignette: 30 }],
    ["Noir & blanc", { gray: 100, contrast: 25 }], ["Chaud", { temp: 40, sat: 10 }], ["Froid", { temp: -40, light: 4 }],
    ["Néon", { sat: 70, contrast: 30, hue: -20, vignette: 35 }], ["Rêve", { light: 12, blur: 2, sat: 15, vignette: 20 }],
    ["Dramatique", { contrast: 45, light: -10, sat: -25, vignette: 60 }]];
  const RATIOS = [["libre", "Libre", 0], ["orig", "Original", -1], ["1:1", "Carré", 1], ["4:3", "4:3", 4 / 3], ["3:4", "3:4", 3 / 4],
    ["16:9", "16:9", 16 / 9], ["9:16", "9:16", 9 / 16], ["21:9", "Ultra-large", 21 / 9]];
  const FONTS = [["system-ui, sans-serif", "Moderne"], ["Georgia, serif", "Élégante"], ["Impact, 'Arial Black', sans-serif", "Affiche"],
    ["'Courier New', monospace", "Machine"], ["'Comic Sans MS', 'Segoe Print', cursive", "Manuscrite"]];
  const fresh = () => ({ rot: 0, flipX: false, flipY: false, crop: null, ratio: "libre", adj: Object.fromEntries(ADJ.map(a => [a[0], 0])),
    text: "", font: FONTS[0][0], tsize: 8, tcolor: "#ffffff", tpos: "bas", tshadow: true, border: 0, bcolor: "#ffffff", radius: 0,
    format: "png", quality: 92, maxw: 0 });
  let root, cv, ctx, img = null, s = fresh(), opts = {}, drag = null, view = { scale: 1, ox: 0, oy: 0 }, tab = "reglages", hist = [];

  function filterStr(a) {
    const f = [];
    if (a.light) f.push(`brightness(${1 + a.light / 100})`);
    if (a.contrast) f.push(`contrast(${1 + a.contrast / 100})`);
    if (a.sat) f.push(`saturate(${1 + a.sat / 100})`);
    if (a.hue) f.push(`hue-rotate(${a.hue}deg)`);
    if (a.sepia) f.push(`sepia(${a.sepia / 100})`);
    if (a.gray) f.push(`grayscale(${a.gray / 100})`);
    if (a.blur) f.push(`blur(${a.blur}px)`);
    return f.join(" ") || "none";
  }
  // Image tournée / retournée, en taille réelle
  function oriented() {
    const r = ((s.rot % 360) + 360) % 360, sw = img.naturalWidth || img.width, sh = img.naturalHeight || img.height;
    const c = document.createElement("canvas");
    c.width = r % 180 ? sh : sw; c.height = r % 180 ? sw : sh;
    const x = c.getContext("2d");
    x.translate(c.width / 2, c.height / 2); x.rotate(r * Math.PI / 180); x.scale(s.flipX ? -1 : 1, s.flipY ? -1 : 1);
    x.drawImage(img, -sw / 2, -sh / 2);
    return c;
  }
  // Rendu final (aperçu ou export) : recadrage, réglages, température, vignette, grain, texte, cadre, coins
  function render(scaleTo) {
    const o = oriented();
    const cr = s.crop || { x: 0, y: 0, w: o.width, h: o.height };
    let W = Math.round(cr.w), H = Math.round(cr.h);
    let k = 1;
    if (scaleTo) k = Math.min(1, scaleTo / Math.max(W, H));
    else if (s.maxw && W > s.maxw) k = s.maxw / W;
    W = Math.max(1, Math.round(W * k)); H = Math.max(1, Math.round(H * k));
    const b = Math.round(Math.min(W, H) * s.border / 100);
    const c = document.createElement("canvas"); c.width = W + b * 2; c.height = H + b * 2;
    const x = c.getContext("2d");
    const rad = Math.round(Math.min(c.width, c.height) * s.radius / 100);
    if (rad) { x.beginPath(); x.roundRect(0, 0, c.width, c.height, rad); x.clip(); }
    if (b) { x.fillStyle = s.bcolor; x.fillRect(0, 0, c.width, c.height); }
    x.save();
    x.beginPath(); x.rect(b, b, W, H); x.clip();
    x.filter = filterStr(Object.assign({}, s.adj, { blur: s.adj.blur * k }));
    x.drawImage(o, cr.x, cr.y, cr.w, cr.h, b, b, W, H);
    x.filter = "none";
    const a = s.adj;
    if (a.temp) { x.globalCompositeOperation = "soft-light"; x.fillStyle = a.temp > 0 ? `rgba(255,140,40,${a.temp / 160})` : `rgba(40,120,255,${-a.temp / 160})`; x.fillRect(b, b, W, H); x.globalCompositeOperation = "source-over"; }
    if (a.vignette) {
      const g = x.createRadialGradient(b + W / 2, b + H / 2, Math.min(W, H) * 0.3, b + W / 2, b + H / 2, Math.hypot(W, H) / 2);
      g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, `rgba(0,0,0,${a.vignette / 100 * 0.85})`);
      x.fillStyle = g; x.fillRect(b, b, W, H);
    }
    if (a.grain) {
      const n = document.createElement("canvas"); n.width = 160; n.height = 160; const nx = n.getContext("2d"), d = nx.createImageData(160, 160);
      for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = a.grain * 0.9; }
      nx.putImageData(d, 0, 0);
      x.globalCompositeOperation = "overlay"; x.fillStyle = x.createPattern(n, "repeat"); x.fillRect(b, b, W, H); x.globalCompositeOperation = "source-over";
    }
    if (s.text.trim()) {
      const size = Math.max(8, Math.round(H * s.tsize / 100));
      x.font = `700 ${size}px ${s.font}`; x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = s.tcolor;
      if (s.tshadow) { x.shadowColor = "rgba(0,0,0,.65)"; x.shadowBlur = size * 0.25; x.shadowOffsetY = size * 0.06; }
      const lines = s.text.split("\n"), lh = size * 1.15, total = lh * lines.length;
      const y0 = s.tpos === "haut" ? b + size * 0.9 : s.tpos === "milieu" ? b + H / 2 - total / 2 + lh / 2 : b + H - total - size * 0.3 + lh / 2;
      lines.forEach((l, i) => x.fillText(l, b + W / 2, y0 + i * lh, W * 0.94));
      x.shadowColor = "transparent";
    }
    x.restore();
    return c;
  }

  let raf = 0;
  function paint() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      if (!img || !cv) return;
      const wrap = cv.parentElement, bw = wrap.clientWidth - 16, bh = wrap.clientHeight - 16;
      if (tab === "recadrer") {
        // Vue de recadrage : toute l'image tournée, la zone gardée en clair
        const o = oriented();
        view.scale = Math.min(bw / o.width, bh / o.height, 1);
        cv.width = Math.round(o.width * view.scale); cv.height = Math.round(o.height * view.scale);
        ctx.filter = filterStr(s.adj); ctx.drawImage(o, 0, 0, cv.width, cv.height); ctx.filter = "none";
        const cr = s.crop || { x: 0, y: 0, w: o.width, h: o.height }, k = view.scale;
        ctx.fillStyle = "rgba(0,0,0,.55)";
        ctx.beginPath(); ctx.rect(0, 0, cv.width, cv.height); ctx.rect(cr.x * k, cr.y * k, cr.w * k, cr.h * k); ctx.fill("evenodd");
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5; ctx.strokeRect(cr.x * k, cr.y * k, cr.w * k, cr.h * k);
        ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 1;
        for (let i = 1; i < 3; i++) { ctx.beginPath(); ctx.moveTo((cr.x + cr.w * i / 3) * k, cr.y * k); ctx.lineTo((cr.x + cr.w * i / 3) * k, (cr.y + cr.h) * k);
          ctx.moveTo(cr.x * k, (cr.y + cr.h * i / 3) * k); ctx.lineTo((cr.x + cr.w) * k, (cr.y + cr.h * i / 3) * k); ctx.stroke(); }
        ctx.fillStyle = "#fff";
        [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([u, v]) => ctx.fillRect((cr.x + cr.w * u) * k - 5, (cr.y + cr.h * v) * k - 5, 10, 10));
      } else {
        const out = render(Math.max(bw, bh) * (window.devicePixelRatio || 1));
        const sc = Math.min(bw / out.width, bh / out.height, 1);
        cv.width = Math.round(out.width * sc); cv.height = Math.round(out.height * sc);
        ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(out, 0, 0, cv.width, cv.height);
      }
      const o2 = s.crop || { w: oriented().width, h: oriented().height };
      root.querySelector(".ie-dim").textContent = `${Math.round(o2.w)} × ${Math.round(o2.h)} px`;
    });
  }
  function snapshot() { hist.push(JSON.stringify(s)); if (hist.length > 40) hist.shift(); }
  function setRatio(id) {
    s.ratio = id; const o = oriented();
    const r = RATIOS.find(x => x[0] === id)[2];
    if (!r) { s.crop = null; paint(); return; }
    const ratio = r === -1 ? (img.naturalWidth / img.naturalHeight) : r;
    let w = o.width, h = w / ratio; if (h > o.height) { h = o.height; w = h * ratio; }
    s.crop = { x: (o.width - w) / 2, y: (o.height - h) / 2, w, h };
    paint();
  }
  function cropPointer() {
    const pt = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / view.scale, y: (e.clientY - r.top) / view.scale }; };
    cv.addEventListener("pointerdown", (e) => {
      if (tab !== "recadrer") return;
      const o = oriented(), p = pt(e), cr = s.crop || { x: 0, y: 0, w: o.width, h: o.height }, tol = 14 / view.scale;
      const near = (a, b) => Math.abs(a - b) < tol;
      let mode = "new";
      const cx = near(p.x, cr.x) ? "l" : near(p.x, cr.x + cr.w) ? "r" : "", cy = near(p.y, cr.y) ? "t" : near(p.y, cr.y + cr.h) ? "b" : "";
      if (cx && cy) mode = cy + cx;
      else if (p.x > cr.x && p.x < cr.x + cr.w && p.y > cr.y && p.y < cr.y + cr.h) mode = "move";
      snapshot();
      drag = { mode, p0: p, c0: { ...cr }, o };
      cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener("pointermove", (e) => {
      if (!drag) { if (tab === "recadrer") cv.style.cursor = "crosshair"; return; }
      const p = pt(e), { c0, o } = drag, dx = p.x - drag.p0.x, dy = p.y - drag.p0.y;
      const r = RATIOS.find(x => x[0] === s.ratio)[2], ratio = r === -1 ? img.naturalWidth / img.naturalHeight : r;
      let c = { ...c0 };
      if (drag.mode === "move") { c.x = Math.max(0, Math.min(o.width - c.w, c0.x + dx)); c.y = Math.max(0, Math.min(o.height - c.h, c0.y + dy)); }
      else {
        // Coin tiré (ou nouvelle zone) : le coin opposé reste fixe
        const ax = drag.mode === "new" ? drag.p0.x : drag.mode.includes("l") ? c0.x + c0.w : c0.x;
        const ay = drag.mode === "new" ? drag.p0.y : drag.mode.includes("t") ? c0.y + c0.h : c0.y;
        const px = Math.max(0, Math.min(o.width, drag.mode === "new" ? p.x : (drag.mode.includes("l") ? c0.x : c0.x + c0.w) + dx));
        const py = Math.max(0, Math.min(o.height, drag.mode === "new" ? p.y : (drag.mode.includes("t") ? c0.y : c0.y + c0.h) + dy));
        let w = Math.abs(px - ax), h = Math.abs(py - ay);
        if (ratio > 0) { if (w / Math.max(h, 1) > ratio) w = h * ratio; else h = w / ratio; }
        c = { x: px < ax ? ax - w : ax, y: py < ay ? ay - h : ay, w: Math.max(16, w), h: Math.max(16, h) };
      }
      s.crop = c; paint();
    });
    const end = () => { drag = null; };
    cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
  }

  function slider(box, key, label, lo, hi, obj, step) {
    const row = el("label", "ie-sl");
    const v = el("output", "", String(obj[key]));
    const r = el("input"); r.type = "range"; r.min = lo; r.max = hi; r.step = step || 1; r.value = obj[key];
    r.addEventListener("pointerdown", snapshot);
    r.addEventListener("input", () => { obj[key] = +r.value; v.textContent = r.value; paint(); });
    r.addEventListener("dblclick", () => { snapshot(); obj[key] = 0; r.value = 0; v.textContent = "0"; paint(); });
    row.append(el("span", "", label), r, v);
    box.appendChild(row);
  }
  function panel() {
    const p = root.querySelector(".ie-panel"); p.innerHTML = "";
    root.querySelectorAll(".ie-tabs button").forEach(b => b.classList.toggle("on", b.dataset.t === tab));
    if (tab === "reglages") {
      const pr = el("div", "ie-presets");
      PRESETS.forEach(([n, v]) => {
        const b = el("button", "ie-preset"); b.type = "button";
        const th = el("canvas"); th.width = 72; th.height = 52;
        try { const t = th.getContext("2d"); t.filter = filterStr(Object.assign(Object.fromEntries(ADJ.map(a => [a[0], 0])), v)); const o = img;
          const k = Math.max(72 / o.naturalWidth, 52 / o.naturalHeight); t.drawImage(o, (72 - o.naturalWidth * k) / 2, (52 - o.naturalHeight * k) / 2, o.naturalWidth * k, o.naturalHeight * k); } catch (_) {}
        b.append(th, el("span", "", n));
        b.addEventListener("click", () => { snapshot(); s.adj = Object.assign(Object.fromEntries(ADJ.map(a => [a[0], 0])), v); panel(); paint(); });
        pr.appendChild(b);
      });
      p.appendChild(pr);
      ADJ.forEach(([k, l, lo, hi]) => slider(p, k, l, lo, hi, s.adj));
      p.appendChild(el("p", "hint", "Double-clic sur un réglage pour le remettre à zéro."));
    } else if (tab === "recadrer") {
      const rr = el("div", "ie-chips");
      RATIOS.forEach(([id, n]) => { const b = el("button", "tg-chip" + (s.ratio === id ? " on" : ""), n); b.type = "button"; b.addEventListener("click", () => { snapshot(); setRatio(id); panel(); }); rr.appendChild(b); });
      p.append(el("small", "ie-lab", "Format"), rr);
      const tr = el("div", "ie-chips");
      [["⟲ 90°", () => { s.rot -= 90; s.crop = null; }], ["⟳ 90°", () => { s.rot += 90; s.crop = null; }], ["⇋ Miroir", () => { s.flipX = !s.flipX; }], ["⇵ Retourner", () => { s.flipY = !s.flipY; }]]
        .forEach(([n, f]) => { const b = el("button", "btn-secondary btn-sm", n); b.type = "button"; b.addEventListener("click", () => { snapshot(); f(); if (s.ratio !== "libre") setRatio(s.ratio); paint(); }); tr.appendChild(b); });
      p.append(el("small", "ie-lab", "Tourner"), tr, el("p", "hint", "Glisse sur l'image pour choisir la zone, tire les coins pour l'ajuster, glisse le cadre pour le déplacer."));
      const rs = el("button", "btn-ghost-sm", "Toute l'image"); rs.type = "button"; rs.addEventListener("click", () => { snapshot(); s.crop = null; s.ratio = "libre"; panel(); paint(); }); p.appendChild(rs);
    } else if (tab === "texte") {
      const ta = el("textarea", "ie-text"); ta.rows = 3; ta.placeholder = "Ton texte (plusieurs lignes possibles)"; ta.value = s.text;
      ta.addEventListener("input", () => { s.text = ta.value; paint(); });
      p.append(el("small", "ie-lab", "Texte"), ta);
      const fr = el("div", "ie-chips");
      FONTS.forEach(([f, n]) => { const b = el("button", "tg-chip" + (s.font === f ? " on" : ""), n); b.style.fontFamily = f; b.type = "button"; b.addEventListener("click", () => { s.font = f; panel(); paint(); }); fr.appendChild(b); });
      p.append(el("small", "ie-lab", "Police"), fr);
      const pos = el("div", "ie-chips");
      [["haut", "En haut"], ["milieu", "Au milieu"], ["bas", "En bas"]].forEach(([id, n]) => { const b = el("button", "tg-chip" + (s.tpos === id ? " on" : ""), n); b.type = "button"; b.addEventListener("click", () => { s.tpos = id; panel(); paint(); }); pos.appendChild(b); });
      p.append(el("small", "ie-lab", "Position"), pos);
      slider(p, "tsize", "Taille", 2, 30, s);
      const col = el("label", "ie-sl"); const ci = el("input"); ci.type = "color"; ci.value = s.tcolor; ci.addEventListener("input", () => { s.tcolor = ci.value; paint(); });
      const sh = el("input"); sh.type = "checkbox"; sh.checked = s.tshadow; sh.addEventListener("change", () => { s.tshadow = sh.checked; paint(); });
      col.append(el("span", "", "Couleur"), ci, el("span", "", "Ombre"), sh); p.appendChild(col);
    } else if (tab === "cadre") {
      slider(p, "border", "Bordure", 0, 20, s); slider(p, "radius", "Coins arrondis", 0, 50, s);
      const col = el("label", "ie-sl"); const ci = el("input"); ci.type = "color"; ci.value = s.bcolor; ci.addEventListener("input", () => { s.bcolor = ci.value; paint(); });
      col.append(el("span", "", "Couleur du cadre"), ci); p.appendChild(col);
      p.appendChild(el("p", "hint", "Avec des coins arrondis, garde le format PNG ou WebP pour la transparence."));
    } else if (tab === "export") {
      const fr = el("div", "ie-chips");
      [["png", "PNG (sans perte)"], ["jpg", "JPG (léger)"], ["webp", "WebP (moderne)"]].forEach(([id, n]) => { const b = el("button", "tg-chip" + (s.format === id ? " on" : ""), n); b.type = "button"; b.addEventListener("click", () => { s.format = id; panel(); }); fr.appendChild(b); });
      p.append(el("small", "ie-lab", "Format du fichier"), fr);
      if (s.format !== "png") slider(p, "quality", "Qualité", 40, 100, s);
      const mw = el("div", "ie-chips");
      [[0, "Taille réelle"], [3840, "4K"], [1920, "1920 px"], [1280, "1280 px"], [512, "512 px"]].forEach(([v, n]) => { const b = el("button", "tg-chip" + (s.maxw === v ? " on" : ""), n); b.type = "button"; b.addEventListener("click", () => { s.maxw = v; panel(); }); mw.appendChild(b); });
      p.append(el("small", "ie-lab", "Largeur maximale"), mw);
    }
  }
  function blobOut() {
    const c = render(0);
    const type = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" }[s.format];
    if (s.format === "jpg") { const f = document.createElement("canvas"); f.width = c.width; f.height = c.height; const x = f.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, f.width, f.height); x.drawImage(c, 0, 0); return new Promise(r => f.toBlob(r, type, s.quality / 100)); }
    return new Promise(r => c.toBlob(r, type, s.quality / 100));
  }
  async function save() {
    const b = await blobOut(); if (!b) return toast("Export impossible.", "error");
    const name = (opts.name || "photo").replace(/\.[a-z0-9]+$/i, "") + "-retouche." + s.format;
    try {
      const r = await fetch("/images/upload", { method: "POST", body: b, headers: { "X-Filename": encodeURIComponent(name), "X-Note": encodeURIComponent(opts.note || "Photo retouchée"), "X-Source": encodeURIComponent(opts.name || "photo") } });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status);
      toast("Enregistrée dans la galerie.", "success"); opts.onSave && opts.onSave(j); close();
    } catch (e) { toast("Enregistrement impossible : " + e.message, "error"); }
  }
  async function download() {
    const b = await blobOut(); const a = el("a"); a.href = URL.createObjectURL(b); a.download = (opts.name || "photo").replace(/\.[a-z0-9]+$/i, "") + "." + s.format; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function wallpaper() { const b = await blobOut(); try { await window.Wallpaper.setBlob(b); toast("Fond d'écran de l'app changé.", "success"); } catch (_) { toast("Impossible d'appliquer le fond.", "error"); } }

  function build() {
    root = el("div", "arena ie-modal");
    root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Retoucher l'image");
    root.innerHTML = `<div class="ar-box ie-box">
      <header class="ar-head"><div><h2>Retoucher</h2><p>Tout se fait sur ton PC. Ctrl+Z pour annuler.</p></div><button type="button" class="ar-x" aria-label="Fermer">×</button></header>
      <div class="ie-layout">
        <div class="ie-stage"><canvas></canvas><span class="ie-dim"></span>
          <button type="button" class="ie-compare" title="Maintenir pour voir l'original">Avant / après</button></div>
        <aside class="ie-side">
          <nav class="ie-tabs"><button data-t="reglages">Réglages</button><button data-t="recadrer">Recadrer</button><button data-t="texte">Texte</button><button data-t="cadre">Cadre</button><button data-t="export">Fichier</button></nav>
          <div class="ie-panel"></div>
          <footer class="ie-foot">
            <button type="button" class="btn-ghost-sm ie-undo">Annuler</button><button type="button" class="btn-ghost-sm ie-reset">Tout remettre</button>
            <span style="flex:1"></span>
            <button type="button" class="btn-secondary btn-sm ie-dl">Télécharger</button><button type="button" class="btn-secondary btn-sm ie-wp">Fond d'écran</button>
            <button type="button" class="ie-save">Enregistrer</button>
          </footer>
        </aside>
      </div></div>`;
    document.body.appendChild(root);
    cv = root.querySelector("canvas"); ctx = cv.getContext("2d");
    root.querySelector(".ar-x").addEventListener("click", close);
    root.querySelectorAll(".ie-tabs button").forEach(b => { b.type = "button"; b.addEventListener("click", () => { tab = b.dataset.t; panel(); paint(); }); });
    root.querySelector(".ie-undo").addEventListener("click", undo);
    root.querySelector(".ie-reset").addEventListener("click", () => { snapshot(); const f = s.format; s = fresh(); s.format = f; panel(); paint(); });
    root.querySelector(".ie-save").addEventListener("click", save);
    root.querySelector(".ie-dl").addEventListener("click", download);
    root.querySelector(".ie-wp").addEventListener("click", wallpaper);
    const cmp = root.querySelector(".ie-compare");
    const showOrig = () => { const sc = Math.min((cv.parentElement.clientWidth - 16) / img.naturalWidth, (cv.parentElement.clientHeight - 16) / img.naturalHeight, 1);
      cv.width = Math.round(img.naturalWidth * sc); cv.height = Math.round(img.naturalHeight * sc); ctx.drawImage(img, 0, 0, cv.width, cv.height); };
    cmp.addEventListener("pointerdown", showOrig); cmp.addEventListener("pointerup", paint); cmp.addEventListener("pointerleave", paint);
    root.addEventListener("keydown", (e) => {
      if (e.key === "Escape") close();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && e.target.tagName !== "TEXTAREA") { e.preventDefault(); undo(); }
    });
    window.addEventListener("resize", () => root.classList.contains("visible") && paint());
    cropPointer();
  }
  function undo() { const last = hist.pop(); if (last) { s = JSON.parse(last); panel(); paint(); } }
  async function open(src, o) {
    opts = o || {};
    if (!root) build();
    s = fresh(); hist = []; tab = "reglages";
    let url = src;
    if (src instanceof Blob) { url = URL.createObjectURL(src); opts.name = opts.name || src.name || "photo"; }
    img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error("Image illisible")); img.src = url; })
      .catch(e => { toast(e.message + " : ce format n'est pas lu par le navigateur (essaie PNG, JPG ou WebP).", "error"); throw e; });
    root.classList.add("visible");
    panel(); paint();
    root.querySelector(".ie-save").focus();
  }
  function close() { root && root.classList.remove("visible"); }
  window.ImgEdit = { open, close };
})();
