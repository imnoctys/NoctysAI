// =====================================================================================================
// Chambre 3D de l'IA : son personnage vit dans une petite pièce (lit, bureau, fenêtre, pouf, plante, étagère).
// Quand tu ne lui parles pas, un petit modèle léger (1 à 4 B, sinon des règles) choisit ce qu'elle fait : lire, dormir,
// travailler à l'ordinateur, regarder dehors, danser… avec émotion et pensée. Quand tu écris, elle vient vers toi.
// L'IA principale peut aussi agir dans la chambre (outil room_do : « va danser », « fais une sieste »).
// Room.open() : grande fenêtre ; dans la fenêtre du personnage : bouton 🏠 ; double écran : module « Chambre ».
// =====================================================================================================
(function () {
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const EMBED = !!window.AVATAR_EMBED;   // double écran : suit le cerveau de la fenêtre principale
  const ch = window.BroadcastChannel ? new BroadcastChannel("noctys-room") : null;
  const PI = Math.PI;

  // ---------------------------------------------------------------- la pièce
  const SPOTS = {
    centre: { x: 0, z: 0.75, yaw: 0.45 },
    fenetre: { x: -0.1, z: -2.0, yaw: PI },
    pouf: { x: -1.7, z: 1.25, yaw: 0.45, pose: "assis", seat: 0.3, via: [-1.35, 1.75] },
    bureau: { x: 1.7, z: -1.25, yaw: PI, pose: "assis", seat: 0.48, via: [1.7, -0.75] },
    lit: { x: -2.2, z: -0.55, yaw: 0, pose: "allonge", seat: 0.56, via: [-1.2, -0.45] },
    bord_lit: { x: -1.95, z: -0.72, yaw: 0.35, pose: "assis", seat: 0.56, via: [-1.5, -0.2] },
    plante: { x: 2.25, z: -0.75, yaw: Math.atan2(0.5, -0.5) },
    etagere: { x: -2.45, z: 1.2, yaw: -PI / 2 },
    porte: { x: 2.55, z: -0.25, yaw: PI / 2 },
  };
  const ACT = {
    flaner: { spot: () => ["centre", "porte", "fenetre", "plante"][Math.floor(Math.random() * 4)], g: "" },
    regarder_fenetre: { spot: "fenetre", g: "" }, lire: { spot: "pouf", g: "lire" }, ordinateur: { spot: "bureau", g: "ordinateur" },
    dormir: { spot: "lit", g: "", sleep: true }, s_etirer: { spot: "centre", g: "s_etirer" }, danser: { spot: "centre", g: "danser" },
    saluer: { spot: "centre", g: "saluer", face: true }, reflechir: { spot: "centre", g: "reflechir" }, arroser: { spot: "plante", g: "arroser" },
    ranger: { spot: "etagere", g: "ranger" }, s_asseoir_lit: { spot: "bord_lit", g: "" },
  };
  const LABEL = { flaner: "se promène", regarder_fenetre: "regarde par la fenêtre", lire: "lit sur le pouf", ordinateur: "travaille à l'ordinateur",
    dormir: "fait une sieste", s_etirer: "s'étire", danser: "danse", saluer: "te fait coucou", reflechir: "réfléchit", arroser: "s'occupe de la plante",
    ranger: "range l'étagère", s_asseoir_lit: "se pose sur le lit", toi: "t'écoute", parle: "te répond" };
  const CHIP = { flaner: "Se promener", regarder_fenetre: "Regarder dehors", lire: "Lire", ordinateur: "Ordinateur", dormir: "Sieste", s_etirer: "S'étirer",
    danser: "Danser", saluer: "Faire coucou", reflechir: "Réfléchir", arroser: "Arroser la plante", ranger: "Ranger", s_asseoir_lit: "S'asseoir sur le lit" };

  function rgb(v, fb) {
    const m = String(v || "").trim().match(/^#?([0-9a-f]{6})$/i);
    if (!m) return fb;
    const n = parseInt(m[1], 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255, 1];
  }
  function layout() {
    const css = getComputedStyle(document.documentElement);
    const acc = rgb(css.getPropertyValue("--accent"), [0.55, 0.42, 0.95, 1]);
    const dark = (c, k) => [c[0] * k, c[1] * k, c[2] * k, 1];
    const wood = rgb(cfg.floor, [0.45, 0.31, 0.22, 1]), woodD = [0.3, 0.2, 0.15, 1], white = [0.92, 0.9, 0.9, 1], wall = rgb(cfg.walls, [0.5, 0.47, 0.6, 1]);
    const B = (c, s, col, extra) => Object.assign({ c, s, col }, extra || {});
    // Seulement la pièce elle-même (sol, murs, plinthes, fenêtre) : les meubles sont de vrais modèles 3D (voir PROPS)
    const L = [
      B([0, -0.05, 0], [6.6, 0.1, 5.6], wood, { tex: "floor", tile: 1.6 }),
      B([0, 1.45, -2.85], [6.6, 2.9, 0.1], wall, { tex: "wall", tile: 2.2 }), B([-3.35, 1.45, 0], [0.1, 2.9, 5.8], dark(wall, 0.85), { tex: "wall", tile: 2.2 }),
      B([0, 0.06, -2.79], [6.6, 0.12, 0.03], white), B([-3.29, 0.06, 0], [0.03, 0.12, 5.6], white),
      B([-0.1, 1.65, -2.79], [1.62, 1.32, 0.04], white), B([-0.1, 1.65, -2.765], [1.42, 1.12, 0.02], [0.5, 0.7, 0.95, 1], { key: "sky" }),
      B([-0.1, 1.65, -2.75], [0.05, 1.12, 0.012], white), B([-0.1, 1.65, -2.75], [1.42, 0.05, 0.012], white),
      B([-0.1, 1.06, -2.7], [1.7, 0.05, 0.16], white),
    ];
    void acc; void woodD;
    return { list: L, sig: (css.getPropertyValue("--accent") || "") + "|" + (cfg.walls || "") + "|" + (cfg.floor || "") + "|v2" };
  }
  // Vue par la fenêtre, au choix (sinon : le ciel selon l'heure)
  const VIEWS = { aurore: { sky: [0.12, 0.55, 0.45, 1], em: [0.1, 0.45, 0.38], night: true }, espace: { sky: [0.04, 0.02, 0.12, 1], em: [0.06, 0.03, 0.16], night: true },
    neon: { sky: [0.55, 0.12, 0.6, 1], em: [0.5, 0.1, 0.55], night: true }, pluie: { sky: [0.36, 0.42, 0.5, 1], em: [0.25, 0.3, 0.36], night: false },
    sakura: { sky: [0.98, 0.72, 0.82, 1], em: [0.75, 0.5, 0.6], night: false }, ocean: { sky: [0.1, 0.5, 0.75, 1], em: [0.08, 0.38, 0.6], night: false } };
  function sky() {
    if (cfg.view && VIEWS[cfg.view]) return VIEWS[cfg.view];
    const mode = (cfg.light && cfg.light.mode) || "auto";
    const h = mode === "jour" ? 12 : mode === "soir" ? 19 : mode === "nuit" ? 23 : new Date().getHours() + new Date().getMinutes() / 60;
    if (h >= 7.5 && h < 17.5) return { sky: [0.55, 0.76, 0.96, 1], em: [0.42, 0.58, 0.78], night: false };
    if ((h >= 17.5 && h < 20.5) || (h >= 6 && h < 7.5)) return { sky: [0.98, 0.62, 0.42, 1], em: [0.7, 0.38, 0.25], night: false };
    return { sky: [0.08, 0.1, 0.25, 1], em: [0.05, 0.07, 0.18], night: true };
  }

  // ---------------------------------------------------------------- vrais meubles (marketplace Poly Haven, CC0)
  const WALL_Z = -2.8, LEFT_X = -3.3;
  let PROPS = [], CAT = null, got = {}, propsLoading = 0, propsFailed = 0, OBST = [], FOOT = [];
  const SLOT_ACTION = { lit: "dormir", table_nuit: "s_asseoir_lit", bureau: "ordinateur", chaise: "ordinateur", pouf: "lire", table_basse: "lire", etagere: "ranger", plante: "arroser" };

  // ---- chemin autour des meubles (grille de 10 cm, A*), pour ne plus traverser le lit ou le bureau
  const GX0 = -3.2, GZ0 = -2.7, GS = 0.1, GW = 64, GH = 54, R = 0.22;
  function blocked(ix, iz, ignore) {
    const x = GX0 + ix * GS, z = GZ0 + iz * GS;
    if (ix < 0 || iz < 0 || ix >= GW || iz >= GH) return true;
    return OBST.some(o => o.k !== ignore && x > o.x0 - R && x < o.x1 + R && z > o.z0 - R && z < o.z1 + R);
  }
  function clear(a, b, ignore) {   // ligne droite libre ?
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.05);
    for (let i = 1; i < n; i++) { const x = a[0] + (b[0] - a[0]) * i / n, z = a[1] + (b[1] - a[1]) * i / n; if (blocked(Math.round((x - GX0) / GS), Math.round((z - GZ0) / GS), ignore)) return false; }
    return true;
  }
  function findPath(from, to, ignore) {
    if (clear(from, to, ignore)) return [to];
    const idx = (x, z) => [Math.max(0, Math.min(GW - 1, Math.round((x - GX0) / GS))), Math.max(0, Math.min(GH - 1, Math.round((z - GZ0) / GS)))];
    const [sx, sz] = idx(from[0], from[1]), [tx, tz] = idx(to[0], to[1]);
    const key = (x, z) => z * GW + x, open = [[sx, sz]], g = new Map([[key(sx, sz), 0]]), came = new Map();
    const h = (x, z) => Math.hypot(x - tx, z - tz);
    let found = false, guard = 0;
    while (open.length && guard++ < 6000) {
      let bi = 0; for (let i = 1; i < open.length; i++) if (g.get(key(...open[i])) + h(...open[i]) < g.get(key(...open[bi])) + h(...open[bi])) bi = i;
      const [cx, cz] = open.splice(bi, 1)[0];
      if (cx === tx && cz === tz) { found = true; break; }
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const nx = cx + dx, nz = cz + dz;
        if (blocked(nx, nz, ignore) && !(nx === tx && nz === tz)) continue;
        const ng = g.get(key(cx, cz)) + Math.hypot(dx, dz), k = key(nx, nz);
        if (!g.has(k) || ng < g.get(k)) { g.set(k, ng); came.set(k, [cx, cz]); if (!open.some(o => o[0] === nx && o[1] === nz)) open.push([nx, nz]); }
      }
    }
    if (!found) return [to];
    let cells = [[tx, tz]], c = [tx, tz];
    while (came.has(key(...c))) { c = came.get(key(...c)); cells.unshift(c); }
    const pts = cells.map(([x, z]) => [GX0 + x * GS, GZ0 + z * GS]);
    // raccourcis en ligne droite
    const out = []; let cur = from, i = 0;
    while (i < pts.length - 1) { let j = pts.length - 1; while (j > i + 1 && !clear(cur, pts[j], ignore)) j--; out.push(pts[j]); cur = pts[j]; i = j; }
    out[out.length - 1] = to;
    return out;
  }
  const nice = (slug) => slug && slug.includes(":") ? (((cfg.meta || {})[slug] || {}).name || slug.split(":")[0]) : slug ? slug.replace(/_0?(\d+)$/, " $1").replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, c => c.toUpperCase()) : "Rien";
  function ext(it, yaw) {   // taille au sol après rotation (n'importe quel angle)
    const w = it.b.max[0] - it.b.min[0], d = it.b.max[2] - it.b.min[2], h = it.b.max[1] - it.b.min[1];
    const c = Math.abs(Math.cos(yaw)), sn = Math.abs(Math.sin(yaw));
    return { w: c * w + sn * d, d: sn * w + c * d, h, bw: w, bd: d };
  }
  // position libre choisie dans le mode « Disposer » (meubles : cfg.place ; objets ajoutés : dans l'objet lui-même)
  function override(k) {
    if (k[0] === "x") { const e = (cfg.extras || [])[+k.slice(1)]; return e && (e.yaw != null || e.s != null || e.y != null) ? e : null; }
    return (cfg.place || {})[k] || null;
  }
  function matrix(it, yaw, px, py, pz, k = 1) {   // T(p) · Ry(yaw) · S(k) · T(-centre au sol)
    const c = Math.cos(yaw) * k, sn = Math.sin(yaw) * k;
    const cx = (it.b.min[0] + it.b.max[0]) / 2, cz = (it.b.min[2] + it.b.max[2]) / 2, vx = -cx, vy = -it.b.min[1], vz = -cz;
    return new Float32Array([c, 0, -sn, 0, 0, k, 0, 0, sn, 0, c, 0, px + c * vx + sn * vz, py + vy * k, pz - sn * vx + c * vz, 1]);
  }
  function place() {
    const obst = [];
    const fp = [];
    const out = [], P = (k, base, fn) => { const it = got[k]; if (!it) return null; const ov = override(k);
      const yaw = ov && ov.yaw != null ? +ov.yaw : base + (it.turn || 0) * PI / 2; let e = ext(it, yaw);
      // objets démesurés (décors entiers) : ramenés à 2,4 m au plus ; puis l'échelle choisie
      const big = Math.max(e.w, e.d, e.h), k2 = (big > 2.4 ? 2.4 / big : 1) * (ov && ov.s ? +ov.s : 1);
      e = { w: e.w * k2, d: e.d * k2, h: e.h * k2, bw: e.bw * k2, bd: e.bd * k2 };
      const auto = fn(e), pos = ov ? [+ov.x, ov.y != null ? +ov.y : (auto[1] || 0), +ov.z] : auto;
      const m = matrix(it, yaw, pos[0], pos[1] || 0, pos[2], k2);
      out.push({ id: k + ":" + it.slug, buf: it.buf, matrix: m });
      if (!(pos[1] > 0.3)) obst.push({ k, x0: pos[0] - e.w / 2, x1: pos[0] + e.w / 2, z0: pos[2] - e.d / 2, z1: pos[2] + e.d / 2 });
      fp.push({ k, slug: it.slug, x: pos[0], y: pos[1] || 0, z: pos[2], yaw, s: ov && ov.s ? +ov.s : 1, auto: k2 / (ov && ov.s ? +ov.s : 1), bw: e.bw, bd: e.bd, h: e.h, w: e.w, d: e.d, free: !!ov });
      return Object.assign({ x: pos[0], y: pos[1] || 0, z: pos[2], top: it.top ? it.top * k2 : it.top }, e); };
    const bed = P("lit", 0, e => [LEFT_X + e.w / 2 + 0.08, 0, WALL_Z + e.d / 2 + 0.03]) || { x: -2.2, z: -1.75, w: 1.5, d: 2.1, h: 1 };
    P("table_nuit", 0, e => [bed.x + bed.w / 2 + e.w / 2 + 0.08, 0, WALL_Z + e.d / 2 + 0.03]);
    const desk = P("bureau", 0, e => [1.6, 0, WALL_Z + e.d / 2 + 0.03]) || { x: 1.6, z: -2.4, w: 1.4, d: 0.7, h: 0.75 };
    const deskTop = desk.top || desk.h;
    P("ordinateur", 0, e => [desk.x, deskTop, desk.z + 0.05]);
    P("lampe", 0.4, e => [desk.x - desk.w / 2 + 0.22, deskTop, desk.z - desk.d / 5]);
    const chair = P("chaise", PI, e => [desk.x, 0, desk.z + desk.d / 2 + 0.34]) || { x: desk.x, z: desk.z + desk.d / 2 + 0.34 };
    const seatSlug = got.pouf ? got.pouf.slug : "";
    const pouf = P("pouf", 0.45, e => [-1.5, 0, 1.35]) || { x: -1.5, z: 1.35, h: 0.32 };
    P("table_basse", 0, e => [-0.5, 0, 1.55]);
    const shelf = P("etagere", PI / 2, e => [LEFT_X + e.w / 2 + 0.03, 0, 0.85]) || { x: -3.0, z: 0.85, w: 0.4 };
    const plant = P("plante", 0, e => [desk.x + desk.w / 2 + 0.35, 0, WALL_Z + 0.3]) || { x: 2.75, z: -2.5 };
    P("deco", 0, e => [desk.x, 1.45, WALL_Z + e.d / 2 + 0.01]);
    P("meuble", PI / 2, e => [LEFT_X + e.w / 2 + 0.03, 0, 2.0]);
    (CAT && CAT.extras || []).forEach((x, i) => P("x" + i, 0, () => [x.x, 0, x.z]));
    PROPS = out; OBST = obst; FOOT = fp;
    // les lieux suivent les vrais meubles
    const bedSeat = bed.top ? Math.max(0.2, Math.min(0.9, bed.top)) : Math.max(0.3, Math.min(0.62, (bed.h || 1) * 0.42)), foot = bed.z + bed.d / 2;
    SPOTS.lit = { x: bed.x, z: foot - 0.22, yaw: 0, pose: "allonge", seat: bedSeat, via: [bed.x + bed.w / 2 + 0.45, foot + 0.35] };
    SPOTS.bord_lit = { x: bed.x + 0.15, z: foot - 0.25, yaw: 0.25, pose: "assis", seat: bedSeat, via: [bed.x + 0.3, foot + 0.45] };
    const seatOf = (o, def) => o && o.top ? Math.max(0.22, Math.min(0.65, o.top)) : def;
    SPOTS.bureau = { x: chair.x, z: chair.z, yaw: PI, pose: "assis", seat: seatOf(chair, 0.47), via: [chair.x, chair.z + 0.6] };
    SPOTS.pouf = { x: pouf.x, z: pouf.z, yaw: 0.45, pose: "assis", seat: seatOf(pouf, /ottoman/i.test(seatSlug) ? 0.38 : 0.44), via: [pouf.x + 0.5, pouf.z + 0.45] };
    SPOTS.etagere = { x: shelf.x + (shelf.w || 0.4) / 2 + 0.55, z: shelf.z, yaw: -PI / 2 };
    // meuble retiré ou pas encore chargé : il s'adapte (debout au bureau, à genoux par terre) au lieu de flotter
    if (!got.lit) { SPOTS.lit = { x: -1.7, z: -1.1, yaw: 0.6, pose: "dort" }; SPOTS.bord_lit = { x: -1.7, z: -1.1, yaw: 0.6, pose: "assis_sol" }; }
    if (!got.chaise) SPOTS.bureau = { x: desk.x, z: desk.z + desk.d / 2 + 0.32, yaw: PI };
    if (!got.pouf) SPOTS.pouf = { x: 0.1, z: 0.9, yaw: 0.45, pose: "assis_sol" };
    SPOTS.plante = { x: plant.x - 0.25, z: plant.z + 0.7, yaw: Math.atan2(0.25, -0.7) };
    notify();
  }
  let propsJob = null;
  function loadProps() { if (!propsJob) propsJob = loadPropsNow().finally(() => { propsJob = null; }); return propsJob; }
  async function loadPropsNow() {
    try { CAT = await (await fetch("/room/catalog")).json(); } catch (_) { return; }
    const want = Object.entries(CAT.slots).map(([k, v]) => [k, v.chosen, v.turn || 0]).concat((CAT.extras || []).map((x, i) => ["x" + i, x.slug, x.turn || 0]));
    // garde ce qui est déjà chargé et identique
    Object.keys(got).forEach(k => { const w = want.find(x => x[0] === k); if (!w || w[1] !== got[k].slug) delete got[k]; else got[k].turn = w[2]; });
    place();
    const todo = want.filter(([k, slug]) => slug && !got[k]);
    propsLoading = todo.length; propsFailed = 0; notify();
    let i = 0;
    const worker = async () => {
      while (i < todo.length) {
        const [k, slug, turn] = todo[i++];
        try {
          let buf;
          if (slug.startsWith("mine:")) {   // un de tes propres modèles (gardé dans le navigateur)
            const rec = window.VRM && await window.VRM.store.get(slug.slice(5)); if (!rec || !rec.buf) throw new Error("absent");
            buf = rec.buf.slice(0);
          } else { const r = await fetch("/room/asset/" + encodeURIComponent(slug)); if (!r.ok) throw new Error(r.status); buf = await r.arrayBuffer(); } const it = { buf, b: window.VRM.bounds(buf), slug, turn };
          // hauteur réelle du matelas / de l'assise / du plateau (pour s'allonger, s'asseoir, poser l'ordinateur)
          try { if (k === "lit") it.top = window.VRM.surface(buf, 0.3, 0.12); else if (k === "pouf" || k === "chaise") it.top = window.VRM.surface(buf, 0.3, 0.08); else if (k === "bureau") it.top = window.VRM.surface(buf, 0.5); } catch (_) {}
          got[k] = it;
        } catch (_) { propsFailed++; }
        propsLoading--; place();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }

  // ---------------------------------------------------------------- état et mouvement
  const st = { x: 0, z: 0.75, yaw: 0.45, pose: "debout", seat: 0, gesture: "", phase: 0, bob: 0, sleep: false, track: 0.5,
    action: "flaner", label: "arrive", thought: "", emotion: "sourire", until: 0, path: [], after: null, busy: false, mode: "libre", source: "" };
  let LAY = null, cfg = { on: true, thoughts: true, every: 1, brain: "auto" }, thinking = false, lastThink = 0, lastUser = Date.now();
  const listeners = new Set();
  const notify = () => listeners.forEach(f => { try { f(st); } catch (_) {} });

  let asked = false;
  function roomState() {
    if (!asked) { asked = true; loadProps(); }   // les meubles arrivent quel que soit l'endroit où la chambre s'affiche
    if (!LAY) LAY = layout();
    const s = sky();
    const dyn = { sky: { color: s.sky, em: s.em },
    };
    const L = cfg.light || {}, pw = L.power || 1, wm = L.warm || 0;
    const light = (s.night ? [0.62, 0.64, 0.86] : s.sky[0] > 0.9 ? [1, 0.84, 0.7] : [1, 0.97, 0.93])
      .map((v, i) => v * pw * (i === 0 ? 1 + wm * 0.12 : i === 2 ? 1 - wm * 0.18 : 1));
    // la lampe : allumée le soir et la nuit (ou comme tu l'as choisi), lumière chaude
    const lf = FOOT.find(f => f.k === "lampe") || FOOT.find(f => /lamp|lantern|light/i.test(f.slug));
    // chambre vivante : quand elle passe près de la lampe (ou s'installe au bureau), la lampe s'allume
    const near = lf ? Math.hypot(st.x - lf.x, st.z - lf.z) < 1.4 || st.action === "ordinateur" || st.action === "lire" : false;
    const lampOn = L.lamp === "on" || (L.lamp !== "off" && (s.night || s.sky[0] > 0.9 || near));
    const lamp = lampOn && lf ? { p: [lf.x, lf.y + lf.h * 0.85, lf.z], c: [1.0 * pw, 0.72 * pw, 0.42 * pw].map(v => v * (s.night ? 1.25 : 0.8) * (near ? 1.35 : 1)) } : null;
    const res = cfg.quality === "uhd" ? "4k" : cfg.quality === "standard" ? "1k" : "2k";
    return { x: st.x, z: st.z, yaw: st.yaw, pose: st.pose, seat: st.seat, gesture: st.gesture, phase: st.phase, bob: st.bob, sleep: st.sleep,
      track: st.track, layout: LAY.list, layoutSig: LAY.sig, dyn, props: PROPS, light, marks: marks(), lamp, quality: cfg.quality || "haute",
      textures: { floor: cfg.floor_tex ? `/room/texture/${cfg.floor_tex}?res=${res}` : "", wall: cfg.wall_tex ? `/room/texture/${cfg.wall_tex}?res=${res}` : "" },
      texTint: { floor: [1, 1, 1, 1], wall: cfg.walls ? rgb(cfg.walls, [1, 1, 1, 1]).map((v, i) => i < 3 ? 0.55 + v * 0.6 : 1) : [1, 1, 1, 1] } };
  }
  const angDiff = (a, b) => { let d = (b - a) % (2 * PI); if (d > PI) d -= 2 * PI; if (d < -PI) d += 2 * PI; return d; };

  function standUp() {   // se lever d'abord si assise / allongée
    if (st.pose !== "debout" && st.pose !== "marche") { const cur = Object.values(SPOTS).find(s => Math.hypot(s.x - st.x, s.z - st.z) < 0.4 && s.via); if (cur) { st.x = cur.via[0]; st.z = cur.via[1]; } }
    st.pose = "debout"; st.seat = 0; st.sleep = false; st.gesture = "";
  }
  function walkTo(x, z, then) {
    standUp();
    x = Math.max(-3.0, Math.min(3.0, x)); z = Math.max(-2.5, Math.min(2.6, z));
    st.path = findPath([st.x, st.z], [x, z]); st.targetYaw = null;
    st.after = () => { st.targetYaw = 0.45; then && then(); };
  }
  function goTo(spotName, then) {
    const sp = SPOTS[spotName] || SPOTS.centre;
    standUp();
    const dest = sp.via ? sp.via : [sp.x, sp.z];
    st.path = findPath([st.x, st.z], dest, sp.slot); st.after = () => {
      if (sp.via) { st.x = sp.x; st.z = sp.z; }
      st.targetYaw = sp.yaw; st.pose = sp.pose || "debout"; st.seat = sp.seat || 0;
      then && then();
    };
  }
  let lastT = performance.now();
  function tick() {
    const now = performance.now(), dt = Math.min(0.25, (now - lastT) / 1000); lastT = now;
    if (st.path.length) {
      const [tx, tz] = st.path[0], dx = tx - st.x, dz = tz - st.z, d = Math.hypot(dx, dz);
      const want = Math.atan2(dx, dz);
      st.yaw += angDiff(st.yaw, want) * Math.min(1, dt * 8);
      if (d < 0.05) { st.path.shift(); if (!st.path.length) { st.pose = "debout"; const f = st.after; st.after = null; f && f(); } }
      else { const sp = Math.min(d, 0.95 * dt); st.x += dx / d * sp; st.z += dz / d * sp; st.pose = "marche"; st.phase += dt * 7.5; st.bob = Math.abs(Math.sin(st.phase)) * 0.025; }
    } else {
      st.bob = st.gesture === "danser" ? Math.abs(Math.sin(now / 1000 * 4.2)) * 0.05 : 0;
      if (st.targetYaw != null) { st.yaw += angDiff(st.yaw, st.targetYaw) * Math.min(1, dt * 5); }
    }
    // humeur sur le personnage (Avatar partagé)
    const S = window.Avatar && window.Avatar.animState;
    if (S && st.emotion && !S.busy) { S.mood = st.emotion; S.moodUntil = performance.now() + 600; }
    if (!EMBED) brainTick();
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  // ---------------------------------------------------------------- décisions
  function apply(d, broadcast = true) {
    if (!d || !ACT[d.action]) return;
    const a = ACT[d.action];
    st.action = d.action; st.label = LABEL[d.action] || d.action; st.emotion = d.emotion || "sourire"; st.thought = d.pensee || ""; st.source = d.source || "";
    st.until = Date.now() + (d.duree || 30) * 1000 * (1 / Math.max(0.3, cfg.every || 1));
    st.track = a.face ? 1 : 0.35;
    const spot = d.spot && SPOTS[d.spot] && d.action === "flaner" ? d.spot : (typeof a.spot === "function" ? a.spot() : a.spot);
    goTo(spot, () => {
      st.gesture = a.g; st.sleep = !!a.sleep;
      // Animation importée choisie pour ce geste (Personnage → Animations) : elle remplace le geste dessiné
      try { const roles = JSON.parse(localStorage.getItem("animRoles") || "{}"); const key = roles[a.g] ? a.g : roles[d.action] ? d.action : "";
        if (key && window.Character) window.Character.play(key, a.g === "danser"); } catch (_) {}
      if (a.face) st.targetYaw = 0.45;
      if (st.thought && cfg.thoughts) say(st.thought);
      notify();
    });
    notify();
    if (broadcast && ch && !EMBED) ch.postMessage({ kind: "decision", d });
  }
  function visible() {
    const c = document.querySelectorAll(".room-host canvas");
    return [...c].some(x => x.offsetWidth > 0) || Date.now() - followerBeat < 12000;
  }
  let followerBeat = 0;
  async function brainTick() {
    if (!cfg.on || thinking || st.mode !== "libre") return;
    if (Date.now() < st.until || st.path.length) return;
    if (!visible()) return;
    if (Date.now() - lastThink < 4000) return;
    thinking = true; lastThink = Date.now();
    let d = null;
    try {
      const topic = [...document.querySelectorAll("#chat .msg-wrap.user .bubble")].pop();
      const S = window.Avatar && window.Avatar.animState;
      const r = await fetch("/room/think", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ last: st.action, mood: st.emotion, name: (window.Avatar && window.Avatar.config && window.Avatar.config().name) || "Nyx",
          topic: topic ? (topic.dataset.raw || topic.innerText || "").slice(0, 160) : "", away: Date.now() - lastUser > 10 * 60 * 1000, busy: S && S.busy }) });
      d = await r.json();
    } catch (_) { d = null; }
    thinking = false;
    if (!d || !d.action) d = { action: ["flaner", "regarder_fenetre", "s_etirer", "lire"][Math.floor(Math.random() * 4)], emotion: "sourire", duree: 25, source: "regles" };
    if (st.mode === "libre") apply(d);
  }

  // ---------------------------------------------------------------- réactions à la conversation
  function react(kind) {
    if (EMBED) return;
    if (ch) ch.postMessage({ kind: "react", r: kind });
    doReact(kind);
  }
  function doReact(kind) {
    if (kind === "user") {            // tu écris / envoies : elle vient vers toi et t'écoute
      lastUser = Date.now();
      if (st.mode === "toi") return;
      st.mode = "toi"; st.label = LABEL.toi; st.emotion = "sourire"; st.track = 1;
      goTo("centre", () => { st.targetYaw = 0.45; st.gesture = ""; notify(); });
    } else if (kind === "busy") { st.mode = "toi"; st.gesture = st.path.length ? "" : "reflechir"; st.emotion = "reflexion"; st.label = "réfléchit à ta demande"; }
    else if (kind === "speak") { st.mode = "toi"; st.gesture = ""; st.label = LABEL.parle; st.track = 1; st.targetYaw = 0.45; }
    else if (kind === "idle") { st.mode = "toi"; st.gesture = ""; st.until = Date.now() + 9000; setTimeout(() => { if (Date.now() >= st.until) { st.mode = "libre"; } }, 9500); }
    notify();
  }
  if (!EMBED) {
    document.addEventListener("keydown", (e) => { if (e.target && e.target.id === "input") react("user"); });
    addEventListener("agent-idle", () => react("idle"));
    addEventListener("voice-start", () => react("speak"));
    const prev = window.handleExtraEvent;
    window.handleExtraEvent = function (msg) {
      if (msg && msg.type === "room" && msg.payload) { st.mode = "libre"; apply(Object.assign({ duree: 40 }, msg.payload)); return true; }
      if (msg && (msg.type === "thinking_chunk" || msg.type === "tool_start") && st.mode === "toi" && st.gesture !== "reflechir") react("busy");
      return prev ? prev(msg) : false;
    };
  }
  if (ch) ch.onmessage = (e) => {
    const m = e.data || {};
    if (EMBED && m.kind === "decision") apply(m.d, false);
    if (EMBED && m.kind === "react") doReact(m.r);
    if (EMBED && m.kind === "reload") loadCfg().then(() => { Object.keys(got).filter(x => x[0] === "x").forEach(x => delete got[x]); loadProps(); });
    if (!EMBED && m.kind === "beat") followerBeat = Date.now();
  };
  if (EMBED && ch) setInterval(() => { if (document.querySelector(".room-host canvas")) ch.postMessage({ kind: "beat" }); }, 5000);

  // ---------------------------------------------------------------- pensées (bulle)
  const bubbles = new Set();
  function say(text) {
    bubbles.forEach(b => { b.textContent = text; b.classList.remove("show"); void b.offsetWidth; b.classList.add("show"); clearTimeout(b._t); b._t = setTimeout(() => b.classList.remove("show"), 6500); });
  }

  // ---------------------------------------------------------------- vues (fenêtre, module, grande fenêtre)
  function mount(host, opts) {
    host.classList.add("room-host");
    const cv = el("canvas", "room-canvas"); cv.setAttribute("aria-label", "Chambre 3D de l'IA");
    const bub = el("div", "room-bubble"); bub.setAttribute("aria-live", "polite"); bubbles.add(bub);
    const cap = el("div", "room-cap");
    host.append(cv, bub, cap);
    const paint = () => { cap.textContent = `${(window.Avatar && window.Avatar.config && window.Avatar.config().name) || "Elle"} ${st.label}` + (st.source === "ia" ? " · décidé par l'IA" : "")
      + (propsLoading > 0 ? ` · meubles en téléchargement (${propsLoading})…` : propsFailed && !PROPS.length ? " · meubles pas encore téléchargés (connexion ?)" : ""); };
    loadProps();
    listeners.add(paint); paint();
    // clic : sur un meuble, elle s'en sert (lit → sieste, bureau → ordinateur…) ; sur le sol, elle y va
    if (!EMBED) host.addEventListener("click", (e) => {
      const c = host.querySelector("canvas"); if (!c || c._dragMoved || !c._roomPick || ED.on) return;
      const p = c._roomPick(e.clientX, e.clientY); if (!p) return;
      const o = OBST.find(o => p.x > o.x0 - 0.08 && p.x < o.x1 + 0.08 && p.z > o.z0 - 0.08 && p.z < o.z1 + 0.08);
      st.mode = "libre";
      if (o && SLOT_ACTION[o.k]) { apply({ action: SLOT_ACTION[o.k], emotion: "sourire", duree: 50, source: "toi" }); return; }
      st.action = "flaner"; st.label = "vient où tu as cliqué"; st.source = "toi"; st.until = Date.now() + 25000; st.emotion = "sourire";
      walkTo(p.x, p.z, () => { st.gesture = ""; notify(); }); notify();
    });
    if (!EMBED) wireEdit(host);
    const view = window.Avatar && window.Avatar.mount ? window.Avatar.mount(cv, { room: roomState }) : null;
    return { stop() { listeners.delete(paint); bubbles.delete(bub); view && view.stop(); host.innerHTML = ""; host.classList.remove("room-host"); } };
  }


  // ---------------------------------------------------------------- mode « Disposer » : chaque objet se place où tu veux
  // Clic sur un objet : il est sélectionné (boîte lumineuse) ; glisser : il suit la souris sur le sol ;
  // Q / E : tourner (Maj : degré par degré) ; + / − : taille ; ⇞ / ⇟ : hauteur ; Suppr : retirer ; Ctrl+D : dupliquer.
  const ED = { on: false, sel: null, hover: null, drag: null, ui: null };
  let saveTimer = 0, placeRaf = 0;
  const footOf = (k) => FOOT.find(f => f.k === k);
  function marks() {
    if (!ED.on) return null;
    const out = [], one = (f, col, hover) => out.push({ x: f.x, y: f.y, z: f.z, w: f.bw, d: f.bd, h: f.h, yaw: f.yaw, col, hover });
    const f = footOf(ED.sel); if (f) one(f, [0.66, 0.52, 1], false);
    const hv = ED.hover && ED.hover !== ED.sel ? footOf(ED.hover) : null; if (hv) one(hv, [0.55, 0.85, 1], true);
    return out;
  }
  function hitTest(cv, cx, cy) {
    if (!cv || !cv._roomRay) return null;
    const R = cv._roomRay(cx, cy); let best = null, bs = 1e9;
    FOOT.forEach(f => {
      const c = Math.cos(f.yaw), sn = Math.sin(f.yaw), ox = R.o[0] - f.x, oz = R.o[2] - f.z;
      const o = [c * ox - sn * oz, R.o[1] - f.y, sn * ox + c * oz], d = [c * R.d[0] - sn * R.d[2], R.d[1], sn * R.d[0] + c * R.d[2]];
      const lo = [-f.bw / 2 - 0.03, -0.02, -f.bd / 2 - 0.03], hi = [f.bw / 2 + 0.03, f.h + 0.03, f.bd / 2 + 0.03];
      let t0 = -1e9, t1 = 1e9;
      for (let i = 0; i < 3; i++) {
        if (Math.abs(d[i]) < 1e-9) { if (o[i] < lo[i] || o[i] > hi[i]) return; continue; }
        let a = (lo[i] - o[i]) / d[i], b = (hi[i] - o[i]) / d[i]; if (a > b) [a, b] = [b, a];
        t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) return;
      }
      if (t1 < 0) return;
      const score = Math.max(0, t0) + Math.min(0.8, f.bw * f.bd * f.h * 0.2);   // les petits objets passent devant les gros
      if (score < bs) { bs = score; best = f; }
    });
    return best;
  }
  function setT(k, patch, live) {
    const f = footOf(k); if (!f) return;
    const full = Object.assign({ x: f.x, z: f.z, y: f.y, yaw: f.yaw, s: f.s }, patch);
    full.x = Math.max(-3.2, Math.min(3.2, full.x)); full.z = Math.max(-2.7, Math.min(2.7, full.z));
    full.y = Math.max(0, Math.min(2.6, full.y)); full.s = Math.max(0.1, Math.min(4, full.s));
    full.yaw = Math.atan2(Math.sin(full.yaw), Math.cos(full.yaw));
    if (k[0] === "x") { const i = +k.slice(1); cfg.extras = (cfg.extras || []).map((e, j) => j === i ? Object.assign({}, e, full) : e); }
    else cfg.place = Object.assign({}, cfg.place || {}, { [k]: full });
    if (live) { if (!placeRaf) placeRaf = requestAnimationFrame(() => { placeRaf = 0; place(); paintEdit(); }); }
    else { place(); paintEdit(); queueSave(); }   // clavier, boutons : tout de suite (plusieurs appuis d'affilée s'additionnent)
  }
  // annuler / rétablir (Ctrl+Z / Ctrl+Y) : chaque modification de la disposition est gardée
  let HIST = [], HI = -1;
  const snapNow = () => JSON.stringify({ place: cfg.place || {}, extras: cfg.extras || [], items: cfg.items || {} });
  function record() { const s2 = snapNow(); if (HIST[HI] === s2) return; HIST = HIST.slice(0, HI + 1); HIST.push(s2); if (HIST.length > 60) HIST.shift(); HI = HIST.length - 1; paintEdit(); }
  async function applyHist(i) {
    if (i < 0 || i >= HIST.length) return;
    HI = i; const h = JSON.parse(HIST[i]);
    const slugs = (x) => JSON.stringify((x || []).map(e => e.slug));
    const reload = slugs(h.extras) !== slugs(cfg.extras) || JSON.stringify(h.items) !== JSON.stringify(cfg.items || {});
    await saveCfg({ place: h.place, extras: h.extras, items: h.items });
    if (reload) { Object.keys(got).filter(x => x[0] === "x").forEach(x => delete got[x]); await loadProps(); } else place();
    if (ED.sel && !footOf(ED.sel)) ED.sel = null;
    paintEdit();
  }
  const undo = () => applyHist(HI - 1), redo = () => applyHist(HI + 1);
  function queueSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { record(); fetch("/room/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ place: cfg.place || {}, extras: cfg.extras || [] }) })
      .then(r => r.json()).then(j => { if (j && j.extras && !ED.drag) { cfg.extras = j.extras; cfg.place = j.place || {}; } if (ch) ch.postMessage({ kind: "reload" }); }).catch(() => {}); }, 450);
  }
  function resetT(k) {
    if (k[0] === "x") { const i = +k.slice(1); cfg.extras = (cfg.extras || []).map((e, j) => { if (j !== i) return e; const c = Object.assign({}, e); delete c.yaw; delete c.s; delete c.y; return c; }); }
    else { const pl = Object.assign({}, cfg.place || {}); delete pl[k]; cfg.place = pl; }
    place(); paintEdit(); queueSave();
  }
  async function removeSel() {
    const k = ED.sel; if (!k) return; ED.sel = null;
    if (k[0] === "x") { const i = +k.slice(1); const ex = (cfg.extras || []).filter((_, j) => j !== i); delete got[k]; await saveCfg({ extras: ex }); }
    else { const pl = Object.assign({}, cfg.place || {}); delete pl[k]; await saveCfg({ items: Object.assign({}, cfg.items || {}, { [k]: "" }), place: pl }); }
    // les indices des objets ajoutés changent : on recharge proprement
    Object.keys(got).filter(x => x[0] === "x").forEach(x => delete got[x]);
    await loadProps(); record(); paintEdit();
  }
  async function duplicateSel() {
    const f = footOf(ED.sel); if (!f) return;
    const meta = (cfg.meta || {})[f.slug];
    const ok = await addExtra(f.slug, meta && meta.name, meta, { x: f.x + 0.45, z: f.z + 0.25, yaw: f.yaw, s: f.s, y: f.y });
    if (ok) { ED.sel = "x" + ((cfg.extras || []).length - 1); record(); paintEdit(); }
  }
  function editKey(e) {
    if (!ED.on || !modal || !modal.classList.contains("visible")) return;
    const t = e.target; if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    const f = footOf(ED.sel);
    if (e.key === "Escape" && ED.sel) { ED.sel = null; paintEdit(); e.stopPropagation(); e.preventDefault(); return; }
    if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "z" || e.key.toLowerCase() === "y")) {
      e.preventDefault(); e.stopPropagation(); (e.key.toLowerCase() === "y" || e.shiftKey) ? redo() : undo(); return; }
    if (!f) return;
    const step = e.shiftKey ? 0.01 : 0.05, rot = (e.shiftKey ? 1 : 15) * PI / 180;
    const k = e.key.toLowerCase(); let done = true;
    if (k === "arrowleft") setT(f.k, { x: f.x - step }); else if (k === "arrowright") setT(f.k, { x: f.x + step });
    else if (k === "arrowup") setT(f.k, { z: f.z - step }); else if (k === "arrowdown") setT(f.k, { z: f.z + step });
    else if (k === "q" || k === "a") setT(f.k, { yaw: f.yaw + rot }); else if (k === "e") setT(f.k, { yaw: f.yaw - rot });
    else if (k === "+" || k === "=") setT(f.k, { s: f.s * 1.05 }); else if (k === "-" || k === "_") setT(f.k, { s: f.s / 1.05 });
    else if (k === "pageup") setT(f.k, { y: f.y + step }); else if (k === "pagedown") setT(f.k, { y: f.y - step });
    else if (k === "g") setT(f.k, { y: 0 });
    else if (k === "delete" || k === "backspace") removeSel();
    else if (k === "d" && (e.ctrlKey || e.metaKey)) duplicateSel();
    else done = false;
    if (done) { e.preventDefault(); e.stopPropagation(); }
  }
  document.addEventListener("keydown", editKey, true);
  function wireEdit(host) {
    const cv = () => host.querySelector("canvas");
    host.addEventListener("pointerdown", (e) => {
      if (!ED.on || e.target !== cv() || e.button !== 0) return;
      const f = hitTest(cv(), e.clientX, e.clientY);
      if (!f) { if (ED.sel) { ED.sel = null; paintEdit(); } return; }   // dans le vide : la caméra tourne
      e.stopPropagation(); e.preventDefault();
      ED.sel = f.k; paintEdit();
      const p = cv()._roomPickY(e.clientX, e.clientY, f.y) || { x: f.x, z: f.z };
      ED.drag = { k: f.k, y: f.y, off: [f.x - p.x, f.z - p.z], moved: false };
      try { host.setPointerCapture(e.pointerId); } catch (_) {}
      host.classList.add("dragging");
    }, true);
    host.addEventListener("pointermove", (e) => {
      if (!ED.on) return;
      if (!ED.drag) { const f = e.target === cv() ? hitTest(cv(), e.clientX, e.clientY) : null; const k = f ? f.k : null;
        if (k !== ED.hover) { ED.hover = k; host.classList.toggle("can-grab", !!k); } return; }
      e.stopPropagation();
      const p = cv()._roomPickY(e.clientX, e.clientY, ED.drag.y); if (!p) return;
      let x = p.x + ED.drag.off[0], z = p.z + ED.drag.off[1];
      if (!e.altKey) { x = Math.round(x / 0.05) * 0.05; z = Math.round(z / 0.05) * 0.05; }   // aimanté tous les 5 cm (Alt : libre)
      ED.drag.moved = true; setT(ED.drag.k, { x, z }, true);
    }, true);
    const up = (e) => { if (!ED.drag) return; e.stopPropagation(); const moved = ED.drag.moved; ED.drag = null; host.classList.remove("dragging"); if (moved) queueSave(); };
    host.addEventListener("pointerup", up, true); host.addEventListener("pointercancel", up, true);
  }
  function toggleEdit(on) {
    const was = ED.on;
    ED.on = on == null ? !ED.on : !!on; if (!ED.on) { ED.sel = null; ED.hover = null; }
    if (ED.on && !was) { HIST = [snapNow()]; HI = 0; }
    if (modal) modal.classList.toggle("room-editing", ED.on);
    paintEdit();
  }
  function paintEdit() {
    const box = ED.ui; if (!box) return;
    const btn = modal && modal.querySelector(".room-edit-toggle"); if (btn) { btn.classList.toggle("on", ED.on); btn.setAttribute("aria-pressed", ED.on ? "true" : "false"); btn.lastChild.textContent = ED.on ? "Terminé" : "Disposer"; }
    box.hidden = !ED.on; if (!ED.on) { box.dataset.k = ""; return; }
    const f = footOf(ED.sel);
    // même objet : on met juste les valeurs à jour (sinon le curseur qu'on tient serait recréé)
    if (f && box.dataset.k === f.k + "|" + f.free + "|" + HI + "|" + HIST.length && box._upd) { box._upd(f); return; }
    box.dataset.k = f ? f.k + "|" + f.free + "|" + HI + "|" + HIST.length : "";
    box.innerHTML = "";
    const hist = () => { const r = el("div", "room-ed-hist");
      const u = el("button", "btn-ghost-sm", "↶ Annuler"); u.type = "button"; u.title = "Annuler (Ctrl+Z)"; u.disabled = HI <= 0; u.addEventListener("click", undo);
      const rd = el("button", "btn-ghost-sm", "↷ Rétablir"); rd.type = "button"; rd.title = "Rétablir (Ctrl+Y)"; rd.disabled = HI >= HIST.length - 1; rd.addEventListener("click", redo);
      r.append(u, rd); return r; };
    if (!f) { box.dataset.k = ""; box.append(el("b", "", "Disposer les objets"), el("p", "", "Clique un objet pour le prendre, puis glisse-le où tu veux. Q / E tourner · + / − taille · ⇞ / ⇟ hauteur · Suppr retirer · Ctrl+D dupliquer · Ctrl+Z annuler · Alt : sans aimant."), hist()); return; }
    const meta = (cfg.meta || {})[f.slug] || {};
    const label = (CAT && CAT.slots[f.k] && CAT.slots[f.k].label) || "Objet ajouté";
    const head = el("div", "room-ed-head"); head.append(el("b", "", meta.name || nice(f.slug)), el("small", "", label + (f.free ? " · position libre" : " · position automatique")));
    box.appendChild(head);
    const ups = [];
    const sl = (name, min, max, step, get, fmt, fn) => { const w = el("label", "room-ed-sl"); const o = el("output", "", fmt(get(f))); const r = el("input"); r.type = "range"; r.min = min; r.max = max; r.step = step; r.value = get(f);
      r.addEventListener("input", () => { o.textContent = fmt(+r.value); fn(+r.value, true); }); r.addEventListener("change", () => fn(+r.value, false));
      ups.push((g) => { if (document.activeElement !== r) { r.value = get(g); o.textContent = fmt(get(g)); } });
      w.append(el("span", "", name), r, o); return w; };
    const deg = (g) => Math.round(((g.yaw * 180 / PI) % 360 + 360) % 360);
    box.append(
      sl("Rotation", 0, 359, 1, deg, v => v + "°", (v, live) => setT(ED.sel, { yaw: v * PI / 180 }, live)),
      sl("Taille", -1.2, 1.2, 0.01, g => Math.log2(g.s), v => "×" + Math.pow(2, v).toFixed(2), (v, live) => setT(ED.sel, { s: Math.pow(2, v) }, live)),
      sl("Hauteur", 0, 2.4, 0.01, g => g.y, v => Math.round(v * 100) + " cm", (v, live) => setT(ED.sel, { y: v }, live)));
    box._upd = (g) => ups.forEach(u => u(g));
    const row = el("div", "room-ed-acts");
    const b = (t, title, fn, cls) => { const x = el("button", cls || "btn-ghost-sm", t); x.type = "button"; x.title = title; x.addEventListener("click", fn); row.appendChild(x); };
    const cur = () => footOf(ED.sel) || f;
    b("⟲ 15°", "Tourner à gauche (Q)", () => setT(ED.sel, { yaw: cur().yaw + PI / 12 }));
    b("⟳ 15°", "Tourner à droite (E)", () => setT(ED.sel, { yaw: cur().yaw - PI / 12 }));
    b("Au sol", "Poser au sol (G)", () => setT(ED.sel, { y: 0 }));
    b("Dupliquer", "Dupliquer (Ctrl+D)", duplicateSel);
    if (f.free) b("Place auto", "Revenir à la place automatique", () => resetT(f.k));
    b("Retirer", "Retirer de la chambre (Suppr)", removeSel, "btn-ghost-sm danger");
    box.appendChild(row); box.appendChild(hist());
  }

  // ---------------------------------------------------------------- bibliothèque d'objets (toutes les sources, avec images)
  const LIB = { src: "khronos", q: "", items: [], next: "", busy: false, msg: "" };
  async function libLoad(more) {
    const box = modal && modal.querySelector(".room-lib"); if (!box) return;
    if (LIB.busy) return; LIB.busy = true; LIB.msg = "";
    if (!more) { LIB.items = []; LIB.next = ""; }
    paintLib();
    try {
      if (LIB.src === "mine") {
        const all = window.VRM ? await window.VRM.store.list() : [];
        LIB.items = all.filter(m => m.kind === "GLB" && (!LIB.q || m.name.toLowerCase().includes(LIB.q.toLowerCase())))
          .map(m => ({ key: "mine:" + m.id, name: m.name, thumb: m.thumb || "", site: "Mes modèles", meta: { name: m.name, thumb: "", author: (m.credit && m.credit.author) || "", license: (m.credit && m.credit.license) || "" } }));
        if (!LIB.items.length) LIB.msg = "Aucun objet à toi : importe un .glb dans Modèles 3D → Mes modèles (bouton Importer).";
      } else {
        const r = await (await fetch(`/models3d/search?source=${LIB.src}&q=${encodeURIComponent(LIB.q)}&cursor=${encodeURIComponent(more ? LIB.next : "")}&characters=false`)).json();
        const rows = (r.items || []).map(it => ({ key: it.source === "polyhaven" ? it.id : it.source + ":" + it.id, name: it.name, thumb: it.thumb || "", site: { polyhaven: "Poly Haven", khronos: "Khronos", polypizza: "Poly Pizza", sketchfab: "Sketchfab" }[it.source] || it.source,
          lic: it.license && it.license.label, meta: { name: it.name || "", thumb: it.thumb || "", url: it.source === "polypizza" ? it.url || "" : "", author: it.author || "", license: (it.license && it.license.label) || "" } }));
        LIB.items = LIB.items.concat(rows); LIB.next = r.next || "";
        if (r.needs_key && !rows.length) LIB.msg = "needs_key";
        else if (r.error && !rows.length) LIB.msg = r.error;
        else if (!LIB.items.length) LIB.msg = "Rien trouvé : essaie un mot en anglais (chair, lamp, sofa, plant, book…).";
      }
    } catch (_) { LIB.msg = "Bibliothèque injoignable (connexion ?)."; }
    LIB.busy = false; paintLib();
  }
  function paintLib() {
    const box = modal && modal.querySelector(".room-lib"); if (!box || box.hidden) return;
    const tabs = box.querySelector(".room-lib-tabs"), grid = box.querySelector(".room-lib-grid"), foot = box.querySelector(".room-lib-foot");
    tabs.innerHTML = "";
    ((CAT && CAT.sources) || [{ id: "polyhaven", name: "Poly Haven" }, { id: "khronos", name: "Khronos" }]).forEach(sx => {
      const t = el("button", "tg-chip" + (LIB.src === sx.id ? " on" : ""), sx.name); t.type = "button"; t.title = sx.desc || "";
      t.addEventListener("click", () => { LIB.src = sx.id; libLoad(); }); tabs.appendChild(t); });
    grid.innerHTML = "";
    LIB.items.forEach(it => {
      const c = el("button", "room-lib-card"); c.type = "button"; c.title = `${it.name} — ${it.site}${it.lic ? " · " + it.lic : ""}\nCliquer : le poser dans la chambre`;
      const th = el("span", "room-lib-th");
      if (it.thumb) { const im = el("img"); im.src = it.thumb; im.alt = ""; im.loading = "lazy"; im.decoding = "async"; im.onerror = () => { im.remove(); th.textContent = "◇"; }; th.appendChild(im); } else th.textContent = "◇";
      c.append(th, el("b", "", it.name), el("small", "", it.site + (it.lic ? " · " + it.lic : "")));
      c.addEventListener("click", async () => {
        c.disabled = true; c.classList.add("adding");
        const ok = await addExtra(it.key, it.name, it.meta);
        c.disabled = false; c.classList.remove("adding");
        if (ok) { toggleEdit(true); ED.sel = "x" + ((cfg.extras || []).length - 1); paintEdit(); }
      });
      grid.appendChild(c);
    });
    foot.innerHTML = "";
    if (LIB.busy) foot.appendChild(el("p", "hint", "Chargement…"));
    else if (LIB.msg === "needs_key") { const p = el("p", "hint", "Cette source demande une clé gratuite. "); const a = el("button", "btn-ghost-sm", "Ajouter la clé"); a.type = "button";
      a.addEventListener("click", () => window.Market && window.Market.open(LIB.src, { objects: true, query: "" })); p.appendChild(a); foot.appendChild(p); }
    else if (LIB.msg) foot.appendChild(el("p", "hint", LIB.msg));
    else if (LIB.next) { const m = el("button", "btn-ghost-sm", "Voir plus"); m.type = "button"; m.addEventListener("click", () => libLoad(true)); foot.appendChild(m); }
  }
  function toggleLib(on) {
    const box = modal && modal.querySelector(".room-lib"); if (!box) return;
    box.hidden = on == null ? !box.hidden : !on;
    modal.querySelector(".room-lib-toggle").classList.toggle("on", !box.hidden);
    if (!box.hidden) { if (!LIB.items.length) libLoad(); else paintLib(); box.querySelector("input").focus(); }
  }

  let modal = null, modalView = null, SIDE_TAB = "meubles";
  function open() {
    if (!modal) {
      modal = el("div", "arena room-modal"); modal.setAttribute("role", "dialog"); modal.setAttribute("aria-modal", "true"); modal.setAttribute("aria-label", "Chambre 3D");
      modal.innerHTML = `<div class="ar-box room-box"><header class="ar-head"><div><h2>Sa chambre</h2><p>Ton personnage y vit sa vie quand tu ne lui parles pas. Glisser : tourner · molette : zoom · « Disposer » : place chaque objet où tu veux.</p></div><button type="button" class="ar-x" aria-label="Fermer">×</button></header>
        <div class="room-layout"><div class="room-stage-wrap"><div class="room-stage"></div>
          <div class="room-tools"><button type="button" class="room-tool room-edit-toggle" aria-pressed="false"><span aria-hidden="true">✥</span><span>Disposer</span></button>
            <button type="button" class="room-tool room-lib-toggle"><span aria-hidden="true">＋</span><span>Objets</span></button></div>
          <div class="room-edit" hidden></div>
          <section class="room-lib" hidden aria-label="Bibliothèque d'objets 3D"><header><b>Bibliothèque d'objets</b><button type="button" class="ar-x room-lib-x" aria-label="Fermer la bibliothèque">×</button></header>
            <div class="room-lib-tabs"></div><input type="search" class="room-lib-q" placeholder="Chercher (chair, sofa, lamp, plant…)" aria-label="Chercher un objet">
            <div class="room-lib-grid"></div><div class="room-lib-foot"></div></section></div><aside class="room-side"></aside></div></div>`;
      document.body.appendChild(modal);
      ED.ui = modal.querySelector(".room-edit");
      modal.querySelector(".room-edit-toggle").addEventListener("click", () => toggleEdit());
      modal.querySelector(".room-lib-toggle").addEventListener("click", () => toggleLib());
      modal.querySelector(".room-lib-x").addEventListener("click", () => toggleLib(false));
      let qt = 0; modal.querySelector(".room-lib-q").addEventListener("input", (e) => { clearTimeout(qt); qt = setTimeout(() => { LIB.q = e.target.value.trim(); libLoad(); }, 380); });
      modal.querySelector(".ar-x").addEventListener("click", close);
      modal.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
    }
    modal.classList.add("visible");
    if (!modalView) modalView = mount(modal.querySelector(".room-stage"));
    side();
    loadCfg();
    reloadProps();
  }
  function close() { if (!modal) return; toggleEdit(false); modal.classList.remove("visible"); if (modalView) { modalView.stop(); modalView = null; } }
  async function loadCfg() { try { cfg = Object.assign(cfg, await (await fetch("/room/config")).json()); LAY = null; } catch (_) {} if (modal && modal.classList.contains("visible")) side(); }
  const reloadProps = () => loadProps().then(() => modal && modal.classList.contains("visible") && side());
  async function saveCfg(p) { try { cfg = Object.assign(cfg, await (await fetch("/room/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) })).json()); } catch (_) {} LAY = null; side(); }
  function side() {
    if (!modal) return;
    const b = modal.querySelector(".room-side"); b.innerHTML = "";
    // onglets : la vie du personnage · les meubles · le décor (murs, sol, lumière, qualité)
    const tabs = el("div", "room-tabs"); tabs.setAttribute("role", "tablist");
    [["vie", "🙂", "Sa vie"], ["meubles", "🛋", "Meubles"], ["decor", "🎨", "Décor"]].forEach(([id, ic, n]) => {
      const t = el("button", "room-tab" + (SIDE_TAB === id ? " on" : "")); t.type = "button"; t.setAttribute("role", "tab"); t.setAttribute("aria-selected", SIDE_TAB === id ? "true" : "false");
      t.append(el("span", "", ic), el("b", "", n)); t.addEventListener("click", () => { SIDE_TAB = id; side(); }); tabs.appendChild(t); });
    b.appendChild(tabs);
    const T = SIDE_TAB;
    if (T === "vie") {
    b.appendChild(el("small", "ie-lab", "Lui proposer une activité"));
    const g = el("div", "room-acts");
    Object.keys(ACT).forEach(k => { const x = el("button", "tg-chip" + (st.action === k ? " on" : ""), CHIP[k]); x.type = "button";
      x.addEventListener("click", () => { st.mode = "libre"; apply({ action: k, emotion: k === "danser" || k === "saluer" ? "joie" : "sourire", duree: 45, source: "toi" }); side(); }); g.appendChild(x); });
    b.appendChild(g);
    b.appendChild(el("small", "ie-lab", "Qui décide quand tu ne lui parles pas"));
    const br = el("div", "ie-chips");
    [["auto", "Un petit modèle IA"], ["regles", "Des règles simples (aucune IA)"]].forEach(([id, n]) => { const x = el("button", "tg-chip" + (cfg.brain === id ? " on" : ""), n); x.type = "button";
      x.addEventListener("click", () => saveCfg({ brain: id })); br.appendChild(x); });
    b.appendChild(br);
    if (cfg.brain === "auto") b.appendChild(el("p", "hint", cfg.active_model ? `Modèle utilisé : ${cfg.active_model} (le plus léger installé, pour ne pas gêner ta carte graphique).`
      : "Aucun petit modèle installé : ce sont les règles qui décident. Installe par exemple qwen3:1.7b ou gemma3:1b dans Modèles."));
    const opt = (key, label) => { const l = el("label", "dn-row"); const i = el("input"); i.type = "checkbox"; i.checked = !!cfg[key]; i.addEventListener("change", () => saveCfg({ [key]: i.checked })); l.append(i, el("span", "", label)); b.appendChild(l); };
    opt("on", "Elle vit sa vie toute seule (sinon elle reste où tu la mets)");
    opt("thoughts", "Afficher ses pensées dans une bulle");
    const rr = el("label", "ie-sl"); const r = el("input"); r.type = "range"; r.min = 0.3; r.max = 3; r.step = 0.1; r.value = cfg.every || 1;
    const o = el("output", "", "×" + (+r.value).toFixed(1)); r.addEventListener("input", () => o.textContent = "×" + (+r.value).toFixed(1)); r.addEventListener("change", () => saveCfg({ every: +r.value }));
    rr.append(el("span", "", "Rythme"), r, o); b.appendChild(rr);
    b.appendChild(el("p", "hint", "L'IA peut aussi agir ici quand tu lui demandes : « va faire une sieste », « danse ! »."));
    b.appendChild(el("p", "hint", "Clique sur un meuble : elle s'en sert (lit, bureau, fauteuil, étagère, plante). Clique sur le sol : elle y va."));
    }
    if (CAT && T === "meubles") {
      const tip = el("div", "room-tipbar");
      const go = el("button", "btn-sm", "✥ Disposer à la main"); go.type = "button"; go.addEventListener("click", () => toggleEdit(true));
      const lib = el("button", "btn-secondary btn-sm", "＋ Objets"); lib.type = "button"; lib.addEventListener("click", () => toggleLib(true));
      tip.append(go, lib); b.appendChild(tip);
      b.appendChild(el("small", "ie-lab", "Meubles — vrais modèles 3D des sites gratuits"));
      Object.entries(CAT.slots).forEach(([k, v]) => {
        const cur = v.options.find(o => o.slug === v.chosen) || v.options[0];
        const row = el("div", "room-slot");
        const th = el("div", "room-th"); if (cur.thumb) { const im = el("img"); im.src = cur.thumb; im.alt = ""; im.loading = "lazy"; im.onerror = () => im.remove(); im.decoding = "async"; th.appendChild(im); } else th.textContent = "∅";
        const tx = el("div", "room-tx"); tx.append(el("b", "", v.label), el("span", "", (cur.name || nice(cur.slug)) + (cur.site ? " · " + cur.site : "") + (cur.slug && !cur.cached ? " · ⇣" : "")));
        const acts = el("div", "room-xacts");
        const chg = el("button", "btn-ghost-sm", "Changer"); chg.type = "button";
        const plc = el("button", "btn-ghost-sm", "✥"); plc.type = "button"; plc.title = "Placer à la main (mode Disposer)";
        plc.addEventListener("click", () => { toggleEdit(true); ED.sel = k; paintEdit(); });
        const turn = el("button", "btn-ghost-sm", "↻"); turn.type = "button"; turn.title = "Tourner d'un quart de tour";
        turn.addEventListener("click", async () => { await saveCfg({ turn: Object.assign({}, cfg.turn || {}, { [k]: ((cfg.turn || {})[k] || 0) + 1 }) }); loadProps(); });
        acts.append(chg, plc, turn); row.append(th, tx, acts); b.appendChild(row);
        chg.addEventListener("click", () => {
          const open = row.nextElementSibling && row.nextElementSibling.classList.contains("room-pick");
          b.querySelectorAll(".room-pick").forEach(x => x.remove()); if (open) return;
          const grid = el("div", "room-pick");
          v.options.forEach(o => {
            const t = el("button", "room-opt" + (o.slug === v.chosen ? " on" : "")); t.type = "button"; t.title = (o.name || nice(o.slug)) + (o.site ? " — " + o.site : "");
            if (o.thumb) { const im = el("img"); im.src = o.thumb; im.alt = ""; im.loading = "lazy"; im.onerror = () => im.remove(); t.appendChild(im); } else t.appendChild(el("i", "", "∅"));
            t.appendChild(el("span", "", o.name || nice(o.slug)));
            t.addEventListener("click", () => setSlot(k, o.slug));
            grid.appendChild(t);
          });
          const more = el("button", "room-opt room-more"); more.type = "button"; more.append(el("i", "", "🔎"), el("span", "", "Plus de choix en ligne…"));
          more.addEventListener("click", () => window.Market && window.Market.open("polyhaven", { query: SLOT_QUERY[k] || "", pick: { slot: k, label: v.label } }));
          grid.appendChild(more);
          row.after(grid);
        });
      });
      b.appendChild(el("small", "ie-lab", "Objets ajoutés"));
      (CAT.extras || []).forEach((x, i) => {
        const row = el("div", "room-slot");
        const th = el("div", "room-th"); if (x.thumb) { const im = el("img"); im.src = x.thumb; im.alt = ""; im.loading = "lazy"; im.onerror = () => im.remove(); th.appendChild(im); } else th.textContent = "◇";
        const tx = el("div", "room-tx"); tx.append(el("b", "", x.name || nice(x.slug)), el("span", "", (x.site || "") + (x.cached ? "" : " · ⇣")));
        row.append(th, tx);
        const acts = el("span", "room-xacts");
        const mk = (t, title, fn) => { const bb = el("button", "btn-ghost-sm", t); bb.type = "button"; bb.title = title; bb.addEventListener("click", fn); acts.appendChild(bb); };
        const upd = async (f) => { const ex = (cfg.extras || []).map(e => Object.assign({}, e)); f(ex); await saveCfg({ extras: ex }); await loadProps(); side(); };
        mk("✥", "Placer à la main (mode Disposer)", () => { toggleEdit(true); ED.sel = "x" + i; paintEdit(); });
        mk("↻", "Tourner", () => upd(ex => { if (ex[i].yaw != null) ex[i].yaw += PI / 2; else ex[i].turn = (ex[i].turn || 0) + 1; }));
        mk("⇄", "Changer de place", () => upd(ex => { const f = FREE[(FREE.findIndex(q => Math.hypot(q[0] - ex[i].x, q[1] - ex[i].z) < 0.2) + 1) % FREE.length]; ex[i].x = f[0]; ex[i].z = f[1]; }));
        mk("✕", "Retirer", () => upd(ex => { ex.splice(i, 1); }));
        row.appendChild(acts); b.appendChild(row);
      });
      const more = el("button", "btn-secondary btn-sm", "＋ Ajouter des objets (bibliothèque avec images)"); more.type = "button";
      more.addEventListener("click", () => toggleLib(true)); b.appendChild(more);
      b.appendChild(el("p", "hint", "Meubles et objets : Poly Haven (CC0, sans compte), Khronos glTF (démos officielles, sans compte), Sketchfab et Poly Pizza (clé gratuite), et tes propres .glb — téléchargés une fois (⇣), puis gardés sur ce PC. Licence et auteur sur la page du site."));
    }
    if (CAT && T === "decor") {
      const chips = (label, list, get, set2) => { b.appendChild(el("small", "ie-lab", label)); const g = el("div", "ie-chips");
        list.forEach(([id, n, title]) => { const x = el("button", "tg-chip" + (get() === id ? " on" : ""), n); x.type = "button"; if (title) x.title = title; x.addEventListener("click", () => set2(id)); g.appendChild(x); }); b.appendChild(g); };
      const L = Object.assign({ mode: "auto", power: 1, warm: 0, lamp: "auto" }, cfg.light || {});
      const setL = (p2) => saveCfg({ light: Object.assign({}, L, p2) });
      chips("Qualité d'image", [["standard", "Standard", "Rapide, pour les petits PC"], ["haute", "Haute", "Éclairage réaliste, textures 2K"], ["uhd", "UHD 4K", "Rendu jusqu'à 4K et textures 4K : le plus beau (carte graphique conseillée)"]],
        () => cfg.quality || "haute", (id) => saveCfg({ quality: id }));
      chips("Moment de la journée", [["auto", "Selon l'heure"], ["jour", "Jour"], ["soir", "Coucher de soleil"], ["nuit", "Nuit"]], () => L.mode, (id) => setL({ mode: id }));
      chips("Lampe", [["auto", "Le soir"], ["on", "Allumée"], ["off", "Éteinte"]], () => L.lamp, (id) => setL({ lamp: id }));
      chips("Vue par la fenêtre", [["", "Selon l'heure"], ["aurore", "Aurore boréale"], ["espace", "Espace"], ["neon", "Ville néon"], ["pluie", "Pluie"], ["sakura", "Sakura"], ["ocean", "Océan"]],
        () => cfg.view || "", (id) => saveCfg({ view: id }));
      // Fond derrière la pièce : dégradé ou ta propre image (gardée dans ce navigateur)
      chips("Fond derrière la pièce", [["", "Aucun"], ["nuit", "Nuit étoilée"], ["aube", "Aube"], ["violet", "Violet"], ["image", "Mon image…"]],
        () => localStorage.getItem("roomBg") || "", (id) => {
          if (id === "image") { const fi = el("input"); fi.type = "file"; fi.accept = "image/*";
            fi.onchange = () => { const f = fi.files[0]; if (!f) return; if (f.size > 4e6) return toast("Image trop lourde (4 Mo maximum).", "error");
              const r = new FileReader(); r.onload = () => { try { localStorage.setItem("roomBgImg", r.result); localStorage.setItem("roomBg", "image"); paintBg(); side(); } catch (_) { toast("Image trop lourde pour être gardée.", "error"); } }; r.readAsDataURL(f); };
            fi.click(); return; }
          localStorage.setItem("roomBg", id); paintBg(); side(); });
      const slider = (name, min, max, step, val, fmt, fn) => { const w = el("label", "ie-sl"); const r = el("input"); r.type = "range"; r.min = min; r.max = max; r.step = step; r.value = val;
        const o = el("output", "", fmt(val)); r.addEventListener("input", () => { o.textContent = fmt(+r.value); cfg.light = Object.assign({}, L, fn(+r.value)); }); r.addEventListener("change", () => setL(fn(+r.value)));
        w.append(el("span", "", name), r, o); b.appendChild(w); };
      slider("Luminosité", 0.4, 1.8, 0.05, L.power, v => Math.round(v * 100) + " %", v => ({ power: v }));
      slider("Teinte", -1, 1, 0.05, L.warm, v => v > 0.1 ? "chaude" : v < -0.1 ? "froide" : "neutre", v => ({ warm: v }));
      const texRow = (label, list, key) => {
        b.appendChild(el("small", "ie-lab", label));
        const g = el("div", "room-texs");
        [{ slug: "", thumb: "" }].concat(list || []).forEach(t => {
          const x = el("button", "room-tex" + ((cfg[key] || "") === t.slug ? " on" : "")); x.type = "button"; x.title = t.slug ? nice(t.slug) : "Couleur unie";
          if (t.thumb) { const im = el("img"); im.src = t.thumb; im.alt = ""; im.loading = "lazy"; im.onerror = () => im.remove(); x.appendChild(im); } else x.textContent = "Uni";
          x.addEventListener("click", () => saveCfg({ [key]: t.slug })); g.appendChild(x);
        });
        b.appendChild(g);
      };
      texRow("Sol — vraies textures (Poly Haven)", CAT.floors, "floor_tex");
      texRow("Murs — vraies textures (Poly Haven)", CAT.wallsTex, "wall_tex");
      b.appendChild(el("small", "ie-lab", "Couleur des murs"));
      const wc = el("div", "room-sw");
      [["", "Lavande"], ["#3b3f52", "Ardoise"], ["#c9b8a6", "Lin"], ["#8aa39b", "Sauge"], ["#2a2d38", "Nuit"], ["#b46a5a", "Terracotta"], ["#d8d4cf", "Blanc cassé"], ["#5a4a6e", "Prune"]].forEach(([c, n]) => {
        const x = el("button", "room-swatch" + ((cfg.walls || "") === c ? " on" : "")); x.type = "button"; x.title = n; x.style.background = c || "#807896"; x.addEventListener("click", () => saveCfg({ walls: c })); wc.appendChild(x); });
      b.appendChild(wc);
      b.appendChild(el("small", "ie-lab", "Sol"));
      const fc = el("div", "room-sw");
      [["", "Chêne"], ["#a57c52", "Bois clair"], ["#3a2a22", "Noyer"], ["#7a7a80", "Béton"], ["#5b4636", "Parquet foncé"], ["#2c2c34", "Moquette sombre"]].forEach(([c, n]) => {
        const x = el("button", "room-swatch" + ((cfg.floor || "") === c ? " on" : "")); x.type = "button"; x.title = n; x.style.background = c || "#735037"; x.addEventListener("click", () => saveCfg({ floor: c })); fc.appendChild(x); });
      b.appendChild(fc);
      b.appendChild(el("p", "hint", "Textures : photos de vrais matériaux Poly Haven (CC0), en 2K (Haute) ou 4K (UHD), téléchargées une fois."));
    }
  }

  function paintBg() {
    const k = localStorage.getItem("roomBg") || "";
    const css = { nuit: "radial-gradient(ellipse at top, #1b2350, #05060f 70%)", aube: "linear-gradient(#f6b38a, #6b5aa8 70%, #1d1a3a)",
      violet: "radial-gradient(circle at 30% 20%, #6d4cff, #170f33 70%)", image: `center / cover no-repeat url("${localStorage.getItem("roomBgImg") || ""}")` }[k] || "";
    document.querySelectorAll(".room-host").forEach(h => { h.style.background = css; });
  }
  setInterval(paintBg, 3000);

  // places libres pour les objets ajoutés (d'abord celles qui ne cachent pas la vue)
  const FREE = [[-0.6, -2.35], [2.75, 0.2], [-2.6, 2.2], [-1.0, 2.4], [0.4, -0.6], [-0.5, 0.3], [1.9, 0.9], [0.9, 2.0], [2.6, 1.7], [2.2, 2.3]];
  const SLOT_QUERY = { lit: "bed", table_nuit: "nightstand", bureau: "desk", chaise: "chair", ordinateur: "computer", lampe: "lamp", pouf: "armchair",
    table_basse: "coffee table", etagere: "shelf", plante: "plant", deco: "frame", meuble: "cabinet" };
  async function setSlot(slot, key, meta) {
    const p = { items: Object.assign({}, cfg.items || {}, { [slot]: key }) };
    if (meta) p.meta = Object.assign({}, cfg.meta || {}, { [key]: meta });
    await saveCfg(p); await loadProps(); side();
    toast(`${(CAT && CAT.slots[slot] && CAT.slots[slot].label) || "Meuble"} changé dans sa chambre.`, "success");
  }
  async function addExtra(slug, name, meta, at) {
    try {
      await loadCfg();
      if (meta) cfg.meta = Object.assign({}, cfg.meta || {}, { [slug]: meta });
      const ex = (cfg.extras || []).map(e => Object.assign({}, e));
      if (ex.length >= 24) { toast("La chambre est pleine (24 objets ajoutés) : retires-en un dans « Sa chambre ».", "error"); return false; }
      const spot = FREE.find(f => !ex.some(u => Math.hypot(u.x - f[0], u.z - f[1]) < 0.3)) || FREE[ex.length % FREE.length];
      ex.push(at ? Object.assign({ slug, turn: 0 }, at) : { slug, x: spot[0], z: spot[1], turn: 0 });
      await saveCfg({ extras: ex, meta: cfg.meta || {} });
      toast(`${name || nice(slug)} ajouté dans sa chambre.`, "success");
      await loadProps();
      return true;
    } catch (_) { toast("Ajout impossible.", "error"); return false; }
  }
  window.Room = { open, close, mount, state: () => st, roomState, addExtra, setSlot, edit: toggleEdit, library: toggleLib, foot: () => FOOT, select: (k) => { ED.sel = k; paintEdit(); },
    hit: (cx, cy) => { const f = hitTest(document.querySelector(".room-modal .room-host canvas"), cx, cy); return f ? f.k : null; }, do: (action) => apply({ action, emotion: "sourire", duree: 40, source: "toi" }), config: () => cfg, reload: loadCfg };
  if (!EMBED) {
    loadCfg();
    window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([{ group: "Personnage", icon: "🏠", label: "Ouvrir sa chambre 3D", run: open }]);
  }
})();
