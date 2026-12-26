// ===================================================================================
// NoctysAI sur le téléphone. La page parle au PC par un seul tunnel chiffré de bout en bout
// (backend/tools/mobile.py et phone_link.py) : rien ne passe en clair sur le Wi-Fi.
// ===================================================================================
(() => {
  "use strict";
  // ---------------------------------------------------------------- outils
  const $ = (s, r) => (r || document).querySelector(s);
  const T = window.TelCrypto, enc = new TextEncoder(), dec = new TextDecoder();
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const HOME = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (_) { return d; } };
  const save = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) { return false; } };

  const fr = (t) => String(t).replace(/« /g, "«\u00a0").replace(/ ([»?!:;%€])/g, "\u00a0$1");      // « ? », « : » et les guillemets ne se retrouvent jamais seuls en début de ligne
  function h(tag, props, ...kids) {
    const e = document.createElement(tag), p = typeof props === "string" ? { class: props } : props || {};
    for (const [k, v] of Object.entries(p)) {
      if (v == null || v === false) continue;
      if (k === "on") e.addEventListener("click", v);
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (k in e && k !== "list" && typeof v !== "string") e[k] = v;
      else e.setAttribute(k, v === true ? "" : v);
    }
    if (tag === "button" && !p.type) e.type = "button";
    e.append(...kids.flat().filter(x => x != null && x !== false).map(x => typeof x === "string" ? fr(x) : x));
    return e;
  }
  const I = {
    commandes: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>', ecran: '<rect x="3" y="4.5" width="18" height="12.5" rx="2.2"/><path d="M9 20.5h6"/>',
    applis: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8"/>',
    plus: '<path d="M5 7h14M5 12h14M5 17h14"/>', ajout: '<path d="M12 5v14M5 12h14"/>', envoi: '<path d="M12 19V5.5M6 11l6-6 6 6"/>', stop: '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/>',
    liste: '<path d="M4 6.5h16M4 12h16M4 17.5h10"/>', nouveau: '<path d="M12 20h8"/><path d="M16.2 4.2a2 2 0 0 1 2.9 2.9L8 18.2 4 19.5l1.3-4z"/>', retour: '<path d="M15 5l-7 7 7 7"/>', suite: '<path d="M9 5l7 7-7 7"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
    lire: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.500 9.500z"/><path d="M15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>', copier: '<rect x="8.500" y="8.500" width="11.500" height="11.500" rx="2.200"/><path d="M15.500 8.500V6.200A2.200 2.200 0 0 0 13.300 4H6.200A2.200 2.200 0 0 0 4 6.200v7.100a2.200 2.200 0 0 0 2.200 2.200h2.300"/>',
    refaire: '<path d="M5 12a7 7 0 1 1 2.200 5.100"/><path d="M4.500 19v-4.500H9"/>', photo: '<rect x="3.500" y="5" width="17" height="14" rx="2.500"/><circle cx="8.700" cy="10" r="1.600"/><path d="M4 17l5-4.500 3.500 3 3-2.500 5 4"/>', camera: '<path d="M4 8.500h3.300L9 6h6l1.700 2.500H20a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9.500a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.300" r="3.300"/>',
    fichier: '<path d="M14 3.500H7A1.500 1.500 0 0 0 5.500 5v14A1.500 1.500 0 0 0 7 20.500h10a1.500 1.500 0 0 0 1.500-1.500V8z"/><path d="M14 3.500V8h4.500"/>', micro: '<rect x="9" y="3.500" width="6" height="11" rx="3"/><path d="M6 11.500a6 6 0 0 0 12 0M12 17.500V21"/>',
    play: '<path d="M8 5.300v13.400L19 12z"/>', pause: '<path d="M7.500 5.500h3v13h-3zM13.500 5.500h3v13h-3z"/>', prec: '<path d="M18 6v12l-8.500-6z"/><path d="M6.500 6v12"/>', suiv: '<path d="M6 6v12l8.500-6z"/><path d="M17.500 6v12"/>', muet: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z"/><path d="M16 9.500l5 5M21 9.500l-5 5"/>',
    cadenas: '<rect x="5" y="10.500" width="14" height="9.500" rx="2.200"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500"/>', bureau: '<rect x="3" y="4.500" width="18" height="12.500" rx="2.200"/><path d="M3 13.500h18M9 20.500h6"/>', lune: '<path d="M19.500 14.200A8 8 0 0 1 9.800 4.500a8 8 0 1 0 9.700 9.700z"/>', arret: '<path d="M12 3.500v8"/><path d="M7 6.500a7.500 7.500 0 1 0 10 0"/>', redemarrer: '<path d="M19 12a7 7 0 1 1-2.200-5.100"/><path d="M19.500 5v4.500H15"/>',
    clavier: '<rect x="3" y="6" width="18" height="12" rx="2.200"/><path d="M7 10h.01M11 10h.01M15 10h.01M7.500 14h9"/>', grand: '<path d="M4 9V5.500A1.500 1.500 0 0 1 5.500 4H9M15 4h3.500A1.500 1.500 0 0 1 20 5.500V9M20 15v3.500a1.500 1.500 0 0 1-1.500 1.500H15M9 20H5.500A1.500 1.500 0 0 1 4 18.500V15"/>', reglages: '<circle cx="12" cy="12" r="3"/><path d="M12 3.500v2.300M12 18.200v2.300M3.500 12h2.300M18.200 12h2.300M6 6l1.600 1.600M16.400 16.400L18 18M18 6l-1.600 1.600M7.600 16.400L6 18"/>',
    film: '<rect x="3.500" y="5" width="17" height="14" rx="2.200"/><path d="M8 5v14M16 5v14M3.500 9.700H8M3.500 14.300H8M16 9.700h4.500M16 14.300h4.500"/>', manette: '<path d="M7.500 8h9a4.500 4.500 0 0 1 4.400 5.400l-.6 2.900a2.200 2.200 0 0 1-3.900.9L14.800 15H9.200l-1.600 2.200a2.200 2.200 0 0 1-3.900-.9l-.6-2.900A4.500 4.500 0 0 1 7.500 8z"/><path d="M8.500 10.500v2.600M7.200 11.800h2.600M15.500 11h.01M17 12.700h.01"/>',
    musique: '<path d="M9 17.500V6l10-2v11.500"/><circle cx="6.700" cy="17.500" r="2.300"/><circle cx="16.700" cy="15.500" r="2.300"/>', soleil: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600L7 7M17 17l1.400 1.400M18.400 5.600L17 7M7 17l-1.400 1.400"/>', cafe: '<path d="M5 9h11v6a4.500 4.500 0 0 1-4.500 4.500h-2A4.500 4.500 0 0 1 5 15z"/><path d="M16 10.500h1.500a2.500 2.500 0 0 1 0 5H16M8.500 3.500v2.300M12.500 3.500v2.300"/>',
    etoile: '<path d="M12 3.800l2.500 5.200 5.700.8-4.100 4 1 5.700-5.100-2.700-5.100 2.700 1-5.700-4.100-4 5.700-.8z"/>', maison: '<path d="M4 11.500L12 4.500l8 7"/><path d="M6 10v9.500h12V10"/>', eclair: '<path d="M13 3L5.500 13.500H11L10 21l8-11h-5.500z"/>', casque: '<path d="M4.500 14.500V12a7.500 7.500 0 0 1 15 0v2.500"/><rect x="3.500" y="13.500" width="4.300" height="6.500" rx="1.800"/><rect x="16.200" y="13.500" width="4.300" height="6.500" rx="1.800"/>', minuteur: '<circle cx="12" cy="13.500" r="7"/><path d="M12 9.500v4l2.500 1.800M9.500 3.500h5"/>',
    tache: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12.300l2.700 2.700L16 9.500"/>', jour: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600L7 7M17 17l1.400 1.400M18.400 5.600L17 7M7 17l-1.400 1.400"/>', presse: '<rect x="6" y="5" width="12" height="15.500" rx="2.200"/><path d="M9.500 5V3.500h5V5M9.500 10.500h5M9.500 14.500h5"/>', bulle: '<path d="M5 5h14a1.500 1.500 0 0 1 1.500 1.500v8A1.500 1.500 0 0 1 19 16h-6.500L8 20v-4H5a1.500 1.500 0 0 1-1.500-1.500v-8A1.500 1.500 0 0 1 5 5z"/>',
    puce: '<rect x="6.500" y="6.500" width="11" height="11" rx="2"/><path d="M10 3.500v3M14 3.500v3M10 17.500v3M14 17.500v3M3.500 10h3M3.500 14h3M17.500 10h3M17.500 14h3"/>', lien: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1"/><path d="M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1"/>', bas: '<path d="M12 5v13M6.500 13l5.500 5.500 5.500-5.500"/>', trois: '<path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="3"/>', perso: '<circle cx="12" cy="8" r="3.800"/><path d="M4.500 20.500a7.500 7.500 0 0 1 15 0"/>',
  };
  const ico = (n) => { const t = document.createElement("template"); t.innerHTML = `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${I[n] || ""}</svg>`; return t.content.firstChild; };
  const CAT = {"head":"M472.8 109.8L471.5 109.8L362.5 165L350.2 159.2L337 154L321 149L309.5 146.2L282.5 142.2L270.8 141.5L251.2 141.5L225.5 144L201 149L181.8 155L169 160L154.2 166.8L38.2 114.2L36 113.8L35.8 114.8L43.2 135.8L55 165.5L84 228.5L84 230.2L57.2 278.5L56.8 281L65.2 294.2L80 314.2L94.2 331.2L111.5 349.5L111.2 350.5L87.5 350.2L66.2 352L39 357L36.5 358.2L66.8 355.8L89.5 355.8L105.8 357L122 359.5L127.5 363.8L128.2 365.2L103 373.2L84.5 380.2L75.2 384.5L79 384L104.8 377L135.5 371L153 383.8L170 394.8L194.8 407.8L209.2 413.8L221 417.5L233.5 420.5L249.5 422.5L263 422.5L277 420.8L294.5 416.5L311 410.5L330.5 401.2L343.8 393.8L359.2 383.8L376.2 371.2L381.5 371.8L403.2 376L436.8 384.5L433.8 382.8L417.5 376.2L402.8 371L385.5 366L384.5 364.8L391.2 359.2L417.5 356L446 355.8L476 358.2L473.2 357L460.5 354.2L446 352L425 350.2L402.2 350.5L401.5 349.8L420 330.5L436.8 309.8L449.5 291L457 276.8L456.8 274.8L428.8 228L428.8 226.2L437.8 206.5L454.5 166.8L463.8 140.2Z","eye":"M414.2 280.5L413 287.2L408 299.8L402.8 309.5L392.8 322.5L390.2 325L382.8 330L372.8 335L365.2 337.8L351.5 340.8L334 341.5L322.8 340.8L314.5 339.2L314.5 338L327.5 324L338 315L348.5 307.8L381.5 291.2L395.2 285L411 279.8L413 279.5Z","cross":"M116 268L118 266.8L119.5 266.8L124.8 269.8L159 299.5L166.2 294.5L190.2 275.5L191.8 275.8L194.2 278.2L198.2 286L198 287.8L170 308L169.2 309.5L199.5 341.5L200 343.2L199.2 344.5L196.8 346.8L194.5 347.5L192.5 347.5L189 346L170 329.8L157.2 317.8L155.2 318.2L131.2 334.5L128.5 334L125.5 331.2L125 329.2L147.5 309.5L147.8 308.2L133 292.5L119.5 276.8L115.5 271L115.2 269.5Z","nose":"M237 374L238.8 372L244 369.2L249 367.8L256.2 367L262.8 367.8L268.5 369.5L274.2 372.8L275.2 374.8L272.2 378L265.2 382.8L258.5 386.2L255.8 386.8L250.8 384.8L244.2 380.8L238 376Z","slit":"M346 278L350 308.8L356.8 330.2L357.5 330.5L362.5 321.2L366.5 311L370 299.5L374 278Z"};
  let cats = 0;
  function cat(etat) {
    const id = "o" + (++cats), t = document.createElement("template");
    t.innerHTML = `<svg class="cat" viewBox="30 100 452 332" aria-hidden="true"><defs><clipPath id="${id}"><path d="${CAT.eye}"/></clipPath></defs><path class="h" d="${CAT.head}"/><path class="d" d="${CAT.cross}"/><path class="d" d="${CAT.nose}"/><g class="oeil"><path class="d" d="${CAT.eye}"/><g clip-path="url(#${id})"><path class="h fente" d="${CAT.slit}"/></g></g></svg>`;
    const e = t.content.firstChild; e.dataset.etat = etat || ""; return e;
  }
  const btn = (text, on, cls, icon) => h("button", { class: "btn " + (cls || ""), on }, icon && ico(icon), text);
  const rond = (icon, label, on) => h("button", { class: "rond", "aria-label": label, on }, ico(icon));
  const vibre = (p) => { if (S.prefs.vibre !== false && navigator.vibrate) try { navigator.vibrate(p || 12); } catch (_) {} };
  let toastEl = null, toastT = 0;
  function toast(text, bad) {
    if (!text) return;
    clearTimeout(toastT); toastEl && toastEl.remove();
    toastEl = h("div", { class: "toast" + (bad ? " mal" : ""), role: bad ? "alert" : "status" }, String(text)); document.body.append(toastEl);
    toastT = setTimeout(() => { toastEl && toastEl.remove(); toastEl = null; }, bad ? 5200 : 2600);
    if (bad) vibre([30, 40, 30]);
  }
  const oops = (e) => toast(e && e.message || "Ça n'a pas marché.", true);
  const quand = (t) => {
    if (!t) return ""; const d = new Date(t < 1e12 ? t * 1000 : t), n = new Date(), hm = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    if (d.toDateString() === n.toDateString()) return hm;
    const y = new Date(n); y.setDate(n.getDate() - 1); if (d.toDateString() === y.toDateString()) return "hier " + hm;
    return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", ...(d.getFullYear() !== n.getFullYear() ? { year: "numeric" } : {}) });
  };
  const taille = (n) => n < 1024 ? n + " o" : n < 1048576 ? Math.round(n / 1024) + " Ko" : n < 1073741824 ? (n / 1048576).toFixed(1).replace(".", ",") + " Mo" : (n / 1073741824).toFixed(2).replace(".", ",") + " Go";
  async function copier(text) {      // presse-papiers moderne en https seulement ; l'ancienne méthode marche partout
    try { if (navigator.clipboard && isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch (_) {}
    const a = h("textarea", { style: "position:fixed;top:0;opacity:0", readonly: true }); a.value = text; document.body.append(a); a.select(); a.setSelectionRange(0, text.length);
    let ok = false; try { ok = document.execCommand("copy"); } catch (_) {} a.remove(); return ok;
  }

  // ---------------------------------------------------------------- état
  const S = { me: load("noctys", null), prefs: load("noctysPrefs", {}), rights: {}, pc: "", version: "", tab: "chat", ok: false, stopped: false };
  const pref = (k, v) => { S.prefs[k] = v; save("noctysPrefs", S.prefs); };
  const can = (r) => !!S.rights[r];
  const root = $("#app");

  // ---------------------------------------------------------------- tunnel chiffré
  const b64 = (u) => { let s = ""; for (const x of u) s += String.fromCharCode(x); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const colle = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
  const derive = (key, salt, info) => T.hkdf(T.sha256, key, salt, enc.encode(info), 32);
  const nonce = (n) => { const b = new Uint8Array(12), v = new DataView(b.buffer); v.setUint32(4, n >>> 0, true); v.setUint32(8, Math.floor(n / 4294967296), true); return b; };

  const link = {
    ws: null, ok: false, tries: 0, seq: 0, wait: new Map(), files: new Map(), ups: new Map(), timer: 0, ponged: 0, ears: new Set(),
    open() {
      clearTimeout(this.timer);
      if (!S.me || this.ws && this.ws.readyState < 2) return;
      const key = unb64(S.me.key), mine = T.rnd(16);
      const ws = this.ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/mobile/ws");
      ws.binaryType = "arraybuffer";
      let up = null, down = null, sent = 0, got = 0;
      const late = setTimeout(() => { if (!this.ok && this.ws === ws) ws.close(); }, 9000);
      ws.seal = (data) => T.chacha20poly1305(up, nonce(sent++)).encrypt(data);
      ws.onopen = () => ws.send(JSON.stringify({ d: S.me.id, n: b64(mine) }));
      ws.onmessage = (e) => {
        if (ws !== this.ws) return;
        if (typeof e.data === "string") {
          const salt = colle(mine, unb64(JSON.parse(e.data).n));
          up = derive(key, salt, "noctys tel -> pc"); down = derive(key, salt, "noctys pc -> tel");
          return this.send({ t: "hi" });
        }
        let p; try { p = T.chacha20poly1305(down, nonce(got++)).decrypt(new Uint8Array(e.data)); } catch (_) { return ws.close(); }      // message modifié en route
        this.frame(p);
      };
      ws.onclose = (e) => {
        clearTimeout(late); if (ws !== this.ws) return;
        this.ws = null; const was = this.ok; this.ok = false;
        for (const w of this.wait.values()) { clearTimeout(w.t); w.no(new Error("Connexion au PC perdue.")); } this.wait.clear(); this.files.clear();
        for (const u of this.ups.values()) u.no(new Error("Connexion au PC perdue.")); this.ups.clear();
        if (e.code === 4401) return retire();
        this.why = e.code === 4403 ? "Le contrôle depuis le téléphone est coupé sur le PC." : "";
        if (was) this.tries = 0;
        const d = [350, 1000, 2000, 4000, 6000][Math.min(this.tries++, 4)];
        this.timer = setTimeout(() => this.open(), document.hidden ? 15000 : d); etat(false);
      };
    },
    close() { const w = this.ws; this.ws = null; this.ok = false; clearTimeout(this.timer); w && w.close(); },
    raw(kind, data) { const w = this.ws; if (w && w.readyState === 1) { w.send(w.seal(colle(Uint8Array.of(kind), data))); return true; } return false; },
    send(m) { return this.raw(0, enc.encode(JSON.stringify(m))); },
    ready(ms = 8000) {
      if (this.ok) return Promise.resolve();
      if (!this.ws) this.open();
      return new Promise((ok, no) => { const f = () => { clearTimeout(t); this.ears.delete(f); ok(); }, t = setTimeout(() => { this.ears.delete(f); no(new Error(this.why || "Le PC est injoignable.")); }, ms); this.ears.add(f); });
    },
    async req(m, u, b, ms = 30000, tell) {
      await this.ready(); const id = ++this.seq;
      return new Promise((ok, no) => { const t = setTimeout(() => { this.wait.delete(id); this.files.delete(id); no(new Error("Le PC met trop de temps à répondre.")); }, ms); this.wait.set(id, { ok, no, t, ms, tell }); this.send({ t: "req", id, m, u, b }); });
    },
    frame(p) {
      if (p[0] === 1) {
        const v = new DataView(p.buffer, p.byteOffset + 1, 5), id = v.getUint32(0, true), f = this.files.get(id); if (!f) return;
        const part = p.slice(6); f.parts.push(part); f.got += part.length; const w = this.wait.get(id);
        if (w) { clearTimeout(w.t); w.t = setTimeout(() => { this.wait.delete(id); this.files.delete(id); w.no(new Error("Transfert interrompu.")); }, w.ms); f.tell && f.tell(f.got, f.size); }
        if (v.getUint8(4)) { this.files.delete(id); this.done(id, f.s, new Blob(f.parts, { type: f.ct })); }
        return;
      }
      if (p[0] === 2) return ecran.image(p);
      if (p[0] === 3) return son.joue(p);
      const m = JSON.parse(dec.decode(p.subarray(1)));
      if (m.t === "hi") { this.ok = true; this.tries = 0; this.why = ""; S.rights = m.rights || {}; S.pc = m.pc; S.version = m.version; S.me.name = m.name; S.me.rights = S.rights; save("noctys", S.me); etat(true); for (const f of [...this.ears]) f(); }
      else if (m.t === "res") { if ("j" in m) this.done(m.id, m.s, m.j); else this.files.set(m.id, { s: m.s, ct: m.ct, size: m.size, parts: [], got: 0, tell: (this.wait.get(m.id) || {}).tell }); }
      else if (m.t === "chat") chat.event(m.d);
      else if (m.t === "chat!") chat.state(m.d);
      else if (m.t === "screen" || m.t === "cur") ecran.message(m);
      else if (m.t === "sound") son.coupe(m.error);
      else if (m.t === "power") { commandes.d.power = m.d; commandes.arret && commandes.compte(); }
      else if (m.t === "in") toast(m.error, true);
      else if (m.t === "pong") this.ponged = Date.now();
      else if (m.t === "rights") { S.rights = m.rights; bati(); }
      else if (m.t === "stopped") { S.stopped = m.on; page.refresh(); }
      else if (m.t === "up") { const u = this.ups.get(m.id); if (!u) return; if (m.error) { this.ups.delete(m.id); u.no(new Error(m.error)); } else if (m.done) { this.ups.delete(m.id); u.ok(m.done); } else if (m.ok) u.go(); else u.tell && u.tell(m.got); }
    },
    done(id, s, v) { const w = this.wait.get(id); if (!w) return; this.wait.delete(id); clearTimeout(w.t); w.ok({ s, v }); },
    async check() {      // le téléphone vient de se réveiller : la connexion peut être morte sans le savoir
      if (!this.ws) { this.tries = 0; return this.open(); }
      const t = Date.now(); this.send({ t: "ping" }); await sleep(2500);
      if (this.ws && this.ponged < t && !document.hidden) { const w = this.ws; w.onclose({ code: 0 }); w.close(); this.open(); }
    },
  };
  async function api(m, u, b, ms, tell) {
    const r = await link.req(m, u, b, ms, tell);
    if (r.v instanceof Blob) { if (r.s < 400) return r.v; throw new Error("Le PC a refusé."); }
    if (r.s >= 400 || r.v && r.v.ok === false && r.v.error) throw Object.assign(new Error(r.v && r.v.error || "Le PC a répondu : " + r.s), { status: r.s });
    return r.v;
  }
  const get = (u, ms, tell) => api("GET", u, null, ms, tell), post = (u, b, ms) => api("POST", u, b || {}, ms);
  async function envoyer(file, to, tell) {      // un fichier vers le PC, par morceaux
    await link.ready(); const id = ++link.seq, size = file.size, CH = 180000;
    let go; const started = new Promise(r => { go = r; }), fini = new Promise((ok, no) => link.ups.set(id, { ok, no, go, tell: (g) => tell && tell(g / Math.max(1, size)) }));
    fini.catch(() => {}); link.send({ t: "up", id, name: file.name || "fichier", size, to });
    await Promise.race([started, fini]);
    for (let i = 0; i < size || !i; i += CH) {
      const part = new Uint8Array(await file.slice(i, i + CH).arrayBuffer()), head = new Uint8Array(5), v = new DataView(head.buffer);
      v.setUint32(0, id, true); v.setUint8(4, i + CH >= size ? 1 : 0);
      if (!link.ups.has(id) || !link.raw(1, colle(head, part))) break;
      while (link.ws && link.ws.bufferedAmount > 1200000) await sleep(25);
    }
    return fini;
  }

  // ---------------------------------------------------------------- pages empilées et feuilles (le bouton Retour d'Android les ferme)
  const pile = [];
  function empile(close) { pile.push(close); history.pushState({ n: pile.length }, ""); }
  let attente = null;
  addEventListener("popstate", () => { const c = pile.pop(); c && c(); if (attente) { const a = attente; attente = null; a(); } });
  const retour = () => pile.length ? new Promise(r => { attente = r; history.back(); }) : Promise.resolve();

  function feuille(titre, ...corps) {
    const voile = h("div", { class: "voile", on: () => retour() }), f = h("div", { class: "feuille", role: "dialog", "aria-modal": "true", "aria-label": titre || "Choix" }, titre && h("h2", null, titre), ...corps);
    const avant = document.activeElement; document.body.append(voile, f); const premier = f.querySelector("button, input, textarea"); premier && premier.focus({ preventScroll: true });
    empile(() => { voile.remove(); f.remove(); avant && avant.focus && avant.focus({ preventScroll: true }); });
    return f;
  }
  const item = (icon, titre, sous, on, cls) => h("button", { class: "item " + (cls || ""), on }, typeof icon === "string" ? ico(icon) : icon, h("span", "t", h("b", null, titre), sous && h("small", null, sous)));
  /* Choix dans une feuille : [[icône, titre, détail, action, classe]] */
  const choix = (titre, items) => feuille(titre, h("div", "liste", items.filter(Boolean).map(([ic, t, d, fn, cls]) => item(ic, t, d, async () => { await retour(); fn(); }, cls))));
  function confirme(titre, texte, oui, danger) {
    return new Promise(ok => { let v = false; feuille(titre, texte && h("p", "dim", texte), h("div", "ligne", h("button", { class: "btn plein", on: () => retour() }, "Annuler"), h("button", { class: "btn plein " + (danger ? "mal" : "fort"), on: () => { v = true; retour(); } }, oui)));
      const c = pile[pile.length - 1]; pile[pile.length - 1] = () => { c(); ok(v); }; });
  }
  function ouvre(titre, build, action) {      // page posée par-dessus, avec son bouton retour
    const vue = h("main", "vue"), p = h("section", { class: "page", role: "dialog", "aria-label": titre }, h("header", "haut", rond("retour", "Retour", () => retour()), h("div", "titre", h("h1", null, titre)), action || null), vue);
    const o = { vue, vivant: true, timer: 0 }; document.body.append(p); empile(() => { o.vivant = false; clearTimeout(o.timer); p.remove(); o.fin && o.fin(); });
    o.cherche = async (fn) => { try { await fn(); } catch (e) { if (o.vivant) vue.replaceChildren(vide("Pas de réponse", e.message, () => o.cherche(fn))); } };
    o.toutes = (ms, fn) => { const tour = async () => { if (!o.vivant) return; if (!document.hidden && link.ok) await fn().catch(() => {}); o.timer = setTimeout(tour, ms); }; o.timer = setTimeout(tour, ms); };
    build(o); return o;
  }
  const vide = (titre, texte, encore) => h("div", "vide", h("b", null, titre), texte && h("p", null, texte), encore && h("p", { style: "margin-top:16px" }, btn("Réessayer", encore)));

  // ---------------------------------------------------------------- cadre : haut, page, dock
  const haut = h("header", "haut"), coupe = h("div", { class: "coupe", role: "status", hidden: true }), corps = h("div", { style: "flex:1;min-height:0;display:flex;flex-direction:column" }), dock = h("nav", { class: "dock", "aria-label": "Pages" });
  const pages = {};      // nom : { titre, build(), show(), hide(), refresh() }
  const page = { now: null, refresh() { this.now && this.now.refresh && this.now.refresh(); } };
  const onglets = () => [["commandes", "Commandes", can("remote")], ["ecran", can("screen") ? "Écran" : "Souris", can("screen") || can("input")], ["chat", "Discuter", true], ["applis", "Applis", can("remote")], ["plus", "Plus", true]].filter(x => x[2]);
  function entete(titre, sous, ...actions) { haut.replaceChildren(h("div", "titre", h("h1", null, titre), sous && h("p", null, sous)), ...actions.filter(Boolean)); }
  let logo = null;
  function bati() {      // selon les droits de ce téléphone
    if (!root.contains(dock)) root.replaceChildren(haut, coupe, corps, dock);
    logo = cat(S.ok ? "" : "coupe");
    dock.replaceChildren(...onglets().map(([k, t]) => h("button", { class: k === "chat" ? "chat" : "", "data-t": k, on: () => va(k) }, k === "chat" ? logo : ico(k), h("span", null, t))));
    if (!onglets().some(x => x[0] === S.tab)) S.tab = "chat";
    va(S.tab, true);
  }
  function va(k, force) {
    if (k === S.tab && page.now && !force) { k === "chat" && chat.bas(true); return; }
    page.now && page.now.hide && page.now.hide(); S.tab = k; pref("tab", k);
    const p = page.now = pages[k]; if (!p.root) p.root = p.build();
    corps.replaceChildren(p.root); for (const b of dock.children) { const on = b.dataset.t === k; b.classList.toggle("on", on); on ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"); }
    p.show && p.show();
  }
  let perdu = 0;
  function etat(ok) {
    S.ok = ok; clearTimeout(perdu);
    if (ok) {
      coupe.hidden = true; bati();
      link.send({ t: "chat?" }); pages.chat.root && chat.charge(); son.reprend();
      get("/tel/pc").then(p => { S.stopped = p.stopped; }).catch(() => {});
    } else {
      perdu = setTimeout(() => { if (S.ok) return; coupe.replaceChildren(h("span", null, h("b", null, link.why || "PC injoignable"), link.why ? "Réactive-le sur le PC, page Téléphone." : "Il est éteint, en veille, ou ton téléphone n'est plus sur le même réseau."), btn("Réessayer", () => { link.tries = 0; link.open(); })); coupe.hidden = false; }, 1600);
    }
    chat.humeur();
  }

  // ---------------------------------------------------------------- premier lancement : relier ce téléphone
  async function relier(code, nom) {
    const envoie = async (u, b) => { let r; try { r = await fetch(u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) }); } catch (_) { throw new Error("Le PC ne répond pas. Vérifie que NoctysAI est ouvert et que le téléphone est sur le même Wi-Fi."); } const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "Le PC a refusé."); return j; };
    const priv = T.rnd(32), mine = T.x25519.getPublicKey(priv), a = await envoie("/mobile/pair/hello", { pub: b64(mine) }), leurs = unb64(a.pub);
    const key = derive(T.x25519.getSharedSecret(priv, leurs), colle(mine, leurs), "noctys appairage"), preuve = (qui) => b64(T.hmac(T.sha256, key, enc.encode(qui + "|" + code)));
    const r = await envoie("/mobile/pair/finish", { id: a.id, proof: preuve("tel"), name: nom });
    if (r.proof !== preuve("pc")) throw new Error("Cet ordinateur n'a pas pu prouver qu'il connaît le code. Ne continue pas : ce n'est peut-être pas ton PC.");
    S.me = { id: r.id, key: b64(key), name: r.name };
    if (!save("noctys", S.me)) throw new Error("Ce navigateur refuse d'enregistrer la clé. Quitte la navigation privée, puis recommence.");
    history.replaceState(null, "", "/m");
  }
  function accueil(motif) {
    link.close(); document.body.classList.remove("immersion"); for (const c of pile.splice(0)) c();
    const secret = decodeURIComponent(location.hash.slice(1)), qr = /^[\w-]{20,40}$/.test(secret) ? secret : "", c = cat("pense");
    const code = h("input", { class: "champ code", inputmode: "numeric", maxlength: "7", autocomplete: "one-time-code", placeholder: "000000", "aria-label": "Code à 6 chiffres" });
    const nom = h("input", { class: "champ", maxlength: "40", autocomplete: "off" }); nom.value = (S.me && S.me.name) || (/iPhone/.test(navigator.userAgent) ? "Mon iPhone" : IOS ? "Mon iPad" : /Android/.test(navigator.userAgent) ? "Mon Android" : "Mon téléphone");
    const err = h("p", { class: "err", role: "alert" }, motif || ""), go = btn("Relier ce téléphone", null, "fort large");
    code.addEventListener("input", () => { const v = code.value.replace(/\D/g, "").slice(0, 6); if (code.value !== v) code.value = v; if (v.length === 6 && !go.disabled) { code.blur(); go.click(); } });      // le 6e chiffre suffit : pas de bouton à chercher sous le clavier
    const f = h("form", { class: "relier" }, c, h("h1", null, "Ton PC, depuis ce téléphone"), qr ? h("p", null, "Le PC t'attend. Donne un nom à ce téléphone, puis relie-le.") : h("p", null, "Sur le PC, ouvre NoctysAI, page Téléphone, et clique sur « Relier un téléphone ». Recopie ici les 6 chiffres."),
      qr ? null : h("label", null, "Code affiché sur le PC", code), h("label", null, "Nom de ce téléphone", nom), err, go);
    go.type = "submit";
    f.addEventListener("submit", async (e) => {
      e.preventDefault(); const v = qr || code.value; if (!qr && v.length !== 6) { err.textContent = "Il faut les 6 chiffres affichés sur le PC."; code.focus(); return; }
      go.disabled = true; err.textContent = "";
      try { await relier(v, nom.value.trim()); vibre([20, 60, 20]); c.dataset.etat = ""; root.replaceChildren(); S.tab = "chat"; bienvenue = true; link.open(); }
      catch (x) { if (qr) { history.replaceState(null, "", "/m"); accueil(x.message); } else { err.textContent = x.message; c.dataset.etat = "pense"; code.value = ""; } go.disabled = false; }
    });
    root.replaceChildren(f);
  }
  let bienvenue = false;
  function retire() { save("noctys", null); S.me = S.me ? { name: S.me.name } : null; accueil(S.parti ? "L'accès est passé dans l'icône de l'écran d'accueil. Tu peux fermer cette page." : "Ce téléphone n'est plus relié au PC. Relie-le de nouveau pour continuer."); }

  // ---------------------------------------------------------------- discuter
  const ETAPES = [[/^(research|web_search|deep_research)$/, a => "Cherche sur le web" + (a.question || a.query ? " : " + (a.question || a.query) : "")], [/^(fetch_page|list_links)$/, () => "Lit une page web"], [/^web_/, () => "Navigue sur le web"],
    [/^(run_|vm_run)/, () => "Exécute du code"], [/^(write_file|edit_file)$/, a => "Écrit " + (a.relative_path || a.path || "un fichier")], [/^(read_|tree|list_files|search_files)/, () => "Parcourt les fichiers"], [/^(remember|recall|search_documents|conversation_)/, () => "Consulte sa mémoire"],
    [/^vm_/, () => "Agit dans la VM"], [/image/, () => "Travaille sur une image"], [/^pc_/, () => "Prépare une action sur le PC"], [/^screen_look$/, () => "Regarde l'écran du PC"], [/^tool_help$/, () => "Relit la notice de ses outils"], [/^ask_user$/, () => "Attend ta réponse"], [/^start_background_task$/, () => "Lance une tâche de fond"]];
  const etape = (p) => { const e = ETAPES.find(([re]) => re.test(p.tool || "")); return e ? e[1](p.args || {}) : p.say || "Utilise " + String(p.tool || "un outil").replace(/_/g, " "); };
  const JOINTS = /\n*\[Fichiers joints, dans ton workspace :\n([\s\S]*?)\]\s*$/;
  const images = new Map();      // fichiers du PC déjà reçus
  function imageDuPC(img, chemin) {
    const u = "/workspace/raw?path=" + encodeURIComponent(chemin);
    if (!images.has(u)) images.set(u, get(u, 60000).then(b => URL.createObjectURL(b)));
    images.get(u).then(x => { img.src = x; }, () => { images.delete(u); img.replaceWith(h("span", "dim petit", "Image indisponible : " + chemin.split("/").pop())); });
    return img;
  }
  function voir(src) { const v = h("div", { class: "visionneuse", role: "dialog", "aria-label": "Image" }, h("img", { src, alt: "" }), rond("x", "Fermer", () => retour())); document.body.append(v); empile(() => v.remove()); }
  function rendu(e, texte) {      // réponse mise en forme, images du PC et liens compris
    const r = renderMarkdown(texte); e.innerHTML = r.html.replace(/ onerror="[^"]*"/g, "");
    e.querySelectorAll("iframe").forEach(f => { const id = (f.src.match(/embed\/([\w-]{11})/) || [])[1]; f.closest(".md-media").replaceWith(h("a", { class: "md-linkcard", href: "https://youtu.be/" + id, target: "_blank", rel: "noopener noreferrer" }, ico("play"), h("span", null, h("strong", null, "Voir la vidéo"), h("small", null, "youtu.be/" + id)))); });
    e.querySelectorAll("img[src^='/workspace/raw'], video[src^='/workspace/raw'], audio[src^='/workspace/raw']").forEach(i => { const p = new URLSearchParams(i.getAttribute("src").split("?")[1]).get("path"); i.removeAttribute("src"); imageDuPC(i, p); });
    e.querySelectorAll("img.md-img").forEach(i => i.addEventListener("click", () => i.src && voir(i.src)));
    e.querySelectorAll("button[data-dl], button[data-preview]").forEach(b => b.remove());
    e.querySelectorAll("button[data-copy]").forEach(b => b.addEventListener("click", async () => { b.textContent = await copier(r.codeBlocks[+b.dataset.copy]) ? "Copié" : "Échec"; setTimeout(() => { b.textContent = "Copier"; }, 1500); }));
  }

  const chat = {
    fil: null, zone: null, occupe: false, live: null, raw: "", ligne: null, texte: "", files: [], nb: 40, id: "", colle: true, demandes: {},
    build() {
      this.fil = h("div", { class: "fil", role: "log", "aria-live": "off" }); this.fil.addEventListener("scroll", () => { if (!this.doigt) this.colle = this.fil.scrollHeight - this.fil.scrollTop - this.fil.clientHeight < 90; }, { passive: true });
      // un doigt posé sur la conversation : le texte qui arrive ne la fait plus bouger ; au lâcher, elle suit de nouveau si on est resté en bas
      this.fil.addEventListener("touchstart", () => { this.doigt = true; this.colle = false; }, { passive: true });
      for (const e of ["touchend", "touchcancel"]) this.fil.addEventListener(e, () => { this.doigt = false; this.colle = this.fil.scrollHeight - this.fil.scrollTop - this.fil.clientHeight < 90; }, { passive: true });
      const t = this.zone = h("textarea", { rows: "1", placeholder: "Écris à ton IA", "aria-label": "Message", enterkeyhint: "enter" });
      this.pieces = h("div", "pieces"); this.go = h("button", { class: "envoi", "aria-label": "Envoyer", on: () => this.occupe ? this.arreter() : this.envoyer() }, ico("envoi"));
      const auto = () => { t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, innerHeight * .38) + "px"; this.bouton(); this.colle && this.bas(); };
      t.addEventListener("input", auto); t.addEventListener("focus", () => setTimeout(() => this.bas(), 320)); this.auto = auto;
      t.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey || (!e.shiftKey && matchMedia("(pointer: fine)").matches))) { e.preventDefault(); this.envoyer(); } });
      const r = h("div", { class: "vue pleine" }, this.fil, h("form", { class: "saisie", onsubmit: (e) => { e.preventDefault(); this.envoyer(); } }, rond("ajout", "Joindre une photo ou un fichier", () => this.joindre()), h("div", "boite", this.pieces, t), this.go));
      this.bouton(); setTimeout(() => this.charge(), 0); return r;
    },
    show() { this.entete(); this.bas(); },
    entete() { entete(this.titre || "Nouvelle conversation", S.pc ? "Sur " + S.pc : "", rond("nouveau", "Nouvelle conversation", () => this.ouvrir("")), rond("liste", "Conversations", () => conversations())); },
    bas(force) { if (this.fil && (force || this.colle)) this.fil.scrollTop = this.fil.scrollHeight; },
    bouton() { const b = this.go, vide = !this.zone.value.trim() && !this.files.length; b.replaceChildren(ico(this.occupe ? "stop" : "envoi")); b.setAttribute("aria-label", this.occupe ? "Arrêter la réponse" : "Envoyer"); b.disabled = !this.occupe && vide; },
    humeur() { if (logo) logo.dataset.etat = !S.ok ? "coupe" : this.occupe ? "pense" : ""; },
    clin() { if (logo) { logo.classList.remove("clin"); void logo.getBoundingClientRect(); logo.classList.add("clin"); } },

    async charge() {
      if (this.occupe || !S.ok) return;
      let d; try { d = await get("/tel/messages?n=" + this.nb); } catch (_) { return; }
      if (this.occupe) return;
      const sig = d.id + "|" + d.total + "|" + (d.messages.length ? d.messages[d.messages.length - 1].content.length : 0);
      this.titre = d.messages.length ? d.title : ""; if (S.tab === "chat") this.entete();
      if (sig === this.sig) return this.attentes(); this.sig = sig; this.id = d.id;
      this.fil.replaceChildren(); this.live = this.ligne = null; this.demandes = {};
      if (!d.messages.length) return this.bonjour();
      if (d.total > d.messages.length) this.fil.append(h("button", { class: "heure", style: "min-height:44px", on: () => { this.nb += 60; this.sig = ""; this.charge(); } }, "Voir les messages précédents"));
      let avant = 0;
      d.messages.forEach(m => { if (m.ts && m.ts - avant > 5400) this.fil.append(h("div", "heure", quand(m.ts))); avant = m.ts || avant; m.role === "user" ? this.moi(m.content) : m.content && this.ia(m.content); });
      this.fin(); this.colle = true; this.bas(true); this.attentes();
    },
    bonjour() {
      const c = cat(""), idees = ["Qu'est-ce que tu peux faire pour moi ?", can("remote") ? "Qu'est-ce qui est ouvert sur mon PC ?" : "Donne-moi une idée de recette rapide", "Aide-moi à préparer ma journée"];
      this.fil.replaceChildren(h("div", "accueil", c, h("h2", null, bienvenue ? "C'est relié. On commence ?" : "Qu'est-ce qu'on fait ?"), h("div", "suite", idees.map(t => h("button", { on: () => { this.zone.value = t; this.envoyer(); } }, t)))));
      if (bienvenue && IOS && !HOME) this.fil.firstChild.append(h("p", "dim petit", "Pour l'ouvrir comme une vraie application : page Plus, « Ajouter à l'écran d'accueil »."));
      bienvenue = false;
    },
    moi(texte, urls) {
      const m = texte.match(JOINTS), b = h("div", "moi"); let t = m ? texte.replace(JOINTS, "") : texte;
      const joints = m ? m[1].split("\n").map(l => (l.match(/^- (.+?)(?: \(|$)/) || [])[1]).filter(Boolean) : [];
      if (joints.length) { if (/^Regarde (ces fichiers|cette photo)\.$/.test(t.trim())) t = ""; b.append(h("div", "joints", joints.map((p, i) => /\.(png|jpe?g|gif|webp|avif)$/i.test(p) ? h("img", { alt: "", src: urls && urls[i], on: (e) => voir(e.target.src), "data-p": p }) : h("span", "petit", "📎 " + p.split("/").pop())))); }
      if (t.trim()) b.append(t.trim()); this.fil.append(b); if (!urls) b.querySelectorAll("img[data-p]").forEach(i => imageDuPC(i, i.dataset.p)); return b;
    },
    ia(texte) { const t = h("div", "texte"), b = h("article", "ia", t); b._raw = texte; if (texte) rendu(t, texte); this.fil.append(b); this.ligne && this.fil.append(this.ligne); return b; },
    fin() {      // boutons sous la dernière réponse, propositions de suite
      this.fil.querySelectorAll(".outils, .fil > .suite").forEach(x => x.remove());
      const all = [...this.fil.querySelectorAll(".ia")], d = all[all.length - 1]; if (!d || d !== [...this.fil.querySelectorAll(".ia, .moi")].pop()) return;
      const lire = h("button", { "aria-label": "Lire à voix haute", on: () => voix.lire(d._raw, lire) }, ico("lire"));
      d.append(h("div", "outils", lire, h("button", { "aria-label": "Copier", on: async () => toast(await copier(stripFollowups(d._raw)) ? "Réponse copiée" : "Copie impossible ici", false) }, ico("copier")), h("button", { "aria-label": "Refaire la réponse", on: () => this.refaire() }, ico("refaire"))));
      const s = extractFollowups(d._raw); if (s.length) this.fil.append(h("div", "suite", s.map(t => h("button", { on: () => { this.zone.value = t; this.envoyer(); } }, t))));
    },
    refaire() {      // la dernière question repart, ce qui la suivait s'efface
      if (this.occupe) return; if (!S.ok) return toast("PC injoignable.", true);
      const q = [...this.fil.querySelectorAll(".moi")].pop(); while (q && q.nextElementSibling) q.nextElementSibling.remove(); this.demandes = {}; this.debut(); link.send({ t: "chat", d: { type: "regenerate", mode: "auto" } });
    },
    etape(texte) { if (!this.ligne) { this.ligne = h("div", "etape", cat("pense"), h("span")); } this.ligne.lastChild.textContent = texte; if (this.fil.lastChild !== this.ligne) this.fil.append(this.ligne); this.bas(); },
    debut() { this.occupe = true; this.colle = true; this.sig = ""; this.bouton(); this.humeur(); this.etape("Réfléchit"); this.bas(true); },
    fini() {
      this.occupe = false; this.ligne && this.ligne.remove(); this.ligne = null; if (this.live) { rendu(this.live.firstChild, this.raw); this.live._raw = this.raw; this.live = null; }
      this.bouton(); this.humeur(); this.clin(); this.fin(); this.bas();
    },
    arreter() { link.send({ t: "chat", d: { type: "stop" } }); vibre(); },
    async envoyer() {
      const t = this.zone.value.trim(), files = this.files; if (this.occupe || !t && !files.length) return;
      if (!S.ok) return toast("PC injoignable : ton message est gardé ici.", true);
      if (S.prefs.lire) voix.reveille();
      this.fil.querySelectorAll(".accueil, .suite, .outils").forEach(x => x.remove()); this.zone.value = ""; this.files = []; this.pieces.replaceChildren(); this.auto();
      let texte = t; const urls = files.map(f => f.url);
      if (files.length) {
        this.occupe = true; this.bouton(); this.humeur(); this.etape("Envoie " + (files.length > 1 ? files.length + " fichiers" : "le fichier"));
        try { const noms = []; for (const f of files) noms.push("uploads/" + await envoyer(f.file, "chat"));
          texte = (t || (files.every(f => f.img) ? "Regarde cette photo." : "Regarde ces fichiers.")) + "\n\n[Fichiers joints, dans ton workspace :\n" + noms.map((n, i) => files[i].img ? `- ${n} (image : regarde-la avec read_image)` : `- ${n} (fichier : lis-le avec read_file / read_lines, ou index_document s'il est long)`).join("\n") + "]"; }
        catch (e) { this.occupe = false; this.ligne && this.ligne.remove(); this.ligne = null; this.zone.value = t; this.files = files; this.montre(); this.auto(); this.humeur(); return oops(e); }
      }
      this.moi(texte, urls); if (!this.titre) { this.titre = t.slice(0, 40) || "Photo"; this.entete(); } this.debut(); link.send({ t: "chat", d: { text: texte, mode: "auto" } });
    },
    joindre() {
      const prend = (accept, extra) => { const i = h("input", { type: "file", accept, hidden: true, ...extra }); i.addEventListener("change", () => { this.ajoute([...i.files]); i.remove(); }); document.body.append(i); i.click(); retour(); };
      feuille("Joindre", h("div", "liste", item("camera", "Prendre une photo", null, () => prend("image/*", { capture: "environment" })), item("photo", "Choisir des photos", null, () => prend("image/*", { multiple: true })), item("fichier", "Choisir un fichier", "25 Mo au plus. Pour plus gros : page Plus, Fichiers.", () => prend("", { multiple: true }))));
    },
    async ajoute(list) {
      for (const f of list.slice(0, 8)) { const img = /^image\//.test(f.type) && !/svg/.test(f.type); const file = img ? await reduite(f) : f; if (file.size > 25 * 1048576) { toast(f.name + " dépasse 25 Mo. Passe par la page Plus, Fichiers.", true); continue; } this.files.push({ file, img, url: img ? URL.createObjectURL(file) : "" }); }
      this.montre(); this.bouton(); this.zone.focus();
    },
    montre() { this.pieces.replaceChildren(...this.files.map(f => h("div", "piece", f.img ? h("img", { src: f.url, alt: f.file.name }) : h("span", null, f.file.name), h("button", { "aria-label": "Retirer " + f.file.name, on: () => { this.files = this.files.filter(x => x !== f); this.montre(); this.bouton(); } }, ico("x"))))); },
    async ouvrir(id) { try { await post("/tel/conv", id ? { id } : {}); this.sig = ""; this.nb = 40; this.titre = ""; await this.charge(); this.colle = true; this.bas(true); if (!id) this.zone.focus(); } catch (e) { oops(e); } },

    // ---------- ce que dit l'IA ----------
    state(d) {      // retour après une coupure
      if (d.running) { if (!this.fil) return; this.occupe = true; this.bouton(); this.humeur(); if (d.partial) { if (!this.live) this.live = this.ia(""); this.raw = d.partial; rendu(this.live.firstChild, this.raw); } else this.etape(d.step ? etape({ tool: d.step }) : "Réfléchit"); this.bas(); }
      else if (this.occupe) { this.live && this.live.remove(); this.live = null; this.occupe = false; this.ligne && this.ligne.remove(); this.ligne = null; this.sig = ""; this.bouton(); this.humeur(); this.charge(); }
    },
    peint() { if (this.attend) return; this.attend = true; setTimeout(() => { this.attend = false; if (this.live) { rendu(this.live.firstChild, this.raw); this.bas(); } }, 70); },
    event(ev) {
      const t = ev.type, p = ev.payload; if (t === "task_event") return taches.event(ev);
      if (t === "reminder") { vibre([60, 60, 60]); return toast("Rappel : " + (p && (p.text || p.title) || "")); }
      if (!this.fil) { if (t === "idle") this.occupe = false; return; }
      if (t === "stream_start") { this.ligne && this.ligne.remove(); this.ligne = null; this.raw = ""; this.live = this.ia(""); }
      else if (t === "stream_chunk") { if (!this.live) { this.raw = ""; this.live = this.ia(""); } if (this.ligne) { this.ligne.remove(); this.ligne = null; } this.raw += p || ""; this.peint(); }
      else if (t === "stream_end") { if (this.live) { rendu(this.live.firstChild, this.raw); this.live._raw = this.raw; this.live = null; } this.bas(); }
      else if (t === "stream_reset") { const l = this.live || [...this.fil.querySelectorAll(".ia")].pop(); l && l.remove(); this.live = null; this.raw = ""; this.etape("Reformule"); }
      else if (t === "final") { this.live = null; this.ia(String(p || "")); this.bas(); }
      else if (t === "final_replace") { const l = [...this.fil.querySelectorAll(".ia")].pop(); if (l) { l._raw = String(p || ""); rendu(l.firstChild, l._raw); } else this.ia(String(p || "")); }
      else if (t === "tool_start") this.etape(etape(p || {}));
      else if (t === "tool_result") this.occupe && this.etape("Analyse le résultat");
      else if (t === "thought") this.etape("Réfléchit");
      else if (t === "vm_shot" || t === "image") { if (p && p.path) { const i = h("img", { class: "md-img", alt: p.caption || p.prompt || "", on: () => i.src && voir(i.src) }); this.fil.append(h("article", "ia", h("div", "texte", i, p.caption && h("p", "dim petit", p.caption)))); imageDuPC(i, String(p.path).replace(/^\.?\/?(workspace\/)?/, "")); this.bas(); } }
      else if (t === "user_action") this.question(p); else if (t === "user_action_done") this.retireDemande(p.id);
      else if (t === "ui_event") this.pc(ev);
      else if (t === "component_missing") toast((p && p.label || "Un composant") + " manque sur le PC : installe-le là-bas quand tu y seras.", true);
      else if (t === "stopped") this.live && (this.live._raw = this.raw);
      else if (t === "idle") { const l = this.occupe; this.fini(); if (l && S.prefs.lire) { const d = [...this.fil.querySelectorAll(".ia")].pop(); d && voix.lire(d._raw); } if (l && document.hidden === false) vibre(8); }
    },
    demande(id, e) { this.retireDemande(id); this.demandes[id] = e; this.fil.append(e); this.bas(true); vibre([20, 50, 20]); if (S.tab !== "chat") toast("L'IA a besoin de toi, page Discuter."); },
    retireDemande(id) { const e = this.demandes[id]; if (e) { e.remove(); delete this.demandes[id]; } },
    question(q) {
      if (!q || !can("remote") && q.level !== "discuter") return;
      const r = h("textarea", { class: "champ", rows: "2", placeholder: "Ta réponse (facultatif)", "aria-label": "Ta réponse" });
      const rep = async (no) => { try { await post("/tel/ask", { id: q.id, text: r.value, no }); this.retireDemande(q.id); } catch (e) { oops(e); this.retireDemande(q.id); } };
      const vue = q.kind === "screen" || q.kind === "service"; this.demande(q.id, h("section", "demande", h("h2", null, q.title || (vue ? "L'IA veut regarder l'écran du PC" : "À toi de jouer")), h("p", null, q.message), vue ? null : r, h("div", "ligne", btn("Refuser", () => rep(true)), btn(vue ? "Autoriser" : "C'est fait", () => rep(false), "fort"))));
    },
    pc(ev) {      // action sur le PC annoncée ou à confirmer
      if (ev.action === "cloud_ask") return this.enligne(ev); if (!can("remote")) return; const r = ev.request;
      if (ev.kind === "pc_pending" && r) {
        const fait = async (ok) => { try { await post(`/pc/${ok ? "confirm" : "cancel"}/${r.id}`); } catch (e) { oops(e); } this.retireDemande(r.id); };
        this.demande(r.id, h("section", "demande", h("h2", null, r.label || "Action sur le PC"), h("p", "dim", (r.target ? "« " + (r.target.title || "") + " ». " : "") + (r.level === "annonce" ? "L'IA va le faire dans quelques secondes." : "L'IA demande ton accord.")), h("div", "ligne", btn(r.level === "annonce" ? "Annuler" : "Refuser", () => fait(false)), r.level === "annonce" ? null : btn("Autoriser", () => fait(true), "fort"))));
      } else if (ev.kind === "pc_done" || ev.kind === "pc_failed") { this.retireDemande(ev.id); toast(ev.message, ev.kind === "pc_failed"); } else if (ev.kind === "pc_cancelled") this.retireDemande(ev.id); else if (ev.kind === "pc_stopped") { S.stopped = true; Object.keys(this.demandes).forEach(k => this.retireDemande(k)); page.refresh(); }
    },
    enligne(ev) {
      if (!can("remote")) return toast("Le moteur du PC ne répond pas. Ouvre NoctysAI sur le PC.", true);
      const met = async (mode) => { try { await post("/enligne", { mode }); this.retireDemande("enligne"); if (mode !== "non") this.refaire(); } catch (e) { oops(e); } };
      this.demande("enligne", h("section", "demande", h("h2", null, "Répondre en ligne quand ton PC ne peut pas ?"), h("p", "dim", (ev.reason || "Le moteur de ton PC ne répond pas.") + " NoctysAI peut passer par un service gratuit, sans compte ni clé. Ta conversation est alors envoyée à ce service."),
        h("div", "liste", item("puce", "Activer", "OVHcloud d'abord, puis Kilo s'il est saturé. Kilo peut garder les messages pour améliorer ses modèles.", () => met("tout")), item("puce", "Activer, Europe seulement", "OVHcloud uniquement, serveurs en Europe.", () => met("eu")), item("cadenas", "Rester 100 % local", "Rien ne sort de ton PC.", () => met("non")))));
    },
    async attentes() { try { const [q, a] = await Promise.all([get("/tel/ask"), can("remote") ? get("/pc/actions") : {}]); (q.items || []).forEach(x => this.demandes[x.id] || this.question({ ...x, level: "discuter" })); (a.pending || []).forEach(r => this.demandes[r.id] || this.pc({ kind: "pc_pending", request: r })); } catch (_) {} },
  };
  pages.chat = { build: () => chat.build(), show: () => chat.show() };
  async function reduite(f) {      // une photo de 12 Mpx n'apprend rien de plus à l'IA qu'une de 3 Mpx
    try { const b = await createImageBitmap(f), k = Math.min(1, 2048 / Math.max(b.width, b.height)); if (k === 1 && f.size < 3e6) return f; const c = h("canvas"); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); c.getContext("2d").drawImage(b, 0, 0, c.width, c.height);
      const o = await new Promise(r => c.toBlob(r, "image/jpeg", .86)); return new File([o], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }); } catch (_) { return f; }
  }
  function conversations() {
    ouvre("Conversations", (o) => {
      const q = h("input", { class: "champ", type: "search", placeholder: "Chercher dans tes conversations", "aria-label": "Chercher", enterkeyhint: "search" }), l = h("div", "liste"); let n = 0;
      const lit = async () => { const moi = ++n, d = await get("/tel/conv" + (q.value.trim().length > 1 ? "?q=" + encodeURIComponent(q.value.trim()) : "")); if (moi !== n) return; if (!l.isConnected) o.vue.replaceChildren(h("div", "bloc", q), l);
        l.replaceChildren(...d.items.map(c => item(c.id === d.current ? "bulle" : c.pin ? "tache" : "bulle", c.title, [c.id === d.current && "Ouverte ici", c.id === d.pc && "Ouverte sur le PC", c.text || quand(c.t)].filter(Boolean).join(". "), async () => { await retour(); chat.ouvrir(c.id); }))); if (!d.items.length) l.replaceChildren(vide("Rien trouvé", "Essaie un autre mot.")); };
      let t = 0; q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => lit().catch(oops), 260); }); o.cherche(lit);
    }, rond("nouveau", "Nouvelle conversation", async () => { await retour(); chat.ouvrir(""); }));
  }

  // ---------------------------------------------------------------- voix de l'IA, lue sur le téléphone
  const voix = {
    a: null, n: 0, b: null,
    reveille() { if (!this.a) this.a = new Audio(); this.a.src = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA="; this.a.play().catch(() => {}); },      // iPhone : le son doit partir d'un appui
    stop() { this.n++; this.a && this.a.pause(); this.b && this.b.classList.remove("on"); this.b = null; },
    async lire(md, b) {
      const etait = this.b; this.stop(); if (b && etait === b) return;
      const t = stripFollowups(md).replace(/```[\s\S]*?```/g, " Je te laisse lire le code. ").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/https?:\/\/\S+/g, "").replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, "").replace(/[#*_`~>|]+/g, " ").trim();
      const bouts = []; (t.match(/[^.!?…\n]+[.!?…\n]*\s*/g) || []).forEach(s => { const d = bouts[bouts.length - 1]; if (d && (d + s).length < 260) bouts[bouts.length - 1] = d + s; else bouts.push(s); });
      if (!bouts.length) return; if (b) { b.classList.add("on"); this.b = b; this.reveille(); } const moi = this.n, son = (i) => i < bouts.length ? link.req("POST", "/tel/speak", { text: bouts[i], ctx: t.slice(0, 300) }, 60000) : null; let suite = son(0);
      for (let i = 0; i < bouts.length; i++) {
        let r; try { r = await suite; } catch (e) { r = { s: 0, v: { error: e.message } }; } if (moi !== this.n) return;
        if (!(r.v instanceof Blob)) { this.stop(); return toast(r.v && r.v.error || "Voix indisponible.", true); } suite = son(i + 1); suite && suite.catch(() => {});
        const u = URL.createObjectURL(r.v); this.a.src = u; try { await this.a.play(); await new Promise(f => { this.a.onended = this.a.onpause = this.a.onerror = f; }); } catch (_) { this.stop(); return; } URL.revokeObjectURL(u); if (moi !== this.n) return;
      }
      this.stop();
    },
  };

  // ---------------------------------------------------------------- le son du PC, ici
  const son = {
    on: false, t: 0, vues: new Set(), loin: /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(location.hostname),
    bascule(v) {      // toujours depuis un appui : un téléphone ne joue rien sans ça
      const C = window.AudioContext || window.webkitAudioContext; if (!v) return this.coupe(); if (!C) { oops(new Error("Ce navigateur ne sait pas jouer le son du PC.")); return false; }
      try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (_) {}      // iPhone : s'entend même avec le bouton silencieux
      if (!this.ctx) this.ctx = new C(); if (this.ctx.resume) this.ctx.resume(); this.on = true; this.t = 0; this.reprend(); this.dit();
    },
    reprend() { if (this.on) link.send({ t: "sound", on: true, light: S.prefs.son ? S.prefs.son === "leger" : this.loin }); },
    coupe(erreur) { const etait = this.on; this.on = false; if (etait) link.send({ t: "sound", on: false }); if (this.ctx && this.ctx.suspend) this.ctx.suspend(); if (erreur) toast(erreur, true); this.dit(); },
    dit() { for (const f of [...this.vues]) f(this.on); },
    joue(p) {
      if (!this.on || !this.ctx) return; const v = new DataView(p.buffer, p.byteOffset + 1, 5), hz = v.getUint32(0, true), n = v.getUint8(4), d = p.slice(6), pcm = new Int16Array(d.buffer, 0, d.byteLength >> 1), len = Math.floor(pcm.length / n); if (!len) return;
      const b = this.ctx.createBuffer(n, len, hz); for (let c = 0; c < n; c++) { const o = b.getChannelData(c); for (let i = 0, j = c; i < len; i++, j += n) o[i] = pcm[j] / 32768; }
      const ici = this.ctx.currentTime; if (this.t < ici + .02) this.t = ici + .14; else if (this.t > ici + .6) return;      // en retard : on reprend avec un peu d'avance. Trop d'avance : ce bout saute, le son reste à l'heure
      const s = this.ctx.createBufferSource(); s.buffer = b; s.connect(this.ctx.destination); s.start(this.t); this.t += len / hz; this.morceaux = (this.morceaux || 0) + 1;
    },
  };

  // ---------------------------------------------------------------- commandes : son, fenêtres, alimentation
  const bloque = () => S.stopped ? h("div", "carte", h("h2", null, "Actions bloquées"), h("p", "dim", "Le bouton d'arrêt a été utilisé. Pour ta sécurité, on les réactive sur le PC, page Téléphone.")) : null;
  const act = async (u, b, ok) => { vibre(); try { const r = await post(u, b); ok && toast(ok); return r; } catch (e) { oops(e); return null; } };
  const commandes = {
    vol: null, glisse: 0, d: {},
    build() {
      this.titre = h("h2"); this.sous = h("p", "dim petit"); this.play = h("button", { class: "play", "aria-label": "Lecture ou pause", on: async () => { if (await act("/tel/action", { action: "media_play_pause" })) setTimeout(() => this.refresh(), 500); } }, ico("play"));
      const media = (icon, label, a) => h("button", { "aria-label": label, on: async () => { if (await act("/tel/action", { action: a })) setTimeout(() => this.refresh(), 900); } }, ico(icon));
      const r = this.vol = h("input", { type: "range", min: "0", max: "100", value: "0", "aria-label": "Volume du PC" }), n = this.num = h("output"); let sent = 0, next = 0;
      const pose = (v) => { r.style.setProperty("--v", v + "%"); n.textContent = v + "\u00a0%"; };
      const envoie = () => { clearTimeout(next); const d = 70 - (Date.now() - sent); if (d > 0) { next = setTimeout(envoie, d); return; } sent = Date.now(); post("/tel/volume", { level: r.value / 100 }).catch(oops); };
      r.addEventListener("input", () => { this.glisse = Date.now(); pose(+r.value); envoie(); }); this.pose = (v) => { r.value = v; pose(v); };
      this.son = h("button", { class: "rond", "aria-label": "Couper le son", on: async () => { const x = await act("/tel/volume", { mute: !this.d.mute }); if (x) this.volume(x); } }, ico("lire"));
      this.sansVol = h("div", "ligne", btn("Moins fort", () => act("/tel/volume", { step: -5 }), "plein"), btn("Muet", () => act("/tel/volume", { mute: true }), "plein"), btn("Plus fort", () => act("/tel/volume", { step: 5 }), "plein"));
      this.avecVol = h("div", "volume", this.son, r, n); this.fen = h("div", "liste"); this.alerte = h("div"); this.arret = h("div");
      const g = (icon, t, fn) => h("button", { on: fn }, ico(icon), t);
      const eteindre = async (quoi, t) => { if (await confirme(t + " ?", "Le PC attend une minute : tu peux annuler ici. Un document pas enregistré le retient, rien n'est perdu.", quoi === "eteindre" ? "Éteindre" : "Redémarrer", true)) { const x = await act("/tel/power", { do: quoi }); if (x) { this.d.power = x.power; this.compte(); } } };
      return h("main", "vue", this.alerte, this.arret, h("section", "bloc", h("div", "carte lecture", this.titre, this.sous, h("div", "transport", media("prec", "Précédent", "media_prev"), this.play, media("suiv", "Suivant", "media_next")), this.avecVol, this.sansVol), can("screen") && h("div", { class: "liste", style: "margin-top:12px" }, this.ici = bascule("casque", "Écouter le PC ici", "Son en direct. Tu peux couper les haut-parleurs du PC, il continue.", son.on, (v) => son.bascule(v)))),
        this.bs = h("section", { class: "bloc", hidden: true }, h("h2", null, "Scènes"), this.sc = h("div", "gestes scenes")),
        h("section", "bloc", h("div", "gestes", g("cadenas", "Verrouiller", () => act("/tel/action", { action: "lock_pc" }, "PC verrouillé")), g("bureau", "Bureau", () => act("/tel/action", { action: "show_desktop" })), g("lune", "Veille", async () => { if (await confirme("Mettre le PC en veille ?", "Tu ne pourras pas le réveiller depuis le téléphone.", "Mettre en veille")) act("/tel/power", { do: "veille" }, "Le PC s'endort"); }),
          g("redemarrer", "Redémarrer", () => eteindre("redemarrer", "Redémarrer le PC")), g("arret", "Éteindre", () => eteindre("eteindre", "Éteindre le PC")), g("stop", "Tout bloquer", async () => { if (await confirme("Bloquer toutes les actions ?", "Ni l'IA ni ce téléphone ne pourront plus agir sur le PC. Tu réactives sur le PC, page Téléphone.", "Tout bloquer", true)) { await act("/pc/stop", {}, "Actions bloquées"); S.stopped = true; this.refresh(); } })),
          h("div", { class: "liste", style: "margin-top:12px" }, this.eveil = bascule("lune", "Garder le PC éveillé", "En veille, il ne répond plus au téléphone", false, (v) => post("/tel/power", { do: "eveil", on: v })), item("minuteur", "Minuteur d'arrêt", "Éteindre ou mettre en veille plus tard", () => this.minuteur()))),
        h("section", "bloc", h("h2", null, "Fenêtres ouvertes"), this.fen));
    },
    minuteur() {
      let quoi = "eteindre"; const seg = h("div", { class: "seg", role: "group", "aria-label": "À la fin" }), peint = () => seg.replaceChildren(...[["eteindre", "Éteindre"], ["veille", "Mettre en veille"]].map(([k, t]) => h("button", { class: quoi === k ? "on" : "", "aria-pressed": String(quoi === k), on: () => { quoi = k; peint(); } }, t))); peint();
      feuille("Minuteur d'arrêt", seg, h("div", "gestes", [15, 30, 45, 60, 90, 120].map(m => h("button", { on: async () => { await retour(); const x = await act("/tel/power", { do: quoi, minutes: m }, quoi === "veille" ? `Le PC s'endort dans ${m} min` : `Le PC s'éteint dans ${m} min`); if (x) { this.d.power = x.power; this.compte(); } } }, h("b", null, m < 60 ? String(m) : m === 90 ? "1 h 30" : m / 60 + " h"), m < 60 ? "minutes" : ""))), h("p", "dim petit", "NoctysAI doit rester ouvert sur le PC. Tu peux annuler à tout moment."));
    },
    async scenes() {
      try { const { items } = await get("/tel/scenes"); this.bs.hidden = !items.length; this.sc.replaceChildren(...items.map(x => h("button", { "aria-label": `Scène ${x.name} : ${x.what}`, on: async (e) => { const b = e.currentTarget; b.disabled = true; const r = await act("/tel/scene", { id: x.id }); b.disabled = false; if (r) { toast(r.failed && r.failed.length ? r.message : `${x.name} : c'est fait`, r.failed && r.failed.length > 0); this.refresh(); } } }, ico(I[x.icon] ? x.icon : "etoile"), x.name))); } catch (_) {}
    },
    volume(v) { const ok = v && v.level != null; this.avecVol.hidden = !ok; this.sansVol.hidden = !!ok; if (!ok) return; this.d.mute = v.mute; if (Date.now() - this.glisse > 900) this.pose(Math.round(v.level * 100)); this.son.replaceChildren(ico(v.mute ? "muet" : "lire")); this.son.setAttribute("aria-label", v.mute ? "Remettre le son" : "Couper le son"); },
    compte() {
      clearInterval(this.ct); const p = this.d.power; if (!p) return this.arret.replaceChildren();
      const t = h("b"), maj = () => { const s = Math.max(0, Math.round(p.at - Date.now() / 1000)); t.textContent = ({ eteindre: "Le PC s'éteint dans ", veille: "Le PC s'endort dans " }[p.what] || "Le PC redémarre dans ") + (s > 90 ? Math.round(s / 60) + " min" : s + " s"); if (!s) clearInterval(this.ct); }; maj(); this.ct = setInterval(maj, 1000);
      this.arret.replaceChildren(h("div", { class: "carte ligne", style: "margin-bottom:22px" }, h("span", "plein", t), btn("Annuler", async () => { if (await act("/tel/power", { do: "annuler" }, "Annulé")) { this.d.power = null; this.compte(); } }, "fort")));
    },
    async refresh() {
      if (!this.vivant || !S.ok) return;
      try {
        const d = await get("/tel/pc"); this.d.mute = d.volume && d.volume.mute; S.stopped = d.stopped; this.eveil.setAttribute("aria-checked", String(!!d.awake)); const b = bloque(); this.alerte.replaceChildren(...(b ? [h("div", "bloc", b)] : []));
        entete("Commandes", d.locked ? "PC verrouillé" : S.pc); const m = d.music; this.titre.textContent = m ? m.title : "Aucune musique repérée"; this.sous.textContent = m ? m.artist || m.app || "" : "Les boutons marchent quand même avec Spotify, YouTube et les autres."; this.play.replaceChildren(ico(m && m.playing ? "pause" : "play"));
        this.volume(d.volume); if (JSON.stringify(d.power) !== JSON.stringify(this.d.power || null)) { this.d.power = d.power; this.compte(); }
        const w = await get("/tel/windows"), sig = JSON.stringify(w); if (sig === this.sig) return; this.sig = sig;
        this.fen.replaceChildren(...w.items.map(x => h("div", "item", h("span", "pastille", (x.app || x.title || "?")[0].toUpperCase()), h("button", { class: "t", style: "text-align:left;min-height:44px", on: async () => { if (await act("/tel/window", { id: x.id, do: "focus" }, "Affichée sur le PC")) this.refresh(); } }, h("b", null, x.title), h("small", null, x.on ? "Au premier plan" : x.min ? "Réduite" : x.app)),
          rond("trois", "Actions sur " + x.title, () => choix(x.title, [["ecran", "Afficher", null, () => act("/tel/window", { id: x.id, do: "focus" }).then(() => this.refresh())], ["grand", "Agrandir", null, () => act("/tel/window", { id: x.id, do: "max" }).then(() => this.refresh())], ["bas", "Réduire", null, () => act("/tel/window", { id: x.id, do: "min" }).then(() => this.refresh())], ["x", "Fermer", "Le programme peut demander d'enregistrer, sur le PC.", () => act("/tel/window", { id: x.id, do: "close" }).then(() => setTimeout(() => this.refresh(), 500)), "rouge"]])))),
          ...(w.hidden ? [h("div", "item dim petit", w.hidden === 1 ? "Une fenêtre sensible (banque, mots de passe) n'est pas montrée." : w.hidden + " fenêtres sensibles (banque, mots de passe) ne sont pas montrées.")] : []));
        if (!w.items.length && !w.hidden) this.fen.replaceChildren(vide("Rien d'ouvert", "Lance une application depuis la page Applis."));
      } catch (e) { if (!this.sig) this.fen.replaceChildren(vide("Pas de réponse", e.message, () => this.refresh())); }
    },
    show() { this.vivant = true; entete("Commandes", S.pc); this.scenes(); this.vu || (this.vu = (v) => this.ici && this.ici.setAttribute("aria-checked", String(v))); son.vues.add(this.vu); this.vu(son.on); this.refresh(); clearInterval(this.it); this.it = setInterval(() => document.hidden || this.refresh(), 3000); },
    hide() { this.vivant = false; clearInterval(this.it); clearInterval(this.ct); },
  };
  pages.commandes = commandes;

  // ---------------------------------------------------------------- applications du PC
  const applis = {
    icones: new Map(),
    build() {
      this.q = h("input", { class: "champ", type: "search", placeholder: "Chercher une application", "aria-label": "Chercher une application", enterkeyhint: "search" }); this.favs = h("div", "applis"); this.tout = h("div", "applis"); this.bf = h("section", "bloc", h("h2", null, "Favoris"), this.favs);
      this.q.addEventListener("input", () => this.montre()); const l = h("input", { class: "champ", type: "url", inputmode: "url", placeholder: "Coller un lien à ouvrir sur le PC", "aria-label": "Lien à ouvrir sur le PC", autocapitalize: "off", autocomplete: "off" });
      const f = h("form", { class: "ligne", onsubmit: async (e) => { e.preventDefault(); let u = l.value.trim(); if (!u) return; if (!/^https?:\/\//i.test(u)) u = "https://" + u; if (await act("/tel/open", { url: u }, "Ouvert sur le PC")) l.value = ""; } }, h("div", "plein", l), h("button", { class: "btn", type: "submit" }, "Ouvrir"));
      this.vu = new IntersectionObserver((es) => es.forEach(e => { if (e.isIntersecting) { this.vu.unobserve(e.target); this.icone(e.target); } }), { rootMargin: "200px" });
      setTimeout(() => this.charge(), 0); return h("main", "vue", h("div", "bloc", this.q), this.bf, h("section", "bloc", h("h2", null, "Toutes les applications"), this.tout), h("section", "bloc", h("h2", null, "Envoyer un lien au PC"), f));
    },
    async charge(encore) { try { this.items = (await get("/tel/apps" + (encore ? "?refresh=1" : ""), 45000)).items; this.montre(); } catch (e) { this.tout.replaceChildren(vide("Pas de réponse", e.message, () => this.charge())); } },
    icone(b) { const k = b.dataset.k; if (!this.icones.has(k)) this.icones.set(k, get("/tel/icon?k=" + k, 40000).then(x => URL.createObjectURL(x))); this.icones.get(k).then(u => $(".ic", b).replaceChildren(h("img", { src: u, alt: "" })), () => this.icones.delete(k)); },
    tuile(a) {
      let t = 0, long = false; const b = h("button", { "data-k": a.key }, h("span", "ic", h("b", null, a.name[0].toUpperCase())), h("span", null, a.name));
      const menu = () => { long = true; vibre(18); const f = S.prefs.favs || [], est = f.includes(a.name); choix(a.name, [["applis", "Ouvrir sur le PC", null, () => ouvrir()], est ? ["x", "Retirer des favoris", null, () => { pref("favs", f.filter(x => x !== a.name)); this.montre(); }] : ["ajout", "Ajouter aux favoris", null, () => { pref("favs", [...f, a.name]); this.montre(); }]]); };
      const ouvrir = () => act("/tel/open", { key: a.key }, a.name + " s'ouvre sur le PC");
      b.addEventListener("pointerdown", () => { long = false; t = setTimeout(menu, 480); }); for (const e of ["pointerup", "pointercancel", "pointerleave", "pointermove"]) b.addEventListener(e, (x) => { if (e !== "pointermove" || Math.hypot(x.movementX, x.movementY) > 3) clearTimeout(t); });
      b.addEventListener("contextmenu", (e) => { e.preventDefault(); if (!long) { clearTimeout(t); menu(); } }); b.addEventListener("click", () => { if (!long) ouvrir(); }); this.vu.observe(b); return b;
    },
    montre() {
      const plat = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""), q = plat(this.q.value.trim()), all = this.items || [], f = S.prefs.favs || [], v = all.filter(a => !q || plat(a.name).includes(q));
      this.favs.replaceChildren(...all.filter(a => f.includes(a.name)).map(a => this.tuile(a))); this.bf.hidden = !!q || !this.favs.childElementCount; this.tout.replaceChildren(...v.map(a => this.tuile(a))); if (!v.length) this.tout.replaceChildren(vide("Rien trouvé", "Essaie un autre nom."));
    },
    show() { entete("Applis", "Reste appuyé pour ajouter aux favoris", rond("refaire", "Relire la liste", () => { this.charge(true); toast("Je relis la liste du PC"); })); },
  };
  pages.applis = applis;

  // ---------------------------------------------------------------- écran, souris, clavier
  const RACC = [["Copier", "c", ["ctrl"]], ["Coller", "v", ["ctrl"]], ["Couper", "x", ["ctrl"]], ["Annuler", "z", ["ctrl"]], ["Tout sélectionner", "a", ["ctrl"]], ["Enregistrer", "s", ["ctrl"]], ["Rechercher", "f", ["ctrl"]], ["Changer de fenêtre", "tab", ["alt"]], ["Fermer l'onglet", "w", ["ctrl"]], ["Nouvel onglet", "t", ["ctrl"]], ["Actualiser", "f5", []], ["Plein écran", "f11", []], ["Afficher le bureau", "d", ["win"]], ["Explorateur de fichiers", "e", ["win"]], ["Gestionnaire des tâches", "esc", ["ctrl", "shift"]]];
  const ecran = {
    w: 16, h: 9, z: 1, px: 0, py: 0, cur: [.5, .5], doigts: new Map(), q: [], mods: new Set(), mon: 0, actif: false,
    build() {
      this.cv = h("canvas"); this.ctx = this.cv.getContext("2d", { alpha: false }); this.toile = h("div", "toile", this.cv); const t = document.createElement("template"); t.innerHTML = '<svg class="fleche" viewBox="0 0 22 22" aria-hidden="true"><path d="M2 1.500v16l4.300-3.800 2.600 6 3-1.300-2.600-5.900h5.700z"/></svg>'; this.fl = t.content.firstChild; this.fl.style.display = "none";
      this.info = h("div", "info"); this.st = h("div", { class: "ecran", role: "application", "aria-label": "Écran du PC, commande tactile" }, this.toile, this.fl, this.info, h("div", "sortie", can("input") && h("button", { "aria-label": "Afficher le clavier", on: () => { this.clav = document.body.classList.toggle("tapote"); this.outils(); this.clav && this.tape.focus(); } }, ico("clavier")), h("button", { "aria-label": "Quitter le plein écran", on: () => this.immersion(false) }, ico("x"))));
      for (const [e, f] of [["pointerdown", "bas"], ["pointermove", "bouge"], ["pointerup", "haut"], ["pointercancel", "haut"]]) this.st.addEventListener(e, (x) => this[f](x)); this.st.addEventListener("contextmenu", (e) => e.preventDefault());
      this.st.addEventListener("wheel", (e) => { e.preventDefault(); this.dit(["w", Math.round(-e.deltaY), Math.round(e.deltaX)]); }, { passive: false });
      new ResizeObserver(() => { this.place(); this.demande(); }).observe(this.st); this.bas_ = h("div", "manette"); return h("div", "vue pleine", this.st, this.bas_);
    },
    mode() { return !can("screen") || !this.actif ? "pave" : S.prefs.mode || "direct"; },
    outils() {
      const seg = can("screen") && can("input") && h("div", { class: "seg", role: "group", "aria-label": "Façon de commander" }, [["direct", "Toucher", "Toucher l'écran"], ["pave", "Pavé", "Pavé tactile"]].map(([k, t, dit]) => h("button", { "aria-label": dit, class: (S.prefs.mode || "direct") === k ? "on" : "", "aria-pressed": String((S.prefs.mode || "direct") === k), on: () => { pref("mode", k); this.outils(); this.aide(); } }, t)));
      const rang = h("div", "rang", seg || h("span", "plein dim petit", can("input") ? "Glisse un doigt pour bouger la souris." : "Ce téléphone peut regarder, pas toucher."), can("input") && rond("clavier", "Clavier", () => { this.clav = !this.clav; this.outils(); this.clav && this.tape.focus(); }), can("screen") && (() => { const b = rond("casque", "Écouter le PC", () => son.bascule(!son.on)); b.setAttribute("aria-pressed", String(son.on)); b.classList.toggle("on", son.on); son.vues.delete(this.sv); son.vues.add(this.sv = (v) => { b.classList.toggle("on", v); b.setAttribute("aria-pressed", String(v)); }); return b; })(), can("screen") && rond("grand", "Plein écran", () => this.immersion(true)), can("screen") && rond("reglages", "Réglages de l'image", () => this.reglages()));
      this.bas_.replaceChildren(rang); if (!can("input")) return; const k = (t, fn, label) => h("button", { on: () => { vibre(6); fn(); }, "aria-label": label }, t), touche = (n) => () => this.touche(n);
      if (this.clav) this.bas_.append(this.champ());
      const mod = (n, t) => { const b = h("button", { class: this.mods.has(n) ? "on" : "", "aria-pressed": String(this.mods.has(n)), on: () => { this.mods.has(n) ? this.mods.delete(n) : this.mods.add(n); b.classList.toggle("on", this.mods.has(n)); b.setAttribute("aria-pressed", String(this.mods.has(n))); vibre(6); } }, t); b.dataset.mod = n; return b; };
      this.bas_.append(h("div", "touches", k("Clic droit", () => this.dit(["c", "right"])), k("Entrée", touche("enter")), k("Échap", touche("esc")), k("⌫", touche("back"), "Effacer"), k("Raccourcis", () => feuille("Raccourcis", h("div", "liste", RACC.map(([t, n, m]) => h("button", { class: "item", on: async () => { await retour(); vibre(6); this.dit(["k", n, m]); } }, h("span", "t", h("b", null, t)), h("span", "dim petit", m.concat(n).map(x => ({ ctrl: "Ctrl", shift: "Maj", alt: "Alt", win: "Windows", tab: "Tab", esc: "Échap" })[x] || x.toUpperCase()).join(" + "))))))), mod("ctrl", "Ctrl"), mod("alt", "Alt"), mod("shift", "Maj"), k("Windows", touche("win")), k("Tab", touche("tab")), k("←", touche("left"), "Gauche"), k("↑", touche("up"), "Haut"), k("↓", touche("down"), "Bas"), k("→", touche("right"), "Droite"), k("Suppr", touche("del")), k("Début", touche("home")), k("Fin", touche("end")), k("Page ↑", touche("pgup")), k("Page ↓", touche("pgdn"))));
    },
    champ() {      // chaque lettre part au PC dès qu'elle est tapée ; la correction du clavier aussi
      const V = "\u200b", i = this.tape = h("input", { class: "champ", type: "text", "aria-label": "Texte à taper sur le PC", autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: "false", enterkeyhint: "enter" }); let avant = V, compo = false; const mot = h("span", { class: "mot", "aria-hidden": "true" }, "Tape ici, ça s'écrit sur le PC");
      const pose = () => { i.value = V; avant = V; mot.hidden = false; try { i.setSelectionRange(1, 1); } catch (_) {} };
      const envoie = () => {
        mot.hidden = i.value.length > 1 || (i.value && i.value !== V); const v = i.value, a = Array.from(avant), b = Array.from(v); let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++;
        const effaces = a.length - n - (!v && a.length > 1 ? 1 : 0), texte = b.slice(n).join("").replace(/\u200b/g, "");
        if (this.mods.size && !effaces && /^[a-z0-9]$/i.test(texte)) { this.touche(texte.toLowerCase()); i.value = avant; mot.hidden = avant !== V; return; }      // Ctrl + lettre : rien n'est écrit
        if (effaces) this.dit(["b", effaces]); if (texte) this.dit(["t", texte]);
        avant = v; if (!v.startsWith(V)) { if (!v) pose(); else { i.value = V + v; avant = i.value; } }
      };
      i.addEventListener("compositionstart", () => { compo = true; }); i.addEventListener("compositionend", () => { compo = false; envoie(); }); i.addEventListener("input", (e) => { if (!compo || !/^(ja|zh|ko)/.test(navigator.language)) envoie(); });
      i.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); this.touche("enter"); pose(); } else if (/^(Arrow(Left|Right|Up|Down)|Escape|Tab)$/.test(e.key)) { e.preventDefault(); this.touche({ ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down", Escape: "esc", Tab: "tab" }[e.key]); } });
      i.addEventListener("focus", () => { if (!i.value) pose(); }); return h("div", "tape", i, mot);
    },
    touche(n) { this.dit(["k", n, [...this.mods]]); if (this.mods.size) { this.mods.clear(); this.bas_.querySelectorAll("[data-mod]").forEach(b => { b.classList.remove("on"); b.setAttribute("aria-pressed", "false"); }); } },
    dit(e) {      // les gestes partent groupés, au plus 80 fois par seconde
      const d = this.q[this.q.length - 1]; if (d && d[0] === e[0] && (e[0] === "m" || e[0] === "w")) { d[1] += e[1]; d[2] += e[2]; } else if (d && d[0] === "a" && e[0] === "a") this.q[this.q.length - 1] = e; else this.q.push(e);
      if (!this.part) this.part = setTimeout(() => { this.part = 0; const q = this.q.splice(0); if (q.length) link.send({ t: "in", e: q }); }, 12);
    },
    va(x, y) { this.cur = [clamp(x, 0, 1), clamp(y, 0, 1)]; this.ici = Date.now(); this.dit(["a", +this.cur[0].toFixed(5), +this.cur[1].toFixed(5), this.mon]); this.curseur(); },

    // ---------- gestes ----------
    point(e) { const r = this.st.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; },
    sur(p) { return [(p[0] - this.tx) / (this.w * this.s), (p[1] - this.ty) / (this.h * this.s)]; },
    bas(e) {
      if (e.target.closest("button")) return; e.preventDefault(); try { this.st.setPointerCapture(e.pointerId); } catch (_) {} document.activeElement && document.activeElement !== this.tape && document.activeElement.blur && document.activeElement.blur();
      const p = this.point(e); this.doigts.set(e.pointerId, { p, d: p }); cancelAnimationFrame(this.elan); const g = this.g;
      if (this.doigts.size === 1) { this.g = { t: Date.now(), d: p, l: p, n: 1, max: 1, but: can("input") }; this.g.long = setTimeout(() => { const x = this.g; if (x && !x.bouge && x.max === 1 && x.but) { x.tenu = true; vibre(22); this.onde(x.l); } }, 430); }
      else if (g) { clearTimeout(g.long); g.max = Math.max(g.max, this.doigts.size); if (g.tire) { this.dit(["u", "left"]); g.tire = false; } const [a, b] = [...this.doigts.values()]; g.ecart = Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]); g.mil = [(a.p[0] + b.p[0]) / 2, (a.p[1] + b.p[1]) / 2]; g.z = this.z; g.pan = [this.px, this.py]; g.mil0 = g.mil; g.genre = ""; }
    },
    bouge(e) {
      const f = this.doigts.get(e.pointerId), g = this.g; if (!f || !g) return; const p = this.point(e), dx = p[0] - f.p[0], dy = p[1] - f.p[1]; f.p = p;
      if (this.doigts.size >= 2) {
        const [a, b] = [...this.doigts.values()], ec = Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]), mil = [(a.p[0] + b.p[0]) / 2, (a.p[1] + b.p[1]) / 2];
        if (!g.genre) { if (Math.abs(ec - g.ecart) > 14) g.genre = "zoom"; else if (Math.hypot(mil[0] - g.mil0[0], mil[1] - g.mil0[1]) > 10) g.genre = this.mode() === "direct" && this.z > 1 ? "zoom" : "molette"; if (!g.genre) return; g.bouge = true; g.mil = mil; }
        if (g.genre === "zoom" && this.actif) { const z = clamp(g.z * ec / g.ecart, 1, 6), k = z / g.z, c = [this.st.clientWidth / 2, this.st.clientHeight / 2]; this.z = z; this.px = mil[0] - c[0] - (g.mil0[0] - c[0] - g.pan[0]) * k; this.py = mil[1] - c[1] - (g.mil0[1] - c[1] - g.pan[1]) * k; this.place(); this.demande(); }
        else if (g.genre === "molette" && g.but) { this.molette(mil[0] - g.mil[0], mil[1] - g.mil[1]); g.mil = mil; } return;
      }
      if (g.max > 1) return; if (!g.bouge && Math.hypot(p[0] - g.d[0], p[1] - g.d[1]) < 8) return; const debut = !g.bouge; g.bouge = true; clearTimeout(g.long); g.l = p;
      if (!g.but) { if (this.z > 1) { this.px += dx; this.py += dy; this.place(); } return; }
      if (this.mode() === "direct") {
        if (g.tenu) { if (debut) { this.va(...this.sur(g.d)); this.dit(["d", "left"]); g.tire = true; } return this.va(...this.sur(p)); }
        if (debut) this.va(...this.sur(g.d)); this.molette(dx, dy); g.v = [dx, dy, Date.now()]; return;
      }
      if (debut && g.tenu) { this.dit(["d", "left"]); g.tire = true; }
      const v = Math.hypot(dx, dy), k = (S.prefs.vit || 1) * (1.15 + Math.min(1.9, v / 9)); if (this.actif) { const s = this.s0 * Math.max(1, this.z * .7); this.va(this.cur[0] + dx * k / (this.w * s), this.cur[1] + dy * k / (this.h * s)); this.suis(); } else this.dit(["m", Math.round(dx * k * 1.6), Math.round(dy * k * 1.6)]);
    },
    haut(e) {
      const f = this.doigts.get(e.pointerId), g = this.g; if (!f) return; this.doigts.delete(e.pointerId); if (!g || this.doigts.size) return; clearTimeout(g.long); this.g = null; const court = Date.now() - g.t < 420;
      if (g.tire) return this.dit(["u", "left"]); if (!g.but || e.type === "pointercancel") return; const direct = this.mode() === "direct";
      if (g.bouge) { if (direct && g.max === 1 && g.v && Date.now() - g.v[2] < 60) this.lance(g.v); return; }
      if (g.max === 2 && court) { vibre(); return this.dit(["c", "right"]); } if (g.max > 1) return;
      const d = this.dernier, double = d && Date.now() - d.t < 380 && Math.hypot(d.p[0] - g.d[0], d.p[1] - g.d[1]) < 30, p = double ? d.p : g.d; if (direct) { const [x, y] = this.sur(p); if (x < 0 || y < 0 || x > 1 || y > 1) return; this.va(x, y); }
      this.dit(["c", g.tenu ? "right" : "left"]); if (!g.tenu) { this.onde(direct ? p : null); vibre(6); } this.dernier = double || g.tenu ? null : { t: Date.now(), p };
    },
    molette(dx, dy) { const k = 1.25 / Math.max(.2, this.actif ? this.s : .6); this.dit(["w", Math.round(dy * k), Math.round(-dx * k)]); },
    lance(v) { let [x, y] = v; const tour = () => { x *= .93; y *= .93; if (Math.hypot(x, y) < .6) return; this.molette(x, y); this.elan = requestAnimationFrame(tour); }; if (Math.hypot(x, y) > 3) tour(); },
    onde(p) { if (!p) return; const o = h("i", { class: "onde", style: `left:${p[0]}px;top:${p[1]}px` }); this.st.append(o); setTimeout(() => o.remove(), 360); },

    // ---------- image ----------
    place() {
      const cw = this.st.clientWidth, ch = this.st.clientHeight; if (!cw || !ch) return; this.s0 = Math.min(cw / this.w, ch / this.h); this.s = this.s0 * this.z; const W = this.w * this.s, H = this.h * this.s, mx = Math.max(0, (W - cw) / 2), my = Math.max(0, (H - ch) / 2);
      this.px = clamp(this.px, -mx, mx); this.py = clamp(this.py, -my, my); this.tx = (cw - W) / 2 + this.px; this.ty = (ch - H) / 2 + this.py; this.toile.style.transform = `translate(${this.tx}px,${this.ty}px) scale(${this.s})`; this.curseur();
    },
    curseur() { const [x, y] = this.cur, ok = this.actif && x >= 0 && y >= 0 && x <= 1 && y <= 1; this.fl.style.display = ok ? "" : "none"; if (ok) this.fl.style.transform = `translate(${this.tx + x * this.w * this.s}px,${this.ty + y * this.h * this.s}px)`; },
    suis() { if (this.z <= 1) return; const cw = this.st.clientWidth, ch = this.st.clientHeight, x = this.tx + this.cur[0] * this.w * this.s, y = this.ty + this.cur[1] * this.h * this.s, m = 70; if (x < m) this.px += m - x; if (x > cw - m) this.px -= x - cw + m; if (y < m) this.py += m - y; if (y > ch - m) this.py -= y - ch + m; this.place(); },
    demande() {      // juste assez de détails pour cet écran et ce zoom
      clearTimeout(this.dt); this.dt = setTimeout(() => { if (!this.montre || !can("screen") || !S.ok) return; const q = S.prefs.image || "auto", dpr = Math.min(3, devicePixelRatio || 1); let w = (this.actif ? this.w * this.s0 : this.st.clientWidth) * dpr * Math.min(this.z, 3); w = q === "leger" ? Math.min(w, 960) : q === "net" ? Math.max(w, 1600) : Math.min(w, 1920);
        w = Math.max(480, Math.ceil(w / 160) * 160); const v = JSON.stringify([w, q, this.mon]); if (v === this.vu_) return; this.vu_ = v; link.send({ t: "screen", on: true, w, q: q === "leger" ? 38 : q === "net" ? 76 : 58, mon: this.mon }); }, 180);
    },
    async image(p) {
      const v = new DataView(p.buffer, p.byteOffset + 1, 8), n = v.getUint32(0, true), w = v.getUint16(4, true), H = v.getUint16(6, true);
      try {
        const b = await createImageBitmap(new Blob([p.subarray(9)], { type: "image/jpeg" })); if (this.cv.width !== w || this.cv.height !== H) { this.cv.width = w; this.cv.height = H; this.w = w; this.h = H; this.place(); }
        this.ctx.drawImage(b, 0, 0); b.close && b.close(); if (!this.actif) { this.actif = true; this.place(); this.outils(); this.aide(); } if (!this.info.hidden) this.info.hidden = true;
      } finally { link.send({ t: "ack", n }); }
    },
    message(m) {
      if (m.t === "cur") { if (Date.now() - (this.ici || 0) > 250) { this.cur = [m.x, m.y]; this.curseur(); } return; }
      if (m.error) { this.actif = false; this.vu_ = ""; return this.dis("Écran coupé", m.error, S.stopped || !S.ok ? null : () => { this.vu_ = ""; this.demande(); }); }
      if (m.state === "locked") { this.actif = false; this.dis("PC verrouillé", "Déverrouille-le sur place : le mot de passe ne se tape jamais depuis le téléphone."); } else if (m.state === "masked") toast("Une fenêtre sensible est ouverte : elle est cachée, et le téléphone ne touche plus à rien."); else if (m.state === "") this.info.hidden = true;
    },
    dis(titre, texte, encore) { this.info.replaceChildren(h("h2", null, titre), h("p", null, texte), encore ? btn("Réessayer", encore) : ""); this.info.hidden = false; this.curseur(); },
    aide() { if (!this.actif || !can("input")) return; const m = this.mode(); if ((S.prefs.aide || {})[m]) return; pref("aide", { ...(S.prefs.aide || {}), [m]: 1 }); toast(m === "direct" ? "Touche pour cliquer. Reste appuyé pour un clic droit, ou pour déplacer. Deux doigts pour zoomer." : "Un doigt déplace la souris, un appui clique, deux doigts font défiler."); },
    async reglages() {
      let mons = []; try { mons = (await get("/tel/screens")).items; } catch (_) {} const q = S.prefs.image || "auto", b = [];
      if (mons.length > 1) b.push(h("div", { class: "seg", role: "group", "aria-label": "Écran" }, mons.map(m => h("button", { class: m.id === this.mon ? "on" : "", on: async () => { this.mon = m.id; this.z = 1; this.vu_ = ""; await retour(); this.demande(); } }, `Écran ${m.id + 1}`))));
      b.push(h("div", { class: "seg", role: "group", "aria-label": "Qualité de l'image" }, [["leger", "Fluide"], ["auto", "Équilibrée"], ["net", "Nette"]].map(([k, t]) => h("button", { class: q === k ? "on" : "", on: async () => { pref("image", k); this.vu_ = ""; await retour(); this.demande(); } }, t))));
      if (can("input")) { const v = h("input", { type: "range", min: "50", max: "250", value: String((S.prefs.vit || 1) * 100), "aria-label": "Vitesse du pavé tactile" }); const p = () => v.style.setProperty("--v", (v.value - 50) / 2 + "%"); p(); v.addEventListener("input", () => { p(); pref("vit", v.value / 100); }); b.push(h("label", null, h("span", "petit dim", "Vitesse du pavé tactile"), h("div", "ligne", v))); }
      feuille("Image et souris", ...b);
    },
    immersion(on) {
      if (on === document.body.classList.contains("immersion")) return; const d = document.documentElement; if (on) { document.body.classList.add("immersion"); empile(() => { document.body.classList.remove("immersion", "tapote"); if (this.clav) { this.clav = false; this.outils(); } if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); this.place(); }); d.requestFullscreen && d.requestFullscreen().catch(() => {}); } else retour(); setTimeout(() => this.place(), 60);
    },
    tourne() { if (S.tab === "ecran" && this.actif && !document.querySelector(".feuille, .page")) this.immersion(innerWidth > innerHeight && innerHeight < 520); },      // téléphone couché : l'écran du PC prend toute la place
    refresh() { if (S.stopped) this.message({ error: "Actions bloquées. Réactive-les sur le PC, page Téléphone." }); else if (this.montre) { this.vu_ = ""; this.demande(); } },
    show() { this.montre = true; this.vu_ = ""; this.actif = false; entete(can("screen") ? "Écran" : "Souris", S.pc); this.outils(); if (!can("screen")) this.dis("Pavé tactile", "Un doigt déplace la souris, un appui clique, deux doigts font défiler."); else if (S.stopped) this.refresh(); else { this.dis("Connexion à l'écran", "La première image arrive."); this.demande(); } requestAnimationFrame(() => this.place()); },
    hide() { this.montre = false; this.actif = false; link.send({ t: "screen", on: false }); this.clav = false; document.body.classList.remove("immersion", "tapote"); },
  };
  pages.ecran = ecran;

  // ---------------------------------------------------------------- plus : tâches, fichiers, presse-papiers, IA, réglages
  const pousse = (ic, t, d, fn, cls) => { const b = item(ic, t, d, fn, cls); b.append(ico("suite")); return b; };
  const bascule = (ic, t, d, on, fn) => { const b = h("button", { class: "item", role: "switch", "aria-checked": String(!!on), on: async () => { const v = b.getAttribute("aria-checked") !== "true"; b.setAttribute("aria-checked", String(v)); vibre(6); try { if (await fn(v) === false) throw 0; } catch (e) { b.setAttribute("aria-checked", String(!v)); e && oops(e); } } }, ico(ic), h("span", "t", h("b", null, t), d && h("small", null, d)), h("i", "inter")); return b; };
  pages.plus = {
    build() { return this.v = h("main", "vue"); },
    show() {
      entete("Plus", S.pc);
      this.v.replaceChildren(h("div", "bloc", h("div", "liste", pousse("jour", "Ma journée", "Météo, rappels, routines", journee), pousse("tache", "Tâches de l'IA", "Confier un travail long, suivre où il en est", () => taches.ouvre()))),
        h("div", "bloc", h("div", "liste", can("files") && pousse("fichier", "Fichiers", "Envoyer au PC, récupérer ce que l'IA a fait", fichiers), can("input") && pousse("presse", "Presse-papiers", "Copier ici, coller sur le PC, et l'inverse", presse), can("remote") && pousse("bulle", "Faire parler le PC", "L'IA dit ta phrase à voix haute là-bas", parler), pousse("puce", "État de l'IA", "Modèle, mémoire, personnage", etatIA))),
        h("div", "bloc", h("div", "liste", pousse("reglages", "Réglages", "Nom du téléphone, voix, vibrations, thème", reglages), !HOME && pousse("ajout", "Ajouter à l'écran d'accueil", "NoctysAI s'ouvre comme une application", installer))),
        can("remote") ? "" : h("p", "dim petit", "Pour commander le PC depuis ce téléphone, donne-lui des droits sur le PC, page Téléphone."), h("p", "dim petit", "NoctysAI " + (S.version || "") + ". Créé avec Claude, prompté par imnoctys."));
    },
    refresh() { this.show(); },
  };

  function journee() {
    ouvre("Ma journée", (o) => o.cherche(async () => {
      const d = await get("/today", 45000), l = (items, vid) => items.length ? h("div", "liste", items) : h("p", "dim", vid), w = d.weather;
      const q = h("input", { class: "champ", placeholder: "Appeler Léa à 18 h", "aria-label": "Nouveau rappel" });
      const f = h("form", { class: "ligne", onsubmit: async (e) => { e.preventDefault(); const t = q.value.trim(); if (!t) return; try { const r = await post("/today/capture", { text: /rappel/i.test(t) ? t : "Rappelle-moi " + t }); if (r.kind === "reminder") { toast("Rappel noté"); await retour(); journee(); } else { await retour(); va("chat"); chat.zone.value = t; chat.envoyer(); } } catch (x) { oops(x); } } }, h("div", "plein", q), h("button", { class: "btn fort", type: "submit" }, "Noter"));
      o.vue.replaceChildren(h("div", "bloc", f), w && (w.summary || w.text || w.temp != null) ? h("section", "bloc", h("h2", null, "Météo" + (d.city ? " à " + d.city : "")), h("p", null, w.summary || w.text || w.temp + " °C")) : "",
        h("section", "bloc", h("h2", null, "Rappels"), l((d.reminders || []).map(r => h("div", "item", ico("tache"), h("span", "t", h("b", null, r.text || r.title), h("small", null, r.at ? quand(new Date(r.at).getTime()) + (r.at.slice(0, 10) > new Date().toLocaleDateString("sv") ? ", demain" : "") : "")), rond("x", "Supprimer ce rappel", async (e) => { const b = e.currentTarget; try { await api("DELETE", "/reminders/" + r.id); b.closest(".item").remove(); } catch (x) { oops(x); } }))), "Aucun rappel pour l'instant.")),
        (d.routines || []).length ? h("section", "bloc", h("h2", null, "Routines"), l(d.routines.map(r => h("div", "item", ico("refaire"), h("span", "t", h("b", null, r.name || r.title), h("small", null, r.next_run ? "Prochaine : " + quand(r.next_run) : "")))))) : "",
        (d.news || []).length ? h("section", "bloc", h("h2", null, "Nouvelles de l'IA"), l(d.news.map(n => h("div", "item", h("span", "t", h("b", null, n.title || n.text), n.title && n.text && h("small", null, n.text)))))) : "");
    }));
  }

  const taches = {
    o: null, ETAT: { running: "En cours", scheduled: "Prévue", done: "Terminée", stopped: "Arrêtée", error: "Erreur", timeout: "Limite de temps atteinte", interrupted_by_restart: "Interrompue par un redémarrage" },
    event(ev) { const p = typeof ev.payload === "string" ? ev.payload : ""; if (ev.event === "done") { vibre([20, 60, 20]); toast("Tâche terminée. " + p.slice(0, 120)); } else if (ev.event === "error") toast("Tâche en erreur. " + p.slice(0, 120), true); if (this.o && this.o.vivant) this.lit().catch(() => {}); },
    ouvre() {
      ouvre("Tâches de l'IA", (o) => {
        this.o = o; const t = h("textarea", { class: "champ", rows: "3", placeholder: "Compare trois écrans 27 pouces à moins de 300 € et écris-moi un résumé", "aria-label": "Objectif de la tâche" });
        const f = h("form", { class: "bloc", style: "display:grid;gap:10px", onsubmit: async (e) => { e.preventDefault(); const g = t.value.trim(); if (!g) return t.focus(); try { await post("/tasks/start", { goal: g }); t.value = ""; toast("C'est parti. Tu peux fermer cette page, elle continue."); this.lit(); } catch (x) { oops(x); } } }, h("h2", null, "Confier un travail long"), t, h("button", { class: "btn fort large", type: "submit" }, "Lancer la tâche"));
        this.l = h("section", "bloc"); o.cherche(async () => { await this.lit(); o.vue.replaceChildren(f, this.l); }); o.toutes(4000, () => this.lit());
      });
    },
    async lit() {
      const d = await get("/tel/ia"), sig = JSON.stringify(d.tasks); if (sig === this.sig && this.l.childElementCount) return; this.sig = sig;
      this.l.replaceChildren(h("h2", null, "Tes tâches"), d.tasks.length ? h("div", "liste", d.tasks.map(x => h("div", "item", h("div", "t", h("b", null, x.goal), h("small", null, (this.ETAT[x.status] || x.status) + (x.plan ? `, étape ${x.plan[0]} sur ${x.plan[1]}` : "") + (x.at ? ", " + quand(x.at) : "") + (x.last ? ". " + x.last : "")), x.plan && x.status === "running" ? h("div", { class: "barre", style: "margin-top:8px" }, h("i", { style: `width:${Math.round(100 * x.plan[0] / x.plan[1])}%` })) : null),
        x.status === "running" ? btn("Arrêter", async () => { if (await act(`/tasks/${x.id}/stop`, {}, "Tâche arrêtée")) setTimeout(() => this.lit(), 400); }) : /stopped|interrupted|error|timeout/.test(x.status) ? btn("Reprendre", async () => { if (await act(`/tasks/${x.id}/resume`, {}, "Reprise")) setTimeout(() => this.lit(), 400); }) : null))) : h("p", "dim", "Aucune pour l'instant."));
    },
  };

  function fichiers() {
    ouvre("Fichiers", (o) => {
      const suivi = h("div"), envoie = async (list) => {
        for (const f of list) { const b = h("i", { style: "width:0" }), l = h("div", "item", h("div", "t", h("b", null, f.name), h("small", null, taille(f.size)), h("div", { class: "barre", style: "margin-top:8px" }, b))); if (!suivi.firstChild) suivi.append(h("div", "liste")); suivi.firstChild.append(l);
          try { const n = await envoyer(f, "", (x) => { b.style.width = Math.round(x * 100) + "%"; }); l.replaceChildren(ico("tache"), h("span", "t", h("b", null, n), h("small", null, "Reçu sur le PC, dossier Téléchargements, Téléphone"))); vibre(); } catch (e) { l.replaceChildren(ico("x"), h("span", "t", h("b", null, f.name), h("small", null, e.message))); } }
      };
      const prend = (accept) => { const i = h("input", { type: "file", multiple: true, accept, hidden: true }); i.addEventListener("change", () => { envoie([...i.files]); i.remove(); }); document.body.append(i); i.click(); };
      const prendre = async (x, ou, ligne) => {
        if (x.size > 600 * 1048576) return toast("Trop gros pour le navigateur du téléphone (600 Mo au plus).", true); const s = $("small", ligne), avant = s.textContent; s.textContent = "Réception…";
        try { const b = await get(`/tel/file?in=${ou}&path=${encodeURIComponent(x.path)}`, 60000, (g, t) => { s.textContent = "Réception " + Math.round(100 * g / Math.max(1, t)) + " %"; }), u = URL.createObjectURL(b); s.textContent = avant; if (/^image\//.test(b.type)) return voir(u); const a = h("a", { href: u, download: x.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); } catch (e) { s.textContent = avant; oops(e); }
      };
      const liste = (items, ou, vid) => items.length ? h("div", "liste", items.map(x => { const b = item(/\.(png|jpe?g|gif|webp)$/i.test(x.name) ? "photo" : "fichier", x.name, taille(x.size) + ", " + quand(x.t), () => prendre(x, ou, b)); return b; })) : h("p", "dim", vid);
      o.cherche(async () => { const d = await get("/tel/files", 45000); o.vue.replaceChildren(h("section", "bloc", h("h2", null, "Envoyer au PC"), h("div", "ligne", btn("Galerie", () => prend("image/*,video/*"), "plein", "photo"), btn("Fichiers", () => prend(""), "plein", "fichier")), h("div", { style: "margin-top:12px" }, suivi)), h("section", "bloc", h("h2", null, "Faits par l'IA"), liste(d.ia, "ia", "Rien pour l'instant : demande-lui un document ou une image.")), d.recus.length ? h("section", "bloc", h("h2", null, "Déjà envoyés au PC"), liste(d.recus, "recus", "")) : ""); });
    });
  }
  function presse() {
    ouvre("Presse-papiers", (o) => o.cherche(async () => {
      const lit = async () => { try { p.value = (await get("/tel/clip")).text; } catch (e) { p.value = ""; oops(e); } }, p = h("textarea", { class: "champ", rows: "5", readonly: true, "aria-label": "Presse-papiers du PC", placeholder: "Rien à lire dans le presse-papiers du PC" }), m = h("textarea", { class: "champ", rows: "5", "aria-label": "Texte à envoyer", placeholder: "Colle ou écris ici" }); await lit();
      o.vue.replaceChildren(h("section", { class: "bloc", style: "display:grid;gap:10px" }, h("h2", null, "Sur le PC"), p, h("div", "ligne", btn("Relire", lit, "plein"), btn("Copier ici", async () => p.value ? toast(await copier(p.value) ? "Copié sur ce téléphone" : "Sélectionne le texte pour le copier") : toast("Rien à copier"), "plein fort"))),
        h("section", { class: "bloc", style: "display:grid;gap:10px" }, h("h2", null, "Envoyer au PC"), m, btn("Mettre dans le presse-papiers du PC", async () => { if (!m.value) return m.focus(); if (await act("/tel/clip", { text: m.value }, "Prêt à coller sur le PC (Ctrl + V)")) { p.value = m.value; m.value = ""; } }, "fort large")), h("p", "dim petit", "Un mot de passe copié depuis un gestionnaire de mots de passe n'est jamais envoyé ici."));
    }));
  }
  function parler() {
    ouvre("Faire parler le PC", (o) => {
      const t = h("textarea", { class: "champ", rows: "3", "aria-label": "Phrase à dire", placeholder: "Le repas est prêt, viens manger !" }), dit = async (x) => { if (x && await act("/tel/say", { text: x }, "Le PC le dit")) { const l = [x, ...(S.prefs.dits || []).filter(y => y !== x)].slice(0, 6); pref("dits", l); t.value = ""; montre(); } }, l = h("section", "bloc"), montre = () => { const d = S.prefs.dits || []; l.replaceChildren(...(d.length ? [h("h2", null, "Déjà dites"), h("div", "liste", d.map(x => item("bulle", x, null, () => dit(x))))] : [])); };
      o.vue.append(h("section", { class: "bloc", style: "display:grid;gap:10px" }, t, btn("Dire sur le PC", () => t.value.trim() ? dit(t.value.trim()) : t.focus(), "fort large"), h("p", "dim petit", "Avec la voix choisie pour ton IA. NoctysAI doit être ouverte sur le PC.")), l); montre();
    });
  }
  function etatIA() {
    ouvre("État de l'IA", (o) => {
      const jauge = (t, v, d) => h("div", { style: "display:grid;gap:7px" }, h("div", "ligne", h("b", "plein", t), h("span", "dim petit", d)), h("div", "barre", h("i", { style: `width:${clamp(v || 0, 0, 100)}%` }))), go = (m) => (m / 1024).toFixed(1).replace(".", ",") + " Go";
      const lit = async () => {
        const d = await get("/tel/ia"), g = d.gpu, prete = d.ollama ? d.loaded.length ? "Prête, modèle chargé" : "Prête, le modèle se charge à la première question" : d.online_mode && d.online_mode !== "non" ? "Moteur du PC arrêté, réponses en ligne" : "Moteur du PC arrêté";
        o.vue.replaceChildren(h("section", "bloc", h("div", "carte", h("h2", null, prete), h("p", "dim", d.loaded[0] || d.model))),
          h("section", "bloc", h("div", { class: "carte", style: "display:grid;gap:18px" }, g && g.total ? jauge("Carte graphique", 100 * g.used / g.total, `${go(g.used)} sur ${go(g.total)}`) : null, d.ram && d.ram.percent != null ? jauge("Mémoire", d.ram.percent, `${d.ram.used} sur ${d.ram.total}`) : null, d.cpu != null ? jauge("Processeur", d.cpu, Math.round(d.cpu) + " %") : null, g && g.temp ? h("p", "dim petit", `${g.name}, ${Math.round(g.temp)} °C`) : null)),
          can("remote") ? h("section", "bloc", h("div", "liste", bascule("perso", "Personnage sur le bureau", "Il se promène sur l'écran du PC", d.desk, async (v) => { await post("/tel/desk", { on: v }, 60000); }), d.loaded.length ? item("puce", "Libérer la carte graphique", "Pour jouer : le modèle se rechargera à la prochaine question", async () => { const r = await act("/system/unload", {}); if (r) { toast(r.result); lit(); } }) : null)) : "");
      };
      o.cherche(lit); o.toutes(5000, lit);
    });
  }
  function theme() { const v = S.prefs.ton || "auto", clair = v === "clair" || v === "auto" && matchMedia("(prefers-color-scheme: light)").matches; document.documentElement.dataset.ton = clair ? "clair" : "sombre"; }
  function reglages() {
    ouvre("Réglages", (o) => {
      const n = h("input", { class: "champ", maxlength: "40", "aria-label": "Nom de ce téléphone" }); n.value = S.me.name; n.addEventListener("change", async () => { try { const r = await post("/tel/me", { name: n.value }); S.me.name = n.value = r.name; save("noctys", S.me); toast("Nom enregistré"); } catch (e) { oops(e); } });
      const seg = h("div", { class: "seg", role: "group", "aria-label": "Thème" }), tons = () => seg.replaceChildren(...[["auto", "Automatique"], ["clair", "Clair"], ["sombre", "Sombre"]].map(([k, t]) => h("button", { class: (S.prefs.ton || "auto") === k ? "on" : "", "aria-pressed": String((S.prefs.ton || "auto") === k), on: () => { pref("ton", k); theme(); tons(); } }, t))); tons();
      o.vue.append(h("section", { class: "bloc", style: "display:grid;gap:8px" }, h("h2", null, "Nom de ce téléphone"), n), h("section", "bloc", h("h2", null, "Thème"), seg), h("section", "bloc", h("div", "liste", bascule("lire", "Lire les réponses à voix haute", "Avec la voix choisie sur le PC", S.prefs.lire, (v) => { pref("lire", v); v && voix.reveille(); }), navigator.vibrate ? bascule("clavier", "Vibrations", null, S.prefs.vibre !== false, (v) => { pref("vibre", v); }) : null)),
        h("section", "bloc", h("h2", null, "Droits de ce téléphone"), h("p", "dim", [["remote", "télécommande"], ["screen", "voir l'écran"], ["input", "souris et clavier"], ["files", "fichiers"]].filter(x => can(x[0])).map(x => x[1]).join(", ").replace(/^./, c => c.toUpperCase()) || "Discuter seulement"), h("p", "dim petit", "Ils se changent sur le PC, page Téléphone.")),
        h("div", "liste", item("x", "Dissocier ce téléphone", "Il faudra un nouveau code pour revenir", async () => { if (await confirme("Dissocier ce téléphone ?", "Il ne pourra plus parler à ton PC tant que tu ne l'auras pas relié de nouveau.", "Dissocier", true)) { try { await post("/tel/bye"); } catch (_) {} link.close(); save("noctys", null); S.me = { name: S.me.name }; accueil("Téléphone dissocié."); } }, "rouge")));
    });
  }
  async function installer() {
    if (!IOS) return feuille("Ajouter à l'écran d'accueil", h("p", "dim", "Dans le menu de ton navigateur (les trois points), choisis « Ajouter à l'écran d'accueil ». L'icône ouvrira directement NoctysAI, sans nouveau code."), btn("Compris", () => retour(), "fort large"));
    try {      // iPhone : l'icône a sa propre mémoire. On lui passe un code à usage unique ; ce navigateur, lui, sera dissocié.
      const r = await post("/tel/install"); S.parti = true; history.replaceState(history.state, "", "/m#" + r.secret);
      const f = feuille("Ajouter à l'écran d'accueil", h("ol", { style: "margin:0;padding-left:22px;display:grid;gap:8px" }, h("li", null, "Dans Safari, touche le bouton Partager (le carré avec une flèche)."), h("li", null, "Choisis « Sur l'écran d'accueil », puis Ajouter."), h("li", null, "Ouvre l'icône NoctysAI et touche « Relier ce téléphone ».")), h("p", "dim petit", `À faire dans les 10 minutes. Si l'icône demande un code : ${r.code.slice(0, 3)} ${r.code.slice(3)}. L'accès passera alors dans l'icône, et cette page Safari sera déconnectée.`), btn("Fermer", () => retour(), "large"));
      const c = pile[pile.length - 1]; pile[pile.length - 1] = () => { c(); setTimeout(() => history.replaceState(history.state, "", "/m"), 0); }; void f;
    } catch (e) { oops(e); }
  }

  // ---------------------------------------------------------------- départ
  const vv = window.visualViewport;
  function clavier() { if (!vv) return; const kb = Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)), a = document.activeElement, ecrit = a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !/range|file/.test(a.type), ouvert = ecrit && (kb > 120 || innerHeight < (clavier.max || 0) * .78); if (!ecrit) clavier.max = innerHeight; document.documentElement.style.setProperty("--kb", (kb > 120 ? kb : 0) + "px"); document.body.classList.toggle("clavier", !!ouvert); if (kb) scrollTo(0, 0); chat.fil && chat.colle && chat.bas(); }
  clavier.max = innerHeight; if (vv) { vv.addEventListener("resize", clavier); vv.addEventListener("scroll", clavier); } addEventListener("focusin", () => setTimeout(clavier, 60)); addEventListener("focusout", () => setTimeout(clavier, 60)); matchMedia("(orientation: landscape)").addEventListener("change", () => { clavier.max = 0; setTimeout(() => { clavier(); ecran.st && ecran.tourne(); }, 350); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) { if (S.tab === "ecran" && page.now) link.send({ t: "screen", on: false }); } else if (S.me && S.me.key) { link.check().then(() => { if (S.tab === "ecran" && page.now === ecran && S.ok) { ecran.vu_ = ""; ecran.demande(); } }); } });
  addEventListener("online", () => { if (S.me && S.me.key) link.check(); }); matchMedia("(prefers-color-scheme: light)").addEventListener("change", theme); theme();
  if (!IOS) document.head.append(h("link", { rel: "manifest", href: "/static/m.webmanifest" }));      // sur iPhone, l'icône doit garder l'adresse de la page
  window.Noctys = { link, S, chat, ecran, va, pages };
  if (!T) root.replaceChildren(vide("Page incomplète", "Recharge la page."));
  else if (S.me && S.me.key && !(HOME && location.hash.length > 20 && !S.me.key)) { S.rights = S.me.rights || {}; S.tab = S.prefs.tab || "chat"; if (S.tab === "ecran") S.tab = "chat"; if (location.hash) history.replaceState(null, "", "/m"); bati(); link.open(); }
  else accueil();
})();
