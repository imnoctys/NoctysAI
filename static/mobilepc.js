// ===================================================================================
// Réglages → Téléphone : activer l'accès depuis le téléphone (Wi-Fi), relier un téléphone (QR + code), révoquer.
// ===================================================================================
(() => {
  const host = document.querySelector("#panel-settings .panel-inner") || document.getElementById("panel-settings");
  if (!host) return;
  const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const call = async (m, u, b) => (await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined })).json();
  const box = mk("section", "mob-box"); box.id = "mobile-settings";
  host.append(box);
  async function render() {
    let d; try { d = await call("GET", "/mobile"); } catch (_) { return; }
    box.innerHTML = "";
    box.append(mk("h3", "", "📱 Téléphone"),
      mk("p", "hint", "Discute avec NoctysAI depuis ton téléphone, sur ton Wi-Fi uniquement (jamais par Internet) : chat, photos, rappels, télécommande. Les actions sensibles — comptes, coffre, réglages, code — restent réservées au PC."));
    const row = mk("div", "mob-row");
    const t = mk("label", "mob-toggle"); const cb = mk("input"); cb.type = "checkbox"; cb.checked = d.enabled;
    t.append(cb, " Autoriser l'accès depuis un téléphone");
    cb.addEventListener("change", async () => { const r = await call("POST", "/mobile/enable", { on: cb.checked }); window.toast && window.toast(r.result, "info"); render(); });
    row.append(t);
    if (d.enabled && !d.listening) row.append(mk("span", "mob-warn", "Redémarre NoctysAI pour l'activer."));
    box.append(row);
    if (d.enabled) {
      const opt = (key, label, hint) => {
        const l = mk("label", "mob-toggle"); const c = mk("input"); c.type = "checkbox"; c.checked = !!d[key];
        l.append(c, " " + label); const w = mk("div", "mob-opt"); w.append(l, mk("span", "hint", hint));
        c.addEventListener("change", async () => { await call("POST", "/mobile/options", { [key]: c.checked }); });
        return w;
      };
      box.append(opt("remote", "Télécommande du PC", "Musique, volume, afficher le bureau, verrouiller le PC, arrêt d'urgence. Rien d'autre : jamais de texte tapé ni de clic."),
        opt("screen", "Voir l'écran du PC", "Une image de l'écran à la demande. Masquée si une banque, un paiement ou un gestionnaire de mots de passe est au premier plan."));
      const pair = mk("button", "btn-sm", "Relier un téléphone"); pair.type = "button";
      const out = mk("div", "mob-pair");
      pair.addEventListener("click", async () => {
        const r = await call("POST", "/mobile/pair/start"); out.innerHTML = "";
        if (!r.ok) return;
        if (r.qr) { const q = mk("div", "mob-qr"); q.innerHTML = r.qr; out.append(q); }
        const txt = mk("div");
        txt.append(mk("p", "", "1. Sur le téléphone (même Wi-Fi), scanne le QR code ou ouvre :"), mk("b", "mob-url", (r.urls || [])[0] || "adresse introuvable : vérifie le Wi-Fi"),
          mk("p", "", "2. Tape ce code (valable 5 minutes) :"), mk("div", "mob-code", r.code));
        out.append(txt);
      });
      box.append(pair, out);
      if (d.devices.length) {
        box.append(mk("h4", "", "Téléphones reliés"));
        d.devices.forEach(dev => {
          const r = mk("div", "mob-dev");
          r.append(mk("b", "", dev.name), mk("span", "hint", `relié le ${new Date(dev.added * 1000).toLocaleDateString("fr-FR")} · vu ${new Date(dev.last * 1000).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}`));
          const x = mk("button", "ghost-btn btn-sm danger", "Retirer"); x.type = "button";
          x.addEventListener("click", async () => { await call("POST", "/mobile/revoke", { id: dev.id }); render(); });
          r.append(x); box.append(r);
        });
      }
    }
  }
  document.querySelector('.rail-btn[data-tab="settings"]')?.addEventListener("click", () => setTimeout(render, 60));
  if (document.getElementById("panel-settings")?.classList.contains("active")) render();
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([{ group: "Application", icon: "📱", label: "Relier un téléphone (accès depuis le Wi-Fi)", run: () => { document.querySelector('.rail-btn[data-tab="settings"]')?.click(); setTimeout(() => document.getElementById("mobile-settings")?.scrollIntoView({ behavior: "smooth" }), 250); } }]);
})();
