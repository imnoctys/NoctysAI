// ===================================================================================
// Verre liquide (façon « Liquid Glass ») pour n'importe quel élément.
//
// Méthode (cf. kube.io, « Liquid Glass in the Browser ») :
//  1. Profil de surface « squircle convexe » le long du biseau : y = (1 - (1 - x)^4)^(1/4).
//  2. Réfraction de Snell (air 1,0 → verre 1,5) pour un rayon vertical : décalage latéral du fond
//     = hauteur locale × tan(angle d'incidence − angle réfracté). Nul au bord extrême et au centre plat.
//  3. Carte de déplacement : vecteur vers l'intérieur encodé dans R (x) et G (y), 128 = neutre.
//  4. Filtre SVG <feImage> + <feDisplacementMap> branché dans backdrop-filter (Chromium / Edge).
//     Ailleurs : simple flou givré (repli automatique).
// Le reflet spéculaire est fait en CSS (anneau en dégradé conique) pour pouvoir suivre la souris
// sans rien recalculer. La carte n'est recalculée que quand la taille ou la forme change.
// ===================================================================================
(() => {
  const NS = "http://www.w3.org/2000/svg";
  const chromium = !!window.chrome || /Chrome\/|Edg\//.test(navigator.userAgent);
  let defs = null, seq = 0;

  function svgDefs() {
    if (defs) return defs;
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("width", "0"); svg.setAttribute("height", "0");
    svg.setAttribute("aria-hidden", "true");
    svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";
    defs = document.createElementNS(NS, "defs");
    svg.appendChild(defs);
    document.body.appendChild(svg);
    return defs;
  }

  const squircle = (u) => Math.pow(1 - Math.pow(1 - u, 4), 0.25);

  // Décalage (en px) le long du biseau, pour u = 0 (bord) → 1 (début de la partie plate)
  function profile(bezel, thickness, ior = 1.5, n = 128) {
    const out = new Float32Array(n);
    let max = 0;
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n, du = 0.002;
      const slope = (squircle(Math.min(1, u + du)) - squircle(Math.max(0, u - du))) / (2 * du) * (thickness / bezel);
      const t1 = Math.atan(slope);
      const t2 = Math.asin(Math.sin(t1) / ior);
      const h = thickness * squircle(u);
      out[i] = h * Math.tan(t1 - t2);
      if (out[i] > max) max = out[i];
    }
    return { values: out, max: max || 1 };
  }

  // Distance signée à la forme (négative à l'intérieur) et normale sortante, centrée en (0,0)
  function shapeSDF(shape, hw, hh, r) {
    if (shape === "ovale") {
      return (px, py) => {
        const ax = px / hw, ay = py / hh;
        const k0 = Math.hypot(ax, ay) || 1e-6;
        const gx = px / (hw * hw), gy = py / (hh * hh);
        const k1 = Math.hypot(gx, gy) || 1e-6;
        return { d: k0 * (k0 - 1) / k1, nx: gx / k1, ny: gy / k1 };
      };
    }
    // rectangle arrondi (capsule quand r = hauteur / 2)
    return (px, py) => {
      const qx = Math.abs(px) - (hw - r), qy = Math.abs(py) - (hh - r);
      const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
      const outside = Math.hypot(ox, oy);
      const d = outside + Math.min(Math.max(qx, qy), 0) - r;
      let nx, ny;
      if (qx > 0 && qy > 0) { nx = ox / outside; ny = oy / outside; }
      else if (qx > qy) { nx = 1; ny = 0; } else { nx = 0; ny = 1; }
      return { d, nx: nx * Math.sign(px || 1), ny: ny * Math.sign(py || 1) };
    };
  }

  function buildMap(w, h, opts) {
    const { shape = "capsule", radius, bezel = 26, thickness = 32 } = opts;
    const W = Math.max(2, Math.round(w)), H = Math.max(2, Math.round(h));
    const r = Math.min(radius ?? H / 2, W / 2, H / 2);
    const bz = Math.max(4, Math.min(bezel, Math.min(W, H) / 2 - 1));
    const prof = profile(bz, thickness);
    const sdf = shapeSDF(shape, W / 2, H / 2, r);
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d");
    const img = g.createImageData(W, H);
    const px = img.data;
    const n = prof.values.length;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const s = sdf(x + 0.5 - W / 2, y + 0.5 - H / 2);
        const t = -s.d;
        let dx = 0, dy = 0;
        if (t > 0 && t < bz) {
          const m = prof.values[Math.min(n - 1, Math.floor((t / bz) * n))] / prof.max;
          dx = -s.nx * m; dy = -s.ny * m;   // vers l'intérieur : le bord grossit le fond, comme une lentille
        }
        px[i] = 128 + dx * 127; px[i + 1] = 128 + dy * 127; px[i + 2] = 128; px[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return { url: c.toDataURL("image/png"), maxPx: prof.max, W, H };
  }

  // Applique le verre à un élément. Renvoie { update(opts), destroy() }.
  function attach(el, initial = {}) {
    let opts = { shape: "capsule", bezel: 26, thickness: 32, strength: 1, ...initial };
    const id = "lg" + (++seq);
    const layer = document.createElement("div");
    layer.className = "lg-refract";
    layer.setAttribute("aria-hidden", "true");
    el.prepend(layer);
    el.classList.add("lg-glass");
    let filter = null, img = null, disp = null, last = "", raf = 0;

    if (chromium) {
      filter = document.createElementNS(NS, "filter");
      filter.setAttribute("id", id);
      filter.setAttribute("filterUnits", "userSpaceOnUse");
      filter.setAttribute("primitiveUnits", "userSpaceOnUse");
      filter.setAttribute("color-interpolation-filters", "sRGB");
      img = document.createElementNS(NS, "feImage");
      img.setAttribute("result", "map");
      img.setAttribute("preserveAspectRatio", "none");
      disp = document.createElementNS(NS, "feDisplacementMap");
      disp.setAttribute("in", "SourceGraphic");
      disp.setAttribute("in2", "map");
      disp.setAttribute("xChannelSelector", "R");
      disp.setAttribute("yChannelSelector", "G");
      filter.append(img, disp);
      svgDefs().appendChild(filter);
      el.style.setProperty("--lg-filter", `url(#${id})`);
    } else {
      el.classList.add("lg-fallback");
    }

    function render() {
      raf = 0;
      if (!filter) return;
      const r = { width: el.offsetWidth, height: el.offsetHeight };  // taille réelle, sans les transformations d'animation
      if (r.width < 4 || r.height < 4) return;
      const key = [Math.round(r.width), Math.round(r.height), opts.shape, opts.radius, opts.bezel, opts.thickness].join("|");
      if (key !== last) {
        last = key;
        const map = buildMap(r.width, r.height, opts);
        for (const a of ["x", "y"]) img.setAttribute(a, "0");
        img.setAttribute("width", map.W); img.setAttribute("height", map.H);
        img.setAttribute("href", map.url);
        filter.setAttribute("x", "0"); filter.setAttribute("y", "0");
        filter.setAttribute("width", map.W); filter.setAttribute("height", map.H);
        el.dataset.lgMax = map.maxPx;
      }
      // feDisplacementMap décale de scale × (C − 0,5) : × 2 pour retrouver les vrais pixels
      disp.setAttribute("scale", (2 * (+el.dataset.lgMax || 0) * opts.strength).toFixed(2));
    }
    const schedule = () => { if (!raf) raf = requestAnimationFrame(render); };
    // Pendant une animation de taille, on attend qu'elle se stabilise avant de recalculer la carte
    let settle = 0;
    const onResize = () => { clearTimeout(settle); settle = setTimeout(schedule, last ? 90 : 0); };
    const ro = new ResizeObserver(onResize);
    ro.observe(el);
    schedule();
    return {
      update(next) { opts = { ...opts, ...next }; schedule(); },
      refresh: schedule,
      destroy() { ro.disconnect(); layer.remove(); filter?.remove(); el.classList.remove("lg-glass", "lg-fallback"); },
    };
  }

  window.LiquidGlass = { attach, buildMap, supported: chromium };
})();
