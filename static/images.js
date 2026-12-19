// ===================================================================================
// Studio images : créer des images gratuitement (Stable Diffusion sur ta carte graphique si tu en fais tourner un,
// sinon FLUX en ligne, sans compte), avec styles, formats, graine, et une galerie.
// Chaque image : agrandir, télécharger, refaire (variante), réutiliser la description, en faire le fond d'écran de l'app.
// L'IA peut aussi en créer elle-même (outil generate_image) : elles apparaissent dans la conversation et ici.
// ===================================================================================
(function () {
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const api = async (method, url, body) => {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
    return j;
  };
  const raw = (path) => "/workspace/raw?path=" + encodeURIComponent(path);
  const STYLES = [["", "Libre"], ["photo", "Photo"], ["anime", "Anime"], ["3d", "3D"], ["aquarelle", "Aquarelle"], ["cinema", "Cinéma"],
    ["fantasy", "Fantasy"], ["pixel", "Pixel art"], ["logo", "Logo"], ["croquis", "Croquis"]];
  const SIZES = [["carre", "Carré", 1024, 1024], ["portrait", "Portrait", 832, 1216], ["paysage", "Paysage", 1216, 832], ["ecran", "Fond d'écran", 1344, 768]];
  const IDEAS = ["un chat astronaute qui flotte au-dessus de Paris la nuit, néons, très détaillé", "une forêt de cristal sous deux lunes, brume violette",
    "portrait d'une guerrière cyberpunk, pluie, reflets néon", "une cabane cosy dans la neige, fenêtres chaudes, aurore boréale",
    "logo d'un renard géométrique orange, minimaliste", "une ville flottante steampunk au coucher du soleil"];
  let root = null, st = { style: "", size: "carre", engine: "auto", seed: "" }, busy = false;
  try { Object.assign(st, JSON.parse(localStorage.getItem("imgStudio") || "{}")); } catch (_) {}
  const keep = () => { try { localStorage.setItem("imgStudio", JSON.stringify(st)); } catch (_) {} };

  function build() {
    root = el("div", "arena ig-modal");
    root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Studio images");
    root.innerHTML = `<div class="ar-box ig-box">
      <header class="ar-head"><div><h2>Studio images</h2><p>Décris l'image, choisis un style et un format. Gratuit : ta carte graphique si Stable Diffusion tourne, sinon un service en ligne sans compte.</p></div>
        <button type="button" class="ar-x" aria-label="Fermer">×</button></header>
      <div class="ig-layout">
        <form class="ig-form">
          <label for="ig-prompt">Ce que tu veux voir</label>
          <textarea id="ig-prompt" rows="4" placeholder="ex. un chat astronaute qui flotte au-dessus de Paris la nuit, néons, très détaillé"></textarea>
          <div class="ig-ideas"></div>
          <div class="ig-group"><small>Style</small><div class="ig-styles"></div></div>
          <div class="ig-group"><small>Format</small><div class="ig-sizes"></div></div>
          <details class="ig-adv"><summary>Plus d'options</summary>
            <label>Moteur <select class="ig-engine"></select></label>
            <p class="ig-engdesc hint"></p>
            <label>Graine (le même nombre redonne la même image) <input class="ig-seed" inputmode="numeric" placeholder="au hasard"></label>
            <label>À éviter <input class="ig-neg" placeholder="ex. texte, flou, mains déformées"></label>
          </details>
          <button type="submit" class="ig-go">Créer l'image</button>
          <p class="ig-status" role="status" aria-live="polite"></p>
        </form>
        <section class="ig-right">
          <div class="ig-stage"><p class="ig-empty">Ta prochaine image s'affichera ici.<br><small>Ou glisse une photo ici (PNG, JPG, WebP, GIF…) pour la retoucher.</small></p></div>
          <div class="ig-gbar"><h4 class="ig-gh">Galerie</h4><span class="ig-filter"></span><span style="flex:1"></span>
            <button type="button" class="btn-secondary btn-sm ig-import">Importer des photos</button>
            <input type="file" class="ig-file" accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp,.avif" multiple hidden></div>
          <div class="ig-gallery"></div>
        </section>
      </div></div>`;
    document.body.appendChild(root);
    root.querySelector(".ar-x").addEventListener("click", close);
    root.addEventListener("mousedown", (e) => { if (e.target === root) close(); });
    root.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
    const ta = root.querySelector("#ig-prompt");
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); root.querySelector(".ig-form").requestSubmit(); } });
    const ideas = root.querySelector(".ig-ideas");
    IDEAS.slice(0, 4).forEach(t => { const b = el("button", "ar-chip", t.split(",")[0]); b.type = "button"; b.addEventListener("click", () => { ta.value = t; ta.focus(); }); ideas.appendChild(b); });
    const chips = (box, list, key, label) => {
      box.innerHTML = "";
      list.forEach(it => { const b = el("button", "tg-chip" + (st[key] === it[0] ? " on" : ""), it[1]); b.type = "button"; b.setAttribute("aria-pressed", st[key] === it[0]);
        b.addEventListener("click", () => { st[key] = it[0]; keep(); chips(box, list, key, label); }); box.appendChild(b); });
    };
    chips(root.querySelector(".ig-styles"), STYLES, "style");
    chips(root.querySelector(".ig-sizes"), SIZES, "size");
    root.querySelector(".ig-form").addEventListener("submit", (e) => { e.preventDefault(); generate(); });
    const fi = root.querySelector(".ig-file");
    root.querySelector(".ig-import").addEventListener("click", () => fi.click());
    fi.addEventListener("change", () => { importFiles([...fi.files]); fi.value = ""; });
    const right = root.querySelector(".ig-right");
    right.addEventListener("dragover", (e) => { if ([...e.dataTransfer.items].some(i => i.kind === "file")) { e.preventDefault(); right.classList.add("drop"); } });
    right.addEventListener("dragleave", (e) => { if (!right.contains(e.relatedTarget)) right.classList.remove("drop"); });
    right.addEventListener("drop", (e) => { e.preventDefault(); right.classList.remove("drop"); importFiles([...e.dataTransfer.files]); });
    root.addEventListener("paste", (e) => { const f = [...(e.clipboardData?.files || [])].filter(x => x.type.startsWith("image/")); if (f.length) { e.preventDefault(); importFiles(f); } });
    const flt = root.querySelector(".ig-filter");
    [["tout", "Tout"], ["ia", "Créées"], ["photos", "Photos"]].forEach(([id, n]) => { const b = el("button", "tg-chip" + (gfilter === id ? " on" : ""), n); b.type = "button";
      b.addEventListener("click", () => { gfilter = id; flt.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); gallery(); }); flt.appendChild(b); });
    root.querySelector(".ig-engine").addEventListener("change", (e) => { st.engine = e.target.value; keep(); paintEngine(); });
  }
  let engines = [], gfilter = "tout";
  async function importFiles(files) {
    files = files.filter(f => f.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name));
    if (!files.length) return toast("Choisis une image (PNG, JPG, WebP, GIF, BMP).", "error");
    if (files.length === 1 && window.ImgEdit) {
      // Une seule photo : on l'ouvre tout de suite dans l'éditeur ; « Enregistrer » la range dans la galerie
      const f = files[0];
      const up = await upload(f, f.name, "Photo importée");
      if (!up) return;
      gallery(); show(up);
      ImgEdit.open(f, { name: f.name, note: "Retouche de " + f.name, onSave: (it) => { gallery(); show(it); } }).catch(() => {});
      return;
    }
    let n = 0; for (const f of files) if (await upload(f, f.name, "Photo importée")) n++;
    toast(`${n} photo${n > 1 ? "s" : ""} ajoutée${n > 1 ? "s" : ""} à la galerie.`, "success"); gallery();
  }
  async function upload(blob, name, note) {
    try {
      const r = await fetch("/images/upload", { method: "POST", body: blob, headers: { "X-Filename": encodeURIComponent(name || "photo"), "X-Note": encodeURIComponent(note || "") } });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); return j;
    } catch (e) { toast("Import impossible : " + e.message, "error"); return null; }
  }
  async function transform(it) {
    const box = root.querySelector(".ig-tf"); if (box) { box.remove(); return; }
    const f = el("form", "ig-tf");
    f.innerHTML = `<label>Ce que l'IA doit changer <input class="ig-tfp" placeholder="ex. en style anime, ciel au coucher du soleil, en peinture à l'huile"></label>
      <label class="ie-sl"><span>Force du changement</span><input type="range" min="10" max="90" value="55" class="ig-tfs"><output>55 %</output></label>
      <div class="ig-tfrow"><button class="btn-sm" type="submit">Transformer</button><small class="hint">Demande Stable Diffusion (Forge ou AUTOMATIC1111) lancé sur ce PC avec --api.</small></div>`;
    const rs = f.querySelector(".ig-tfs"); rs.addEventListener("input", () => f.querySelector("output").textContent = rs.value + " %");
    f.addEventListener("submit", async (e) => {
      e.preventDefault(); const b = f.querySelector("button"); b.disabled = true; b.textContent = "Transformation…";
      try { const r = await api("POST", "/images/transform", { file: it.file, prompt: f.querySelector(".ig-tfp").value, strength: rs.value / 100, style: st.style }); show(r); gallery(); }
      catch (err) { toast(err.message, "error"); } finally { b.disabled = false; b.textContent = "Transformer"; }
    });
    root.querySelector(".ig-stage").after(f); f.querySelector("input").focus();
  }
  function paintEngine() {
    const e = engines.find(x => x.id === st.engine);
    root.querySelector(".ig-engdesc").textContent = st.engine === "auto" ? "Ta carte graphique si Stable Diffusion tourne, sinon en ligne." : (e ? e.desc : "");
  }
  async function loadEngines() {
    try { const r = await api("GET", "/images/engines"); engines = r.engines || []; } catch (_) { engines = []; }
    const s = root.querySelector(".ig-engine"); s.innerHTML = "";
    s.appendChild(new Option("Automatique", "auto"));
    engines.forEach(e => s.appendChild(new Option(e.name + (e.ready ? "" : " (non détecté)"), e.id)));
    s.value = st.engine; paintEngine();
  }
  function show(it) {
    root.querySelector(".ig-tf")?.remove();
    const stage = root.querySelector(".ig-stage"); stage.innerHTML = "";
    const im = el("img"); im.src = raw(it.path); im.alt = it.prompt;
    const cap = el("div", "ig-cap");
    const src = it.engine === "import" ? "photo importée" : it.engine === "retouche" ? "retouchée" : it.engine === "local" ? "ta carte graphique" : "en ligne";
    cap.append(el("p", "", it.prompt), el("small", "", `${it.width || "?"}×${it.height || "?"}` + (it.seed ? ` · graine ${it.seed}` : "") + ` · ${src}`));
    const acts = el("div", "ig-acts");
    const act = (label, fn, cls) => { const b = el("button", cls || "btn-secondary btn-sm", label); b.type = "button"; b.addEventListener("click", fn); acts.appendChild(b); };
    if (window.ImgEdit) act("Retoucher", () => ImgEdit.open(raw(it.path), { name: it.file, note: "Retouche : " + (it.prompt || "").slice(0, 80), onSave: (n) => { gallery(); show(n); } }), "ig-go ig-edit");
    act("Transformer avec l'IA", () => transform(it));
    if (window.UserProfile && UserProfile.setPhoto) act("Photo de profil", async () => { try { await UserProfile.setPhoto(await (await fetch(raw(it.path))).blob()); toast("Photo de profil changée.", "success"); } catch (e) { toast(e.message || "Impossible", "error"); } });
    if (it.engine !== "import" && it.engine !== "retouche") act("Variante", () => { root.querySelector("#ig-prompt").value = it.prompt; st.seed = ""; generate(); });
    if (it.seed) act("Même image (graine)", () => { root.querySelector("#ig-prompt").value = it.prompt; root.querySelector(".ig-seed").value = it.seed; });
    act("Fond d'écran de l'app", async () => { try { const b = await (await fetch(raw(it.path))).blob(); await window.Wallpaper.setBlob(b); toast("Image appliquée en fond d'écran.", "success"); } catch (_) { toast("Impossible d'appliquer le fond.", "error"); } });
    act("Télécharger", () => { const a = el("a"); a.href = raw(it.path); a.download = it.file || "image.jpg"; a.click(); });
    act("Dans le chat", () => { close(); document.querySelector('.rail-btn[data-tab="chat"]')?.click(); const i = document.getElementById("input"); if (i) { i.value = `Regarde cette image : ![${it.prompt.slice(0, 60)}](${it.path})\n`; i.dispatchEvent(new Event("input")); i.focus(); } });
    cap.appendChild(acts);
    stage.append(im, cap);
  }
  async function gallery() {
    const g = root.querySelector(".ig-gallery");
    let items = [];
    try { items = (await api("GET", "/images/gallery")).items || []; } catch (_) {}
    const isPhoto = (it) => it.engine === "import" || it.engine === "retouche";
    if (gfilter === "ia") items = items.filter(it => !isPhoto(it)); else if (gfilter === "photos") items = items.filter(isPhoto);
    g.replaceChildren(...items.map(it => {
      const b = el("button", "ig-thumb"); b.type = "button"; b.title = it.prompt;
      const im = el("img"); im.loading = "lazy"; im.src = raw(it.path); im.alt = it.prompt; b.appendChild(im);
      b.addEventListener("click", () => show(it));
      const x = el("span", "ig-del", "×"); x.title = "Supprimer"; x.setAttribute("role", "button"); x.setAttribute("aria-label", "Supprimer l'image");
      x.addEventListener("click", async (e) => { e.stopPropagation(); if (!confirm("Supprimer cette image ?")) return; await api("DELETE", "/images/" + encodeURIComponent(it.file)); gallery(); });
      b.appendChild(x);
      return b;
    }));
    if (!items.length) g.appendChild(el("p", "hint", "Aucune image pour l'instant."));
  }
  async function generate() {
    if (busy) return;
    const prompt = root.querySelector("#ig-prompt").value.trim();
    const status = root.querySelector(".ig-status");
    if (!prompt) { status.textContent = "Décris d'abord l'image."; root.querySelector("#ig-prompt").focus(); return; }
    const [, , w, h] = SIZES.find(s => s[0] === st.size) || SIZES[0];
    busy = true; const go = root.querySelector(".ig-go"); go.disabled = true; go.textContent = "Création…";
    const stage = root.querySelector(".ig-stage"); stage.innerHTML = ""; const sk = el("div", "ig-skel"); sk.style.aspectRatio = `${w} / ${h}`; stage.appendChild(sk);
    status.textContent = "Création de l'image… (10 à 40 secondes)";
    const t0 = performance.now();
    try {
      const it = await api("POST", "/images/generate", { prompt, width: w, height: h, style: st.style, engine: st.engine,
        seed: root.querySelector(".ig-seed").value || null, negative: root.querySelector(".ig-neg").value });
      status.textContent = `Prête en ${Math.round((performance.now() - t0) / 1000)} s.`;
      root.querySelector(".ig-seed").value = "";
      show(it); gallery();
    } catch (e) { status.textContent = e.message; stage.innerHTML = ""; stage.appendChild(el("p", "ig-empty", e.message)); }
    finally { busy = false; go.disabled = false; go.textContent = "Créer l'image"; }
  }
  async function open(prompt) {
    if (!root) build();
    root.classList.add("visible");
    if (prompt) root.querySelector("#ig-prompt").value = prompt;
    root.querySelector("#ig-prompt").focus();
    loadEngines(); gallery();
  }
  function close() { root && root.classList.remove("visible"); }
  // Images créées par l'IA : la galerie se met à jour
  const prev = window.handleExtraEvent;
  window.handleExtraEvent = function (msg) {
    if (msg && msg.type === "image") { if (root && root.classList.contains("visible")) gallery(); return true; }
    return prev ? prev(msg) : false;
  };
  const anchor = document.querySelector(".as-rail") || document.querySelector('.rail-btn[data-tab="accounts"]');
  if (anchor) {
    const b = el("button", "rail-btn ig-rail"); b.type = "button"; b.title = "Studio images : créer des images gratuitement";
    b.innerHTML = '<span class="rail-icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-8 8"/></svg></span><span class="rail-label">Images</span>';
    b.addEventListener("click", () => open());
    anchor.after(b);
  }
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Images", icon: "🖼", label: "Studio images : créer une image", run: () => open() },
  ]);
  async function importPhoto() { await open(); root.querySelector(".ig-file").click(); }
  window.ImageStudio = { open, close, importPhoto, importFiles: async (f) => { await open(); importFiles(f); } };
})();
