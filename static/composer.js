// ===================================================================================
// Barre de saisie : bouton « Réflexion » (+ flèche : rapide, basique, longue) et bouton « Plan ».
// Réflexion activée → l'IA réfléchit avant de répondre (visible au-dessus de la réponse) ; coupée → elle
// répond directement. Plan → l'IA propose d'abord un plan ; des boutons permettent ensuite de le lancer.
// ===================================================================================
(function () {
  const btn = document.getElementById("think-btn");
  if (!btn) return;
  const caret = document.getElementById("think-caret");
  const menu = document.getElementById("think-menu");
  const label = document.getElementById("think-label");
  const planBtn = document.getElementById("plan-btn");
  const NAMES = { fast: "Réflexion rapide", basic: "Réflexion", long: "Réflexion longue" };
  const get = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (_) { return d; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
  let on = get("thinkOn", "0") === "1";
  let level = get("thinkLevel", "basic");
  let plan = false, planSent = false;

  function paint() {
    btn.setAttribute("aria-pressed", String(on));
    btn.classList.toggle("on", on);
    label.textContent = NAMES[level] || "Réflexion";
    btn.dataset.level = level;
    menu.querySelectorAll("[data-level]").forEach(b => b.setAttribute("aria-checked", String(b.dataset.level === level)));
    planBtn.setAttribute("aria-pressed", String(plan));
    planBtn.classList.toggle("on", plan);
  }
  function openMenu(v) {
    menu.hidden = !v;
    caret.setAttribute("aria-expanded", String(v));
    if (v) (menu.querySelector(`[data-level="${level}"]`) || menu.firstElementChild).focus();
  }

  btn.addEventListener("click", () => { on = !on; set("thinkOn", on ? "1" : "0"); paint(); });
  caret.addEventListener("click", (e) => { e.stopPropagation(); openMenu(menu.hidden); });
  menu.addEventListener("click", (e) => {
    const b = e.target.closest("[data-level]");
    if (!b) return;
    level = b.dataset.level;
    on = true;
    set("thinkLevel", level);
    set("thinkOn", "1");
    paint();
    openMenu(false);
  });
  menu.addEventListener("keydown", (e) => {
    const items = [...menu.querySelectorAll("[data-level]")];
    const i = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    else if (e.key === "Escape") { openMenu(false); caret.focus(); }
  });
  document.addEventListener("click", (e) => { if (!menu.hidden && !e.target.closest("#think-ctl")) openMenu(false); });
  planBtn.addEventListener("click", () => { plan = !plan; paint(); });

  // Sous la réponse « plan » : de quoi le lancer ou le corriger
  function planActions() {
    const wraps = document.querySelectorAll("#chat .msg-wrap.agent");
    const last = wraps[wraps.length - 1];
    if (!last || last.querySelector(".plan-acts")) return;
    const bar = document.createElement("div");
    bar.className = "plan-acts";
    const go = document.createElement("button");
    go.type = "button";
    go.className = "plan-go";
    go.textContent = "Lancer ce plan";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "btn-secondary";
    edit.textContent = "Modifier le plan";
    const input = document.getElementById("input");
    go.addEventListener("click", () => {
      bar.remove();
      input.value = "C'est validé : lance ce plan, étape par étape, et préviens-moi à chaque étape importante.";
      document.getElementById("send").click();
    });
    edit.addEventListener("click", () => {
      plan = true; paint();
      input.value = "Modifie le plan : ";
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
    bar.append(go, edit);
    last.appendChild(bar);
  }

  window.Composer = {
    thinkValue: () => (on ? level : "off"),
    take() {
      const out = { think: on ? level : "off" };
      if (plan) { out.plan = true; planSent = true; plan = false; paint(); }
      return out;
    },
    afterReply() { if (planSent) { planSent = false; planActions(); } },
  };
  paint();

  // ----- Mes consignes (prompt système personnel) : raccourcis et enregistrement direct -----
  const up = document.getElementById("user-prompt");
  if (up) {
    const count = document.getElementById("up-count");
    const refresh = () => { count.textContent = `${up.value.length} / 4000`; };
    up.addEventListener("input", refresh);
    new MutationObserver(refresh).observe(up, { attributes: true });
    setInterval(refresh, 1500);
    document.getElementById("up-chips").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      const line = b.textContent.replace(/\s*\p{Extended_Pictographic}+\s*$/u, "").trim() + ".";
      if (!up.value.includes(line)) up.value = (up.value.trim() ? up.value.trim() + "\n" : "") + line;
      refresh();
      up.focus();
    });
    document.getElementById("up-save").addEventListener("click", async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      try {
        const r = await (await fetch("/settings", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ "chat.user_prompt": up.value }) })).json();
        toast(r.errors?.length ? r.result : "Consignes enregistrées : l'IA les suit dès le prochain message.", r.errors?.length ? "error" : "success");
      } catch (_) { toast("Le serveur ne répond pas.", "error"); }
      b.disabled = false;
    });
  }
})();
