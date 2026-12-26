// ===================================================================================
// Où va le personnage du bureau : marche sur la barre des tâches, s'assoit en haut des fenêtres, saute, tombe, suit la fenêtre où il
// est assis, change d'écran. Même logique que outils/compagnon_bureau.py (secours). Coordonnées : pixels de l'écran, y = ses pieds.
// ===================================================================================
(function (g) {
  const rnd = (a, b) => a + Math.random() * (b - a), pick = (l) => l[Math.floor(Math.random() * l.length)];
  // monde : { ecrans: [[l,t,r,b, zoneL,zoneT,zoneR,zoneB, principal]], fenetres: [[id,l,t,r,b, z, agrandie, réduite]] }
  function surfaces(W, sit) {
    const out = W.ecrans.map((m, i) => ({ sol: true, y: m[7], x0: m[4], x1: m[6], mon: i, win: 0 }));
    if (sit) for (const w of W.fenetres) { const [id, l, t, r, b, z, max, min] = w; if (max || min || r - l < 260 || b - t < 120) continue; const i = W.ecrans.findIndex(m => (l + r) / 2 >= m[4] && (l + r) / 2 < m[6]); if (i < 0 || t <= W.ecrans[i][5] + 40) continue; out.push({ sol: false, y: t, x0: l + 20, x1: r - 20, mon: i, win: id, z }); }
    return out;
  }
  const covered = (s, x, W) => !s.sol && W.fenetres.some(w => w[0] !== s.win && !w[7] && w[5] < s.z && x >= w[1] && x <= w[3] && w[2] <= s.y - 5 && s.y - 5 <= w[4]);
  function below(S, x, y, W, hide) { return S.filter(s => x >= s.x0 && x <= s.x1 && s.y >= y - 6 && !(hide && covered(s, x, W))).sort((a, b) => a.y - b.y)[0] || null; }
  // Sa fenêtre a changé (de a à b) : déplacée, il la suit ; élargie ou rétrécie d'un côté, il reste où il est ; rangée à côté, il garde sa place en proportion. Jamais dans le vide.
  const suit = (x, a, b) => { const g = b.x0 - a.x0, d = b.x1 - a.x1; if (Math.abs(g - d) < 3) x += g; else if (Math.abs(g) > 2 && Math.abs(d) > 2) x = b.x0 + (x - a.x0) * (b.x1 - b.x0) / Math.max(1, a.x1 - a.x0); return Math.max(b.x0 + 10, Math.min(b.x1 - 10, x)); };
  function Brain(x, y) {
    const me = { x, y, vy: 0, state: "idle", target: null, on: null, timer: 2, jump: null, dir: 1, v: 0, dort: false };
    me.step = (dt, W, st) => {
      const o = (k, d) => st[k] === undefined ? d : st[k], S = surfaces(W, o("move.sit_windows", true)), hide = o("move.hide_covered", true);
      const out = () => ({ x: me.x, y: me.y, state: me.state, dir: me.dir, perche: !!me.on && !me.on.sol });
      if (me.jump) { const j = me.jump; j.t += dt / 0.9; if (j.t >= 1) { me.x = j.x1; me.y = j.to.y; me.on = j.to; me.jump = null; me.state = "idle"; } else { const h = Math.max(60, Math.abs(j.x1 - j.x0) * 0.35) + Math.max(0, j.y0 - j.to.y); me.x = j.x0 + (j.x1 - j.x0) * j.t; me.y = j.y0 + (j.to.y - j.y0) * j.t - h * 4 * j.t * (1 - j.t); me.state = "saut"; return out(); } }
      if (me.on && !me.on.sol) {
        const c = S.find(s => s.win === me.on.win), bouge = c && o("move.follow_window", true) && (c.x0 !== me.on.x0 || c.x1 !== me.on.x1), nx = bouge ? suit(me.x, me.on, c) : me.x;
        if (!c || (hide && covered(c, nx, W))) me.on = null;
        else if (o("move.follow_window", true)) { if (bouge && me.target != null) me.target = suit(me.target, me.on, c); me.x = nx; me.y = c.y; me.on = c; }
      }
      if (me.on && me.on.sol) me.on = S.find(s => s.sol && s.y === me.on.y && s.x0 === me.on.x0 && s.x1 === me.on.x1) || null;      // écran débranché, barre des tâches déplacée
      const fl = below(S, me.x, me.y, W, hide);
      if (!me.on || Math.abs(me.y - me.on.y) > 2) {
        if (fl && me.y < fl.y - 1 && o("move.gravity", true)) { me.vy = Math.min(1800, me.vy + 2600 * dt); me.y = Math.min(fl.y, me.y + me.vy * dt); me.state = "chute"; if (me.y >= fl.y) { me.on = fl; me.vy = 0; me.state = "atterrit"; me.timer = Math.max(me.timer, rnd(3, 6)); } return out(); }      // il souffle un peu avant de repartir
        me.on = fl || S.slice().sort((a, b) => Math.abs((a.x0 + a.x1) / 2 - me.x) - Math.abs((b.x0 + b.x1) / 2 - me.x))[0] || null; if (me.on) { me.y = me.on.y; me.x = Math.max(me.on.x0 + 30, Math.min(me.on.x1 - 30, me.x)); }
      }
      if (me.dort && me.on) { me.state = "dort"; me.target = null; me.v = 0; return out(); } if (me.state === "dort") { me.state = "idle"; me.timer = 5; }      // tu es absent : il dort là où il est
      me.timer -= dt; const speed = 25 + 14 * o("move.speed", 5), wander = o("move.wander", 5);
      if (me.state === "marche" && me.target != null) {
        const d = me.target - me.x;
        if (Math.abs(d) < 3) { me.v = 0; me.state = "idle"; me.timer = rnd(6, 20) * (11 - wander) / 6; }
        else { me.v = Math.min(speed, me.v + speed * 2.5 * dt, 12 + Math.abs(d) * 2.2);      // part doucement, ralentit avant de s'arrêter
          me.x += Math.sign(d) * Math.min(Math.abs(d), me.v * dt); me.dir = d > 0 ? 1 : -1;
          if (me.on && !(me.x >= me.on.x0 && me.x <= me.on.x1)) { if (me.on.sol) { const n = o("move.change_screen", true) && S.find(s => s.sol && me.x >= s.x0 && me.x <= s.x1); if (n) { me.on = n; me.y = n.y; } else { me.x = Math.max(me.on.x0, Math.min(me.on.x1, me.x)); me.state = "idle"; me.timer = rnd(3, 9); } } else me.on = null; } }
      } else if (me.timer <= 0 && o("move.walk", true) && wander > 0 && me.on) {
        // son coin préféré : il y retourne souvent, le reste du temps il se promène
        const home = o("move.home", "aucun"), fl0 = S.filter(s => s.sol), mainf = fl0.find(s => W.ecrans[s.mon][8]) || fl0[0], but = home === "aucun" || !mainf ? null : home === "bas-gauche" ? mainf.x0 + 170 : home === "bas-droite" ? mainf.x1 - 170 : null;
        if (home !== "aucun" && mainf && (!me.on.sol || but != null && Math.abs(but - me.x) > 60) && Math.random() < 0.7) {
          if (!me.on.sol) { const x1 = but != null ? but : Math.max(mainf.x0 + 60, Math.min(mainf.x1 - 60, me.x)); me.jump = { x0: me.x, y0: me.y, x1, to: mainf, t: 0 }; }
          else { me.target = but; me.state = "marche"; me.v = 0; }
          me.timer = rnd(6, 16); return out();
        }
        const r = Math.random(), near = home === "barre" ? [] : S.filter(s => !s.sol && s.win !== me.on.win && Math.abs((s.x0 + s.x1) / 2 - me.x) < 700 && s.x1 - s.x0 > 80 && !covered(s, (s.x0 + s.x1) / 2, W)), floors = S.filter(s => s.sol);
        if (o("move.jump_windows", true) && near.length && r < 0.22) { const to = pick(near); me.jump = { x0: me.x, y0: me.y, x1: rnd(to.x0 + 30, to.x1 - 30), to, t: 0 }; }
        else { let lo = me.on.x0 + 60, hi = me.on.x1 - 60; if (floors.length > 1 && me.on.sol && o("move.change_screen", true) && r > 0.85) { lo = Math.min(...floors.map(s => s.x0)) + 60; hi = Math.max(...floors.map(s => s.x1)) - 60; } if (hi > lo) { me.target = Math.max(lo, Math.min(hi, me.x + rnd(-600, 600))); me.state = "marche"; me.v = 0; } }
        me.timer = rnd(6, 16);
      }
      if (me.state === "atterrit") me.state = "idle"; if (me.state === "idle" && me.on && !me.on.sol) me.state = "assis"; else if (me.state === "assis" && (!me.on || me.on.sol)) me.state = "idle"; return out();
    };
    return me;
  }
  g.DeskBrain = { Brain, surfaces, below, covered };
})(typeof window !== "undefined" ? window : globalThis);
