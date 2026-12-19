// ===================================================================================
// Réglages → Composants : les bibliothèques Python lourdes sont optionnelles. Installation en un clic, avec uv (rapide).
// Toute réponse 424 « composant manquant » du serveur propose aussi de l'installer.
// ===================================================================================
(() => {
  const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const call = async (m, u, b) => (await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined })).json();
  const say = (t, k) => window.toast ? window.toast(t, k || "info") : null;
  let box = null, poll = null;

  async function install(keys) {
    const r = await call("POST", "/components/install", { keys });
    if (r.error) return say(r.error, "error");
    say("Installation lancée : tu peux continuer à utiliser NoctysAI.", "info");
    watch();
  }
  function watch() {
    clearInterval(poll);
    poll = setInterval(async () => {
      let d; try { d = await call("GET", "/components"); } catch (_) { return; }
      if (box) draw(d);
      if (!d.job || !d.job.running) {
        clearInterval(poll); poll = null;
        if (d.job && d.job.ended) {
          if ((d.job.failed || []).length) say("Un composant n'a pas pu s'installer : regarde le détail dans Réglages → Composants.", "error");
          else say("Composant installé. Certaines fonctions demandent de redémarrer NoctysAI.", "success");
        }
        if (box) draw(await call("GET", "/components?fresh=1"));
      }
    }, 1500);
  }

  function draw(d) {
    box.innerHTML = "";
    box.append(mk("h3", "", "🧩 Composants"),
      mk("p", "hint", "Le cœur de NoctysAI est léger. Ajoute seulement les fonctions dont tu as besoin : chaque composant s'installe en quelques secondes avec uv, sans redémarrer l'installation."));
    const job = d.job || {};
    const list = mk("div", "cmp-list");
    (d.items || []).forEach(it => {
      const row = mk("div", "cmp-row" + (it.installed ? " on" : ""));
      const txt = mk("div", "cmp-txt");
      txt.append(mk("b", "", it.label), mk("span", "hint", it.desc));
      const side = mk("div", "cmp-side");
      side.append(mk("span", "cmp-size", it.installed ? "installé" : (it.note || `≈ ${it.mb} Mo`)));
      if (!it.installed) {
        const busy = job.running && (job.keys || []).includes(it.key);
        const b = mk("button", "btn-sm", busy ? (job.current === it.key ? "Installation…" : "En attente…") : "Installer");
        b.type = "button"; b.disabled = !!job.running;
        b.addEventListener("click", () => install([it.key]));
        side.append(b);
      }
      row.append(txt, side); list.append(row);
    });
    box.append(list);
    const missing = (d.items || []).filter(i => !i.installed);
    if (missing.length > 1 && !job.running) {
      const all = mk("button", "ghost-btn btn-sm", `Tout installer (≈ ${missing.reduce((a, i) => a + i.mb, 0)} Mo)`); all.type = "button";
      all.addEventListener("click", () => install(missing.map(i => i.key)));
      box.append(all);
    }
    if (job.running || (job.lines || []).length) {
      const log = mk("pre", "cmp-log", (job.lines || []).slice(-6).join("\n"));
      box.append(log);
    }
  }

  async function render() {
    const host = document.querySelector("#panel-settings .panel-inner") || document.getElementById("panel-settings");
    if (!host) return;
    if (!box) { box = mk("section", "mob-box cmp-box"); box.id = "components-settings"; host.append(box); }
    try { const d = await call("GET", "/components"); draw(d); if (d.job && d.job.running && !poll) watch(); } catch (_) {}
  }
  document.querySelector('.rail-btn[data-tab="settings"]')?.addEventListener("click", () => setTimeout(render, 80));
  if (document.getElementById("panel-settings")?.classList.contains("active")) render();

  // Une fonction a besoin d'un composant absent : on propose de l'installer
  const _fetch = window.fetch.bind(window);
  window.fetch = async (...a) => {
    const r = await _fetch(...a);
    if (r.status === 424) {
      r.clone().json().then(j => {
        if (!j || !j.component_missing) return;
        const key = typeof j.component_missing === "string" ? j.component_missing : null;
        say(j.error, "error");
        if (key && confirmInstall(j.error)) install([key]);
      }).catch(() => {});
    }
    return r;
  };
  // L'IA a eu besoin d'un composant absent : carte « Installer » dans la conversation
  const prevExtra = window.handleExtraEvent;
  window.handleExtraEvent = function (msg) {
    if (msg && msg.type === "component_missing" && msg.payload) {
      const c = msg.payload;
      const host = document.getElementById("chat");
      if (host && !host.querySelector(`.cmp-card[data-key="${c.key}"]`)) {
        const card = mk("div", "cmp-card"); card.dataset.key = c.key;
        const t = mk("div", "cmp-txt"); t.append(mk("b", "", `🧩 Composant « ${c.label} » à installer`), mk("span", "hint", `${c.desc} · ≈ ${c.mb} Mo`));
        const b = mk("button", "btn-sm", "Installer"); b.type = "button";
        b.addEventListener("click", () => { b.disabled = true; b.textContent = "Installation…"; install([c.key]); });
        card.append(t, b); host.append(card); host.scrollTop = host.scrollHeight;
      }
      return true;
    }
    return prevExtra ? prevExtra(msg) : false;
  };
  function confirmInstall(msg) { return window.confirm(msg + "\n\nL'installer maintenant ?"); }
  window.NoctysComponents = { install, open: () => { document.querySelector('.rail-btn[data-tab="settings"]')?.click(); setTimeout(() => { render(); document.getElementById("components-settings")?.scrollIntoView({ behavior: "smooth" }); }, 250); } };
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([{ group: "Application", icon: "🧩", label: "Composants optionnels (voix, navigateur de l'IA, Word, vidéo…)", run: () => window.NoctysComponents.open() }]);
})();

// ===================================================================================
// Réglages → À propos : version, crédits (fait avec Claude), documents légaux
// ===================================================================================
(() => {
  const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  async function render() {
    const host = document.querySelector("#panel-settings .panel-inner") || document.getElementById("panel-settings");
    if (!host || document.getElementById("about-settings")) return;
    let v = ""; try { const h = await (await fetch("/health")).json(); v = h.release ? `${h.release} (${h.version})` : (h.version || ""); } catch (_) {}
    const box = mk("section", "mob-box about-box"); box.id = "about-settings";
    box.append(mk("h3", "", "À propos de NoctysAI"),
      mk("p", "", `Version ${v || "?"} · code sous licence MIT · tout tourne sur ton PC.`),
      mk("p", "about-claude", "Créé avec Claude, l'IA d'Anthropic, et prompté par imnoctys (Discord : imnoctys) : imnoctys a imaginé et testé chaque fonction, Claude a écrit le code et la documentation. Projet indépendant, non affilié à Anthropic."));
    const row = mk("div", "about-row");
    [["Crédits", "credits"], ["Conditions d'utilisation", "conditions"], ["Confidentialité", "confidentialite"], ["Licences", "licences"]].forEach(([l, id]) => {
      const b = mk("button", "ghost-btn btn-sm", l); b.type = "button"; b.addEventListener("click", () => window.Legal && window.Legal.open(id)); row.append(b);
    });
    box.append(row); host.append(box);
  }
  document.querySelector('.rail-btn[data-tab="settings"]')?.addEventListener("click", () => setTimeout(render, 120));
})();

// Messages généraux du serveur (modèle par défaut changé, composant installé…)
window.addEventListener("agent-ui", (ev) => {
  const m = ev.detail || {};
  if (m.action !== "companion") return;
  if (m.kind === "toast" && m.text && window.toast) window.toast(m.text, m.level || "info");
  if (m.kind === "desk" && m.state === "erreur" && window.toast) window.toast("Personnage sur le bureau : " + (m.error || "erreur"), "error");
});
