// ===================================================================================
// Centre de contrôle, Système (RAM, processeur, carte graphique, Mode IA), Modèles,
// raccourcis de dossiers, outils de la VM, sauvegarde, dictée et lecture à voix haute.
// Réutilise les briques d'extensions.js (call, h, toggle, btn, withBusy) et toast() d'app.js.
// ===================================================================================
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const say = (r) => toast(r?.error || r?.result || "Fait.", r?.error ? "error" : "success");
  const isActive = (tab) => $(`#panel-${tab}`)?.classList.contains("active") && !document.hidden;
  const ICON = {
    brain: '<path d="M9 4.5a3 3 0 0 0-3 3 3 3 0 0 0-2 5.2A3.2 3.2 0 0 0 7 18a2.5 2.5 0 0 0 5 .5V5.5a2.5 2.5 0 0 0-3-1zM15 4.5a3 3 0 0 1 3 3 3 3 0 0 1 2 5.2A3.2 3.2 0 0 1 17 18a2.5 2.5 0 0 1-5 .5"/>',
    chip: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/><path d="M9.5 3v3.5M14.5 3v3.5M9.5 17.5V21M14.5 17.5V21M3 9.5h3.5M3 14.5h3.5M17.5 9.5H21M17.5 14.5H21"/>',
    box: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
    screen: '<rect x="3" y="4" width="18" height="12.5" rx="2.2"/><path d="M8.5 20.5h7M12 16.5v4"/>',
    discord: '<path d="M7 7.5c3.2-1.3 6.8-1.3 10 0l1.6 7.5c-1.4 1.3-3 2.1-4.6 2.5l-.8-1.6M7 7.5L5.4 15c1.4 1.3 3 2.1 4.6 2.5l.8-1.6M8 15c2.6 1 5.4 1 8 0"/><circle cx="9.6" cy="11.8" r="1"/><circle cx="14.4" cy="11.8" r="1"/>',
    spark: '<path d="M12 3l1.8 5.4L19 10l-5.2 1.6L12 17l-1.8-5.4L5 10l5.2-1.6z"/><path d="M18.5 16l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
    tasks: '<path d="M10 6.5h10M10 12h10M10 17.5h10"/><path d="M3.8 6.5l1.4 1.4L8 5.1M3.8 12l1.4 1.4L8 10.6M3.8 17.5l1.4 1.4L8 16.1"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    plug: '<path d="M9 3.5v4M15 3.5v4M6.5 7.5h11v3a5.5 5.5 0 0 1-11 0zM12 16v4.5"/>',
    api: '<path d="M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5"/><circle cx="12" cy="12" r="1.4"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 2.5 14.4 0 17M12 3.5c-2.5 2.6-2.5 14.4 0 17"/>',
    pen: '<path d="M4 20l4.2-1 10.6-10.6a2 2 0 0 0-3-3L5.2 16 4 20z"/><path d="M14 7l3 3"/>',
    bolt: '<path d="M13 3L5 13.5h6L10 21l8-10.5h-6z"/>',
  };
  const svgIcon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICON[k] || ICON.chip}</svg>`;

  // ============================ Centre de contrôle ============================
  const GROUPS = [["ia", "Intelligence"], ["infra", "Infrastructure"], ["agents", "Agents et automatismes"], ["ext", "Extensions et accès"], ["pc", "Ordinateur"]];
  let ctlTimer = null;

  async function loadControl() {
    let data; const wrap = $("#ctl-groups");
    if (!wrap.children.length) { const w = mk("p", "etat-charge", "Je regarde ce qui tourne…"); w.setAttribute("role", "status"); wrap.appendChild(w); }
    try { data = await call("GET", "/control"); } catch (_) {
      if (wrap.querySelector(".ctl-group")) return;
      const b = mk("button", "btn-sm", "Réessayer"); b.type = "button"; b.addEventListener("click", () => { wrap.innerHTML = ""; loadControl(); });
      const w = mk("p", "etat-charge", "Le serveur de NoctysAI n'a pas répondu. "); w.appendChild(b); wrap.replaceChildren(w); return;
    }
    const services = data.services || [];
    wrap.innerHTML = "";
    GROUPS.forEach(([gid, label]) => {
      const items = services.filter(s => s.group === gid);
      if (!items.length) return;
      const sec = mk("section", "ctl-group");
      sec.appendChild(mk("h3", "", label));
      const grid = mk("div", "ctl-grid");
      items.forEach(s => grid.appendChild(tile(s)));
      sec.appendChild(grid);
      wrap.appendChild(sec);
    });
    const on = services.filter(s => s.on).length;
    const sum = $("#ctl-summary");
    sum.innerHTML = "";
    const pill = (label, value, cls) => { const p = mk("div", "ctl-pill " + (cls || "")); p.append(mk("b", "", value), mk("span", "", label)); return p; };
    sum.append(pill("services allumés", `${on}/${services.length}`, on ? "on" : ""));
    try {
      const st = await call("GET", "/system/stats?processes=false");
      if (!st.error) {
        sum.append(pill("mémoire vive", Math.round(st.ram.percent) + " %"), pill("processeur", Math.round(st.cpu.percent) + " %"));
        if (st.gpu?.[0]) {
          const g = st.gpu[0];
          sum.append(pill("mémoire graphique", Math.round(100 * g.mem_used_mb / g.mem_total_mb) + " %"));
        }
      }
    } catch (_) {}
  }

  // Vrais logos pour les services de marque, et une couleur propre à chaque service pour les autres
  const CTL_BRAND = { ollama: "lobe:ollama|si:ollama", docker: "si:docker|fav:docker.com", mcp: "lobe:mcp|si:modelcontextprotocol", vm: "si:ubuntu|fav:ubuntu.com" };
  const CTL_TINT = { ollama: "#7c8aa5", model: "#615ced", docker: "#1d63ed", vm: "#e95420", learning: "#f59e0b", tasks: "#22c55e", routines: "#06b6d4",
    mcp: "#8b5cf6", api: "#a855f7", sandbox_net: "#3b82f6", self_rules: "#ec4899", self_code: "#f43f5e", ia_mode: "#eab308" };
  function tile(s) {
    const t = mk("article", "ctl-tile" + (s.on ? " on" : "") + (s.disabled ? " disabled" : ""));
    t.style.setProperty("--ct", CTL_TINT[s.id] || "var(--fx-a)");
    const ic = mk("div", "ctl-icon");
    const chain = CTL_BRAND[s.id] || (s.id === "model" && window.Logo ? window.Logo.modelChain(String(s.detail || "").split(/[\s,(]/)[0]) : "");
    ic.innerHTML = svgIcon(s.icon);   // icône dessinée, remplacée par le vrai logo dès qu'il est chargé
    if (chain && window.Logo) { ic.classList.add("ctl-brand"); ic.appendChild(window.Logo.tile(chain, s.name, 30)); }
    const txt = mk("div", "ctl-text");
    txt.append(mk("strong", "", s.name), mk("span", "", s.detail || ""));
    const state = mk("span", "ctl-state", s.on ? "allumé" : "éteint");
    let control;
    if (s.only_off) {
      control = btn(s.on ? "Tout arrêter" : "Reprendre", "btn-secondary btn-sm", () => act(!s.on, control));
    } else {
      control = toggle(s.on, (checked, input) => act(checked, input.closest(".switch")), s.on ? "Éteindre" : "Allumer");
      if (s.disabled) control.querySelector("input").disabled = true;
    }
    async function act(on, el) {
      // état « en cours » clair (texte + petite barre qui glisse en bas de la tuile), jamais bloqué
      t.classList.add("busy"); t.classList.toggle("on", on);
      state.textContent = on ? "allumage…" : "arrêt…";
      if (el) el.style.pointerEvents = "none";
      const guard = setTimeout(() => t.classList.remove("busy"), 30000);
      try { say(await call("POST", `/control/${s.id}`, { on })); } catch (_) { toast("Le serveur ne répond pas.", "error"); }
      finally { clearTimeout(guard); t.classList.remove("busy"); if (el) el.style.pointerEvents = ""; }
      loadControl();
    }
    const right = mk("div", "ctl-right");
    right.append(state, control);
    t.append(ic, txt, right);
    if (s.id === "docker" && !s.on) {
      const fix = mk("button", "ctl-fix", "Réparer");
      fix.title = "Diagnostic et réparation de Docker";
      fix.addEventListener("click", (e) => { e.stopPropagation(); window.openDockerRepair(); });
      right.prepend(fix);
    }
    if (s.id === "vm") t.addEventListener("dblclick", () => goTab("vm"));
    if (s.id === "ia_mode") t.addEventListener("dblclick", () => goTab("system"));
    return t;
  }

  $("#ctl-start-all")?.addEventListener("click", (e) => withBusy(e.currentTarget, async () => { say(await call("POST", "/control/all/start")); loadControl(); }));
  $("#ctl-sleep")?.addEventListener("click", (e) => withBusy(e.currentTarget, async () => { say(await call("POST", "/control/all/sleep")); loadControl(); }));
  $("#ctl-off")?.addEventListener("click", () => $("#power-btn")?.click());

  // ================================ Système ================================
  let sysTimer = null, sysData = null, procFilter = "", procQuery = "";
  const CAT = { ia: ["IA", "Composant de l'IA"], systeme: ["Système", "Indispensable à Windows"], lourd: ["Lourd", "Gourmand et inutile pour l'IA"], autre: ["Autre", ""] };

  function ring(pct, cls) {
    const r = 34, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, pct || 0));
    return `<svg class="gauge-ring ${cls || ""}" viewBox="0 0 80 80"><circle class="track" cx="40" cy="40" r="${r}"/>
      <circle class="value" cx="40" cy="40" r="${r}" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - v / 100)}"/></svg>`;
  }
  function spark(values) {
    const pts = values.filter(v => v != null);
    if (pts.length < 2) return "";
    const w = 120, hgt = 28, step = w / (pts.length - 1);
    const path = pts.map((v, i) => `${(i * step).toFixed(1)},${(hgt - (v / 100) * hgt).toFixed(1)}`).join(" ");
    return `<svg class="spark" viewBox="0 0 ${w} ${hgt}" preserveAspectRatio="none"><polyline points="0,${hgt} ${path} ${w},${hgt}" class="area"/><polyline points="${path}" class="line"/></svg>`;
  }
  const level = (p) => p >= 90 ? "crit" : p >= 75 ? "high" : "";

  function gauge(label, pct, big, sub, hist, extra) {
    const g = mk("div", "sys-gauge " + level(pct));
    g.innerHTML = `<div class="gauge-top">${ring(pct)}<div class="gauge-val"><b>${pct == null ? "—" : Math.round(pct)}<small>%</small></b></div></div>
      <div class="gauge-label"><strong></strong><span></span></div>${spark(hist)}`;
    g.querySelector("strong").textContent = label;
    g.querySelector(".gauge-label span").textContent = sub;
    if (extra) g.appendChild(mk("div", "gauge-extra", extra));
    return g;
  }

  function renderGauges(d) {
    const box = $("#sys-gauges");
    box.innerHTML = "";
    const H = d.history || [];
    box.appendChild(gauge("Processeur", d.cpu.percent, true, `${d.cpu.threads} fils${d.cpu.freq ? " · " + (d.cpu.freq / 1000).toFixed(1) + " GHz" : ""}`, H.map(x => x.cpu)));
    box.appendChild(gauge("Mémoire vive", d.ram.percent, true, `${d.ram.used_h} / ${d.ram.total_h}`, H.map(x => x.ram),
      d.ram.swap_percent > 20 ? `Fichier d'échange : ${d.ram.swap_used_h}` : ""));
    const g = d.gpu?.[0];
    if (g) {
      const vram = g.mem_total_mb ? 100 * g.mem_used_mb / g.mem_total_mb : null;
      box.appendChild(gauge("Carte graphique", g.util, true, [g.temp != null ? g.temp + " °C" : "", g.power != null ? Math.round(g.power) + " W" : ""].filter(Boolean).join(" · "),
        H.map(x => x.gpu), g.name));
      box.appendChild(gauge("Mémoire graphique", vram, true, `${(g.mem_used_mb / 1024).toFixed(1)} / ${(g.mem_total_mb / 1024).toFixed(0)} Go`, H.map(x => x.vram)));
    } else {
      const none = mk("div", "sys-gauge muted");
      none.append(mk("strong", "", "Carte graphique"), mk("span", "hint", "Aucune carte NVIDIA détectée (nvidia-smi)."));
      box.appendChild(none);
    }
  }

  function renderRam(d) {
    const total = d.ram.total, by = d.ram.by_category, byh = d.ram.by_category_h;
    const used = d.ram.used;
    const known = by.ia + by.systeme + by.lourd + by.autre;
    const segs = [
      ["ia", "IA", by.ia, byh.ia], ["lourd", "Programmes lourds", by.lourd, byh.lourd],
      ["autre", "Autres programmes", by.autre, byh.autre],
      ["systeme", "Windows et cache", Math.max(by.systeme, used - known + by.systeme), null],
      ["libre", "Libre", d.ram.available, d.ram.available_h],
    ];
    const bar = $("#sys-ram-bar"), leg = $("#sys-ram-legend");
    bar.innerHTML = ""; leg.innerHTML = "";
    $("#sys-ram-total").textContent = `${d.ram.used_h} utilisés sur ${d.ram.total_h}`;
    const fmt = (b) => b >= 1073741824 ? (b / 1073741824).toFixed(1) + " Go" : Math.round(b / 1048576) + " Mo";
    segs.forEach(([k, label, val, txt]) => {
      const w = Math.max(0, 100 * val / total);
      const s = mk("div", "seg " + k);
      s.style.width = w + "%";
      s.title = `${label} : ${txt || fmt(val)}`;
      bar.appendChild(s);
      const l = mk("div", "leg " + k);
      l.append(mk("i"), mk("span", "", label), mk("b", "", txt || fmt(val)));
      leg.appendChild(l);
    });
  }

  function renderActions(d) {
    const box = $("#sys-actions");
    if (box.dataset.ready) return;
    box.dataset.ready = "1";
    const row = (title, desc, button) => { const r = mk("div", "sys-action"); const t = mk("div"); t.append(mk("strong", "", title), mk("span", "", desc)); r.append(t, button); return r; };
    box.append(
      row("Libérer la mémoire vive", "Vide la mémoire de travail de tous les programmes, sans rien fermer.",
        btn("Libérer", "btn-sm", (e) => withBusy(e.currentTarget, async () => { say(await call("POST", "/system/trim")); poll(); }))),
      row("Décharger le modèle", "Retire le modèle de la carte graphique. Il revient au prochain message.",
        btn("Décharger", "btn-secondary btn-sm", (e) => withBusy(e.currentTarget, async () => { say(await call("POST", "/system/unload")); poll(); }))),
    );
    const pr = mk("div", "sys-action");
    const t = mk("div");
    t.append(mk("strong", "", "Plan d'alimentation"), mk("span", "", "« Performances maximales » garde le processeur à pleine vitesse."));
    const sel = mk("select", "sys-select"); sel.setAttribute("aria-label", "Plan d'alimentation");
    const go = btn("Max", "btn-sm", (e) => withBusy(e.currentTarget, async () => { say(await call("POST", "/system/power", { guid: "max" })); loadPower(sel); }));
    sel.addEventListener("change", async () => { say(await call("POST", "/system/power", { guid: sel.value })); });
    const ctrls = mk("div", "sys-inline");
    ctrls.append(sel, go);
    pr.append(t, ctrls);
    box.appendChild(pr);
    loadPower(sel);
    loadWsl(d);
  }

  async function loadPower(sel) {
    const p = await call("GET", "/system/power");
    sel.innerHTML = "";
    if (!p.plans?.length) { sel.appendChild(new Option("Windows uniquement", "")); sel.disabled = true; return; }
    p.plans.forEach(pl => { const o = new Option(pl.name, pl.guid); if (pl.guid === p.active) o.selected = true; sel.appendChild(o); });
  }

  async function loadWsl(d) {
    const box = $("#sys-wsl");
    const w = await call("GET", "/system/wsl");
    box.innerHTML = "";
    const totalGb = Math.round(d.ram.total / 1073741824);
    const cur = parseInt(w.memory, 10) || 0;
    const r = mk("div", "sys-wsl-row");
    const range = mk("input");
    range.type = "range"; range.setAttribute("aria-label", "Mémoire de WSL, en Go"); range.min = 2; range.max = Math.max(4, totalGb - 2); range.value = cur || Math.round(totalGb / 3);
    const val = mk("b", "sys-wsl-val", range.value + " Go");
    range.addEventListener("input", () => { val.textContent = range.value + " Go"; });
    const apply = btn("Appliquer", "btn-sm", (e) => withBusy(e.currentTarget, async () => { say(await call("POST", "/system/wsl", { gb: +range.value })); loadWsl(d); }));
    const restart = btn("Redémarrer WSL", "btn-secondary btn-sm", (e) => {
      if (!confirm("Redémarrer WSL arrête Docker, la sandbox et la VM quelques instants. Continuer ?")) return;
      withBusy(e.currentTarget, async () => say(await call("POST", "/system/wsl/restart")));
    });
    r.append(range, val, apply, restart);
    box.append(mk("p", "hint", cur ? `Limite actuelle : ${w.memory}.` : "Aucune limite : Docker peut prendre jusqu'à la moitié de ta RAM."), r);
    if (!w.windows) box.appendChild(mk("p", "hint", "Réglage propre à Windows (fichier .wslconfig)."));
  }

  function renderModels(d) {
    const box = $("#sys-models");
    box.innerHTML = "";
    const list = d.models_loaded || [];
    if (!list.length) { box.appendChild(mk("p", "hint", "Aucun modèle chargé : la carte graphique est libre.")); return; }
    list.forEach(m => {
      const r = mk("div", "sys-model");
      const t = mk("div");
      t.append(mk("strong", "", m.name), mk("span", "", `${m.size_gb} Go · ${m.gpu_percent ?? "?"} % dans la carte graphique${m.context ? " · contexte " + m.context : ""}`));
      const meter = mk("div", "mini-meter"); const fill = mk("i"); fill.style.width = (m.gpu_percent || 0) + "%"; meter.appendChild(fill);
      t.appendChild(meter);
      r.append(t, btn("Décharger", "btn-secondary btn-sm", (e) => withBusy(e.currentTarget, async () => { say(await call("POST", "/models/unload", { name: m.name })); poll(); })));
      box.appendChild(r);
    });
  }

  function renderFilters() {
    const box = $("#sys-proc-filters");
    if (box.childElementCount) return;
    [["", "Tout"], ["lourd", "Lourds"], ["autre", "Autres"], ["ia", "IA"], ["systeme", "Système"]].forEach(([k, l]) => {
      const b = mk("button", "bg-choice" + (k === procFilter ? " active" : ""), l);
      b.type = "button";
      b.addEventListener("click", () => { procFilter = k; box.querySelectorAll("button").forEach(x => x.classList.toggle("active", x === b)); renderProcs(); });
      box.appendChild(b);
    });
  }

  function renderProcs() {
    if (!sysData) return;
    const box = $("#sys-procs");
    const all = sysData.processes || [];
    const max = Math.max(1, ...all.map(p => p.memory));
    const list = all.filter(p => (!procFilter || p.category === procFilter) &&
      (!procQuery || (p.name + " " + p.label).toLowerCase().includes(procQuery))).slice(0, 60);
    box.innerHTML = "";
    if (!list.length) { box.appendChild(mk("div", "ext-empty", "Aucun programme ne correspond.")); return; }
    list.forEach(p => {
      const r = mk("div", "sys-proc cat-" + p.category);
      const m = mono(p.label || p.name.replace(/\.exe$/i, ""), p.name);
      const name = mk("div", "sys-proc-name");
      name.append(mk("strong", "", p.label || p.name.replace(/\.exe$/i, "")), mk("span", "", `${p.name} · ${p.count} processus`));
      const mem = mk("div", "sys-proc-mem");
      const bar = mk("div", "mini-meter"); const fill = mk("i"); fill.style.width = (100 * p.memory / max).toFixed(1) + "%"; bar.appendChild(fill);
      mem.append(mk("b", "", p.memory_h), bar);
      const cpu = mk("span", "sys-proc-cpu", p.cpu.toFixed(1) + " %");
      const [cl, ct] = CAT[p.category] || ["", ""];
      const tag = mk("span", "sys-tag " + p.category, cl);
      if (ct) tag.title = ct;
      const acts = mk("div", "sys-proc-acts");
      if (p.closable) {
        const star = mk("button", "sys-star" + (p.auto_close ? " on" : ""), p.auto_close ? "★" : "☆");
        star.type = "button";
        star.title = p.auto_close ? "Ne plus fermer avec le Mode IA" : "Toujours fermer avec le Mode IA";
        star.addEventListener("click", async () => {
          const set = new Set(sysData.prefs.auto_close || []);
          const n = p.name.toLowerCase();
          set.has(n) ? set.delete(n) : set.add(n);
          sysData.prefs = await call("POST", "/system/prefs", { auto_close: [...set] });
          p.auto_close = set.has(n);
          renderProcs();
        });
        const close = btn("Fermer", "danger-btn btn-sm", (e) => withBusy(e.currentTarget, async () => {
          const res = await call("POST", "/system/close", { key: p.key });
          toast(res.error || `${res.result}${res.freed ? " " + res.freed_h + " libérés." : ""}`, res.error ? "error" : "success");
          poll();
        }));
        acts.append(star, close);
      } else {
        acts.appendChild(mk("span", "sys-lock", p.category === "ia" ? "protégé" : "protégé"));
      }
      r.append(m, name, mem, cpu, tag, acts);
      box.appendChild(r);
    });
  }
  $("#sys-proc-search")?.addEventListener("input", (e) => { procQuery = e.target.value.toLowerCase().trim(); renderProcs(); });

  function renderIaButton(d) {
    const b = $("#sys-ia-mode");
    const on = !!d.prefs?.ia_mode;
    b.classList.toggle("on", on);
    b.querySelector(".sys-ia-text").textContent = on ? "Mode IA actif · revenir au normal" : "Activer le Mode IA";
  }

  async function poll() {
    try {
      const d = await call("GET", "/system/stats");
      if (d.error) { $("#sys-gauges").innerHTML = ""; $("#sys-gauges").appendChild(mk("div", "ext-empty", d.error)); return; }
      sysData = d;
      renderGauges(d); renderRam(d); renderActions(d); renderModels(d); renderFilters(); renderProcs(); renderIaButton(d);
    } catch (_) {}
  }

  async function loadDiag() {
    const box = $("#sys-diag");
    box.innerHTML = "";
    box.appendChild(mk("p", "hint", "Vérification en cours…"));
    const d = await call("GET", "/system/diagnostic");
    box.innerHTML = "";
    const head = mk("div", "diag-score");
    head.append(mk("b", "", `${d.ok}/${d.total}`), mk("span", "", d.ok === d.total ? "Tout est en ordre." : "Quelques points à regarder."));
    box.appendChild(head);
    const grid = mk("div", "diag-grid");
    (d.checks || []).forEach(c => {
      const r = mk("div", "diag-item " + c.status);
      r.append(mk("i", "", c.status === "ok" ? "✓" : c.status === "warn" ? "!" : "✕"));
      const t = mk("div");
      t.append(mk("strong", "", c.name), mk("span", "", c.detail));
      if (c.status !== "ok" && c.fix) t.appendChild(mk("small", "", c.fix));
      r.appendChild(t);
      grid.appendChild(r);
    });
    box.appendChild(grid);
  }
  $("#sys-diag-run")?.addEventListener("click", loadDiag);

  // ---------- Mode IA : choisir ce qu'on ferme ----------
  $("#sys-ia-mode")?.addEventListener("click", async () => {
    if (!sysData) await poll();
    if (sysData?.prefs?.ia_mode) {
      say(await call("POST", "/system/ia-mode", { on: false }));
      return poll();
    }
    const cands = (sysData?.processes || []).filter(p => p.closable && (p.category === "lourd" || p.auto_close || p.memory > 300 * 1048576));
    const ov = mk("div", "help-overlay visible sys-ia-overlay");
    const cardEl = mk("div", "help-card sys-ia-card");
    cardEl.append(mk("h2", "", "Mode IA"),
      mk("p", "hint", "Toute la machine pour l'IA : les programmes cochés sont fermés, la mémoire vive est vidée et le PC passe en performances maximales. Coche ce que tu veux fermer."));
    const list = mk("div", "sys-ia-list");
    if (!cands.length) list.appendChild(mk("p", "hint", "Aucun programme gourmand ouvert : il n'y a rien à fermer."));
    cands.forEach(p => {
      const l = mk("label", "power-opt");
      const cb = mk("input"); cb.type = "checkbox"; cb.value = p.key; cb.checked = p.auto_close || p.category === "lourd";
      const sp = mk("span");
      sp.append(mk("b", "", p.label || p.name.replace(/\.exe$/i, "")), mk("small", "", `${p.memory_h} · ${p.count} processus`));
      l.append(cb, sp);
      list.appendChild(l);
    });
    const opts = mk("div", "sys-ia-opts");
    const mkOpt = (label, checked) => { const l = mk("label", "quality-toggle"); const c = mk("input"); c.type = "checkbox"; c.checked = checked; l.append(c, mk("span", "", label)); opts.appendChild(l); return c; };
    const trim = mkOpt("Vider la mémoire de travail", true);
    const power = mkOpt("Performances maximales", true);
    const remember = mkOpt("Retenir ces choix pour la prochaine fois", true);
    const actions = mk("div", "power-actions");
    const cancel = btn("Annuler", "ghost-btn", () => ov.remove());
    const go = btn("Activer", "", () => withBusy(go, async () => {
      const keys = [...list.querySelectorAll("input:checked")].map(i => i.value);
      if (remember.checked) {
        const names = new Set(sysData.prefs.auto_close || []);
        cands.forEach(p => names.delete(p.name.toLowerCase()));
        keys.forEach(k => names.add(k.split("|")[0]));
        await call("POST", "/system/prefs", { auto_close: [...names] });
      }
      const r = await call("POST", "/system/ia-mode", { on: true, keys, trim: trim.checked, power: power.checked });
      ov.remove();
      toast(r.freed ? `Mode IA activé : ${r.freed_h} de mémoire libérés.` : "Mode IA activé.", "success");
      poll();
    }));
    actions.append(cancel, go);
    cardEl.append(list, opts, actions);
    ov.appendChild(cardEl);
    ov.addEventListener("click", (e) => { if (e.target === ov) ov.remove(); });
    document.body.appendChild(ov);
  });

  // ================================ Modèles ================================
  const ROLE_INFO = { general: ["Général", "conversation, tâches, outils"], coder: ["Code", "messages techniques"], vision: ["Vision", "images et écran de la VM"], embedding: ["Mémoire", "souvenirs et documents"] };
  let mdlTimer = null;

  // Une section qui plante n'empêche plus les autres de s'afficher (avant : page Modèles vide)
  function section(label, fn) {
    try { fn(); } catch (e) { console.error("[Modèles] " + label, e); }
  }

  function renderCatalog(d) {
    const cat = $("#mdl-catalog");
    cat.innerHTML = "";
    const filt = localStorage.getItem("mdlFilter") || "uncensored";
    const bar = $("#mdl-filter");
    if (bar) bar.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.f === filt));
    const sortBy = localStorage.getItem("mdlSort") || "best";
    const sb = $("#mdl-sort");
    if (sb) sb.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.s === sortBy));
    const rank = (m) => ({ gpu: 0, mixte: 1, inconnu: 1, trop: 2 }[m.fit?.level] ?? 1);
    const list = (d.catalog || []).filter(m => sortBy !== "best" || m.name !== d.best_python)
      .filter(m => filt === "all" || (m.roles || [])[0] === "embedding" || (filt === "uncensored") === !!m.uncensored)
      .filter(m => sortBy === "best" || ((m.roles || [])[0] !== "embedding" && useScore(m, sortBy) > 0))
      .sort((a, b) => sortBy === "best"
        ? rank(a) - rank(b) || (b.quality || 0) - (a.quality || 0)
        : useScore(b, sortBy) - useScore(a, sortBy));
    list.forEach(m => { try { cat.appendChild(catalogCard(m, d)); } catch (e) { console.error(e); } });
    if (!list.length) cat.appendChild(mk("div", "ext-empty", "Aucun modèle dans ce filtre : choisis « Tous »."));
  }

  async function loadModels() {
    let d;
    try { d = await call("GET", "/models/overview"); }
    catch (e) {
      // Le serveur n'a pas pu tout rassembler : on montre au moins le catalogue (construit localement)
      try { d = await call("GET", "/models/catalog"); } catch (_) { d = null; }
      if (!d) { $("#mdl-count").textContent = "Le serveur ne répond pas : la page se rechargera à la reconnexion."; return; }
      d.partial = true;
    }
    const names = (d.installed || []).map(m => m.name);
    section("catalogue", () => renderCatalog(d));
    section("installés", () => {
    // Mémoire graphique
    const vb = $("#mdl-vram");
    vb.innerHTML = "";
    const g = d.gpu?.[0];
    if (g) {
      const pct = 100 * g.mem_used_mb / g.mem_total_mb;
      vb.innerHTML = `${ring(pct)}<div><b>${(g.mem_used_mb / 1024).toFixed(1)} / ${(g.mem_total_mb / 1024).toFixed(0)} Go</b><span>mémoire graphique · ${g.name}</span></div>`;
    } else if (!d.ollama) {
      vb.appendChild(mk("span", "sys-tag lourd", "Ollama est arrêté"));
    }
    // Rôles
    const roles = $("#mdl-roles");
    roles.innerHTML = "";
    Object.entries(ROLE_INFO).forEach(([role, [label, desc]]) => {
      const c = mk("div", "mdl-role" + (d.active_role === role ? " active" : ""));
      c.append(mk("strong", "", label), mk("span", "", desc));
      const cur = d.roles?.[role] || "";
      // Tous les modèles (sur ce PC + par API) avec leur logo, recherche incluse
      const row = mk("div", "mdl-role-row");
      if (window.ModelPicker) row.appendChild(ModelPicker.button(cur, async (id) => { say(await call("POST", "/models/role", { role, model_name: id })); loadModels(); }));
      else {
        const sel = mk("select", "sys-select");
        new Set([cur, ...names]).forEach(n => { if (n) sel.appendChild(new Option(n, n, false, n === cur)); });
        sel.addEventListener("change", async () => { say(await call("POST", "/models/role", { role, model_name: sel.value })); loadModels(); });
        row.appendChild(sel);
      }
      c.appendChild(row);
      roles.appendChild(c);
    });
    // Installés
    const grid = $("#mdl-installed");
    grid.innerHTML = "";
    $("#mdl-count").textContent = d.ollama ? `${names.length} modèle(s)` : "Ollama est arrêté : démarre-le depuis le Centre de contrôle.";
    const loaded = Object.fromEntries((d.loaded || []).map(m => [m.name, m]));
    (d.installed || []).forEach(m => {
      const c = mk("article", "mdl-card" + (loaded[m.name] ? " loaded" : ""));
      const head = mk("div", "mdl-head");
      head.append(Logo.model(m.name + " " + (m.family || ""), 42));
      const t = mk("div", "mdl-titles");
      t.append(mk("strong", "", m.name), mk("span", "", [m.params, m.quant, m.size_gb + " Go"].filter(Boolean).join(" · ")));
      head.appendChild(t);
      c.appendChild(head);
      const chips = mk("div", "mdl-chips");
      Object.entries(d.roles || {}).forEach(([r, n]) => { if (n === m.name) chips.appendChild(mk("span", "sys-tag ia", ROLE_INFO[r]?.[0] || r)); });
      if (loaded[m.name]) chips.appendChild(mk("span", "sys-tag on", `chargé · ${loaded[m.name].gpu_percent ?? "?"} % GPU`));
      const b = d.benchmarks?.[m.name];
      if (b) chips.appendChild(mk("span", "sys-tag", `${b.tokens_per_s} tok/s`));
      c.appendChild(chips);
      const acts = mk("div", "mdl-acts");
      acts.append(
        loaded[m.name]
          ? btn("Décharger", "btn-secondary btn-sm", (e) => withBusy(e.currentTarget, async () => { say(await call("POST", "/models/unload", { name: m.name })); loadModels(); }))
          : btn("Charger", "btn-sm", (e) => withBusy(e.currentTarget, async () => { say(await call("POST", "/models/load", { name: m.name })); loadModels(); })),
        btn("Mesurer la vitesse", "btn-secondary btn-sm", (e) => withBusy(e.currentTarget, async () => { say(await call("POST", "/models/benchmark", { name: m.name })); loadModels(); })),
        btn("Supprimer", "ghost-btn btn-sm", (e) => {
          if (!confirm(`Supprimer ${m.name} (${m.size_gb} Go) du disque ?`)) return;
          withBusy(e.currentTarget, async () => { say(await call("POST", "/models/delete", { name: m.name })); loadModels(); });
        }),
      );
      c.appendChild(acts);
      grid.appendChild(c);
    });
    if (!names.length) grid.appendChild(mk("div", "ext-empty", d.ollama ? "Aucun modèle installé : choisis-en un dans le catalogue." : "Ollama est arrêté."));
    });
    section("machine", () => renderMachine(d));
    section("alertes", () => renderAlerts(d));
    section("recommandation", () => renderHero(d));
    section("téléchargements", () => {
    // Téléchargements en cours (y compris les modèles tapés à la main)
    const pulls = $("#pulls-list");
    pulls.innerHTML = "";
    const known = new Set((d.catalog || []).map(m => m.name));
    Object.entries(d.pull_detail || {}).forEach(([n, det]) => {
      if (known.has(n)) return;
      const r = mk("div", "mdl-pull");
      r.append(mk("strong", "", n), pullBar(det));
      pulls.appendChild(r);
    });
    });
    const busy = Object.values(d.pull_detail || {}).some(x => ACTIVE_PULL.has(x.status)) || d.ollama_update?.status === "running";
    clearTimeout(mdlTimer);
    if (busy && isActive("models")) mdlTimer = setTimeout(loadModels, 1500);
  }

  // ---------- briques de l'onglet Modèles ----------
  const ACTIVE_PULL = new Set(["demarrage", "telechargement", "verification", "fin"]);
  const fmtSize = (b) => b >= 1e9 ? (b / 1e9).toFixed(1).replace(".", ",") + " Go" : b >= 1e6 ? Math.round(b / 1e6) + " Mo" : Math.round((b || 0) / 1e3) + " Ko";
  const fmtGo = (g) => (Math.round(g * 10) / 10).toString().replace(".", ",") + " Go";
  const fmtDur = (s) => s == null || !isFinite(s) ? "" : s >= 3600 ? `${Math.floor(s / 3600)} h ${String(Math.floor(s % 3600 / 60)).padStart(2, "0")}` : s >= 60 ? `${Math.floor(s / 60)} min ${String(Math.floor(s % 60)).padStart(2, "0")} s` : `${Math.max(1, Math.round(s))} s`;
  const isPulling = (d, name) => ACTIVE_PULL.has(d.pull_detail?.[name]?.status);

  function pullBar(det) {
    const box = mk("div", "mdl-dl");
    const pct = det.total ? Math.min(100, 100 * det.done / det.total) : 0;
    const track = mk("div", "mdl-dl-track" + (det.status === "verification" || det.status === "demarrage" ? " indet" : ""));
    const fill = mk("i"); fill.style.width = (det.status === "termine" ? 100 : pct) + "%"; track.appendChild(fill);
    let text;
    if (det.status === "error") text = "Échec : " + (det.error || "erreur inconnue");
    else if (det.status === "demarrage") text = "Connexion à ollama.com…";
    else if (det.status === "verification") text = "Vérification de l'intégrité du fichier…";
    else if (det.status === "fin") text = "Enregistrement…";
    else if (det.status === "termine") text = `Téléchargé (${fmtSize(det.total)})`;
    else text = [`${fmtSize(det.done)} sur ${fmtSize(det.total)}`, det.speed > 0 ? fmtSize(det.speed) + "/s" : "", det.eta ? "reste " + fmtDur(det.eta) : ""].filter(Boolean);
    const line = mk("div", "mdl-dl-line");
    const facts = mk("span", "mdl-dl-facts" + (det.status === "error" ? " err" : ""));
    [].concat(text).forEach(t => facts.appendChild(mk("span", "", t)));
    line.appendChild(facts);
    if (ACTIVE_PULL.has(det.status) && det.total) line.appendChild(mk("b", "", pct.toFixed(1).replace(".", ",") + " %"));
    box.append(track, line);
    return box;
  }

  // Carte de la mémoire : où le modèle tiendra (carte graphique, et ce qui déborde dans la RAM)
  function memMap(sizeGb, mc, compact) {
    const wrap = mk("div", "mmap" + (compact ? " compact" : ""));
    if (!mc?.vram_gb) return wrap;
    const ctx = 1.2, room = mc.vram_gb - 0.9;
    sizeGb = sizeGb * 1e9 / 1073741824;  // Ollama compte en Go décimaux, la carte graphique en Go binaires
    const onGpu = Math.min(sizeGb, room), ctxGpu = Math.max(0, Math.min(ctx, room - sizeGb));
    const over = Math.max(0, sizeGb + ctx - room);
    const row = (label, total, segs, value, cls) => {
      const r = mk("div", "mmap-row " + (cls || ""));
      const tr = mk("div", "mmap-track");
      segs.forEach(([w, c, t]) => { if (w <= 0) return; const i = mk("i", "seg " + c); i.style.width = Math.min(100, 100 * w / total) + "%"; if (t) i.title = t; tr.appendChild(i); });
      r.append(mk("span", "mmap-label", label), tr, mk("b", "", value));
      return r;
    };
    wrap.appendChild(row("Carte graphique", mc.vram_gb, [[onGpu, "model", "Le modèle"], [ctxGpu, "ctx", "Mémoire de travail (contexte 32K)"]],
      `${fmtGo(Math.min(mc.vram_gb, sizeGb + ctx))} sur ${Math.round(mc.vram_gb)} Go`));
    if (over > 0 || !compact) {
      const sys = Math.min(8, mc.ram_gb);
      const r = row("RAM", mc.ram_gb, [[sys, "sys", "Windows et tes programmes (environ 8 Go)"], [over, over > mc.ram_gb - sys ? "over bad" : "over", "Partie du modèle dans la RAM"]],
        over > 0 ? `+${fmtGo(over)} du modèle` : "rien du modèle", over > 0 ? "spill" : "");
      wrap.appendChild(r);
    }
    return wrap;
  }

  const FIT_CLASS = { gpu: "fit-gpu", mixte: "fit-mix", trop: "fit-bad", inconnu: "" };
  const fitBadge = (fit) => mk("span", "mdl-fit " + (FIT_CLASS[fit?.level] || ""), fit?.text || "");

  async function useModel(name, roles) {
    for (const role of roles) await call("POST", "/models/role", { role, model_name: name });
    toast(`${name.split("/").pop()} est maintenant utilisé pour : ${roles.map(r => ROLE_INFO[r]?.[0] || r).join(", ").toLowerCase()}.`, "success");
    loadModels();
  }

  // Note d'un modèle pour un usage, SUR CETTE MACHINE (même calcul que le serveur : model_catalog.use_score)
  const USE_LABEL = { code: "Code", chat: "Discussion", reasoning: "Raisonnement", vision: "Images", speed: "Vitesse" };
  function useScore(m, use) {
    const base = (m.scores || {})[use] ?? m.quality ?? 50;
    if (!base) return 0;
    const lvl = m.fit?.level;
    let f = { gpu: 1, inconnu: 0.9, mixte: 0.72, trop: 0 }[lvl] ?? 0.8;
    if (use === "speed" && lvl === "mixte") f = m.kind === "moe" ? 0.8 : 0.55;
    return Math.round(base * f);
  }
  function scoreBars(m) {
    const box = mk("div", "mdl-scores");
    const active = localStorage.getItem("mdlSort") || "best";
    Object.entries(USE_LABEL).forEach(([k, label]) => {
      const v = (m.scores || {})[k];
      if (v == null) return;
      const row = mk("div", "mdl-score" + (k === active ? " on" : "") + (v ? "" : " none"));
      const bar = mk("i");
      bar.style.setProperty("--v", (v || 0) + "%");
      row.append(mk("span", "", label), bar, mk("b", "", v ? String(v) : "—"));
      box.appendChild(row);
    });
    return box;
  }

  function catalogCard(m, d) {
    const used = Object.entries(d.roles || {}).filter(([, n]) => n.toLowerCase() === m.name.toLowerCase()).map(([r]) => r);
    const c = mk("article", "mdl-card catalog " + (FIT_CLASS[m.fit?.level] || "") + (used.length ? " in-use" : ""));
    const head = mk("div", "mdl-head");
    head.append(Logo.model(m.name, 42));
    const t = mk("div", "mdl-titles");
    t.append(mk("strong", "", m.title || m.name), mk("span", "", `${m.variant || ""} · ${fmtGo(m.size_gb)}`));
    head.appendChild(t);
    if (m.roles[0] !== "embedding") head.appendChild(mk("span", "mdl-kind " + (m.uncensored ? "free" : "official"), m.uncensored ? "non censuré" : "officiel"));
    c.append(head, mk("p", "mdl-desc", m.desc));
    if (m.scores && Object.keys(m.scores).length) c.appendChild(scoreBars(m));
    if (m.roles[0] !== "embedding") c.append(fitBadge(m.fit), memMap(m.size_gb, d.machine, true));
    c.appendChild(mk("code", "mdl-name", m.name));
    const acts = mk("div", "mdl-acts");
    if (isPulling(d, m.name) || d.pull_detail?.[m.name]?.status === "error") acts.appendChild(pullBar(d.pull_detail[m.name]));
    else if (m.installed) {
      if (used.length) acts.appendChild(mk("span", "sys-tag on", "utilisé : " + used.map(r => ROLE_INFO[r]?.[0] || r).join(", ").toLowerCase()));
      const free = m.roles.filter(r => !used.includes(r));
      if (free.length > 1) acts.appendChild(btn("Utiliser pour tout", "btn-sm", (e) => withBusy(e.currentTarget, () => useModel(m.name, m.roles))));
      if (free.includes("coder") && free.length > 1) acts.appendChild(btn("Seulement pour le code", "btn-secondary btn-sm", (e) => withBusy(e.currentTarget, () => useModel(m.name, ["coder"]))));
      else if (free.length === 1) acts.appendChild(btn("Utiliser pour " + (ROLE_INFO[free[0]]?.[0] || free[0]).toLowerCase(), "btn-sm", (e) => withBusy(e.currentTarget, () => useModel(m.name, free))));
    } else if (m.needs_ollama) {
      acts.appendChild(mk("span", "hint", `Demande Ollama ${m.needs_ollama} : mets-le à jour en haut de la page.`));
    } else {
      const label = m.fit?.level === "trop" ? "Télécharger quand même" : "Télécharger";
      acts.appendChild(btn(label, m.fit?.level === "trop" ? "ghost-btn btn-sm" : "btn-sm", (e) => withBusy(e.currentTarget, async () => { say(await call("POST", "/models/pull", { name: m.name })); setTimeout(loadModels, 600); })));
    }
    c.appendChild(acts);
    return c;
  }

  function renderMachine(d) {
    const el = $("#mdl-machine");
    if (!el) return;
    el.innerHTML = "";
    const mc = d.machine || {};
    const bits = [];
    if (mc.gpu) bits.push([mc.gpu, `${Math.round(mc.vram_gb)} Go de mémoire graphique`]);
    if (mc.ram_gb) bits.push([`${Math.round(mc.ram_gb)} Go de RAM`, `${fmtGo(mc.ram_free_gb)} libres en ce moment`]);
    if (d.ollama_version) bits.push([`Ollama ${d.ollama_version}`, "moteur des modèles"]);
    bits.forEach(([a, b]) => { const s = mk("div", "mdl-mc"); s.append(mk("b", "", a), mk("span", "", b)); el.appendChild(s); });
  }

  function renderAlerts(d) {
    const el = $("#mdl-alerts");
    el.innerHTML = "";
    const lim = Object.entries(d.ctx_limit || {});
    if (lim.length) {
      const a = mk("div", "mdl-alert");
      const txt = mk("div");
      txt.append(mk("b", "", "Mémoire de travail réduite après un plantage"),
        mk("span", "", lim.map(([n, c]) => `${n} : ${Math.round(c / 1024)}K tokens (au lieu de ${Math.round((d.ctx_default || 32768) / 1024)}K)`).join(" · ") +
          ". Le moteur manquait de mémoire ; l'IA continue avec moins de contexte. Ferme les programmes qui utilisent la carte graphique puis remets par défaut."));
      a.append(txt, btn("Remettre par défaut", "btn-secondary btn-sm", (e) => withBusy(e.currentTarget, async () => { say(await call("POST", "/models/ctx-reset")); loadModels(); })));
      el.appendChild(a);
    }
    const needOllama = (d.catalog || []).find(m => m.needs_ollama);
    const up = d.ollama_update || {};
    if (needOllama || up.status === "running" || up.status === "error") {
      const a = mk("div", "mdl-alert" + (up.status === "error" ? " bad" : ""));
      const txt = mk("div");
      if (up.status === "running") txt.append(mk("strong", "", "Mise à jour d'Ollama en cours…"), mk("span", "", "Ollama redémarre tout seul à la fin. Laisse cette page ouverte."));
      else if (up.status === "error") txt.append(mk("strong", "", "La mise à jour d'Ollama a échoué"), mk("span", "", (up.message || "") + " Télécharge la dernière version sur ollama.com/download."));
      else txt.append(mk("strong", "", `Ollama ${d.ollama_version} est trop ancien pour Qwen 3.8`), mk("span", "", `Il faut la version ${needOllama.needs_ollama} ou plus récente. La mise à jour garde tes modèles.`));
      a.appendChild(txt);
      if (up.status !== "running") a.appendChild(btn("Mettre Ollama à jour", "btn-sm", (e) => withBusy(e.currentTarget, async () => { say(await call("POST", "/models/ollama-update")); loadModels(); })));
      else a.appendChild(mk("div", "mdl-dl-track indet small")).appendChild(mk("i"));
      el.appendChild(a);
    }
    const replacing = isPulling(d, d.best_python);
    (replacing ? [] : (d.warnings || [])).forEach(w => {
      const a = mk("div", "mdl-alert bad");
      const txt = mk("div");
      txt.append(mk("strong", "", `${w.model.split("/").pop()} (${fmtGo(w.size_gb)}) est trop gros pour ta machine`),
        mk("span", "", `${w.text}. « Configurer pour ma machine » passe à un modèle qui tient sur ta carte graphique.`));
      a.append(txt, btn("Configurer pour ma machine", "btn-sm", (e) => withBusy(e.currentTarget, setup)));
      el.appendChild(a);
    });
  }

  async function setup() {
    const r = await call("POST", "/models/setup", {});
    say(r);
    setTimeout(loadModels, 500);
  }

  function renderHero(d) {
    const el = $("#mdl-hero");
    el.innerHTML = "";
    const m = (d.catalog || []).find(x => x.name === d.best_python);
    if (!m) { el.hidden = true; return; }
    el.hidden = false;
    const everywhere = ["general", "coder"].every(r => (d.roles?.[r] || "").toLowerCase() === m.name.toLowerCase());
    const left = mk("div", "mdl-hero-main");
    left.append(mk("p", "mdl-hero-kicker", "Le meilleur modèle pour Python sur ta machine"));
    const h = mk("h2", "", m.title + " ");
    h.appendChild(mk("span", "", m.uncensored ? "non censuré" : "officiel"));
    left.append(h, mk("p", "mdl-hero-desc", m.desc));
    const stats = mk("div", "mdl-hero-stats");
    const facts = /Qwen 3\.8/.test(m.title) ? [["61,7", "SWE-bench Pro"], ["90,3", "LiveCodeBench v6"]] : [[m.kind === "moe" ? "MoE" : "Dense", m.variant]];
    [...facts, [fmtGo(m.size_gb), "à télécharger"], ["32K", "mots de contexte"]].forEach(([v, l]) => {
      const s = mk("div"); s.append(mk("b", "", v), mk("span", "", l)); stats.appendChild(s);
    });
    left.appendChild(stats);
    const right = mk("div", "mdl-hero-side");
    right.append(fitBadge(m.fit), memMap(m.size_gb, d.machine, false));
    const acts = mk("div", "mdl-hero-acts");
    const det = d.pull_detail?.[m.name];
    if (isPulling(d, m.name) || det?.status === "error") {
      acts.appendChild(pullBar(det));
      acts.appendChild(mk("p", "hint", "Les rôles basculeront tout seuls sur ce modèle à la fin du téléchargement."));
    } else if (everywhere && m.installed) {
      acts.append(mk("span", "sys-tag on big", "Utilisé pour tout : discussion, code et images"),
        btn("Mesurer la vitesse", "btn-secondary btn-sm", (e) => withBusy(e.currentTarget, async () => { say(await call("POST", "/models/benchmark", { name: m.name })); loadModels(); })));
      const b = d.benchmarks?.[m.name];
      if (b) acts.appendChild(mk("span", "hint", `${b.tokens_per_s} mots-machine par seconde`));
    } else {
      const go = btn(m.installed ? "Utiliser partout" : "Installer et utiliser partout", "mdl-hero-btn", (e) => withBusy(e.currentTarget, setup));
      acts.appendChild(go);
      if (m.needs_ollama) { go.disabled = true; acts.appendChild(mk("p", "mdl-hero-need", `Mets d'abord Ollama à jour (bouton orange en haut) : Qwen 3.8 demande la version ${m.needs_ollama}.`)); }
      const steps = mk("ul", "mdl-hero-steps");
      (d.plan?.steps || []).forEach(t => steps.appendChild(mk("li", "", t)));
      acts.appendChild(steps);
    }
    right.appendChild(acts);
    el.append(left, right);
  }
  // ============================ Réparer Docker ============================
  // Fenêtre ouverte depuis la VM (erreur), le Centre de contrôle ou la palette de commandes.
  let dockTimer = null;
  window.openDockerRepair = async (reason) => {
    document.querySelector(".dock-ov")?.remove();
    const ov = mk("div", "help-overlay visible dock-ov");
    const card = mk("div", "help-card dock-card");
    card.setAttribute("role", "dialog"); card.setAttribute("aria-modal", "true");
    const head = mk("div", "dock-head");
    head.append(mk("h2", "", "Réparer Docker"), mk("p", "hint", reason || "Docker fait tourner la sandbox et le bureau virtuel de l'IA. Je vérifie tout et je corrige ce qui peut l'être."));
    const list = mk("ul", "dock-checks");
    const steps = mk("ol", "dock-steps");
    const advice = mk("div", "dock-advice");
    const acts = mk("div", "power-actions");
    const close = btn("Fermer", "ghost-btn", () => { clearTimeout(dockTimer); ov.remove(); });
    const go = btn("Réparer", "", async () => { go.disabled = true; say(await call("POST", "/docker/repair", { build: true })); poll(); });
    acts.append(close, go);
    // « DockerDesktop/Wsl/CommandTimedOut » : WSL bloqué, réparable seul
    const wslBtn = btn("Réparer WSL", "ghost-btn", async () => {
      wslBtn.disabled = true; go.disabled = true;
      say(await call("POST", "/docker/wsl-repair")); poll();
    });
    wslBtn.title = "Pour l'erreur « DockerDesktop/Wsl/CommandTimedOut » : débloque WSL (fenêtre d'autorisation Windows)";
    acts.insertBefore(wslBtn, go);
    // Solution radicale : tout désinstaller et repartir de zéro (ou seulement désinstaller)
    const deep = mk("details", "dock-deep");
    deep.appendChild(mk("summary", "", "Solutions radicales : réinstaller ou désinstaller Docker"));
    const deepTxt = mk("p", "hint", "Réinstaller de zéro : arrête Docker et WSL, désinstalle Docker Desktop, efface sa machine Linux et ses réglages, " +
      "le réinstalle (winget), puis reconstruit les images de l'IA. Windows demandera ton autorisation. Tes fichiers, conversations et modèles ne sont pas touchés.");
    const keep = mk("label", "dock-keep");
    const keepBox = mk("input"); keepBox.type = "checkbox"; keepBox.checked = true;
    keep.append(keepBox, mk("span", "", "Effacer aussi la machine Linux et les réglages de Docker (recommandé quand rien ne marche)"));
    const deepActs = mk("div", "dock-deep-acts");
    const reinst = btn("Réinstaller Docker de zéro", "", async () => {
      if (!confirm("Désinstaller puis réinstaller Docker Desktop ? Ça prend 5 à 15 minutes et Windows va demander ton autorisation.")) return;
      say(await call("POST", "/docker/reinstall", { mode: "reinstall", remove_data: keepBox.checked })); poll();
    });
    const uninst = btn("Désinstaller Docker", "ghost-btn", async () => {
      if (!confirm("Désinstaller Docker Desktop ? La sandbox passera en mode local et le bureau virtuel sera indisponible.")) return;
      say(await call("POST", "/docker/reinstall", { mode: "uninstall", remove_data: keepBox.checked })); poll();
    });
    deepActs.append(reinst, uninst);
    deep.append(deepTxt, keep, deepActs);
    card.append(head, list, steps, advice, deep, acts);
    ov.appendChild(card);
    ov.addEventListener("click", (e) => { if (e.target === ov) close.click(); });
    document.body.appendChild(ov);
    const ICONS = { ok: "✓", fail: "✕", run: "", skip: "–" };
    function renderChecks(d) {
      list.innerHTML = "";
      d.checks.forEach(c => {
        const li = mk("li", c.ok ? "ok" : c.ok === null ? "unk" : "bad");
        li.append(mk("i", "", c.ok ? "✓" : c.ok === null ? "?" : "!"), mk("strong", "", c.label), mk("span", "", c.detail));
        if (!c.ok && c.fix) li.appendChild(mk("small", "", c.fix));
        list.appendChild(li);
      });
      if (d.ok && d.job?.status !== "running") { go.textContent = "Tout va bien"; go.disabled = true; }
    }
    function renderJob(j) {
      steps.innerHTML = ""; advice.innerHTML = "";
      (j.steps || []).forEach(s => {
        const li = mk("li", s.status);
        li.append(mk("i", "", ICONS[s.status] ?? ""), mk("strong", "", s.label), mk("span", "", s.detail || ""));
        steps.appendChild(li);
      });
      (j.advice || []).forEach(a => advice.appendChild(mk("p", "", a)));
      steps.hidden = !(j.steps || []).length;
      advice.hidden = !(j.advice || []).length;
    }
    async function poll() {
      clearTimeout(dockTimer);
      if (!document.body.contains(ov)) return;
      const j = await call("GET", "/docker/repair");
      renderJob(j);
      if (j.status === "running") { go.disabled = true; go.textContent = j.mode === "uninstall" ? "Désinstallation…" : j.mode === "reinstall" ? "Réinstallation…" : "Réparation…"; dockTimer = setTimeout(poll, 1500); return; }
      go.disabled = false; go.textContent = "Relancer la réparation"; wslBtn.disabled = false;
      const d = await call("GET", "/docker/diagnose");
      renderChecks(d);
      flagWsl(d);
      if (j.status === "reboot") toast("Redémarre le PC pour terminer la réparation, puis relance NoctysAI.", "info");
      if (j.status === "done" && d.ok) { toast("Docker est prêt : la sandbox et le bureau virtuel fonctionnent.", "success"); window.refreshVM?.(); }
    }
    // WSL bloqué détecté : le bouton « Réparer WSL » passe au premier plan
    function flagWsl(d) {
      const hung = (d.checks || []).some(c => c.id === "wsl_hung" && (c.ok === false || c.status === "fail"));
      wslBtn.className = hung ? "" : "ghost-btn";
      if (hung) wslBtn.textContent = "Réparer WSL (bloqué)";
    }
    list.appendChild(mk("li", "unk", "Diagnostic en cours…"));
    { const d0 = await call("GET", "/docker/diagnose"); renderChecks(d0); flagWsl(d0); }
    const j = await call("GET", "/docker/repair"); renderJob(j);
    if (j.status === "running") poll();
  };

  document.addEventListener("click", (e) => {
    const b = e.target.closest("#mdl-filter button");
    if (!b) return;
    localStorage.setItem("mdlFilter", b.dataset.f);
    loadModels();
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("#mdl-sort button");
    if (!b) return;
    localStorage.setItem("mdlSort", b.dataset.s);
    loadModels();
  });

  // « Choisir pour moi » : l'usage voulu → le meilleur modèle pour cette machine, avec la raison
  async function showPick(use) {
    const box = $("#mdl-pick-box");
    box.hidden = false;
    box.innerHTML = "";
    const head = mk("div", "mdl-pick-head");
    head.appendChild(mk("strong", "", "Pour quoi surtout ?"));
    const seg = mk("div", "seg-switch");
    Object.entries(USE_LABEL).forEach(([k, label]) => {
      const b = btn(label, k === use ? "on" : "", () => showPick(k));
      seg.appendChild(b);
    });
    const close = btn("Fermer", "ghost-btn btn-sm", () => { box.hidden = true; });
    head.append(seg, close);
    box.appendChild(head);
    if (!use) return;
    const out = mk("div", "mdl-pick-out", "Je compare les modèles pour ta machine…");
    box.appendChild(out);
    let r, inst;
    try {
      [r, inst] = await Promise.all([call("GET", `/models/best?use=${use}`), call("GET", `/models/best?use=${use}&installed=true`)]);
    } catch (e) { out.textContent = "Le serveur ne répond pas."; return; }
    out.innerHTML = "";
    if (!r.pick) { out.textContent = "Aucun modèle du catalogue ne tient bien sur cette machine pour cet usage."; return; }
    const card = mk("div", "mdl-pick-card");
    card.append(Logo.model(r.pick.name, 46));
    const t = mk("div", "mdl-pick-text");
    t.append(mk("strong", "", `${r.pick.title} · ${r.pick.variant}`), mk("p", "", r.why));
    card.appendChild(t);
    const acts = mk("div", "mdl-pick-acts");
    const installed = (inst.ranking || []).some(x => x.name === r.pick.name);
    if (installed) acts.appendChild(btn("Utiliser maintenant", "btn-sm", (e) => withBusy(e.currentTarget, () => useModel(r.pick.name, use === "code" ? ["coder"] : r.pick.roles.filter(x => x !== "embedding")))));
    else acts.appendChild(btn(`Télécharger (${fmtGo(r.pick.size_gb)})`, "btn-sm", (e) => withBusy(e.currentTarget, async () => { say(await call("POST", "/models/pull", { name: r.pick.name })); setTimeout(loadModels, 600); })));
    card.appendChild(acts);
    out.appendChild(card);
    if (!installed && inst.pick) out.appendChild(mk("p", "hint", `En attendant, parmi tes modèles installés, le meilleur pour « ${USE_LABEL[use]} » est ${inst.pick.title} (${inst.pick.variant}).`));
    const others = (r.ranking || []).slice(1, 4).map(x => `${x.title} ${x.variant} (${x.use_score})`).join(" · ");
    if (others) out.appendChild(mk("p", "hint", "Ensuite : " + others));
  }
  document.addEventListener("click", (e) => { if (e.target.closest("#mdl-pick")) showPick(localStorage.getItem("mdlSort") !== "best" && localStorage.getItem("mdlSort") || "chat"); });

  window.refreshModels = loadModels;  // l'onglet et le bouton « Télécharger » d'app.js appellent cette version

  // ======================= Raccourcis de dossiers (Fichiers) =======================
  async function shortcuts() {
    const panel = $("#panel-files");
    if (!panel || $(".files-shortcuts", panel)) return;
    const bar = mk("div", "files-shortcuts");
    bar.appendChild(mk("span", "hint", "Ouvrir dans l'Explorateur :"));
    let list = [];
    try { list = await call("GET", "/files/shortcuts"); } catch (_) {}
    const icons = { workspace: "▤", vm_shared: "⇄", uploads: "⤓", taches: "✓", projet: "◆", logs: "≡", memoire: "◈", plugins: "⧉" };
    list.forEach(s => {
      const b = btn(s.label, "btn-secondary btn-sm", (e) => withBusy(e.currentTarget, async () => say(await call("POST", "/files/open", { id: s.id }))), icons[s.id] || "▸");
      b.title = s.path;
      bar.appendChild(b);
    });
    panel.prepend(bar);
    panel.classList.add("has-shortcuts");
  }
  // Bouton « Afficher dans l'Explorateur » sur le fichier ouvert
  (() => {
    const actions = $(".preview-actions");
    if (!actions) return;
    const b = btn("Explorateur", "ghost-btn", async () => {
      const name = $("#preview-name")?.textContent?.trim();
      if (!name || name === "Sélectionne un fichier") return;
      say(await call("POST", "/files/open", { path: name.replace(/^workspace\//, "") }));
    });
    b.id = "preview-reveal";
    b.title = "Montrer ce fichier dans l'Explorateur Windows";
    actions.prepend(b);
  })();

  // ================================ VM ================================
  $("#vm-info")?.addEventListener("click", (e) => withBusy(e.currentTarget, async () => {
    const box = $("#vm-info-box");
    const r = await call("GET", "/vm/info");
    box.textContent = r.result || r.error;
    box.hidden = false;
  }));
  $("#vm-reset")?.addEventListener("click", (e) => {
    const wipe = confirm("Remettre la VM à neuf ?\n\nOK : efface aussi le dossier personnel (/root : réglages, sessions du navigateur).\nAnnuler : garde le dossier personnel.\n\nLe dossier partagé vm_shared n'est jamais touché.");
    if (!confirm(wipe ? "Tout effacer dans la VM (sauf vm_shared) ?" : "Recréer la VM en gardant le dossier personnel ?")) return;
    withBusy(e.currentTarget, async () => { say(await call("POST", "/vm/reset", { wipe_home: wipe })); if (typeof refreshVM === "function") refreshVM(); });
  });
  $("#vm-popout")?.addEventListener("click", async () => {
    const s = await call("GET", "/vm/status");
    if (!s.running) return toast("Démarre d'abord la VM.", "error");
    window.open(s.vnc_web_url, "vm-ia", "width=1640,height=960");
  });

  // ======================= Stockage, mises à jour, sauvegarde (Réglages) =======================
  (() => {
    const inner = $("#panel-settings .panel-inner");
    if (!inner) return;
    const fmtB = (b) => b >= 1e9 ? (b / 1e9).toFixed(1).replace(".", ",") + " Go" : b >= 1e6 ? Math.round(b / 1e6) + " Mo" : Math.round((b || 0) / 1e3) + " Ko";
    const when = (t) => new Date(t * 1000).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    const wrap = mk("section", "care");
    wrap.appendChild(mk("h2", "", "Stockage, mises à jour et transfert"));
    const grid = mk("div", "care-grid");
    wrap.appendChild(grid);
    inner.appendChild(wrap);

    // ---------- Stockage ----------
    const stor = mk("article", "care-card care-storage");
    grid.appendChild(stor);
    let storTimer = null;
    async function loadStorage() {
      let d;
      try { d = await call("GET", "/storage"); } catch (_) { return; }
      stor.innerHTML = "";
      stor.append(mk("h3", "", "Où sont tes données"),
        mk("p", "hint", "Le code reste dans le dossier de l'IA ; tes données et tes modèles peuvent vivre sur un autre disque."));
      const total = d.data_bytes + d.models_bytes || 1;
      const bar = mk("div", "care-bar");
      const legend = mk("div", "care-legend");
      [["Données", d.data_bytes, "d"], ["Modèles", d.models_bytes, "m"]].forEach(([l, v, c]) => {
        const i = mk("i", "seg-" + c); i.style.width = (100 * v / total) + "%"; bar.appendChild(i);
        const g = mk("span", "lg-" + c); g.append(mk("b", "", l), document.createTextNode(" " + fmtB(v))); legend.appendChild(g);
      });
      stor.append(bar, legend);
      const where = mk("dl", "care-where");
      [["Données", d.data_dir + (d.default ? "  (dossier de l'IA)" : "")], ["Modèles", d.models_dir]].forEach(([k, v]) => {
        where.append(mk("dt", "", k), mk("dd", "", v));
      });
      stor.appendChild(where);
      const det = mk("details", "care-parts");
      det.appendChild(mk("summary", "", "Détail des données"));
      d.parts.forEach(p => { const r = mk("div"); r.append(mk("span", "", p.label), mk("b", "", fmtB(p.bytes))); det.appendChild(r); });
      stor.appendChild(det);
      const job = d.job || {};
      if (job.status === "running") {
        const box = mk("div", "mdl-dl");
        const tr = mk("div", "mdl-dl-track"); const f = mk("i"); f.style.width = (100 * job.done / (job.total || 1)) + "%"; tr.appendChild(f);
        const line = mk("div", "mdl-dl-line"); line.append(mk("span", "", job.current || "Copie…"), mk("b", "", `${fmtB(job.done)} sur ${fmtB(job.total)}`));
        box.append(tr, line);
        stor.append(mk("strong", "care-state", "Déplacement en cours : ne ferme pas l'IA."), box);
        clearTimeout(storTimer); storTimer = setTimeout(loadStorage, 1000);
        return;
      }
      if (job.status === "error") stor.appendChild(mk("p", "care-err", "Le déplacement a échoué : " + (job.error || "") + ". Rien n'a été basculé, tes données sont intactes."));
      if (job.status === "done") stor.appendChild(mk("p", "care-ok", "Déplacement terminé. L'IA redémarre au nouvel emplacement si les données ont bougé."));
      // Choisir un nouvel emplacement
      const form = mk("div", "care-move");
      const input = mk("input"); input.type = "text"; input.placeholder = "Nouvel emplacement, ex. D:\\NoctysAI"; input.spellcheck = false;
      const drives = mk("div", "care-drives");
      call("GET", "/storage/drives").then(r => (r.drives || []).forEach(dv => {
        const b = mk("button", "care-drive"); b.type = "button";
        b.append(mk("b", "", dv.path.replace(/\\$/, "")), mk("span", "", fmtB(dv.free) + " libres"));
        b.addEventListener("click", () => { input.value = dv.path.replace(/[\\/]$/, "") + r.separator + "NoctysAI"; check(); });
        drives.appendChild(b);
      })).catch(() => {});
      const what = mk("div", "care-what");
      const opt = (label, val, on, size) => { const l = mk("label", "quality-toggle"); const c = mk("input"); c.type = "checkbox"; c.value = val; c.checked = on; l.append(c, mk("span", "", `${label} (${fmtB(size)})`)); what.appendChild(l); return c; };
      opt("Mes données", "data", true, d.data_bytes); opt("Les modèles", "models", true, d.models_bytes);
      const info = mk("p", "hint care-info");
      const go = btn("Déplacer", "", async () => {
        const picks = [...what.querySelectorAll("input:checked")].map(c => c.value);
        if (!picks.length) return toast("Coche au moins une chose à déplacer.", "error");
        if (!confirm(`Copier ${picks.length > 1 ? "ces éléments" : "cet élément"} vers ${input.value} ?\nLa copie est vérifiée avant de basculer, et l'ancienne est gardée jusqu'à ce que tu la supprimes.`)) return;
        say(await call("POST", "/storage/move", { path: input.value, what: picks }));
        loadStorage();
      });
      go.disabled = true;
      async function check() {
        go.disabled = true; info.textContent = "";
        if (!input.value.trim()) return;
        const r = await call("POST", "/storage/check", { path: input.value });
        if (!r.ok) { info.textContent = r.error; info.className = "hint care-info bad"; return; }
        info.textContent = `${fmtB(r.free)} libres à cet endroit.`; info.className = "hint care-info good";
        go.disabled = false;
      }
      input.addEventListener("change", check);
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") check(); });
      form.append(mk("h4", "", "Changer d'emplacement"), drives, input, what, info, go);
      stor.appendChild(form);
      if (d.old_copies?.length) {
        const old = mk("div", "care-old");
        old.appendChild(mk("h4", "", "Anciennes copies"));
        d.old_copies.forEach(c => {
          const r = mk("div");
          r.append(mk("span", "", `${c.label} : ${c.path}`), btn("Supprimer", "ghost-btn btn-sm", async () => {
            if (!confirm(`Supprimer définitivement ${c.path} ? Ta copie actuelle n'est pas touchée.`)) return;
            say(await call("POST", "/storage/old/delete", { path: c.path })); loadStorage();
          }));
          old.appendChild(r);
        });
        stor.appendChild(old);
      }
    }

    // ---------- Mises à jour ----------
    const upd = mk("article", "care-card care-update");
    grid.appendChild(upd);
    async function loadUpdates() {
      let d;
      try { d = await call("GET", "/update"); } catch (_) { return; }
      upd.innerHTML = "";
      const head = mk("div", "care-version");
      head.append(mk("span", "", "Version installée"), mk("b", "", d.version));
      upd.append(mk("h3", "", "Mises à jour"), head,
        mk("p", "hint", "Seul le code change. Tes données, l'environnement Python et les modèles restent en place ; seules les dépendances modifiées sont réinstallées."));
      if (d.last) {
        const c = d.last.changed || {};
        const re = [c["requirements.txt"] && "bibliothèques Python", (c.sandbox || c.vm_sandbox) && "images Docker"].filter(Boolean);
        upd.appendChild(mk("p", "care-last", `Dernière mise à jour : ${d.last.version}, le ${when(d.last.date)}. ${d.last.written} fichiers changés, ${d.last.removed} retirés. ${re.length ? "Réinstallé : " + re.join(", ") + "." : "Rien à réinstaller."}`));
      }
      if (window.Updates) upd.appendChild(btn("Centre des mises à jour (automatiques, nouveautés, retour arrière)", "primary", () => window.Updates.center(), "⬆"));
      const file = mk("input"); file.type = "file"; file.accept = ".zip"; file.hidden = true;
      const pick = btn("Installer une mise à jour (zip)…", "", () => file.click(), "⤒");
      file.addEventListener("change", async () => {
        const f = file.files[0]; file.value = "";
        if (!f) return;
        if (!confirm(`Installer ${f.name} ? L'IA va se fermer pendant la mise à jour puis revenir toute seule.`)) return;
        pick.disabled = true; pick.textContent = "Envoi…";
        const res = await fetch("/update/upload", { method: "POST", body: await f.arrayBuffer() });
        say(await res.json());
        pick.disabled = false; pick.textContent = "Installer une mise à jour (zip)…";
      });
      upd.append(pick, file);
      // GitHub
      const gh = mk("div", "care-gh");
      const repo = mk("input"); repo.type = "text"; repo.placeholder = "propriétaire/dépôt sur GitHub (facultatif)"; repo.value = d.source?.github || "";
      const save = btn("Enregistrer", "btn-secondary btn-sm", async () => { say(await call("POST", "/update/source", { github: repo.value })); loadUpdates(); });
      gh.append(mk("h4", "", "Depuis GitHub"), repo, save);
      if (d.source?.github) {
        const out = mk("div", "care-gh-out");
        const chk = btn("Vérifier", "btn-secondary btn-sm", async () => {
          const r = await call("POST", "/update/github/check");
          out.innerHTML = "";
          if (r.error) return out.appendChild(mk("p", "care-err", r.error));
          out.append(mk("p", "", `Dernière version publiée : ${r.tag}${r.name && r.name !== r.tag ? " (" + r.name + ")" : ""}${(r.version ? !r.newer : r.tag === d.version) ? " : c'est celle que tu as." : "."}`));
          if (r.notes) out.appendChild(mk("pre", "care-notes", r.notes));
          if (r.version ? r.newer : r.tag !== d.version) out.appendChild(btn("Installer " + r.tag, "btn-sm", async () => say(await call("POST", "/update/github/install"))));
        });
        gh.append(chk, out);
      }
      upd.appendChild(gh);
      if (d.backups?.length) {
        const bk = mk("div", "care-old");
        bk.appendChild(mk("h4", "", "Revenir en arrière"));
        d.backups.forEach(b => {
          const r = mk("div");
          r.append(mk("span", "", `${b.name.replace(/^avant-/, "").replace(/-\d{8}-\d{6}\.zip$/, "")} · sauvegardée le ${when(b.date)}`),
            btn("Restaurer ce code", "ghost-btn btn-sm", async () => {
              if (!confirm("Remettre ce code ? Tes données ne sont pas touchées. L'IA va redémarrer.")) return;
              say(await call("POST", "/update/rollback", { name: b.name }));
            }));
          bk.appendChild(r);
        });
        upd.appendChild(bk);
      }
    }

    // ---------- Ouverture : application ou navigateur ----------
    const open = mk("article", "care-card care-open");
    grid.appendChild(open);
    open.append(mk("h3", "", "Ouverture de l'IA"),
      mk("p", "hint", "L'icône « NoctysAI » ouvre l'interface dans sa propre fenêtre (comme une application), ou dans un onglet de ton navigateur habituel."));
    const sw = mk("div", "seg-switch");
    [["app", "Application"], ["navigateur", "Navigateur"]].forEach(([v, l]) => {
      const b = mk("button", "", l); b.type = "button"; b.dataset.f = v;
      b.addEventListener("click", async () => { say(await call("POST", "/ui/mode", { mode: v })); sw.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); });
      sw.appendChild(b);
    });
    open.appendChild(sw);
    call("GET", "/ui/mode").then(r => sw.querySelectorAll("button").forEach(x => x.classList.toggle("on", x.dataset.f === r.mode))).catch(() => {});

    // ---------- Sauvegarde et transfert ----------
    const bak = mk("article", "care-card care-backup");
    grid.appendChild(bak);
    bak.append(mk("h3", "", "Sauvegarde et transfert vers un autre PC"),
      mk("p", "hint", "Un seul .zip avec la mémoire, les conversations, les règles, les comptes (chiffrés), les skills, les plugins, les tâches et les réglages. Sur l'autre PC : installe l'IA, puis « Restaurer »."));
    const row = mk("div", "sys-inline");
    const dl = btn("Télécharger une sauvegarde", "", () => { window.location.href = "/backup"; }, "⤓");
    const file = mk("input"); file.type = "file"; file.accept = ".zip"; file.hidden = true;
    const up = btn("Restaurer…", "btn-secondary", () => file.click(), "⤒");
    file.addEventListener("change", async () => {
      if (!file.files[0]) return;
      if (!confirm("Restaurer cette sauvegarde ? Les fichiers actuels du même nom seront remplacés.")) return;
      const res = await fetch("/backup/restore", { method: "POST", body: await file.files[0].arrayBuffer() });
      say(await res.json());
      file.value = "";
    });
    row.append(dl, up, file);
    bak.append(row, mk("p", "hint", "Les modèles ne sont pas dans la sauvegarde (plusieurs Go) : l'onglet Modèles les retélécharge d'un clic, ou copie leur dossier."));

    const panel = $("#panel-settings");
    const refresh = () => { if (panel.classList.contains("active")) { loadStorage(); loadUpdates(); } };
    new MutationObserver(refresh).observe(panel, { attributes: true, attributeFilter: ["class"] });
    refresh();
  })();

  // ================================ Voix : dictée et lecture ================================
  (() => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const input = $("#input");
    const anchor = $("#prompts-btn");
    if ((SR || window.MediaRecorder) && input && anchor) {
      const mic = mk("button", "icon-btn mic-btn", "");
      mic.type = "button";
      mic.title = "Dicter (clique, parle, reclique pour finir)";
      mic.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/></svg>';
      anchor.after(mic);
      let rec = null, base = "", wrec = null;
      mic.addEventListener("click", async () => {
        // Dictée locale (Whisper sur ce PC) : clique, parle, reclique (ou fais une pause) → transcription
        if (window.LocalSTT && LocalSTT.enabled()) {
          if (wrec) { wrec.stop(); return; }
          base = input.value ? input.value.replace(/\s*$/, " ") : "";
          try {
            wrec = LocalSTT.record({ silenceMs: 1800, onLevel: (v) => mic.style.setProperty("--lvl", v.toFixed(2)) });
            mic.classList.add("on"); mic.title = "J'écoute… reclique pour finir";
            const blob = await wrec.done;
            mic.classList.remove("on"); mic.classList.add("busy"); mic.title = "Transcription sur ton PC…";
            const text = await LocalSTT.transcribe(blob);
            if (text) { input.value = base + text; input.dispatchEvent(new Event("input")); }
          } catch (e) { toast(/Permission|NotAllowed/i.test(e.name || e.message) ? "Autorise le micro pour dicter." : e.message, "error"); }
          finally { wrec = null; mic.classList.remove("on", "busy"); mic.title = "Dicter (clique, parle, reclique pour finir)"; input.focus(); }
          return;
        }
        if (!SR) { toast("Dictée indisponible dans ce navigateur : choisis « Whisper (sur ce PC) » dans le Studio voix.", "error"); return; }
        if (rec) { rec.stop(); return; }
        rec = new SR();
        rec.lang = "fr-FR"; rec.interimResults = true; rec.continuous = true;
        base = input.value ? input.value.replace(/\s*$/, " ") : "";
        rec.onresult = (e) => {
          let text = "";
          for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
          input.value = base + text;
          input.dispatchEvent(new Event("input"));
        };
        rec.onend = () => { rec = null; mic.classList.remove("on"); input.focus(); };
        rec.onerror = (e) => { if (e.error !== "no-speech") toast("Dictée impossible : " + e.error, "error"); };
        rec.start();
        mic.classList.add("on");
      });
    }
    // Lecture à voix haute des réponses (voix naturelles de Windows/Edge)
    if (!("speechSynthesis" in window)) return;
    const pickVoice = () => {
      const v = speechSynthesis.getVoices().filter(x => /^fr/i.test(x.lang));
      return v.find(x => /natural|online/i.test(x.name)) || v[0] || null;
    };
    const clean = (t) => t.replace(/```[\s\S]*?```/g, " (bloc de code) ").replace(/[#*_>`|~]/g, " ").replace(/https?:\/\/\S+/g, "lien").replace(/\s+/g, " ").trim();
    const addSpeak = (wrap) => {
      if (window.Speech) return;   // remplacé par le bouton haut-parleur de messages.js (voix au choix, lecture auto)
      const actions = wrap.querySelector(".msg-actions");
      if (!actions || actions.querySelector(".speak-btn")) return;
      const b = mk("button", "speak-btn", "Lire");
      b.type = "button";
      b.title = "Lire à voix haute";
      b.addEventListener("click", () => {
        const was = b.classList.contains("on");
        speechSynthesis.cancel();
        document.querySelectorAll(".speak-btn.on").forEach(x => { x.classList.remove("on"); x.textContent = "Lire"; });
        if (was) return;
        const bubble = wrap.querySelector(".bubble") || wrap;
        const u = new SpeechSynthesisUtterance(clean(bubble.dataset.raw || bubble.innerText || ""));
        u.lang = "fr-FR";
        const v = pickVoice(); if (v) u.voice = v;
        u.onend = () => { b.classList.remove("on"); b.textContent = "Lire"; };
        b.classList.add("on");
        b.textContent = "Stop";
        speechSynthesis.speak(u);
      });
      const stats = actions.querySelector(".msg-stats");
      if (stats) { actions.insertBefore(b, stats); return; }
      actions.appendChild(b);
    };
    const chatEl = $("#chat");
    if (chatEl) {
      let queued = false;
      new MutationObserver(() => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => { queued = false; chatEl.querySelectorAll(".msg-wrap.agent").forEach(addSpeak); });
      }).observe(chatEl, { childList: true });
    }
  })();

  // ================================ Rafraîchissements ================================
  function onTab(tab) {
    clearInterval(ctlTimer); clearInterval(sysTimer); ctlTimer = sysTimer = null;
    if (tab === "control") { loadControl(); ctlTimer = setInterval(() => isActive("control") && loadControl(), 5000); }
    if (tab === "system") { poll(); if (!$("#sys-diag").childElementCount) loadDiag(); sysTimer = setInterval(() => isActive("system") && poll(), 2500); }
    if (tab === "files") shortcuts();
  }
  document.querySelectorAll(".rail-btn").forEach(b => b.addEventListener("click", () => onTab(b.dataset.tab)));
  const current = document.querySelector(".rail-btn.active");
  if (current) onTab(current.dataset.tab);
})();
