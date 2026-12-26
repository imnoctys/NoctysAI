// ===================================================================================
// Mode « Contrôle du PC » depuis le chat : l'IA agit sur ton PC sans te demander à chaque fois
// (liste fixe d'actions : fenêtres, applis, musique, volume, navigateur…). Échap arrête TOUT immédiatement,
// dans NoctysAI comme ailleurs (raccourci global tant que le mode est actif). Coupé tout seul après 30 min.
// ===================================================================================
(() => {
  const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const call = async (m, u, b) => (await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined })).json();
  let on = false, timer = null;
  const btn = mk("button", "cb-toggle pcc-btn"); btn.type = "button";
  btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 7v3.5"/></svg><span class="cb-lab">Contrôle du PC</span>';
  btn.title = "L'IA agit directement sur ton PC (fenêtres, applis, musique, volume, navigateur). Échap arrête tout.";
  const bar = mk("div", "pcc-bar"); bar.hidden = true; bar.setAttribute("role", "status");
  const left = mk("span", "", "Contrôle du PC actif : l'IA agit sans demander."); const stopB = mk("button", "pcc-stop", "Échap · Tout arrêter"); stopB.type = "button";
  bar.append(mk("i", "pcc-dot"), left, stopB);
  function place() {
    const comp = document.querySelector(".composer");
    if (!comp) return setTimeout(place, 500);
    const plan = comp.querySelector("#plan-btn");
    if (!btn.isConnected) { if (plan) plan.after(btn); else (comp.querySelector(".composer-bar") || comp).appendChild(btn); }
    if (!bar.isConnected) comp.parentNode.insertBefore(bar, comp);
  }
  function paint(st) {
    on = !!st.on;
    btn.classList.toggle("on", on); btn.setAttribute("aria-pressed", String(on));
    bar.hidden = !on;
    clearInterval(timer);
    if (on && st.until) {
      const tick = () => { const s = Math.max(0, Math.round(st.until - Date.now() / 1000)); left.textContent = `Contrôle du PC actif : l'IA agit sans demander (${Math.ceil(s / 60)} min restantes).`; if (!s) refresh(); };
      tick(); timer = setInterval(tick, 15000);
    }
  }
  async function refresh() { try { paint(await call("GET", "/pc/control")); } catch (_) {} }
  async function stopAll(why) {
    try { await call("POST", "/pc/stop"); } catch (_) {}
    const st = document.getElementById("stop");
    if (st && st.style.display !== "none") st.click();      // arrête aussi la réponse en cours
    paint({ on: false });
    window.toast && window.toast(why || "Tout est arrêté : plus aucune action sur le PC.", "info");
  }
  btn.addEventListener("click", async () => {
    if (on) { paint(await call("POST", "/pc/control", { on: false })); return; }
    const r = await call("POST", "/pc/control", { on: true, minutes: 30 });
    paint(r);
    window.toast && window.toast("Contrôle du PC activé pour 30 min. Appuie sur Échap pour tout arrêter.", "success");
  });
  stopB.addEventListener("click", () => stopAll());
  document.addEventListener("keydown", (e) => { if (on && e.key === "Escape") { e.preventDefault(); stopAll("Échap : tout est arrêté."); } }, true);
  window.addEventListener("agent-ui", (ev) => {
    const m = ev.detail || {};
    if (m.action === "companion" && m.kind === "pc_control") paint(m);
    if (m.action === "companion" && m.kind === "pc_stopped" && on) paint({ on: false });
  });
  place(); refresh();
  window.PcControl = { stop: stopAll, refresh };
})();
