// ===================================================================================
// Barre latérale : sections repliables, pastilles en direct (tâches, sécurité des comptes).
// Les boutons existants sont déplacés tels quels : leurs gestionnaires restent branchés.
// ===================================================================================
(() => {
  const nav = document.querySelector(".nav-list");
  if (!nav) return;
  const GROUPS = [
    ["work", "Espace de travail", ["today", "chat", "tasks", "library", "files", "memory"]],
    ["powers", "Pouvoirs", ["companion", "telephone", "extensions", "accounts", "vm", "discord", "telegram"]],
    ["machine", "Machine", ["control", "aistore", "models", "system", "safety", "code"]],
  ];
  let folded = {};
  try { folded = JSON.parse(localStorage.getItem("sbFolded") || "{}"); } catch (_) {}
  const buttons = Object.fromEntries([...nav.querySelectorAll(".rail-btn")].map(b => [b.dataset.tab, b]));
  nav.innerHTML = "";
  GROUPS.forEach(([key, title, tabs]) => {
    const g = document.createElement("div");
    g.className = "nav-group" + (folded[key] ? " folded" : "");
    const head = document.createElement("button");
    head.type = "button";
    head.className = "nav-group-head";
    head.setAttribute("aria-expanded", String(!folded[key]));
    head.innerHTML = '<span class="ng-t"></span><span class="ng-c">▾</span>';
    head.querySelector(".ng-t").textContent = title;
    head.addEventListener("click", () => {
      folded[key] = !folded[key];
      g.classList.toggle("folded", folded[key]);
      head.setAttribute("aria-expanded", String(!folded[key]));
      try { localStorage.setItem("sbFolded", JSON.stringify(folded)); } catch (_) {}
    });
    const items = document.createElement("div");
    items.className = "nav-group-items";
    tabs.forEach(t => { if (buttons[t]) { items.appendChild(buttons[t]); delete buttons[t]; } });
    g.append(head, items);
    nav.appendChild(g);
  });
  Object.values(buttons).forEach(b => nav.appendChild(b));  // au cas où un onglet serait ajouté plus tard

  // ---------- pastilles ----------
  function badge(tab, text, kind, title) {
    const b = document.querySelector(`.sidebar .rail-btn[data-tab="${tab}"]`);
    if (!b) return;
    let el = b.querySelector(".rail-badge");
    if (!text && kind !== "dot") { if (el) el.remove(); return; }
    if (!el) { el = document.createElement("span"); b.appendChild(el); }
    el.className = `rail-badge ${kind || ""}`;
    el.textContent = kind === "dot" ? "" : text;
    el.title = title || "";
    if (kind === "dot" && !text) el.remove();
  }
  let ticks = 0;
  async function poll() {
    if (document.hidden || window.AgentNet?.isDown()) return;
    const auditNow = ticks++ % 8 === 0;   // l'audit des comptes (déchiffrement) toutes les 2 min seulement
    try {
      const tasks = await (await fetch("/tasks")).json();
      const n = (Array.isArray(tasks) ? tasks : []).filter(t => t.status === "running" && t.mode !== "learning").length;
      badge("tasks", n ? String(n) : "", "live", `${n} tâche(s) en cours`);
    } catch (_) {}
    if (auditNow) try {
      const a = await (await fetch("/accounts/audit")).json();
      const hi = (a.counts && a.counts.haut) || 0;
      badge("accounts", hi ? String(hi) : "", "warn", `${hi} point(s) de sécurité importants`);
    } catch (_) {}
  }
  poll();
  setInterval(poll, 15000);
  // Messages envoyés par le serveur (ex. : modèle relancé avec moins de mémoire après un plantage)
  window.addEventListener("agent-ui", (e) => {
    const d = e.detail || {};
    if (d.action === "toast" && d.text && typeof toast === "function") toast(d.text, d.kind || "");
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
})();
