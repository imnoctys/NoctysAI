// ===================================================================================
// Dans la conversation, au-dessus de chaque réponse : ce que l'IA pense (sa réflexion, en direct) et les
// sites qu'elle consulte (en direct, avec leur logo). Rien de plus n'est calculé : on affiche seulement ce
// que le modèle et les outils produisent déjà — aucun coût en mémoire ni en vitesse.
// Réglage : Réglages → « Montrer la réflexion dans la conversation » (activé par défaut).
// ===================================================================================
(function () {
  const chat = document.getElementById("chat");
  const WEB_TOOLS = new Set(["research", "web_search", "fetch_page", "list_links", "browse_interact", "price_check",
    "web_open", "web_snapshot", "deep_research", "browser_agent"]);
  let card = null, segs = [], started = 0, sources = new Map(), timer = null, paintQueued = false;

  // ---------- Réflexion en étapes numérotées ----------
  // Le texte du modèle est découpé en étapes : « 1. … 2. … », « Étape 3 : … », puces, ou à défaut une étape
  // par paragraphe (ou par groupe de deux phrases). Les outils utilisés s'intercalent comme des étapes.
  function splitSteps(text) {
    const t = String(text || "").replace(/\r/g, "").trim();
    if (!t) return [];
    const marker = /^\s*(?:(?:\d{1,2})\s*[.)\-–:]|(?:étape|step)\s*\d{1,2}\s*[:.)\-–]?|[-•*]\s+)\s*/i;
    const lines = t.split("\n");
    if (lines.some(l => marker.test(l))) {
      const out = [];
      for (const raw of lines) {
        const l = raw.trim();
        if (!l) continue;
        if (marker.test(l) || !out.length) out.push(l.replace(marker, "").trim());
        else out[out.length - 1] += " " + l;
      }
      return out.filter(Boolean);
    }
    const paras = t.split(/\n\s*\n|\n/).map(x => x.trim()).filter(Boolean);
    if (paras.length > 1) return paras;
    // Un seul bloc : deux phrases par étape
    const sentences = t.match(/[^.!?…]+[.!?…]+["»)]?\s*|[^.!?…]+$/g) || [t];
    const out = [];
    for (let i = 0; i < sentences.length; i += 2) out.push(sentences.slice(i, i + 2).join("").trim());
    return out.filter(Boolean);
  }
  // Rendu partagé (conversation et panneau Activité)
  function renderSteps(container, parts, live) {
    let ol = container.querySelector("ol.tt-steps");
    if (!ol) { ol = el("ol", "tt-steps"); container.appendChild(ol); }
    const items = [];
    parts.forEach(p => {
      if (p.kind === "tool") items.push({ tool: true, text: p.text });
      else splitSteps(p.text).forEach(x => items.push({ tool: false, text: x }));
    });
    // Mise à jour incrémentale : seules les dernières étapes changent pendant le flux
    while (ol.children.length > items.length) ol.lastElementChild.remove();
    items.forEach((it, i) => {
      let li = ol.children[i];
      if (!li) {
        li = el("li", "tt-step");
        li.append(el("b", "tt-num"), el("div", "tt-text"));
        ol.appendChild(li);
      }
      li.classList.toggle("tool", it.tool);
      li.querySelector(".tt-num").textContent = it.tool ? "" : String(items.slice(0, i + 1).filter(x => !x.tool).length);
      const tx = li.querySelector(".tt-text");
      if (tx.textContent !== it.text) tx.textContent = it.text;
      li.classList.toggle("current", !!live && i === items.length - 1);
    });
    return items.filter(x => !x.tool).length;
  }
  window.ThinkSteps = { split: splitSteps, render: renderSteps };

  const enabled = () => { try { return localStorage.getItem("showTrace") !== "0"; } catch (_) { return true; } };

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function ensureCard() {
    if (card && card.isConnected) return card;
    card = el("div", "turn-trace");
    const head = el("div", "tt-head");
    const dot = el("span", "tt-dot");
    const label = el("span", "tt-label", "L'IA réfléchit…");
    const time = el("span", "tt-time");
    head.append(dot, label, time);
    const body = el("div", "tt-body");
    // « Tout afficher » : la réflexion entière, sans zone de défilement
    const full = el("button", "tt-full", "Tout afficher");
    full.type = "button";
    const self = card;
    full.addEventListener("click", (e) => {
      e.stopPropagation();
      const on = self.classList.toggle("full");
      full.textContent = on ? "Réduire" : "Tout afficher";
      if (on) self.classList.add("open");
    });
    head.insertBefore(full, time.nextSibling);
    card.append(head, body);
    head.addEventListener("click", () => self.classList.toggle("open"));
    head.setAttribute("role", "button");
    head.tabIndex = 0;
    head.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); self.classList.toggle("open"); } });
    card.classList.add("open", "live");
    // Avant la bulle de réponse en cours (s'il y en a une), sinon à la fin
    const stream = chat.querySelector(".bubble.agent.streaming");
    const anchor = stream ? stream.closest(".msg-wrap") : null;
    anchor ? chat.insertBefore(card, anchor) : chat.appendChild(card);
    started = Date.now();
    clearInterval(timer);
    timer = setInterval(() => { if (card) card.querySelector(".tt-time").textContent = Math.round((Date.now() - started) / 1000) + " s"; }, 1000);
    return card;
  }

  function stepsBox() {
    const c = ensureCard();
    let box = c.querySelector(".tt-stepsbox");
    if (!box) { box = el("div", "tt-stepsbox"); c.querySelector(".tt-body").appendChild(box); }
    return box;
  }

  function paint() {
    paintQueued = false;
    if (!card) return;
    const body = card.querySelector(".tt-body");
    const follow = body.scrollHeight - body.scrollTop - body.clientHeight < 60;
    const n = renderSteps(stepsBox(), segs, card.classList.contains("live"));
    if (card.classList.contains("open") && follow) body.scrollTop = 1e9;
    const lbl = card.querySelector(".tt-label");
    if (card.classList.contains("live") && !lbl.dataset.fixed) lbl.textContent = `L'IA réfléchit… étape ${Math.max(1, n)}`;
  }
  function schedule() {
    if (paintQueued) return;
    paintQueued = true;
    requestAnimationFrame(paint);
  }

  function addThink(chunk) {
    ensureCard();
    const last = segs[segs.length - 1];
    if (last && last.kind === "think") last.text += chunk;
    else segs.push({ kind: "think", text: chunk });
    if (segs[segs.length - 1].text.length > 60000) segs[segs.length - 1].text = segs[segs.length - 1].text.slice(-60000);
    schedule();
  }

  function addThought(text) {
    const t = String(text || "").trim();
    if (!t || t.startsWith("[Contexte rappelé")) return;
    ensureCard();
    segs.push({ kind: "thought", text: t.length > 1200 ? t.slice(0, 1200) + "…" : t });
    schedule();
  }

  function addToolStep(text) {
    ensureCard();
    segs.push({ kind: "tool", text });
    schedule();
  }

  function sourceRow() {
    const c = ensureCard();
    let row = c.querySelector(".tt-sources");
    if (!row) {
      const wrap = el("div", "tt-src-wrap");
      wrap.append(el("div", "tt-src-title", "Sites consultés"), row = el("div", "tt-sources"));
      c.appendChild(wrap);
    }
    return row;
  }

  function addSource(url, state) {
    let u;
    try { u = new URL(url); } catch (_) { return; }
    if (!/^https?:$/.test(u.protocol) || /duckduckgo\.com|bing\.com\/(search|ck)|google\.[a-z.]+\/search/.test(u.href)) return;
    const key = u.origin + u.pathname;
    const host = u.hostname.replace(/^www\./, "");
    let chip = sources.get(key);
    if (!chip) {
      if (sources.size >= 40) return;
      chip = el("a", "tt-src");
      chip.href = u.href;
      chip.target = "_blank";
      chip.rel = "noopener noreferrer";
      chip.title = u.href;
      const img = el("img");
      img.alt = "";
      img.loading = "lazy";
      img.src = "/logo?c=" + encodeURIComponent("fav:" + host);
      img.addEventListener("error", () => img.remove());
      chip.append(img, el("span", "", host));
      sourceRow().appendChild(chip);
      sources.set(key, chip);
    }
    chip.dataset.state = state;
    if (state === "read") chip.classList.add("read");
    if (state === "reading") chip.classList.add("reading");
    else chip.classList.remove("reading");
  }

  function urlsIn(text) {
    return [...String(text || "").matchAll(/https?:\/\/[^\s)\]"'<>`]+/g)].map(m => m[0].replace(/[.,;:!?]+$/, ""));
  }

  function finish() {
    clearInterval(timer);
    if (!card) return;
    card.classList.remove("live");
    const secs = Math.max(1, Math.round((Date.now() - started) / 1000));
    const n = sources.size;
    paint();
    card.querySelectorAll(".tt-step.current").forEach(x => x.classList.remove("current"));
    const steps = card.querySelectorAll(".tt-step:not(.tool)").length;
    const hasThink = steps > 0;
    card.querySelector(".tt-label").textContent =
      (hasThink ? `A réfléchi ${secs} s · ${steps} étape${steps > 1 ? "s" : ""}` : `Recherche : ${secs} s`) + (n ? ` · ${n} site${n > 1 ? "s" : ""} consulté${n > 1 ? "s" : ""}` : "");
    card.querySelector(".tt-time").textContent = "";
    if (!hasThink && !n) card.remove();
    else card.classList.remove("open");   // replié : un clic pour relire
    card = null; segs = []; sources = new Map();
  }

  const toggle = document.getElementById("trace-toggle");
  if (toggle) {
    toggle.checked = enabled();
    toggle.addEventListener("change", () => { try { localStorage.setItem("showTrace", toggle.checked ? "1" : "0"); } catch (_) {} });
  }

  window.Trace = {
    onEvent(msg) {
      if (!enabled()) return;
      const t = msg.type;
      if (t === "thinking_chunk") {
        addThink(msg.payload);
      } else if (t === "thought") {
        addThought(msg.payload);
      } else if (t === "tool_start") {
        const tool = msg.payload?.tool;
        if (!WEB_TOOLS.has(tool)) {
          // Les autres outils apparaissent aussi dans les étapes (fichier écrit, code lancé…)
          const a = msg.payload?.args || {};
          const LABEL = { write_file: "Écriture du fichier", read_file: "Lecture du fichier", edit_file: "Modification du fichier",
            run_shell: "Commande", run_python: "Exécution de Python", run_code: "Exécution du code", list_files: "Liste des fichiers",
            remember: "Mémorisation", recall: "Souvenirs", edit_own_code: "Modification de son propre code",
            calculate: "Calcul exact", convert_units: "Conversion", currency: "Taux de change du jour", weather: "Météo",
            world_time: "Heure", date_calc: "Calcul de dates", wikipedia: "Wikipédia", ask_user: "Question pour toi",
            start_background_task: "Tâche de fond lancée", update_plan: "Plan mis à jour", vm_status: "État de la VM", vm_shell: "Commande dans la VM", vm_look: "Regard sur l'écran de la VM", vm_open_app: "Application ouverte dans la VM", vm_install: "Installation dans la VM", learn_lesson: "Leçon retenue", run_challenges: "Défis lancés", read_image: "Lecture de l'image", search_documents: "Recherche dans tes documents" };
          const detail = a.expression || a.place || a.query || (tool === "convert_units" ? `${a.value} ${a.from_unit} → ${a.to_unit}` : "") ||
            (tool === "currency" ? `${a.amount ?? 1} ${a.from_currency || ""} → ${a.to_currency || ""}` : "");
          if (tool) addToolStep(`${LABEL[tool] || "Outil " + tool}${a.relative_path || a.path ? " : " + (a.relative_path || a.path) : a.language ? " (" + a.language + ")" : detail ? " : " + String(detail).slice(0, 90) : ""}`);
          return;
        }
        const a = msg.payload.args || {};
        const what = tool === "browser_agent" ? `Navigateur IA : ${(a.task || "").slice(0, 120)}` :
          tool === "price_check" ? `Relevé des prix du jour : ${a.product || ""}` :
          tool === "research" || tool === "web_search" ? `Recherche web : ${a.question || a.query || ""}` :
          a.url ? `Lecture : ${a.url}` : "Lecture de pages";
        addToolStep(what);
        ensureCard().querySelector(".tt-label").textContent =
          tool === "price_check" ? `Relevé des prix du jour : ${a.product || ""}` :
          tool === "research" || tool === "web_search" ? `Recherche : ${a.question || a.query || ""}` : "Lecture de pages…";
        if (a.url) addSource(a.url, "reading");
        (a.urls || []).forEach(u => addSource(u, "reading"));
      } else if (t === "tool_result") {
        const tool = msg.payload?.tool;
        if (!WEB_TOOLS.has(tool)) return;
        const read = ["fetch_page", "browse_interact", "web_open", "web_snapshot", "price_check", "research", "browser_agent"].includes(tool);
        urlsIn(msg.payload.result).forEach(u => addSource(u, read ? "read" : "found"));
        if (card) card.querySelectorAll(".tt-src.reading").forEach(c => { c.classList.remove("reading"); c.classList.add("read"); });
      } else if (t === "stream_start" || t === "final") {
        if (card) {
          card.classList.remove("open");
          card.querySelector(".tt-label").textContent = "Réponse en cours…";
        }
      } else if (t === "idle" || t === "stopped") {
        finish();
      }
    },
  };
})();
