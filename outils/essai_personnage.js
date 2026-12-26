// Où va le personnage du bureau (static/deskbrain.js), sans navigateur : sa fenêtre bouge, rétrécit, se range à côté, passe derrière une autre, se ferme.
//   node outils/essai_personnage.js
require("../static/deskbrain.js"); const { Brain } = globalThis.DeskBrain; let bon = 0, rate = 0;
const ecran = [0, 0, 1920, 1080, 0, 0, 1920, 1040, 1], monde = (...f) => ({ ecrans: [ecran], fenetres: f }), st = { "move.walk": false };
const ok = (n, c, d) => { c ? bon++ : (rate++, console.log("RATÉ", n, JSON.stringify(d))); };
const pose = (x, w) => { const b = Brain(x, 1040); b.on = null; b.y = w[2] - 40; for (let i = 0; i < 60; i++) b.step(1 / 30, monde(w), st); return b; };
const va = (b, W, n = 30) => { let o; for (let i = 0; i < n; i++) o = b.step(1 / 30, W, st); return o; };
const F = [7, 300, 400, 1100, 900, 5, 0, 0];
let b = pose(900, F), o = va(b, monde(F)); ok("assis sur la fenêtre", o.state === "assis" && o.y === 400 && o.x === 900, o);
o = va(b, monde([7, 500, 300, 1300, 800, 5, 0, 0])); ok("elle bouge : il suit", o.x === 1100 && o.y === 300 && o.perche, o);
b = pose(900, F); o = va(b, monde([7, 300, 400, 700, 900, 5, 0, 0])); ok("elle rétrécit : il reste dessus", o.perche && o.x <= 680 && o.y === 400, o);
b = pose(900, F); o = va(b, monde([7, 300, 400, 1500, 900, 5, 0, 0])); ok("elle s'élargit à droite : il ne bouge pas", o.x === 900 && o.perche, o);
b = pose(900, F); o = va(b, monde([7, 200, 400, 1100, 900, 5, 0, 0])); ok("elle s'élargit à gauche : il ne bouge pas", o.x === 900 && o.perche, o);
b = pose(900, F); o = va(b, monde([7, 1000, 60, 1920, 1000, 5, 0, 0])); ok("rangée dans la moitié droite : il est dessus", o.perche && o.y === 60 && o.x > 1020 && o.x < 1900, o);
b = pose(900, F); o = va(b, monde([7, 1000, 300, 1800, 800, 5, 0, 0], [9, 850, 100, 950, 600, 1, 0, 0])); ok("elle s'écarte d'une fenêtre de devant : il suit", o.perche && o.x === 1600, o);
b = pose(900, F); o = va(b, monde(F, [9, 800, 100, 1000, 600, 1, 0, 0]), 90); ok("une fenêtre passe devant lui : il descend", !o.perche && o.y === 1040, o);
b = pose(900, F); o = va(b, monde(), 90); ok("fermée : il tombe", !o.perche && o.y === 1040, o);
b = pose(900, F); o = va(b, monde([7, 300, 400, 1100, 900, 5, 1, 0]), 90); ok("agrandie : il descend", !o.perche && o.y === 1040, o);
b = Brain(900, 200); b.timer = 0; let bouge = 0; for (let i = 0; i < 90; i++) { o = b.step(1 / 30, monde(), {}); if (o.y === 1040 && o.x !== 900) bouge++; } ok("lâché : il se pose et ne repart pas aussitôt", o.y === 1040 && !bouge, o);
console.log(`personnage : ${bon} bons, ${rate} ratés`); process.exit(rate ? 1 : 0);
