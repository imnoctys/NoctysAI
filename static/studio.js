// ===================================================================================
// Personnalisation : studio de thème en direct (toutes les couleurs, fond, matière, texte, mise en page,
// bulles, 3D), image de fond perso, palettes générées, et le code de l'IA avec ses auto-modifications.
// ===================================================================================
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (_) { return null; } };
  const panel = $("#panel-code");
  if (!panel) return;
  let draft = null, dirty = false, built = false;
  let activeSec = "Modèles complets", query = "", presetFilter = "tous";
  const SEC_ICON = { "Modèles complets": "✦", "Point de départ": "◐", "Couleurs": "●", "Fond": "✺", "Matière et formes": "◇",
    "Texte": "Aa", "Mise en page": "▥", "Messages": "💬", "3D et animations": "⟳", "Voix, avatar, écrans": "🎙" };

  // ---------------- image de fond personnelle (gardée dans ce navigateur) ----------------
  function applyBgImage() {
    if (window.Wallpaper) return window.Wallpaper.apply();   // image ou vidéo, en pleine qualité (IndexedDB)
    let layer = $("#user-bg");
    const img = store("bgImage");
    if (!img) { if (layer) layer.remove(); document.documentElement.classList.remove("has-user-bg"); return; }
    if (!layer) { layer = mk("div"); layer.id = "user-bg"; layer.setAttribute("aria-hidden", "true"); document.body.prepend(layer); }
    layer.style.backgroundImage = `url("${img}")`;
    layer.style.setProperty("--ub-blur", (store("bgImageBlur") || 0) + "px");
    layer.style.setProperty("--ub-dim", store("bgImageDim") || 0.55);
    document.documentElement.classList.add("has-user-bg");
  }
  applyBgImage();

  // ---------------- couleurs utiles ----------------
  const hexToHsl = (hex) => {
    let h = hex.replace("#", ""); if (h.length === 3) h = [...h].map(c => c + c).join("");
    const r = parseInt(h.slice(0, 2), 16) / 255, g = parseInt(h.slice(2, 4), 16) / 255, b = parseInt(h.slice(4, 6), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    let hh = 0, s = 0;
    if (max !== min) {
      const d = max - min; s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      hh = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4; hh *= 60;
    }
    return [hh, s * 100, l * 100];
  };
  const hsl = (h, s, l) => {
    s /= 100; l /= 100; h = ((h % 360) + 360) % 360;
    const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))).toString(16).padStart(2, "0");
    return "#" + f(0) + f(8) + f(4);
  };
  // Palette complète et lisible à partir d'une seule couleur d'accent
  function paletteFrom(accent, tone, mood) {
    const [h, s] = hexToHsl(accent);
    const sat = Math.max(35, Math.min(95, s));
    const shift = { analogue: 30, complementaire: 180, triade: 120 }[mood] || 30;
    if (tone === "light") {
      return { "--bg": hsl(h, 25, 97), "--panel": hsl(h, 20, 100), "--panel-raised": hsl(h, 22, 94), "--border": hsl(h, 16, 86),
        "--text": hsl(h, 25, 12), "--text-dim": hsl(h, 10, 42), "--accent": hsl(h, sat, 48), "--accent-soft": hsl(h, sat * 0.7, 62),
        "--fx-a": hsl(h, sat, 55), "--fx-b": hsl(h + shift, sat, 58), "--fx-c": hsl(h - shift, sat * 0.8, 60),
        "--success": "#1f9d61", "--danger": "#d93f3f", "--info": hsl(205, 75, 45), "--user-bubble": hsl(h, 35, 92), "--agent-bubble": hsl(h, 20, 100) };
    }
    return { "--bg": hsl(h, 30, 4), "--panel": hsl(h, 22, 8), "--panel-raised": hsl(h, 20, 12), "--border": hsl(h, 16, 18),
      "--text": hsl(h, 20, 93), "--text-dim": hsl(h, 10, 62), "--accent": hsl(h, sat, 66), "--accent-soft": hsl(h, sat * 0.7, 78),
      "--fx-a": hsl(h, sat, 62), "--fx-b": hsl(h + shift, sat, 60), "--fx-c": hsl(h - shift, sat * 0.85, 64),
      "--success": "#3ccf8e", "--danger": "#ff6470", "--info": hsl(200, 85, 65), "--user-bubble": hsl(h, 28, 14), "--agent-bubble": hsl(h, 22, 8) };
  }

  // ---------------- état ----------------
  function live() {
    if (!draft) return;
    ThemeKit.applyUser({ ...draft, id: "u-apercu" }, { persist: false });
    dirty = true;
    $("#studio-state").textContent = "Changements appliqués en direct, pas encore enregistrés.";
    $("#studio-state").classList.add("dirty");
    renderPreview();
  }
  function loadDraft(t) {
    draft = { name: t.name || "Mon thème", tone: "dark", vars: { ...(t.vars || {}) }, bg: t.bg || "",
      options: { ...ThemeKit.DEFAULT_OPTIONS, ...(t.options || {}) }, id: String(t.id || "").startsWith("u-") ? t.id : undefined };
    $("#studio-name").value = draft.name;
  }

  // ---------------- contrôles ----------------
  function section(title, hint, open) {
    const d = mk("details", "st-sec");
    d.dataset.sec = title;
    d.open = true;
    const sum = mk("summary");
    sum.append(mk("b", "", title));
    if (hint) sum.append(mk("span", "", hint));
    sum.addEventListener("click", (e) => e.preventDefault());   // les sections s'ouvrent depuis la navigation
    d.appendChild(sum);
    const body = mk("div", "st-body");
    d.appendChild(body);
    $("#studio-controls").appendChild(d);
    return body;
  }
  // Navigation : une section à la fois, et une recherche dans tous les réglages
  function buildNav() {
    const box = $("#studio-controls");
    const nav = mk("div", "st-nav2");
    const search = mk("input", "st-search"); search.type = "search"; search.placeholder = "Chercher un réglage (ex. police, flou, bulles, fond)…";
    search.setAttribute("aria-label", "Chercher un réglage"); search.value = query;
    search.addEventListener("input", () => { query = search.value.trim().toLowerCase(); applyNav(); });
    const tabs = mk("div", "st-tabs"); tabs.setAttribute("role", "tablist");
    box.querySelectorAll(".st-sec").forEach(sec => {
      const t = sec.dataset.sec;
      const b = mk("button", "st-tab"); b.type = "button"; b.setAttribute("role", "tab"); b.dataset.sec = t;
      b.append(mk("span", "st-tab-ic", SEC_ICON[t] || "•"), mk("span", "", t.replace("Matière et formes", "Matière").replace("3D et animations", "3D").replace("Voix, avatar, écrans", "Voix & écrans")));
      b.addEventListener("click", () => { activeSec = t; query = ""; search.value = ""; applyNav(); box.scrollIntoView({ block: "start", behavior: "smooth" }); });
      tabs.appendChild(b);
    });
    nav.append(search, tabs);
    box.prepend(nav);
    applyNav();
  }
  function applyNav() {
    const box = $("#studio-controls");
    box.classList.toggle("searching", !!query);
    box.querySelectorAll(".st-tab").forEach(b => { const on = !query && b.dataset.sec === activeSec; b.classList.toggle("on", on); b.setAttribute("aria-selected", on ? "true" : "false"); });
    let any = false;
    box.querySelectorAll(".st-sec").forEach(sec => {
      if (!query) { sec.hidden = sec.dataset.sec !== activeSec; sec.querySelectorAll("[data-hid]").forEach(x => { x.hidden = false; delete x.dataset.hid; }); return; }
      let n = 0;
      sec.querySelectorAll(".st-slider, .st-choice, .st-color, .st-preset, .st-swatch, .st-bg, .st-tile").forEach(row => {
        const hit = row.textContent.toLowerCase().includes(query) || (row.title || "").toLowerCase().includes(query);
        row.hidden = !hit; if (!hit) row.dataset.hid = "1"; else { delete row.dataset.hid; n++; }
      });
      const titleHit = sec.dataset.sec.toLowerCase().includes(query);
      if (titleHit) sec.querySelectorAll("[data-hid]").forEach(x => { x.hidden = false; delete x.dataset.hid; });
      sec.hidden = !(n || titleHit); any = any || !sec.hidden;
    });
    let empty = box.querySelector(".st-noresult");
    if (query && !any) { if (!empty) { empty = mk("p", "st-noresult hint"); box.appendChild(empty); } empty.textContent = `Aucun réglage ne contient « ${query} ».`; }
    else if (empty) empty.remove();
  }
  function slider(box, label, key, min, max, step, fmt) {
    const row = mk("label", "st-slider");
    const r = mk("input"); r.type = "range"; r.min = min; r.max = max; r.step = step; r.value = draft.options[key];
    const out = mk("b", "", fmt(+r.value));
    r.addEventListener("input", () => { draft.options[key] = +r.value; out.textContent = fmt(+r.value); live(); });
    row.append(mk("span", "", label), r, out);
    box.appendChild(row);
  }
  function choice(box, label, key, items, target = "options") {
    const row = mk("div", "st-choice");
    row.appendChild(mk("span", "", label));
    const seg = mk("div", "seg-switch");
    const cur = target === "root" ? draft[key] : draft.options[key];
    items.forEach(([v, l]) => {
      const b = mk("button", v === cur ? "on" : "", l); b.type = "button";
      b.addEventListener("click", () => {
        if (target === "root") draft[key] = v; else draft.options[key] = v;
        seg.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
        live();
      });
      seg.appendChild(b);
    });
    row.appendChild(seg);
    box.appendChild(row);
  }

  function build() {
    const box = $("#studio-controls");
    box.innerHTML = "";

    // 0. Modèles complets : couleurs + fond + matière + texte + bulles, en un clic
    const sp = section("Modèles complets", `${(window.THEME_PRESETS || []).length} ambiances prêtes : tout est réglé, tout reste modifiable`, true);
    const bar = mk("div", "stp-bar");
    const FILTERS = [["tous", "Tous"], ["sombre", "Sombres"], ["anime", "Fond animé"], ["sobre", "Sobres"]];
    const pass = (p) => presetFilter === "tous" || (presetFilter === "sombre" && p.tone !== "light") || (presetFilter === "clair" && p.tone === "light")
      || (presetFilter === "anime" && p.bg && p.bg !== "aucun" && (p.options.bgIntensity ?? 1) > 0.3)
      || (presetFilter === "sobre" && (!p.bg || p.bg === "aucun" || (p.options.bgIntensity ?? 1) <= 0.4));
    FILTERS.forEach(([k, l]) => {
      const n = (window.THEME_PRESETS || []).filter(p => { const o = presetFilter; presetFilter = k; const r = pass(p); presetFilter = o; return r; }).length;
      const b = mk("button", "tg-chip" + (presetFilter === k ? " on" : ""), `${l} · ${n}`); b.type = "button";
      b.addEventListener("click", () => { presetFilter = k; build(); });
      bar.appendChild(b);
    });
    const rndP = mk("button", "btn-secondary btn-sm stp-rnd", "🎲 Au hasard"); rndP.type = "button";
    rndP.addEventListener("click", () => { const list = (window.THEME_PRESETS || []).filter(pass); const p = list[Math.floor(Math.random() * list.length)]; if (p) applyPreset(p); });
    bar.appendChild(rndP);
    sp.appendChild(bar);
    const applyPreset = (p) => {
      loadDraft({ name: p.name, tone: p.tone, vars: { ...p.vars }, bg: p.bg, options: { ...ThemeKit.DEFAULT_OPTIONS, ...p.options } });
      draft.presetId = p.id;
      build(); live();
      $("#studio-state").textContent = `Modèle « ${p.name} » appliqué en aperçu. « Enregistrer » pour le garder, ou ajuste ce que tu veux.`;
    };
    const pg = mk("div", "st-presets");
    const bgName = (id) => (ThemeKit.BGS.find(([k]) => k === id) || [, "fond actuel"])[1];
    const fontName = (f) => (ThemeKit.FONTS.find(([k]) => k === (f || "")) || [, "Segoe UI"])[1].replace(/ \(.*\)/, "");
    (window.THEME_PRESETS || []).filter(pass).forEach(p => {
      const card = mk("button", "st-preset" + (draft.presetId === p.id ? " on" : ""));
      card.type = "button";
      const V = p.vars;
      // Mini aperçu dessiné avec les vraies couleurs du modèle
      const mock = mk("div", "stp-mock");
      mock.style.background = `radial-gradient(120% 90% at 85% 10%, ${V["--fx-a"]}55, transparent 60%), radial-gradient(90% 80% at 10% 100%, ${V["--fx-b"]}44, transparent 60%), ${V["--bg"]}`;
      mock.style.setProperty("--r", Math.min(14, p.options.radius ?? 16) + "px");
      const side = mk("i", "stp-side"); side.style.background = V["--panel"]; side.style.borderColor = V["--border"];
      const u = mk("i", "stp-u"); u.style.background = V["--user-bubble"]; u.style.borderColor = V["--border"];
      const a = mk("i", "stp-a"); a.style.background = V["--agent-bubble"]; a.style.borderColor = V["--border"];
      const t1 = mk("i", "stp-line"); t1.style.background = V["--text"];
      const t2 = mk("i", "stp-line short"); t2.style.background = V["--text-dim"];
      a.append(t1, t2);
      const btnm = mk("i", "stp-btn"); btnm.style.background = V["--accent"]; btnm.style.boxShadow = `0 0 ${Math.round(14 * (p.options.glow ?? 0.5))}px ${V["--accent"]}`;
      mock.append(side, u, a, btnm);
      if (p.options.texture && p.options.texture !== "aucune") mock.dataset.tex = p.options.texture;
      const info = mk("div", "stp-info");
      info.append(mk("strong", "", p.name), mk("span", "", p.desc));
      const chips = mk("div", "stp-chips");
      [bgName(p.bg), fontName(p.options.font), p.tone === "light" ? "clair" : "sombre"].forEach(c => chips.appendChild(mk("em", "", c)));
      info.appendChild(chips);
      card.append(mock, info);
      card.addEventListener("click", () => applyPreset(p));
      pg.appendChild(card);
    });
    sp.appendChild(pg);

    // 1. Départ
    const s0 = section("Point de départ", "un thème existant, une couleur, ou le hasard");
    const gal = mk("div", "st-gallery");
    const addSwatch = (t, isUser) => {
      const b = mk("button", "st-swatch"); b.type = "button"; b.title = t.name;
      const c = t.c || t.colors || [t.vars?.["--bg"], t.vars?.["--panel"], t.vars?.["--accent"], t.vars?.["--text"]];
      const fx = t.fx || [t.vars?.["--fx-a"], t.vars?.["--fx-b"]];
      b.style.setProperty("--s1", c[0] || "#000"); b.style.setProperty("--s2", fx[0] || c[2] || "#888"); b.style.setProperty("--s3", fx[1] || c[2] || "#fff");
      b.appendChild(mk("span", "", t.name));
      b.addEventListener("click", () => {
        if (isUser) loadDraft(t);
        else { const snap = ThemeKit.snapshot(t.id); snap.name = t.name + " (perso)"; snap.bg = t.bg || ""; loadDraft(snap); }
        build(); live();
      });
      gal.appendChild(b);
    };
    ThemeKit.builtins().forEach(t => addSwatch(t, false));
    ThemeKit.users().forEach(t => addSwatch(t, true));
    s0.appendChild(gal);
    const gen = mk("div", "st-gen");
    const acc = mk("input"); acc.type = "color"; acc.value = /^#[0-9a-f]{6}$/i.test(draft.vars["--accent"] || "") ? draft.vars["--accent"] : "#8b7bff";
    const mood = mk("select", "sys-select");
    [["analogue", "Couleurs voisines"], ["complementaire", "Couleurs opposées"], ["triade", "Trois couleurs"]].forEach(([v, l]) => mood.appendChild(new Option(l, v)));
    const go = mk("button", "btn-sm", "Créer la palette"); go.type = "button";
    go.addEventListener("click", () => { draft.vars = paletteFrom(acc.value, draft.tone, mood.value); build(); live(); });
    const rnd = mk("button", "btn-secondary btn-sm", "Surprends-moi"); rnd.type = "button";
    rnd.addEventListener("click", () => {
      const c = hsl(Math.random() * 360, 60 + Math.random() * 30, 60);
      draft.vars = paletteFrom(c, draft.tone, ["analogue", "complementaire", "triade"][Math.floor(Math.random() * 3)]);
      const bgs = ThemeKit.BGS.filter(([v]) => v && v !== "aucun");
      draft.bg = bgs[Math.floor(Math.random() * bgs.length)][0];
      draft.options.radius = [8, 14, 18, 24][Math.floor(Math.random() * 4)];
      build(); live();
    });
    gen.append(mk("span", "", "Une couleur suffit :"), acc, mood, go, rnd);
    s0.appendChild(gen);

    // 2. Couleurs
    const s1 = section("Couleurs", "les 16 couleurs de l'interface");
    const grid = mk("div", "st-colors");
    ThemeKit.VARS.forEach(([k, label]) => {
      const row = mk("label", "st-color");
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
    s1.appendChild(grid);

    // 3. Fond
    const s2 = section("Fond", "animation, intensité, vitesse, image perso");
    const bgGrid = mk("div", "st-bgs");
    ThemeKit.BGS.filter(([v]) => v).forEach(([v, l]) => {
      const b = mk("button", "st-bg" + (draft.bg === v ? " on" : ""), l); b.type = "button";
      b.addEventListener("click", () => { draft.bg = v; bgGrid.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); live(); });
      bgGrid.appendChild(b);
    });
    s2.appendChild(bgGrid);
    slider(s2, "Intensité", "bgIntensity", 0, 1, 0.05, v => Math.round(v * 100) + " %");
    slider(s2, "Vitesse", "bgSpeed", 0, 3, 0.1, v => v === 0 ? "figé" : "× " + v.toFixed(1).replace(".", ","));
    choice(s2, "Texture", "texture", [["aucune", "Aucune"], ["grain", "Grain"], ["lignes", "Lignes"], ["points", "Points"]]);
    const imgRow = mk("div", "st-img");
    const hasWp = () => (window.Wallpaper ? window.Wallpaper.has() : !!store("bgImage"));
    const pickImg = mk("button", "btn-secondary btn-sm", hasWp() ? "Changer le fond d'écran" : "Mettre une image ou une vidéo de fond"); pickImg.type = "button";
    const file = mk("input"); file.type = "file"; file.accept = "image/*"; file.hidden = true;
    const delImg = mk("button", "ghost-btn btn-sm", "Retirer le fond d'écran"); delImg.type = "button"; delImg.hidden = !hasWp();
    const adapt = mk("button", "btn-secondary btn-sm", "Adapter les couleurs au fond"); adapt.type = "button"; adapt.hidden = !hasWp();
    adapt.title = "Calcule un thème complet à partir des couleurs dominantes de ton image";
    adapt.addEventListener("click", async () => { await window.Wallpaper?.themeFromWallpaper(); });
    pickImg.addEventListener("click", async () => {
      if (window.Wallpaper) { if (await window.Wallpaper.pick()) build(); return; }
      file.click();
    });
    file.addEventListener("change", () => {
      const f = file.files[0]; if (!f) return;
      const img = new Image();
      img.onload = () => {
        // Réduite à 1920 px de large et compressée : elle tient dans la mémoire du navigateur
        const scale = Math.min(1, 1920 / img.width);
        const c = document.createElement("canvas"); c.width = img.width * scale; c.height = img.height * scale;
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        const data = c.toDataURL("image/jpeg", 0.85);
        if (store("bgImage", data) === null && !store("bgImage")) toast("Image trop lourde pour le navigateur : choisis-en une plus petite.", "error");
        applyBgImage(); build();
      };
      img.src = URL.createObjectURL(f);
    });
    delImg.addEventListener("click", async () => { if (window.Wallpaper) await window.Wallpaper.clear(); else { store("bgImage", null); applyBgImage(); } build(); });
    imgRow.append(pickImg, adapt, delImg, file);
    s2.appendChild(imgRow);
    if (hasWp()) {
      const sl = (label, key, min, max, step, def, fmt) => {
        const row = mk("label", "st-slider");
        const r = mk("input"); r.type = "range"; r.min = min; r.max = max; r.step = step; r.value = store(key) || def;
        const out = mk("b", "", fmt(+r.value));
        r.addEventListener("input", () => { store(key, r.value); out.textContent = fmt(+r.value); applyBgImage(); });
        row.append(mk("span", "", label), r, out); s2.appendChild(row);
      };
      sl("Assombrir l'image", "bgImageDim", 0, 0.9, 0.05, 0.55, v => Math.round(v * 100) + " %");
      sl("Flou de l'image", "bgImageBlur", 0, 30, 1, 0, v => v + " px");
    }

    // 4. Matière
    const s3 = section("Matière et formes", "arrondis, verre, flou, ombres, lueur");
    slider(s3, "Arrondis", "radius", 0, 32, 1, v => v + " px");
    slider(s3, "Opacité des panneaux", "glass", 0.4, 1, 0.05, v => v >= 1 ? "opaques" : Math.round(v * 100) + " %");
    slider(s3, "Flou derrière les panneaux", "blur", 0, 40, 1, v => v ? v + " px" : "aucun");
    slider(s3, "Ombres", "shadow", 0, 1, 0.05, v => Math.round(v * 100) + " %");
    slider(s3, "Lueur de l'accent", "glow", 0, 1, 0.05, v => Math.round(v * 100) + " %");

    // 5. Texte
    const s4 = section("Texte", "police, taille, interligne");
    const font = mk("select", "sys-select");
    ThemeKit.FONTS.forEach(([v, l]) => font.appendChild(new Option(l, v, false, v === (draft.options.font || ""))));
    font.addEventListener("change", () => { if (font.value) draft.options.font = font.value; else delete draft.options.font; live(); });
    const fr = mk("div", "st-choice"); fr.append(mk("span", "", "Police"), font); s4.appendChild(fr);
    slider(s4, "Taille", "fontSize", 12, 19, 0.5, v => String(v).replace(".", ",") + " px");
    slider(s4, "Interligne des messages", "lineHeight", 1.3, 2, 0.05, v => v.toFixed(2).replace(".", ","));
    slider(s4, "Espacement des lettres", "letterSpacing", -0.02, 0.06, 0.005, v => (v * 100).toFixed(1).replace(".", ",") + " %");

    // 6. Mise en page
    const s5 = section("Mise en page", "densité, largeur du chat, menu");
    slider(s5, "Densité", "density", 0.8, 1.25, 0.01, v => v < 0.97 ? "compacte " + Math.round(v * 100) + " %" : v > 1.03 ? "aérée " + Math.round(v * 100) + " %" : "normale");
    slider(s5, "Largeur du chat", "chatWidth", 600, 1400, 10, v => v + " px");
    slider(s5, "Largeur du menu", "sidebarWidth", 220, 360, 2, v => v + " px");

    // 7. Bulles
    const s6 = section("Messages", "forme des bulles");
    choice(s6, "Style", "bubble", [["bulles", "Bulles"], ["plein", "Cartes"], ["minimal", "Minimal"]]);
    slider(s6, "Arrondi des bulles", "bubbleRadius", 0, 28, 1, v => v + " px");

    // 8. 3D et animations
    const s7 = section("3D et animations", "relief des cartes, transitions");
    slider(s7, "Effet 3D des cartes", "tilt", 0, 1, 0.05, v => v ? Math.round(v * 100) + " %" : "coupé");
    choice(s7, "Animations", "motion", [[1, "Activées"], [0, "Coupées"]]);

    // 8. Voix, avatar, écrans : les autres personnalisations, à un clic
    const s8 = section("Voix, avatar, écrans", "la voix de l'IA, son personnage 3D, le deuxième écran, le confort de lecture");
    const tiles = mk("div", "st-tiles2");
    [["🎙", "Voix de l'IA", "Vraies voix IA gratuites (Edge, Piper hors ligne, ElevenLabs, Gemini) : écoute, choisis, règle.", () => window.VoiceStudio && window.VoiceStudio.open()],
     ["🧍", "Personnage 3D", "Choisis un personnage VRM (style VRoid) dans le marketplace ou importe le tien.", () => window.Market ? window.Market.open() : (window.Avatar && window.Avatar.studio())],
     ["🖼", "Studio images", "Crée des images gratuitement (ta carte graphique ou en ligne) et fais-en ton fond d'écran.", () => window.ImageStudio && window.ImageStudio.open()],
     ["🖥", "Double écran", "Une deuxième fenêtre pour ton autre écran : avatar, activité, réponse en direct, système…", () => window.Screen2 && window.Screen2.config()],
     ["🙂", "Mon profil", "Comment l'IA t'appelle, tu ou vous, ton préféré, qui tu es, ta photo à côté de tes messages.", () => window.UserProfile && window.UserProfile.open()],
     ["✂", "Retoucher une photo", "Importe une photo (PNG, JPG, WebP…) : recadrage, filtres, texte, cadre, fond d'écran ou photo de profil.", () => window.ImageStudio && window.ImageStudio.importPhoto ? window.ImageStudio.importPhoto() : window.ImageStudio && window.ImageStudio.open()],
     ["☰", "Menu de gauche", "Masque, réordonne, renomme les entrées, épingle tes favoris, menu compact ou confortable.", () => window.MenuCustom && window.MenuCustom.open()],
     ["⬆", "Mises à jour", "Automatiques ou à la demande, nouveautés de chaque version, retour en arrière.", () => window.Updates && window.Updates.center()],
     ["Aa", "Confort de lecture", "Envoi au clavier, heure des messages, sons, taille du texte, mode zen…", () => { const b = document.querySelector('[data-tab="settings"]'); if (b) b.click(); setTimeout(() => { const h = document.querySelector(".ui-prefs"); h && h.scrollIntoView({ behavior: "smooth", block: "start" }); }, 250); }]]
      .forEach(([ic, t, d, fn]) => {
        const b = mk("button", "st-tile"); b.type = "button";
        b.append(mk("span", "st-tile-ic", ic), mk("strong", "", t), mk("span", "", d));
        b.addEventListener("click", fn); tiles.appendChild(b);
      });
    s8.appendChild(tiles);
    buildNav();
  }

  // ---------------- aperçu ----------------
  function renderPreview() {
    const p = $("#studio-preview");
    p.innerHTML = "";
    const frame = mk("div", "spv");
    const side = mk("div", "spv-side");
    ["Chat", "Tâches", "Extensions", "Modèles"].forEach((n, i) => side.appendChild(mk("span", "spv-nav" + (i === 0 ? " on" : ""), n)));
    const main = mk("div", "spv-main");
    main.appendChild(mk("div", "bubble user spv-u", "Fais-moi un thème violet nuit."));
    const a = mk("div", "bubble agent spv-a");
    a.append(mk("p", "", "Voilà : fond profond, accent violet et une nébuleuse animée."), mk("code", "", "theme_apply(\"u-nuit\")"));
    main.appendChild(a);
    const row = mk("div", "spv-row");
    const b1 = mk("button", "", "Bouton"); b1.type = "button";
    const b2 = mk("button", "btn-secondary", "Secondaire"); b2.type = "button";
    row.append(b1, b2, mk("span", "sys-tag on", "en ligne"));
    main.appendChild(row);
    const card = mk("div", "spv-card mk-card");
    card.append(mk("strong", "", "Carte"), mk("span", "", "Survole-la : effet 3D"));
    main.appendChild(card);
    frame.append(side, main);
    p.appendChild(frame);
  }

  // ---------------- actions ----------------
  $("#studio-name").addEventListener("input", (e) => { if (draft) { draft.name = e.target.value; dirty = true; } });
  $("#studio-save").addEventListener("click", async () => {
    if (!draft) return;
    draft.name = $("#studio-name").value.trim() || "Mon thème";
    const r = await ThemeKit.save({ ...draft });
    if (r.error) return toast(r.error, "error");
    toast(r.result || "Thème enregistré.", "success");
    draft.id = r.theme.id;
    dirty = false;
    $("#studio-state").textContent = `Enregistré : « ${r.theme.name} » est ton thème actuel.`;
    $("#studio-state").classList.remove("dirty");
  });
  $("#studio-export").addEventListener("click", () => draft && ThemeKit.download({ ...draft, name: $("#studio-name").value || draft.name }));
  $("#studio-import").addEventListener("click", () => $("#studio-import-file").click());
  $("#studio-import-file").addEventListener("change", async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    try { loadDraft(JSON.parse(await f.text())); build(); live(); toast("Thème importé : vérifie puis enregistre.", "success"); }
    catch (_) { toast("Ce fichier n'est pas un thème valide (JSON).", "error"); }
  });
  $("#studio-revert").addEventListener("click", () => {
    ThemeKit.revert(); dirty = false; loadDraft(ThemeKit.current()); build(); renderPreview();
    $("#studio-state").textContent = "Changements annulés."; $("#studio-state").classList.remove("dirty");
  });

  async function open() {
    if (!window.ThemeKit) return;
    await ThemeKit.loadUser();
    if (!draft || !dirty) loadDraft(ThemeKit.current());
    if (!built || !dirty) build();
    built = true;
    renderPreview();
  }

  // ---------------- code et auto-modifications ----------------
  async function loadSelfEdits() {
    const box = $("#selfedit-list");
    let d;
    try { d = await (await fetch("/selfedit/history")).json(); } catch (_) { return; }
    $("#selfedit-state").textContent = d.enabled ? "activée (Centre de contrôle)" : "désactivée (Centre de contrôle)";
    box.innerHTML = "";
    const items = d.items || [];
    if (!items.length) { box.appendChild(mk("p", "hint", "L'IA n'a encore rien modifié dans son code. Demande-lui par exemple : « ajoute-toi un bouton pour… »")); return; }
    if (d.pending) {
      const bar = mk("div", "sc-pending");
      bar.append(mk("span", "", `${d.pending} modification(s) du serveur en attente d'un redémarrage.`));
      const rs = mk("button", "btn-sm", "Appliquer (redémarrage sûr)"); rs.type = "button";
      rs.addEventListener("click", async () => { const r = await (await fetch("/selfedit/restart", { method: "POST" })).json(); toast(r.result, /annulé/.test(r.result) ? "error" : "success"); loadSelfEdits(); });
      bar.appendChild(rs);
      box.appendChild(bar);
    }
    items.forEach(it => {
      const row = mk("div", "sc-item");
      const top = mk("div", "sc-top");
      const when = it.time.replace(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/, "$3/$2 $4:$5");
      top.append(mk("code", "", it.path), mk("span", "hint", when));
      if (it.pending) top.appendChild(mk("span", "sys-tag", "en attente"));
      row.appendChild(top);
      row.appendChild(mk("p", "sc-reason", it.reason));
      const acts = mk("div", "sc-acts");
      const diffBtn = mk("button", "btn-ghost-sm", "Voir les changements"); diffBtn.type = "button";
      const pre = mk("pre", "sc-diff"); pre.hidden = true;
      diffBtn.addEventListener("click", async () => {
        if (pre.hidden) {
          const t = await (await fetch(`/selfedit/diff?backup=${encodeURIComponent(it.backup)}&path=${encodeURIComponent(it.path)}`)).text();
          pre.innerHTML = "";
          t.split("\n").forEach(l => { const s = mk("span", l.startsWith("+") ? "add" : l.startsWith("-") ? "del" : l.startsWith("@@") ? "hunk" : "", l + "\n"); pre.appendChild(s); });
        }
        pre.hidden = !pre.hidden;
      });
      acts.appendChild(diffBtn);
      if (it.available) {
        const undo = mk("button", "btn-ghost-sm", "Revenir à avant"); undo.type = "button";
        undo.addEventListener("click", async () => {
          if (!confirm(`Remettre ${it.path} comme avant cette modification ?`)) return;
          const r = await (await fetch("/selfedit/rollback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ backup: it.backup, path: it.path }) })).json();
          toast(r.result, "success"); loadSelfEdits();
        });
        acts.appendChild(undo);
      }
      row.append(acts, pre);
      box.appendChild(row);
    });
  }

  document.querySelectorAll("#studio-tabs button").forEach(b => b.addEventListener("click", () => {
    document.querySelectorAll("#studio-tabs button").forEach(x => x.classList.toggle("on", x === b));
    $("#studio-design").hidden = b.dataset.s !== "design";
    $("#studio-code").hidden = b.dataset.s !== "code";
    if (b.dataset.s === "code") loadSelfEdits();
  }));
  document.querySelector('.rail-btn[data-tab="code"]')?.addEventListener("click", () => setTimeout(open, 30));
  if (panel.classList.contains("active")) setTimeout(open, 300);
  // Le bouton ◑ « Personnaliser » des thèmes peut ouvrir directement le studio
  window.openStudio = (t) => {
    document.querySelector('.rail-btn[data-tab="code"]')?.click();
    if (t) setTimeout(() => { loadDraft(t); build(); live(); }, 80);
  };
})();
