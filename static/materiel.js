// ===================================================================================
// L'interface s'adapte au PC : effets légers si la machine est modeste, ou si l'affichage rame vraiment.
// Réglage : Modèles → Profil de la machine → Effets de l'interface (automatiques, complets, légers).
// ===================================================================================
(function () {
  const root = document.documentElement, KEY = "perfMesure";
  let choix = "auto", carte = "";
  const get = () => { try { return localStorage.getItem(KEY); } catch (_) { return null; } }, put = (v) => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch (_) {} };
  const set = (leger) => { leger ? root.dataset.perf = "leger" : delete root.dataset.perf; };
  // Mesure retenue une semaine et pour cette carte seulement : après un nouveau pilote ou une nouvelle carte, on remesure
  const lent = () => { const [c, t] = (get() || "").split("|"); return !!t && c === carte && Date.now() - +t < 6048e5; };
  async function load() {
    let d; try { d = await (await fetch("/machine/tier")).json(); } catch (_) { return; }
    choix = d.effets || "auto"; carte = (d.gpu || "aucune").replace(/\|/g, " ");
    if (choix === "complets") { put(null); return set(false); }
    if (choix === "legers" || d.tier === "legere") return set(true);
    set(lent()); if (!lent()) { put(null); mesure(); }
  }
  // Trois relevés de 2 s, fenêtre visible. Sous 35 images par seconde aux trois : c'est la carte, pas un hoquet.
  function mesure() {
    let lents = 0, n = 0;
    const tour = () => {
      if (choix !== "auto") return; if (document.hidden) return void setTimeout(tour, 8000);
      let f = 0; const t0 = performance.now();
      const pas = (t) => { f++; if (document.hidden) return void setTimeout(tour, 8000); if (t - t0 < 2000) return void requestAnimationFrame(pas);
        if (f / ((t - t0) / 1000) < 35) lents++; if (++n < 3) return void setTimeout(tour, 6000);
        if (lents === 3 && choix === "auto") { put(carte + "|" + Date.now()); set(true); window.toast && toast("Effets allégés pour que l'interface reste fluide. Tu peux les remettre dans Modèles, Profil de la machine.", "info"); } };
      requestAnimationFrame(pas);
    };
    setTimeout(tour, 10000);
  }
  window.Materiel = { load }; load();
})();
