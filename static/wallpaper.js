// ===================================================================================
// Fond d'écran perso : image OU vidéo (boucle muette), gardée en pleine qualité dans le navigateur
// (IndexedDB, pas de limite de 5 Mo), avec flou et assombrissement. Et « Adapter les couleurs » :
// un thème complet calculé à partir des couleurs dominantes de l'image.
// ===================================================================================
(function () {
  const DB = "noctys", STORE = "files", KEY = "wallpaper";
  const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (_) { return null; } };
  function idb() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  async function put(blob) {
    const db = await idb();
    return new Promise((res, rej) => { const t = db.transaction(STORE, "readwrite"); t.objectStore(STORE).put(blob, KEY); t.oncomplete = res; t.onerror = () => rej(t.error); });
  }
  async function getBlob() {
    try {
      const db = await idb();
      return await new Promise((res) => { const r = db.transaction(STORE).objectStore(STORE).get(KEY); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); });
    } catch (_) { return null; }
  }
  async function del() {
    try { const db = await idb(); await new Promise((res) => { const t = db.transaction(STORE, "readwrite"); t.objectStore(STORE).delete(KEY); t.oncomplete = res; t.onerror = res; }); } catch (_) {}
  }

  let url = null, gen = 0;
  async function apply() {
    const my = ++gen;   // un appel plus récent l'emporte (évite qu'un ancien rappel remette le fond après « Retirer »)
    let layer = document.getElementById("user-bg");
    // Ancien format (image en localStorage) : migrée une fois vers IndexedDB
    const legacy = ls("bgImage");
    if (legacy && !ls("wallpaperOn")) {
      try { const b = await (await fetch(legacy)).blob(); await put(b); ls("wallpaperOn", "1"); ls("bgImage", null); } catch (_) {}
    }
    if (!ls("wallpaperOn")) {
      if (layer && !ls("bgImage")) layer.remove();
      if (!ls("bgImage")) document.documentElement.classList.remove("has-user-bg");
      return;
    }
    const blob = await getBlob();
    if (my !== gen) return;
    if (!blob) { ls("wallpaperOn", null); return apply(); }
    layer = document.getElementById("user-bg");
    if (!layer) { layer = document.createElement("div"); layer.id = "user-bg"; layer.setAttribute("aria-hidden", "true"); document.body.prepend(layer); }
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(blob);
    layer.querySelector("video")?.remove();
    if ((blob.type || "").startsWith("video/")) {
      layer.style.backgroundImage = "none";
      const v = document.createElement("video");
      Object.assign(v, { src: url, autoplay: true, muted: true, loop: true, playsInline: true });
      v.setAttribute("muted", ""); v.className = "ub-video";
      layer.prepend(v);
      v.play().catch(() => {});
    } else {
      layer.style.backgroundImage = `url("${url}")`;
    }
    layer.style.setProperty("--ub-blur", (ls("bgImageBlur") || 0) + "px");
    layer.style.setProperty("--ub-dim", ls("bgImageDim") || 0.55);
    document.documentElement.classList.add("has-user-bg");
  }

  function pick() {
    return new Promise((resolve) => {
      const f = document.createElement("input");
      f.type = "file"; f.accept = "image/*,video/mp4,video/webm";
      f.addEventListener("change", async () => {
        const file = f.files[0];
        if (!file) return resolve(false);
        if (file.size > 300 * 1024 * 1024) { toast("Fichier trop lourd (300 Mo max).", "error"); return resolve(false); }
        try { await put(file); } catch (_) { toast("Impossible d'enregistrer ce fichier dans le navigateur.", "error"); return resolve(false); }
        ls("wallpaperOn", "1"); ls("bgImage", null);
        await apply();
        toast(file.type.startsWith("video/") ? "Vidéo de fond appliquée." : "Image de fond appliquée.", "success");
        resolve(true);
      });
      f.click();
    });
  }
  async function clear() {
    await del(); ls("wallpaperOn", null); ls("bgImage", null);
    await apply();
  }
  const has = () => !!(ls("wallpaperOn") || ls("bgImage"));

  // ---------- Couleurs dominantes (k-means sur une miniature) ----------
  async function sourceCanvas() {
    const blob = await getBlob();
    if (!blob) return null;
    const u = URL.createObjectURL(blob);
    const c = document.createElement("canvas"); c.width = 72; c.height = 72;
    const g = c.getContext("2d", { willReadFrequently: true });
    try {
      if ((blob.type || "").startsWith("video/")) {
        const v = document.createElement("video"); v.muted = true; v.src = u; v.preload = "auto";
        await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = rej; });
        v.currentTime = Math.min(1, (v.duration || 2) / 3);
        await new Promise((res) => { v.onseeked = res; setTimeout(res, 800); });
        g.drawImage(v, 0, 0, 72, 72);
      } else {
        const img = new Image(); img.src = u;
        await img.decode();
        g.drawImage(img, 0, 0, 72, 72);
      }
    } finally { URL.revokeObjectURL(u); }
    return g;
  }
  function kmeans(px, k) {
    let cent = Array.from({ length: k }, (_, i) => px[Math.floor(i * px.length / k)].slice());
    let groups = [];
    for (let it = 0; it < 12; it++) {
      groups = Array.from({ length: k }, () => []);
      for (const p of px) {
        let bi = 0, bd = Infinity;
        cent.forEach((c, i) => { const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (d < bd) { bd = d; bi = i; } });
        groups[bi].push(p);
      }
      cent = groups.map((g, i) => g.length ? [0, 1, 2].map(j => g.reduce((s, p) => s + p[j], 0) / g.length) : cent[i]);
    }
    return cent.map((c, i) => ({ rgb: c, n: groups[i].length })).filter(c => c.n).sort((a, b) => b.n - a.n);
  }
  const toHsl = ([r, g, b]) => {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    let h = 0, s = 0;
    if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; }
    return [h, s * 100, l * 100];
  };
  const hsl = (h, s, l) => {
    s = Math.max(0, Math.min(100, s)) / 100; l = Math.max(0, Math.min(100, l)) / 100; h = ((h % 360) + 360) % 360;
    const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))).toString(16).padStart(2, "0");
    return "#" + f(0) + f(8) + f(4);
  };
  async function themeFromWallpaper(opts = {}) {
    const g = await sourceCanvas();
    if (!g) { toast("Choisis d'abord une image ou une vidéo de fond.", "info"); return null; }
    const d = g.getImageData(0, 0, 72, 72).data;
    const px = [];
    for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2]]);
    const clusters = kmeans(px, 6).map(c => ({ ...c, hsl: toHsl(c.rgb) }));
    const avgL = clusters.reduce((s, c) => s + c.hsl[2] * c.n, 0) / clusters.reduce((s, c) => s + c.n, 0);
    const tone = "dark";   // pas de mode clair, même avec un fond très lumineux
    const base = clusters[0].hsl;
    const vivid = clusters.slice().sort((a, b) => (b.hsl[1] * Math.sqrt(b.n)) - (a.hsl[1] * Math.sqrt(a.n)));
    const acc = vivid[0].hsl, fx = vivid.slice(0, 3).map(c => c.hsl);
    while (fx.length < 3) fx.push([acc[0] + 40 * fx.length, acc[1], acc[2]]);
    const bh = base[0], bs = Math.min(35, base[1]), as = Math.max(55, Math.min(95, acc[1] + 15));
    const vars = tone === "light" ? {
      "--bg": hsl(bh, bs * 0.6, 96), "--panel": hsl(bh, bs * 0.4, 99), "--panel-raised": hsl(bh, bs * 0.5, 93), "--border": hsl(bh, bs * 0.5, 84),
      "--text": hsl(bh, 25, 11), "--text-dim": hsl(bh, 12, 38), "--accent": hsl(acc[0], as, 42), "--accent-soft": hsl(acc[0], as * 0.7, 58),
      "--fx-a": hsl(fx[0][0], as, 55), "--fx-b": hsl(fx[1][0], as, 55), "--fx-c": hsl(fx[2][0], as, 58),
      "--user-bubble": hsl(acc[0], 40, 91), "--agent-bubble": hsl(bh, bs * 0.4, 99), "--success": "#1f9d61", "--danger": "#d93f3f", "--info": "#2f6fda",
    } : {
      "--bg": hsl(bh, bs, 5), "--panel": hsl(bh, bs * 0.9, 9), "--panel-raised": hsl(bh, bs * 0.8, 13), "--border": hsl(bh, bs * 0.7, 21),
      "--text": hsl(bh, 18, 94), "--text-dim": hsl(bh, 10, 66), "--accent": hsl(acc[0], as, 66), "--accent-soft": hsl(acc[0], as * 0.75, 78),
      "--fx-a": hsl(fx[0][0], as, 62), "--fx-b": hsl(fx[1][0], as, 60), "--fx-c": hsl(fx[2][0], as, 64),
      "--user-bubble": hsl(acc[0], 30, 15), "--agent-bubble": hsl(bh, bs * 0.9, 9), "--success": "#3ccf8e", "--danger": "#ff6470", "--info": "#5fb3ff",
    };
    const theme = { name: opts.name || "D'après mon fond", tone, vars, bg: "aucun",
      options: { glass: 0.72, blur: 18, radius: 16, glow: 0.5, shadow: 0.6, bgIntensity: 0.6, bubble: "bulles", bubbleRadius: 18 } };
    if (!window.ThemeKit) return theme;
    const r = await window.ThemeKit.save(theme);
    toast(r.error || "Couleurs adaptées à ton fond d'écran.", r.error ? "error" : "success");
    return theme;
  }

  async function setBlob(blob) { await put(blob); ls("wallpaperOn", "1"); ls("bgImage", null); await apply(); }
  window.Wallpaper = { apply, pick, clear, has, themeFromWallpaper, setBlob };
  apply();
})();
