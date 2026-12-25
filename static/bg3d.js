// ===================================================================================
// Fonds animés (canvas 2D, sans bibliothèque). Les couleurs suivent le thème (--fx-a, --fx-b, --fx-c).
// Économe : pause quand la fenêtre est cachée, cadence limitée par fond, nuages calculés en basse
// résolution puis agrandis, lueurs pré-dessinées. Image fixe si Windows demande moins d'animations.
// ===================================================================================
(() => {
  const MODES = ["constellation", "nebuleuse", "galaxie", "hyperespace", "boreale", "ondes", "particules",
                 "grille", "vagues", "tunnel", "cubes", "sphere", "pluie", "terrain", "bokeh", "flux", "adn", "etoiles",
                 "lave", "neige", "circuit", "orbites", "feux", "vortex", "lucioles", "anneau", "dunes", "cristaux", "aurore",
                 "vitre", "meduses", "sakura", "voielactee", "eclairs", "synthsun", "fumee", "bulles", "ville", "poussiere", "glitch",
                 "spirale", "plancton", "ruban", "matrice", "horloge", "aucun"];
  const get = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const canvas = document.createElement("canvas");
  canvas.className = "bg-canvas";
  canvas.setAttribute("aria-hidden", "true");
  const fxLayer = document.querySelector(".bg-fx");  // les lueurs restent derrière, les points devant
  if (fxLayer) fxLayer.after(canvas); else document.body.prepend(canvas);
  const ctx = canvas.getContext("2d");
  // Tampon basse résolution pour les nuages (nébuleuse, aurore boréale)
  const low = document.createElement("canvas");
  const lctx = low.getContext("2d");
  let W = 0, H = 0, DPR = 1, mode = get("bgMode") || "constellation", raf = 0, t0 = performance.now(), last = 0;
  let mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  let colors = { a: [143, 125, 255], b: [31, 182, 255], c: [192, 76, 255], text: [240, 240, 244], light: false };
  const sprites = {};

  function parseColor(str) {
    const probe = document.createElement("span");
    probe.style.color = str;
    document.body.appendChild(probe);
    const m = getComputedStyle(probe).color.match(/\d+(\.\d+)?/g) || [128, 128, 128];
    probe.remove();
    return m.slice(0, 3).map(Number);
  }
  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    const v = (k, d) => cs.getPropertyValue(k).trim() || cs.getPropertyValue(d).trim();
    colors = {
      a: parseColor(v("--fx-a", "--accent")), b: parseColor(v("--fx-b", "--info")), c: parseColor(v("--fx-c", "--accent-soft")),
      text: parseColor(cs.getPropertyValue("--text").trim()),
      light: document.documentElement.getAttribute("data-tone") === "light",
    };
    for (const k in sprites) delete sprites[k];
  }
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const mix = (c1, c2, k) => c1.map((v, i) => Math.round(v + (c2[i] - v) * k));
  const tri = (k) => k < 0.5 ? mix(colors.a, colors.b, k * 2) : mix(colors.b, colors.c, (k - 0.5) * 2);
  // Lueur ronde pré-dessinée (bien plus rapide qu'un shadowBlur)
  function sprite(key, color, size = 64) {
    if (sprites[key]) return sprites[key];
    const s = document.createElement("canvas");
    s.width = s.height = size;
    const g = s.getContext("2d");
    const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gr.addColorStop(0, rgba(color, 1)); gr.addColorStop(0.25, rgba(color, 0.55)); gr.addColorStop(1, rgba(color, 0));
    g.fillStyle = gr; g.fillRect(0, 0, size, size);
    return (sprites[key] = s);
  }

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 1.75);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = W * DPR; canvas.height = H * DPR;
    canvas.style.width = W + "px"; canvas.style.height = H + "px";
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    low.width = Math.max(32, Math.round(W / 7)); low.height = Math.max(24, Math.round(H / 7));
    build();
  }

  // ---------- Constellation : un nuage de points en 3D qui tourne lentement ----------
  let pts = [], stars = [], warp = [], galaxy = [], motes = [];
  function build() {
    const n = Math.round(Math.min(220, (W * H) / 9000));
    pts = Array.from({ length: n }, () => {
      const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = 0.55 + Math.random() * 0.45;
      const s = Math.sqrt(1 - u * u);
      return { x: s * Math.cos(th) * r, y: u * r, z: s * Math.sin(th) * r, k: Math.random() };
    });
    stars = Array.from({ length: Math.round(Math.min(260, (W * H) / 7000)) }, () => ({
      x: Math.random(), y: Math.random(), r: Math.random() * 1.1 + 0.2, p: Math.random() * 6.28, s: 0.5 + Math.random() * 1.5 }));
    warp = Array.from({ length: 420 }, () => newWarp(true));
    galaxy = [];
    const arms = 3;
    for (let i = 0; i < 2200; i++) {
      const arm = i % arms, d = Math.pow(Math.random(), 0.6);
      const ang = d * 9.5 + arm * (Math.PI * 2 / arms) + (Math.random() - 0.5) * (0.55 - d * 0.3);
      const spread = (Math.random() - 0.5) * 0.09 * (1.2 - d);
      galaxy.push({ r: d + spread, a: ang, y: (Math.random() - 0.5) * 0.05 * (1 - d), k: d, s: Math.random() });
    }
    motes = Array.from({ length: Math.round(Math.min(170, (W * H) / 10000)) }, () => newMote(true));
  }
  function constellation(t) {
    const R = Math.max(W, H) * 0.62, cx = W * 0.58, cy = H * 0.46, fov = 1.9;
    const ay = t * 0.00006 + mouse.x * 0.35, ax = 0.35 + mouse.y * 0.25;
    const cyA = Math.cos(ay), syA = Math.sin(ay), cxA = Math.cos(ax), sxA = Math.sin(ax);
    const proj = pts.map(p => {
      let x = p.x * cyA - p.z * syA, z = p.x * syA + p.z * cyA, y = p.y * cxA - z * sxA;
      z = p.y * sxA + z * cxA;
      const d = fov / (fov + z + 1.2);
      return { x: cx + x * R * d, y: cy + y * R * d, z, d, k: p.k };
    });
    const maxD = Math.min(W, H) * 0.12;
    ctx.lineWidth = 1;
    for (let i = 0; i < proj.length; i++) {
      const p = proj[i];
      for (let j = i + 1; j < proj.length; j++) {
        const q = proj[j], dx = p.x - q.x, dy = p.y - q.y, dist = dx * dx + dy * dy;
        if (dist < maxD * maxD) {
          const a = (1 - Math.sqrt(dist) / maxD) * 0.16 * Math.min(p.d, q.d);
          ctx.strokeStyle = rgba(mix(colors.a, colors.b, (p.k + q.k) / 2), colors.light ? a * 1.2 : a);
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
        }
      }
    }
    for (const p of proj) {
      const r = 0.6 + p.d * 1.6, glow = 0.25 + 0.6 * p.d;
      ctx.fillStyle = rgba(mix(colors.a, colors.b, p.k), glow);
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
    }
  }

  function twinkle(t, alpha = 1) {
    for (const s of stars) {
      const a = (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 0.0012 * s.s + s.p))) * alpha * (colors.light ? 0.5 : 0.8);
      ctx.fillStyle = colors.light ? rgba(mix(colors.a, colors.text, 0.3), a) : `rgba(255,255,255,${a})`;
      ctx.fillRect(s.x * W + mouse.x * 8 * s.r, s.y * H + mouse.y * 8 * s.r, s.r, s.r);
    }
  }
  function blitLow(alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(low, 0, 0, W, H);
    ctx.restore();
  }

  // ---------- Nébuleuse : nuages de couleur qui se mélangent lentement ----------
  function nebuleuse(t) {
    const w = low.width, h = low.height, s = t * 0.00005;
    lctx.globalCompositeOperation = "source-over";
    lctx.clearRect(0, 0, w, h);
    lctx.globalCompositeOperation = "lighter";
    const blobs = [
      [colors.a, 0.30, 0.35, 0.55, 0.9, 1.3], [colors.b, 0.72, 0.60, 0.50, 1.4, 0.8], [colors.c, 0.55, 0.25, 0.42, 0.7, 1.7],
      [colors.a, 0.85, 0.20, 0.35, 1.9, 1.1], [colors.b, 0.15, 0.80, 0.40, 1.2, 1.6], [colors.c, 0.45, 0.75, 0.38, 1.6, 0.6],
    ];
    blobs.forEach(([c, bx, by, br, fx, fy], i) => {
      const x = (bx + Math.sin(s * fx + i * 1.7) * 0.14 + mouse.x * 0.04) * w;
      const y = (by + Math.cos(s * fy + i * 2.3) * 0.12 + mouse.y * 0.04) * h;
      const r = br * Math.max(w, h) * (0.85 + 0.15 * Math.sin(s * 2 + i));
      const g = lctx.createRadialGradient(x, y, 0, x, y, r);
      const k = colors.light ? 0.28 : 0.42;
      g.addColorStop(0, rgba(c, k)); g.addColorStop(0.45, rgba(c, k * 0.38)); g.addColorStop(1, rgba(c, 0));
      lctx.fillStyle = g;
      lctx.fillRect(0, 0, w, h);
    });
    blitLow(colors.light ? 0.7 : 0.95);
    twinkle(t);
  }

  // ---------- Galaxie : une spirale de milliers d'étoiles qui tourne ----------
  function galaxie(t) {
    const cx = W * 0.62 + mouse.x * 30, cy = H * 0.5 + mouse.y * 20, R = Math.min(W, H) * 0.62;
    const rot = t * 0.000045, tilt = 0.42 + mouse.y * 0.12;
    const core = sprite("core", mix(colors.c, [255, 255, 255], 0.5), 128);
    ctx.globalCompositeOperation = colors.light ? "source-over" : "lighter";
    ctx.globalAlpha = colors.light ? 0.35 : 0.55;
    ctx.drawImage(core, cx - R * 0.35, cy - R * 0.35 * tilt * 1.4, R * 0.7, R * 0.7 * tilt * 1.4);
    ctx.globalAlpha = 1;
    for (const p of galaxy) {
      const a = p.a + rot * (1.6 - p.k);
      const x = Math.cos(a) * p.r * R, z = Math.sin(a) * p.r * R;
      const px = cx + x, py = cy + z * tilt + p.y * R;
      const c = p.k < 0.18 ? mix(colors.c, [255, 255, 255], 0.55) : tri(Math.min(1, p.k));
      const alpha = (0.25 + 0.6 * (1 - p.k)) * (0.6 + 0.4 * Math.sin(t * 0.001 + p.s * 9));
      ctx.fillStyle = rgba(c, colors.light ? alpha * 0.7 : alpha);
      const sz = p.s > 0.97 ? 2 : 1.1;
      ctx.fillRect(px, py, sz, sz);
    }
    ctx.globalCompositeOperation = "source-over";
    twinkle(t, 0.5);
  }

  // ---------- Hyperespace : étoiles qui filent vers toi ----------
  function newWarp(any) {
    return { x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.5) * 2, z: any ? Math.random() * 1 + 0.05 : 1, k: Math.random() };
  }
  function hyperespace(t, dt) {
    const cx = W / 2 + mouse.x * 80, cy = H / 2 + mouse.y * 60, f = Math.max(W, H) * 0.5;
    const speed = 0.00022 * dt;
    ctx.lineCap = "round";
    for (let i = 0; i < warp.length; i++) {
      const s = warp[i];
      const z0 = s.z;
      s.z -= speed * (0.6 + s.k * 0.8);
      if (s.z <= 0.02) { warp[i] = newWarp(false); continue; }
      const x0 = cx + (s.x / z0) * f * 0.25, y0 = cy + (s.y / z0) * f * 0.25;
      const x1 = cx + (s.x / s.z) * f * 0.25, y1 = cy + (s.y / s.z) * f * 0.25;
      if (x1 < -50 || x1 > W + 50 || y1 < -50 || y1 > H + 50) { warp[i] = newWarp(false); continue; }
      const near = 1 - s.z;
      const c = s.k > 0.75 ? [255, 255, 255] : tri(s.k / 0.75);
      ctx.strokeStyle = rgba(c, (colors.light ? 0.25 : 0.08) + near * 0.5);
      ctx.lineWidth = 0.4 + near * 1.6;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 + (x1 - x0) * 2.5, y1 + (y1 - y0) * 2.5); ctx.stroke();
    }
  }

  // ---------- Aurore boréale : rideaux de lumière qui ondulent ----------
  function boreale(t) {
    const w = low.width, h = low.height, s = t * 0.00022;
    lctx.globalCompositeOperation = "source-over";
    lctx.clearRect(0, 0, w, h);
    lctx.globalCompositeOperation = "lighter";
    const bands = [[colors.a, 0.30, 0.0], [colors.b, 0.38, 2.1], [colors.c, 0.24, 4.2]];
    for (const [c, base, ph] of bands) {
      for (let x = 0; x < w; x++) {
        const u = x / w;
        const top = (base + Math.sin(u * 5 + s + ph) * 0.07 + Math.sin(u * 13 - s * 1.7 + ph) * 0.03 + mouse.y * 0.03) * h;
        const len = (0.22 + 0.12 * Math.sin(u * 7 + s * 1.3 + ph)) * h;
        const inten = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(u * 9 - s * 2 + ph), 2);
        const g = lctx.createLinearGradient(0, top, 0, top + len);
        const k = (colors.light ? 0.22 : 0.4) * inten;
        g.addColorStop(0, rgba(c, 0)); g.addColorStop(0.25, rgba(c, k)); g.addColorStop(1, rgba(c, 0));
        lctx.fillStyle = g;
        lctx.fillRect(x, top, 1.4, len);
      }
    }
    blitLow(1);
    twinkle(t, 0.7);
  }

  // ---------- Ondes : rubans de soie lumineux ----------
  function ondes(t) {
    const s = t * 0.00035;
    ctx.globalCompositeOperation = colors.light ? "source-over" : "lighter";
    ctx.lineWidth = 1;
    const ribbons = 5, lines = 16, steps = Math.max(40, Math.round(W / 24));
    for (let r = 0; r < ribbons; r++) {
      const c1 = tri(r / (ribbons - 1));
      const yBase = H * (0.25 + r * 0.13) + mouse.y * 30;
      const amp = H * (0.07 + 0.03 * Math.sin(s + r));
      for (let l = 0; l < lines; l++) {
        const off = l / lines;
        ctx.strokeStyle = rgba(mix(c1, tri(((r + 1) % ribbons) / (ribbons - 1)), off), (colors.light ? 0.08 : 0.07) * (1 - Math.abs(off - 0.5)));
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const x = (i / steps) * W;
          const u = i / steps;
          const y = yBase + Math.sin(u * 3.2 + s * 1.3 + r * 1.1 + off * 0.9) * amp
                  + Math.sin(u * 7.1 - s * 0.8 + r) * amp * 0.35 + off * 26 + mouse.x * 20 * u;
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = "source-over";
  }

  // ---------- Particules : lucioles lumineuses qui montent ----------
  function newMote(any) {
    return { x: Math.random(), y: any ? Math.random() : 1.05, r: 4 + Math.random() * 16, v: 0.00002 + Math.random() * 0.00006,
             p: Math.random() * 6.28, k: Math.random(), f: 0.4 + Math.random() * 0.6 };
  }
  function particules(t, dt) {
    ctx.globalCompositeOperation = colors.light ? "source-over" : "lighter";
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      m.y -= m.v * dt;
      if (m.y < -0.05) { motes[i] = newMote(false); continue; }
      const x = (m.x + Math.sin(t * 0.0004 * m.f + m.p) * 0.02) * W + mouse.x * 25 * m.f;
      const y = m.y * H + mouse.y * 25 * m.f;
      const key = "m" + Math.round(m.k * 7);
      const spr = sprite(key, tri(Math.round(m.k * 7) / 7), 48);
      const fl = 0.45 + 0.55 * Math.sin(t * 0.002 * m.f + m.p);
      ctx.globalAlpha = (colors.light ? 0.35 : 0.55) * fl * Math.min(1, (1.05 - m.y) * 4);
      ctx.drawImage(spr, x - m.r, y - m.r, m.r * 2, m.r * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  // ---------- Grille rétro : soleil couchant et sol qui défile ----------
  function grille(t) {
    const hz = H * 0.58 + mouse.y * 12, cx = W / 2 + mouse.x * 30;
    // Soleil rayé
    const R = Math.min(W, H) * 0.2, sy = hz - R * 0.55;
    const g = ctx.createLinearGradient(0, sy - R, 0, sy + R);
    g.addColorStop(0, rgba(colors.c, colors.light ? 0.25 : 0.38)); g.addColorStop(1, rgba(colors.a, colors.light ? 0.25 : 0.42));
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, hz); ctx.clip();
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, sy, R, 0, Math.PI * 2); ctx.fill();
    ctx.globalCompositeOperation = "destination-out";
    for (let i = 0; i < 7; i++) {
      const yy = sy + R * 0.1 + i * i * R * 0.022 + i * R * 0.06, hh = 2 + i * 1.6;
      ctx.fillRect(cx - R, yy, R * 2, hh);
    }
    ctx.restore();
    const halo = sprite("sun", colors.a, 128);
    ctx.globalAlpha = colors.light ? 0.15 : 0.25;
    ctx.drawImage(halo, cx - R * 2.2, sy - R * 2.2, R * 4.4, R * 4.4);
    ctx.globalAlpha = 1;
    // Sol en perspective
    const speed = (t * 0.00025) % 1;
    ctx.lineWidth = 1;
    for (let i = 0; i < 18; i++) {
      const z = (i + 1 - speed) / 18, y = hz + (H - hz) * Math.pow(z, 2.2);
      ctx.strokeStyle = rgba(colors.b, (colors.light ? 0.3 : 0.55) * z);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    for (let i = -20; i <= 20; i++) {
      const xb = cx + i * (W / 9);
      ctx.strokeStyle = rgba(colors.b, (colors.light ? 0.22 : 0.4) * (1 - Math.abs(i) / 22));
      ctx.beginPath(); ctx.moveTo(cx + i * 6, hz); ctx.lineTo(xb, H); ctx.stroke();
    }
    ctx.strokeStyle = rgba(colors.c, colors.light ? 0.5 : 0.9);
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, hz); ctx.lineTo(W, hz); ctx.stroke();
    twinkle(t, 0.5);
  }

  // ---------- Vagues : une grille de points qui ondule, vue en perspective ----------
  function vagues(t) {
    const cols = 64, rows = 30, horizon = H * 0.42, fov = 300, spacing = 34;
    const s = t * 0.0009;
    for (let r = rows; r >= 1; r--) {
      const z = r * spacing * 0.9 + 60;
      for (let c = 0; c < cols; c++) {
        const x = (c - cols / 2) * spacing + mouse.x * 80;
        const y = Math.sin(c * 0.22 + s) * 22 + Math.cos(r * 0.31 + s * 1.3) * 26 + Math.sin((c + r) * 0.12 + s * 0.7) * 14;
        const k = fov / z;
        const px = W / 2 + x * k, py = horizon + (140 - y + mouse.y * 40) * k;
        if (px < -10 || px > W + 10 || py > H + 10) continue;
        const depth = 1 - r / rows;
        ctx.fillStyle = rgba(mix(colors.b, colors.a, depth), (0.08 + depth * 0.6) * (colors.light ? 0.8 : 1));
        const size = 0.5 + depth * 2.2;
        ctx.fillRect(px - size / 2, py - size / 2, size, size);
      }
    }
  }

  // ---------- Tunnel : des anneaux qui viennent vers toi ----------
  function tunnel(t) {
    const rings = 22, cx = W / 2 + mouse.x * 60, cy = H / 2 + mouse.y * 40, s = (t * 0.00012) % 1;
    for (let i = rings; i >= 0; i--) {
      const z = ((i + 1 - s * 1) / rings);
      const r = Math.max(W, H) * 0.06 / (z * z + 0.02);
      if (r > Math.max(W, H) * 1.4) continue;
      const a = Math.min(0.35, (1 - z) * 0.45);
      ctx.strokeStyle = rgba(mix(colors.a, colors.b, z), a);
      ctx.lineWidth = 1 + (1 - z) * 1.5;
      const sides = 6, rot = t * 0.00008 + i * 0.12;
      ctx.beginPath();
      for (let k = 0; k <= sides; k++) {
        const ang = rot + (k / sides) * Math.PI * 2;
        const x = cx + Math.cos(ang) * r, y = cy + Math.sin(ang) * r * 0.72;
        k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
  }


  // ======================= Nouveaux fonds (2026.12.11) =======================
  // Projection 3D commune : rotation Y puis X, perspective
  function proj3(x, y, z, ry, rx, f, cx, cy) {
    const cY = Math.cos(ry), sY = Math.sin(ry), cX = Math.cos(rx), sX = Math.sin(rx);
    const x1 = x * cY - z * sY, z1 = x * sY + z * cY;
    const y2 = y * cX - z1 * sX, z2 = y * sX + z1 * cX;
    const k = f / (f + z2);
    return [cx + x1 * k, cy + y2 * k, z2, k];
  }

  // ---------- Cubes 3D : des cubes en fil de fer qui flottent et tournent ----------
  let cubes = null;
  const CUBE_V = [[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]];
  const CUBE_E = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
  function cubes3d(t) {
    if (!cubes || cubes.w !== W) {
      cubes = { w: W, list: Array.from({ length: 14 }, (_, i) => ({
        x: Math.random(), y: Math.random(), s: 18 + Math.random() * 46, rx: Math.random() * 6, ry: Math.random() * 6,
        vx: (Math.random() - 0.5) * 0.6, vy: (Math.random() - 0.5) * 0.6, drift: (Math.random() - 0.5) * 0.000012, k: i / 14 })) };
    }
    ctx.lineJoin = "round";
    for (const c of cubes.list) {
      const ry = c.ry + t * 0.00035 * c.vx + mouse.x * 0.6, rx = c.rx + t * 0.00035 * c.vy + mouse.y * 0.6;
      const cx = ((c.x + t * c.drift) % 1 + 1) % 1 * W, cy = c.y * H + Math.sin(t * 0.0004 + c.k * 9) * 18;
      const P = CUBE_V.map(([x, y, z]) => proj3(x * c.s, y * c.s, z * c.s, ry, rx, 380, cx, cy));
      const col = tri(c.k);
      ctx.strokeStyle = rgba(col, colors.light ? 0.35 : 0.55);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (const [a, b] of CUBE_E) { ctx.moveTo(P[a][0], P[a][1]); ctx.lineTo(P[b][0], P[b][1]); }
      ctx.stroke();
      ctx.fillStyle = rgba(col, colors.light ? 0.5 : 0.9);
      for (const p of P) ctx.fillRect(p[0] - 1.2, p[1] - 1.2, 2.4, 2.4);
    }
  }

  // ---------- Sphère : un globe de points qui tourne, effet holographique ----------
  let sphereP = null;
  function sphere(t) {
    if (!sphereP) {
      const n = 900, g = Math.PI * (3 - Math.sqrt(5));
      sphereP = Array.from({ length: n }, (_, i) => {
        const y = 1 - (i / (n - 1)) * 2, r = Math.sqrt(1 - y * y), th = g * i;
        return [Math.cos(th) * r, y, Math.sin(th) * r];
      });
    }
    const R = Math.min(W, H) * 0.32, cx = W * 0.5 + mouse.x * 40, cy = H * 0.5 + mouse.y * 30;
    const ry = t * 0.00018 + mouse.x * 0.8, rx = 0.35 + mouse.y * 0.5;
    const halo = sprite("sph", colors.a, 128);
    ctx.globalAlpha = colors.light ? 0.12 : 0.22;
    ctx.drawImage(halo, cx - R * 1.6, cy - R * 1.6, R * 3.2, R * 3.2);
    ctx.globalAlpha = 1;
    for (const [x, y, z] of sphereP) {
      const wob = 1 + 0.04 * Math.sin(y * 8 + t * 0.002);
      const [px, py, pz, k] = proj3(x * R * wob, y * R * wob, z * R * wob, ry, rx, R * 3, cx, cy);
      const front = 0.5 - pz / (2 * R);
      ctx.fillStyle = rgba(mix(colors.b, colors.a, front), (0.12 + front * 0.75) * (colors.light ? 0.7 : 1));
      const s = 0.6 + front * 1.8 * k;
      ctx.fillRect(px - s / 2, py - s / 2, s, s);
    }
    // anneau orbital
    ctx.strokeStyle = rgba(colors.c, colors.light ? 0.25 : 0.4);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      const [px, py] = proj3(Math.cos(a) * R * 1.45, 0, Math.sin(a) * R * 1.45, ry * 0.6, rx + 0.5, R * 3, cx, cy);
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.stroke();
  }

  // ---------- Pluie numérique : des colonnes de caractères qui tombent ----------
  let rain = null;
  const GLYPHS = "アイウエオカキクケコサシスセソタチツテト0123456789ABCDEF<>/{}=+*";
  function pluie(t, dt) {
    const fs = 16;
    if (!rain || rain.w !== W) {
      const cols = Math.ceil(W / fs);
      rain = { w: W, drops: Array.from({ length: cols }, () => ({ y: Math.random() * H, v: 0.04 + Math.random() * 0.09, len: 8 + Math.random() * 18 })) };
    }
    ctx.font = `${fs - 2}px "Cascadia Code", Consolas, monospace`;
    ctx.textBaseline = "top";
    rain.drops.forEach((d, i) => {
      d.y += d.v * dt;
      if (d.y - d.len * fs > H) { d.y = -Math.random() * 200; d.v = 0.04 + Math.random() * 0.09; }
      for (let j = 0; j < d.len; j++) {
        const y = d.y - j * fs;
        if (y < -fs || y > H) continue;
        const head = j === 0;
        const a = head ? 0.8 : (1 - j / d.len) * 0.4;
        ctx.fillStyle = head ? (colors.light ? rgba(colors.a, 0.9) : "rgba(235,255,245,.95)") : rgba(j % 3 ? colors.a : colors.b, a * (colors.light ? 0.7 : 1));
        const ch = GLYPHS[(i * 7 + j * 13 + Math.floor(t / 140 + i)) % GLYPHS.length];
        ctx.fillText(ch, i * fs, y);
      }
    });
  }

  // ---------- Terrain : des montagnes en fil de fer survolées (relief 3D) ----------
  function terrain(t) {
    const cols = 46, rows = 34, hz = H * 0.38, f = 420, cell = 46, speed = t * 0.05;
    const off = speed % cell, base = Math.floor(speed / cell);
    const hgt = (c, r) => {
      const x = c * 0.23, z = (r + base) * 0.23;
      const v = Math.sin(x * 1.3 + z * 0.4) * 0.5 + Math.sin(x * 0.5 - z * 0.9) * 0.8 + Math.cos(z * 0.33 + x * 0.21) * 0.6;
      const valley = Math.min(1, Math.abs(c - cols / 2) / 9);
      return v * 60 * valley + valley * valley * 70;
    };
    const P = [];
    for (let r = 0; r < rows; r++) {
      const z = (rows - r) * cell - off + 20, row = [];
      for (let c = 0; c < cols; c++) {
        const x = (c - cols / 2) * cell + mouse.x * 120, y = 150 - hgt(c, rows - r) + mouse.y * 40;
        const k = f / z;
        row.push([W / 2 + x * k, hz + y * k, 1 - z / (rows * cell)]);
      }
      P.push(row);
    }
    ctx.lineWidth = 1;
    for (let r = 0; r < rows; r++) {
      const d = P[r][0][2];
      ctx.strokeStyle = rgba(mix(colors.c, colors.b, d), (colors.light ? 0.25 : 0.12) + d * (colors.light ? 0.35 : 0.55));
      ctx.beginPath();
      P[r].forEach((p, c) => c ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
      ctx.stroke();
      if (r) {
        ctx.beginPath();
        for (let c = 0; c < cols; c += 1) { ctx.moveTo(P[r - 1][c][0], P[r - 1][c][1]); ctx.lineTo(P[r][c][0], P[r][c][1]); }
        ctx.stroke();
      }
    }
    twinkle(t, 0.45);
  }

  // ---------- Bokeh : des disques flous qui dérivent, très doux ----------
  let bokehL = null;
  function bokeh(t) {
    if (!bokehL || bokehL.w !== W) {
      bokehL = { w: W, list: Array.from({ length: 26 }, () => ({ x: Math.random(), y: Math.random(), r: 30 + Math.random() * 110,
        k: Math.random(), sp: 0.3 + Math.random(), ph: Math.random() * 6.28, z: 0.3 + Math.random() * 0.7 })) };
    }
    for (const b of bokehL.list) {
      const x = (b.x + Math.sin(t * 0.00005 * b.sp + b.ph) * 0.06) * W + mouse.x * 50 * b.z;
      const y = ((b.y - t * 0.000012 * b.sp) % 1 + 1) % 1 * (H + 2 * b.r) - b.r + mouse.y * 40 * b.z;
      const g = ctx.createRadialGradient(x, y, 0, x, y, b.r);
      const col = tri(b.k), a = (colors.light ? 0.16 : 0.3) * (0.6 + 0.4 * Math.sin(t * 0.0008 * b.sp + b.ph));
      g.addColorStop(0, rgba(col, a)); g.addColorStop(0.7, rgba(col, a * 0.6)); g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, b.r, 0, Math.PI * 2); ctx.fill();
    }
  }

  // ---------- Flux : des traits qui suivent un courant invisible ----------
  let flowP = null;
  function flux(t, dt) {
    if (!flowP || flowP.w !== W) flowP = { w: W, list: Array.from({ length: 360 }, () => ({ x: Math.random() * W, y: Math.random() * H, age: Math.random() * 200, k: Math.random() })) };
    const s = t * 0.00006;
    ctx.lineWidth = 1.1;
    for (const p of flowP.list) {
      const a = Math.sin(p.x * 0.0032 + s) * 2.2 + Math.cos(p.y * 0.0041 - s * 1.3) * 2.2 + mouse.x;
      const nx = p.x + Math.cos(a) * dt * 0.09, ny = p.y + Math.sin(a) * dt * 0.09;
      const life = Math.min(1, p.age / 40) * Math.min(1, (260 - p.age) / 40);
      ctx.strokeStyle = rgba(tri(p.k), Math.max(0, life) * (colors.light ? 0.4 : 0.6));
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(nx + (nx - p.x) * 5, ny + (ny - p.y) * 5); ctx.stroke();
      p.x = nx; p.y = ny; p.age += dt * 0.06;
      if (p.age > 260 || p.x < -20 || p.x > W + 20 || p.y < -20 || p.y > H + 20) { p.x = Math.random() * W; p.y = Math.random() * H; p.age = 0; }
    }
  }

  // ---------- ADN : une double hélice 3D qui tourne ----------
  function adn(t) {
    const n = 46, cx = W * 0.5 + mouse.x * 40, R = Math.min(W, H) * 0.13, ry = t * 0.0006 + mouse.x;
    const top = -H * 0.1, step = (H * 1.2) / n;
    const pts = [];
    for (let i = 0; i < n; i++) {
      const y = top + i * step - H / 2 + ((t * 0.02) % step);
      const a = i * 0.32;
      const A = proj3(Math.cos(a) * R, y, Math.sin(a) * R, ry, 0.15 + mouse.y * 0.3, 900, cx, H / 2);
      const B = proj3(Math.cos(a + Math.PI) * R, y, Math.sin(a + Math.PI) * R, ry, 0.15 + mouse.y * 0.3, 900, cx, H / 2);
      pts.push([A, B, i]);
    }
    for (const [A, B, i] of pts) {
      ctx.strokeStyle = rgba(tri(i / n), colors.light ? 0.2 : 0.28);
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke();
      for (const [P, col] of [[A, colors.a], [B, colors.b]]) {
        const front = 0.5 - P[2] / (2 * R);
        ctx.fillStyle = rgba(col, (0.25 + front * 0.7) * (colors.light ? 0.75 : 1));
        const s = 2 + front * 4;
        ctx.beginPath(); ctx.arc(P[0], P[1], s, 0, Math.PI * 2); ctx.fill();
      }
    }
    twinkle(t, 0.35);
  }

  // ---------- Étoiles calmes : un ciel noir avec quelques étoiles qui scintillent (le plus sobre) ----------
  function etoiles(t) { twinkle(t, 0.7); }


  // ======================= Fonds 2026.12.12 =======================
  // ---------- Lampe à lave : de grosses gouttes qui fusionnent ----------
  function lave(t) {
    const w = low.width, h = low.height;
    lctx.clearRect(0, 0, w, h);
    lctx.filter = "blur(" + Math.round(Math.min(w, h) * 0.05) + "px)";
    const blobs = 7, s = t * 0.00018;
    for (let i = 0; i < blobs; i++) {
      const k = i / blobs;
      const x = (0.5 + 0.36 * Math.sin(s * (0.7 + k) + i * 2.1)) * w;
      const y = (0.5 + 0.42 * Math.sin(s * (0.5 + k * 0.6) + i * 1.3 + Math.cos(s * 0.3 + i))) * h;
      const r = Math.min(w, h) * (0.14 + 0.08 * Math.sin(s * 1.7 + i));
      lctx.fillStyle = rgba(tri(k), colors.light ? 0.5 : 0.75);
      lctx.beginPath(); lctx.arc(x, y, r, 0, Math.PI * 2); lctx.fill();
    }
    lctx.filter = "none";
    blitLow(colors.light ? 0.5 : 0.62);
  }

  // ---------- Neige : des flocons qui tombent, avec du vent ----------
  let snow = null;
  function neige(t, dt) {
    if (!snow || snow.w !== W) snow = { w: W, f: Array.from({ length: Math.round(Math.min(260, W * H / 6000)) }, () => ({
      x: Math.random() * W, y: Math.random() * H, r: 0.6 + Math.random() * 2.6, v: 0.02 + Math.random() * 0.05, p: Math.random() * 6.28 })) };
    const wind = Math.sin(t * 0.00012) * 0.02 + mouse.x * 0.04;
    for (const f of snow.f) {
      f.y += f.v * dt * (0.6 + f.r * 0.3);
      f.x += (wind * f.r + Math.sin(t * 0.001 + f.p) * 0.01) * dt;
      if (f.y > H + 5) { f.y = -5; f.x = Math.random() * W; }
      if (f.x > W + 5) f.x = -5; else if (f.x < -5) f.x = W + 5;
      ctx.fillStyle = colors.light ? rgba(mix(colors.a, [120, 130, 150], 0.5), 0.35 + f.r * 0.12) : `rgba(255,255,255,${0.3 + f.r * 0.18})`;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
    }
  }

  // ---------- Circuit : des pistes de carte électronique parcourues d'impulsions ----------
  let circ = null;
  function circuit(t) {
    if (!circ || circ.w !== W || circ.h !== H) {
      const g = 28, cols = Math.ceil(W / g), rows = Math.ceil(H / g), paths = [];
      for (let n = 0; n < Math.round(W * H / 26000); n++) {
        let x = Math.floor(Math.random() * cols), y = Math.floor(Math.random() * rows);
        const pts = [[x * g, y * g]];
        let dir = Math.floor(Math.random() * 4);
        for (let s = 0; s < 6 + Math.random() * 10; s++) {
          if (Math.random() < 0.35) dir = (dir + (Math.random() < 0.5 ? 1 : 3)) % 4;
          const len = 1 + Math.floor(Math.random() * 4);
          x += [1, 0, -1, 0][dir] * len; y += [0, 1, 0, -1][dir] * len;
          pts.push([x * g, y * g]);
        }
        let L = 0; for (let i = 1; i < pts.length; i++) L += Math.abs(pts[i][0] - pts[i - 1][0]) + Math.abs(pts[i][1] - pts[i - 1][1]);
        paths.push({ pts, L, k: Math.random(), sp: 0.04 + Math.random() * 0.08, off: Math.random() * 1000 });
      }
      circ = { w: W, h: H, paths };
    }
    ctx.lineWidth = 1.2; ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (const p of circ.paths) {
      ctx.strokeStyle = rgba(tri(p.k), colors.light ? 0.16 : 0.13);
      ctx.beginPath(); p.pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke();
      const [ex, ey] = p.pts[p.pts.length - 1];
      ctx.fillStyle = rgba(tri(p.k), colors.light ? 0.35 : 0.4);
      ctx.beginPath(); ctx.arc(ex, ey, 2.4, 0, Math.PI * 2); ctx.fill();
      // l'impulsion qui court sur la piste
      let d = ((t * p.sp + p.off) % (p.L + 200)) - 100;
      if (d < 0 || d > p.L) continue;
      for (let i = 1; i < p.pts.length; i++) {
        const [ax, ay] = p.pts[i - 1], [bx, by] = p.pts[i], seg = Math.abs(bx - ax) + Math.abs(by - ay);
        if (d <= seg) {
          const k = seg ? d / seg : 0, px = ax + (bx - ax) * k, py = ay + (by - ay) * k;
          const glowS = sprite("pulse" + Math.round(p.k * 5), tri(p.k), 48);
          ctx.globalAlpha = colors.light ? 0.6 : 0.95;
          ctx.drawImage(glowS, px - 12, py - 12, 24, 24);
          ctx.globalAlpha = 1;
          break;
        }
        d -= seg;
      }
    }
  }

  // ---------- Orbites : un petit système solaire en 3D ----------
  let planets = null;
  function orbites(t) {
    if (!planets) planets = Array.from({ length: 7 }, (_, i) => ({ r: 0.16 + i * 0.075, s: 1 / Math.pow(1 + i, 1.4), a: Math.random() * 6.28, size: 2.5 + Math.random() * 5, k: i / 7, moon: i % 3 === 1 }));
    const cx = W / 2 + mouse.x * 40, cy = H / 2 + mouse.y * 30, R = Math.min(W, H) * 0.9, tilt = 1.05 + mouse.y * 0.3, ry = mouse.x * 0.5;
    const sun = sprite("sun2", mix(colors.c, [255, 220, 150], 0.4), 128);
    ctx.globalAlpha = colors.light ? 0.5 : 0.85;
    ctx.drawImage(sun, cx - 60, cy - 60, 120, 120);
    ctx.globalAlpha = 1;
    const drawn = [];
    planets.forEach(p => {
      ctx.strokeStyle = rgba(tri(p.k), colors.light ? 0.2 : 0.16);
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i <= 90; i++) {
        const a = i / 90 * Math.PI * 2;
        const [x, y] = proj3(Math.cos(a) * p.r * R, 0, Math.sin(a) * p.r * R, ry, tilt, R * 1.6, cx, cy);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.stroke();
      const a = p.a + t * 0.0004 * p.s;
      const P = proj3(Math.cos(a) * p.r * R, 0, Math.sin(a) * p.r * R, ry, tilt, R * 1.6, cx, cy);
      drawn.push([P, p, a]);
    });
    drawn.sort((x, y) => y[0][2] - x[0][2]).forEach(([P, p, a]) => {
      const s = p.size * P[3];
      const g = ctx.createRadialGradient(P[0] - s * 0.3, P[1] - s * 0.3, 0, P[0], P[1], s);
      g.addColorStop(0, rgba(mix(tri(p.k), [255, 255, 255], 0.45), 1)); g.addColorStop(1, rgba(tri(p.k), 0.85));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(P[0], P[1], s, 0, Math.PI * 2); ctx.fill();
      if (p.moon) {
        const ma = a * 6, mx = P[0] + Math.cos(ma) * s * 2.6, my = P[1] + Math.sin(ma) * s * 1.1;
        ctx.fillStyle = rgba(colors.text, 0.7);
        ctx.beginPath(); ctx.arc(mx, my, Math.max(1, s * 0.3), 0, Math.PI * 2); ctx.fill();
      }
    });
    twinkle(t, 0.5);
  }

  // ---------- Feux d'artifice : discrets, de temps en temps ----------
  let fw = null;
  function feux(t, dt) {
    if (!fw) fw = { rockets: [], sparks: [], next: 0 };
    if (t > fw.next) {
      fw.next = t + 500 + Math.random() * 1100;
      fw.rockets.push({ x: W * (0.15 + Math.random() * 0.7), y: H + 10, vy: -(0.45 + Math.random() * 0.2), ty: H * (0.15 + Math.random() * 0.35), k: Math.random() });
    }
    fw.rockets = fw.rockets.filter(r => {
      r.y += r.vy * dt;
      ctx.fillStyle = rgba(tri(r.k), 0.9);
      ctx.fillRect(r.x - 1, r.y, 2, 6);
      if (r.y <= r.ty) {
        const n = 46 + Math.floor(Math.random() * 30);
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2, sp = 0.08 + Math.random() * 0.12;
          fw.sparks.push({ x: r.x, y: r.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, k: (r.k + Math.random() * 0.15) % 1 });
        }
        return false;
      }
      return true;
    });
    fw.sparks = fw.sparks.filter(s => {
      s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 0.00012 * dt; s.vx *= 0.995; s.life -= 0.0009 * dt;
      if (s.life <= 0) return false;
      ctx.fillStyle = rgba(tri(s.k), s.life * (colors.light ? 0.7 : 1));
      const z = 1.6 + s.life * 1.8;
      ctx.fillRect(s.x - z / 2, s.y - z / 2, z, z);
      ctx.fillStyle = rgba(tri(s.k), s.life * 0.25);
      ctx.fillRect(s.x - s.vx * 40, s.y - s.vy * 40, 1.5, 1.5);
      return true;
    });
    if (fw.sparks.length > 2500) fw.sparks.splice(0, fw.sparks.length - 2500);
    twinkle(t, 0.4);
  }

  // ---------- Vortex : une spirale de particules aspirées vers le centre ----------
  let vort = null;
  function vortex(t, dt) {
    if (!vort || vort.w !== W) vort = { w: W, p: Array.from({ length: 700 }, () => ({ r: Math.random(), a: Math.random() * 6.28, k: Math.random() })) };
    const cx = W / 2 + mouse.x * 50, cy = H / 2 + mouse.y * 40, R = Math.hypot(W, H) * 0.55;
    for (const p of vort.p) {
      p.a += dt * 0.0006 / (p.r + 0.08);
      p.r -= dt * 0.00004 * (1.2 - p.r);
      if (p.r < 0.02) { p.r = 1; p.a = Math.random() * 6.28; }
      const rr = p.r * R, x = cx + Math.cos(p.a) * rr, y = cy + Math.sin(p.a) * rr * 0.62;
      const s = 0.6 + p.r * 2.2;
      ctx.fillStyle = rgba(mix(tri(p.k), colors.text, 1 - p.r), (colors.light ? 0.35 : 0.55) * Math.min(1, p.r * 3));
      ctx.fillRect(x, y, s, s);
    }
    const core = sprite("vcore", colors.a, 96);
    ctx.globalAlpha = colors.light ? 0.25 : 0.45;
    ctx.drawImage(core, cx - 70, cy - 70, 140, 140);
    ctx.globalAlpha = 1;
  }

  // ---------- Lucioles : points lumineux qui dérivent et clignotent lentement ----------
  let flies = null;
  function lucioles(t, dt) {
    if (!flies || flies.w !== W) flies = { w: W, f: Array.from({ length: Math.round(Math.min(90, W * H / 22000)) }, () => ({
      x: Math.random() * W, y: Math.random() * H, a: Math.random() * 6.28, s: 0.01 + Math.random() * 0.025, p: Math.random() * 6.28, k: Math.random() })) };
    for (const f of flies.f) {
      f.a += (Math.sin(t * 0.0004 + f.p) * 0.02);
      f.x += Math.cos(f.a) * f.s * dt; f.y += Math.sin(f.a) * f.s * dt * 0.7 - 0.004 * dt;
      if (f.x < -20) f.x = W + 20; else if (f.x > W + 20) f.x = -20;
      if (f.y < -20) f.y = H + 20; else if (f.y > H + 20) f.y = -20;
      const blink = Math.max(0, Math.sin(t * 0.0012 + f.p * 3));
      const sz = 16 + f.k * 26;
      ctx.globalAlpha = (colors.light ? 0.35 : 0.75) * (0.15 + blink * 0.85);
      ctx.drawImage(sprite("fly" + (f.k > 0.5 ? "a" : "b"), f.k > 0.5 ? colors.a : colors.b, 64), f.x - sz / 2, f.y - sz / 2, sz, sz);
    }
    ctx.globalAlpha = 1;
  }

  // ---------- Anneau 3D : un tore de points qui tourne et suit la souris ----------
  let torus = null;
  function anneau(t) {
    if (!torus) { torus = []; for (let i = 0; i < 64; i++) for (let j = 0; j < 18; j++) torus.push([i / 64 * 6.283, j / 18 * 6.283]); }
    const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.26, r = R * 0.38, f = Math.min(W, H) * 1.1;
    const ry = t * 0.00018 + mouse.x * 0.8, rx = 1.0 + mouse.y * 0.6 + Math.sin(t * 0.0001) * 0.2;
    const pts = [];
    for (const [u, v] of torus) {
      const x = (R + r * Math.cos(v)) * Math.cos(u), y = r * Math.sin(v), z = (R + r * Math.cos(v)) * Math.sin(u);
      pts.push([proj3(x, y, z, ry, rx, f, cx, cy), u]);
    }
    pts.sort((a, b) => b[0][2] - a[0][2]);
    for (const [p, u] of pts) {
      const depth = Math.max(0, Math.min(1, (p[3] - 0.7) / 0.6));
      ctx.fillStyle = rgba(tri((Math.sin(u + t * 0.0005) + 1) / 2), (colors.light ? 0.2 : 0.22) + depth * 0.6);
      const s = 0.8 + depth * 2.6; ctx.fillRect(p[0] - s / 2, p[1] - s / 2, s, s);
    }
  }

  // ---------- Dunes : de longues lignes ondulées qui glissent, très calme ----------
  function dunes(t) {
    const n = 14;
    ctx.lineWidth = 1.2;
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1), y0 = H * (0.25 + k * 0.7);
      ctx.strokeStyle = rgba(tri(k), (colors.light ? 0.18 : 0.22) + k * 0.25);
      ctx.beginPath();
      for (let x = 0; x <= W; x += 14) {
        const y = y0 + Math.sin(x * 0.004 + t * 0.00025 * (1 + k) + i) * (18 + k * 30) + Math.sin(x * 0.011 - t * 0.0004 + i * 2) * 6 + mouse.y * 20 * k;
        x ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
  }

  // ---------- Cristaux : des polygones translucides qui tournent lentement en profondeur ----------
  let crys = null;
  function cristaux(t, dt) {
    if (!crys || crys.w !== W) crys = { w: W, c: Array.from({ length: 16 }, () => ({
      x: Math.random() * W, y: Math.random() * H, r: 30 + Math.random() * 110, n: 3 + Math.floor(Math.random() * 4),
      a: Math.random() * 6.28, va: (Math.random() - 0.5) * 0.0003, vy: -0.004 - Math.random() * 0.01, k: Math.random() })) };
    for (const c of crys.c) {
      c.a += c.va * dt; c.y += c.vy * dt;
      if (c.y < -c.r * 1.5) { c.y = H + c.r; c.x = Math.random() * W; }
      const px = c.x + mouse.x * 40 * (c.r / 140), py = c.y + mouse.y * 30 * (c.r / 140);
      ctx.beginPath();
      for (let i = 0; i <= c.n; i++) { const a = c.a + i / c.n * 6.283; const x = px + Math.cos(a) * c.r, y = py + Math.sin(a) * c.r * 0.8; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
      const col = tri(c.k);
      ctx.fillStyle = rgba(col, colors.light ? 0.05 : 0.06);
      ctx.strokeStyle = rgba(col, colors.light ? 0.25 : 0.3);
      ctx.lineWidth = 1; ctx.fill(); ctx.stroke();
    }
  }


  // =================== Fonds 2027.01.13 ===================
  const R = Math.random;
  // ---------- Pluie sur vitre : gouttes qui glissent et laissent une traînée, lueurs de ville floues ----------
  let vit = null;
  function vitre(t, dt) {
    if (!vit || vit.w !== W || vit.h !== H) vit = { w: W, h: H, lights: Array.from({ length: 26 }, () => ({ x: R() * W, y: H * (0.35 + R() * 0.6), r: 40 + R() * 110, k: R() })),
      d: Array.from({ length: Math.round(Math.min(140, W * H / 12000)) }, () => ({ x: R() * W, y: R() * H, r: 1.5 + R() * 3.5, v: 0, wait: R() * 4000 })) };
    for (const l of vit.lights) { ctx.globalAlpha = (colors.light ? 0.12 : 0.22) * (0.7 + 0.3 * Math.sin(t * 0.0006 + l.k * 9)); const s = l.r * 2; ctx.drawImage(sprite("vl" + (l.k > 0.5 ? "a" : "c"), l.k > 0.5 ? colors.a : colors.c, 64), l.x - l.r, l.y - l.r, s, s); }
    ctx.globalAlpha = 1;
    for (const d of vit.d) {
      if (d.wait > 0) d.wait -= dt; else { d.v = Math.min(0.5, d.v + 0.0006 * dt * d.r); d.y += d.v * dt; d.x += Math.sin(d.y * 0.05) * 0.15; }
      if (d.y > H + 10) { d.y = -10; d.x = R() * W; d.v = 0; d.wait = R() * 3000; }
      if (d.v > 0.05) { ctx.strokeStyle = colors.light ? "rgba(60,70,90,.12)" : "rgba(220,235,255,.10)"; ctx.lineWidth = d.r * 0.7; ctx.beginPath(); ctx.moveTo(d.x, d.y - d.v * 90); ctx.lineTo(d.x, d.y); ctx.stroke(); }
      ctx.fillStyle = colors.light ? "rgba(60,70,90,.22)" : "rgba(230,240,255,.32)"; ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 6.283); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.5)"; ctx.beginPath(); ctx.arc(d.x - d.r * 0.3, d.y - d.r * 0.3, d.r * 0.3, 0, 6.283); ctx.fill();
    }
  }
  // ---------- Méduses : cloches lumineuses qui pulsent et remontent lentement ----------
  let jel = null;
  function meduses(t, dt) {
    if (!jel || jel.w !== W) jel = { w: W, j: Array.from({ length: Math.max(5, Math.round(W / 220)) }, () => ({ x: R() * W, y: R() * H, s: 22 + R() * 42, p: R() * 6.28, k: R() })) };
    for (const j of jel.j) {
      const pulse = Math.sin(t * 0.0016 + j.p), up = (0.012 + 0.02 * Math.max(0, pulse)) * dt * (j.s / 40);
      j.y -= up; j.x += Math.sin(t * 0.0003 + j.p) * 0.05 * dt + mouse.x * 0.02 * dt;
      if (j.y < -j.s * 3) { j.y = H + j.s * 2; j.x = R() * W; }
      const col = tri(j.k), w = j.s * (1 + 0.12 * pulse), h = j.s * (0.75 - 0.1 * pulse);
      ctx.globalAlpha = colors.light ? 0.25 : 0.5; ctx.drawImage(sprite("je" + Math.round(j.k * 4), col, 64), j.x - w * 1.6, j.y - w * 1.4, w * 3.2, w * 3.2); ctx.globalAlpha = 1;
      ctx.fillStyle = rgba(col, colors.light ? 0.18 : 0.26); ctx.strokeStyle = rgba(col, 0.6); ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(j.x, j.y, w, h, 0, Math.PI, 0); ctx.quadraticCurveTo(j.x, j.y + h * 0.35, j.x - w, j.y); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = rgba(col, 0.35);
      for (let k = 0; k < 6; k++) { const x0 = j.x - w * 0.8 + k * w * 0.32; ctx.beginPath(); ctx.moveTo(x0, j.y); for (let s = 1; s <= 8; s++) ctx.lineTo(x0 + Math.sin(t * 0.002 + s * 0.8 + k + j.p) * 4, j.y + s * j.s * 0.22); ctx.stroke(); }
    }
  }
  // ---------- Sakura : pétales qui tombent en tournoyant ----------
  let pet = null;
  function sakura(t, dt) {
    if (!pet || pet.w !== W) pet = { w: W, p: Array.from({ length: Math.round(Math.min(120, W * H / 14000)) }, () => ({ x: R() * W, y: R() * H, s: 4 + R() * 7, a: R() * 6.28, va: (R() - 0.5) * 0.004, v: 0.03 + R() * 0.04, k: R() })) };
    const wind = 0.02 + Math.sin(t * 0.0002) * 0.02 + mouse.x * 0.03;
    for (const p of pet.p) {
      p.y += p.v * dt; p.x += (wind + Math.sin(t * 0.001 + p.k * 9) * 0.02) * dt; p.a += p.va * dt;
      if (p.y > H + 10) { p.y = -10; p.x = R() * W * 1.2 - W * 0.2; } if (p.x > W + 10) p.x = -10;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.scale(1, Math.abs(Math.cos(p.a * 1.7)) * 0.7 + 0.3);
      ctx.fillStyle = rgba(mix(colors.a, [255, 255, 255], 0.35 + p.k * 0.3), colors.light ? 0.55 : 0.7);
      ctx.beginPath(); ctx.moveTo(0, -p.s); ctx.bezierCurveTo(p.s, -p.s * 0.6, p.s * 0.7, p.s * 0.8, 0, p.s); ctx.bezierCurveTo(-p.s * 0.7, p.s * 0.8, -p.s, -p.s * 0.6, 0, -p.s); ctx.fill();
      ctx.restore();
    }
  }
  // ---------- Voie lactée : bande d'étoiles qui tourne lentement autour d'un point hors écran ----------
  let mw = null;
  function voielactee(t) {
    if (!mw || mw.w !== W) mw = { w: W, s: Array.from({ length: Math.round(Math.min(1400, W * H / 900)) }, () => { const band = (R() + R() + R()) / 3 - 0.5; return { a: R() * 6.283, d: Math.hypot(W, H) * (0.2 + R() * 0.9), off: band, r: R() < 0.04 ? 1.6 : 0.4 + R() * 0.9, k: R() }; }) };
    const cx = W * 1.1, cy = -H * 0.2, rot = t * 0.000012;
    for (const s of mw.s) {
      const a = s.a + rot, x = cx + Math.cos(a) * s.d, y = cy + Math.sin(a) * s.d;
      if (x < -4 || x > W + 4 || y < -4 || y > H + 4) continue;
      const near = Math.exp(-Math.pow((s.a % 1.2) - 0.6 + s.off, 2) * 6);
      ctx.fillStyle = rgba(s.k > 0.8 ? colors.b : s.k > 0.6 ? colors.a : colors.text, (colors.light ? 0.3 : 0.55) * (0.3 + near * 0.7) * (0.75 + 0.25 * Math.sin(t * 0.003 + s.k * 50)));
      ctx.fillRect(x, y, s.r, s.r);
    }
  }
  // ---------- Éclairs lointains : nuages sombres traversés d'éclairs ----------
  let stormT = 0, bolt = null;
  function eclairs(t, dt) {
    stormT -= dt;
    if (stormT < 0) { stormT = 2500 + R() * 6000; const x = R() * W; bolt = { life: 380, pts: [[x, 0]] }; let y = 0, bx = x; while (y < H * (0.4 + R() * 0.4)) { y += 15 + R() * 30; bx += (R() - 0.5) * 60; bolt.pts.push([bx, y]); } }
    const flash = bolt ? Math.max(0, bolt.life / 380) : 0;
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, rgba(colors.c, (colors.light ? 0.06 : 0.12) + flash * 0.25)); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (bolt && bolt.life > 0) {
      bolt.life -= dt; const al = Math.min(1, bolt.life / 120) * (Math.sin(bolt.life * 0.08) > -0.3 ? 1 : 0.3);
      ctx.strokeStyle = rgba(mix(colors.b, [255, 255, 255], 0.6), al); ctx.lineWidth = 2; ctx.shadowColor = rgba(colors.b, al); ctx.shadowBlur = 18;
      ctx.beginPath(); bolt.pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke(); ctx.shadowBlur = 0;
    }
  }
  // ---------- Soleil synthwave : soleil rayé au-dessus d'une grille qui défile ----------
  function synthsun(t) {
    const hz = H * 0.66, cx = W / 2 + mouse.x * 30, r = Math.min(W, H) * 0.17;
    const sg = ctx.createLinearGradient(0, hz - r * 2, 0, hz); sg.addColorStop(0, rgba(colors.c, 0.9)); sg.addColorStop(1, rgba(colors.a, 0.9));
    ctx.globalAlpha = colors.light ? 0.25 : 0.45; ctx.drawImage(sprite("sunglow", colors.c, 64), cx - r * 2.2, hz - r * 0.35 - r * 2.2, r * 4.4, r * 4.4); ctx.globalAlpha = 1;
    ctx.save(); ctx.beginPath(); ctx.arc(cx, hz - r * 0.35, r, 0, 6.283); ctx.clip();
    ctx.globalAlpha = colors.light ? 0.3 : 0.42; ctx.fillStyle = sg; ctx.fillRect(cx - r, hz - r * 1.4, r * 2, r * 2);
    ctx.globalCompositeOperation = "destination-out";
    for (let i = 0; i < 7; i++) { const y = hz - r * 0.35 + i * r * 0.13 + ((t * 0.01) % (r * 0.13)); ctx.fillRect(cx - r, y, r * 2, 2 + i * 1.3); }
    ctx.restore(); ctx.globalAlpha = 1;
    ctx.strokeStyle = rgba(colors.a, colors.light ? 0.25 : 0.4); ctx.lineWidth = 1;
    const off = (t * 0.00025) % 1;
    for (let i = 0; i < 18; i++) { const z = (i + off) / 18, y = hz + (H - hz) * z * z; ctx.globalAlpha = z; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    ctx.globalAlpha = 1;
    for (let i = -14; i <= 14; i++) { ctx.beginPath(); ctx.moveTo(cx + i * 8, hz); ctx.lineTo(cx + i * W * 0.12, H); ctx.stroke(); }
  }
  // ---------- Fumée : volutes douces qui montent (sprites agrandis) ----------
  let smk = null;
  function fumee(t, dt) {
    if (!smk || smk.w !== W) smk = { w: W, p: Array.from({ length: 34 }, () => ({ x: R() * W, y: H + R() * H, s: 120 + R() * 220, v: 0.01 + R() * 0.02, k: R(), p: R() * 6.28 })) };
    for (const p of smk.p) {
      p.y -= p.v * dt; p.x += Math.sin(t * 0.0003 + p.p) * 0.03 * dt; p.s += 0.004 * dt;
      if (p.y < -p.s) { p.y = H + p.s * 0.5; p.x = R() * W; p.s = 120 + R() * 220; }
      ctx.globalAlpha = (colors.light ? 0.06 : 0.1) * Math.min(1, (H - p.y) / 300 + 0.2);
      ctx.drawImage(sprite("sm" + Math.round(p.k * 3), tri(p.k), 64), p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
    }
    ctx.globalAlpha = 1;
  }
  // ---------- Bulles : bulles irisées qui montent ----------
  let bub = null;
  function bulles(t, dt) {
    if (!bub || bub.w !== W) bub = { w: W, b: Array.from({ length: Math.round(Math.min(70, W * H / 26000)) }, () => ({ x: R() * W, y: R() * H, r: 4 + R() * 22, v: 0.02 + R() * 0.04, p: R() * 6.28, k: R() })) };
    for (const b of bub.b) {
      b.y -= b.v * dt * (0.6 + b.r / 30); b.x += Math.sin(t * 0.0015 + b.p) * 0.03 * dt;
      if (b.y < -b.r * 2) { b.y = H + b.r; b.x = R() * W; }
      ctx.strokeStyle = rgba(tri((b.k + t * 0.00005) % 1), colors.light ? 0.35 : 0.5); ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.283); ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,.35)"; ctx.beginPath(); ctx.arc(b.x - b.r * 0.35, b.y - b.r * 0.35, b.r * 0.18, 0, 6.283); ctx.fill();
    }
  }
  // ---------- Ville la nuit : trois plans d'immeubles en parallaxe, fenêtres qui s'allument ----------
  let city = null;
  function ville(t) {
    if (!city || city.w !== W || city.h !== H) {
      city = { w: W, h: H, layers: [0.35, 0.6, 1].map((depth, li) => { const bs = []; let x = -40; while (x < W + 200) { const w = 30 + R() * 70 * depth, h = H * (0.12 + R() * 0.32) * (0.6 + depth * 0.5); bs.push({ x, w, h, win: Array.from({ length: Math.floor(w / 9) * Math.floor(h / 14) }, () => R() < 0.3 ? R() : -1) }); x += w + 2 + R() * 10; } return { depth, bs, li }; }) };
    }
    for (const L of city.layers) {
      const off = mouse.x * 40 * L.depth;
      const base = mix([6, 7, 14], colors.a, 0.08 * (1 - L.depth));
      for (const b of L.bs) {
        const x = b.x + off, y = H - b.h;
        ctx.fillStyle = colors.light ? rgba(mix([200, 205, 215], colors.a, 0.1), 0.5 + L.depth * 0.3) : rgba(base, 0.55 + L.depth * 0.45); ctx.fillRect(x, y, b.w, b.h);
        if (L.depth < 0.5) continue;
        const cols = Math.floor(b.w / 9);
        b.win.forEach((k, i) => { if (k < 0) return; const on = Math.sin(t * 0.0002 + k * 40) > -0.2; if (!on) return; ctx.fillStyle = rgba(k > 0.7 ? colors.b : colors.a, 0.25 + k * 0.35); ctx.fillRect(x + 3 + (i % cols) * 9, y + 6 + Math.floor(i / cols) * 14, 4, 6); });
      }
    }
  }
  // ---------- Poussière d'or : particules dorées dans un rayon de lumière ----------
  let dust = null;
  function poussiere(t, dt) {
    if (!dust || dust.w !== W) dust = { w: W, p: Array.from({ length: Math.round(Math.min(220, W * H / 7000)) }, () => ({ x: R() * W, y: R() * H, r: 0.5 + R() * 1.8, vx: (R() - 0.5) * 0.01, vy: (R() - 0.5) * 0.01, p: R() * 6.28 })) };
    const g = ctx.createLinearGradient(W * 0.15, 0, W * 0.55, H); g.addColorStop(0, rgba(colors.a, colors.light ? 0.05 : 0.08)); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(W * 0.1, 0); ctx.lineTo(W * 0.35, 0); ctx.lineTo(W * 0.75, H); ctx.lineTo(W * 0.3, H); ctx.fill();
    for (const p of dust.p) {
      p.x += (p.vx + Math.sin(t * 0.0005 + p.p) * 0.006) * dt; p.y += (p.vy + Math.cos(t * 0.0004 + p.p) * 0.006) * dt;
      if (p.x < 0) p.x = W; if (p.x > W) p.x = 0; if (p.y < 0) p.y = H; if (p.y > H) p.y = 0;
      const tw = 0.4 + 0.6 * Math.abs(Math.sin(t * 0.002 + p.p));
      ctx.fillStyle = rgba(mix(colors.a, [255, 230, 160], 0.5), (colors.light ? 0.4 : 0.7) * tw); ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
    }
  }
  // ---------- Glitch : bandes décalées et lignes de balayage, par à-coups ----------
  let gl8 = 0;
  function glitch(t, dt) {
    gl8 -= dt;
    ctx.fillStyle = rgba(colors.a, colors.light ? 0.03 : 0.04);
    for (let y = (t * 0.05) % 4; y < H; y += 4) ctx.fillRect(0, y, W, 1);
    if (gl8 < 0) { if (R() < 0.08) gl8 = 120 + R() * 200; else return; }
    for (let i = 0; i < 6; i++) { const y = R() * H, h = 2 + R() * 22; ctx.fillStyle = rgba(i % 2 ? colors.b : colors.c, 0.12 + R() * 0.15); ctx.fillRect(R() * W * 0.3, y, W * (0.3 + R() * 0.7), h); }
  }
  // ---------- Galaxie spirale vue de dessus ----------
  let spi = null;
  function spirale(t) {
    if (!spi) spi = Array.from({ length: 4200 }, () => { const arm = Math.floor(R() * 3), d = Math.pow(R(), 0.6); return { arm, d, j: (R() - 0.5) * 0.5 * (1 - d * 0.5), k: R() }; });
    const cx = W / 2 + mouse.x * 40, cy = H / 2 + mouse.y * 30, Rm = Math.min(W, H) * 0.48, rot = t * 0.00005;
    ctx.globalAlpha = colors.light ? 0.4 : 0.8; const c0 = Rm * 0.5; ctx.drawImage(sprite("core", mix(colors.a, [255, 255, 255], 0.5), 64), cx - c0 / 2, cy - c0 / 2, c0, c0); ctx.globalAlpha = 1;
    for (const s of spi) {
      const a = s.arm * 2.094 + s.d * 5.5 + s.j + rot * (1.5 - s.d), r = s.d * Rm;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * 0.55;
      ctx.fillStyle = rgba(s.k > 0.7 ? colors.b : s.d < 0.3 ? colors.text : colors.a, (colors.light ? 0.45 : 0.85) * (1 - s.d * 0.5));
      const z = s.k > 0.96 ? 2.6 : 1.5; ctx.fillRect(x, y, z, z);
    }
  }
  // ---------- Plancton : nuée de points bioluminescents qui fuient la souris ----------
  let plk = null;
  function plancton(t, dt) {
    if (!plk || plk.w !== W) plk = { w: W, p: Array.from({ length: Math.round(Math.min(500, W * H / 3500)) }, () => ({ x: R() * W, y: R() * H, vx: 0, vy: 0, k: R() })) };
    const mx = (mouse.tx + 0.5) * W, my = (mouse.ty + 0.5) * H;
    for (const p of plk.p) {
      const dx = p.x - mx, dy = p.y - my, d2 = dx * dx + dy * dy;
      if (d2 < 22000) { const f = (22000 - d2) / 22000 * 0.02; p.vx += dx / Math.sqrt(d2 + 1) * f; p.vy += dy / Math.sqrt(d2 + 1) * f; }
      p.vx = p.vx * 0.96 + Math.sin(t * 0.0003 + p.k * 20) * 0.0015; p.vy = p.vy * 0.96 + Math.cos(t * 0.00025 + p.k * 20) * 0.0015;
      p.x = (p.x + p.vx * dt + W) % W; p.y = (p.y + p.vy * dt + H) % H;
      const glow = Math.min(1, Math.hypot(p.vx, p.vy) * 30) + 0.25;
      ctx.fillStyle = rgba(p.k > 0.5 ? colors.b : colors.a, (colors.light ? 0.3 : 0.6) * glow); ctx.fillRect(p.x, p.y, 1.6, 1.6);
    }
  }
  // ---------- Rubans de soie : longs rubans ondulants ----------
  function ruban(t) {
    for (let k = 0; k < 4; k++) {
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) { const x = i / 60 * W, y = H * (0.3 + k * 0.13) + Math.sin(i * 0.12 + t * 0.0006 * (1 + k * 0.2) + k) * H * 0.08 + Math.sin(i * 0.05 - t * 0.0003) * H * 0.05 + mouse.y * 30; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
      for (let i = 60; i >= 0; i--) { const x = i / 60 * W, y = H * (0.3 + k * 0.13) + Math.sin(i * 0.12 + t * 0.0006 * (1 + k * 0.2) + k + 0.4) * H * 0.08 + Math.sin(i * 0.05 - t * 0.0003) * H * 0.05 + 18 + mouse.y * 30; ctx.lineTo(x, y); }
      const g = ctx.createLinearGradient(0, 0, W, 0); g.addColorStop(0, rgba(tri(k / 4), 0)); g.addColorStop(0.5, rgba(tri(k / 4), colors.light ? 0.14 : 0.2)); g.addColorStop(1, rgba(tri((k + 1) / 4), 0));
      ctx.fillStyle = g; ctx.fill();
    }
  }
  // ---------- Matrice de points : une houle de points en perspective ----------
  function matrice(t) {
    const cols = 46, rows = 22, cx = W / 2, hz = H * 0.35;
    for (let j = 0; j < rows; j++) {
      const z = 1 - j / rows, y0 = hz + (H - hz) * Math.pow(j / rows, 1.6);
      for (let i = 0; i < cols; i++) {
        const u = (i / (cols - 1) - 0.5) * 2, x = cx + u * W * (0.25 + 0.75 * (j / rows)) + mouse.x * 30 * (j / rows);
        const h = Math.sin(u * 4 + t * 0.0012 + j * 0.35) * Math.cos(j * 0.25 - t * 0.0008) * 22 * (j / rows);
        ctx.fillStyle = rgba(tri((i / cols + t * 0.00003) % 1), (colors.light ? 0.3 : 0.55) * (1 - z * 0.7));
        const s = 1 + 2.2 * (j / rows); ctx.fillRect(x, y0 - h, s, s);
      }
    }
  }
  // ---------- Horloge céleste : anneaux gradués qui tournent à la vitesse des aiguilles ----------
  function horloge(t) {
    const d = new Date(), cx = W * 0.72 + mouse.x * 20, cy = H * 0.45 + mouse.y * 20, R0 = Math.min(W, H) * 0.32;
    const parts = [[d.getHours() % 12 + d.getMinutes() / 60, 12, 1], [d.getMinutes() + d.getSeconds() / 60, 60, 0.78], [d.getSeconds() + d.getMilliseconds() / 1000, 60, 0.56]];
    parts.forEach(([v, n, k], idx) => {
      const r = R0 * k, col = [colors.a, colors.b, colors.c][idx];
      ctx.strokeStyle = rgba(col, colors.light ? 0.15 : 0.22); ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.283); ctx.stroke();
      for (let i = 0; i < n; i++) { const a = i / n * 6.283 - 1.5708, l = i % (n / 4) === 0 ? 10 : 4; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); ctx.lineTo(cx + Math.cos(a) * (r - l), cy + Math.sin(a) * (r - l)); ctx.stroke(); }
      const a = v / n * 6.283 - 1.5708; ctx.strokeStyle = rgba(col, colors.light ? 0.45 : 0.7); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, r, -1.5708, a); ctx.stroke();
      const s = 26; ctx.drawImage(sprite("hk" + idx, col, 64), cx + Math.cos(a) * r - s / 2, cy + Math.sin(a) * r - s / 2, s, s);
    });
  }

  const DRAW = { constellation, nebuleuse, galaxie, hyperespace, boreale, ondes, particules, grille, vagues, tunnel,
                 cubes: cubes3d, sphere, pluie, terrain, bokeh, flux, adn, etoiles, lave, neige, circuit, orbites, feux, vortex, lucioles, anneau, dunes, cristaux,
                 vitre, meduses, sakura, voielactee, eclairs, synthsun, fumee, bulles, ville, poussiere, glitch, spirale, plancton, ruban, matrice, horloge };
  const FPS = { nebuleuse: 30, boreale: 30, galaxie: 45, ondes: 45, bokeh: 30, pluie: 30, etoiles: 24, sphere: 45, terrain: 45,
                lave: 30, neige: 45, circuit: 45, orbites: 45, lucioles: 30, anneau: 45, dunes: 30, cristaux: 30,
                vitre: 45, meduses: 45, sakura: 45, voielactee: 30, eclairs: 30, synthsun: 45, fumee: 30, bulles: 45, ville: 24, poussiere: 45,
                glitch: 30, spirale: 45, plancton: 45, ruban: 45, matrice: 45, horloge: 30 };  // les autres : 60
  let vt = 20000, bgSpeed = 1;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const minGap = 1000 / Math.min(FPS[mode] || 60, document.documentElement.dataset.perf === "leger" ? 20 : 60) - 2;
    if (now - last < minGap) return;
    const dt = Math.min(64, now - (last || now)) * bgSpeed;
    last = now;
    vt += dt;
    mouse.x += (mouse.tx - mouse.x) * 0.04;
    mouse.y += (mouse.ty - mouse.y) * 0.04;
    ctx.clearRect(0, 0, W, H);
    DRAW[mode](vt, dt);
  }
  function start() {
    cancelAnimationFrame(raf);
    if (!DRAW[mode] || document.hidden) return;
    if (reduce) { ctx.clearRect(0, 0, W, H); DRAW[mode](20000, 16); return; }
    last = 0;
    raf = requestAnimationFrame(frame);
  }
  function apply(m) {
    mode = MODES.includes(m) ? m : "constellation";
    set("bgMode", mode);
    document.documentElement.classList.toggle("fx-canvas", !!DRAW[mode]);
    document.documentElement.classList.toggle("fx-off", mode === "aucun");
    document.documentElement.dataset.bg = mode;
    canvas.style.display = DRAW[mode] ? "" : "none";
    readColors();
    start();
    document.querySelectorAll(".bg-choice").forEach(b => b.classList.toggle("active", b.dataset.bg === mode));
  }
  window.setBackground = apply;
  // Vitesse du fond (0 = figé, 1 = normal, 2 = rapide), réglée dans Personnalisation
  window.setBgSpeed = (v) => { bgSpeed = Math.max(0, Math.min(3, +v || 0)); if (!bgSpeed) { ctx.clearRect(0, 0, W, H); DRAW[mode] && DRAW[mode](vt || 20000, 16); } };
  window.BG_MODES = MODES;

  window.addEventListener("resize", () => { resize(); if (reduce) start(); });
  window.addEventListener("pointermove", (e) => { mouse.tx = e.clientX / W - 0.5; mouse.ty = e.clientY / H - 0.5; }, { passive: true });
  document.addEventListener("visibilitychange", start);
  // Les couleurs suivent le thème
  new MutationObserver(() => setTimeout(() => { readColors(); if (reduce) start(); }, 60))
    .observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "style"] });
  resize();
  apply(mode);
})();
