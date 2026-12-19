// ===================================================================================
// Barre du haut : modèle actif (avec son logo), mémoire graphique et RAM en direct, tâches en cours,
// et « Installer l'application » quand le navigateur le propose.
// ===================================================================================
(() => {
  const right = document.querySelector(".header-right");
  if (!right) return;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const go = (tab) => document.querySelector(`.rail-btn[data-tab="${tab}"]`)?.click();
  const box = el("div", "tb");
  // Modèle
  const model = el("button", "tb-chip tb-model"); model.type = "button"; model.title = "Modèle utilisé — onglet Modèles";
  const mLogo = el("span", "tb-logo"); const mName = el("span", "tb-name", "…");
  model.append(mLogo, mName);
  model.addEventListener("click", () => go("models"));
  // Mémoire
  const mem = el("button", "tb-chip tb-mem"); mem.type = "button"; mem.title = "Mémoire graphique et RAM — onglet Système";
  const meter = (label) => { const w = el("span", "tb-meter"); const b = el("i"); const t = el("b", "", label); const v = el("small", "", "–"); w.append(t, el("span", "tb-track")); w.lastChild.appendChild(b); w.appendChild(v); return { w, b, v }; };
  const vram = meter("VRAM"), ram = meter("RAM");
  mem.append(vram.w, ram.w);
  mem.addEventListener("click", () => go("system"));
  // Tâches
  const tasks = el("button", "tb-chip tb-tasks"); tasks.type = "button"; tasks.hidden = true; tasks.title = "Tâches en cours";
  tasks.addEventListener("click", () => go("tasks"));
  // Installer l'application (Edge / Chrome) quand c'est possible
  const install = el("button", "tb-chip tb-install", "Installer l'app"); install.type = "button"; install.hidden = true;
  install.title = "Installe NoctysAI comme une application (sa propre fenêtre et son icône)";
  let deferred = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; install.hidden = false; });
  install.addEventListener("click", async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; install.hidden = true; });
  window.addEventListener("appinstalled", () => { install.hidden = true; toast?.("Application installée : elle a sa propre icône.", "success"); });

  box.append(model, mem, tasks, install);
  right.prepend(box);

  const set = (m, pct, text) => {
    m.b.style.width = Math.max(2, Math.min(100, pct)) + "%";
    m.b.className = pct > 92 ? "hot" : pct > 75 ? "warm" : "";
    m.v.textContent = text;
  };
  let lastModel = "";
  async function poll() {
    if (document.hidden || window.AgentNet?.isDown()) return;
    try {
      const s = await (await fetch("/system/stats?processes=false")).json();
      const g = (s.gpu || [])[0];
      if (g && g.mem_total_mb) set(vram, 100 * g.mem_used_mb / g.mem_total_mb, `${(g.mem_used_mb / 1024).toFixed(1).replace(".", ",")} / ${Math.round(g.mem_total_mb / 1024)} Go`);
      else vram.w.hidden = true;
      if (s.ram) set(ram, s.ram.percent, `${Math.round(s.ram.percent)} %`);
    } catch (_) {}
    try {
      const st = await (await fetch("/status")).json();
      const name = st.active_model_name || "";
      if (name && name !== lastModel) {
        lastModel = name;
        mLogo.innerHTML = "";
        if (window.Logo) mLogo.appendChild(Logo.model(name, 22));
        const short = name.split("/").pop().replace(/[-_]abliterated/i, "").replace(/:/, " ");
        mName.textContent = short.length > 26 ? short.slice(0, 25) + "…" : short;
      }
      model.classList.toggle("loaded", (st.loaded_models || []).length > 0);
    } catch (_) {}
    try {
      const all = await (await fetch("/tasks")).json();
      const n = (Array.isArray(all) ? all : []).filter(t => t.status === "running" && t.mode !== "learning").length;
      tasks.hidden = !n;
      tasks.textContent = n ? `${n} tâche${n > 1 ? "s" : ""} en cours` : "";
    } catch (_) {}
  }
  poll();
  setInterval(poll, 7000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
})();
