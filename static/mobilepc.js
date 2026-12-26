// ===================================================================================
// Page Téléphone : relier un téléphone, choisir ce qu'il peut faire, voir qui est connecté, tout couper.
// Le téléphone a son propre port, chiffré (backend/tools/phone_link.py). Ces réglages n'existent qu'ici, sur le PC.
// ===================================================================================
(() => {
  const btn = document.querySelector('.rail-btn[data-tab="telephone"]'), panel = document.getElementById("panel-telephone");
  if (!btn || !panel) return;
  const fr = (t) => String(t).replace(/« /g, "«\u00a0").replace(/ ([»?!:;%€])/g, "\u00a0$1");
  const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = fr(x); return e; };
  const call = async (m, u, b) => { try { return await (await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined })).json(); } catch (_) { return { ok: false, error: "NoctysAI ne répond pas." }; } };
  const api = async (a, b) => { const r = await call("POST", "/phone/" + a, b || {}); if (r.ok === false) say(r.error || "Ça n'a pas marché.", "error"); return r; };
  const say = (t, k) => window.toast?.(t, k || "info");
  const button = (text, fn, cls) => { const b = mk("button", "btn-sm" + (cls ? " " + cls : ""), text); b.type = "button"; b.onclick = async () => { b.disabled = true; try { await fn(b); } finally { b.disabled = false; } }; return b; };
  const lien = (text, url) => { const a = mk("a", "", text); a.href = url; a.target = "_blank"; a.rel = "noopener"; return a; };
  const spaced = (c) => c.slice(0, 3) + "\u2009" + c.slice(3);
  const DROITS = [["remote", "Télécommande", "Musique, volume, applications, fenêtres, veille et arrêt"], ["screen", "Voir l'écran", "En direct, avec le son. Banque et mots de passe restent cachés"], ["input", "Souris et clavier", "Et le presse-papiers"], ["files", "Fichiers", "En envoyer au PC, récupérer ceux de l'IA"]];

  const inner = mk("div", "panel-inner dc-inner tl-inner"), zones = {};
  for (const z of ["tete", "alerte", "relier", "liste", "dehors", "sur"]) inner.append(zones[z] = mk("div", "tl-" + z));
  panel.append(inner);
  let s = null, pair = null, connus = new Set(), timer = 0, sigs = {}, tic = 0;
  const zone = (z, sig, build) => { const k = JSON.stringify(sig); if (sigs[z] === k) return; sigs[z] = k; zones[z].replaceChildren(...build().filter(Boolean)); };

  async function load() { const d = await call("GET", "/phone"); if (!d.rights) return; s = d; paint(); }
  function paint() {
    const n = s.devices.filter(d => d.online).length;
    zone("tete", [s.enabled, s.listening, n, s.devices.length], () => {
      const h = mk("div", "dc-head"), t = mk("div", "dc-title"); t.append(mk("h2", "", "Téléphone"), mk("span", "dc-state dc-" + (n ? "on" : s.listening ? "wait" : "off"), n ? (n > 1 ? n + " téléphones connectés" : "Connecté") : s.listening ? (s.devices.length ? "En attente du téléphone" : "Prêt à relier") : "Coupé"));
      h.append(t); if (s.enabled) h.append(button("Tout couper", async () => { await api("enable", { on: false }); pair = null; await load(); }));
      return [h, mk("p", "dc-intro", "Ton PC dans ta poche : discute avec ton IA, vois l'écran en direct, utilise la souris et le clavier, lance une application, change la musique, envoie des fichiers. Le téléphone et le PC se parlent directement sur ton Wi-Fi, chiffrés de bout en bout, sans passer par Internet. Rien à installer sur le téléphone.")];
    });
    zone("alerte", [s.error, s.stopped, s.enabled, s.firewall, s.power && s.power.at], () => [
      s.power ? alerte({ eteindre: "Ce PC va s'éteindre", veille: "Ce PC va se mettre en veille" }[s.power.what] || "Ce PC va redémarrer", `À ${new Date(s.power.at * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}` + (s.power.who ? `, demandé par ${s.power.who}.` : "."), button("Annuler", async () => { await api("power-cancel"); await load(); }, "primary")) : null,
      s.stopped ? alerte("Les actions sur le PC sont bloquées", "Le bouton d'arrêt a été utilisé, ici ou sur le téléphone. Le téléphone peut encore discuter, mais plus rien commander.", button("Réactiver", async () => { await api("resume"); await load(); }, "primary")) : null,
      s.enabled && s.error ? alerte("Le port du téléphone ne s'ouvre pas", s.error, button("Réessayer", async () => { await api("enable", { on: true }); await load(); }, "primary")) : null,
      s.enabled && s.firewall === false ? alerte("Windows doit laisser entrer ton téléphone", "À faire une seule fois. Windows ouvre une fenêtre de confirmation : clique sur Oui. L'autorisation ne vaut que pour ton réseau local.", button("Autoriser dans Windows", pare, "primary")) : null]);
    zone("relier", [s.listening, pair && pair.code, pair && pair.fini, pair && pair.i, s.enabled], relier);
    zone("liste", [s.keep, s.boot, s.awake, s.devices.map(d => [d.id, d.name, d.rights, d.online, d.live && [d.live.screen, d.live.input, d.live.sound], Math.round(d.last / 60)]), s.enabled], liste);
    zone("dehors", [s.enabled, s.tailscale, s.urls.map(u => u.url), s.telegram], dehors); zone("sur", [1], surete);
    s.devices.forEach(d => { if (pair && !pair.fini && !pair.avant.has(d.id)) { pair.fini = d.name; sigs.relier = ""; zone("relier", [pair.code, pair.fini, pair.i, 1], relier); } connus.add(d.id); });
    pastille(s.devices.filter(d => d.live).map(d => d.live));
  }
  const alerte = (titre, texte, action) => { const a = mk("section", "mob-box tl-alerte"), t = mk("div"); t.append(mk("h3", "", titre), mk("p", "", texte)); a.append(t, action); return a; };
  async function pare() { say("Windows te demande ton accord : clique sur Oui.", "info"); const r = await api("firewall"); if (r.ok) say("Windows laisse entrer ton téléphone.", "success"); await load(); }
  async function active() { if (s.firewall === false) await pare(); const r = await api("enable", { on: true }); await load(); return r.ok; }

  function relier() {
    const b = mk("section", "mob-box"); b.append(mk("h3", "", pair && pair.fini ? pair.fini + " est relié" : "Relier un téléphone"));
    if (pair && pair.fini) { b.append(mk("p", "", "Garde cette page dans tes favoris sur le téléphone, ou ajoute-la à l'écran d'accueil : elle s'ouvre comme une application."), button("Relier un autre téléphone", () => { pair = null; paint(); })); return [b]; }
    if (!pair) {
      const g = mk("div", "tl-choix");
      [["Tout contrôler", "Écran en direct, souris, clavier, applications, musique, fichiers, et ton IA", true], ["Discuter seulement", "Parler à ton IA, sans pouvoir toucher au PC", false]].forEach(([t, d, full]) => {
        const c = mk("button", "tl-c"); c.type = "button"; c.append(mk("b", "", t), mk("small", "", d)); c.onclick = async () => { c.disabled = true; if (!s.listening && !await active()) { c.disabled = false; return; } const r = await api("pair", { full }); c.disabled = false; if (!r.ok) return; pair = { ...r, i: 0, fin: Date.now() + r.expires_in * 1000, avant: new Set(s.devices.map(x => x.id)) }; paint(); vite(); }; g.append(c);
      });
      b.append(mk("p", "", "Que pourra faire ce téléphone ? Tu pourras changer d'avis ici à tout moment."), g); return [b];
    }
    const w = mk("div", "tl-pair"), l = pair.links[pair.i] || pair.links[0], q = mk("div", "tl-qr"); if (l && l.qr) q.innerHTML = l.qr; else q.append(mk("p", "", "Pas de réseau trouvé : connecte ce PC au Wi-Fi ou à la box."));
    const d = mk("div", "tl-pas"), o = mk("ol", "dc-steps"); o.append(mk("li", "", "Mets le téléphone sur le même Wi-Fi que ce PC."), mk("li", "", "Ouvre son appareil photo et vise ce code."), mk("li", "", "Touche le lien qui apparaît, puis « Relier ce téléphone »."));
    const a = mk("p", "tl-manuel"); a.append("Sans appareil photo : ouvre ", mk("b", "tl-url", l ? l.url.replace("http://", "") : ""), " dans le navigateur du téléphone, puis tape ce code :");
    const reste = mk("span", "dc-hint"), maj = () => { const n = Math.max(0, Math.round((pair ? pair.fin - Date.now() : 0) / 1000)); reste.textContent = `Valable encore ${Math.floor(n / 60)} min ${String(n % 60).padStart(2, "0")} s`; if (!n && pair && !pair.fini) { pair = null; paint(); } }; clearInterval(tic); tic = setInterval(maj, 1000); maj();
    const bas = mk("div", "dc-line"); bas.append(button("Annuler", async () => { await api("pair-stop"); pair = null; paint(); }));
    if (pair.links.length > 1) { const sel = mk("select"); sel.setAttribute("aria-label", "Réseau"); pair.links.forEach((x, i) => { const op = mk("option", "", (x.kind === "dehors" ? "Tailscale, de partout" : x.name || "Réseau " + (i + 1)) + " : " + x.url.replace(/^http:\/\/|:\d+\/m$/g, "")); op.value = i; sel.append(op); }); sel.value = pair.i; sel.onchange = () => { pair.i = +sel.value; paint(); }; bas.append(sel); }
    bas.append(reste); d.append(o, a, mk("b", "tl-code", spaced(pair.code)), bas); w.append(q, d);
    const h = mk("details", "tl-aide"), hu = mk("ul"); h.append(mk("summary", "", "La page ne s'ouvre pas sur le téléphone ?"));
    ["Le téléphone doit être en Wi-Fi sur la même box que ce PC : ni en 4G ou 5G, ni sur le Wi-Fi invité.", "Coupe le VPN du téléphone le temps de l'essai.", "Un antivirus avec son propre pare-feu peut bloquer NoctysAI : autorise-la dans ses réglages.", ...(pair.links.length > 1 ? ["Ce PC a plusieurs réseaux : essaie l'autre adresse dans la liste ci-dessus."] : [])].forEach(x => hu.append(mk("li", "", x)));
    h.append(hu, button("Refaire l'autorisation de Windows", pare)); h.open = !!relier.aide; h.ontoggle = () => { relier.aide = h.open; }; b.append(w, h); return [b];
  }
  function liste() {
    if (!s.devices.length) return []; const b = mk("section", "mob-box"); b.append(mk("h3", "", "Tes téléphones"));
    s.devices.forEach(d => {
      const c = mk("article", "tl-dev"), h = mk("div", "tl-dev-h"), n = mk("input"); n.value = d.name; n.maxLength = 40; n.setAttribute("aria-label", "Nom du téléphone"); n.onchange = async () => { await api("device", { id: d.id, name: n.value }); load(); };
      const etat = d.live && d.live.screen ? "Voit l'écran en ce moment" : d.live && d.live.sound ? "Écoute le PC en ce moment" : d.live && d.live.input ? "Utilise la souris en ce moment" : d.online ? "Connecté" : "Vu " + quand(d.last);
      const e = mk("span", "tl-etat" + (d.online ? " on" : ""), etat); h.append(n, e, button("Retirer", async () => { if (!confirm(`Retirer « ${d.name} » ? Il est coupé tout de suite et devra être relié de nouveau.`)) return; await api("remove", { id: d.id }); say(`${d.name} est retiré.`, "success"); await load(); }, "danger"));
      const g = mk("div", "tl-droits"); DROITS.forEach(([k, t, x]) => { const l = mk("label", "tl-droit"), i = mk("input"); i.type = "checkbox"; i.checked = !!d.rights[k]; i.onchange = async () => { await api("device", { id: d.id, rights: { [k]: i.checked } }); load(); }; const y = mk("span"); y.append(mk("b", "", t), mk("small", "", x)); l.append(i, y); g.append(l); });
      c.append(h, g); b.append(c);
    });
    b.append(mk("p", "dc-hint", "Discuter avec l'IA est toujours possible. Depuis un téléphone, ni les comptes, ni les e-mails, ni les réglages de NoctysAI ne sont accessibles.")); return [b, joignable()];
  }
  function joignable() {      // sans ça, le téléphone perd le PC dès que la fenêtre se ferme, que Windows redémarre ou que le PC s'endort
    const b = mk("section", "mob-box"), g = mk("div", "tl-tj"); b.append(mk("h3", "", "Toujours joignable"), mk("p", "", "Pour que ton téléphone trouve le PC même quand tu n'es pas devant."), g);
    const ligne = (cle, on, titre, texte) => { const l = mk("label", "tl-droit"), i = mk("input"), t = mk("span"); i.type = "checkbox"; i.checked = !!on; i.onchange = async () => { i.disabled = true; await api(cle, { on: i.checked }); await load(); i.disabled = false; }; t.append(mk("b", "", titre), mk("small", "", texte)); l.append(i, t); g.append(l); };
    ligne("keep", s.keep, "Garder NoctysAI active quand je ferme sa fenêtre", "Elle reste près de l'horloge. Pour tout arrêter : clic droit sur son icône, « Quitter et arrêter l'IA ». Décoché, fermer la fenêtre arrête tout.");
    if (s.boot !== null) ligne("boot", s.boot, "Ouvrir NoctysAI avec Windows", "Sans fenêtre, juste l'icône près de l'horloge. Utile après un redémarrage. Il faut quand même ouvrir ta session.");
    ligne("awake", s.awake, "Ne pas laisser le PC s'endormir", "Un PC en veille ne répond plus au téléphone. L'écran peut s'éteindre, le PC consomme un peu plus.");
    return b;
  }
  const quand = (t) => { const m = (Date.now() / 1000 - t) / 60; return m < 2 ? "à l'instant" : m < 60 ? `il y a ${Math.round(m)} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : "le " + new Date(t * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "long" }); };
  function dehors() {
    const b = mk("section", "mob-box"); b.append(mk("h3", "", "Quand tu n'es pas chez toi")); const t = s.urls.find(u => u.kind === "dehors");
    if (s.tailscale) { const p = mk("p"); p.append("Tailscale tourne sur ce PC. "); if (t) p.append("Avec Tailscale allumé sur le téléphone, ouvre ", mk("b", "tl-url", t.url.replace("http://", "")), " de n'importe où. Pour relier un téléphone par là, choisis « Tailscale » sous le code."); b.append(p); }
    else { const p = mk("p"); p.append("Le plus simple est ", lien("Tailscale", "https://tailscale.com/download"), ", gratuit pour un usage personnel : il crée un réseau privé entre ton PC et ton téléphone. NoctysAI n'ouvre jamais ton PC sur Internet."); const o = mk("ol", "dc-steps"); ["Installe Tailscale sur ce PC et sur ton téléphone.", "Connecte les deux avec le même compte.", "Reviens ici : l'adresse à utiliser dehors apparaît toute seule."].forEach(x => o.append(mk("li", "", x))); b.append(p, o); }
    const l = mk("p"), g = mk("button", "tl-lien", "Telegram"); g.type = "button"; g.onclick = () => { const x = document.querySelector('.rail-btn[data-tab="telegram"]'); x && !x.hasAttribute("data-off") ? x.click() : (document.querySelector('.rail-btn[data-tab="settings"], #settings-btn')?.click(), say("Active la page Telegram dans Réglages, Pages du menu.")); }; l.append("Juste pour discuter, sans rien installer de plus : ", g, s.telegram.on && s.telegram.phones ? " (déjà relié)." : "."); b.append(l); return [b];
  }
  function surete() {
    const d = mk("details", "mob-box tl-sur"), u = mk("ul"); d.append(mk("summary", "", "Ce que le téléphone ne peut jamais faire"));
    ["Voir ou toucher une banque, un paiement ou un gestionnaire de mots de passe : la fenêtre est noircie et les gestes s'arrêtent.", "Déverrouiller Windows, ou cliquer dans une demande d'autorisation administrateur : ça se fait sur place.", "Réveiller un PC éteint ou en veille.", "Agir sans que ça se voie : un bandeau s'affiche sur le PC tant qu'un téléphone voit l'écran ou tient la souris, et tout est noté dans Sûreté, Journal.", "Entrer depuis Internet : seules les adresses de ton réseau (et de ton Tailscale) sont acceptées."].forEach(x => u.append(mk("li", "", x)));
    d.append(u, mk("p", "dc-hint", "Sur un Wi-Fi public ou qui n'est pas à toi, passe par Tailscale : tes échanges sont chiffrés, mais la page elle-même y serait plus facile à falsifier.")); return [d];
  }

  // ---------- pastille : quelqu'un regarde l'écran ou tient la souris ----------
  let pill = null;
  function pastille(on) {
    const act = (on || []).filter(x => x.screen || x.input || x.sound), t = act.map(x => `${x.name} ${[x.screen && "voit l'écran", x.sound && "entend le PC", x.input && "tient la souris"].filter(Boolean).join(", ").replace(/, ([^,]*)$/, " et $1")}`).join(", ");
    if (!t) { pill && pill.remove(); pill = null; return; } if (!pill) { pill = mk("div", "tl-pill"); pill.setAttribute("role", "status"); pill.append(mk("span"), button("Couper", async () => { await api("cut"); say("Le téléphone ne voit plus l'écran et ne commande plus rien.", "success"); load(); })); document.body.append(pill); } pill.firstChild.textContent = t;
  }
  window.addEventListener("agent-ui", (e) => {
    const m = e.detail || {};
    if (m.kind === "phone_say") { say(`${m.name} : « ${m.text} »`); window.Speech && window.Speech.speak && window.Speech.speak(m.text); return; }
    if (m.kind !== "phone") return; if (m.what === "message") return relis(m.conversation);
    if (m.what === "relié") say(`${m.name} est relié.`, "success"); if (m.online) pastille(m.online);
    if (["écran", "souris et clavier"].includes(m.what) && typeof notify === "function") notify(m.name, m.what === "écran" ? "voit l'écran de ton PC" : "utilise ta souris et ton clavier");
    if (panel.classList.contains("active")) load();
  });
  async function relis(id) {      // une conversation a avancé sur le téléphone : la liste et, si elle est ouverte ici, les messages suivent
    try { const c = await refreshConversations(); window.renderConvs && window.renderConvs(); if (c === id && !document.querySelector("#chat .thinking, #chat .streaming, #chat .live-row")) await loadConversationMessages(id); } catch (_) {}
  }

  let rapide = 0; const vite = () => { rapide = Date.now() + 300000; veille(); };
  function veille() { clearTimeout(timer); timer = setTimeout(async () => { if (!panel.classList.contains("active")) return; if (!document.hidden) { const e = document.activeElement; if (!(panel.contains(e) && e.matches("input:not([type=checkbox]), select"))) await load(); } veille(); }, pair && Date.now() < rapide ? 1200 : 4000); }
  btn.addEventListener("click", () => setTimeout(() => { load(); veille(); }, 30));
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([{ group: "Pouvoirs", icon: "📱", label: "Relier un téléphone, contrôler le PC depuis le téléphone", run: () => btn.click() }]);
  setTimeout(load, 2500);
})();
