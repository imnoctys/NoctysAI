// ===================================================================================
// Assistants : tout ce que l'IA gère pour toi (e-mail, code, recherche, VM, musique, fichiers…).
// Chaque domaine a SON modèle (ou « Automatique »), ses consignes et ses actions en un clic.
// L'E-mail se règle ici (adresse + mot de passe d'application) avec un aperçu de la boîte.
// ===================================================================================
(function () {
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  async function api(method, url, body) {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: body ? JSON.stringify(body) : undefined });
    return r.json();
  }
  const short = (m) => !m ? "Automatique" : m.startsWith("api:") ? m.split(":").slice(2).join(":").split("/").pop() + " (en ligne)" : m.split("/").pop();
  let root = null, data = null, current = "mail";

  function build() {
    root = el("div", "arena as-modal");
    root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Assistants");
    root.innerHTML = `<div class="ar-box as-box">
      <header class="ar-head"><div><h2>Assistants</h2><p>Des spécialistes qui prennent la main quand un message parle de leur domaine : chacun son modèle, ses consignes, ses mots-clés et ses actions. Écris « @nom » au début d'un message pour en choisir un toi-même.</p></div>
        <button type="button" class="ar-x" aria-label="Fermer">×</button></header>
      <div class="as-test"><label for="as-try">Qui répondrait à…</label><input id="as-try" type="text" placeholder="ex. « range ma boîte mail » ou « corrige ce script python »"><span class="as-try-out" aria-live="polite"></span></div>
      <div class="as-layout"><nav class="as-list" aria-label="Assistants"></nav><section class="as-detail"></section></div></div>`;
    document.body.appendChild(root);
    root.querySelector(".ar-x").addEventListener("click", close);
    root.addEventListener("mousedown", (e) => { if (e.target === root) close(); });
    const tin = root.querySelector("#as-try"), tout = root.querySelector(".as-try-out");
    let tt = null;
    tin.addEventListener("input", () => { clearTimeout(tt); tt = setTimeout(async () => {
      if (!tin.value.trim()) { tout.textContent = ""; return; }
      const r = await api("GET", "/assistants/test?text=" + encodeURIComponent(tin.value)).catch(() => null);
      if (!r) return;
      tout.replaceChildren();
      if (!r.id) { tout.textContent = r.why; return; }
      const b = el("button", "as-try-hit"); b.type = "button"; b.append(el("span", "", r.icon + " " + r.name), el("small", "", ` · ${short(r.model)} · ${r.why}`));
      b.addEventListener("click", () => { current = r.id; renderList(); renderDetail(); });
      tout.appendChild(b);
    }, 250); });
  }
  function close() { root && root.classList.remove("visible"); }
  async function open(id) {
    if (!root) build();
    if (id) current = id;
    root.classList.add("visible");
    data = await api("GET", "/assistants").catch(() => null);
    if (!data) { root.querySelector(".as-detail").replaceChildren(el("p", "ar-empty", "Serveur injoignable.")); return; }
    renderList(); renderDetail();
  }
  const save = (a, patch) => api("POST", "/assistants/" + a.id, patch).then(r => { Object.assign(a, patch); return r; });
  function renderList() {
    const nav = root.querySelector(".as-list");
    const items = data.items.map(a => {
      const b = el("button", "as-item" + (a.id === current ? " on" : "") + (a.enabled ? "" : " off")); b.type = "button";
      const ic = el("span", "as-ic", a.icon);
      const tx = el("span", "as-tx"); tx.append(el("b", "", a.name), el("small", "", a.enabled ? short(a.model) + (a.uses ? ` · ${a.uses}×` : "") : "désactivé"));
      b.append(ic, tx);
      if (a.id === "mail") b.appendChild(el("i", "as-dot " + (data.email && data.email.configured ? "ok" : "no")));
      b.addEventListener("click", () => { current = a.id; renderList(); renderDetail(); });
      return b;
    });
    const add = el("button", "as-item as-add"); add.type = "button";
    add.append(el("span", "as-ic", "＋"), (() => { const t = el("span", "as-tx"); t.append(el("b", "", "Nouvel assistant"), el("small", "", "ton propre spécialiste")); return t; })());
    add.addEventListener("click", createDialog);
    nav.replaceChildren(...items, add);
  }
  function modelPick(a) {
    const w = el("div", "as-mrow");
    if (window.ModelPicker) {
      const auto = el("button", "btn-ghost-sm", "Automatique"); auto.type = "button"; auto.title = "Laisser l'IA choisir le meilleur modèle pour chaque demande";
      const b = ModelPicker.button(a.model || "", async (id) => { const r = await save(a, { model: id }); toast(r.result, r.ok ? "success" : "error"); renderList(); });
      auto.addEventListener("click", async () => { await save(a, { model: "" }); renderList(); renderDetail(); toast("Modèle automatique.", "success"); });
      if (!a.model) b.querySelector(".mp-btn-tx").textContent = "Automatique (le meilleur pour la demande)";
      w.append(b, auto);
    }
    return w;
  }
  function chipsEditor(list, onChange, placeholder) {
    const box = el("div", "as-kws");
    const paint = () => {
      box.replaceChildren(...list.map((k, i) => { const c = el("span", "as-kw", k); const x = el("button", "", "×"); x.type = "button"; x.setAttribute("aria-label", "Retirer " + k);
        x.addEventListener("click", () => { list.splice(i, 1); onChange(list); paint(); }); c.appendChild(x); return c; }), inp);
    };
    const inp = el("input", "as-kw-in"); inp.placeholder = placeholder;
    inp.addEventListener("keydown", (e) => {
      if ((e.key === "Enter" || e.key === ",") && inp.value.trim()) { e.preventDefault(); list.push(inp.value.trim().replace(/,$/, "")); inp.value = ""; onChange(list); paint(); inp.focus(); }
      if (e.key === "Backspace" && !inp.value && list.length) { list.pop(); onChange(list); paint(); inp.focus(); }
    });
    paint(); return box;
  }
  function renderDetail() {
    const a = data.items.find(x => x.id === current) || data.items[0];
    current = a.id;
    const box = root.querySelector(".as-detail");
    box.innerHTML = "";
    const head = el("div", "as-head");
    const big = el("span", "as-big", a.icon);
    const t = el("div"); t.append(el("h3", "", a.name), el("p", "", a.desc || "Ton assistant personnalisé."));
    const sw = el("label", "switch as-sw"); const i = el("input"); i.type = "checkbox"; i.checked = a.enabled; sw.append(i, el("span"));
    sw.title = "Activer cet assistant"; i.setAttribute("aria-label", "Activer " + a.name);
    i.addEventListener("change", async () => { await save(a, { enabled: i.checked }); renderList(); });
    head.append(big, t, sw);
    box.appendChild(head);
    const tag = a.custom ? a.id.replace(/^c_/, "") : a.id;
    box.appendChild(el("p", "as-meta", (a.uses ? `Utilisé ${a.uses} fois${a.last ? " · dernière fois " + new Date(a.last * 1000).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : ""}` : "Pas encore utilisé.") + ` · pour le choisir toi-même : « @${tag} » au début du message`));
    const grid = el("div", "as-cards");
    const card = (title, hint, node) => { const c = el("section", "as-card"); c.append(el("h4", "", title)); if (hint) c.appendChild(el("p", "hint", hint)); c.appendChild(node); grid.appendChild(c); return c; };
    card("Modèle", "Celui qui répond quand cet assistant prend la main. Tous tes modèles, sur ce PC et par API.", modelPick(a));
    const ta = el("textarea"); ta.rows = 4; ta.value = a.instructions || "";
    ta.placeholder = a.id === "mail" ? "Ex. : tutoie mes amis, vouvoie le reste ; signe « Léo » ; ne supprime jamais un e-mail de ma banque." :
      a.id === "code" ? "Ex. : Python 3.12, type hints, tests pytest, commentaires en français." : "Ce que l'IA doit toujours faire (ou éviter) dans ce domaine.";
    const saved = el("small", "as-saved", ""); let tm = null;
    ta.addEventListener("input", () => { clearTimeout(tm); saved.textContent = "…"; tm = setTimeout(async () => { await save(a, { instructions: ta.value }); saved.textContent = "Enregistré"; }, 600); });
    const cw = el("div", "as-ins"); cw.append(ta, saved);
    card("Consignes permanentes", null, cw);
    const kws = (a.keywords || []).slice();
    card("Mots qui le déclenchent", a.custom ? "Quand un message contient un de ces mots, cet assistant prend la main." : "En plus de ceux qu'il connaît déjà. Ils comptent double.",
      chipsEditor(kws, (l) => save(a, { keywords: l.slice() }), "ajoute un mot puis Entrée"));
    // Actions en un clic (+ les tiennes)
    const acts = el("div", "as-actions");
    const row = el("div", "as-arow");
    a.actions.forEach(([label, prompt], idx) => {
      const b = el("button", "btn-secondary btn-sm", label); b.type = "button"; b.title = prompt; b.addEventListener("click", () => ask(prompt, a));
      const wrap = el("span", "as-act"); wrap.appendChild(b);
      if (idx >= a.builtin_actions) { const x = el("button", "btn-ghost-sm", "×"); x.type = "button"; x.title = "Retirer cette action";
        x.addEventListener("click", async () => { const extra = a.actions.slice(a.builtin_actions); extra.splice(idx - a.builtin_actions, 1); await save(a, { actions_extra: extra }); a.actions = a.actions.slice(0, a.builtin_actions).concat(extra); renderDetail(); }); wrap.appendChild(x); }
      row.appendChild(wrap);
    });
    const addA = el("details", "as-addact"); addA.innerHTML = "<summary>＋ Ajouter une action</summary>";
    const f = el("form", "as-addf"); const n = el("input"); n.placeholder = "Nom du bouton"; n.maxLength = 40; const pr = el("textarea"); pr.rows = 2; pr.placeholder = "Ce que l'IA doit faire quand tu cliques";
    const ok = el("button", "btn-sm", "Ajouter"); ok.type = "submit"; f.append(n, pr, ok); addA.appendChild(f);
    f.addEventListener("submit", async (e) => { e.preventDefault(); if (!n.value.trim() || !pr.value.trim()) return;
      const extra = a.actions.slice(a.builtin_actions).concat([[n.value.trim(), pr.value.trim()]]); await save(a, { actions_extra: extra }); a.actions = a.actions.slice(0, a.builtin_actions).concat(extra); renderDetail(); });
    acts.append(row, addA);
    card("Actions en un clic", "Envoie la demande à l'IA avec cet assistant.", acts).classList.add("wide");
    box.appendChild(grid);
    if (a.custom) {
      const del = el("button", "btn-danger-ghost btn-sm as-del", "Supprimer cet assistant"); del.type = "button";
      del.addEventListener("click", async () => { if (!confirm(`Supprimer l'assistant « ${a.name} » ?`)) return; const r = await api("DELETE", "/assistants/" + a.id); toast(r.result, r.ok ? "success" : "error"); current = "mail"; open(); });
      box.appendChild(del);
    }
    if (a.id === "mail") mailBlock(box);
  }
  function createDialog() {
    const box = root.querySelector(".as-detail"); box.innerHTML = "";
    root.querySelectorAll(".as-item").forEach(x => x.classList.toggle("on", x.classList.contains("as-add")));
    const f = el("form", "as-new");
    f.innerHTML = `<h3>Nouvel assistant</h3><p class="hint">Exemples : « Cuisine » (recettes, courses), « Sport » (programmes, suivi), « Jeux » (astuces, mods), « Voyages »…</p>`;
    let icon = "★";
    const icons = el("div", "as-icons"); ICONS.forEach(ic => { const b = el("button", "as-icon" + (ic === icon ? " on" : ""), ic); b.type = "button"; b.setAttribute("aria-label", "Icône " + ic);
      b.addEventListener("click", () => { icon = ic; icons.querySelectorAll(".as-icon").forEach(x => x.classList.toggle("on", x === b)); }); icons.appendChild(b); });
    const name = el("input"); name.placeholder = "Nom (ex. Cuisine)"; name.required = true; name.maxLength = 40;
    const desc = el("input"); desc.placeholder = "Ce qu'il fait, en une phrase";
    const kws = [];
    const ins = el("textarea"); ins.rows = 3; ins.placeholder = "Ses consignes (ex. : recettes rapides, sans porc, pour 2 personnes)";
    const lab = (t, n) => { const l = el("label", "", t); l.appendChild(n); return l; };
    const go = el("button", "", "Créer l'assistant"); go.type = "submit";
    f.append(lab("Icône", icons), lab("Nom", name), lab("Description", desc), lab("Mots qui le déclenchent", chipsEditor(kws, () => {}, "recette, cuisiner, ingrédient… puis Entrée")), lab("Consignes", ins), go);
    f.addEventListener("submit", async (e) => { e.preventDefault();
      const r = await api("POST", "/assistants/new", { name: name.value, icon, desc: desc.value, keywords: kws, instructions: ins.value });
      toast(r.result, r.ok ? "success" : "error"); if (r.ok) { current = r.id; open(); } });
    box.appendChild(f); name.focus();
  }
  const ICONS = ["★", "♥", "⚑", "☕", "✈", "⚙", "☀", "⌂", "$", "♞", "♫", "✎", "∑", "◉", "⌕", "✉", "▤", "↻"];
  function ask(prompt, a) {
    close();
    document.querySelector('.rail-btn[data-tab="chat"]')?.click();
    const tag = a ? "@" + (a.custom ? a.id.replace(/^c_/, "") : a.id) + " " : "";
    if (typeof input !== "undefined" && typeof send === "function") { input.value = tag + prompt; send(); }
  }
  // L'IA indique quel assistant a pris le message : petite étiquette dans la conversation
  const prevExtra = window.handleExtraEvent;
  window.handleExtraEvent = function (msg) {
    if (msg && msg.type === "assistant" && msg.payload) {
      const p = msg.payload, chat = document.getElementById("chat");
      if (chat) {
        const it = (data && data.items || []).find(x => x.id === p.id);
        const chip = el("button", "as-chip"); chip.type = "button";
        chip.textContent = `${it ? it.icon : "★"} Assistant ${p.name}${p.model ? " · " + short(p.model) : ""}`;
        chip.title = (p.why ? "Choisi car " + p.why + ". " : "") + "Clic : régler cet assistant";
        chip.addEventListener("click", () => open(p.id));
        const users = chat.querySelectorAll(".bubble.user"); const last = users[users.length - 1];
        if (last && last.parentElement === chat) last.after(chip); else chat.appendChild(chip);
      }
      return true;
    }
    return prevExtra ? prevExtra(msg) : false;
  };

  // ---------- E-mail : réglage + aperçu de la boîte ----------
  function mailBlock(box) {
    const st = data.email || {};
    const sec = el("section", "as-mail");
    if (st.configured) {
      const top = el("div", "as-mtop");
      top.append(el("b", "", "Boîte connectée : " + st.address));
      const ref = el("button", "btn-secondary btn-sm", "Actualiser"); ref.type = "button";
      const off = el("button", "btn-danger-ghost btn-sm", "Déconnecter"); off.type = "button";
      off.addEventListener("click", async () => { if (!confirm("Déconnecter la boîte e-mail ?")) return; await api("POST", "/email/config", { forget: true }); open(); });
      top.append(ref, off); sec.appendChild(top);
      const list = el("div", "as-inbox"); sec.appendChild(list);
      const load = async () => {
        list.replaceChildren(el("p", "hint", "Lecture de la boîte…"));
        const r = await api("GET", "/email/inbox?limit=15").catch(() => ({ items: [], error: "Serveur injoignable." }));
        if (r.error) { list.replaceChildren(el("p", "api-out bad", r.error)); return; }
        if (!r.items.length) { list.replaceChildren(el("p", "hint", "Boîte vide.")); return; }
        list.replaceChildren(...r.items.map(m => {
          const row = el("div", "as-msg" + (m.unread ? " unread" : ""));
          const tx = el("div", "as-mtx"); tx.append(el("b", "", m.subject), el("span", "", `${m.from.replace(/<.*>/, "").trim()} · ${m.date}`), el("small", "", m.snippet));
          const acts = el("div", "as-macts");
          [["Résumer", `Lis l'e-mail uid ${m.uid} et résume-le en 3 lignes, avec ce qu'on attend de moi.`],
           ["Répondre", `Lis l'e-mail uid ${m.uid} et propose une réponse (montre-la moi avant d'envoyer).`]].forEach(([l, p]) => {
            const b = el("button", "btn-ghost-sm", l); b.type = "button"; b.addEventListener("click", () => ask(p)); acts.appendChild(b); });
          row.append(tx, acts); return row;
        }));
      };
      ref.addEventListener("click", load); load();
    } else {
      sec.appendChild(el("p", "as-mhint", "Connecte ta boîte pour que l'IA puisse lire, trier, résumer et répondre. Il faut un « mot de passe d'application » (pas ton mot de passe habituel) : il est chiffré sur ce PC et l'IA ne le voit jamais."));
      const form = el("form", "as-mform");
      const prov = el("select"); prov.appendChild(new Option("Détection automatique", ""));
      Object.entries(st.presets || {}).forEach(([k, p]) => prov.appendChild(new Option(p.label, k)));
      const addr = el("input"); addr.type = "email"; addr.placeholder = "toi@gmail.com"; addr.required = true; addr.autocomplete = "email";
      const pw = el("input"); pw.type = "password"; pw.placeholder = "mot de passe d'application"; pw.required = true; pw.autocomplete = "off";
      const help = el("p", "hint as-help");
      const custom = el("div", "as-custom"); custom.hidden = true;
      const ih = el("input"); ih.placeholder = "serveur IMAP (imap.exemple.fr)"; const sh = el("input"); sh.placeholder = "serveur SMTP (smtp.exemple.fr, ou :465)";
      custom.append(ih, sh);
      const paintHelp = () => {
        const k = prov.value || ({ "gmail.com": "gmail", "outlook.fr": "outlook", "outlook.com": "outlook", "hotmail.fr": "outlook", "hotmail.com": "outlook", "live.fr": "outlook", "live.com": "outlook", "msn.com": "outlook", "yahoo.fr": "yahoo", "yahoo.com": "yahoo", "icloud.com": "icloud", "me.com": "icloud", "orange.fr": "orange", "wanadoo.fr": "orange", "free.fr": "free", "proton.me": "proton" })[(addr.value.split("@")[1] || "").toLowerCase()];
        const p = (st.presets || {})[k];
        help.innerHTML = ""; help.classList.toggle("as-warn", !!(p && p.closed));
        if (p) { help.append(p.help + " "); if (p.help_url) { const a = el("a", "", p.closed ? "L'annonce de Microsoft" : "Ouvrir la page"); a.href = p.help_url; a.target = "_blank"; a.rel = "noopener"; help.appendChild(a); } }
        custom.hidden = !!p || !addr.value.includes("@");
      };
      prov.addEventListener("change", paintHelp); addr.addEventListener("input", paintHelp);
      const go = el("button", "", "Connecter et tester"); go.type = "submit";
      const out = el("p", "api-out");
      const lab = (t, n) => { const l = el("label", "", t); l.appendChild(n); return l; };
      form.append(lab("Fournisseur", prov), lab("Adresse", addr), lab("Mot de passe d'application", pw), help, custom, go, out);
      form.addEventListener("submit", async (e) => {
        e.preventDefault(); go.disabled = true; out.className = "api-out"; out.textContent = "Connexion à la boîte…";
        const r = await api("POST", "/email/config", { address: addr.value, app_password: pw.value, provider: prov.value, imap_host: ih.value, smtp_host: sh.value }).catch(() => ({ ok: false, result: "Serveur injoignable." }));
        go.disabled = false; out.className = "api-out " + (r.ok ? "good" : "bad"); out.textContent = r.result || r.error;
        if (r.ok) { pw.value = ""; toast(r.result, "success"); open("mail"); }
      });
      sec.appendChild(form);
    }
    box.appendChild(sec);
  }

  // Entrées : barre latérale (groupe Pouvoirs) et Ctrl+K
  const anchor = document.querySelector('.rail-btn[data-tab="accounts"]');
  if (anchor) {
    const b = el("button", "rail-btn as-rail");
    b.type = "button"; b.title = "Assistants : ce que l'IA gère pour toi, un modèle par domaine";
    b.innerHTML = '<span class="rail-icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.2"/><path d="M5.5 20a6.5 6.5 0 0 1 13 0"/><path d="M19 4.5l1 1.5 1.7.3-1.2 1.2.3 1.7-1.8-.9-1.6.9.3-1.7-1.2-1.2 1.7-.3z"/></svg></span><span class="rail-label">Assistants</span>';
    b.addEventListener("click", () => open());
    anchor.after(b);
  }
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Assistants", icon: "✉", label: "Assistants : un modèle par domaine", run: () => open() },
    { group: "Assistants", icon: "✉", label: "Connecter ma boîte e-mail", run: () => open("mail") },
  ]);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && root && root.classList.contains("visible")) close(); });
  window.Assistants = { open, close };
})();
