// ===================================================================================
// Extensions → Plugins : créer un outil à partir de n'importe quel dépôt GitHub.
// Adresse → l'IA lit le projet (README, fichiers) et écrit l'outil ; mots-clés → recherche GitHub.
// Rien n'est enregistré avant ta validation, et le test tourne dans la sandbox.
// ===================================================================================
(function () {
  const $ = (s) => document.querySelector(s);
  const input = $("#gh-input"), results = $("#gh-results"), box = $("#gh-proposal");
  if (!input) return;
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  async function api(method, url, body) {
    try {
      const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      const j = await r.json().catch(() => ({}));
      if (!r.ok && !j.error && !j.result) j.error = `Le serveur a répondu ${r.status}.`;
      return j;
    } catch (_) { return { error: "Serveur injoignable.", result: "Serveur injoignable." }; }
  }
  const isUrl = (t) => /github\.com\//i.test(t);
  const stars = (n) => (n >= 1000 ? (n / 1000).toFixed(1).replace(".0", "") + " k" : String(n)) + " ★";

  async function search(q) {
    results.innerHTML = ""; box.hidden = true;
    results.appendChild(el("p", "hint", "Recherche sur GitHub…"));
    const r = await api("GET", "/plugins/github/search?q=" + encodeURIComponent(q));
    results.innerHTML = "";
    if (r.error) { results.appendChild(el("p", "api-out bad", r.error)); return; }
    if (!r.items.length) { results.appendChild(el("p", "hint", "Aucun projet trouvé : essaie d'autres mots (en anglais, c'est souvent mieux).")); return; }
    r.items.forEach(it => {
      const c = el("div", "gh-card");
      const top = el("div", "gh-top");
      const a = el("a", "", it.full); a.href = it.url; a.target = "_blank"; a.rel = "noopener";
      top.append(a, el("span", "gh-meta", [stars(it.stars), it.language, it.updated && "maj " + it.updated].filter(Boolean).join(" · ")));
      const b = el("button", "btn-sm", "Créer l'outil"); b.type = "button";
      b.addEventListener("click", () => { input.value = it.url; analyze(it.url); });
      c.append(top, el("p", "", it.description || "(pas de description)"), b);
      results.appendChild(c);
    });
  }

  async function analyze(url) {
    results.innerHTML = "";
    box.hidden = false; box.innerHTML = "";
    const wait = el("div", "gh-wait");
    wait.append(el("span", "ch-spin"), el("span", "", "L'IA lit le projet (README, fichiers) et écrit l'outil… 20 à 60 s"));
    box.appendChild(wait);
    const go = $("#gh-go"); go.disabled = true;
    const r = await api("POST", "/plugins/github/analyze", { url });
    go.disabled = false;
    box.innerHTML = "";
    if (r.repo) {
      const info = el("div", "gh-repo");
      const a = el("a", "", r.repo.full); a.href = r.repo.url; a.target = "_blank"; a.rel = "noopener";
      info.append(a, el("span", "gh-meta", [stars(r.repo.stars), r.repo.language, r.repo.license && "licence " + r.repo.license, `${r.repo.files} fichiers`].filter(Boolean).join(" · ")));
      if (r.repo.description) info.appendChild(el("p", "", r.repo.description));
      box.appendChild(info);
    }
    if (r.error) { box.appendChild(el("p", "api-out bad", r.error)); return; }
    const p = r.proposal;
    box.appendChild(el("p", "gh-mode", r.mode === "plugin" ? "Ce dépôt est déjà un plugin NoctysAI : vérifie-le puis ajoute-le." : "Outil écrit par l'IA à partir du projet : relis le code, teste, puis ajoute."));
    const f = el("div", "gh-form");
    const field = (label, node) => { const l = el("label", "", label); l.appendChild(node); f.appendChild(l); return node; };
    const name = field("Nom", Object.assign(el("input"), { value: p.name || "" }));
    const desc = field("Ce qu'il fait (l'IA lit ceci pour savoir quand l'utiliser)", Object.assign(el("textarea"), { rows: 2, value: p.description || "" }));
    const params = field("Paramètres", Object.assign(el("input"), { value: p.parameters || "" }));
    const code = field("Code (run.py, exécuté dans la sandbox)", Object.assign(el("textarea", "gh-code"), { rows: 14, value: p.code || "", spellcheck: false }));
    const ex = field("Arguments de test (JSON)", Object.assign(el("input"), { value: JSON.stringify(p.example || {}) }));
    box.appendChild(f);
    if (r.check) box.appendChild(el("p", "api-out bad", "Vérification : " + r.check + " — corrige le code avant d'ajouter."));
    const row = el("div", "gh-actions");
    const out = el("pre", "gh-out"); out.hidden = true;
    const save = el("button", "", "Ajouter et tester"); save.type = "button";
    const cancel = el("button", "btn-secondary", "Annuler"); cancel.type = "button";
    row.append(cancel, save);
    box.append(row, out);
    cancel.addEventListener("click", () => { box.hidden = true; });
    let added = false;
    save.addEventListener("click", async () => {
      save.disabled = true; out.hidden = false; out.textContent = "Enregistrement…";
      let args = {};
      try { args = JSON.parse(ex.value || "{}"); } catch (_) { out.textContent = "Arguments de test : JSON invalide."; save.disabled = false; return; }
      let s = await api("POST", "/plugins/save", { name: name.value, description: desc.value, parameters: params.value, code: code.value, new: true, replace: added, function: p.function || "run" });
      if (!s.ok && s.exists) {
        if (!confirm(`Un outil « ${s.name} » existe déjà. Le remplacer par celui-ci ?`)) { out.textContent = "Rien n'a été changé."; save.disabled = false; return; }
        s = await api("POST", "/plugins/save", { name: name.value, description: desc.value, parameters: params.value, code: code.value, new: true, replace: true });
      }
      if (!s.ok) { out.textContent = "L'outil n'a pas été ajouté : " + (s.result || "erreur inconnue"); save.disabled = false; return; }
      name.value = s.name || name.value; added = true;
      out.textContent = "Test dans la sandbox…";
      const t = await api("POST", `/plugins/${encodeURIComponent(name.value)}/test`, { arguments: args });
      const res = String(t.result || t.error || "");
      const bad = /^(ÉCHEC|Erreur|Traceback)|Error:|error:/m.test(res);
      out.textContent = (bad ? "⚠ L'outil est ajouté, mais le test a échoué (corrige le code puis « Mettre à jour et retester ») :\n" : "✓ Test réussi :\n") + res.slice(0, 3000);
      out.classList.toggle("bad", bad);
      save.disabled = false; save.textContent = "Mettre à jour et retester";
      toast(`Outil « ${name.value} » ajouté : l'IA peut l'utiliser.`, "success");
      document.dispatchEvent(new CustomEvent("plugins-changed"));
      try { if (typeof loadPlugins === "function") { await loadPlugins(); updateStats(); } } catch (_) {}
    });
  }

  $("#gh-go").addEventListener("click", () => { const v = input.value.trim(); if (!v) return input.focus(); isUrl(v) ? analyze(v) : search(v); });
  $("#gh-search").addEventListener("click", () => { const v = input.value.trim(); if (!v) return input.focus(); isUrl(v) ? analyze(v) : search(v); });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") $("#gh-go").click(); });
  window.GhTools = { analyze, search };
})();
