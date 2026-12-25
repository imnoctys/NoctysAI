// ===================================================================================
// Mode « En ligne automatique » : quand le moteur de ce PC ne peut pas répondre, un service public sans compte ni clé prend le relais.
// Rien ne part sur Internet sans ton accord : la carte ci-dessous le demande une seule fois.
// ===================================================================================
(function () {
  function el(t, c, x) { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  const call = async (m, u, b) => (await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined })).json();
  const CHOICES = [["tout", "Activer", "OVHcloud d'abord, puis Kilo si OVHcloud est saturé. Kilo peut garder les messages pour améliorer ses modèles."],
    ["eu", "Activer, Europe seulement", "OVHcloud uniquement : serveurs en Europe, environ 2 réponses par minute et par modèle."],
    ["non", "Rester 100 % local", "Rien ne sort de ton PC. Sans moteur local, NoctysAI ne peut pas répondre."]];
  function choices(current, done) {
    const box = el("div", "sec-choix"); box.setAttribute("role", "radiogroup");
    CHOICES.forEach(([v, t, d]) => { const b = el("button", "sec-c" + (current === v ? " on" : "")); b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(current === v)); b.append(el("b", "", t), el("small", "", d));
      b.addEventListener("click", async () => { box.querySelectorAll("button").forEach(x => { x.disabled = true; }); const r = await call("POST", "/enligne", { mode: v }).catch(() => ({ error: "Le serveur ne répond pas." })); box.querySelectorAll("button").forEach(x => { x.disabled = false; x.classList.toggle("on", x === b); x.setAttribute("aria-checked", String(x === b)); });
        if (r.error) return toast(r.error, "error"); done && done(v); });
      box.appendChild(b); });
    return box;
  }
  function ask(m) {
    const chat = document.getElementById("chat"); if (!chat || document.querySelector(".sec-carte")) return;
    const c = el("section", "sec-carte"); c.append(el("h3", "", "Répondre en ligne quand ton PC ne peut pas ?"),
      el("p", "", (m.reason || "Le moteur de ton PC ne répond pas.") + " NoctysAI peut passer par un service gratuit, sans compte ni clé. Dans ce cas, ta conversation est envoyée à ce service."));
    c.appendChild(choices("", (v) => { c.remove(); if (v === "non") return; toast("Mode en ligne activé. Je reprends ta question.", "success"); regenerate(); }));
    c.appendChild(el("p", "hint", "Tu peux changer d'avis dans Modèles, onglet « Par API ».")); chat.appendChild(c); c.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  async function panel() {      // en haut de Modèles → Par API
    const s = el("section", "sec-panneau"); s.append(el("h4", "", "Réponse en ligne automatique, sans clé"), el("p", "hint", "Prend le relais tout seul quand le moteur local est arrêté, plante ou n'a aucun modèle. Si tu as ajouté une clé gratuite plus bas, elle passe en premier : elle est plus rapide."));
    const r = await call("GET", "/enligne").catch(() => ({})); s.appendChild(choices(r.mode || "", (v) => { toast(v === "non" ? "NoctysAI reste sur ton PC." : "Mode en ligne automatique activé.", "success"); }));
    const t = el("button", "btn-sm", "Essayer maintenant"), o = el("span", "hint"); t.type = "button"; t.addEventListener("click", async () => { t.disabled = true; o.textContent = "J'interroge le service…"; const x = await call("POST", "/apimodels/test", { provider: "auto" }).catch(() => ({ error: "Le serveur ne répond pas." })); o.textContent = x.result || x.error; t.disabled = false; });
    const f = el("div", "sec-essai"); f.append(t, o); s.appendChild(f); return s;
  }
  window.Secours = { ask, panel };
  window.addEventListener("agent-ui", (e) => { const m = e.detail || {};
    if (m.action === "cloud_ask") ask(m);
    else if (m.action === "goto") { if (m.tab === "companion" && window.Companion) return window.Companion.open(); const b = document.querySelector(`.rail-btn[data-tab="${CSS.escape(m.tab || "chat")}"]`); b && b.click();
      const c = m.conversation && document.getElementById("conversation-select"); if (c && [...c.options].some(o => o.value === m.conversation)) { c.value = m.conversation; c.dispatchEvent(new Event("change")); } } });
})();
