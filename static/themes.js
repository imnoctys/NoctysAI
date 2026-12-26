// ===================================================================================
// Thèmes 100 % personnalisables : galerie, éditeur en direct, import/export, GitHub.
// - Tout thème (intégré ou perso) peut être « Personnalisé » : l'éditeur part de toutes ses valeurs.
// - Thèmes perso : enregistrés par le serveur (memory/themes.json), donc partagés avec l'IA,
//   qui peut en créer, en installer depuis GitHub et les appliquer (événement « agent-ui »).
// ===================================================================================
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const api = async (method, url, body) => (await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json();
  const root = document.documentElement;
  const VARS = [
    ["--bg", "Fond"], ["--panel", "Panneaux"], ["--panel-raised", "Panneaux en relief"], ["--border", "Bordures"],
    ["--text", "Texte"], ["--text-dim", "Texte secondaire"], ["--accent", "Accent"], ["--accent-soft", "Accent doux"],
    ["--fx-a", "Effet 1"], ["--fx-b", "Effet 2"], ["--fx-c", "Effet 3"],
    ["--success", "Succès"], ["--danger", "Erreur"], ["--info", "Information"],
    ["--user-bubble", "Tes messages"], ["--agent-bubble", "Messages de l'IA"],
  ];
  const BGS = [["", "Garder le fond actuel"], ["constellation", "Constellation"], ["nebuleuse", "Nébuleuse"], ["galaxie", "Galaxie"],
    ["hyperespace", "Hyperespace"], ["boreale", "Aurore boréale"], ["ondes", "Ondes"], ["particules", "Particules"], ["grille", "Grille rétro"],
    ["vagues", "Vagues"], ["tunnel", "Tunnel"], ["cubes", "Cubes 3D"], ["sphere", "Sphère 3D"], ["terrain", "Relief 3D"],
    ["adn", "Hélice 3D"], ["pluie", "Pluie numérique"], ["flux", "Courants"], ["bokeh", "Bokeh"], ["etoiles", "Étoiles calmes"],
    ["lave", "Lampe à lave"], ["neige", "Neige"], ["circuit", "Circuit"], ["orbites", "Orbites 3D"], ["feux", "Feux d'artifice"], ["vortex", "Vortex"], ["lucioles", "Lucioles"], ["anneau", "Anneau 3D"], ["dunes", "Dunes"], ["cristaux", "Cristaux"],
    ["vitre", "Pluie sur vitre"], ["meduses", "Méduses"], ["sakura", "Pétales de sakura"], ["voielactee", "Voie lactée"], ["eclairs", "Orage lointain"], ["synthsun", "Soleil synthwave"], ["fumee", "Fumée"], ["bulles", "Bulles"], ["ville", "Ville la nuit"], ["poussiere", "Poussière d'or"], ["glitch", "Glitch"], ["spirale", "Galaxie spirale"], ["plancton", "Plancton (suit la souris)"], ["ruban", "Rubans de soie"], ["matrice", "Houle de points 3D"], ["horloge", "Horloge céleste"],
    ["aurore", "Aurore"], ["aucun", "Aucun (fond uni)"]];
  const FONTS = [["", "Segoe UI (par défaut)"], ["'Inter', 'Segoe UI', sans-serif", "Inter"], ["'Bahnschrift', 'Segoe UI', sans-serif", "Bahnschrift"],
    ["'Cascadia Code', 'Consolas', monospace", "Cascadia (machine à écrire)"], ["Georgia, 'Times New Roman', serif", "Georgia (avec empattements)"],
    ["'Trebuchet MS', sans-serif", "Trebuchet"], ["system-ui, sans-serif", "Police du système"]];
  const OPTION_VARS = ["--r-l", "--r-m", "--r-s", "--font-sans", "--font-display", "--glass-blur", "--ui-lh", "--chat-w", "--sb-user",
    "--bubble-r", "--glow", "--shadow-k", "--bg-intensity", "--ui-ls"];
  const OPTION_ATTRS = ["data-bubble", "data-texture", "data-blur"];
  // Valeurs par défaut de toutes les options (aussi utilisées par la page Personnalisation)
  const DEFAULT_OPTIONS = { radius: 18, fontSize: 15, glass: 1, motion: 1, blur: 0, bgSpeed: 1, bgIntensity: 1, lineHeight: 1.65,
    density: 1, chatWidth: 780, sidebarWidth: 272, tilt: 0.5, glow: 0.5, shadow: 0.5, bubbleRadius: 18, letterSpacing: 0,
    bubble: "bulles", texture: "aucune" };
  let userThemes = [];
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (_) { return null; } };

  // ---------------- application ----------------
  function clearInline() {
    [...VARS.map(v => v[0]), ...OPTION_VARS].forEach(v => root.style.removeProperty(v));
    document.body.style.removeProperty("font-size");
    root.classList.remove("user-motion-off");
    OPTION_ATTRS.forEach(a => root.removeAttribute(a));
    const app = document.querySelector(".app");
    if (app) app.style.removeProperty("zoom");
    if (window.setBgSpeed) window.setBgSpeed(1);
    if (window.Tilt) window.Tilt.set(DEFAULT_OPTIONS.tilt);
  }

  // Pas de mode clair : un thème marqué clair (ancien, importé ou créé par l'IA) n'est pas appliqué
  const isLight = (t) => t && t.tone === "light";
  function applyUser(t, { persist = true } = {}) {
    if (!t) return;
    if (isLight(t)) { window.applyTheme && window.applyTheme("noir"); try { localStorage.removeItem("themeUser"); } catch (_) {} return; }
    const base = t.tone === "light" ? "light" : "noir";
    window.__applyBuiltin(base);
    clearInline();
    const v = t.vars || {};
    const set = (k, val) => val && root.style.setProperty(k, val);
    Object.entries(v).forEach(([k, val]) => set(k, val));
    // Couleurs absentes : déduites des autres pour que tout reste lisible
    const bg = v["--bg"], text = v["--text"], acc = v["--accent"];
    if (!v["--panel"]) set("--panel", `color-mix(in srgb, ${bg} 90%, ${text})`);
    if (!v["--panel-raised"]) set("--panel-raised", `color-mix(in srgb, ${bg} 82%, ${text})`);
    if (!v["--border"]) set("--border", `color-mix(in srgb, ${bg} 80%, ${text})`);
    if (!v["--text-dim"]) set("--text-dim", `color-mix(in srgb, ${text} 58%, ${bg})`);
    if (!v["--accent-soft"]) set("--accent-soft", `color-mix(in srgb, ${acc} 65%, ${text})`);
    ["--fx-a", "--fx-b", "--fx-c"].forEach((k, i) => { if (!v[k]) set(k, i === 0 ? acc : `color-mix(in srgb, ${acc} ${70 - i * 20}%, ${text})`); });
    if (!v["--user-bubble"]) set("--user-bubble", "var(--panel-raised)");
    if (!v["--agent-bubble"]) set("--agent-bubble", "var(--panel)");
    const o = t.options || {};
    if (o.glass != null && o.glass < 1) {
      const p = v["--panel"] || `color-mix(in srgb, ${bg} 90%, ${text})`;
      set("--panel", `color-mix(in srgb, ${p} ${Math.round(o.glass * 100)}%, transparent)`);
    }
    if (o.radius != null) { set("--r-l", o.radius + "px"); set("--r-m", Math.round(o.radius * 0.67) + "px"); set("--r-s", Math.round(o.radius * 0.45) + "px"); }
    if (o.font) { set("--font-sans", o.font); set("--font-display", o.font); }
    if (o.fontSize) document.body.style.fontSize = o.fontSize + "px";
    if (o.motion === 0) root.classList.add("user-motion-off");
    applyOptions(o);
    root.setAttribute("data-tone", t.tone || "dark");
    if (t.bg && window.setBackground) window.setBackground(t.bg);
    if (persist) store("themeUser", t.id);
    document.querySelectorAll(".th-card").forEach(c => c.classList.toggle("active", c.dataset.id === t.id));
  }

  // Options avancées (page Personnalisation) : variables CSS et attributs sur <html>
  function applyOptions(o) {
    const set = (k, val) => root.style.setProperty(k, val);
    if (o.blur != null) { set("--glass-blur", o.blur + "px"); if (o.blur > 0) root.setAttribute("data-blur", "1"); }
    if (o.lineHeight != null) set("--ui-lh", String(o.lineHeight));
    if (o.chatWidth != null) set("--chat-w", o.chatWidth + "px");
    if (o.sidebarWidth != null) set("--sb-user", o.sidebarWidth + "px");
    if (o.bubbleRadius != null) set("--bubble-r", o.bubbleRadius + "px");
    if (o.glow != null) set("--glow", String(o.glow));
    if (o.shadow != null) set("--shadow-k", String(o.shadow));
    if (o.bgIntensity != null) set("--bg-intensity", String(o.bgIntensity));
    if (o.letterSpacing) set("--ui-ls", o.letterSpacing + "em");
    if (o.bubble && o.bubble !== "bulles") root.setAttribute("data-bubble", o.bubble);
    if (o.texture && o.texture !== "aucune") root.setAttribute("data-texture", o.texture);
    const app = document.querySelector(".app");
    if (app && o.density && o.density !== 1) app.style.zoom = String(o.density);
    if (o.bgSpeed != null && window.setBgSpeed) window.setBgSpeed(o.bgSpeed);
    if (window.Tilt) window.Tilt.set(o.tilt != null ? o.tilt : DEFAULT_OPTIONS.tilt);
  }

  // Les thèmes intégrés passent par la fonction d'origine ; un thème perso est retiré proprement
  const builtinApply = window.applyTheme;
  window.__applyBuiltin = (id) => builtinApply(id);
  window.applyTheme = function (id) {
    if (String(id).startsWith("u-")) return applyUser(userThemes.find(t => t.id === id));
    store("themeUser", null);
    clearInline();
    builtinApply(id);
    document.querySelectorAll(".th-card").forEach(c => c.classList.toggle("active", c.dataset.id === id));
  };

  function builtins() { return (typeof THEMES !== "undefined" ? THEMES : []).filter(t => t.id !== "custom"); }

  // Valeurs complètes d'un thème intégré : on l'applique un instant et on lit les couleurs calculées
  function snapshot(id) {
    const prevUser = store("themeUser"), prev = store("theme");
    clearInline();
    builtinApply(id);
    const cs = getComputedStyle(root);
    const vars = {};
    VARS.forEach(([k]) => { const v = cs.getPropertyValue(k).trim(); if (v) vars[k] = toHex(v); });
    const meta = builtins().find(t => t.id === id) || {};
    if (prevUser) applyUser(userThemes.find(t => t.id === prevUser), { persist: false }); else builtinApply(prev || "noir");
    return { name: (meta.name || id) + " (perso)", tone: meta.tone || "dark", vars, bg: meta.bg || "", options: {} };
  }
  function toHex(v) {
    if (/^#[0-9a-f]{3,8}$/i.test(v)) return v;
    const c = document.createElement("canvas").getContext("2d");
    c.fillStyle = "#000"; c.fillStyle = v;
    return c.fillStyle.startsWith("#") ? c.fillStyle : v;
  }

  async function loadUser() {
    try { userThemes = (await api("GET", "/themes")).themes || []; } catch (_) { userThemes = []; }
    return userThemes;
  }

  // ---------------- galerie ----------------
  function preview(colors, fx) {
    const prev = mk("div", "theme-preview");
    prev.style.background = colors[0];
    if (fx) { prev.style.setProperty("--pa", fx[0]); prev.style.setProperty("--pb", fx[1]); prev.style.setProperty("--pc", fx[2]); prev.appendChild(mk("div", "tp-fx")); }
    const side = mk("div", "tp-side"); side.style.background = colors[1];
    const body = mk("div", "tp-body");
    const l1 = mk("div", "tp-line"); l1.style.background = colors[3];
    const l2 = mk("div", "tp-line short"); l2.style.background = colors[3];
    const bubble = mk("div", "tp-bubble"); bubble.style.background = colors[1];
    const b = mk("div", "tp-btn"); b.style.background = fx ? `linear-gradient(135deg, ${fx[0]}, ${fx[1]})` : colors[2];
    body.append(l1, l2, bubble, b);
    prev.append(side, body);
    return prev;
  }

  function card(t, user) {
    const colors = user ? [t.vars["--bg"], t.vars["--panel"] || t.vars["--bg"], t.vars["--accent"], t.vars["--text"]] : t.c;
    const fx = user ? (t.vars["--fx-a"] ? [t.vars["--fx-a"], t.vars["--fx-b"] || t.vars["--accent"], t.vars["--fx-c"] || t.vars["--text"]] : null) : t.fx;
    const c = mk("div", "th-card theme-card" + ((user ? t.bg : t.bg) ? " animated" : ""));
    c.dataset.id = t.id;
    const pick = mk("button", "th-pick"); pick.type = "button"; pick.title = "Appliquer " + t.name;
    pick.append(preview(colors, fx), mk("span", "", t.name));
    pick.addEventListener("click", () => {
      if (user) applyUser(t); else { window.applyTheme(t.id); if (t.bg && window.setBackground) window.setBackground(t.bg); }
      c.classList.remove("picked"); void c.offsetWidth; c.classList.add("picked");
    });
    const tools = mk("div", "th-tools");
    const edit = mk("button", "th-tool", "Personnaliser"); edit.type = "button";
    edit.addEventListener("click", () => openEditor(user ? JSON.parse(JSON.stringify(t)) : snapshot(t.id)));
    tools.appendChild(edit);
    if (user) {
      const exp = mk("button", "th-tool", "Exporter"); exp.type = "button";
      exp.addEventListener("click", () => download(t));
      const del = mk("button", "th-tool danger", "Supprimer"); del.type = "button";
      del.addEventListener("click", async () => {
        if (!confirm(`Supprimer le thème « ${t.name} » ?`)) return;
        await api("DELETE", "/themes/" + encodeURIComponent(t.id));
        if (store("themeUser") === t.id) window.applyTheme("noir");
        render();
      });
      tools.append(exp, del);
      if (t.source && t.source !== "éditeur") tools.appendChild(mk("span", "th-src", t.source.includes("github") ? "GitHub" : t.source));
    }
    c.append(pick, tools);
    const active = user ? store("themeUser") === t.id : !store("themeUser") && store("theme") === t.id;
    c.classList.toggle("active", active);
    return c;
  }

  function download(t) {
    const blob = new Blob([JSON.stringify({ name: t.name, tone: t.tone, vars: t.vars, bg: t.bg, options: t.options, author: t.author || "" }, null, 2)], { type: "application/json" });
    const a = mk("a"); a.href = URL.createObjectURL(blob); a.download = (t.name || "theme").replace(/[^\w\-]+/g, "-") + ".json"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  async function render() {
    const grid = $("#themes-grid");
    const head = $("#themes .themes-head");
    if (!$(".th-actions", head)) {
      const bar = mk("div", "th-actions");
      const neu = mk("button", "btn-sm", "Nouveau thème"); neu.type = "button";
      neu.addEventListener("click", () => openEditor({ ...snapshot(store("theme") || "noir"), name: "Mon thème" }));
      const file = mk("input"); file.type = "file"; file.accept = ".json,application/json"; file.hidden = true;
      const imp = mk("button", "btn-secondary btn-sm", "Importer un .json"); imp.type = "button";
      imp.addEventListener("click", () => file.click());
      file.addEventListener("change", async () => {
        const f = file.files[0]; file.value = "";
        if (!f) return;
        try {
          const data = JSON.parse(await f.text());
          const list = Array.isArray(data.themes) ? data.themes : [data];
          for (const t of list) { const r = await api("POST", "/themes", { ...t, source: "fichier " + f.name }); toast(r.error || r.result, r.error ? "error" : "success"); }
          render();
        } catch (e) { toast("Ce fichier n'est pas un thème valide.", "error"); }
      });
      const gh = mk("button", "btn-secondary btn-sm", "Depuis GitHub"); gh.type = "button";
      gh.addEventListener("click", async () => {
        const url = prompt("Lien GitHub d'un thème (dépôt, dossier ou fichier .json ; les thèmes VS Code marchent aussi) :");
        if (!url) return;
        gh.disabled = true; gh.textContent = "Installation…";
        const r = await api("POST", "/themes/github", { url });
        gh.disabled = false; gh.textContent = "Depuis GitHub";
        toast(r.error || r.result + (r.errors?.length ? " (" + r.errors.length + " fichier(s) ignoré(s))" : ""), r.error || !r.installed?.length ? "error" : "success");
        render();
      });
      const rnd = mk("button", "btn-sm tg-surprise", "✦ Surprends-moi"); rnd.type = "button";
      rnd.title = "Applique un modèle complet au hasard (clique encore pour un autre)";
      rnd.addEventListener("click", () => surprise());
      const ai = mk("button", "btn-sm tg-ai", "✨ Créer avec l'IA"); ai.type = "button";
      ai.title = "Décris une ambiance : l'IA conçoit le thème complet (couleurs, fond animé, matière)";
      ai.addEventListener("click", () => aiCreate());
      const fromImg = mk("button", "btn-secondary btn-sm", "🖼 Depuis une image"); fromImg.type = "button";
      fromImg.title = "Ton image ou ta vidéo devient le fond d'écran, et les couleurs de l'app s'y accordent";
      fromImg.addEventListener("click", async () => {
        if (!window.Wallpaper) return;
        if (await window.Wallpaper.pick()) { await window.Wallpaper.themeFromWallpaper(); await loadUser(); if ($("#themes.visible")) paintGallery($("#themes-grid")); }
      });
      bar.append(ai, fromImg, rnd, neu, imp, gh, file);
      head.insertBefore(bar, head.lastElementChild);
    }
    // Galerie : tout s'affiche tout de suite (les thèmes intégrés), « Mes thèmes » arrive dès qu'ils sont chargés
    paintGallery(grid);
    loadUser().then(() => { if ($("#themes.visible")) paintGallery(grid); });
  }

  const BG_LABEL = (id) => (BGS.find(([k]) => k === id) || [, ""])[1] || "";
  let galleryFilter = "all", galleryQuery = "";

  function miniUI(V, fx, tone) {
    const m = mk("div", "tg-mock" + (tone === "light" ? " light" : ""));
    m.style.setProperty("--m-bg", V.bg); m.style.setProperty("--m-panel", V.panel); m.style.setProperty("--m-border", V.border);
    m.style.setProperty("--m-text", V.text); m.style.setProperty("--m-dim", V.dim); m.style.setProperty("--m-acc", V.accent);
    m.style.setProperty("--m-user", V.user); m.style.setProperty("--m-agent", V.agent);
    if (fx) { m.style.setProperty("--m-a", fx[0]); m.style.setProperty("--m-b", fx[1]); m.style.setProperty("--m-c", fx[2]); m.classList.add("fx"); }
    m.innerHTML = '<i class="tg-rail"><b></b><b></b><b></b></i><i class="tg-u"></i><i class="tg-a"><b></b><b></b><b></b></i><i class="tg-bar"><b></b></i>';
    return m;
  }

  const THREE_D = new Set(["constellation", "galaxie", "hyperespace", "vagues", "tunnel", "grille", "cubes", "sphere", "terrain", "adn", "orbites", "vortex", "anneau", "spirale", "matrice", "synthsun", "voielactee", "ville"]);
  function entryOf(t, kind) {
    if (kind === "builtin") {
      const [bg, panel, accent, text] = t.c;
      return { id: t.id, name: t.name, tone: t.tone || "dark", bg: t.bg || "", fx: t.fx || null, kind,
        black: ["obsidienne", "graphite", "contraste"].includes(t.id),
        V: { bg, panel, border: `color-mix(in srgb, ${panel} 70%, ${text})`, text, dim: `color-mix(in srgb, ${text} 55%, ${bg})`,
             accent, user: `color-mix(in srgb, ${panel} 75%, ${accent})`, agent: panel } };
    }
    const v = t.vars || {};
    const bg = v["--bg"] || "#0b0b0f", text = v["--text"] || "#eee", accent = v["--accent"] || "#8f7dff";
    return { id: t.id, name: t.name, tone: t.tone || "dark", bg: t.bg || "", kind, desc: t.desc || "", src: t, black: !!t.black, dev: !!t.dev,
      fx: v["--fx-a"] ? [v["--fx-a"], v["--fx-b"] || accent, v["--fx-c"] || text] : null,
      V: { bg, panel: v["--panel"] || `color-mix(in srgb, ${bg} 88%, ${text})`, border: v["--border"] || `color-mix(in srgb, ${bg} 75%, ${text})`,
           text, dim: v["--text-dim"] || `color-mix(in srgb, ${text} 55%, ${bg})`, accent,
           user: v["--user-bubble"] || `color-mix(in srgb, ${bg} 80%, ${accent})`, agent: v["--agent-bubble"] || v["--panel"] || bg } };
  }

  function isActive(e) {
    const uid = store("themeUser");
    return e.kind === "builtin" ? !uid && store("theme") === e.id : uid === e.id;
  }

  function galleryCard(e) {
    const c = mk("div", "tg-card th-card" + (isActive(e) ? " active" : ""));
    c.dataset.id = e.id;
    const pick = mk("button", "tg-pick");
    pick.type = "button";
    pick.setAttribute("aria-label", "Appliquer le thème " + e.name);
    pick.appendChild(miniUI(e.V, e.fx, e.tone));
    const info = mk("div", "tg-info");
    const name = mk("strong", "", e.name);
    const meta = mk("span", "tg-meta", [e.tone === "light" ? "clair" : "sombre", e.bg && e.bg !== "aucun" ? BG_LABEL(e.bg) : "sans animation"].filter(Boolean).join(" · "));
    info.append(name, meta);
    pick.appendChild(info);
    // Aperçu en direct au survol (thèmes intégrés) : on l'essaie, on revient à l'ancien en sortant sans cliquer
    if (e.kind === "builtin") {
      let hov = null, prev = null;
      pick.addEventListener("mouseenter", () => {
        if (store("themeUser") || localStorage.getItem("themePreview") === "0") return;
        hov = setTimeout(() => {
          prev = { theme: document.documentElement.getAttribute("data-theme"), bg: localStorage.getItem("bgMode") };
          root.setAttribute("data-theme", e.id);
          if (e.bg && window.setBackground) window.setBackground(e.bg);
        }, 450);
      });
      pick.addEventListener("mouseleave", () => {
        clearTimeout(hov);
        if (!prev) return;
        root.setAttribute("data-theme", prev.theme || "noir");
        if (prev.bg && window.setBackground) window.setBackground(prev.bg);
        prev = null;
      });
      pick.addEventListener("click", () => { prev = null; clearTimeout(hov); }, true);
    }
    pick.addEventListener("click", () => {
      if (e.kind === "builtin") { window.applyTheme(e.id); if (e.bg && window.setBackground) window.setBackground(e.bg); }
      else applyUser(e.src);
      document.querySelectorAll(".tg-card").forEach(x => x.classList.toggle("active", x.dataset.id === e.id));
      c.classList.remove("picked"); void c.offsetWidth; c.classList.add("picked");
    });
    const tools = mk("div", "tg-tools");
    const edit = mk("button", "tg-tool", "Personnaliser");
    edit.type = "button";
    edit.title = "Ouvrir ce thème dans Personnalisation pour tout régler";
    edit.addEventListener("click", () => openEditor(e.kind === "builtin" ? snapshot(e.id) : JSON.parse(JSON.stringify({ ...e.src, presetId: undefined }))));
    tools.appendChild(edit);
    if (e.kind === "user") {
      const exp = mk("button", "tg-tool", "Exporter"); exp.type = "button";
      exp.addEventListener("click", () => download(e.src));
      const del = mk("button", "tg-tool danger", "Supprimer"); del.type = "button";
      del.addEventListener("click", async () => {
        if (!confirm(`Supprimer le thème « ${e.name} » ?`)) return;
        await api("DELETE", "/themes/" + encodeURIComponent(e.id));
        if (store("themeUser") === e.id) window.applyTheme("noir");
        await loadUser(); paintGallery($("#themes-grid"));
      });
      tools.append(exp, del);
    }
    c.append(pick, tools);
    return c;
  }

  function paintGallery(grid) {
    grid.innerHTML = "";
    grid.classList.add("tg-grid-host");
    // Barre : recherche + filtres
    const bar = mk("div", "tg-bar-top");
    const q = mk("input", "tg-search");
    q.type = "search"; q.placeholder = "Chercher un thème (néon, océan, noir…)"; q.value = galleryQuery;
    q.setAttribute("aria-label", "Chercher un thème");
    const chips = mk("div", "tg-chips");
    [["all", "Tous"], ["mine", "Mes thèmes"], ["black", "Noirs"], ["dev", "Palettes célèbres"], ["presets", "Modèles complets"], ["dark", "Sombres"], ["animated", "Animés"], ["3d", "3D"]].forEach(([k, label]) => {
      const b = mk("button", "tg-chip" + (galleryFilter === k ? " on" : ""), label);
      b.type = "button";
      b.addEventListener("click", () => { galleryFilter = k; paintGallery(grid); });
      chips.appendChild(b);
    });
    bar.append(q, chips);
    grid.appendChild(bar);
    const body = mk("div", "tg-body");
    grid.appendChild(body);

    const groups = [
      ["mine", "Mes thèmes", "créés par toi ou par l'IA, importés ou installés depuis GitHub", userThemes.map(t => entryOf(t, "user"))],
      ["presets", "Noirs", "tout en noir et nuances de noir : sobres, lisibles, reposants", (window.THEME_PRESETS || []).filter(t => t.black).map(t => entryOf(t, "preset"))],
      ["presets", "Palettes célèbres", "les thèmes préférés des développeurs : Dracula, Nord, Catppuccin, Tokyo Night…", (window.THEME_PRESETS || []).filter(t => t.dev).map(t => entryOf(t, "preset"))],
      ["presets", "Modèles complets", "couleurs, fond animé, police, bulles et texture réglés ensemble", (window.THEME_PRESETS || []).filter(t => !t.black && !t.dev).map(t => entryOf(t, "preset"))],
      ["builtin", "Nouveaux thèmes", "espace, nature de nuit, villes, matières, ambiances et saisons, chacun avec son fond animé", builtins().filter(t => t.isNew).map(t => entryOf(t, "builtin"))],
      ["builtin", "Thèmes animés", "noir profond, couleurs vives et fond animé assorti", builtins().filter(t => t.bg && !t.isNew).map(t => entryOf(t, "builtin"))],
      ["builtin", "Thèmes classiques", "gardent le fond animé que tu as choisi", builtins().filter(t => !t.bg).map(t => entryOf(t, "builtin"))],
    ];
    const match = (e) => {
      if (galleryFilter === "dark" && e.tone === "light") return false;
      if (e.tone === "light") return false;   // pas de mode clair
      if (galleryFilter === "animated" && (!e.bg || e.bg === "aucun")) return false;
      if (galleryFilter === "black" && !e.black) return false;
      if (galleryFilter === "dev" && !e.dev) return false;
      if (galleryFilter === "3d" && !THREE_D.has(e.bg)) return false;
      const text = (galleryQuery || "").trim().toLowerCase();
      return !text || [e.name, e.desc, BG_LABEL(e.bg), e.tone === "light" ? "clair" : "sombre"].join(" ").toLowerCase().includes(text);
    };
    let shown = 0;
    groups.forEach(([kind, title, sub, list]) => {
      if (galleryFilter === "mine" && kind !== "mine") return;
      if (galleryFilter === "presets" && kind !== "presets") return;
      const items = list.filter(match);
      if (!items.length && !(kind === "mine" && galleryFilter === "mine")) return;
      const sec = mk("section", "tg-section");
      const h = mk("div", "tg-section-head");
      h.append(mk("h3", "", title), mk("span", "", sub), mk("em", "", String(items.length)));
      const g = mk("div", "tg-grid");
      items.forEach(e => g.appendChild(galleryCard(e)));
      if (!items.length) g.appendChild(mk("p", "tg-empty", "Aucun thème à toi pour l'instant : « Personnaliser » sur n'importe quel thème pour créer le tien."));
      sec.append(h, g);
      body.appendChild(sec);
      shown += items.length;
    });
    if (!shown && galleryFilter !== "mine") body.appendChild(mk("p", "tg-empty", "Aucun thème ne correspond à cette recherche."));
    q.addEventListener("input", () => {
      galleryQuery = q.value;
      const pos = q.selectionStart;
      paintGallery(grid);
      const nq = grid.querySelector(".tg-search");
      nq.focus(); nq.setSelectionRange(pos, pos);
    });
  }
  window.renderThemesV2 = render;

  // ---------------- éditeur (panneau à droite, aperçu en direct sur toute l'app) ----------------
  let draft = null, before = null;
  function openEditor(t) {
    // L'édition complète se fait dans la page Personnalisation (toutes les options, aperçu, image de fond)
    if (window.openStudio) { $("#themes")?.classList.remove("visible"); return window.openStudio(t); }
    before = { user: store("themeUser"), theme: store("theme") };
    draft = { name: t.name || "Mon thème", tone: t.tone || "dark", vars: { ...(t.vars || {}) }, bg: t.bg || "", options: { radius: 18, fontSize: 15, glass: 1, motion: 1, ...(t.options || {}) }, id: t.id };
    $("#themes").classList.remove("visible");
    let ed = $("#theme-editor");
    if (!ed) { ed = mk("aside", "theme-editor"); ed.id = "theme-editor"; ed.setAttribute("aria-label", "Éditeur de thème"); document.body.appendChild(ed); }
    ed.innerHTML = "";
    const head = mk("div", "te-head");
    const name = mk("input", "te-name"); name.value = draft.name; name.setAttribute("aria-label", "Nom du thème");
    name.addEventListener("input", () => { draft.name = name.value; });
    head.append(name);
    const body = mk("div", "te-body");
    const group = (title) => { const g = mk("section", "te-group"); g.appendChild(mk("h4", "", title)); body.appendChild(g); return g; };
    const live = () => applyUser({ ...draft, id: "u-apercu" }, { persist: false });

    const g1 = group("Couleurs");
    const grid = mk("div", "te-colors");
    VARS.forEach(([k, label]) => {
      const row = mk("label", "te-color");
      const pick = mk("input"); pick.type = "color";
      const hex = mk("input", "te-hex"); hex.spellcheck = false;
      const cur = draft.vars[k] || "";
      pick.value = /^#[0-9a-f]{6}$/i.test(cur) ? cur : (/^#[0-9a-f]{8}$/i.test(cur) ? cur.slice(0, 7) : "#888888");
      hex.value = cur; hex.placeholder = "auto";
      pick.addEventListener("input", () => { hex.value = pick.value; draft.vars[k] = pick.value; live(); });
      hex.addEventListener("change", () => { const v = hex.value.trim(); if (!v) delete draft.vars[k]; else draft.vars[k] = v; if (/^#[0-9a-f]{6}$/i.test(v)) pick.value = v; live(); });
      row.append(pick, mk("span", "", label), hex);
      grid.appendChild(row);
    });
    g1.appendChild(grid);
    const tone = mk("div", "seg-switch");
    [["dark", "Sombre"]].forEach(([v, l]) => {
      const b = mk("button", draft.tone === v ? "on" : "", l); b.type = "button";
      b.addEventListener("click", () => { draft.tone = v; tone.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); live(); });
      tone.appendChild(b);
    });
    g1.appendChild(tone);

    const g2 = group("Fond animé");
    const bg = mk("select", "sys-select");
    BGS.forEach(([v, l]) => bg.appendChild(new Option(l, v, false, v === draft.bg)));
    bg.addEventListener("change", () => { draft.bg = bg.value; live(); });
    g2.appendChild(bg);

    const slider = (g, label, key, min, max, step, fmt) => {
      const row = mk("label", "te-slider");
      const r = mk("input"); r.type = "range"; r.min = min; r.max = max; r.step = step; r.value = draft.options[key];
      const out = mk("b", "", fmt(+r.value));
      r.addEventListener("input", () => { draft.options[key] = +r.value; out.textContent = fmt(+r.value); live(); });
      row.append(mk("span", "", label), r, out);
      g.appendChild(row);
    };
    const g3 = group("Forme et matière");
    slider(g3, "Arrondis", "radius", 0, 32, 1, v => v + " px");
    slider(g3, "Opacité des panneaux", "glass", 0.4, 1, 0.05, v => v >= 1 ? "opaques" : Math.round(v * 100) + " %");
    const g4 = group("Texte");
    const font = mk("select", "sys-select");
    FONTS.forEach(([v, l]) => font.appendChild(new Option(l, v, false, v === (draft.options.font || ""))));
    font.addEventListener("change", () => { if (font.value) draft.options.font = font.value; else delete draft.options.font; live(); });
    g4.appendChild(font);
    slider(g4, "Taille du texte", "fontSize", 12, 19, 0.5, v => v + " px");
    const g5 = group("Animations");
    const mo = mk("div", "seg-switch");
    [[1, "Activées"], [0, "Coupées"]].forEach(([v, l]) => {
      const b = mk("button", draft.options.motion === v ? "on" : "", l); b.type = "button";
      b.addEventListener("click", () => { draft.options.motion = v; mo.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); live(); });
      mo.appendChild(b);
    });
    g5.appendChild(mo);

    const foot = mk("div", "te-foot");
    const cancel = mk("button", "ghost-btn btn-sm", "Annuler"); cancel.type = "button";
    cancel.addEventListener("click", () => closeEditor(true));
    const exp = mk("button", "btn-secondary btn-sm", "Exporter"); exp.type = "button";
    exp.addEventListener("click", () => download(draft));
    const save = mk("button", "btn-sm", "Enregistrer et appliquer"); save.type = "button";
    save.addEventListener("click", async () => {
      const r = await api("POST", "/themes", { ...draft, id: draft.id && draft.id !== "u-apercu" ? draft.id : undefined, source: "éditeur" });
      if (r.error) return toast(r.error, "error");
      toast(r.result, "success");
      await loadUser();
      applyUser(r.theme);
      closeEditor(false);
    });
    foot.append(cancel, exp, save);
    ed.append(head, body, foot);
    requestAnimationFrame(() => ed.classList.add("open"));
    live();
    name.focus();
  }
  function closeEditor(revert) {
    const ed = $("#theme-editor");
    if (ed) ed.classList.remove("open");
    if (revert && before) {
      if (before.user) applyUser(userThemes.find(t => t.id === before.user)); else window.applyTheme(before.theme || "noir");
    }
    draft = null;
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("#theme-editor.open")) closeEditor(true); });

  // ---------------- boîte à outils pour la page Personnalisation ----------------
  // « Créer avec l'IA » : une phrase → un thème complet
  const AI_IDEAS = ["Forêt la nuit, apaisant, vert sapin et or", "Cyberpunk néon rose et cyan sous la pluie", "Café parisien le matin, chaleureux et clair",
    "Océan profond, bioluminescence", "Coucher de soleil sur Mars", "Bureau minimaliste japonais, clair et zen", "Studio d'enregistrement années 70"];
  function aiCreate() {
    $(".tg-ai-pop")?.remove();
    const grid = $("#themes-grid");
    const pop = mk("div", "tg-ai-pop");
    const ta = mk("textarea"); ta.rows = 2; ta.placeholder = "Décris l'ambiance : lieu, saison, couleurs, sensation… (ex. « forêt la nuit, apaisant, vert et or »)";
    const ideas = mk("div", "tg-ai-ideas");
    AI_IDEAS.forEach(t => { const c = mk("button", "tg-chip", t); c.type = "button"; c.addEventListener("click", () => { ta.value = t; ta.focus(); }); ideas.appendChild(c); });
    const row = mk("div", "tg-ai-row");
    const state = mk("span", "hint", "Le modèle actif conçoit le thème ; un garde-fou corrige les contrastes illisibles.");
    const cancel = mk("button", "btn-secondary btn-sm", "Annuler"); cancel.type = "button";
    const go = mk("button", "btn-sm", "✨ Créer le thème"); go.type = "button";
    row.append(state, cancel, go);
    pop.append(mk("h3", "", "Créer un thème avec l'IA"), ta, ideas, row);
    grid.prepend(pop);
    ta.focus();
    cancel.addEventListener("click", () => pop.remove());
    const run = async () => {
      const d = ta.value.trim();
      if (!d) { ta.focus(); return; }
      go.disabled = true; go.textContent = "Conception…"; state.textContent = "L'IA choisit les couleurs, le fond et la matière (10 à 40 s)…";
      pop.classList.add("busy");
      const r = await api("POST", "/themes/generate", { description: d });
      pop.classList.remove("busy");
      go.disabled = false; go.textContent = "✨ Créer le thème";
      if (r.error) { state.textContent = r.error; toast(r.error, "error"); return; }
      await loadUser();
      applyUser(r.theme);
      toast(r.result + " Il est dans « Mes thèmes », modifiable.", "success");
      paintGallery(grid);
    };
    go.addEventListener("click", run);
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); run(); } });
  }
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Thème", icon: "✨", label: "Créer un thème avec l'IA (décris une ambiance)", run: () => { window.openThemes ? openThemes() : document.getElementById("theme-btn")?.click(); setTimeout(aiCreate, 350); } },
    { group: "Thème", icon: "🖼", label: "Fond d'écran perso (image ou vidéo) + couleurs assorties", run: async () => { if (await window.Wallpaper?.pick()) await window.Wallpaper.themeFromWallpaper(); } },
  ]);

  // « Surprends-moi » : un modèle complet au hasard, jamais deux fois le même de suite
  function surprise() {
    const list = (window.THEME_PRESETS || []);
    if (!list.length) return;
    let cur = store("themeUser");
    let pick;
    do { pick = list[Math.floor(Math.random() * list.length)]; } while (list.length > 1 && pick.id === cur);
    applyUser(pick);
    toast(`Thème : ${pick.name}`, "success");
    if ($("#themes.visible")) paintGallery($("#themes-grid"));
  }
  window.surpriseTheme = surprise;
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Thème", icon: "✦", label: "Surprends-moi : un thème au hasard", run: surprise },
  ]);

  window.ThemeKit = {
    VARS, BGS, FONTS, DEFAULT_OPTIONS, applyUser, snapshot, toHex, download, builtins,
    loadUser, users: () => userThemes.filter(t => !isLight(t)),
    current: () => {
      const uid = store("themeUser");
      const u = uid && (userThemes.find(t => t.id === uid) || (window.THEME_PRESETS || []).find(t => t.id === uid));
      if (u) return JSON.parse(JSON.stringify(u));
      return snapshot(store("theme") || "noir");
    },
    save: async (draft) => {
      const r = await api("POST", "/themes", { ...draft, source: draft.source || "personnalisation" });
      if (!r.error) { await loadUser(); applyUser(r.theme); }
      return r;
    },
    remove: async (id) => { const r = await api("DELETE", "/themes/" + encodeURIComponent(id)); await loadUser(); return r; },
    revert: () => {
      const uid = store("themeUser");
      const u = uid && (userThemes.find(t => t.id === uid) || (window.THEME_PRESETS || []).find(t => t.id === uid));
      if (u) applyUser(u); else window.applyTheme(store("theme") || "noir");
    },
  };

  // ---------------- l'IA agit sur les thèmes ----------------
  window.addEventListener("agent-ui", async (e) => {
    const m = e.detail || {};
    if (m.action === "themes_changed") { await loadUser(); if ($("#themes.visible")) render(); }
    if (m.action === "theme_apply" && m.id) {
      await loadUser();
      const u = userThemes.find(t => t.id === m.id) || (window.THEME_PRESETS || []).find(t => t.id === m.id);
      if (u) applyUser(u);
      else if (builtins().some(t => t.id === m.id)) { window.applyTheme(m.id); const b = builtins().find(t => t.id === m.id); if (b?.bg && window.setBackground) window.setBackground(b.bg); }
      toast("Thème changé par l'IA.", "success");
    }
  });

  // Au démarrage : reprend le thème perso choisi
  (async () => {
    const id = store("themeUser");
    if (!id) return;
    await loadUser();
    const t = userThemes.find(x => x.id === id) || (window.THEME_PRESETS || []).find(x => x.id === id);
    if (t) applyUser(t); else store("themeUser", null);
  })();
})();
