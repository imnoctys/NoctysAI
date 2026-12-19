// ===================================================================================
// Studio vidéo : choisis des images (les tiennes ou celles créées par l'IA), un texte (ou fais-le écrire), une voix,
// un format — NoctysAI monte une vidéo MP4 sous-titrée avec zooms doux, fondus et musique de fond.
// ===================================================================================
(() => {
  const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const call = async (m, u, b) => (await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined })).json();
  const raw = (p) => "/workspace/raw?path=" + encodeURIComponent(p);
  let dlg, chosen = [], poll = null;
  async function workspaceImages() {
    const out = [];
    for (const dir of ["images", "uploads"]) {
      try {
        const d = await call("GET", "/workspace/list?path=" + dir);
        (d.entries || []).filter(e => !e.dir && /\.(png|jpe?g|webp)$/i.test(e.name)).forEach(e => out.push(e.path));
      } catch (_) {}
    }
    return out.slice(-60).reverse();
  }
  async function open() {
    if (!dlg) { dlg = mk("dialog", "tp-dlg vs-dlg"); document.body.append(dlg); }
    dlg.innerHTML = "";
    const st = await call("GET", "/video");
    const head = mk("div", "tp-head"); head.append(mk("h2", "", "Studio vidéo"));
    const x = mk("button", "icon-btn", "✕"); x.type = "button"; x.addEventListener("click", () => dlg.close()); head.append(x);
    dlg.append(head);
    if (!st.ffmpeg) {
      const w = mk("div", "vs-warn"); w.append(mk("span", "", "FFmpeg (le moteur de montage) n'est pas encore installé : environ 30 Mo, une seule fois."));
      const b = mk("button", "btn-sm", "Installer FFmpeg"); b.type = "button";
      b.addEventListener("click", async () => { b.disabled = true; b.textContent = "Installation…"; const r = await call("POST", "/video/ffmpeg/install"); window.toast && window.toast(r.result, r.ok ? "success" : "error"); open(); });
      w.append(b); dlg.append(w);
    }
    const grid = mk("div", "vs-grid");
    // 1. images
    const c1 = mk("section", "vs-col"); c1.append(mk("h3", "", "1. Images (dans l'ordre)"));
    const pics = mk("div", "vs-pics");
    const imgs = await workspaceImages();
    if (!imgs.length) pics.append(mk("p", "hint", "Aucune image : crée-en avec le Studio images ou ajoute les tiennes."));
    const paintSel = () => pics.querySelectorAll(".vs-pic").forEach(el => { const i = chosen.indexOf(el.dataset.p); el.classList.toggle("on", i >= 0); el.querySelector("i").textContent = i >= 0 ? i + 1 : ""; });
    imgs.forEach(p => { const b = mk("button", "vs-pic"); b.type = "button"; b.dataset.p = p; const im = mk("img"); im.src = raw(p); im.loading = "lazy"; b.append(im, mk("i"));
      b.addEventListener("click", () => { const i = chosen.indexOf(p); i >= 0 ? chosen.splice(i, 1) : chosen.push(p); paintSel(); }); pics.append(b); });
    const up = mk("input"); up.type = "file"; up.accept = "image/*"; up.multiple = true;
    up.addEventListener("change", async () => {
      for (const f of up.files) { const r = await new Promise(res => { const rd = new FileReader(); rd.onload = async () => res(await (await fetch("/upload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: f.name, data_b64: String(rd.result).split(",")[1] }) })).json()); rd.readAsDataURL(f); }); if (r.path) chosen.push(r.path); }
      open();
    });
    c1.append(pics, mk("small", "hint", "Ajouter mes images :"), up);
    // 2. texte
    const c2 = mk("section", "vs-col"); c2.append(mk("h3", "", "2. Texte lu par la voix"));
    const subj = mk("input", "vs-in"); subj.placeholder = "Sujet (ex. 3 astuces pour mieux dormir)";
    const secs = mk("select", "vs-in"); [[30, "30 s"], [45, "45 s"], [60, "1 min"], [90, "1 min 30"], [180, "3 min"]].forEach(([v, l]) => { const o = mk("option", "", l); o.value = v; if (v === 45) o.selected = true; secs.append(o); });
    const write = mk("button", "ghost-btn btn-sm", "✨ L'IA écrit le texte"); write.type = "button";
    const script = mk("textarea", "vs-in"); script.rows = 8; script.placeholder = "Le texte de la vidéo. Chaque image dure le temps de ses phrases.";
    write.addEventListener("click", async () => { write.disabled = true; write.textContent = "Écriture…"; const r = await call("POST", "/video/script", { subject: subj.value, seconds: +secs.value }); write.disabled = false; write.textContent = "✨ L'IA écrit le texte"; if (r.script) script.value = r.script; else window.toast && window.toast(r.error, "error"); });
    const row = mk("div", "vs-row"); row.append(subj, secs, write);
    c2.append(row, script);
    // 3. réglages
    const c3 = mk("section", "vs-col"); c3.append(mk("h3", "", "3. Format et voix"));
    const fmts = mk("div", "vs-row"); let fmt = "9:16";
    [["9:16", "TikTok, Reels, Shorts"], ["16:9", "YouTube"], ["1:1", "Carré"]].forEach(([f, l]) => { const b = mk("button", "vs-fmt" + (f === fmt ? " on" : "")); b.type = "button"; b.append(mk("b", "", f), mk("small", "", l));
      b.addEventListener("click", () => { fmt = f; fmts.querySelectorAll(".vs-fmt").forEach(x => x.classList.toggle("on", x === b)); }); fmts.append(b); });
    const voice = mk("input", "vs-in"); voice.placeholder = "Voix Edge (vide = Vivienne, française)"; voice.value = localStorage.getItem("vsVoice") || "";
    const subs = mk("label", "pk-chk"); const sc = mk("input"); sc.type = "checkbox"; sc.checked = true; subs.append(sc, " Sous-titres incrustés");
    const title = mk("input", "vs-in"); title.placeholder = "Nom du fichier (facultatif)";
    const make = mk("button", "btn-sm", "🎬 Monter la vidéo"); make.type = "button";
    const prog = mk("div", "vs-prog");
    make.addEventListener("click", async () => {
      if (!chosen.length) return window.toast && window.toast("Choisis au moins une image.", "error");
      localStorage.setItem("vsVoice", voice.value);
      const r = await call("POST", "/video/make", { images: chosen, script: script.value, format: fmt, voice: voice.value, subs: sc.checked, title: title.value });
      if (!r.ok) return window.toast && window.toast(r.result, "error");
      make.disabled = true;
      clearInterval(poll); poll = setInterval(async () => {
        const s = await call("GET", "/video"); const j = s.job || {};
        prog.innerHTML = ""; prog.append(mk("span", "", `${j.label || ""} ${j.pct ? j.pct + " %" : ""}`));
        if (j.status !== "run") { clearInterval(poll); make.disabled = false; if (j.status === "ok") { const v = mk("video", "md-video"); v.src = raw(j.path); v.controls = true; prog.append(v); } else if (j.label) prog.append(mk("span", "lib-err", " " + j.label)); }
      }, 1200);
    });
    c3.append(fmts, voice, subs, title, make, prog);
    grid.append(c1, c2, c3);
    dlg.append(grid);
    if (st.videos && st.videos.length) {
      const list = mk("div", "vs-list"); list.append(mk("h3", "", "Mes vidéos"));
      st.videos.slice(0, 8).forEach(v => { const a = mk("a", "", `${v.name} · ${v.duration ? Math.round(v.duration) + " s" : ""} · ${v.format || ""}`); a.href = raw(v.path); a.target = "_blank"; list.append(a); });
      dlg.append(list);
    }
    paintSel();
    if (!dlg.open) dlg.showModal();
  }
  window.VideoStudio = { open };
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([{ group: "Créer", icon: "🎬", label: "Studio vidéo : images + texte + voix → vidéo sous-titrée", run: open }]);
  const ig = document.querySelector(".ig-rail");
  const anchor = ig || document.querySelector('.rail-btn[data-tab="accounts"]');
  if (anchor) {
    const b = mk("button", "rail-btn vs-rail"); b.type = "button"; b.title = "Studio vidéo : une vidéo sous-titrée à partir d'images, d'un texte et d'une voix";
    b.innerHTML = '<span class="rail-icon">🎬</span><span class="rail-label">Vidéo</span>';
    b.addEventListener("click", open); anchor.after(b);
  }
})();
