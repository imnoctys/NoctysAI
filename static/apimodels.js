// ===================================================================================
// Modèles → « Par API » : les modèles en ligne (Z.ai GLM, OpenRouter, Groq, Gemini, Mistral, Cerebras,
// NVIDIA, GitHub Models, OpenCode Zen, DeepSeek, OpenAI, Claude…). Pour chaque fournisseur : créer un
// compte, obtenir la clé (liens directs + étapes), coller la clé (chiffrée sur ce PC), tester, choisir un
// modèle. Un modèle par API s'utilise ensuite exactement comme un modèle local.
// ===================================================================================
(function () {
  const view = document.getElementById("mdl-api");
  if (!view) return;
  const tabs = document.querySelectorAll(".mdl-tabs [data-t]");
  const local = document.getElementById("mdl-local");
  let data = { providers: [] }, filter = "all";
  const FREE = { oui: ["Gratuit", "free"], "crédits": ["Crédits offerts", "credits"], non: ["Payant", "paid"], "?": ["Perso", "paid"] };

  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  async function call(method, url, body) {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: body ? JSON.stringify(body) : undefined });
    return r.json();
  }
  const pinned = () => { try { return JSON.parse(localStorage.getItem("apiPinned") || "[]"); } catch (_) { return []; } };
  const pin = (full) => { const p = pinned().filter(x => x !== full); p.unshift(full); localStorage.setItem("apiPinned", JSON.stringify(p.slice(0, 12))); };
  const UNC2 = /uncensor|abliterat|dolphin|venice|lexi|amoral|unfiltered|unaligned|nsfw|josiefied|tiger-gemma|wizard-?vicuna|samantha|lumimaid|noromaid|euryale|stheno|cydonia|rocinante|mythomax|anubis|fimbulvetr/i;
  const UNC1 = /hermes|nous|grok|magnum|midnight|celeste|eva-|sao10k|thedrummer|anthracite|mancer|neversleep|undi95|gryphe|sophosympatheia|inflatebot|mistral-nemo|qwq|deepseek-r1|kimi|glm-4/i;
  const uncLevel = (id) => (UNC2.test(id) ? 2 : UNC1.test(id) ? 1 : 0);
  const UNC_LABEL = { 2: ["Non censuré", "unc2"], 1: ["Peu filtré", "unc1"] };
  window.ApiModels = { pinned, providerName: (id) => (data.providers.find(p => p.id === id) || {}).name || id, isUncensored: (id) => uncLevel(id) > 0, uncLevel };

  function show(which) {
    tabs.forEach(t => t.setAttribute("aria-selected", String(t.dataset.t === which)));
    view.hidden = which !== "api";
    local.hidden = which === "api";
    localStorage.setItem("mdlView", which);
    if (which === "api") load();
  }
  tabs.forEach(t => t.addEventListener("click", () => show(t.dataset.t)));
  // Coller une clé n'importe où dans l'onglet « Par API » : elle est reconnue et enregistrée
  document.addEventListener("paste", async (e) => {
    if (view.hidden || !view.offsetParent) return;
    if (e.target && /input|textarea/i.test(e.target.tagName)) return;
    const text = (e.clipboardData || window.clipboardData)?.getData("text") || "";
    if (text.trim().length < 20) return;
    const r = await call("POST", "/apimodels/paste", { text });
    toast(r.result || r.error, r.ok ? "success" : "error");
    if (r.ok) load();
  });
  window.addEventListener("agent-ui", (e) => {
    const d = e.detail || {};
    if (d.action === "apikey_saved") {
      toast(`Clé ${(window.ApiModels && window.ApiModels.providerName(d.provider)) || d.provider} enregistrée${d.ok ? " et testée ✓" : " (test à refaire)"}.`, d.ok ? "success" : "info");
      if (!view.hidden) load();
    }
  });

  async function load() {
    try { data = await call("GET", "/apimodels"); } catch (_) { view.innerHTML = ""; view.appendChild(el("p", "hint", "Le serveur ne répond pas.")); return; }
    render();
  }

  // ---------- Tous les modèles des fournisseurs connectés, triables ----------
  let allState = { sort: localStorage.getItem("apiAllSort") || "unc", unc: false, free: false, q: "" };
  function allModels() {
    const box = el("section", "api-all");
    const connected = (data.providers || []).filter(p => p.has_key && p.enabled);
    const h = el("div", "api-all-head");
    h.append(el("h4", "", "Tous les modèles de tes fournisseurs connectés"));
    if (!connected.length) {
      box.append(h, el("p", "hint", "Connecte au moins un fournisseur ci-dessous (Z.ai, OpenRouter, Groq… souvent gratuits) : tous leurs modèles apparaîtront ici, triables par « non censuré »."));
      return box;
    }
    const ctl = el("div", "api-all-ctl");
    const q = el("input", "tg-search"); q.type = "search"; q.placeholder = "Rechercher dans tous les modèles…"; q.value = allState.q;
    const sort = el("select", "api-sort");
    [["unc", "Non censurés d'abord"], ["free", "Gratuits d'abord"], ["ctx", "Plus grand contexte"], ["provider", "Par fournisseur"], ["name", "Nom (A → Z)"]]
      .forEach(([v, t]) => { const o = el("option", "", t); o.value = v; sort.appendChild(o); });
    sort.value = allState.sort;
    const chip = (key, label) => { const b = el("button", "tg-chip" + (allState[key] ? " on" : ""), label); b.type = "button";
      b.addEventListener("click", () => { allState[key] = !allState[key]; b.classList.toggle("on", allState[key]); fetchAll(); }); return b; };
    ctl.append(q, sort, chip("unc", "Non censurés seulement"), chip("free", "Gratuits seulement"));
    const counts = el("p", "hint api-all-counts");
    const table = el("div", "api-all-list");
    box.append(h, ctl, counts, table);
    let timer = null;
    async function fetchAll() {
      table.innerHTML = ""; table.appendChild(el("p", "hint", "Chargement des listes des fournisseurs…"));
      let r;
      try { r = await call("GET", `/apimodels/all?sort=${allState.sort}&uncensored=${allState.unc}&free_only=${allState.free}&q=${encodeURIComponent(allState.q)}`); }
      catch (_) { r = { items: [], counts: {} }; }
      const c = r.counts || {};
      counts.textContent = `${c.total || 0} modèles · ${c.unc2 || 0} non censurés · ${c.unc1 || 0} peu filtrés · ${c.free || 0} gratuits — fournisseurs : ${(r.providers || []).join(", ")}`;
      table.innerHTML = "";
      (r.items || []).slice(0, 300).forEach(m => {
        const row = el("div", "api-model api-all-row");
        const prov = el("span", "api-prov", m.provider_name);
        if (window.Logo) row.appendChild(Logo.model(m.id, 22));
        row.append(el("code", "", m.id), prov);
        if (m.unc) { const [t, cl] = UNC_LABEL[m.unc]; row.appendChild(el("span", "api-unc " + cl, t)); }
        if (m.free) row.appendChild(el("span", "api-free free", "gratuit"));
        if (m.ctx) row.appendChild(el("span", "api-ctx", Math.round(m.ctx / 1000) + "k"));
        const use = el("button", "btn-sm", "Utiliser"); use.type = "button";
        use.addEventListener("click", async () => {
          for (const role of ["general", "coder"]) await call("POST", "/models/role", { role, model_name: m.full });
          pin(m.full); toast(`${m.id} (${m.provider_name}) répond maintenant.`, "success");
        });
        row.appendChild(use);
        table.appendChild(row);
      });
      if (!(r.items || []).length) table.appendChild(el("p", "hint", "Aucun modèle ne correspond."));
    }
    q.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { allState.q = q.value; fetchAll(); }, 250); });
    sort.addEventListener("change", () => { allState.sort = sort.value; localStorage.setItem("apiAllSort", sort.value); fetchAll(); });
    fetchAll();
    return box;
  }

  // ---------- Démarrage express : les meilleures API gratuites, une par une, en quelques clics ----------
  const EXPRESS = ["groq", "openrouter", "gemini", "cerebras", "mistral", "github"];
  let xp = { i: -1, armed: false };
  function express() {
    const list = EXPRESS.map(id => data.providers.find(p => p.id === id)).filter(Boolean);
    const done = list.filter(p => p.has_key).length;
    const box = el("section", "api-express" + (done === list.length ? " done" : ""));
    const top = el("div", "api-x-top");
    const tt = el("div"); tt.append(el("h3", "", done === list.length ? "✓ Toutes les API gratuites sont branchées" : "⚡ Démarrage express : les API gratuites en 2 minutes"),
      el("p", "hint", `Pour chaque service : « Ouvrir » → crée une clé (souvent « Continuer avec Google ») → copie-la → reviens ici : elle est reconnue, testée et branchée toute seule. ${done}/${list.length} branchées.`));
    const bar = el("i", "api-x-bar"); const fill = el("u"); fill.style.width = (100 * done / Math.max(1, list.length)) + "%"; bar.appendChild(fill);
    top.append(tt);
    box.append(top, bar);
    const steps = el("div", "api-x-steps");
    list.forEach((p, i) => {
      const st = el("div", "api-x-step" + (p.has_key ? " ok" : "") + (xp.i === i ? " cur" : ""));
      st.append(Logo.tile(p.logo || "", p.name, 30));
      const tx = el("div", "api-x-tx"); tx.append(el("b", "", p.name), el("small", "", p.has_key ? "branché ✓" : (p.desc || "").split(".")[0].slice(0, 70)));
      st.appendChild(tx);
      if (!p.has_key) {
        const go = el("a", "btn-sm", xp.i === i && xp.armed ? "Clé copiée ? Reviens ici" : "Ouvrir ↗"); go.href = p.keys || p.signup || "#"; go.target = "_blank"; go.rel = "noopener";
        go.addEventListener("click", () => { xp = { i, armed: true }; setTimeout(render, 50); });
        st.appendChild(go);
      }
      steps.appendChild(st);
    });
    box.appendChild(steps);
    const missing = list.filter(p => !p.has_key);
    if (missing.length) {
      const ai = el("button", "btn-secondary btn-sm api-x-ai", "Ou laisse l'IA tout faire avec ton compte Google (dans sa VM)"); ai.type = "button";
      ai.addEventListener("click", async () => {
        const d = await call("GET", "/browser/profiles").catch(() => ({}));
        const prof = (d.profiles || []).find(x => x.google_info);
        if (!prof) { toast("Crée d'abord un profil du navigateur avec ton compte Google (onglet Comptes → Profils du navigateur).", "error"); document.querySelector('.rail-btn[data-tab="accounts"]')?.click(); return; }
        const msgs = [];
        for (const p of missing) { const r = await call("POST", "/apimodels/autokey", { provider: p.id, account_id: "profile:" + prof.id }); if (r.message) msgs.push(r.message); }
        document.querySelector('.rail-btn[data-tab="chat"]')?.click();
        const inp = document.getElementById("input");
        inp.value = `Branche-moi ces ${missing.length} API gratuites l'une après l'autre (${missing.map(p => p.name).join(", ")}). Pour chacune :\n\n` + msgs.map((m, k) => `--- ${k + 1}. ${missing[k].name} ---\n${m}`).join("\n\n");
        inp.dispatchEvent(new Event("input"));
        if (typeof send === "function") send();
      });
      box.appendChild(ai);
    }
    return box;
  }
  window.addEventListener("focus", async () => {
    if (!xp.armed || view.hidden) return;
    const list = EXPRESS.map(id => data.providers.find(p => p.id === id)).filter(Boolean);
    const p = list[xp.i]; if (!p) return;
    let text = ""; try { text = await navigator.clipboard.readText(); } catch (_) { return; }
    if (!text || text.trim().length < 16) return;
    const r = await call("POST", "/apimodels/paste", { text, provider: p.id });
    if (r.ok) {
      toast(`${p.name} branché ✓`, "success"); try { await navigator.clipboard.writeText(""); } catch (_) {}
      const next = list.findIndex((q, k) => k > xp.i && !q.has_key);
      xp = { i: next, armed: false };
      await load();
    } else if (r.error || r.result) toast(r.error || r.result, "error");
  });

  function render() {
    view.innerHTML = "";
    const head = el("div", "api-head");
    const intro = el("div", "api-intro");
    intro.append(el("h3", "", "Des modèles en ligne, à côté de tes modèles locaux"),
      el("p", "", "Utile quand ta carte graphique ne suffit pas, ou pour les très gros modèles. Ce que tu écris part chez le fournisseur choisi : garde les modèles locaux pour le privé. Tes clés restent chiffrées sur ce PC, l'IA ne les voit jamais."));
    const chips = el("div", "tg-chips");
    [["all", "Tous"], ["free", "Gratuits"], ["on", "Connectés"]].forEach(([k, label]) => {
      const b = el("button", "tg-chip" + (filter === k ? " on" : ""), label); b.type = "button";
      b.addEventListener("click", () => { filter = k; render(); });
      chips.appendChild(b);
    });
    head.append(intro, chips);
    view.appendChild(head);
    if (window.Secours) { const slot = el("div"); view.appendChild(slot); window.Secours.panel().then(p => slot.replaceWith(p)); }
    view.appendChild(express());
    view.appendChild(allModels());
    const groups = {};
    data.providers.forEach(p => {
      if (filter === "free" && !["oui", "crédits"].includes(p.free)) return;
      if (filter === "on" && !(p.has_key && p.enabled)) return;
      (groups[p.group] = groups[p.group] || []).push(p);
    });
    Object.entries(groups).forEach(([g, list]) => {
      const sec = el("section", "api-group");
      sec.appendChild(el("h4", "", g));
      const grid = el("div", "api-grid");
      list.forEach(p => grid.appendChild(card(p)));
      sec.appendChild(grid);
      view.appendChild(sec);
    });
    // API perso (compatible OpenAI)
    const custom = el("details", "api-custom");
    custom.appendChild(el("summary", "", "Ajouter une autre API compatible OpenAI"));
    const form = el("div", "inline-form");
    const nm = el("input"); nm.placeholder = "Nom (ex. mon serveur)";
    const url = el("input"); url.placeholder = "Adresse (ex. https://mon-serveur/v1)";
    const add = el("button", "", "Ajouter"); add.type = "button";
    add.addEventListener("click", async () => { const r = await call("POST", "/apimodels/custom", { name: nm.value, base_url: url.value }); toast(r.result || r.error, r.error ? "error" : "success"); load(); });
    form.append(nm, url, add);
    custom.appendChild(form);
    view.appendChild(custom);
  }

  function card(p) {
    const c = el("button", "api-card" + (p.has_key && p.enabled ? " on" : ""));
    c.type = "button";
    const top = el("div", "api-card-top");
    top.append(Logo.tile(p.logo || "", p.name, 38));
    const t = el("div", "api-card-title");
    t.append(el("strong", "", p.name), el("span", "api-free " + FREE[p.free || "?"][1], FREE[p.free || "?"][0]));
    top.appendChild(t);
    c.append(top, el("p", "", p.desc));
    c.appendChild(el("span", "api-state", p.has_key && p.enabled ? "Connecté" : p.has_key ? "Clé enregistrée, à tester" : "Pas encore connecté"));
    c.addEventListener("click", () => openProvider(p));
    return c;
  }

  // ---------- fenêtre d'un fournisseur : compte, clé, test, modèles ----------
  function openProvider(p) {
    const ov = el("div", "palette-overlay visible api-modal");
    const box = el("div", "api-box");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", p.name);
    const close = () => ov.remove();
    ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
    document.addEventListener("keydown", function esc(e) { if (e.key === "Escape") { close(); document.removeEventListener("keydown", esc); } });
    const head = el("div", "api-box-head");
    head.append(Logo.tile(p.logo || "", p.name, 46));
    const ht = el("div");
    ht.append(el("h3", "", p.name), el("p", "hint", p.desc));
    const x = el("button", "ghost-btn", "Fermer"); x.type = "button"; x.addEventListener("click", close);
    head.append(ht, x);
    box.appendChild(head);

    // ---------- Le plus simple : coller tout seul, ou laisser l'IA tout faire dans la VM ----------
    if (!p.no_key) {
      const easy = el("div", "api-easy");
      // 1. Coller et tester (le presse-papiers est lu seulement sur ton clic, ou quand tu reviens de la page des clés)
      const a1 = el("div", "api-easy-card");
      a1.append(el("b", "", "① Copie ta clé, je fais le reste"),
        el("p", "", "Ouvre la page des clés, crée une clé, copie-la, reviens ici : elle est reconnue, collée, chiffrée et testée toute seule."));
      const row1 = el("div", "api-easy-row");
      const openKeys = el("a", "btn-secondary btn-sm", p.has_key ? "Page des clés ↗" : "Créer un compte / une clé ↗");
      openKeys.href = p.keys || p.signup || "#"; openKeys.target = "_blank"; openKeys.rel = "noopener";
      const pasteBtn = el("button", "btn-sm", "📋 Coller et tester"); pasteBtn.type = "button";
      const pOut = el("p", "api-out");
      row1.append(openKeys, pasteBtn);
      a1.append(row1, pOut);
      let armed = false;
      const tryPaste = async (silent) => {
        let text = "";
        try { text = await navigator.clipboard.readText(); } catch (_) {
          if (!silent) { pOut.className = "api-out bad"; pOut.textContent = "Le navigateur bloque la lecture du presse-papiers : colle la clé dans le champ ci-dessous (Ctrl+V)."; }
          return;
        }
        if (!text.trim()) { if (!silent) { pOut.className = "api-out bad"; pOut.textContent = "Le presse-papiers est vide : copie d'abord la clé."; } return; }
        pOut.className = "api-out"; pOut.textContent = "Clé repérée, test en cours…";
        const r = await call("POST", "/apimodels/paste", { text, provider: p.id });
        if (r.error && silent) { pOut.textContent = ""; return; }
        pOut.className = "api-out " + (r.error || !r.ok ? "bad" : "good");
        pOut.textContent = r.result || r.error;
        if (r.ok) { armed = false; p.has_key = true; p.enabled = true; loadModels(); load(); try { await navigator.clipboard.writeText(""); } catch (_) {} }
      };
      pasteBtn.addEventListener("click", () => tryPaste(false));
      openKeys.addEventListener("click", () => { armed = true; pOut.className = "api-out"; pOut.textContent = "Quand ta clé est copiée, reviens simplement sur NoctysAI."; });
      const onFocus = () => { if (armed && document.body.contains(ov)) setTimeout(() => tryPaste(true), 250); };
      window.addEventListener("focus", onFocus);
      // 2. L'IA fait tout dans la VM
      const a2 = el("div", "api-easy-card");
      a2.append(el("b", "", "② L'IA crée le compte et la clé pour toi"),
        el("p", "", "Dans sa machine virtuelle, sous tes yeux : inscription avec ton e-mail, création de la clé, enregistrement. Ton mot de passe et la clé ne passent jamais par l'IA. Elle te passe la main pour un CAPTCHA ou un code reçu par e-mail."));
      const form = el("div", "api-easy-form");
      const acc = el("select");
      const em = el("input"); em.type = "email"; em.placeholder = "ton e-mail"; em.autocomplete = "email";
      const pw = el("input"); pw.type = "password"; pw.placeholder = "mot de passe (vide = un mot de passe fort généré)"; pw.autocomplete = "new-password";
      const go = el("button", "btn-sm", "Lancer dans la VM"); go.type = "button";
      const o0 = el("option", "", "Nouvel e-mail et mot de passe…"); o0.value = ""; acc.appendChild(o0);
      // Le plus simple : « Continuer avec Google » avec un profil du navigateur déjà connecté (pas de mot de passe)
      call("GET", "/browser/profiles").then(d => {
        (d.profiles || []).filter(bp => bp.google_info).forEach(bp => { const o = el("option", "", `${bp.emoji || "🌐"} Continuer avec Google — profil ${bp.name} (${bp.google_info.email})`); o.value = "profile:" + bp.id; acc.insertBefore(o, acc.children[1] || null); });
        if (acc.querySelector('option[value^="profile:"]')) { acc.value = acc.querySelector('option[value^="profile:"]').value; acc.dispatchEvent(new Event("change")); }
      }).catch(() => {});
      call("GET", "/accounts").then(list => {
        (list || []).filter(a => a.email || a.username).forEach(a => { const o = el("option", "", `${a.label || a.service} — ${a.email || a.username}`); o.value = a.id; acc.appendChild(o); });
      }).catch(() => {});
      acc.addEventListener("change", () => { const nw = !acc.value; em.hidden = !nw; pw.hidden = !nw; });
      em.hidden = pw.hidden = !!acc.value;
      form.append(acc, em, pw, go);
      const aOut = el("p", "api-out");
      a2.append(form, aOut);
      go.addEventListener("click", async () => {
        go.disabled = true;
        const r = await call("POST", "/apimodels/autokey", { provider: p.id, account_id: acc.value, email: em.value, password: pw.value });
        go.disabled = false;
        if (r.error) { aOut.className = "api-out bad"; aOut.textContent = r.error; return; }
        pw.value = "";
        close();
        document.querySelector('.rail-btn[data-tab="chat"]')?.click();
        const input = document.getElementById("input");
        input.value = r.message; input.dispatchEvent(new Event("input"));
        if (typeof send === "function") send();
        toast(`L'IA s'occupe de ${p.name} dans sa VM. Regarde-la faire : onglet Machine virtuelle.`, "info");
      });
      easy.append(a1, a2);
      box.appendChild(easy);
      ov.addEventListener("remove", () => window.removeEventListener("focus", onFocus));
    }

    // Étapes
    const steps = el("ol", "api-steps");
    (p.steps || []).forEach((txt, i) => {
      const li = el("li");
      li.appendChild(el("span", "", txt));
      if (i === 0 && p.signup) { const a = el("a", "btn-secondary btn-sm", "Créer un compte ↗"); a.href = p.signup; a.target = "_blank"; a.rel = "noopener"; li.appendChild(a); }
      if (i === 1 && p.keys) { const a = el("a", "btn-secondary btn-sm", "Page des clés ↗"); a.href = p.keys; a.target = "_blank"; a.rel = "noopener"; li.appendChild(a); }
      steps.appendChild(li);
    });
    if (steps.childElementCount) box.appendChild(steps);

    // Clé
    if (!p.no_key) {
      const kf = el("div", "api-key");
      const inp = el("input"); inp.type = "password"; inp.autocomplete = "off"; inp.spellcheck = false;
      inp.placeholder = p.has_key ? "Clé enregistrée (colle une nouvelle clé pour la remplacer)" : "Colle ta clé API ici";
      const save = el("button", "", p.has_key ? "Remplacer et tester" : "Enregistrer et tester"); save.type = "button";
      const out = el("p", "api-out");
      save.addEventListener("click", async () => {
        if (!inp.value.trim() && !p.has_key) { inp.focus(); return; }
        save.disabled = true; out.className = "api-out"; out.textContent = "Test de la clé…";
        if (inp.value.trim()) await call("POST", "/apimodels/key", { provider: p.id, key: inp.value.trim() });
        inp.value = "";
        const r = await call("POST", "/apimodels/test", { provider: p.id });
        out.className = "api-out " + (r.error ? "bad" : "good");
        out.textContent = r.result || r.error;
        save.disabled = false;
        if (!r.error) { p.has_key = true; p.enabled = true; loadModels(); }
        load();
      });
      kf.append(inp, save);
      box.append(kf, out);
      if (p.has_key) {
        const rm = el("button", "ghost-btn btn-sm", "Retirer la clé"); rm.type = "button";
        rm.addEventListener("click", async () => { await call("POST", "/apimodels/key", { provider: p.id, key: "" }); close(); load(); });
        box.appendChild(rm);
      }
    } else {
      const t = el("button", "", "Tester la connexion"); t.type = "button";
      const out = el("p", "api-out");
      t.addEventListener("click", async () => { const r = await call("POST", "/apimodels/test", { provider: p.id }); out.className = "api-out " + (r.error ? "bad" : "good"); out.textContent = r.result || r.error; if (!r.error) loadModels(); });
      box.append(t, out);
    }

    // Modèles
    const mhead = el("div", "api-mhead");
    mhead.appendChild(el("h4", "", "Modèles"));
    const q = el("input", "tg-search"); q.type = "search"; q.placeholder = "Filtrer les modèles…";
    const sortSel = el("select", "api-sort");
    [["free", "Gratuits d'abord"], ["unc", "Non censurés d'abord"], ["ctx", "Plus grand contexte"], ["name", "Nom (A → Z)"]]
      .forEach(([v, t]) => { const o = el("option", "", t); o.value = v; sortSel.appendChild(o); });
    sortSel.value = localStorage.getItem("apiSort") || "free";
    const uncOnly = el("label", "api-unc-only"); const uncCb = el("input"); uncCb.type = "checkbox";
    uncOnly.append(uncCb, el("span", "", "Non censurés seulement"));
    uncOnly.title = "« Non censuré » : refus retirés (abliterated, Dolphin, Venice…). « Peu filtré » : familles connues pour refuser peu (Hermes, Grok…).";
    mhead.append(q, sortSel, uncOnly);
    const list = el("div", "api-models");
    box.append(mhead, list);
    let items = [];
    async function loadModels() {
      list.innerHTML = "";
      list.appendChild(el("p", "hint", "Chargement de la liste…"));
      let r;
      try { r = await call("GET", `/apimodels/models?provider=${encodeURIComponent(p.id)}&sort=${sortSel.value}`); } catch (_) { r = { items: [] }; }
      items = r.items || [];
      paint();
      if (!r.live && (p.has_key || p.no_key)) list.prepend(el("p", "hint", "Liste suggérée (le fournisseur n'a pas donné la sienne)."));
    }
    function paint() {
      list.innerHTML = "";
      const f = q.value.trim().toLowerCase();
      const shown = items.filter(m => (!f || m.id.toLowerCase().includes(f)) && (!uncCb.checked || m.unc > 0)).slice(0, 200);
      if (!shown.length) list.appendChild(el("p", "hint", p.has_key || p.no_key ? "Aucun modèle." : "Connecte d'abord ta clé pour voir et utiliser les modèles."));
      shown.forEach(m => {
        const row = el("div", "api-model");
        if (window.Logo) row.appendChild(Logo.model(m.id, 22));
        row.append(el("code", "", m.id));
        if (m.unc) { const [t, c] = UNC_LABEL[m.unc]; row.appendChild(el("span", "api-unc " + c, t)); }
        if (m.free) row.appendChild(el("span", "api-free free", "gratuit"));
        if (m.ctx) row.appendChild(el("span", "api-ctx", Math.round(m.ctx / 1000) + "k"));
        const use = el("button", "btn-sm", "Utiliser"); use.type = "button";
        use.disabled = !(p.has_key || p.no_key);
        use.title = "Ce modèle répond aux discussions et au code";
        use.addEventListener("click", async () => {
          for (const role of ["general", "coder"]) await call("POST", "/models/role", { role, model_name: m.full });
          pin(m.full);
          toast(`${m.id} (${p.name}) répond maintenant.`, "success");
          close();
        });
        const code = el("button", "ghost-btn btn-sm", "Pour le code"); code.type = "button";
        code.disabled = use.disabled;
        code.addEventListener("click", async () => { await call("POST", "/models/role", { role: "coder", model_name: m.full }); pin(m.full); toast(`${m.id} s'occupe du code.`, "success"); });
        row.append(use, code);
        list.appendChild(row);
      });
    }
    q.addEventListener("input", paint);
    uncCb.addEventListener("change", paint);
    sortSel.addEventListener("change", () => { localStorage.setItem("apiSort", sortSel.value); loadModels(); });
    loadModels();
    if (p.docs) { const d = el("a", "api-docs", "Documentation du fournisseur ↗"); d.href = p.docs; d.target = "_blank"; d.rel = "noopener"; box.appendChild(d); }
    ov.appendChild(box);
    document.body.appendChild(ov);
  }

  if (localStorage.getItem("mdlView") === "api") show("api");
})();
