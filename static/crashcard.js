// ===================================================================================
// Le modèle a planté malgré tous les essais : au lieu d'un simple message d'erreur, une carte dans la
// conversation montre POURQUOI (mémoire réelle, programmes qui la prennent, cause lue dans le journal
// d'Ollama) et propose les solutions en un clic.
// ===================================================================================
(function () {
  const chat = document.getElementById("chat");
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  async function post(url, body) {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: JSON.stringify(body || {}) });
    return r.json();
  }
  const fr = (n) => String(n ?? "?").replace(".", ",");
  function bar(label, used, total, warn) {
    const row = el("div", "cc-bar" + (warn ? " warn" : ""));
    const pct = total ? Math.min(100, Math.round(used / total * 100)) : 0;
    const track = el("i"); track.style.setProperty("--p", pct + "%");
    row.append(el("span", "", label), track, el("b", "", total ? `${fr(used)} / ${fr(total)} Go` : "?"));
    return row;
  }

  function render(c) {
    const mem = c.memory || {};
    const card = el("div", "crash-card");
    card.setAttribute("role", "alert");
    card.appendChild(el("strong", "cc-title", `« ${c.model} » n'arrive pas à tourner sur ta machine en ce moment`));
    const why = [];
    if (c.reason) why.push("Cause trouvée dans le journal d'Ollama : " + c.reason + ".");
    (c.tips || []).forEach(t => why.push(t));
    if (!why.length) why.push(c.compat ? "Le moteur s'arrête pendant le calcul, même en mode compatibilité : mets Ollama à jour, ou prends un modèle plus léger."
                                       : "Le moteur s'arrête pendant le calcul. Si même un petit modèle plante, ce n'est pas la mémoire : essaie le mode compatibilité (sans Flash Attention).");
    why.forEach(t => card.appendChild(el("p", "cc-why", t)));
    const bars = el("div", "cc-bars");
    if (mem.ram_total_gb) bars.appendChild(bar("RAM", +(mem.ram_total_gb - mem.ram_free_gb).toFixed(1), mem.ram_total_gb, mem.ram_free_gb < 3));
    if (mem.vram_total_gb) bars.appendChild(bar("Carte graphique", mem.vram_used_gb, mem.vram_total_gb, mem.vram_used_gb > mem.vram_total_gb - 1));
    if (bars.childElementCount) card.appendChild(bars);
    const users = [...(mem.gpu_apps || []).map(a => `${a.name}${a.gb ? " " + fr(a.gb) + " Go (carte)" : " (carte)"}`),
                   ...(mem.ram_top || []).slice(0, 5).map(a => `${a.name} ${fr(a.gb)} Go`)];
    if (users.length) {
      const chips = el("div", "cc-chips");
      chips.appendChild(el("span", "cc-chips-label", "Ce qui prend la mémoire :"));
      users.slice(0, 8).forEach(u => chips.appendChild(el("em", "", u)));
      card.appendChild(chips);
    }
    const acts = el("div", "cc-acts");
    const act = (label, cls, fn) => {
      const b = el("button", cls, label);
      b.type = "button";
      b.addEventListener("click", async () => {
        b.disabled = true;
        try { const r = await fn(); if (r) toast(r.result || r.error || "C'est fait.", r.error ? "error" : "success"); }
        catch (_) { toast("Le serveur ne répond pas.", "error"); }
        b.disabled = false;
      });
      acts.appendChild(b);
    };
    const fb = (c.fallback_installed || [])[0];
    if (fb) act(`Répondre avec ${fb}`, "", () => post("/models/assign", { role: "general", model_name: fb }));
    else if ((c.light || [])[0]) {
      const l = c.light[0];
      act(`Installer ${l.title} (${String(l.size_gb).replace(".", ",")} Go) en secours`, "", () => post("/models/pull", { name: l.name }));
    }
    if ((mem.wsl_gb || 0) >= 1.5) act(`Libérer la RAM de Docker (${fr(mem.wsl_gb)} Go)`, "btn-secondary", () => post("/system/wsl/restart"));
    if (!c.compat) act("Mode compatibilité (sans Flash Attention)", "", () => post("/ollama/compat", { on: true }));
    act("Mettre à jour Ollama", "btn-secondary", () => post("/models/ollama-update"));
    act("Voir le diagnostic complet", "ghost-btn", async () => {
      const r = await (await fetch("/models/crash-report")).json();
      const ov = el("div", "palette-overlay visible cc-modal");
      const box = el("div", "cc-report");
      const close = el("button", "ghost-btn", "Fermer"); close.type = "button";
      close.addEventListener("click", () => ov.remove());
      ov.addEventListener("click", (e) => { if (e.target === ov) ov.remove(); });
      box.append(el("strong", "", "Diagnostic du plantage (logs/diagnostic_modele.txt)"), el("pre", "", r.report || "Pas encore de rapport."), close);
      ov.appendChild(box);
      document.body.appendChild(ov);
      return null;
    });
    card.appendChild(acts);
    card.appendChild(el("p", "cc-note", "Je limite aussi Docker à 4 Go de RAM sur les PC à 16 Go, et Ollama garde 1 Go de la carte pour Windows : ces réglages s'appliquent au prochain démarrage de Docker et d'Ollama."));
    chat.appendChild(card);
    card.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  window.CrashCard = { render };
  const prev = window.Trace && window.Trace.onEvent;
  if (window.Trace) {
    window.Trace.onEvent = function (msg) {
      if (msg && msg.type === "ui_event" && msg.action === "model_crash" && msg.crash) { render(msg.crash); return; }
      return prev.call(this, msg);
    };
  }
})();
