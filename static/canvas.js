// ===================================================================================
// Canvas : le code HTML/SVG d'une réponse s'exécute en direct dans un panneau à droite.
// - Aperçu isolé (iframe « sandbox » sans accès à l'app ni à tes fichiers), console des erreurs
// - Code modifiable : l'aperçu se met à jour pendant que tu tapes
// - Bureau / tablette / mobile, recharger, ouvrir dans une fenêtre, télécharger, plein écran
// ===================================================================================
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  const get = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (_) { return d; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
  const getJ = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (_) { return d; } };
  const setJ = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { toast("Plus de place pour garder ce canvas.", "error"); } };

  // Petit script injecté : renvoie les erreurs et console.log de la page vers le Canvas
  const BRIDGE = `<script>(function(){["localStorage","sessionStorage"].forEach(function(n){try{window[n].length}catch(e){var m={};
    try{Object.defineProperty(window,n,{configurable:true,value:{getItem:function(k){return k in m?m[k]:null},setItem:function(k,v){m[k]=String(v)},
    removeItem:function(k){delete m[k]},clear:function(){m={}},key:function(i){return Object.keys(m)[i]||null},get length(){return Object.keys(m).length}}})}catch(_){}}});
    function s(k,a){try{parent.postMessage({__canvas:1,k:k,m:[].map.call(a,function(x){
    try{return typeof x==="object"?JSON.stringify(x):String(x)}catch(e){return String(x)}}).join(" ")},"*")}catch(e){}}
    ["log","info","warn","error"].forEach(function(k){var o=console[k];console[k]=function(){s(k,arguments);o.apply(console,arguments)}});
    addEventListener("error",function(e){s("error",[e.message+(e.lineno?" (ligne "+e.lineno+")":"")])});
    addEventListener("unhandledrejection",function(e){s("error",[String(e.reason)])});})();<\/script>`;

  function buildDoc(code, lang, extra) {
    lang = (lang || "html").toLowerCase();
    let html = code;
    if (lang === "svg" || /^\s*<svg[\s>]/i.test(code)) {
      html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;display:grid;place-items:center;background:#fff}svg{max-width:100%;max-height:100vh}</style></head><body>${code}</body></html>`;
    } else if (!/<html[\s>]/i.test(code) && !/<body[\s>]/i.test(code)) {
      html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${code}</body></html>`;
    }
    // CSS et JS donnés à part dans la même réponse : on les branche s'ils ne sont pas déjà liés
    const css = (extra && extra.css || []).filter(Boolean);
    const js = (extra && extra.js || []).filter(Boolean);
    if (css.length && !/<link[^>]+stylesheet/i.test(html)) {
      const tag = `<style>\n${css.join("\n")}\n</style>`;
      html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, tag + "</head>") : tag + html;
    }
    if (js.length && !/<script[^>]+src=["'](?!https?:)/i.test(html)) {
      const tag = `<script>\n${js.join("\n;\n")}\n<\/script>`;
      html = /<\/body>/i.test(html) ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, tag + "</body>") : html + tag;
    }
    // Le pont console en tout premier
    html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + BRIDGE) : BRIDGE + html;
    return html;
  }

  let panel = null, state = { code: "", lang: "html", extra: null, device: get("canvasDevice", "desktop"), view: "preview" };
  let timer = null;

  function ensure() {
    if (panel && panel.isConnected) return panel;
    panel = el("aside", "canvas-panel");
    panel.setAttribute("aria-label", "Canvas : aperçu du code");
    panel.style.width = get("canvasWidth", "") || "";
    panel.innerHTML = `
      <div class="cv-resize" title="Glisse pour redimensionner"></div>
      <header class="cv-head">
        <strong class="cv-title">Canvas</strong>
        <div class="cv-seg cv-views" role="tablist">
          <button type="button" data-view="preview" class="on">Aperçu</button>
          <button type="button" data-view="code">Code</button>
          <button type="button" data-view="split">Les deux</button>
        </div>
        <div class="cv-seg cv-devices" title="Taille d'écran">
          <button type="button" data-dev="desktop" title="Bureau">▭</button>
          <button type="button" data-dev="tablet" title="Tablette (820 px)">▯</button>
          <button type="button" data-dev="mobile" title="Mobile (390 px)">▮</button>
        </div>
        <span class="cv-spacer"></span>
        <button type="button" class="cv-ic" data-a="reload" title="Recharger">⟳</button>
        <button type="button" class="cv-ic" data-a="window" title="Ouvrir dans une nouvelle fenêtre">⧉</button>
        <button type="button" class="cv-ic" data-a="dl" title="Télécharger en .html">⤓</button>
        <button type="button" class="cv-ic" data-a="full" title="Plein écran">⤢</button>
        <button type="button" class="cv-ic cv-close" data-a="close" title="Fermer (Échap)">×</button>
      </header>
      <div class="cv-body">
        <div class="cv-code"><textarea spellcheck="false" aria-label="Code modifiable"></textarea></div>
        <div class="cv-stage"><div class="cv-frame-wrap"><iframe class="cv-frame" title="Aperçu" sandbox="allow-scripts allow-modals allow-forms allow-popups allow-pointer-lock"></iframe></div></div>
      </div>
      <form class="cv-ask"><input type="text" placeholder="Demande une modification à l'IA (ex. « ajoute un mode sombre », « rends-le jouable au clavier »)" aria-label="Modification demandée à l'IA">
        <button type="submit">Modifier</button>
        <div class="cv-saved-wrap"><button type="button" class="btn-secondary cv-save" title="Garder ce canvas dans « Mes canvas »">★ Garder</button>
        <button type="button" class="btn-secondary cv-mine" title="Rouvrir un canvas gardé">Mes canvas</button></div></form>
      <footer class="cv-console" hidden><div class="cv-console-head"><span>Console</span><button type="button" data-a="clear">Vider</button></div><ol></ol></footer>`;
    document.body.appendChild(panel);
    panel.querySelectorAll(".cv-views button").forEach(b => b.addEventListener("click", () => setView(b.dataset.view)));
    panel.querySelectorAll(".cv-devices button").forEach(b => b.addEventListener("click", () => setDevice(b.dataset.dev)));
    panel.querySelectorAll("[data-a]").forEach(b => b.addEventListener("click", () => action(b.dataset.a)));
    const ta = panel.querySelector("textarea");
    ta.addEventListener("input", () => { state.code = ta.value; clearTimeout(timer); timer = setTimeout(render, 450); });
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Tab") { e.preventDefault(); const s = ta.selectionStart; ta.setRangeText("  ", s, ta.selectionEnd, "end"); ta.dispatchEvent(new Event("input")); }
    });
    // « Modifier » : l'IA reçoit le code actuel + la demande ; sa nouvelle version se rouvre ici toute seule
    panel.querySelector(".cv-ask").addEventListener("submit", (e) => {
      e.preventDefault();
      const q = panel.querySelector(".cv-ask input");
      const what = q.value.trim(); if (!what) return q.focus();
      if (typeof input === "undefined" || typeof send !== "function") return toast("Chat indisponible.", "error");
      input.value = `Modifie ce canvas : ${what}\nRenvoie la page complète mise à jour dans un seul bloc \`\`\`${state.lang || "html"}.\n\n\`\`\`${state.lang || "html"}\n${state.code.slice(0, 60000)}\n\`\`\``;
      awaiting = true; q.value = "";
      panel.querySelector(".cv-title").textContent = "Canvas · l'IA modifie…";
      send();
    });
    panel.querySelector(".cv-save").addEventListener("click", () => {
      const list = getJ("canvasSaved", []);
      const title = (state.code.match(/<title>([^<]{1,60})<\/title>/i) || [])[1] || prompt("Nom de ce canvas ?", "Mon canvas") || "Canvas";
      list.unshift({ title, code: state.code, lang: state.lang, ts: Date.now() });
      setJ("canvasSaved", list.slice(0, 30)); toast(`« ${title} » gardé dans Mes canvas.`, "success");
    });
    panel.querySelector(".cv-mine").addEventListener("click", (e) => {
      document.querySelector(".cv-menu")?.remove();
      const list = getJ("canvasSaved", []);
      const m = el("div", "cv-menu");
      if (!list.length) m.appendChild(el("p", "hint", "Rien de gardé pour l'instant : « ★ Garder » enregistre le canvas ouvert."));
      list.forEach((c, i) => {
        const r = el("div", "cv-mrow");
        const o = el("button", "", c.title); o.type = "button";
        o.addEventListener("click", () => { m.remove(); open(c.code, c.lang); });
        const d = el("button", "cv-mdel", "×"); d.type = "button"; d.title = "Supprimer";
        d.addEventListener("click", () => { const l = getJ("canvasSaved", []); l.splice(i, 1); setJ("canvasSaved", l); r.remove(); });
        r.append(o, el("small", "", new Date(c.ts).toLocaleDateString("fr-FR")), d); m.appendChild(r);
      });
      panel.appendChild(m);
      const rb = e.currentTarget.getBoundingClientRect(), pb = panel.getBoundingClientRect();
      m.style.right = (pb.right - rb.right) + "px"; m.style.bottom = (pb.bottom - rb.top + 6) + "px";
      setTimeout(() => document.addEventListener("mousedown", function off(ev) { if (!m.contains(ev.target)) { m.remove(); document.removeEventListener("mousedown", off); } }), 0);
    });
    // Redimensionner en tirant le bord gauche
    const grip = panel.querySelector(".cv-resize");
    grip.addEventListener("pointerdown", (e) => {
      e.preventDefault(); grip.setPointerCapture(e.pointerId); panel.classList.add("resizing");
      const move = (ev) => { const w = Math.max(360, Math.min(window.innerWidth - 300, window.innerWidth - ev.clientX)); panel.style.width = w + "px"; };
      const up = () => { grip.removeEventListener("pointermove", move); panel.classList.remove("resizing"); set("canvasWidth", panel.style.width); };
      grip.addEventListener("pointermove", move); grip.addEventListener("pointerup", up, { once: true });
    });
    return panel;
  }

  function setView(v) {
    state.view = v;
    panel.dataset.view = v;
    panel.querySelectorAll(".cv-views button").forEach(b => b.classList.toggle("on", b.dataset.view === v));
  }
  function setDevice(d) {
    state.device = d; set("canvasDevice", d);
    panel.dataset.device = d;
    panel.querySelectorAll(".cv-devices button").forEach(b => b.classList.toggle("on", b.dataset.dev === d));
  }
  function render() {
    const frame = panel.querySelector(".cv-frame");
    panel.querySelector(".cv-console ol").innerHTML = "";
    panel.querySelector(".cv-console").hidden = true;
    frame.srcdoc = buildDoc(state.code, state.lang, state.extra);
  }
  function fullDoc() { return buildDoc(state.code, state.lang, state.extra).replace(BRIDGE, ""); }
  function action(a) {
    if (a === "close") return close();
    if (a === "reload") return render();
    if (a === "clear") { panel.querySelector(".cv-console ol").innerHTML = ""; panel.querySelector(".cv-console").hidden = true; return; }
    if (a === "dl") return downloadText(fullDoc(), "canvas-" + new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-") + ".html");
    if (a === "window") {
      const url = URL.createObjectURL(new Blob([fullDoc()], { type: "text/html" }));
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      return;
    }
    if (a === "full") panel.classList.toggle("full");
  }

  function open(code, lang, extra) {
    ensure();
    state.code = String(code || ""); state.lang = lang || "html"; state.extra = extra || null;
    panel.querySelector("textarea").value = state.code;
    const t = (state.code.match(/<title>([^<]{1,60})<\/title>/i) || [])[1];
    panel.querySelector(".cv-title").textContent = t ? "Canvas · " + t : "Canvas";
    setView(state.view || "preview");
    setDevice(state.device);
    document.documentElement.classList.add("canvas-open");
    requestAnimationFrame(() => panel.classList.add("visible"));
    render();
  }
  function close() {
    if (!panel) return;
    panel.classList.remove("visible", "full");
    document.documentElement.classList.remove("canvas-open");
  }

  window.addEventListener("message", (e) => {
    if (!panel || !e.data || !e.data.__canvas) return;
    const frame = panel.querySelector(".cv-frame");
    if (e.source !== frame.contentWindow) return;
    const box = panel.querySelector(".cv-console");
    box.hidden = false;
    const li = el("li", "cv-log " + e.data.k, String(e.data.m).slice(0, 500));
    const ol = box.querySelector("ol"); ol.appendChild(li);
    while (ol.children.length > 80) ol.firstChild.remove();
    ol.scrollTop = ol.scrollHeight;
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && panel && panel.classList.contains("visible") && !document.querySelector(".modal.visible, .arena.visible")) close();
  });

  // Réponse de l'IA à une demande « Modifier » : on rouvre la nouvelle version dans le canvas
  let awaiting = false;
  window.addEventListener("agent-idle", () => {
    if (!awaiting) return;
    awaiting = false;
    const last = [...document.querySelectorAll("#chat .msg-wrap.agent .bubble, #chat .bubble.agent")].pop();
    const btn = last && [...last.querySelectorAll(".code-preview")].pop();
    if (btn) { btn.click(); toast("Nouvelle version ouverte dans le canvas.", "success"); }
    else if (panel) panel.querySelector(".cv-title").textContent = "Canvas";
  });
  window.Canvas = { open, close, buildDoc };
})();
