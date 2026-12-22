// ===================================================================================
// Marketplace 3D : des modèles 100 % gratuits, cherchés sur plusieurs sites à la fois,
// téléchargés et branchés sur l'IA en un clic (lèvres, regard, clignements, animations).
// Sources intégrées : Open Source Avatars (VRM), Sketchfab (Creative Commons), Poly Pizza (CC0 / CC-BY).
// Sites sans téléchargement direct (VRoid Hub, Booth, Quaternius…) : on surveille ton dossier
// Téléchargements pendant que le marketplace est ouvert et on propose le modèle dès qu'il arrive.
// ===================================================================================
(function () {
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  async function api(url, opts) { const r = await fetch(url, Object.assign({ headers: { "Content-Type": "application/json", "X-Agent-UI": "1" } }, opts || {})); return r.json(); }
  let pick = null, root = null, src = "reco", q = "", license = "", characters = true, animated = false, cursor = "", busy = false, meta = null, watch = null, seen = null;

  function build() {
    root = el("div", "arena mk-modal");
    root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Marketplace 3D");
    root.innerHTML = `<div class="ar-box mk-box">
      <header class="ar-head"><div><h2>Marketplace du personnage</h2><p>Modèles 3D, animations, voix et caractères : uniquement de vrais contenus de créateurs, gratuits, avec leur licence.</p></div>
        <button type="button" class="ar-x" aria-label="Fermer">×</button></header>
      <nav class="mk-sections" role="tablist" aria-label="Rayons">
        <button type="button" class="mk-sec on" data-sec="models" role="tab">🧍 Modèles 3D</button><button type="button" class="mk-sec" data-sec="anims" role="tab">💃 Animations</button>
        <button type="button" class="mk-sec" data-sec="voices" role="tab">🔊 Voix</button><button type="button" class="mk-sec" data-sec="chars" role="tab">🎭 Caractères</button></nav>
      <div class="mk-alt" hidden></div>
      <div class="mk-layout">
        <nav class="mk-nav" aria-label="Sources"></nav>
        <section class="mk-main">
          <div class="mk-banner" hidden></div>
          <form class="mk-bar">
            <input type="search" placeholder="Chercher : fille manga, robot, chat, chevalier, alien…" aria-label="Recherche">
            <select class="mk-lic" aria-label="Licence"><option value="">Toutes les licences gratuites</option><option value="cc0">CC0 seulement (aucun crédit)</option><option value="commercial">Utilisable commercialement</option></select>
            <label class="mk-opt"><input type="checkbox" class="mk-char" checked> Personnages</label>
            <label class="mk-opt"><input type="checkbox" class="mk-anim"> Animés</label>
            <button type="submit">Chercher</button>
          </form>
          <div class="mk-keybox" hidden></div>
          <div class="mk-grid" aria-live="polite"></div>
          <div class="mk-foot"><button type="button" class="btn-secondary mk-more" hidden>Voir plus</button></div>
        </section>
      </div></div>`;
    document.body.appendChild(root);
    root.querySelector(".ar-x").addEventListener("click", close);
    root.addEventListener("mousedown", (e) => { if (e.target === root) close(); });
    const form = root.querySelector(".mk-bar");
    form.addEventListener("submit", (e) => { e.preventDefault(); q = form.querySelector("input").value.trim(); search(true); });
    form.querySelector(".mk-lic").addEventListener("change", (e) => { license = e.target.value; search(true); });
    form.querySelector(".mk-char").addEventListener("change", (e) => { characters = e.target.checked; search(true); });
    form.querySelector(".mk-anim").addEventListener("change", (e) => { animated = e.target.checked; search(true); });
    root.querySelector(".mk-more").addEventListener("click", () => search(false));
    root.querySelectorAll(".mk-sec").forEach(b => b.addEventListener("click", () => section(b.dataset.sec)));
  }

  // ================================================================ rayons : animations, voix, caractères
  let SEC = "models", animWatch = 0;
  function section(k) {
    SEC = k;
    root.querySelectorAll(".mk-sec").forEach(b => { b.classList.toggle("on", b.dataset.sec === k); b.setAttribute("aria-selected", String(b.dataset.sec === k)); });
    const alt = root.querySelector(".mk-alt"), lay = root.querySelector(".mk-layout");
    alt.hidden = k === "models"; lay.hidden = k !== "models";
    clearInterval(animWatch);
    if (k === "anims") renderAnims(alt); else if (k === "voices") renderVoices(alt); else if (k === "chars") renderChars(alt);
  }
  const ROLES = [["marche", /march|walk/i, "marcher"], ["assis", /assi|sit/i, "s'asseoir"], ["danse", /dans|dance/i, "danser"], ["salut", /salu|wave|coucou/i, "saluer"],
    ["dort", /dor|sleep/i, "dormir"], ["saut", /saut|jump/i, "sauter"], ["chute", /tomb|fall|chute/i, "tomber"], ["tenu", /tenu|held|hang/i, "être attrapée"]];
  const ANIM_SITES = [
    ["BOOTH : animations .vrma gratuites", "https://booth.pm/en/search/vrma?max_price=0", "Le plus grand choix (créateurs japonais). Gratuites ou payantes, licence sur chaque fiche. VRoid y offre un pack officiel de 7 animations."],
    ["BOOTH : catégorie 3D Motion", "https://booth.pm/en/browse/3D%20Motion%20%26%20Animation", "Toutes les animations 3D vendues sur BOOTH."],
    ["VRoid Hub", "https://hub.vroid.com/", "Teste des .vrma sur des personnages dans le « Photo Booth »."],
    ["Mixamo (Adobe)", "https://www.mixamo.com/", "Des milliers de mouvements gratuits (compte Adobe). Télécharge en FBX et importe le fichier ici : aucune conversion."],
    ["Format VRM Animation", "https://vrm.dev/en/vrma/", "Documentation officielle et applications compatibles."],
  ];
  async function renderAnims(alt) {
    alt.innerHTML = "";
    const grid = el("div", "mk-agrid");
    const mine = el("section", "mk-acard mk-wide"); mine.appendChild(el("h3", "", "Mes animations"));
    const list = el("div", "mk-alist"); mine.appendChild(list);
    const roles = el("div", "mk-roles"); mine.appendChild(roles);
    const paintMine = async () => {
      const all = window.Character ? (await window.Character.list()).sort((a, b) => a.name.localeCompare(b.name, "fr")) : [];
      list.innerHTML = "";
      if (!all.length) list.appendChild(el("p", "mk-empty", "Aucune animation : importe un .vrma ou un .fbx de Mixamo ci-dessous ou depuis un des sites."));
      all.forEach(r => { const row = el("div", "mk-arow"); row.append(el("span", "", "🎞"), el("b", "", r.name), el("small", "", `${(r.dur || 0).toFixed(1)} s`));
        const b = (t, ti, fn) => { const x = el("button", "btn-ghost-sm", t); x.type = "button"; x.title = ti; x.addEventListener("click", fn); row.appendChild(x); };
        b("▶", "Jouer", () => { if (window.Avatar && !window.Avatar.on()) window.Avatar.on(true); window.Character.playClip(r, false); });
        b("✕", "Supprimer", async () => { await window.Character.remove(r.id); paintMine(); });
        list.appendChild(row); });
      roles.innerHTML = ""; roles.appendChild(el("small", "", "Rôles couverts (le nom de l'animation suffit : « marche », « assis », « danse »…) :"));
      ROLES.forEach(([k, rx, n]) => { const ok = all.some(a => rx.test(a.name)); roles.appendChild(el("span", "mk-role" + (ok ? " ok" : ""), (ok ? "✓ " : "· ") + n)); });
    };
    paintMine();
    const imp = el("label", "mk-drop2"); const fi = el("input"); fi.type = "file"; fi.multiple = true; fi.accept = ".vrma,.fbx,.bvh,.glb"; fi.hidden = true;
    imp.append(fi, el("b", "", "＋ Importer des .vrma, .fbx, .bvh ou .glb"), el("small", "", "Glisse-les ici, ou clique"));
    fi.addEventListener("change", async () => { await window.Character.importClips([...fi.files]); paintMine(); });
    imp.addEventListener("dragover", (e) => { e.preventDefault(); imp.classList.add("over"); }); imp.addEventListener("dragleave", () => imp.classList.remove("over"));
    imp.addEventListener("drop", async (e) => { e.preventDefault(); imp.classList.remove("over"); await window.Character.importClips([...e.dataTransfer.files]); paintMine(); });
    mine.appendChild(imp);
    grid.appendChild(mine);
    const dl = el("section", "mk-acard"); dl.appendChild(el("h3", "", "Dans mes téléchargements"));
    const dlist = el("div", "mk-alist"); dl.appendChild(dlist);
    const known = new Set((await window.Character.list().catch(() => [])).map(x => x.name));
    const paintDl = async (auto) => {
      const r = await api("/anims/local").catch(() => ({ items: [] })); dlist.innerHTML = "";
      const items = (r.items || []).filter(x => !known.has(x.name.replace(/\.(vrma|glb|fbx|bvh)$/i, "")));
      if (!items.length) dlist.appendChild(el("p", "mk-empty", "Rien de nouveau. Télécharge une animation sur un site : elle apparaîtra ici toute seule."));
      for (const it of items.slice(0, 12)) { const row = el("div", "mk-arow"); row.append(el("span", "", "⬇"), el("b", "", it.name), el("small", "", new Date(it.ts * 1000).toLocaleDateString("fr-FR")));
        const go = el("button", "btn-sm", "Importer"); go.type = "button";
        go.addEventListener("click", async () => { go.disabled = true; const res = await fetch("/anims/local/file?path=" + encodeURIComponent(it.path), { headers: { "X-Agent-UI": "1" } });
          if (!res.ok) { go.disabled = false; return toast("Fichier refusé.", "error"); } const buf = await res.arrayBuffer();
          await window.Character.importClips([new File([buf], it.name)]); known.add(it.name.replace(/\.(vrma|glb|fbx|bvh)$/i, "")); paintMine(); paintDl(); });
        row.appendChild(go); dlist.appendChild(row); }
    };
    paintDl(); animWatch = setInterval(() => { if (root.classList.contains("visible") && SEC === "anims") paintDl(true); }, 6000);
    grid.appendChild(dl);
    const sites = el("section", "mk-acard"); sites.appendChild(el("h3", "", "Où en trouver"));
    ANIM_SITES.forEach(([n, u, d]) => { const a = el("a", "mk-ext"); a.href = u; a.target = "_blank"; a.rel = "noopener"; a.append(el("b", "", n + " ↗"), el("span", "", d)); sites.appendChild(a); });
    sites.appendChild(el("small", "mk-note2", "Vérifie la licence de chaque animation (usage, modification, redistribution). Elles restent sur ton PC et ne sont jamais publiées avec NoctysAI."));
    grid.appendChild(sites);
    alt.appendChild(grid);
  }
  async function renderVoices(alt) {
    alt.innerHTML = "";
    const r = await api("/tts/engines").catch(() => ({ engines: [] }));
    const head = el("div", "mk-vhead"); head.append(el("p", "", "Toutes les voix viennent de vrais fournisseurs : neuronales en ligne (gratuites ou avec ta clé) ou qui tournent sur ton PC, sans Internet. Chaque personnage peut avoir la sienne."));
    const open = el("button", "btn-sm", "Ouvrir le Studio voix"); open.type = "button"; open.addEventListener("click", () => { close(); window.VoiceStudio && window.VoiceStudio.open(); }); head.appendChild(open);
    alt.appendChild(head);
    const grid = el("div", "mk-vgrid");
    (r.engines || []).forEach(e => { const c = el("article", "mk-vcard" + (e.ready ? " ready" : ""));
      c.append(el("b", "", e.name), el("small", "", [e.where, e.price].filter(Boolean).join(" · ")), el("p", "", e.desc || e.note || ""));
      const st = el("span", "mk-vst", e.ready ? "✓ Prêt" : e.key ? "Clé à ajouter" : "À installer"); c.appendChild(st);
      const b = el("button", "btn-ghost-sm", "Écouter et choisir"); b.type = "button"; b.addEventListener("click", () => { close(); window.VoiceStudio && window.VoiceStudio.open("", e.id); }); c.appendChild(b);
      grid.appendChild(c); });
    alt.appendChild(grid);
    alt.appendChild(el("small", "mk-note2", "Cloner une voix : seulement la tienne, ou celle d'une personne qui a donné son accord. Jamais de voix de célébrité."));
  }
  async function renderChars(alt) {
    alt.innerHTML = "";
    const r = await api("/emotions/archetypes").catch(() => ({ items: [] }));
    alt.appendChild(el("p", "mk-vhead", "Un caractère change sa façon de parler, ses émotions de base et ses réactions (compliments, caresses, jeux…). Il s'applique au personnage actif ; tu peux ensuite affiner chaque trait dans Compagnon → Émotions."));
    const grid = el("div", "mk-cgrid");
    (r.items || []).forEach(a => { const c = el("button", "mk-ccard" + (a.key === r.current ? " on" : "")); c.type = "button";
      c.append(el("span", "mk-cemo", a.emoji), el("b", "", a.name), el("small", "", a.desc));
      if (a.key === r.current) c.appendChild(el("i", "mk-con", "Actuel"));
      c.addEventListener("click", async () => { const x = await api("/emotions/archetype", { method: "POST", body: JSON.stringify({ key: a.key, persona: r.persona }) });
        if (x.error) return toast(x.error, "error"); toast(`Caractère « ${a.name} » appliqué.`, "success"); renderChars(alt); });
      grid.appendChild(c); });
    alt.appendChild(grid);
  }

  const thumbUrl = (u) => !u ? "" : /^(data:|blob:|\/)/.test(u) ? u : "/models3d/thumb?url=" + encodeURIComponent(u);
  // Les CDN qui servent déjà de petites miniatures (Poly Haven, Sketchfab, Poly Pizza) sont chargés directement par le
  // navigateur (en parallèle, HTTP/2, cache du navigateur) ; les grosses images d'Arweave / IPFS passent par le serveur
  // qui les réduit et les garde. En cas d'échec, on bascule sur l'autre chemin.
  const DIRECT = /^https:\/\/(cdn\.polyhaven\.com|media\.sketchfab\.com|static\.poly\.pizza)\//;
  function thumbImg(u, name, eager) {
    const im = el("img"); im.alt = ""; im.decoding = "async"; im.loading = eager ? "eager" : "lazy";
    if (eager) im.fetchPriority = "high";
    let src = u;
    if (/cdn\.polyhaven\.com/.test(src)) src = src.replace(/width=\d+/, "width=256");
    im.src = DIRECT.test(src) ? src : thumbUrl(src);
    im.onload = () => im.classList.add("in");
    im.onerror = () => { if (DIRECT.test(im.src)) { im.src = thumbUrl(u); return; } im.replaceWith(el("span", "mk-noimg", (name || "?")[0])); };
    return im;
  }
  // Compatibilité avec l'IA : ★★★ VRM (lèvres + regard + clignements), ★★ GLB animé ou riggé, ★ objet fixe
  const stars = (it) => it.format === "VRM" || it.lips ? 3 : it.animated ? 2 : 1;
  const starTip = ["", "Objet : il bouge et suit la souris en entier", "Personnage animé : tête, regard, animation ; bouche par la mâchoire", "Fait pour l'IA : lèvres synchronisées, regard, clignements, émotions"];
  function badge(l) {
    const L = l || {};
    const b = el("span", "mk-lic-b " + (L.label === "CC0" ? "cc0" : L.commercial === false ? "nc" : "by"), L.label || "?");
    b.title = L.label === "CC0" ? "Domaine public : aucun crédit demandé" : (L.credit ? "Crédit de l'auteur obligatoire" : "") + (L.commercial === false ? " · pas d'usage commercial" : "");
    return b;
  }

  function renderNav() {
    const nav = root.querySelector(".mk-nav"); nav.innerHTML = "";
    nav.appendChild(el("small", "mk-navt", "Téléchargement en un clic"));
    const rc = el("button", "mk-src" + (src === "reco" ? " on" : "")); rc.type = "button";
    rc.append(el("b", "", "★ Recommandés pour l'IA"), el("span", "", "modèles faits pour parler : lèvres, regard, émotions"));
    rc.addEventListener("click", () => { src = "reco"; renderNav(); search(true); }); nav.appendChild(rc);
    meta.sources.forEach(s => {
      const b = el("button", "mk-src" + (s.id === src ? " on" : "")); b.type = "button";
      b.append(el("b", "", s.name), el("span", "", s.kind === "VRM" ? "VRM · lèvres et regard" : "GLB · regard, animations"));
      if (s.key) b.appendChild(el("i", "mk-k " + (s.has_key ? "ok" : "no"), s.has_key ? "clé ✓" : (s.id === "sketchfab" ? "jeton pour télécharger" : "clé gratuite")));
      b.addEventListener("click", () => { src = s.id; renderNav(); search(true); });
      nav.appendChild(b);
    });
    const fv = el("button", "mk-src" + (src === "favs" ? " on" : "")); fv.type = "button";
    fv.append(el("b", "", `♥ Coups de cœur${FAVS.length ? " (" + FAVS.length + ")" : ""}`), el("span", "", "les modèles et objets que tu as gardés de côté"));
    fv.addEventListener("click", () => { src = "favs"; renderNav(); renderFavs(); }); nav.appendChild(fv);
    const mine = el("button", "mk-src" + (src === "mine" ? " on" : "")); mine.type = "button";
    mine.append(el("b", "", "Mes modèles"), el("span", "", "déjà sur ce PC"));
    mine.addEventListener("click", () => { src = "mine"; renderNav(); renderMine(); });
    nav.appendChild(mine);
    nav.appendChild(el("small", "mk-navt", "Autres sites gratuits"));
    meta.external.forEach(x => {
      const a = el("a", "mk-ext"); a.href = x.url; a.target = "_blank"; a.rel = "noopener";
      a.append(el("b", "", x.name + " ↗"), el("span", "", x.desc));
      a.addEventListener("click", () => startWatch(x.name));
      nav.appendChild(a);
    });
    nav.appendChild(el("small", "mk-navt", "Importer"));
    const imp = el("label", "mk-src mk-import"); imp.append(el("b", "", "Un fichier ou un .zip"), el("span", "", ".vrm, .glb, .gltf, .obj, ou .zip qui en contient"));
    const fi = el("input"); fi.type = "file"; fi.multiple = true; fi.accept = ".vrm,.glb,.gltf,.obj,.zip"; fi.hidden = true;
    fi.addEventListener("change", async () => { if (fi.files.length) { await window.Avatar.importFiles(fi.files, true); if (src === "mine") renderMine(); } });
    imp.appendChild(fi); nav.appendChild(imp);
    const dir = el("label", "mk-src mk-import"); dir.append(el("b", "", "Un dossier"), el("span", "", ".gltf + .bin + textures, tel quel"));
    const di = el("input"); di.type = "file"; di.webkitdirectory = true; di.hidden = true;
    di.addEventListener("change", async () => { if (di.files.length) await window.Avatar.importFiles(di.files, true); });
    dir.appendChild(di); nav.appendChild(dir);
    const dl = el("button", "mk-src mk-import"); dl.type = "button"; dl.append(el("b", "", "Depuis mes téléchargements"), el("span", "", "les .vrm / .glb / .zip récents"));
    dl.addEventListener("click", () => { src = "local"; renderNav(); renderLocal(); }); if (src === "local") dl.classList.add("on");
    nav.appendChild(dl);
  }

  function keyBox(s, msg) {
    const box = root.querySelector(".mk-keybox");
    if (!s || !s.key) { box.hidden = true; return; }
    box.hidden = false; box.innerHTML = "";
    const t = el("div", "mk-ktx");
    t.append(el("b", "", s.has_key ? `${s.name} est connecté.` : (s.id === "sketchfab" ? "Jeton Sketchfab gratuit (pour télécharger)" : "Clé Poly Pizza gratuite")),
      el("span", "", msg || (s.has_key ? "Tu peux le remplacer ou le retirer." : `Crée un compte gratuit, puis copie ${s.id === "sketchfab" ? "ton « API token »" : "ta clé API"} ici. Il est chiffré sur ce PC.`)));
    const a = el("a", "", "Ouvrir la page ↗"); a.href = s.key_url; a.target = "_blank"; a.rel = "noopener"; t.appendChild(a);
    const f = el("form", "mk-kf"); const i = el("input"); i.type = "password"; i.placeholder = s.has_key ? "nouvelle clé (vide = retirer)" : "colle ici"; i.autocomplete = "off";
    const go = el("button", "btn-sm", s.has_key ? "Remplacer" : "Enregistrer"); go.type = "submit";
    f.append(i, go);
    f.addEventListener("submit", async (e) => { e.preventDefault(); go.disabled = true;
      const r = await api("/models3d/key", { method: "POST", body: JSON.stringify({ source: s.id, key: i.value }) }).catch(() => ({ ok: false, result: "Serveur injoignable." }));
      go.disabled = false; toast(r.result, r.ok ? "success" : "error");
      if (r.ok) { meta = await api("/models3d/sources"); renderNav(); search(true); } });
    box.append(t, f);
  }

  // ---- coups de cœur : on garde la fiche de l'objet (image, auteur, licence) pour le retrouver sans rechercher
  let FAVS = []; try { FAVS = JSON.parse(localStorage.getItem("marketFavs") || "[]"); } catch (_) {}
  const favKey = (it) => it.source + ":" + it.id;
  const isFav = (it) => FAVS.some(f => favKey(f) === favKey(it));
  function toggleFav(it) {
    FAVS = isFav(it) ? FAVS.filter(f => favKey(f) !== favKey(it)) : [Object.assign({}, it)].concat(FAVS).slice(0, 120);
    try { localStorage.setItem("marketFavs", JSON.stringify(FAVS)); } catch (_) {}
  }
  function renderFavs() {
    const grid = root.querySelector(".mk-grid"), more = root.querySelector(".mk-more"); grid.innerHTML = ""; if (more) more.hidden = true;
    keyBox(null);
    if (!FAVS.length) { grid.appendChild(el("p", "mk-sub", "Aucun coup de cœur pour l'instant : clique sur ♡ sur un modèle ou un objet pour le garder ici.")); return; }
    FAVS.forEach((it, i) => grid.appendChild(card(it, meta.sources.find(x => x.id === it.source), i)));
  }
  async function search(reset) {
    if (busy || src === "mine" || src === "local" || src === "favs") return;
    busy = true;
    const grid = root.querySelector(".mk-grid"), more = root.querySelector(".mk-more");
    if (reset) { cursor = ""; grid.innerHTML = ""; for (let i = 0; i < 8; i++) grid.appendChild(el("div", "mk-card mk-skel")); }
    const real = src === "reco" ? "osa" : src;
    const s = meta.sources.find(x => x.id === real);
    keyBox(src === "reco" ? null : s);
    const params = new URLSearchParams({ source: real, q, cursor, license, characters, animated });
    const r = await api("/models3d/search?" + params).catch(() => ({ items: [], error: "Serveur injoignable." }));
    if (src === "reco" && reset) {
      // + les modèles VRM publiés sur Sketchfab (marqués « vrm »), s'il y a un jeton
      const sk = meta.sources.find(x => x.id === "sketchfab");
      if (sk && sk.has_key && !cursor) {
        const r2 = await api("/models3d/search?" + new URLSearchParams({ source: "sketchfab", q: (q ? q + " " : "") + "vrm", license, characters: true })).catch(() => ({ items: [] }));
        r.items = r.items.concat((r2.items || []).filter(i => i.lips).slice(0, 12));
      }
      grid.innerHTML = "";
      const head = el("div", "mk-reco mk-vroid");
      const tx = el("div"); tx.append(el("b", "", "Des milliers de personnages style VRoid, gratuits"),
        el("span", "", "Sur VRoid Hub, ouvre un personnage marqué « Téléchargement autorisé » et clique « Télécharger » : il apparaît ici tout seul et devient l'IA (bouche, regard, clignements, émotions). Ou crée le tien dans VRoid Studio, gratuit."));
      const btns = el("div", "mk-vroid-btns");
      const hub = el("a", "btn-sm", "Ouvrir VRoid Hub ↗"); hub.href = "https://hub.vroid.com/en/models?is_downloadable=1"; hub.target = "_blank"; hub.rel = "noopener";
      hub.addEventListener("click", () => startWatch("VRoid Hub"));
      const studioL = el("a", "btn-secondary btn-sm", "VRoid Studio ↗"); studioL.href = "https://vroid.com/en/studio"; studioL.target = "_blank"; studioL.rel = "noopener";
      const booth = el("a", "btn-secondary btn-sm", "VRM gratuits sur Booth ↗"); booth.href = "https://booth.pm/en/search/VRM?max_price=0"; booth.target = "_blank"; booth.rel = "noopener";
      booth.addEventListener("click", () => startWatch("Booth"));
      btns.append(hub, studioL, booth);
      head.append(tx, btns);
      grid.appendChild(head);
      if (!cursor) {
        const rv = await api("/models3d/search?" + new URLSearchParams({ source: "vroid", q })).catch(() => ({ items: [] }));
        if ((rv.items || []).length) {
          grid.appendChild(el("p", "mk-sub", "Personnages VRoid officiels — style manga, la bouche suit la voix (a i u e o), regard et émotions :"));
          const vs = meta.sources.find(x => x.id === "vroid") || s;
          rv.items.forEach((it, i) => grid.appendChild(card(it, vs, i)));
        }
      }
      grid.appendChild(el("p", "mk-sub", "Plus de 300 autres avatars VRM gratuits (Open Source Avatars) :"));
    }
    busy = false;
    if (reset && src !== "reco") grid.innerHTML = "";
    if (reset && src === "polyhaven") grid.appendChild(el("p", "mk-sub", "Poly Haven n'a que des décors et objets (pas de personnages) : « Dans la chambre » les pose dans la chambre 3D de ton personnage."));
    if (reset && src === "reco") grid.querySelectorAll(".mk-skel").forEach(x => x.remove());
    if (r.error && !r.items.length) { grid.appendChild(el("p", "api-out bad mk-err", r.error)); more.hidden = true; return; }
    if (!r.items.length && reset) grid.appendChild(el("p", "hint mk-err", "Aucun modèle trouvé : essaie un autre mot (en anglais, c'est souvent mieux : girl, robot, cat…)."));
    const base = grid.querySelectorAll(".mk-card").length;
    r.items.forEach((it, i) => grid.appendChild(card(it, meta.sources.find(x => x.id === it.source) || s, base + i)));
    cursor = r.next || ""; more.hidden = !cursor;
  }

  function card(it, s, idx = 99) {
    const c = el("article", "mk-card");
    const th = el("div", "mk-th");
    if (it.thumb) th.appendChild(thumbImg(it.thumb, it.name, idx < 10));
    else th.appendChild(el("span", "mk-noimg", (it.name || "?")[0]));
    const tags = el("div", "mk-tags");
    tags.appendChild(badge(it.license));
    tags.appendChild(el("span", "mk-t " + (it.format === "VRM" ? "vrm" : ""), it.format === "VRM" ? "VRM · lèvres" : "GLB"));
    if (it.animated) tags.appendChild(el("span", "mk-t", "animé"));
    th.appendChild(tags);
    const heart = el("button", "mk-heart" + (isFav(it) ? " on" : ""), isFav(it) ? "♥" : "♡"); heart.type = "button";
    heart.title = isFav(it) ? "Retirer des coups de cœur" : "Garder dans mes coups de cœur"; heart.setAttribute("aria-pressed", isFav(it) ? "true" : "false");
    heart.addEventListener("click", (ev) => { ev.stopPropagation(); toggleFav(it); const on = isFav(it); heart.classList.toggle("on", on); heart.textContent = on ? "♥" : "♡";
      heart.setAttribute("aria-pressed", on ? "true" : "false"); renderNav(); if (src === "favs") renderFavs(); });
    th.appendChild(heart);
    const body = el("div", "mk-body");
    const sr = el("span", "mk-stars", "★".repeat(stars(it)) + "☆".repeat(3 - stars(it))); sr.title = "Compatibilité avec l'IA : " + starTip[stars(it)];
    body.append(el("b", "", it.name), sr, el("span", "mk-auth", [it.author && "par " + it.author, it.collection].filter(Boolean).join(" · ")));
    const info = [it.faces ? `${Math.round(it.faces / 1000)} k faces` : "", it.size ? `${(it.size / 1048576).toFixed(1).replace(".", ",")} Mo` : ""].filter(Boolean).join(" · ");
    if (info) body.appendChild(el("small", "", info));
    const acts = el("div", "mk-acts");
    const use = el("button", "btn-sm", "Utiliser"); use.type = "button";
    use.addEventListener("click", () => get(it, use, s));
    const roomKey = it.source === "polyhaven" ? it.id : ["sketchfab", "polypizza", "khronos"].includes(it.source) ? it.source + ":" + it.id : "";
    const roomMeta = { name: it.name || "", thumb: it.thumb || "", url: it.source === "polypizza" ? it.url || "" : "", author: it.author || "", license: (it.license && it.license.label) || "" };
    if (pick && roomKey && window.Room) {
      // choix d'un meuble pour une place précise de la chambre
      const put = el("button", "btn-sm", "Mettre comme " + pick.label.toLowerCase()); put.type = "button";
      put.addEventListener("click", async () => { put.disabled = true; put.textContent = "Installation…"; await window.Room.setSlot(pick.slot, roomKey, roomMeta); close(); });
      acts.appendChild(put);
    } else if (roomKey && window.Room && (it.source === "polyhaven" || it.source === "khronos" || !characters)) {
      // un objet de décor : il va dans la chambre 3D du personnage (pas comme avatar)
      const add = el("button", "btn-sm", "Dans la chambre"); add.type = "button"; add.title = "Ajouter cet objet dans la chambre 3D du personnage";
      add.addEventListener("click", async () => { add.disabled = true; add.textContent = "Ajout…"; const ok = await window.Room.addExtra(roomKey, it.name, roomMeta); add.textContent = ok ? "✓ Dans la chambre" : "Dans la chambre"; add.disabled = false; });
      acts.appendChild(add);
      if (it.source !== "polyhaven") { use.className = "btn-ghost-sm"; use.textContent = "Comme avatar"; acts.appendChild(use); }
    } else acts.appendChild(use);
    if (it.page) { const a = el("a", "btn-ghost-sm", "Page ↗"); a.href = it.page; a.target = "_blank"; a.rel = "noopener"; acts.appendChild(a); }
    body.appendChild(acts);
    c.append(th, body);
    return c;
  }

  async function get(it, btn, s) {
    if (it.source === "sketchfab" && s && !s.has_key) { keyBox(s, "Ce modèle est sur Sketchfab : il faut ton jeton API gratuit pour le télécharger (une seule fois)."); root.querySelector(".mk-keybox input").focus(); return; }
    const old = btn.textContent; btn.disabled = true; btn.textContent = "Téléchargement…";
    try {
      const r = await fetch("/models3d/download?" + new URLSearchParams({ source: it.source, id: it.id || "", url: it.url || "" }));
      if (!r.ok) { const j = await r.json().catch(() => ({})); if (j.needs_key) keyBox(s, j.error); throw new Error(j.error || "erreur " + r.status); }
      btn.textContent = "Installation…";
      const buf = await r.arrayBuffer();
      const ext = r.headers.get("X-Model-Kind") === "VRM" ? ".vrm" : ".glb";
      const credit = { author: it.author || "", author_url: it.author_url || "", license: it.license || {}, source: (meta.sources.find(x => x.id === it.source) || {}).name || it.source, page: it.page || "" };
      const rec = await window.Avatar.importBuffer((it.name || "modele").replace(/[\\/:*?"<>|]/g, "_") + ext, buf, true, { name: it.name, credit, thumb: it.thumb || "" });
      if (rec) { btn.textContent = "✓ Utilisé"; toast(`${it.name} est ton avatar.${it.license && it.license.credit ? " Licence " + it.license.label + " : crédite " + (it.author || "l'auteur") + " si tu le montres." : ""}`, "success"); }
      else btn.textContent = old;
    } catch (e) { toast("Téléchargement impossible : " + (e.message || e), "error"); btn.textContent = old; }
    finally { btn.disabled = false; }
  }

  async function renderMine() {
    keyBox(null);
    root.querySelector(".mk-more").hidden = true;
    const grid = root.querySelector(".mk-grid"); grid.innerHTML = "";
    let list = await window.VRM.store.list().catch(() => []);
    list = list.sort((x, y) => (!!y.fav - !!x.fav) || (y.ts - x.ts));
    const cur = window.Avatar.current && window.Avatar.current();
    if (!list.length) grid.appendChild(el("p", "hint mk-err", "Aucun personnage pour l'instant : prends-en un dans « Personnages VRoid » ou « Recommandés pour l'IA », sur VRoid Hub, ou importe un .vrm."));
    else grid.appendChild(el("p", "mk-sub", `${list.length} personnage${list.length > 1 ? "s" : ""} sur ce PC — « Fiche » montre ce que chacun sait faire (lèvres, regard, émotions, physique des cheveux).`));
    list.forEach(m => {
      const c = el("article", "mk-card mk-mine" + (cur === m.id ? " on" : ""));
      const th = el("div", "mk-th");
      if (m.thumb) { const im = el("img"); im.src = thumbUrl(m.thumb); im.alt = ""; im.onload = () => im.classList.add("in"); im.onerror = () => im.replaceWith(el("span", "mk-noimg", m.name[0])); th.appendChild(im); } else th.appendChild(el("span", "mk-noimg", m.name[0]));
      const tags = el("div", "mk-tags"); if (m.credit && m.credit.license && m.credit.license.label) tags.appendChild(badge(m.credit.license)); tags.appendChild(el("span", "mk-t" + (/VRM/.test(m.kind) ? " vrm" : ""), m.kind)); th.appendChild(tags);
      const fav = el("button", "mk-fav" + (m.fav ? " on" : ""), m.fav ? "★" : "☆"); fav.type = "button"; fav.title = m.fav ? "Retirer des favoris" : "Mettre en favori";
      fav.addEventListener("click", async () => { await window.VRM.store.update(m.id, { fav: !m.fav }); renderMine(); }); th.appendChild(fav);
      const b = el("div", "mk-body");
      b.append(el("b", "", m.name), el("span", "mk-auth", [m.credit && m.credit.author && "par " + m.credit.author, m.credit && m.credit.source].filter(Boolean).join(" · ") || m.file), el("small", "", `${(m.size / 1048576).toFixed(1).replace(".", ",")} Mo`));
      const acts = el("div", "mk-acts");
      const u = el("button", "btn-sm", cur === m.id ? "Utilisé" : "Utiliser"); u.type = "button"; u.addEventListener("click", () => { window.Avatar.use(m.id); renderMine(); });
      const f = el("button", "btn-secondary btn-sm", "Fiche"); f.type = "button"; f.addEventListener("click", () => fiche(m));
      acts.append(u, f);
      if (m.credit && m.credit.page) { const a2 = el("a", "btn-ghost-sm", "Page ↗"); a2.href = m.credit.page; a2.target = "_blank"; a2.rel = "noopener"; acts.appendChild(a2); }
      b.appendChild(acts); c.append(th, b); grid.appendChild(c);
    });
  }
  // Fiche d'un personnage : ce qu'il sait faire, essai en direct, renommer, exporter, supprimer
  async function fiche(m) {
    const grid = root.querySelector(".mk-grid"); grid.innerHTML = "";
    const rec = await window.VRM.store.get(m.id).catch(() => null);
    if (!rec) { renderMine(); return; }
    let A = null; try { A = window.VRM.analyze(rec.buf); } catch (_) {}
    const box = el("section", "mk-fiche");
    const back = el("button", "btn-ghost-sm", "← Mes modèles"); back.type = "button"; back.addEventListener("click", renderMine);
    const head = el("div", "mk-fh");
    const th = el("div", "mk-fth"); if (m.thumb) { const im = el("img"); im.src = thumbUrl(m.thumb); im.alt = ""; th.appendChild(im); } else th.textContent = m.name[0];
    const nm = el("input", "mk-fname"); nm.value = m.name; nm.setAttribute("aria-label", "Nom du personnage");
    nm.addEventListener("change", async () => { await window.VRM.store.update(m.id, { name: nm.value.trim() || m.name }); document.dispatchEvent(new CustomEvent("avatar-models-changed")); });
    const sub = el("p", "hint", [A && A.kind, `${(m.size / 1048576).toFixed(1).replace(".", ",")} Mo`, A && `${A.tris.toLocaleString("fr-FR")} triangles`, A && `${A.textures} textures`, (A && A.author) || (m.credit && m.credit.author) ? "par " + ((A && A.author) || m.credit.author) : "", (A && A.license) || ""].filter(Boolean).join(" · "));
    const hx = el("div"); hx.append(nm, sub); head.append(th, hx);
    const caps = el("div", "mk-caps");
    const cap = (ok, label, detail) => { const d = el("div", "mk-cap" + (ok ? " ok" : ok === null ? " mid" : "")); d.append(el("i", "", ok ? "✓" : ok === null ? "~" : "✗"), el("b", "", label), el("small", "", detail)); caps.appendChild(d); };
    if (A) {
      cap(A.lips.length >= 3 ? true : A.lips.length ? null : false, "Lèvres qui parlent", A.lips.length >= 3 ? `formes ${A.lips.join(", ")}` : A.lips.length ? `seulement ${A.lips.join(", ")}` : "pas de formes de bouche : la tête suit la voix à la place");
      cap(A.blink, "Clignements", A.blink ? "les yeux clignent naturellement" : "yeux toujours ouverts");
      cap(A.eyes ? true : A.head ? null : false, "Regard", A.eyes ? "les yeux te suivent" : A.head ? "la tête te suit (pas d'os d'yeux)" : "ne peut pas te regarder");
      cap(A.emotions.length >= 3 ? true : A.emotions.length ? null : false, "Émotions", A.emotions.length ? A.emotions.map(k => ({ happy: "joie", sad: "tristesse", angry: "colère", surprised: "surprise", relaxed: "sourire doux" })[k]).join(", ") : "visage fixe");
      cap(A.springs > 0 ? true : null, "Physique cheveux / vêtements", A.springs ? `${A.springs} os qui bougent avec les mouvements` : "cheveux et vêtements rigides");
      cap(A.arms && A.legs ? true : A.arms ? null : false, "Corps (chambre 3D)", A.arms && A.legs ? "peut marcher, s'asseoir, danser, dormir" : A.arms ? "bras seulement" : "squelette non reconnu");
    } else caps.appendChild(el("p", "api-out bad", "Fichier illisible."));
    const acts = el("div", "mk-acts mk-facts");
    const B = (t, cls, fn) => { const x = el("button", cls, t); x.type = "button"; x.addEventListener("click", fn); acts.appendChild(x); return x; };
    B(window.Avatar.current && window.Avatar.current() === m.id ? "Utilisé" : "Utiliser", "btn-sm", () => { window.Avatar.use(m.id); fiche(m); });
    B("▶ Essayer (voix, émotions)", "btn-secondary btn-sm", () => tryModel(m));
    B("Exporter le fichier", "btn-ghost-sm", () => { const a2 = el("a"); a2.href = URL.createObjectURL(new Blob([rec.buf], { type: "model/gltf-binary" })); a2.download = (m.name || "personnage").replace(/[^\w\- ]+/g, "") + (/VRM/.test(m.kind) ? ".vrm" : ".glb"); a2.click(); setTimeout(() => URL.revokeObjectURL(a2.href), 5000); });
    B("Supprimer", "btn-ghost-sm mk-danger", async () => { if (!confirm(`Supprimer « ${m.name} » de l'app ?`)) return; const cur = window.Avatar.current && window.Avatar.current(); await window.VRM.store.del(m.id); if (cur === m.id) { const rest = await window.VRM.store.list().catch(() => []); window.Avatar.use(rest[0] ? rest[0].id : ""); } renderMine(); });
    box.append(back, head, caps, acts);
    grid.appendChild(box);
  }
  function tryModel(m) {
    // essai en direct : le personnage s'affiche, dit « a i ou é o », cligne, puis passe par ses émotions
    if (window.Avatar.current && window.Avatar.current() !== m.id) window.Avatar.use(m.id);
    if (!window.Avatar.on()) window.Avatar.on(true);
    const S = window.Avatar.animState;
    const emit = (n, d) => dispatchEvent(new CustomEvent(n, { detail: d }));
    if (window.Speech && window.Speech.speak) window.Speech.speak("Bonjour ! Regarde : a, i, ou, é, o. Je peux sourire, être triste, en colère, ou surprise.");
    else { emit("voice-start", {}); emit("voice-chunk", { text: "Bonjour ! a, i, ou, é, o.", rate: 0.8 }); setTimeout(() => emit("voice-end", {}), 3500); }
    ["joie", "triste", "serieux", "surprise", "sourire"].forEach((md, i) => setTimeout(() => { if (S) { S.mood = md; S.moodUntil = performance.now() + 1400; } }, 3800 + i * 1500));
    toast("Regarde ton personnage : lèvres, clignements, puis émotions.", "info");
  }

  async function renderLocal() {
    keyBox(null); root.querySelector(".mk-more").hidden = true;
    const grid = root.querySelector(".mk-grid"); grid.replaceChildren(el("p", "hint mk-err", "Recherche dans Téléchargements, Bureau et Documents…"));
    const items = await listLocal();
    grid.innerHTML = "";
    if (!items.length) { grid.appendChild(el("p", "hint mk-err", "Aucun modèle trouvé. Télécharge un .vrm, .glb ou un .zip de modèle, il apparaîtra ici.")); return; }
    items.forEach(f => {
      const c = el("article", "mk-card"); const th = el("div", "mk-th"); th.appendChild(el("span", "mk-noimg", f.zip ? "ZIP" : f.name.split(".").pop().toUpperCase()));
      const b = el("div", "mk-body"); b.append(el("b", "", f.name), el("span", "mk-auth", `${f.folder} · ${new Date(f.ts * 1000).toLocaleDateString("fr-FR")}`), el("small", "", `${(f.size / 1048576).toFixed(1).replace(".", ",")} Mo`));
      const a = el("div", "mk-acts"); const u = el("button", "btn-sm", "Utiliser"); u.type = "button";
      u.addEventListener("click", async () => { u.disabled = true; u.textContent = f.zip ? "Ouverture…" : "Import…"; const r = await window.Avatar.importLocalPath(f.path, true); u.disabled = false; u.textContent = r ? "✓ Utilisé" : "Utiliser"; });
      a.appendChild(u); b.appendChild(a); c.append(th, b); grid.appendChild(c);
    });
  }

  // ---------- surveillance du dossier Téléchargements (VRoid Hub, Booth, Quaternius…) ----------
  async function listLocal() { const r = await api("/avatars/local").catch(() => ({ items: [] })); return r.items || []; }
  async function startWatch(site) {
    if (!seen) seen = new Set((await listLocal()).map(f => f.path + f.ts));
    const ban = root.querySelector(".mk-banner");
    ban.hidden = false; ban.className = "mk-banner wait";
    ban.textContent = `Je surveille ton dossier Téléchargements : télécharge un modèle (.vrm, .glb ou .zip) sur ${site}, il apparaîtra ici tout seul.`;
    clearInterval(watch);
    watch = setInterval(async () => {
      if (!root.classList.contains("visible")) return;
      const fresh = (await listLocal()).filter(f => !seen.has(f.path + f.ts));
      if (!fresh.length) return;
      fresh.forEach(f => seen.add(f.path + f.ts));
      const f = fresh[0];
      ban.className = "mk-banner found"; ban.innerHTML = "";
      ban.append(el("span", "", `Nouveau modèle trouvé : ${f.name}`));
      const b = el("button", "btn-sm", "Utiliser"); b.type = "button";
      b.addEventListener("click", async () => { b.disabled = true; await window.Avatar.importLocalPath(f.path, true, { credit: { source: site } }); ban.hidden = true; });
      ban.appendChild(b);
    }, 3000);
  }

  // open(source, { query, pick: { slot, label } }) : en mode « choix d'un meuble », les objets se posent dans la chambre
  async function open(source, o) {
    if (!root) build();
    document.body.appendChild(root);   // passe devant les autres fenêtres (ex. la chambre)
    root.classList.add("visible");
    o = o || {};
    pick = o.pick || null;
    if (o.query != null) { q = o.query; root.querySelector(".mk-bar input").value = q; }
    if (pick || o.objects) { characters = false; root.querySelector(".mk-char").checked = false; }
    const ban = root.querySelector(".mk-banner");
    if (pick) {
      ban.hidden = false; ban.innerHTML = "";
      ban.append(el("b", "", `Choisis : ${pick.label.toLowerCase()} pour sa chambre`), el("span", "", " — de vrais modèles 3D des sites gratuits (Poly Haven sans compte ; Sketchfab et Poly Pizza avec leur clé gratuite)."));
      const x = el("button", "btn-ghost-sm", "Annuler"); x.type = "button"; x.addEventListener("click", () => { pick = null; ban.hidden = true; search(true); }); ban.appendChild(x);
    } else if (ban.dataset.pick) ban.hidden = true;
    ban.dataset.pick = pick ? "1" : "";
    meta = await api("/models3d/sources").catch(() => null);
    if (!meta) { root.querySelector(".mk-grid").replaceChildren(el("p", "api-out bad", "Serveur injoignable.")); return; }
    if (["anims", "voices", "chars"].includes(source)) { section(source); return; }
    if (SEC !== "models") section("models");
    if (source) src = source;
    renderNav();
    if (src === "mine") renderMine(); else if (src === "local") renderLocal(); else if (src === "favs") renderFavs(); else search(true);
    setTimeout(() => root.querySelector(".mk-bar input").focus(), 50);
  }
  function close() { if (root) root.classList.remove("visible"); clearInterval(watch); if (pick) { pick = null; const b = root.querySelector(".mk-banner"); b.hidden = true; b.dataset.pick = ""; } }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && root && root.classList.contains("visible")) close(); });
  document.addEventListener("avatar-models-changed", () => { if (root && root.classList.contains("visible") && src === "mine") renderMine(); });
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Avatar 3D", icon: "🛒", label: "Marketplace 3D : modèles gratuits", run: () => open() },
    { group: "Avatar 3D", icon: "🛒", label: "Mes modèles 3D", run: () => open("mine") },
    { group: "Avatar 3D", icon: "💃", label: "Marketplace : animations", run: () => open("anims") },
    { group: "Avatar 3D", icon: "🎭", label: "Marketplace : caractères (tsundere, kuudere…)", run: () => open("chars") },
  ]);
  // L'IA a choisi un modèle (outil avatar_use) : on le télécharge et on l'enfile
  async function useItem(it) {
    if (!root) build();
    if (!meta) meta = await api("/models3d/sources").catch(() => ({ sources: [], external: [] }));
    const s = meta.sources.find(x => x.id === it.source);
    if (window.Avatar && !window.Avatar.on()) window.Avatar.on(true);
    const fake = document.createElement("button");
    await get(it, fake, s);
  }
  const prevExtra = window.handleExtraEvent;
  window.handleExtraEvent = function (msg) {
    try { if (msg && msg.type === "avatar_use" && msg.payload) useItem(msg.payload); } catch (_) {}
    return prevExtra ? prevExtra(msg) : false;
  };
  window.Market = { open, close, useItem };
})();
