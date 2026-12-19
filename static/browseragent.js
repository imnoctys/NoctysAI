// ===================================================================================
// Navigateur IA (browser-use) : fenêtre en direct quand l'IA navigue (capture, adresse, but de l'étape,
// étapes, bouton Arrêter) + onglet Extensions → Navigateur IA (installation, lancer une tâche, dernier run).
// ===================================================================================
(function () {
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  async function call(method, url, body) {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: body ? JSON.stringify(body) : undefined });
    return r.json();
  }

  // ---------- fenêtre en direct ----------
  let live = null;
  function ensureLive(task) {
    if (live && live.isConnected) return live;
    live = el("div", "ba-live");
    live.setAttribute("role", "region");
    live.setAttribute("aria-label", "Navigateur IA en direct");
    live.innerHTML = '<div class="ba-head"><span class="ba-dot"></span><strong>Navigateur IA</strong><span class="ba-task"></span>' +
      '<button type="button" class="ba-min" title="Réduire">–</button><button type="button" class="ba-stop">Arrêter</button>' +
      '<button type="button" class="ba-close" title="Fermer" hidden>×</button></div>' +
      '<div class="ba-body"><div class="ba-url"><span class="ba-lock">⌁</span><span class="ba-addr">démarrage du navigateur…</span></div>' +
      '<div class="ba-shot empty"><img alt="Capture de la page visitée par l\'IA"><div class="ba-wait">Le navigateur démarre…</div></div>' +
      '<div class="ba-goal"></div><ol class="ba-steps"></ol><div class="ba-result" hidden></div></div>';
    live.querySelector(".ba-task").textContent = task || "";
    live.querySelector(".ba-stop").addEventListener("click", async () => { await call("POST", "/browser-agent/stop"); });
    live.querySelector(".ba-min").addEventListener("click", () => live.classList.toggle("min"));
    live.querySelector(".ba-close").addEventListener("click", () => { live.remove(); live = null; });
    document.body.appendChild(live);
    return live;
  }

  function onEvent(m) {
    if (m.event === "start") {
      const w = ensureLive(m.task);
      w.classList.remove("done", "error", "min");
      w.querySelector(".ba-close").hidden = true;
      w.querySelector(".ba-stop").hidden = false;
      w.querySelector(".ba-steps").innerHTML = "";
      w.querySelector(".ba-result").hidden = true;
      const img = w.querySelector(".ba-shot img"); img.removeAttribute("src");
      w.querySelector(".ba-shot").classList.add("empty");
      w.querySelector(".ba-wait").hidden = false;
      w.querySelector(".ba-wait").textContent = "Le navigateur démarre…";
      w.querySelector(".ba-task").textContent = m.task || "";
      return;
    }
    const w = ensureLive();
    if (m.event === "step") {
      if (m.url) w.querySelector(".ba-addr").textContent = m.url;
      if (m.screenshot) {
        const img = w.querySelector(".ba-shot img");
        img.src = "data:image/jpeg;base64," + m.screenshot;
        w.querySelector(".ba-wait").hidden = true;
        w.querySelector(".ba-shot").classList.remove("empty");
      } else if (!w.querySelector(".ba-shot img").getAttribute("src")) {
        w.querySelector(".ba-wait").textContent = "Pas de capture (installe Pillow pour voir les pages).";
      }
      w.querySelector(".ba-goal").textContent = m.goal ? `Étape ${m.n} : ${m.goal}` : `Étape ${m.n}`;
      const li = el("li", "", (m.goal || (m.actions || []).join(", ") || "action") + (m.url ? " — " + new URL(m.url, location.href).hostname : ""));
      const ol = w.querySelector(".ba-steps");
      ol.appendChild(li);
      ol.scrollTop = ol.scrollHeight;
    } else if (m.event === "done" || m.event === "error") {
      w.classList.add(m.event === "done" ? "done" : "error");
      w.querySelector(".ba-stop").hidden = true;
      w.querySelector(".ba-close").hidden = false;
      const res = w.querySelector(".ba-result");
      res.hidden = false;
      res.textContent = m.event === "done" ? m.result : "Échec : " + (m.error || "inconnu");
      refreshTab();
    }
  }

  const prev = window.Trace && window.Trace.onEvent;
  if (window.Trace) {
    window.Trace.onEvent = function (msg) {
      if (msg && msg.type === "browser_agent") { onEvent(msg); return; }
      return prev.call(this, msg);
    };
  }

  // ---------- onglet Extensions → Navigateur IA ----------
  const state = document.getElementById("ba-state");
  const inst = document.getElementById("ba-install");
  let timer = null;
  async function refreshTab() {
    if (!state) return;
    let st;
    try { st = await call("GET", "/browser-agent/status"); } catch (_) { return; }
    state.innerHTML = "";
    if (st.installed) {
      state.append(el("span", "ba-pill ok", `browser-use ${st.version} prêt`), el("span", "hint", `modèle : ${st.model}`));
    } else {
      state.appendChild(el("span", "ba-pill", "browser-use n'est pas installé"));
      const b = el("button", "", "Installer browser-use"); b.type = "button";
      b.addEventListener("click", async () => { b.disabled = true; toast((await call("POST", "/browser-agent/install")).result, "info"); refreshTab(); });
      state.appendChild(b);
    }
    const job = st.install || {};
    clearTimeout(timer);
    if (job.status && job.status !== "idle") {
      inst.hidden = false;
      inst.className = "lg-job " + job.status;
      inst.innerHTML = "";
      inst.append(el("strong", "", { running: "Installation de browser-use…", done: "browser-use installé.", error: "L'installation a échoué." }[job.status] || ""),
        el("pre", "", (job.log || []).slice(-12).join("\n")));
      if (job.status === "running") timer = setTimeout(refreshTab, 2500);
    } else inst.hidden = true;
    const last = document.getElementById("ba-last");
    last.innerHTML = "";
    if (st.last) {
      last.appendChild(el("h4", "", "Dernière tâche"));
      last.appendChild(el("p", "hint", st.last.task));
      const f = st.last.final || {};
      last.appendChild(el("p", f.type === "error" ? "api-out bad" : "", f.type === "error" ? "Échec : " + f.error : (f.result || "")));
      if ((f.urls || []).length) {
        const ul = el("ul", "ba-urls");
        f.urls.slice(0, 10).forEach(u => { const li = el("li"); const a = el("a", "", u); a.href = u; a.target = "_blank"; a.rel = "noopener"; li.appendChild(a); ul.appendChild(li); });
        last.appendChild(ul);
      }
    }
  }
  const run = document.getElementById("ba-run");
  if (run) {
    run.addEventListener("click", async () => {
      const task = document.getElementById("ba-task").value.trim();
      if (!task) { document.getElementById("ba-task").focus(); return; }
      const r = await call("POST", "/browser-agent/run", { task, max_steps: +document.getElementById("ba-steps").value || 25,
        show_window: document.getElementById("ba-window").checked });
      toast(r.result || r.error, r.error ? "error" : "success");
    });
    document.querySelector('.ext-tab[data-ext="browser"]')?.addEventListener("click", refreshTab);
    if (localStorage.getItem("extTab") === "browser") refreshTab();
  }
  window.BrowserAgent = { onEvent, refresh: refreshTab };
})();
