// ===================================================================================
// Mon profil : comment l'IA t'appelle (prénom, surnom), tu ou vous, accords, ton préféré, qui tu es, ce qu'elle doit
// éviter, et ta photo (ou un émoji / tes initiales) affichée à côté de tes messages. L'IA le lit à chaque réponse.
// Accès : ta pastille en bas du menu, Personnalisation, ou Ctrl+K. L'IA peut aussi le changer (« appelle-moi Léo »).
// ===================================================================================
(function () {
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const api = async (method, url, body) => (await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json().catch(() => ({}));
  const say = (m, k) => typeof toast === "function" && toast(m, k || "info");
  const COLORS = ["#7c6cff", "#22c3a6", "#ff8a4c", "#ef5da8", "#3fa7ff", "#f4c542", "#8bd450", "#b07cff"];
  const EMOJIS = ["", "😎", "🦊", "🐱", "🐼", "🦁", "🐺", "👾", "🚀", "🎮", "🎧", "⚡", "🌙", "🔥"];
  const TONES = [["chaleureux", "Chaleureux"], ["pro", "Professionnel"], ["direct", "Direct"], ["drole", "Drôle"], ["doux", "Doux"], ["enthousiaste", "Enthousiaste"]];
  let P = {};
  try { P = JSON.parse(localStorage.getItem("userProfileCache") || "{}"); } catch (_) {}

  const display = () => P.call_me || P.nickname || P.name || "";
  const initials = () => (P.name || P.nickname || P.call_me || "Toi").split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
  function applyLook() {
    const r = document.documentElement;
    const on = P.show_photo !== false;
    r.classList.toggle("has-user-avatar", on);
    r.classList.toggle("has-user-name", !!P.show_name && !!display());
    r.style.setProperty("--user-photo", P.photo ? `url("${P.photo}")` : "none");
    r.style.setProperty("--user-initial", JSON.stringify(P.photo ? "" : (P.emoji || initials())));
    r.style.setProperty("--user-color", P.color || COLORS[0]);
    r.style.setProperty("--user-name", JSON.stringify(display()));
    paintChip(); greet();
  }
  // Salut personnalisé sur l'écran d'accueil
  function greet() {
    if (P.greeting === false) return;
    const e = document.querySelector(".chat-empty > div:nth-child(2)");
    const n = display();
    if (!e || !n || e.dataset.named === n) return;
    const h = new Date().getHours();
    const hello = h < 6 ? "Bonne nuit" : h < 18 ? "Bonjour" : "Bonsoir";
    e.textContent = P.address === "vous" ? `${hello} ${n} ! Que puis-je faire pour vous ?` : `${hello} ${n} ! Que veux-tu que je fasse ?`;
    e.dataset.named = n;
  }
  const chatEl = document.getElementById("chat");
  if (chatEl) new MutationObserver(() => greet()).observe(chatEl, { childList: true });

  // ---------- pastille en bas du menu ----------
  let chip = null;
  function paintChip() {
    const foot = document.querySelector(".sb-foot");
    if (!foot) return;
    if (!chip) { chip = el("button", "up-chip"); chip.type = "button"; chip.title = "Mon profil : comment l'IA t'appelle, ta photo…"; chip.addEventListener("click", open); foot.prepend(chip); }
    chip.innerHTML = "";
    chip.append(face(26), el("span", "up-chip-n rail-label", display() || "Mon profil"));
  }
  const clair = (hex) => { const v = [1, 3, 5].map(i => parseInt(String(hex).slice(i, i + 2), 16) / 255 || 0).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2] > .18; };      // lettre noire ou blanche, selon ce qui se lit
  function face(size) {
    const f = el("span", "up-face"); f.style.width = f.style.height = size + "px"; const c = P.color || COLORS[0]; f.style.background = P.photo ? `center/cover url("${P.photo}")` : c; if (!P.photo) f.style.color = clair(c) ? "#111" : "#fff";
    if (!P.photo) { f.textContent = P.emoji || initials(); f.style.fontSize = Math.max(12, Math.round(size * (P.emoji ? 0.55 : 0.4))) + "px"; }
    return f;
  }

  // ---------- fenêtre « Mon profil » ----------
  let root = null, draft = null;
  function open() {
    draft = Object.assign({ address: "tu", show_photo: true, greeting: true }, P);
    if (!root) {
      root = el("div", "arena up-modal"); root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Mon profil");
      root.innerHTML = `<form class="ar-box up-box"><header class="ar-head"><div><h2>Mon profil</h2><p>Comment l'IA s'adresse à toi et ce qu'elle sait de toi. Gardé sur ce PC.</p></div><button type="button" class="ar-x" aria-label="Fermer">×</button></header><div class="up-body"></div><footer class="up-foot"><span class="up-preview" aria-live="polite"></span><button type="submit">Enregistrer</button></footer></form>`;
      document.body.appendChild(root);
      root.querySelector(".ar-x").addEventListener("click", () => root.classList.remove("visible"));
      root.addEventListener("mousedown", (e) => { if (e.target === root) root.classList.remove("visible"); });
      root.addEventListener("keydown", (e) => { if (e.key === "Escape") root.classList.remove("visible"); });
      root.querySelector("form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const r = await api("POST", "/user/profile", draft);
        if (r && r.address) { P = r; cache(); applyLook(); say("Profil enregistré : l'IA en tient compte dès sa prochaine réponse.", "success"); root.classList.remove("visible"); }
        else say("Enregistrement impossible.", "error");
      });
    }
    root.classList.add("visible");
    render();
  }
  function render() {
    const b = root.querySelector(".up-body"); b.innerHTML = "";
    // photo
    const pic = el("section", "up-pic");
    const big = el("div", "up-big"); const paintBig = () => { big.innerHTML = ""; const keep = P; P = draft; big.appendChild(face(96)); P = keep; }; paintBig();
    const pb = el("div", "up-pic-ctl");
    const up = el("button", "btn-secondary btn-sm", "Choisir une photo…"); up.type = "button";
    up.addEventListener("click", () => { const f = el("input"); f.type = "file"; f.accept = "image/*"; f.addEventListener("change", async () => { if (f.files[0]) { draft.photo = await squareThumb(f.files[0], 256); draft.emoji = ""; paintBig(); preview(); } }); f.click(); });
    const rm = el("button", "btn-ghost-sm", "Retirer la photo"); rm.type = "button"; rm.hidden = !draft.photo;
    rm.addEventListener("click", () => { draft.photo = ""; paintBig(); rm.hidden = true; });
    const em = el("div", "up-emojis"); EMOJIS.forEach(x => { const e = el("button", "up-e" + ((draft.emoji || "") === x && !draft.photo ? " on" : ""), x || "Aa"); e.type = "button"; e.title = x ? "Émoji" : "Initiales";
      e.addEventListener("click", () => { draft.emoji = x; draft.photo = ""; paintBig(); render(); }); em.appendChild(e); });
    const co = el("div", "up-colors"); COLORS.forEach(c => { const x = el("button", "up-c" + (draft.color === c ? " on" : "")); x.type = "button"; x.style.background = c; x.setAttribute("aria-label", "Couleur " + c);
      x.addEventListener("click", () => { draft.color = c; paintBig(); co.querySelectorAll(".up-c").forEach(y => y.classList.toggle("on", y === x)); }); co.appendChild(x); });
    const tg = (k, label) => { const l = el("label", "up-tg"); const i = el("input"); i.type = "checkbox"; i.checked = draft[k] !== false && !!(draft[k] ?? true); if (k === "show_name") i.checked = !!draft[k];
      i.addEventListener("change", () => { draft[k] = i.checked; }); const sw = el("span", "switch"); sw.append(i, el("span")); l.append(sw, el("span", "", label)); return l; };
    pb.append(up, rm, el("small", "hint", "ou un émoji / tes initiales :"), em, co, tg("show_photo", "Afficher ma photo à côté de mes messages"), tg("show_name", "Afficher mon nom au-dessus de mes messages"));
    pic.append(big, pb);
    b.appendChild(pic);
    // identité
    const grid = el("section", "up-grid");
    const field = (k, label, ph, wide, max) => { const l = el("label", "up-f" + (wide ? " wide" : "")); l.appendChild(el("span", "", label));
      const i = wide === "area" ? el("textarea") : el("input"); i.value = draft[k] || ""; i.placeholder = ph || ""; if (max) i.maxLength = max; if (wide === "area") i.rows = 2;
      i.addEventListener("input", () => { draft[k] = i.value; preview(); }); l.appendChild(i); grid.appendChild(l); return i; };
    field("name", "Prénom ou nom", "ex. Léo Martin", false, 60);
    field("call_me", "Comment l'IA t'appelle", "ex. Léo, chef, boss…", false, 60);
    field("nickname", "Pseudo", "ex. xLeo", false, 60);
    field("city", "Ville (pour la météo, les horaires…)", "ex. Lyon", false, 60);
    b.appendChild(grid);
    const seg = (label, k, opts) => { const w = el("div", "up-seg"); w.appendChild(el("span", "", label)); const r = el("div", "up-seg-o");
      opts.forEach(([v, l]) => { const x = el("button", "tg-chip" + ((draft[k] || opts[0][0]) === v ? " on" : ""), l); x.type = "button"; x.addEventListener("click", () => { draft[k] = v; r.querySelectorAll(".tg-chip").forEach(y => y.classList.toggle("on", y === x)); preview(); }); r.appendChild(x); });
      w.appendChild(r); b.appendChild(w); };
    seg("Elle te dit", "address", [["tu", "Tu"], ["vous", "Vous"]]);
    seg("Accords", "gender", [["neutre", "Peu importe"], ["masculin", "Au masculin"], ["féminin", "Au féminin"]]);
    seg("Ton préféré", "tone", [["", "Par défaut"], ...TONES]);
    const g2 = el("section", "up-grid");
    b.appendChild(g2);
    const f2 = (k, label, ph) => { const l = el("label", "up-f wide"); l.appendChild(el("span", "", label)); const i = el("textarea"); i.rows = 2; i.value = draft[k] || ""; i.placeholder = ph; i.addEventListener("input", () => { draft[k] = i.value; }); l.appendChild(i); g2.appendChild(l); };
    f2("about", "Qui tu es (métier, études, projets…)", "ex. Étudiant en informatique, je fais du montage vidéo et je code des bots Discord.");
    f2("interests", "Ce qui te passionne", "ex. jeux vidéo, IA locale, musique électro, F1");
    f2("avoid", "Ce que l'IA doit éviter", "ex. les longues introductions, les émojis, me rappeler de faire des pauses");
    const gr = el("label", "up-tg"); const gi = el("input"); gi.type = "checkbox"; gi.checked = draft.greeting !== false; gi.addEventListener("change", () => { draft.greeting = gi.checked; });
    const gsw = el("span", "switch"); gsw.append(gi, el("span")); gr.append(gsw, el("span", "", "Me saluer par mon nom sur l'écran d'accueil")); b.appendChild(gr);
    preview();
  }
  function preview() {
    const n = draft.call_me || draft.nickname || draft.name || "";
    const v = draft.address === "vous";
    const adj = draft.gender === "féminin" ? "prête" : draft.gender === "masculin" ? "prêt" : "prêt(e)";
    root.querySelector(".up-preview").textContent = `Aperçu : « Salut${n ? " " + n : ""} ! ${v ? "Vous êtes " + adj + " ? On commence quand vous voulez." : "T'es " + adj + " ? On commence quand tu veux."} »`;
  }
  function squareThumb(file, size) {
    return new Promise((res) => {
      const img = new Image(); const u = URL.createObjectURL(file);
      img.onload = () => { const s = Math.min(img.width, img.height); const c = document.createElement("canvas"); c.width = c.height = size;
        c.getContext("2d").drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size); URL.revokeObjectURL(u); res(c.toDataURL("image/jpeg", 0.86)); };
      img.onerror = () => { URL.revokeObjectURL(u); res(""); };
      img.src = u;
    });
  }
  const cache = () => { try { localStorage.setItem("userProfileCache", JSON.stringify(P)); } catch (_) {} };
  const prev = window.handleExtraEvent;
  window.handleExtraEvent = function (msg) {
    if (msg && msg.type === "user_profile" && msg.payload) { Object.assign(P, msg.payload); cache(); applyLook(); say("Profil mis à jour par l'IA.", "success"); return true; }
    return prev ? prev(msg) : false;
  };
  async function setPhoto(blob) {
    const photo = await squareThumb(blob, 256);
    const r = await api("POST", "/user/profile", Object.assign({}, P, { photo, emoji: "" }));
    if (r && r.address) { P = r; cache(); applyLook(); return true; }
    throw new Error((r && r.error) || "Enregistrement impossible");
  }
  window.UserProfile = { open, get: () => P, setPhoto };
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([{ group: "Personnalisation", icon: "🙂", label: "Mon profil : nom, surnom, tu/vous, photo", run: open }]);
  applyLook();
  api("GET", "/user/profile").then(d => { if (d && typeof d === "object" && !d.error) { P = d; cache(); applyLook(); } });
})();
