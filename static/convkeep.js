// ===================================================================================
// Garde des conversations : corbeille (30 jours), archives, versions (avant régénération ou modification),
// tout exporter en .zip et réimporter. Rien ne se perd sur un clic malheureux.
// ===================================================================================
(() => {
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const H = { "Content-Type": "application/json", "X-Agent-UI": "1" };
  const get = async (u) => (await fetch(u)).json();
  const post = async (u, b) => (await fetch(u, { method: "POST", headers: H, body: JSON.stringify(b || {}) })).json();
  const when = (t) => t ? new Date(t * 1000).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "";
  const toast = (m) => (typeof window.toast === "function" ? window.toast(m, "info") : console.log(m));
  const refreshSide = async () => {
    try { typeof window.refreshConversations === "function" && await window.refreshConversations(); } catch (_) {}
    try { window.renderConvs && await window.renderConvs(); } catch (_) {}
  };

  let dlg, body, tabs, current = "trash";

  function build() {
    dlg = mk("dialog", "ck-dlg");
    dlg.setAttribute("aria-label", "Garde des conversations");
    const head = mk("div", "ck-head");
    head.append(mk("h2", "", "Garde des conversations"));
    const close = mk("button", "icon-btn", "✕"); close.type = "button"; close.title = "Fermer"; close.addEventListener("click", () => dlg.close());
    head.append(close);
    tabs = mk("div", "ck-tabs");
    [["trash", "Corbeille"], ["archived", "Archives"], ["versions", "Versions de cette conversation"], ["share", "Exporter et importer"]].forEach(([k, l]) => {
      const b = mk("button", "ck-tab", l); b.type = "button"; b.dataset.k = k;
      b.addEventListener("click", () => show(k));
      tabs.append(b);
    });
    body = mk("div", "ck-body");
    dlg.append(head, tabs, body);
    document.body.append(dlg);
  }

  function row(title, meta, actions) {
    const r = mk("div", "ck-row");
    const t = mk("div", "ck-t"); t.append(mk("div", "ck-title", title), mk("div", "ck-meta", meta));
    const a = mk("div", "ck-acts");
    actions.forEach(([label, cls, fn]) => { const b = mk("button", cls || "btn-sm", label); b.type = "button"; b.addEventListener("click", async () => { b.disabled = true; try { await fn(); } finally { b.disabled = false; } }); a.append(b); });
    r.append(t, a);
    return r;
  }

  async function show(k) {
    current = k;
    [...tabs.children].forEach(b => b.classList.toggle("active", b.dataset.k === k));
    body.innerHTML = "";
    body.append(mk("div", "ck-empty", "Chargement…"));
    try {
      if (k === "trash" || k === "archived") {
        const d = await get("/conversations/keep");
        body.innerHTML = "";
        if (k === "trash") {
          body.append(mk("p", "ck-lead", `Les conversations supprimées restent ici ${d.trash_days} jours, puis disparaissent pour de bon.`));
          if (!d.trash.length) body.append(mk("div", "ck-empty", "La corbeille est vide."));
          d.trash.forEach(c => body.append(row(c.title, `${c.messages} messages · supprimée le ${when(c.deleted_at)} · encore ${c.days_left} j`, [
            ["Restaurer", "btn-sm", async () => { const r = await post(`/conversations/trash/${encodeURIComponent(c.id)}/restore`); toast(r.ok ? "Conversation restaurée." : "Impossible de restaurer."); await refreshSide(); show("trash"); }],
            ["Supprimer définitivement", "ghost-btn btn-sm danger", async () => { if (!confirm(`Supprimer définitivement « ${c.title} » ? Impossible à annuler.`)) return; await post("/conversations/trash/purge", { id: c.id }); show("trash"); }],
          ])));
          if (d.trash.length > 1) {
            const empty = mk("button", "ghost-btn btn-sm danger ck-purge", "Vider la corbeille"); empty.type = "button";
            empty.addEventListener("click", async () => { if (!confirm(`Supprimer définitivement les ${d.trash.length} conversations de la corbeille ?`)) return; await post("/conversations/trash/purge", {}); show("trash"); });
            body.append(empty);
          }
        } else {
          body.append(mk("p", "ck-lead", "Les conversations archivées sont cachées de la liste, mais gardées et cherchables."));
          if (!d.archived.length) body.append(mk("div", "ck-empty", "Aucune conversation archivée. Survole une conversation et clique 🗄 pour l'archiver."));
          d.archived.forEach(c => body.append(row(c.title, `${c.messages} messages · ${when(c.updated_at)}`, [
            ["Remettre dans la liste", "btn-sm", async () => { await post(`/conversations/${encodeURIComponent(c.id)}/meta`, { archived: false }); await refreshSide(); show("archived"); }],
          ])));
        }
      } else if (k === "versions") {
        const id = document.getElementById("conversation-select")?.value;
        const d = id ? await get(`/conversations/${encodeURIComponent(id)}/versions`) : { versions: [] };
        body.innerHTML = "";
        body.append(mk("p", "ck-lead", "Une version est gardée avant chaque régénération ou modification d'un ancien message (30 au maximum)."));
        if (!d.versions.length) body.append(mk("div", "ck-empty", "Aucune version gardée pour cette conversation."));
        d.versions.forEach(v => body.append(row(`${when(v.saved_at)} — ${v.reason}`, `${v.messages} messages · dernière question : ${v.last_question || "—"}`, [
          ["Restaurer cette version", "btn-sm", async () => {
            if (!confirm("Restaurer cette version ? La version actuelle sera gardée elle aussi.")) return;
            const r = await post(`/conversations/${encodeURIComponent(id)}/versions/${v.vid}/restore`); toast(r.result);
            if (r.ok) { document.getElementById("conversation-select").dispatchEvent(new Event("change")); show("versions"); }
          }],
        ])));
      } else {
        body.innerHTML = "";
        body.append(mk("p", "ck-lead", "Une copie de toutes tes conversations, en JSON (réimportable) et en Markdown (lisible partout)."));
        const a = mk("a", "btn-sm ck-link", "Tout exporter (.zip)"); a.href = "/conversations/export-all"; a.download = "";
        const a2 = mk("a", "ghost-btn btn-sm ck-link", "Exporter aussi la corbeille"); a2.href = "/conversations/export-all?trash=1"; a2.download = "";
        const imp = mk("button", "ghost-btn btn-sm", "Importer un export (.zip ou .json)"); imp.type = "button";
        const file = mk("input"); file.type = "file"; file.accept = ".zip,.json"; file.hidden = true;
        imp.addEventListener("click", () => file.click());
        file.addEventListener("change", async () => {
          const f = file.files[0]; if (!f) return;
          const r = await (await fetch("/conversations/import", { method: "POST", headers: { "X-Agent-UI": "1" }, body: f })).json();
          toast(r.result || "Import terminé."); await refreshSide();
        });
        const bar = mk("div", "ck-bar"); bar.append(a, a2, imp, file);
        body.append(bar);
        body.append(mk("p", "ck-note", "Les conversations sont aussi gardées par les sauvegardes automatiques (Sûreté) et conservées à chaque mise à jour."));
      }
    } catch (e) {
      body.innerHTML = "";
      body.append(mk("div", "ck-empty", "Impossible de charger : " + e.message + ". Le serveur est peut-être en train de redémarrer."));
      const retry = mk("button", "btn-sm", "Réessayer"); retry.type = "button"; retry.addEventListener("click", () => show(k)); body.append(retry);
    }
  }

  function open(k) { if (!dlg) build(); dlg.showModal(); show(k || current); }
  window.ConvKeep = { open };

  // lien sous la liste des conversations
  const list = document.getElementById("conv-list");
  if (list) {
    const b = mk("button", "conv-keep-btn", "🗄 Corbeille, archives et versions"); b.type = "button";
    b.addEventListener("click", () => open("trash"));
    list.after(b);
  }
})();
