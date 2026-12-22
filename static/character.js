// ===================================================================================
// Le personnage vit (V3) :
//  - 💃 animations importées (.vrma, ou .glb Mixamo/VRM) : elle danse, salue, s'assoit… et l'IA peut les jouer
//  - 📌 « toujours au-dessus » : une petite fenêtre qui reste par-dessus tes autres applications
//  - 🎭 plusieurs personnages : nom, personnalité, modèle 3D et voix, on passe de l'un à l'autre en un clic
//  - humeur qui évolue (joie, énergie, attachement) : elle se voit sur son visage et colore son ton
//  - 🎲 mini-jeux avec elle : morpion, quiz écrit par l'IA, devine le nombre
// ===================================================================================
(function () {
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const api = async (m, u, b) => { const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined });
    const j = await r.json().catch(() => ({})); if (!r.ok && !j.error) j.error = `Erreur ${r.status}`; return j; };
  const say = (m, k) => typeof toast === "function" && toast(m, k || "info");
  const react = (m, ms) => window.Avatar && window.Avatar.react && window.Avatar.react(m, ms);
  const speak = (t) => { try { if (window.Speech && window.Speech.speak) window.Speech.speak(t); else if (window.Avatar && window.Avatar.speakTest) window.Avatar.speakTest(t); } catch (_) {} };
  const name = () => (window.Avatar && window.Avatar.config && window.Avatar.config().name) || "Nyx";

  function dialog(title, cls, fill) {
    const m = el("div", "arena ch-dlg visible " + (cls || "")); m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true"); m.setAttribute("aria-label", title);
    const box = el("div", "ar-box ch-box"); const h = el("header", "ar-head"); const x = el("button", "ar-x", "×"); x.type = "button"; x.setAttribute("aria-label", "Fermer");
    h.append(el("h2", "", title), x); const body = el("div", "ch-body"); box.append(h, body); m.appendChild(box); document.body.appendChild(m);
    const close = () => { m.remove(); m.dispatchEvent(new Event("closed")); };
    x.addEventListener("click", close); m.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); }); m.addEventListener("mousedown", (e) => { if (e.target === m) close(); });
    fill(body, close, m); return m;
  }

  // ================================================================ animations (bibliothèque du serveur)
  const clipsAll = () => window.VRM.clips.list();
  const clipDel = (id) => window.VRM.clips.del(id);
  const parsed = {};
  async function clipFor(rec) { if (!parsed[rec.id]) parsed[rec.id] = await window.VRM.parseClip(await window.VRM.clips.file(rec.id), rec.name); return parsed[rec.id]; }
  // Animation choisie pour une action de la chambre (« danser » → ton clip préféré)
  const ROLES = [["", "—"], ["danser", "Danser"], ["saluer", "Saluer"], ["s_etirer", "S'étirer"], ["reflechir", "Réfléchir"], ["repos", "Au repos"], ["joie", "Joie"], ["triste", "Tristesse"]];
  const roleMap = () => { try { return JSON.parse(localStorage.getItem("animRoles") || "{}"); } catch (_) { return {}; } };
  async function playByName(q, loop) {
    const all = await clipsAll(); const n = String(q || "").toLowerCase();
    const assigned = roleMap()[n];
    const byRole = assigned && all.find(r => r.id === assigned);
    if (byRole) { window.VRM.play(await clipFor(byRole), loop); return true; }
    const rec = all.find(r => r.name.toLowerCase() === n) || all.find(r => r.name.toLowerCase().includes(n) || n.includes(r.name.toLowerCase()));
    if (rec) { window.VRM.play(await clipFor(rec), loop); return true; }
    // pas d'animation importée : un geste de la chambre qui ressemble
    const G = (window.VRM.GESTES || []).find(([id, l]) => n.includes(id.replace(/_/g, " ")) || n.includes(l.toLowerCase().replace(/[ !]+$/, ""))) || ([[/ri[rst]|rigol|mdr/, "rire"], [/clap|applau|bravo/, "applaudir"], [/c[œo]e?ur|love|aime/, "coeur"], [/victo|gagn|peace/, "victoire"], [/tourn|pirouet/, "tourner"], [/surpr|choqu/, "surprise"], [/timid|g[êe]n/, "timide"], [/courage|allez|force/, "courage"], [/r[ée]v[ée]r|incline/, "reverence"], [/point|montre/, "pointer"], [/b[âa]ill|fatig/, "bailler"], [/salu|coucou|bonjour|wave/, "saluer"], [/dans|dance/, "danser"]].find(([rx]) => rx.test(n)) || [])[1];
    const gid = Array.isArray(G) ? G[0] : G; if (gid && window.Avatar && window.Avatar.gesture) { window.Avatar.gesture(gid, loop || gid === "danser" ? 12000 : 4500); return true; }
    const map = [[/dans/, "danser"], [/salu|coucou|bonjour/, "saluer"], [/assi|chaise/, "lire"], [/dor|sieste/, "dormir"], [/r[ée]fl[ée]ch/, "reflechir"], [/[ée]tir/, "s_etirer"]];
    const g = map.find(([rx]) => rx.test(n)); if (g && window.Room) window.Room.do(g[1]);
    return false;
  }
  async function importClips(files) {
    let ok = 0;
    for (const f of files) {
      try {
        const buf = await f.arrayBuffer(); const nm = f.name.replace(/\.(vrma|glb|fbx|bvh)$/i, "");
        const c = await window.VRM.parseClip(buf, nm);
        await window.VRM.clips.put({ name: nm, file: f.name, dur: c.dur, bones: c.bones, added: Date.now() }, buf);
        ok++;
      } catch (e) { say(`${f.name} : ${e.message}`, "error"); }
    }
    if (ok) say(`${ok} animation${ok > 1 ? "s" : ""} ajoutée${ok > 1 ? "s" : ""}.`, "success");
  }
  function animPanel() {
    dialog("Animations", "ch-anims", async (body) => {
      const intro = el("p", "ch-note", "Importe des animations .vrma (format officiel VRM, par exemple les packs gratuits de VRoid Hub), Mixamo (.fbx, directement), .bvh ou .glb. Elles marchent sur tous tes personnages. Tu peux aussi demander à l'IA : « danse ! ».");
      const drop = el("label", "ch-drop"); const fi = el("input"); fi.type = "file"; fi.accept = ".vrma,.fbx,.bvh,.glb"; fi.multiple = true; fi.hidden = true;
      drop.append(fi, el("span", "", "💃"), el("b", "", "Importer des animations"), el("small", "", ".vrma, .fbx (Mixamo), .bvh ou .glb : glisse-les ici"));
      const list = el("div", "ch-alist");
      const paint = async () => {
        list.innerHTML = ""; const all = (await clipsAll()).sort((a, b) => a.name.localeCompare(b.name, "fr"));
        if (!all.length) { list.appendChild(el("p", "ch-empty", "Aucune animation pour l'instant.")); return; }
        all.forEach(r => {
          const row = el("div", "ch-arow"); row.append(el("span", "ch-aic", "🎞"), (() => { const d = el("div"); d.append(el("b", "", r.name), el("small", "", `${r.dur.toFixed(1)} s · ${r.bones} os`)); return d; })());
          const b = (t, title, fn, cls) => { const x = el("button", cls || "btn-ghost-sm", t); x.type = "button"; x.title = title; x.addEventListener("click", fn); row.appendChild(x); };
          b("▶", "Jouer une fois", async () => window.VRM.play(await clipFor(r), false));
          b("⟳", "Jouer en boucle", async () => window.VRM.play(await clipFor(r), true));
          const sel = el("select", "ch-arole"); sel.title = "Jouer cette animation quand le personnage fait…";
          const rm = roleMap(); const cur = Object.keys(rm).find(k => rm[k] === r.id) || "";
          ROLES.forEach(([v, l]) => { const o = el("option", "", l); o.value = v; o.selected = v === cur; sel.appendChild(o); });
          sel.addEventListener("change", () => { const m = roleMap(); Object.keys(m).forEach(k => { if (m[k] === r.id) delete m[k]; }); if (sel.value) m[sel.value] = r.id;
            localStorage.setItem("animRoles", JSON.stringify(m)); say(sel.value ? `« ${r.name} » sera joué pour « ${sel.selectedOptions[0].textContent} ».` : "Action retirée.", "success"); });
          row.appendChild(sel);
          b("✕", "Supprimer", async () => { await clipDel(r.id); delete parsed[r.id]; paint(); });
          list.appendChild(row);
        });
      };
      fi.addEventListener("change", async () => { await importClips([...fi.files]); paint(); });
      drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); }); drop.addEventListener("dragleave", () => drop.classList.remove("over"));
      drop.addEventListener("drop", async (e) => { e.preventDefault(); drop.classList.remove("over"); await importClips([...e.dataTransfer.files]); paint(); });
      const stop = el("button", "btn-secondary btn-sm", "■ Arrêter l'animation"); stop.type = "button"; stop.addEventListener("click", () => window.VRM.stop());
      // Où trouver des animations (gratuites) : on ouvre la page, tu télécharges le fichier, puis tu le glisses ici
      const shop = el("div", "ch-shop"); shop.appendChild(el("b", "", "Bibliothèque d'animations gratuites"));
      [["VRoid — pack officiel de 7 animations .vrma", "https://vroid.booth.pm/items/5512385", "Salut, danse, pose… format VRM officiel, gratuit (pixiv)."],
       ["Mixamo (Adobe) — des milliers de mouvements", "https://www.mixamo.com/", "Gratuit avec un compte Adobe : télécharge en FBX, puis glisse le fichier ici. Aucune conversion."],
       ["BOOTH — animations VRMA de créateurs", "https://booth.pm/fr/search/VRMA", "Beaucoup gratuites ; vérifie la licence de chaque pack."],
       ["VRoid Hub", "https://hub.vroid.com/", "Personnages VRM ; certaines pages proposent des animations."]].forEach(([t, u, d]) => {
        const a = el("a", "ch-shop-row"); a.href = u; a.target = "_blank"; a.rel = "noopener";
        a.append(el("span", "", t), el("small", "", d)); shop.appendChild(a); });
      // gestes intégrés : rien à importer, ils marchent sur tous les personnages
      const own = el("div", "ch-gestes"); own.appendChild(el("b", "", "Gestes intégrés"));
      (window.VRM.GESTES || []).forEach(([id, l]) => { const g = el("button", "btn-ghost-sm", l); g.type = "button"; g.addEventListener("click", () => { window.VRM.stop(); if (!window.Avatar.on()) window.Avatar.on(true); window.Avatar.gesture(id, id === "danser" ? 15000 : 5000); }); own.appendChild(g); });
      body.append(intro, own, drop, list, stop, shop); paint();
    });
  }

  // ================================================================ toujours au-dessus (Document Picture-in-Picture)
  let pip = null, pipView = null, origRAF = null;
  async function pinOnTop() {
    if (pip) { pip.close(); return; }
    if (!("documentPictureInPicture" in window)) { say("Ton navigateur ne permet pas les fenêtres « toujours au-dessus » : utilise Chrome ou Edge à jour.", "error"); return; }
    try { pip = await window.documentPictureInPicture.requestWindow({ width: 300, height: 400 }); }
    catch (e) { say("Fenêtre au-dessus refusée : " + (e.message || e), "error"); return; }
    const d = pip.document;
    d.title = name();
    const st = d.createElement("style");
    st.textContent = `html,body{margin:0;height:100%;background:radial-gradient(120% 90% at 50% 20%,#2a2440,#0b0b12 75%);overflow:hidden;font:13px system-ui,sans-serif;color:#eee}
      canvas{width:100%;height:100%;display:block}.cap{position:fixed;left:8px;bottom:6px;font-size:12px;opacity:.75}.x{position:fixed;top:6px;right:6px;background:#0008;border:0;color:#fff;border-radius:8px;cursor:pointer;padding:2px 8px}`;
    d.head.appendChild(st);
    const cv = d.createElement("canvas"); d.body.appendChild(cv);
    const cap = d.createElement("div"); cap.className = "cap"; cap.textContent = name() + " · toujours au-dessus"; d.body.appendChild(cap);
    // l'animation suit l'horloge de la petite fenêtre (elle continue même si l'app est réduite)
    origRAF = window.requestAnimationFrame; window.requestAnimationFrame = (cb) => (pip ? pip.requestAnimationFrame(cb) : origRAF.call(window, cb));
    pipView = window.Avatar && window.Avatar.mount ? window.Avatar.mount(cv, {}) : null;
    pip.addEventListener("pagehide", () => { try { pipView && pipView.stop(); } catch (_) {} pipView = null; pip = null; if (origRAF) window.requestAnimationFrame = origRAF; origRAF = null; paintPin(); });
    paintPin();
  }
  const paintPin = () => document.querySelectorAll(".av-win [data-a=pin]").forEach(b => b.classList.toggle("on", !!pip));

  // ================================================================ personnages
  async function personasPanel() {
    dialog("Personnages", "ch-personas", async (body, close) => {
      body.appendChild(el("p", "ch-note", "Chaque personnage a son nom, sa personnalité, son modèle 3D et sa voix. Celui qui est actif répond dans le chat, parle et vit dans la chambre."));
      const grid = el("div", "ch-pgrid"); body.appendChild(grid);
      const paint = async () => {
        const d = await api("GET", "/personas"); grid.innerHTML = "";
        (d.items || []).forEach(p => {
          const c = el("article", "ch-pcard" + (p.id === d.active ? " on" : "")); c.style.setProperty("--pc", p.color || "#8b7cff");
          c.append(el("span", "ch-pemoji", p.emoji || "✨"), el("b", "", p.name), el("small", "", p.prompt ? p.prompt.slice(0, 90) + (p.prompt.length > 90 ? "…" : "") : (p.builtin ? "Ton personnage de départ" : "Personnalité par défaut")));
          const meta = el("div", "ch-pmeta"); if (p.voice && p.voice.voice) meta.appendChild(el("span", "", "🔊 " + p.voice.engine)); if (p.avatar) meta.appendChild(el("span", "", "🧍 modèle 3D")); c.appendChild(meta);
          const acts = el("div", "ch-pacts");
          if (p.id !== d.active) { const u = el("button", "btn-sm", "Choisir"); u.type = "button"; u.addEventListener("click", () => activate(p).then(paint)); acts.appendChild(u); }
          else acts.appendChild(el("span", "ch-pon", "Actif"));
          const e = el("button", "btn-ghost-sm", "Modifier"); e.type = "button"; e.addEventListener("click", () => editPersona(p, paint)); acts.appendChild(e);
          c.appendChild(acts); grid.appendChild(c);
        });
        const add = el("button", "ch-pcard ch-padd"); add.type = "button"; add.append(el("span", "ch-pemoji", "＋"), el("b", "", "Nouveau personnage"), el("small", "", "Un prof, un coach, un compagnon de jeu…"));
        add.addEventListener("click", () => editPersona(null, paint)); grid.appendChild(add);
      };
      paint();
    });
  }
  async function activate(p) {
    const r = await api("POST", "/personas/active", { id: p.id });
    if (r.error) return say(r.error, "error");
    if (window.Avatar) { window.Avatar.rename(p.name); if (p.avatar) window.Avatar.use(p.avatar); }
    if (p.voice && p.voice.engine && window.VoiceStudio && window.VoiceStudio.setVoice) window.VoiceStudio.setVoice(p.voice.engine, p.voice.voice);
    say(`${p.emoji || ""} ${p.name} est là.`, "success"); react("joie", 2500);
    paintMood();
  }
  async function editPersona(p, after) {
    p = p || { emoji: "✨", color: "#8b7cff", prompt: "" };
    const models = window.VRM && window.VRM.store ? await window.VRM.store.list().catch(() => []) : [];
    dialog(p.id ? "Modifier " + p.name : "Nouveau personnage", "ch-pedit", (body, close) => {
      const row = el("div", "ch-row");
      const em = el("input", "ch-input ch-emoji"); em.value = p.emoji || "✨"; em.maxLength = 4; em.setAttribute("aria-label", "Emoji");
      const nm = el("input", "ch-input"); nm.placeholder = "Nom (ex. Léo, Prof Ada…)"; nm.value = p.name || ""; nm.setAttribute("aria-label", "Nom");
      const col = el("input", "ch-color"); col.type = "color"; col.value = p.color || "#8b7cff"; col.setAttribute("aria-label", "Couleur");
      row.append(em, nm, col); body.appendChild(row);
      const pr = el("textarea", "ch-input"); pr.rows = 4; pr.placeholder = "Sa personnalité : « Prof patiente qui explique avec des exemples concrets et pose une question à la fin », « Coach sportif motivant et drôle »…"; pr.value = p.prompt || "";
      body.appendChild(pr);
      const ms = el("select", "ch-input"); ms.setAttribute("aria-label", "Modèle 3D");
      [["", "Modèle 3D : celui d'aujourd'hui"]].concat(models.map(m => [m.id, "🧍 " + m.name])).forEach(([v, n]) => { const o = el("option", "", n); o.value = v; ms.appendChild(o); });
      ms.value = p.avatar || ""; body.appendChild(ms);
      const cur = window.VoiceStudio && window.VoiceStudio.current ? window.VoiceStudio.current() : { engine: "", voice: "" };
      const vrow = el("label", "ch-check"); const vi = el("input"); vi.type = "checkbox"; vi.checked = !!(p.voice && p.voice.voice);
      vrow.append(vi, el("span", "", p.voice && p.voice.voice ? `Voix : ${p.voice.voice} (${p.voice.engine}) — décoche pour reprendre la voix actuelle` : `Garder la voix actuelle du Studio voix (${cur.voice || cur.engine})`)); body.appendChild(vrow);
      const foot = el("div", "ch-foot");
      if (p.id && !p.builtin) { const del = el("button", "btn-danger-ghost btn-sm", "Supprimer"); del.type = "button"; del.addEventListener("click", async () => { if (!confirm(`Supprimer ${p.name} ?`)) return; await api("DELETE", "/personas/" + p.id); close(); after && after(); }); foot.appendChild(del); }
      const sp = el("span", "ch-sp"); foot.appendChild(sp);
      const ok = el("button", "btn-sm", "Enregistrer"); ok.type = "button";
      ok.addEventListener("click", async () => {
        const voice = vi.checked ? (p.voice && p.voice.voice && !vrow.dataset.changed ? p.voice : cur) : {};
        const r = await api("POST", "/personas", { id: p.id, name: nm.value, emoji: em.value, color: col.value, prompt: pr.value, avatar: ms.value, voice });
        if (r.error) return say(r.error, "error"); close(); after && after();
      });
      foot.appendChild(ok); body.appendChild(foot); setTimeout(() => nm.focus(), 50);
    });
  }

  // ================================================================ humeur
  let MOOD = null;
  async function paintMood() {
    MOOD = await api("GET", "/mood"); if (MOOD.error) return;
    document.querySelectorAll(".av-win .ch-mood").forEach(b => { b.textContent = MOOD.emoji; b.title = `${name()} est ${MOOD.label} · joie ${Math.round(MOOD.joy * 100)} % · énergie ${Math.round(MOOD.energy * 100)} % · attachement ${Math.round(MOOD.bond * 100)} %`; });
  }
  setInterval(() => { if (MOOD && MOOD.emotion && MOOD.emotion !== "calme" && Math.random() < 0.5) react(MOOD.emotion, 3500); }, 45000);
  setInterval(paintMood, 5 * 60000);
  addEventListener("agent-idle", () => setTimeout(paintMood, 1500));

  // ================================================================ mini-jeux
  function gamesPanel() {
    dialog(`Jouer avec ${name()}`, "ch-games", (body) => {
      const tabs = el("div", "ch-gtabs"), stage = el("div", "ch-stage");
      [["morpion", "⭕ Morpion"], ["quiz", "🧠 Quiz"], ["nombre", "🔢 Devine le nombre"]].forEach(([k, n], i) => {
        const t = el("button", "tg-chip" + (i === 0 ? " on" : ""), n); t.type = "button";
        t.addEventListener("click", () => { tabs.querySelectorAll(".tg-chip").forEach(x => x.classList.toggle("on", x === t)); GAMES[k](stage); });
        tabs.appendChild(t);
      });
      body.append(tabs, stage); GAMES.morpion(stage);
    });
  }
  const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  const win = (b) => { for (const [a, c, d] of LINES) if (b[a] && b[a] === b[c] && b[a] === b[d]) return b[a]; return b.every(Boolean) ? "nul" : null; };
  function minimax(b, me) {
    const w = win(b); if (w === "O") return { s: 1 }; if (w === "X") return { s: -1 }; if (w === "nul") return { s: 0 };
    let best = { s: me ? -2 : 2 };
    b.forEach((v, i) => { if (v) return; b[i] = me ? "O" : "X"; const r = minimax(b, !me); b[i] = null; if (me ? r.s > best.s : r.s < best.s) best = { s: r.s, i }; });
    return best;
  }
  const GAMES = {
    morpion(stage) {
      stage.innerHTML = ""; const b = Array(9).fill(null); let over = false;
      const level = el("select", "ch-input ch-level"); [["facile", "Facile"], ["normal", "Normal"], ["imbattable", "Imbattable"]].forEach(([v, n]) => { const o = el("option", "", n); o.value = v; level.appendChild(o); }); level.value = "normal";
      const info = el("p", "ch-ginfo", "Tu as les ✕, à toi de commencer."); const grid = el("div", "ch-ttt");
      const cells = b.map((_, i) => { const c = el("button", "ch-cell"); c.type = "button"; c.setAttribute("aria-label", "Case " + (i + 1)); c.addEventListener("click", () => play(i)); grid.appendChild(c); return c; });
      const paint = () => cells.forEach((c, i) => { c.textContent = b[i] === "X" ? "✕" : b[i] === "O" ? "◯" : ""; c.className = "ch-cell" + (b[i] ? " " + b[i] : ""); });
      const end = (w) => { over = true;
        const ln = LINES.find(([a, c, d]) => b[a] && b[a] === b[c] && b[a] === b[d]); if (ln) ln.forEach(k => cells[k].classList.add("win"));
        if (w === "X") { info.textContent = "Bravo, tu as gagné ! 🎉"; react("surprise", 2500); speak("Bien joué, tu m'as eue !"); api("POST", "/mood/event", { kind: "game_lose" }); }
        else if (w === "O") { info.textContent = `${name()} gagne cette fois.`; react("joie", 3000); speak("J'ai gagné ! On rejoue ?"); api("POST", "/mood/event", { kind: "game_win" }); }
        else { info.textContent = "Match nul."; react("sourire", 2000); }
        const again = el("button", "btn-sm", "Rejouer"); again.type = "button"; again.addEventListener("click", () => GAMES.morpion(stage)); info.appendChild(again); };
      function play(i) {
        if (over || b[i]) return; b[i] = "X"; paint(); let w = win(b); if (w) return end(w);
        info.textContent = `${name()} réfléchit…`; react("reflexion", 900);
        setTimeout(() => {
          const free = b.map((v, k) => v ? null : k).filter(k => k != null);
          const rnd = free[Math.floor(Math.random() * free.length)];
          const lv = level.value, k = lv === "facile" ? (Math.random() < 0.7 ? rnd : minimax(b, true).i) : lv === "normal" ? (Math.random() < 0.25 ? rnd : minimax(b, true).i) : minimax(b, true).i;
          b[k] = "O"; paint(); w = win(b); if (w) return end(w); info.textContent = "À toi.";
        }, 550);
      }
      const top = el("div", "ch-grow"); top.append(info, level); stage.append(top, grid); paint();
    },
    async quiz(stage) {
      stage.innerHTML = "";
      const form = el("form", "ch-row"); const th = el("input", "ch-input"); th.placeholder = "Thème (cinéma, espace, Python, histoire de France…)"; const go = el("button", "btn-sm", "Lancer le quiz"); go.type = "submit";
      form.append(th, go); stage.append(form, el("p", "ch-note", `${name()} écrit les questions (ou en prend des toutes prêtes si le modèle n'est pas lancé).`));
      form.addEventListener("submit", async (e) => {
        e.preventDefault(); go.disabled = true; go.textContent = "Elle écrit les questions…"; react("reflexion", 3000);
        const r = await api("POST", "/games/quiz", { theme: th.value || "culture générale", n: 5 });
        go.disabled = false; go.textContent = "Lancer le quiz";
        if (!r.questions || !r.questions.length) return say(r.error || "Quiz impossible.", "error");
        let i = 0, score = 0;
        const show = () => {
          stage.innerHTML = "";
          if (i >= r.questions.length) {
            const res = el("div", "ch-qend"); res.append(el("b", "", `${score} / ${r.questions.length}`), el("p", "", score === r.questions.length ? "Parfait ! 🏆" : score >= r.questions.length / 2 ? "Bien joué !" : "On s'entraîne encore ?"));
            const again = el("button", "btn-sm", "Un autre quiz"); again.type = "button"; again.addEventListener("click", () => GAMES.quiz(stage)); res.appendChild(again); stage.appendChild(res);
            api("POST", "/mood/event", { kind: score >= r.questions.length / 2 ? "game_win" : "game_lose" }); react(score >= r.questions.length / 2 ? "joie" : "sourire", 3000);
            speak(score === r.questions.length ? "Sans faute, bravo !" : `Tu as ${score} sur ${r.questions.length}.`); return;
          }
          const q = r.questions[i];
          stage.append(el("small", "ch-qn", `Question ${i + 1} / ${r.questions.length}${r.fallback ? " · questions toutes prêtes" : " · " + r.theme}`), el("h3", "ch-q", q.q));
          const ch = el("div", "ch-choices");
          q.choices.forEach((c, k) => { const b = el("button", "ch-choice", c); b.type = "button";
            b.addEventListener("click", () => { [...ch.children].forEach((x, j) => { x.disabled = true; if (j === q.a) x.classList.add("good"); }); if (k === q.a) { score++; react("joie", 1500); } else { b.classList.add("bad"); react("surprise", 1500); }
              const why = el("p", "ch-why", (k === q.a ? "✓ " : "✕ ") + (q.why || "")); const nx = el("button", "btn-sm", i + 1 < r.questions.length ? "Question suivante" : "Voir le score"); nx.type = "button"; nx.addEventListener("click", () => { i++; show(); }); stage.append(why, nx); nx.focus(); });
            ch.appendChild(b); });
          stage.appendChild(ch);
        };
        show();
      });
      th.focus();
    },
    nombre(stage) {
      stage.innerHTML = ""; const n = 1 + Math.floor(Math.random() * 100); let tries = 0;
      const info = el("p", "ch-ginfo", `${name()} pense à un nombre entre 1 et 100.`);
      const f = el("form", "ch-row"); const i = el("input", "ch-input"); i.type = "number"; i.min = 1; i.max = 100; i.placeholder = "Ton nombre"; const b = el("button", "btn-sm", "Proposer"); b.type = "submit"; f.append(i, b);
      const log = el("ol", "ch-log");
      f.addEventListener("submit", (e) => { e.preventDefault(); const v = +i.value; if (!v) return; tries++;
        const li = el("li", "", v < n ? `${v} : plus grand ⬆` : v > n ? `${v} : plus petit ⬇` : `${v} : trouvé en ${tries} essai${tries > 1 ? "s" : ""} ! 🎉`); log.prepend(li);
        if (v === n) { react("joie", 3000); speak(tries <= 6 ? "Bravo, tu es rapide !" : "Trouvé, bravo !"); api("POST", "/mood/event", { kind: "game_lose" }); b.disabled = true;
          const again = el("button", "btn-sm", "Rejouer"); again.type = "button"; again.addEventListener("click", () => GAMES.nombre(stage)); info.appendChild(again); }
        else react(Math.abs(v - n) < 6 ? "surprise" : "sourire", 900);
        i.value = ""; i.focus(); });
      stage.append(info, f, log); i.focus();
    },
  };

  // ================================================================ boutons dans la fenêtre du personnage
  function decorate(w) {
    if (w.dataset.chDeco) return; w.dataset.chDeco = "1";
    const bar = w.querySelector(".av-bar"); const before = bar && bar.querySelector("[data-a=size]"); if (!bar || !before) return;
    const mood = el("span", "ch-mood", "🙂"); mood.setAttribute("aria-label", "Humeur"); bar.querySelector(".av-state")?.after(mood);
    const mk = (a, ic, title, fn) => { const b = el("button", "", ic); b.type = "button"; b.dataset.a = a; b.title = title; b.addEventListener("click", fn); bar.insertBefore(b, before); };
    mk("anim", "💃", "Animations (danse, salut…)", animPanel);
    mk("games", "🎲", "Jouer avec elle", gamesPanel);
    mk("persona", "🎭", "Personnages", personasPanel);
    mk("pin", "📌", "Toujours au-dessus (petite fenêtre par-dessus tes applications)", pinOnTop);
    paintMood(); paintPin();
  }
  new MutationObserver(() => document.querySelectorAll(".av-win").forEach(decorate)).observe(document.body, { childList: true });
  document.querySelectorAll(".av-win").forEach(decorate);

  // l'IA joue une animation
  const prev = window.handleExtraEvent;
  window.handleExtraEvent = function (msg) {
    if (msg && msg.type === "ui_event" && msg.action === "avatar_animate") { playByName(msg.name, msg.loop); return true; }
    return prev ? prev(msg) : false;
  };
  window.Character = { animations: animPanel, games: gamesPanel, personas: personasPanel, pin: pinOnTop, play: playByName, importClips, mood: () => MOOD,
    list: clipsAll, remove: async (id) => { await clipDel(id); delete parsed[id]; }, playClip: async (rec, loop) => window.VRM.play(await clipFor(rec), loop) };
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Personnage", icon: "💃", label: "Animations du personnage", run: animPanel },
    { group: "Personnage", icon: "🎲", label: "Jouer avec elle (morpion, quiz…)", run: gamesPanel },
    { group: "Personnage", icon: "🎭", label: "Changer de personnage", run: personasPanel },
    { group: "Personnage", icon: "📌", label: "Personnage toujours au-dessus", run: pinOnTop },
  ]);
})();
