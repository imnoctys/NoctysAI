// ===================================================================================
// Conditions d'utilisation : à accepter au premier lancement (et quand elles changent), consultables à tout moment
// (palette de commandes → « Conditions d'utilisation », ou Réglages). Majorité + acceptation obligatoires.
// ===================================================================================
(() => {
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const H = { "Content-Type": "application/json", "X-Agent-UI": "1" };
  const md = (el, t) => (typeof setMarkdown === "function" ? setMarkdown(el, t) : (el.textContent = t));
  const TABS = [["conditions", "Conditions d'utilisation"], ["confidentialite", "Confidentialité"], ["licences", "Licences des tiers"], ["licence", "Licence MIT"], ["credits", "Crédits"]];

  async function open(mandatory, first) {
    let st; try { st = await (await fetch("/legal/status")).json(); } catch (_) { return; }
    if (mandatory && st.accepted) return;
    document.querySelector(".lg-ov")?.remove();
    const ov = mk("div", "lg-ov"); ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-label", "Conditions d'utilisation");
    const box = mk("div", "lg-box");
    const head = mk("div", "lg-head");
    head.append(mk("h2", "", mandatory ? (st.accepted_version ? "Les conditions ont changé" : "Bienvenue dans NoctysAI") : "Informations légales"),
      mk("p", "", mandatory ? "Avant de commencer, lis et accepte les conditions. Elles sont courtes, en français simple, et tout reste sur ton PC." : `Version ${st.version}` + (st.accepted_at ? ` · acceptée le ${new Date(st.accepted_at * 1000).toLocaleDateString("fr-FR")}` : "")));
    const tabs = mk("div", "lg-tabs"); const doc = mk("div", "lg-doc markdown-body");
    async function show(id) {
      [...tabs.children].forEach(b => b.classList.toggle("on", b.dataset.id === id));
      doc.textContent = "Chargement…";
      try { const d = await (await fetch("/legal/doc?name=" + id)).json(); md(doc, d.text || d.error || ""); doc.scrollTop = 0; } catch (_) { doc.textContent = "Document indisponible."; }
    }
    TABS.forEach(([id, l]) => { const b = mk("button", "lg-tab", l); b.type = "button"; b.dataset.id = id; b.addEventListener("click", () => show(id)); tabs.append(b); });
    box.append(head, tabs, doc);
    const foot = mk("div", "lg-foot");
    if (mandatory) {
      const c1 = mk("label", "lg-chk"); const a = mk("input"); a.type = "checkbox"; c1.append(a, mk("span", "", "J'ai 18 ans ou plus (ou l'âge de la majorité dans mon pays)."));
      const c2 = mk("label", "lg-chk"); const b = mk("input"); b.type = "checkbox"; c2.append(b, mk("span", "", "J'ai lu et j'accepte les conditions d'utilisation et la politique de confidentialité."));
      const ok = mk("button", "btn-sm", "Accepter et continuer"); ok.type = "button"; ok.disabled = true;
      const no = mk("button", "ghost-btn btn-sm", "Refuser"); no.type = "button";
      const sync = () => { ok.disabled = !(a.checked && b.checked); };
      a.addEventListener("change", sync); b.addEventListener("change", sync);
      ok.addEventListener("click", async () => {
        ok.disabled = true;
        const r = await (await fetch("/legal/accept", { method: "POST", headers: H, body: JSON.stringify({ adult: a.checked, accept: b.checked }) })).json();
        if (r.ok) ov.remove(); else { ok.disabled = false; window.toast && window.toast(r.result || "Impossible d'enregistrer.", "error"); }
      });
      no.addEventListener("click", () => {
        foot.innerHTML = "";
        foot.append(mk("p", "lg-refuse", "Sans acceptation, NoctysAI ne peut pas être utilisé. Tu peux fermer l'application et la désinstaller en supprimant son dossier : rien n'a été envoyé nulle part."));
        const back = mk("button", "ghost-btn btn-sm", "Revenir aux conditions"); back.type = "button"; back.addEventListener("click", () => { ov.remove(); open(true); });
        const stop = mk("button", "btn-sm", "Fermer NoctysAI"); stop.type = "button";
        stop.addEventListener("click", async () => { try { await fetch("/system/shutdown", { method: "POST", headers: H, body: "{}" }); } catch (_) {} window.close(); });
        foot.append(back, stop);
      });
      const checks = mk("div", "lg-checks"); checks.append(c1, c2);
      const btns = mk("div", "lg-btns"); btns.append(no, ok);
      foot.append(checks, btns);
    } else {
      const close = mk("button", "btn-sm", "Fermer"); close.type = "button"; close.addEventListener("click", () => ov.remove());
      ov.addEventListener("keydown", (e) => { if (e.key === "Escape") ov.remove(); });
      foot.append(close);
    }
    box.append(foot); ov.append(box); document.body.append(ov);
    show(first || "conditions");
  }
  window.Legal = { open: (tab) => open(false, tab) };
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([{ group: "Application", icon: "§", label: "Conditions d'utilisation, confidentialité et licences", run: () => open(false) }]);
  setTimeout(() => open(true), 1200);
})();
