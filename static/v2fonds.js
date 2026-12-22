// ===================================================================================
// Fonds de la V2 : ta vidéo, ton image ou ton GIF derrière une interface en verre, et le panneau « Apparence ».
//   - fichiers dans la bibliothèque du PC (/fonds) : les mêmes dans toutes les fenêtres, gardés après une mise à jour ;
//   - réglages propres à chaque fond ; « Lisibilité automatique » mesure l'image et assombrit juste ce qu'il faut ;
//   - la vidéo s'arrête quand la fenêtre est cachée (et, au choix, pendant que l'IA travaille).
// ===================================================================================
(function () {
  const root = document.documentElement, $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; if (t === "button") e.type = "button"; return e; };
  const get = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } }, put = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (_) {} };
  const H = { "X-Agent-UI": "1" }, say = (t, k) => window.toast && toast(t, k || "info"), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const api = async (m, u, body, head) => { try { const r = await fetch(u, { method: m, headers: { ...H, ...(head || {}) }, body: body && !(body instanceof Blob) ? JSON.stringify(body) : body }); const d = await r.json().catch(() => ({})); if (!r.ok && !d.error) d.error = "Erreur " + r.status; return d; } catch (_) { return { error: "NoctysAI ne répond pas." }; } };
  const isV2 = () => root.dataset.ui === "v2", reduce = matchMedia("(prefers-reduced-motion: reduce)");

  const ANIM = [["boreale", "Aurore boréale"], ["voielactee", "Voie lactée"], ["vitre", "Pluie sur vitre"], ["meduses", "Méduses"], ["sakura", "Sakura"], ["neige", "Neige"], ["nebuleuse", "Nébuleuse"], ["vagues", "Vagues"], ["fumee", "Fumée"], ["ville", "Ville"], ["synthsun", "Synthwave"], ["constellation", "Constellation"]];
  const LOOK = { auto: true, veil: 0.5, glass: 0.5, gblur: 18, mblur: 0, sat: 100, fit: "cover", x: 50, y: 50, speed: 1, vol: 0, loop: true, colors: true };
  let items = [], etat = { actif: null, looks: {}, options: {} }, ffmpeg = true, ready = false;
  try { Object.assign(etat, JSON.parse(get("v2Fond") || "{}")); } catch (_) {}
  const keyOf = (a) => a ? (a.type === "anim" ? "anim-" + a.id : a.id) : "", cur = () => etat.actif, look = () => ({ ...LOOK, ...(etat.looks[keyOf(cur())] || {}) });
  let saveT = 0;
  function save() { put("v2Fond", JSON.stringify(etat)); clearTimeout(saveT); saveT = setTimeout(() => ready && api("PUT", "/fonds/etat", etat), 500); }
  const itemOf = (a) => a && a.type === "media" ? items.find(i => i.id === a.id) || null : null;
  const urlOf = (a) => { const i = itemOf(a); return `/fonds/${a.id}/fichier` + (i && i.rev ? "?r=" + i.rev : ""); };

  // ---------- Couche du fond ----------
  const layer = el("div", "v2-fond"); layer.setAttribute("aria-hidden", "true"); const box = el("div", "v2-fond-in"); layer.appendChild(box); document.body.prepend(layer);
  let vids = [], shownKey = "", token = 0;
  const stopVids = () => { vids.forEach(v => { v._stop = true; v.pause(); v.removeAttribute("src"); v.load(); }); vids = []; };
  function wantPlay() { return isV2() && vids.length && !document.hidden && !reduce.matches && !(etat.options.pauseIA && /think|work|writ/.test(root.dataset.agent || "")) && !(etat.options.pauseFocus && !document.hasFocus()); }
  function drive() { const p = wantPlay(); vids.forEach(v => { if (v._stop) return; if (!p) v.pause(); else if (v._live && v.paused) v.play().catch(() => { v.muted = true; v.play().catch(() => {}); }); }); }
  // Boucle fondue : une deuxième copie démarre avant la fin et apparaît en douceur, le raccord ne se voit plus
  function video(url, k) {
    const mk = () => { const v = el("video"); v.muted = true; v.playsInline = true; v.preload = "auto"; v.disablePictureInPicture = true; v.className = "m"; return v; };
    const a = mk(), b = mk(); a._live = true; a.classList.add("on"); a.src = url; vids = [a, b]; box.append(a, b); const F = 1.2;
    const fades = () => look().loop && isFinite(a.duration) && a.duration > 5;
    [a, b].forEach((v, i) => { const o = [b, a][i];
      v.addEventListener("timeupdate", () => { if (v._stop || !v._live || !fades() || v.duration - v.currentTime > F * v.playbackRate) return; if (!o.src) { o.src = url; } o.playbackRate = v.playbackRate; o.volume = v.volume; o.muted = v.muted; try { o.currentTime = 0; } catch (_) {} o._live = true; v._live = false; o.play().then(() => { o.classList.add("on"); v.classList.remove("on"); setTimeout(() => { if (!v._live) v.pause(); }, F * 1000 + 100); }).catch(() => { v._live = true; o._live = false; }); });
      v.addEventListener("ended", () => { if (v._stop || !v._live) return; v.currentTime = 0; v.play().catch(() => {}); }); });
    a.addEventListener("loadeddata", () => { if (a._stop) return; tune(); drive(); measure(a, k); });
    a.addEventListener("error", () => { if (!a._stop && a.getAttribute("src")) unreadable(k); });
  }
  function show() {
    const a = isV2() ? cur() : null, k = keyOf(a), my = ++token; root.classList.toggle("v2-glass", !!a); root.dataset.v2fond = a ? a.type : "";
    if (a && a.type === "anim") { stopVids(); box.replaceChildren(); shownKey = k; if (window.setBackground && root.dataset.bg !== a.id) { const keep = get("bgMode"); setBackground(a.id); put("bgMode", keep); } }
    else if (window.setBackground && isV2() && root.dataset.bg !== "aucun") { const keep = get("bgMode"); setBackground("aucun"); put("bgMode", keep); }
    if (a && a.type === "media") {
      const u = urlOf(a); if (shownKey !== u) { shownKey = u; stopVids(); box.replaceChildren(); const it = itemOf(a), isVid = it ? it.video : a.video; if (isVid) video(u, a.id); else { const i = el("img", "m on"); i.alt = ""; i.decoding = "async"; i.onload = () => { if (my === token || shownKey === u) { measure(i, a.id); tune(); } }; i.onerror = () => { if (shownKey === u) unreadable(a.id); }; i.src = u; box.appendChild(i); } }
    } else if (!a && shownKey) { shownKey = ""; stopVids(); box.replaceChildren(); }
    tune(); drive();
  }

  // ---------- Mesure : à quel point c'est clair, et la couleur qui ressort ----------
  function pixels(src) { const c = el("canvas"); c.width = 64; c.height = 36; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(src, 0, 0, 64, 36); return g.getImageData(0, 0, 64, 36).data; }
  function analyse(d) {
    const L = [], hue = Array.from({ length: 36 }, () => [0, 0, 0, 0]);
    for (let i = 0; i < d.length; i += 4) { const r = d[i], g = d[i + 1], b = d[i + 2]; L.push(.2126 * r + .7152 * g + .0722 * b); const mx = Math.max(r, g, b), mn = Math.min(r, g, b), s = mx ? (mx - mn) / mx : 0; if (s < .22 || mx < 45) continue; let h = mx === r ? (g - b) / (mx - mn) : mx === g ? 2 + (b - r) / (mx - mn) : 4 + (r - g) / (mx - mn); h = (h * 60 + 360) % 360; const w = s * s * (mx / 255), q = hue[Math.floor(h / 10) % 36]; q[0] += w; q[1] += r * w; q[2] += g * w; q[3] += b * w; }
    L.sort((a, b) => a - b); const best = hue.reduce((m, q) => q[0] > m[0] ? q : m, [0, 0, 0, 0]);
    return { lum: [Math.round(L[Math.floor(L.length * .08)]), Math.round(L[Math.floor(L.length * .92)])], teinte: best[0] > 6 ? "#" + best.slice(1).map(v => Math.round(v / best[0]).toString(16).padStart(2, "0")).join("") : "" };
  }
  const lums = {};
  function measure(src, id) {
    const it = items.find(i => i.id === id); let m; try { m = analyse(pixels(src)); } catch (_) { return; }
    const was = lums[id] || (it && it.lum && { lum: it.lum, teinte: it.teinte || "" }); if (was && src.tagName === "VIDEO") { m.lum = [Math.min(m.lum[0], was.lum[0]), Math.max(m.lum[1], was.lum[1])]; m.teinte = was.teinte || m.teinte; } lums[id] = m;
    if (it) { const w = src.videoWidth || src.naturalWidth, h = src.videoHeight || src.naturalHeight, p = { ...m, w, h }; if (isFinite(src.duration)) p.dur = src.duration; if (!it.lum || it.lum[0] !== m.lum[0] || it.lum[1] !== m.lum[1] || !it.w) { Object.assign(it, p); api("PATCH", "/fonds/" + id, p); } if (!it.thumb) thumb(src, id); }
    tune(); if (src.tagName === "VIDEO" && !src._more) { src._more = 1; [2500, 7000, 14000].forEach(t => setTimeout(() => { const v = vids.find(x => x._live); if (v && !v._stop && !v.paused) { v._more = 1; measure(v, id); } }, t)); }
  }
  async function thumb(src, id) { const w = src.videoWidth || src.naturalWidth, h = src.videoHeight || src.naturalHeight; if (!w) return; const c = el("canvas"); c.width = 320; c.height = 180; const k = Math.max(320 / w, 180 / h); c.getContext("2d").drawImage(src, (320 - w * k) / 2, (180 - h * k) / 2, w * k, h * k); const b = await new Promise(r => c.toBlob(r, "image/jpeg", .78)); if (!b) return; const r = await api("POST", `/fonds/${id}/miniature`, b); if (r.ok) { const it = items.find(i => i.id === id); if (it) it.thumb = true; draw(); } }

  const rgb = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), lin = (v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }, rl = (c) => .2126 * lin(c[0]) + .7152 * lin(c[1]) + .0722 * lin(c[2]), con = (a, b) => (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
  const hex = (c) => "#" + c.map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join(""), blend = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  // Une couleur choisie ou trouvée → un accent lisible sur le fond, et un aplat sur lequel le blanc se lit
  function accent(h) { if (!/^#[0-9a-f]{6}$/i.test(h || "")) return null; const light = root.dataset.v2tone === "light"; let a = rgb(h), s = rgb(h); const bg = light ? rl([238, 238, 242]) : rl(cur() ? [72, 72, 78] : [44, 44, 50]); for (let i = 0; i < 30 && con(rl(a), bg) < 5.2; i++) a = blend(a, light ? [0, 0, 0] : [255, 255, 255], .08); for (let i = 0; i < 30 && con(rl(s), 1) < 4.7; i++) s = blend(s, [0, 0, 0], .07); return [hex(a), hex(s)]; }
  function autoVeil(l) { const light = root.dataset.v2tone === "light", m = cur() && cur().type === "media" ? (lums[cur().id] || itemOf(cur())) : { lum: [6, 95] }; const lum = m && m.lum || [40, 190], base = light ? 246 : 18, goal = light ? 158 : 116; const v = light ? (goal - lum[0]) / (base - lum[0]) : (lum[1] - goal) / (lum[1] - base); return clamp(isFinite(v) ? v : 0, .08, .7); }
  function tune() {
    const l = look(), a = cur(), st = root.style, veil = l.auto ? autoVeil(l) : l.veil, set = (k, v) => st.setProperty(k, v);
    const tint = !a ? "" : l.colors && a.type === "media" ? (lums[a.id] || itemOf(a) || {}).teinte : ""; const own = get("v2Acc") === "perso" ? get("v2AccHex") : ""; const c = accent(tint || own); if (c) { set("--fa", c[0]); set("--fs", c[1]); root.classList.add("v2-tint"); } else root.classList.remove("v2-tint");
    if (!a) { layer.hidden = true; return; } layer.hidden = !isV2();
    set("--veil", veil.toFixed(3)); set("--veil-p", Math.min(.92, veil + .24).toFixed(3)); set("--g", clamp(l.glass, .05, 1).toFixed(2)); set("--gb", l.gblur + "px");
    box.style.filter = (l.mblur ? `blur(${l.mblur}px) ` : "") + (l.sat !== 100 ? `saturate(${l.sat}%)` : ""); box.style.inset = l.mblur ? `-${l.mblur * 2}px` : "0"; set("--fit", l.fit); set("--pos", `${l.x}% ${l.y}%`);
    vids.forEach(v => { v.playbackRate = clamp(l.speed, .25, 2); v.volume = clamp(l.vol, 0, 1); v.muted = !l.vol; });
  }
  function unreadable(id) {
    const it = items.find(i => i.id === id); if (!it) { if (ready) { etat.actif = null; save(); show(); draw(); } return; }
    if (it.video && !it.failed) { it.failed = true; draw(); panel(true); say(`« ${it.name} » est dans un format que l'interface ne sait pas lire. Clique sur « Convertir » dans Apparence.`); }
  }
  async function convert(it) {
    const r = await api("POST", `/fonds/${it.id}/conversion`); if (r.ffmpeg === false) { ffmpeg = false; draw(); return say(r.error, "error"); } if (r.error) return say(r.error, "error"); it.job = r; draw();
    if (it.failed || cur() && cur().id === it.id) { stopVids(); box.replaceChildren(); shownKey = ""; }      // libère le fichier pour Windows
    const t = setInterval(async () => { const j = await api("GET", `/fonds/${it.id}/conversion`); it.job = j; if (j.etat === "en cours") { const b = $(`[data-job="${it.id}"]`); if (b) b.textContent = j.part ? `Conversion, ${Math.round(j.part * 100)} %` : "Conversion…"; return; } clearInterval(t); it.job = null; if (j.etat === "fini") { it.failed = false; await load(); say("Vidéo prête.", "success"); show(); } else { say(j.erreur || "La conversion a échoué.", "error"); show(); } draw(); }, 900);
  }

  // ---------- Bibliothèque ----------
  async function load() { const d = await api("GET", "/fonds"); if (d.error) return; items = d.items; ffmpeg = d.ffmpeg; if (!ready) { ready = true; if (d.etat && (d.etat.actif || Object.keys(d.etat.looks).length || Object.keys(d.etat.options).length)) etat = d.etat; else if (etat.actif) save(); if (etat.actif && etat.actif.type === "media" && !itemOf(etat.actif)) etat.actif = null; put("v2Fond", JSON.stringify(etat)); } }
  function use(a) { etat.actif = a; save(); if (!isV2() && a) window.UiMode && UiMode.set("v2"); show(); draw(); }
  const uses = (it) => use({ type: "media", id: it.id, video: it.video });
  let up = null;
  function send(file) { return new Promise((res) => { const x = new XMLHttpRequest(); x.open("POST", "/fonds"); x.setRequestHeader("X-Agent-UI", "1"); x.setRequestHeader("X-Name", encodeURIComponent(file.name || "Fond")); up = { name: file.name, part: 0 }; draw(); x.upload.onprogress = (e) => { if (e.lengthComputable && up) { up.part = e.loaded / e.total; const b = $(".vf-up i"); if (b) b.style.width = up.part * 100 + "%"; } }; x.onloadend = () => { up = null; let d = {}; try { d = JSON.parse(x.responseText); } catch (_) { d = { error: "L'envoi a échoué." }; } res(d); }; x.send(file); }); }
  async function add(files) { let last = null; for (const f of files) { const r = await send(f); if (r.error) { say(`${f.name} : ${r.error}`, "error"); continue; } items = [r, ...items.filter(i => i.id !== r.id)]; last = r; } if (last) uses(last); else draw(); }
  function pick() { const i = el("input"); i.type = "file"; i.multiple = true; i.accept = "video/*,image/*,.mkv,.avi,.mov"; i.addEventListener("change", () => add([...i.files])); i.click(); }
  async function remove(it) { if (!confirm(`Retirer « ${it.name} » de tes fonds ? Le fichier d'origine sur ton PC n'est pas touché.`)) return; if (cur() && cur().id === it.id) { etat.actif = null; save(); show(); } await new Promise(r => setTimeout(r, 250)); const r = await api("DELETE", "/fonds/" + it.id); if (r.error) return say(r.error, "error"); delete etat.looks[it.id]; items = items.filter(i => i.id !== it.id); draw(); }
  // L'ancien fond d'écran de la V1 vivait dans le navigateur : copié une fois dans la bibliothèque
  async function migrate() { if (get("__fondMig") || !get("wallpaperOn")) return; try { const db = await new Promise((a, b) => { const r = indexedDB.open("noctys", 1); r.onupgradeneeded = () => r.result.createObjectStore("files"); r.onsuccess = () => a(r.result); r.onerror = b; }); const blob = await new Promise(a => { const r = db.transaction("files").objectStore("files").get("wallpaper"); r.onsuccess = () => a(r.result); r.onerror = () => a(null); }); if (blob) { const r = await send(new File([blob], blob.name || "Mon fond de la V1")); if (r.error) return; items = [r, ...items]; draw(); } put("__fondMig", "1"); } catch (_) {} }

  // ---------- Diaporama ----------
  let slideT = 0; function slide() { clearInterval(slideT); const m = +etat.options.diapo || 0; if (m > 0) slideT = setInterval(() => { if (!document.hidden && isV2()) next(); }, m * 60000); }
  function next() { const l = items.filter(i => !i.failed); if (l.length < 2) return; const i = l.findIndex(x => cur() && x.id === cur().id); uses(l[(i + 1) % l.length]); }

  // ---------- Panneau « Apparence » : l'application derrière sert d'aperçu ----------
  let P = null, pc = null;
  const tile = (o) => { const b = el("button", "vf-tile" + (o.on ? " on" : "")); b.setAttribute("aria-pressed", String(!!o.on)); if (o.img) { const i = el("img"); i.loading = "lazy"; i.alt = ""; i.src = o.img; i.onerror = () => i.remove(); b.appendChild(i); } if (o.vid) { const v = el("video"); v.muted = true; v.preload = "metadata"; v.src = o.vid + "#t=1"; v.addEventListener("error", () => v.remove()); b.appendChild(v); b.addEventListener("pointerenter", () => v.play().catch(() => {})); b.addEventListener("pointerleave", () => v.pause()); } b.appendChild(el("span", "", o.name)); b.title = o.title || o.name; b.addEventListener("click", o.run); return b; };
  const range = (label, k, min, max, step, fmt, l) => { const w = el("label", "vf-r"), v = el("output", "", fmt(l[k])), i = el("input"); i.type = "range"; Object.assign(i, { min, max, step }); i.value = l[k]; i.addEventListener("input", () => { v.textContent = fmt(+i.value); setLook(k, +i.value); }); w.append(el("span", "", label), v, i); return w; };
  const sw = (label, hint, val, run) => { const w = el("label", "vf-s"), t = el("span"); t.append(el("b", "", label)); if (hint) t.append(el("small", "", hint)); const s = el("span", "switch"), i = el("input"); i.type = "checkbox"; i.checked = !!val; i.addEventListener("change", () => run(i.checked)); s.append(i, el("span")); w.append(t, s); return w; };
  function setLook(k, v) { const key = keyOf(cur()); etat.looks[key] = { ...(etat.looks[key] || {}), [k]: v }; save(); tune(); }
  const seg = (list, val, run) => { const s = el("div", "v2-seg"); list.forEach(([k, l]) => { const b = el("button", "v2-opt" + (k === val ? " on" : ""), l); b.setAttribute("aria-pressed", String(k === val)); b.addEventListener("click", () => run(k)); s.appendChild(b); }); return s; };
  const pct = (v) => Math.round(v * 100) + " %";
  function draw() {
    if (!P) return; const b = $(".vf-body", P), y = b.scrollTop, foc = document.activeElement && P.contains(document.activeElement) ? document.activeElement.title || document.activeElement.textContent : ""; b.replaceChildren();
    const sec = (t, ...n) => { const s = el("section"); if (t) s.appendChild(el("h3", "", t)); s.append(...n.filter(Boolean)); b.appendChild(s); return s; };
    const a = cur(), l = look(), it = itemOf(a);
    // 1. mes fonds
    const g = el("div", "vf-grid"); const addB = el("button", "vf-tile vf-add"); addB.append(el("b", "", "+"), el("span", "", "Ajouter")); addB.title = "Ajouter une vidéo, une image ou un GIF"; addB.addEventListener("click", pick); g.appendChild(addB);
    g.appendChild(tile({ name: "Uni", title: "Sans fond : la V2 d'origine", on: !a, run: () => use(null) })); g.lastChild.classList.add("vf-none");
    items.forEach(i => { const w = el("div", "vf-w"), t = tile({ name: i.name, img: i.thumb ? `/fonds/${i.id}/miniature` : i.video ? "" : `/fonds/${i.id}/fichier`, on: a && a.id === i.id, run: () => uses(i) }); if (i.video || i.ext === "gif") t.appendChild(el("i", "vf-k", i.video ? "Vidéo" : "GIF")); const x = el("button", "vf-x", "×"); x.title = "Retirer « " + i.name + " »"; x.setAttribute("aria-label", x.title); x.addEventListener("click", () => remove(i)); w.append(t, x); g.appendChild(w); });
    const drop = el("p", "vf-hint", "Vidéo, image ou GIF, jusqu'à 4 Go. Tu peux aussi glisser un fichier ici."); const s1 = sec("Mes fonds", g); if (up) { const u = el("div", "vf-up"); u.append(el("span", "", "Copie de " + up.name)); const br = el("em"); br.appendChild(el("i")); u.appendChild(br); s1.appendChild(u); } s1.appendChild(drop);
    // 2. réglages du fond affiché
    if (a) {
      const n = []; if (it && (it.failed || it.job || it.video && it.h > 1200)) { const w = el("div", "vf-fix"); w.append(el("p", "", it.failed ? "Ce format n'est pas lisible tel quel." : `Cette vidéo est en ${it.w} × ${it.h}. Une version 1080p demande moins de travail à ta carte graphique.`)); const c = el("button", "btn-secondary btn-sm", it.job ? "Conversion…" : ffmpeg ? (it.failed ? "Convertir" : "Alléger en 1080p") : "Installer FFmpeg (30 Mo)"); c.dataset.job = it.id; c.disabled = !!it.job; c.addEventListener("click", async () => { if (ffmpeg) return convert(it); c.disabled = true; c.textContent = "Installation…"; const r = await api("POST", "/video/ffmpeg/install"); ffmpeg = !!r.ok; if (!r.ok) say(r.result || r.error || "Installation impossible.", "error"); draw(); }); w.appendChild(c); n.push(w); }
      n.push(sw("Lisibilité automatique", "Assombrit ou éclaircit juste assez pour lire le texte", l.auto, (v) => { if (!v) { const kv = autoVeil(l); setLook("veil", +kv.toFixed(2)); } setLook("auto", v); draw(); })); if (!l.auto) n.push(range(root.dataset.v2tone === "light" ? "Voile clair" : "Voile sombre", "veil", 0, .95, .01, pct, l));
      n.push(range("Opacité des panneaux", "glass", .05, 1, .01, pct, l), range("Flou du verre", "gblur", 0, 40, 1, (v) => v ? v + " px" : "Aucun", l), range("Flou du fond", "mblur", 0, 40, 1, (v) => v ? v + " px" : "Aucun", l));
      if (a.type === "media") { n.push(range("Couleurs du fond", "sat", 0, 160, 5, (v) => v + " %", l), sw("Couleur d'accent d'après le fond", "", l.colors, (v) => { setLook("colors", v); }));
        const d = el("details", "vf-more"); d.open = !!draw.more; d.addEventListener("toggle", () => { draw.more = d.open; }); d.appendChild(el("summary", "", "Cadrage" + (it && it.video ? ", vitesse et son" : ""))); d.append(seg([["cover", "Remplir"], ["contain", "Image entière"]], l.fit, (v) => { setLook("fit", v); draw(); }), range("Position horizontale", "x", 0, 100, 1, (v) => v + " %", l), range("Position verticale", "y", 0, 100, 1, (v) => v + " %", l));
        if (it && it.video) d.append(range("Vitesse", "speed", .25, 2, .05, (v) => "× " + v.toFixed(2).replace(".", ","), l), range("Volume", "vol", 0, 1, .05, (v) => v ? pct(v) : "Muet", l), sw("Boucle fondue", "Cache le raccord entre la fin et le début", l.loop, (v) => setLook("loop", v))); n.push(d); }
      const foot = el("div", "vf-acts"), see = el("button", "btn-secondary btn-sm", "Voir le fond seul"); see.addEventListener("click", admire); const rz = el("button", "v2-text", "Réglages d'origine"); rz.addEventListener("click", () => { delete etat.looks[keyOf(cur())]; save(); tune(); draw(); }); foot.append(see, rz); n.push(foot); sec("Réglages de ce fond", ...n);
    }
    // 3. sur le PC
    const h = el("div", "vf-grid"); const s3 = sec("Sur ton PC"); if (!pc) { const f = el("button", "btn-secondary btn-sm", "Chercher des vidéos et des images"); f.addEventListener("click", async () => { f.disabled = true; f.textContent = "Recherche…"; const d = await api("GET", "/fonds/pc"); if (d.error) { say(d.error, "error"); f.disabled = false; return; } pc = d.items; draw(); }); s3.append(el("p", "vf-hint", "Dans Téléchargements, Vidéos, Images et Bureau. Rien n'est copié sans ton clic."), f); }
    else if (!pc.length) s3.append(el("p", "vf-hint", "Aucune vidéo ni image assez grande trouvée.")); else { pc.slice(0, draw.pcN || 9).forEach(x => { const t = tile({ name: x.name, title: `${x.name} (${x.folder})`, img: x.video ? "" : "/fonds/pc/" + x.token, vid: x.video ? "/fonds/pc/" + x.token : "", run: async () => { t.disabled = true; t.classList.add("wait"); const r = await api("POST", "/fonds/pc/" + x.token); if (r.error) { say(r.error, "error"); t.disabled = false; t.classList.remove("wait"); return; } if (!items.some(i => i.id === r.id)) items.unshift(r); uses(r); $(".vf-body", P).scrollTo({ top: 0, behavior: "smooth" }); } }); if (x.video || x.gif) t.appendChild(el("i", "vf-k", x.video ? "Vidéo" : "GIF")); h.appendChild(t); }); s3.appendChild(h); if (pc.length > (draw.pcN || 9)) { const m = el("button", "v2-text", `Voir plus (${pc.length - (draw.pcN || 9)})`); m.addEventListener("click", () => { draw.pcN = (draw.pcN || 9) + 18; draw(); }); s3.appendChild(m); } }
    // 4. animés
    const an = el("div", "vf-grid"); ANIM.forEach(([k, n]) => an.appendChild(tile({ name: n, img: `/static/fonds/${k}.jpg`, on: a && a.type === "anim" && a.id === k, run: () => use({ type: "anim", id: k }) }))); sec("Fonds animés", an);
    // 5. couleurs
    const T = get("v2Tone") || "dark", A = get("v2Acc") || "violet"; const cs = el("div", "v2-acc"); (window.UiMode ? UiMode.ACC : []).forEach(([k, n, d1, li]) => { const o = el("button", "v2-opt" + (A === k ? " on" : "")); o.innerHTML = `<i style="background:linear-gradient(90deg,${d1} 50%,${li} 50%)"></i>`; o.title = n; o.setAttribute("aria-label", n); o.setAttribute("aria-pressed", String(A === k)); o.addEventListener("click", () => { put("v2Acc", k); if (cur() && look().colors) setLook("colors", false); UiMode.look(); tune(); draw(); }); cs.appendChild(o); });
    const w = el("label", "v2-opt vf-own" + (A === "perso" ? " on" : "")); w.title = "Ta couleur"; const ci = el("input"); ci.type = "color"; ci.value = get("v2AccHex") || "#7c5cff"; ci.setAttribute("aria-label", "Choisir ma couleur"); ci.addEventListener("input", () => { put("v2AccHex", ci.value); put("v2Acc", "perso"); if (cur() && look().colors) setLook("colors", false); UiMode.look(); tune(); }); ci.addEventListener("change", draw); w.appendChild(ci); cs.appendChild(w);
    sec("Luminosité et couleur", seg([["dark", "Sombre"], ["light", "Clair"], ["auto", "Comme Windows"]], T, (v) => { put("v2Tone", v); UiMode.look(); tune(); draw(); }), cs, a && l.colors && a.type === "media" ? el("p", "vf-hint", "La couleur vient de ton fond. Choisis-en une ici pour la remplacer.") : null);
    // 6. comportement
    const di = el("label", "vf-r"); const ds = el("select"); [["0", "Jamais"], ["5", "Toutes les 5 minutes"], ["30", "Toutes les 30 minutes"], ["120", "Toutes les 2 heures"]].forEach(([v, t]) => { const o = el("option", "", t); o.value = v; ds.appendChild(o); }); ds.value = String(etat.options.diapo || 0); ds.addEventListener("change", () => { etat.options.diapo = +ds.value; save(); slide(); }); di.append(el("span", "", "Changer de fond"), ds);
    sec("Comportement", di, sw("Pause pendant que l'IA travaille", "Laisse toute la carte graphique au modèle", etat.options.pauseIA, (v) => { etat.options.pauseIA = v; save(); drive(); }), sw("Pause quand NoctysAI n'est pas au premier plan", "", etat.options.pauseFocus, (v) => { etat.options.pauseFocus = v; save(); drive(); }));
    b.scrollTop = y; if (foc) $$("button, input", b).find(x => (x.title || x.textContent) === foc)?.focus({ preventScroll: true });
  }
  function panel(force) {
    if (P) { if (force === true) return; P.remove(); P = null; root.classList.remove("v2-paneled"); return; }
    if (!isV2()) return; P = el("aside", "vf"); P.setAttribute("role", "dialog"); P.setAttribute("aria-label", "Apparence"); const h = el("header"), x = el("button", "v2-x", "×"); x.setAttribute("aria-label", "Fermer"); x.addEventListener("click", () => panel());
    h.append(el("h2", "", "Apparence"), seg([["v1", "V1"], ["v2", "V2"]], "v2", (v) => { if (v === "v1") { panel(); UiMode.set("v1", true); } }), x); P.append(h, el("div", "vf-body")); document.body.appendChild(P); root.classList.add("v2-paneled"); draw(); x.focus();
    P.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); panel(); } });
    ["dragover", "dragleave", "drop"].forEach(t => P.addEventListener(t, (e) => { if (!e.dataTransfer || ![...e.dataTransfer.types].includes("Files")) return; e.preventDefault(); e.stopPropagation(); P.classList.toggle("drop", t === "dragover"); if (t === "drop") add([...e.dataTransfer.files]); }));
    if (!items.length) load().then(draw);
  }
  function admire() { root.classList.add("v2-admire"); say("Clique ou appuie sur une touche pour revenir."); const back = (e) => { e.preventDefault(); e.stopPropagation(); root.classList.remove("v2-admire"); removeEventListener("pointerdown", back, true); removeEventListener("keydown", back, true); }; setTimeout(() => { addEventListener("pointerdown", back, true); addEventListener("keydown", back, true); }, 200); }

  document.addEventListener("visibilitychange", drive); addEventListener("focus", drive); addEventListener("blur", drive); reduce.addEventListener("change", drive);
  new MutationObserver((m) => { if (m.some(x => x.attributeName === "data-agent")) drive(); if (m.some(x => x.attributeName === "data-ui")) { if (!isV2() && P) panel(); show(); } if (m.some(x => x.attributeName === "data-v2tone")) tune(); }).observe(root, { attributes: true, attributeFilter: ["data-agent", "data-ui", "data-v2tone"] });
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([{ group: "Apparence", icon: "▣", label: "Mettre une vidéo ou une image en fond", run: () => { UiMode.set("v2"); panel(true); } }, { group: "Apparence", icon: "▣", label: "Fond suivant", run: next }, { group: "Apparence", icon: "▣", label: "Voir le fond seul", run: admire }]);
  window.FondV2 = { panel, tune, show, next, admire, active: () => !!cur() };
  show(); load().then(() => { show(); slide(); draw(); setTimeout(migrate, 4000); });
})();
