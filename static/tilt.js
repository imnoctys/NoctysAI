// ===================================================================================
// Effet 3D : les cartes s'inclinent vers le pointeur, avec un reflet doux de la couleur d'accent.
// Intensité réglée dans Personnalisation (0 = coupé). Respecte « réduire les animations ».
// ===================================================================================
(() => {
  const SEL = ".mk-card:not(.mk-ghost), .tk-card, .mdl-card, .th-card, .ext-card, .acc-card, .tk-box, .hf-q, .mdl-hero, .mk-hero, .ctl-card, .sys-card, .spv-card";
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  let k = 0.5, cur = null, raf = 0, px = 0, py = 0;
  const root = document.documentElement;

  function reset(el) {
    if (!el) return;
    el.style.removeProperty("transform");
    el.style.removeProperty("--tx");
    el.style.removeProperty("--ty");
    el.classList.remove("tilting");
  }
  function frame() {
    raf = 0;
    if (!cur) return;
    const r = cur.getBoundingClientRect();
    const x = (px - r.left) / r.width - 0.5, y = (py - r.top) / r.height - 0.5;
    // Les grandes cartes bougent moins que les petites
    const amp = k * (r.width > 520 ? 3 : 8);
    cur.style.transform = `perspective(900px) rotateX(${(-y * amp).toFixed(2)}deg) rotateY(${(x * amp).toFixed(2)}deg) translateZ(0)`;
    cur.style.setProperty("--tx", ((x + 0.5) * 100).toFixed(1) + "%");
    cur.style.setProperty("--ty", ((y + 0.5) * 100).toFixed(1) + "%");
  }
  function off() { return !k || reduce.matches || root.classList.contains("user-motion-off"); }
  document.addEventListener("pointermove", (e) => {
    if (off() || e.pointerType === "touch") { if (cur) { reset(cur); cur = null; } return; }
    // « Programmes ouverts » : pas d'effet 3D (liste longue qu'on parcourt, l'inclinaison gênait la lecture)
    let el = e.target.closest && e.target.closest(SEL);
    if (el && el.closest(".no-tilt")) el = null;
    if (el !== cur) { reset(cur); cur = el; if (cur) cur.classList.add("tilting"); }
    if (!cur) return;
    px = e.clientX; py = e.clientY;
    if (!raf) raf = requestAnimationFrame(frame);
  }, { passive: true });
  document.addEventListener("pointerleave", () => { reset(cur); cur = null; });
  window.Tilt = {
    set(v) {
      k = Math.max(0, Math.min(1, +v || 0));
      root.style.setProperty("--tilt", String(k));
      root.classList.toggle("tilt-on", k > 0);
      if (!k && cur) { reset(cur); cur = null; }
    },
  };
  window.Tilt.set(0.5);
})();
