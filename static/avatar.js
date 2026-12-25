// ===================================================================================
// Mode IA 3D : un personnage en 3D (WebGL, sans bibliothèque externe, marche hors connexion) qui
// suit la souris des yeux et de la tête, cligne, respire, réfléchit quand l'IA réfléchit, et bouge
// les lèvres syllabe par syllabe quand l'IA parle (événements de la voix : voice-word / voice-chunk).
// Catalogue : types de personnage, peau, morphologie, yeux, sourcils, nez, bouche, cheveux, pilosité,
// tenues, accessoires (plusieurs à la fois), expressions, fonds, éclairage, rendu « dessin animé ».
// Tout est gardé sur ce PC (plusieurs personnages, import/export).
// ===================================================================================
(function () {
  "use strict";
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const hex = (h) => { h = String(h || "#888").replace("#", ""); if (h.length === 3) h = h.split("").map(c => c + c).join(""); const n = parseInt(h, 16) || 0; return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

  // =============================================================== mathématiques (matrices colonne)
  const M = {
    id: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    mul(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; },
    t: (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1],
    s: (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1],
    rx(a) { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; },
    ry(a) { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; },
    rz(a) { const c = Math.cos(a), s = Math.sin(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; },
    persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]; },
    normal(m) {   // inverse transposée du bloc 3×3
      const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
      const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
      const det = a * A + b * B + c * C || 1e-9;
      return [A / det, B / det, C / det, -(b * i - c * h) / det, (a * i - c * g) / det, -(a * h - b * g) / det, (b * f - c * e) / det, -(a * f - c * d) / det, (a * e - b * d) / det];
    },
  };

  // =============================================================== maillages
  function param(fn, nu, nv) {   // surface paramétrée → positions, normales (calculées), indices
    const P = [], N = [], I = [];
    const at = (u, v) => fn(u, v);
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv, p = at(u, v), e = 1e-3;
      const pu = at(Math.min(1, u + e), v), pu2 = at(Math.max(0, u - e), v), pv = at(u, Math.min(1, v + e)), pv2 = at(u, Math.max(0, v - e));
      const du = [pu[0] - pu2[0], pu[1] - pu2[1], pu[2] - pu2[2]], dv = [pv[0] - pv2[0], pv[1] - pv2[1], pv[2] - pv2[2]];
      let n = [du[1] * dv[2] - du[2] * dv[1], du[2] * dv[0] - du[0] * dv[2], du[0] * dv[1] - du[1] * dv[0]];
      let l = Math.hypot(n[0], n[1], n[2]);
      if (l < 1e-9) { n = p.slice(); l = Math.hypot(n[0], n[1], n[2]) || 1; }   // pôles
      P.push(p[0], p[1], p[2]); N.push(n[0] / l, n[1] / l, n[2] / l);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; I.push(a, b, a + 1, a + 1, b, b + 1); }
    return { P, N, I };
  }
  const TAU = Math.PI * 2;
  const SHAPES = {
    // les normales sont orientées vers l'extérieur grâce à l'ordre (u = tour, v = de haut en bas)
    sphere: () => param((u, v) => { const th = u * TAU, ph = v * Math.PI; return [Math.sin(ph) * Math.sin(th), Math.cos(ph), Math.sin(ph) * Math.cos(th)]; }, 40, 28),
    dome: () => param((u, v) => { const th = u * TAU, ph = v * Math.PI / 2; return [Math.sin(ph) * Math.sin(th), Math.cos(ph), Math.sin(ph) * Math.cos(th)]; }, 40, 16),
    box: () => param((u, v) => { const th = u * TAU, ph = v * Math.PI, e = 0.32; const sg = (x) => Math.sign(x) * Math.pow(Math.abs(x), e);
      return [sg(Math.sin(ph)) * sg(Math.sin(th)), sg(Math.cos(ph)), sg(Math.sin(ph)) * sg(Math.cos(th))]; }, 40, 28),
    cyl: () => param((u, v) => { const th = u * TAU; if (v < 0.1) { const r = v / 0.1; return [r * Math.sin(th), 0.5, r * Math.cos(th)]; }
      if (v > 0.9) { const r = (1 - v) / 0.1; return [r * Math.sin(th), -0.5, r * Math.cos(th)]; } return [Math.sin(th), 0.5 - (v - 0.1) / 0.8, Math.cos(th)]; }, 32, 12),
    cone: () => param((u, v) => { const th = u * TAU; if (v > 0.85) { const r = (1 - v) / 0.15; return [r * Math.sin(th), 0, r * Math.cos(th)]; } const r = v / 0.85; return [r * Math.sin(th), 1 - r, r * Math.cos(th)]; }, 28, 10),
    torus: () => param((u, v) => { const a = u * TAU, b = v * TAU, r = 0.22; return [(1 + r * Math.cos(b)) * Math.sin(a), r * Math.sin(b), (1 + r * Math.cos(b)) * Math.cos(a)]; }, 48, 14),
    thin: () => param((u, v) => { const a = u * TAU, b = v * TAU, r = 0.07; return [(1 + r * Math.cos(b)) * Math.sin(a), r * Math.sin(b), (1 + r * Math.cos(b)) * Math.cos(a)]; }, 48, 8),
    halfthin: () => param((u, v) => { const a = (u - 0.5) * Math.PI, b = v * TAU, r = 0.09; return [(1 + r * Math.cos(b)) * Math.sin(a), (1 + r * Math.cos(b)) * Math.cos(a), r * Math.sin(b)]; }, 32, 8),
  };

  // =============================================================== moteur WebGL
  const VS = `attribute vec3 p; attribute vec3 n; uniform mat4 uMVP, uM; uniform mat3 uN; varying vec3 vN, vW;
    void main(){ vN = uN * n; vW = (uM * vec4(p,1.0)).xyz; gl_Position = uMVP * vec4(p,1.0); }`;
  const FS = `precision mediump float; varying vec3 vN, vW; uniform vec3 uC, uCam, uL, uLC, uSky, uGround, uRim; uniform float uSh, uSpec, uEm, uToon, uRimK;
    void main(){ vec3 N = normalize(vN); vec3 V = normalize(uCam - vW); if (dot(N,V) < 0.0) N = -N;
      float d = max(dot(N, uL), 0.0); if (uToon > 0.5) d = mix(0.42, 0.92, smoothstep(0.18, 0.3, d)) + smoothstep(0.82, 0.88, d) * 0.1;
      float d2 = max(dot(N, normalize(vec3(-0.6, 0.2, 0.5))), 0.0) * 0.25;
      vec3 amb = mix(uGround, uSky, N.y * 0.5 + 0.5);
      float sp = pow(max(dot(reflect(-uL, N), V), 0.0), uSh) * uSpec; if (uToon > 0.5) sp = step(0.5, sp) * uSpec * 0.6;
      float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * uRimK;
      vec3 col = uC * (amb * 0.55 + uLC * d * 0.75 + d2) + vec3(sp) + uRim * rim + uC * uEm;
      gl_FragColor = vec4(pow(col, vec3(0.92)), 1.0); }`;
  function Engine(canvas) {
    const gl = canvas.getContext("webgl", { antialias: true, alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error("WebGL indisponible");
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
    const U = {}; ["uMVP", "uM", "uN", "uC", "uCam", "uL", "uLC", "uSky", "uGround", "uRim", "uSh", "uSpec", "uEm", "uToon", "uRimK"].forEach(k => U[k] = gl.getUniformLocation(pr, k));
    const aP = gl.getAttribLocation(pr, "p"), aN = gl.getAttribLocation(pr, "n");
    const meshes = {};
    for (const k in SHAPES) {
      const g = SHAPES[k](), b1 = gl.createBuffer(), b2 = gl.createBuffer(), b3 = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b1); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(g.P), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, b2); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(g.N), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b3); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(g.I), gl.STATIC_DRAW);
      meshes[k] = { b1, b2, b3, n: g.I.length };
    }
    gl.enable(gl.DEPTH_TEST); gl.enableVertexAttribArray(aP); gl.enableVertexAttribArray(aN);
    let VP = M.id(), cam = [0, 0, 5];
    return {
      gl,
      frame(w, h, light) {
        gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        cam = [0, 0.18, 5.2];
        VP = M.mul(M.persp(0.5, w / h, 0.1, 50), M.t(-cam[0], -cam[1], -cam[2]));
        gl.uniform3fv(U.uCam, cam);
        const L = light.dir, l = Math.hypot(L[0], L[1], L[2]);
        gl.uniform3fv(U.uL, [L[0] / l, L[1] / l, L[2] / l]); gl.uniform3fv(U.uLC, light.color); gl.uniform3fv(U.uSky, light.sky); gl.uniform3fv(U.uGround, light.ground);
        gl.uniform3fv(U.uRim, light.rim); gl.uniform1f(U.uRimK, light.rimK); gl.uniform1f(U.uToon, light.toon ? 1 : 0);
      },
      draw(shape, m, color, mat) {
        const me = meshes[shape]; if (!me) return;
        gl.bindBuffer(gl.ARRAY_BUFFER, me.b1); gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, me.b2); gl.vertexAttribPointer(aN, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, me.b3);
        gl.uniformMatrix4fv(U.uMVP, false, M.mul(VP, m)); gl.uniformMatrix4fv(U.uM, false, m); gl.uniformMatrix3fv(U.uN, false, M.normal(m));
        gl.uniform3fv(U.uC, color); gl.uniform1f(U.uSh, (mat && mat.sh) || 24); gl.uniform1f(U.uSpec, mat && mat.spec != null ? mat.spec : 0.12); gl.uniform1f(U.uEm, (mat && mat.em) || 0);
        gl.drawElements(gl.TRIANGLES, me.n, gl.UNSIGNED_SHORT, 0);
      },
    };
  }

  // =============================================================== catalogue
  const C = {
    kind: [["humain", "Humain"], ["robot", "Robot"], ["chat", "Chat"], ["renard", "Renard"], ["alien", "Alien"], ["fantome", "Fantôme"], ["ours", "Ours"], ["lapin", "Lapin"]],
    skin: ["#ffe0cc", "#f8d0b4", "#eebd9c", "#e0a882", "#c98d66", "#a96f4c", "#8a5638", "#6b3f27", "#4a2b1b", "#f4c7c3",
      "#b9c4cc", "#9fb7ff", "#a6e3a1", "#c7a6ff", "#ffb3d9", "#e8e8f0", "#7a7f8c", "#3b3f4a", "#ffd27a", "#ff8a65"],
    faceShape: [["ovale", "Ovale", [1, 1.12, 0.95]], ["rond", "Rond", [1.06, 1.02, 0.98]], ["long", "Long", [0.94, 1.22, 0.95]], ["carre", "Carré", [1.08, 1.06, 0.95]],
      ["coeur", "Cœur", [1.04, 1.1, 0.92]], ["chibi", "Chibi", [1.18, 1.12, 1.05]], ["fin", "Fin", [0.88, 1.14, 0.9]], ["large", "Large", [1.16, 1.0, 0.98]]],
    eyeShape: [["rond", "Ronds", 1], ["amande", "En amande", 0.72], ["grand", "Grands (manga)", 1.25], ["endormi", "Endormis", 0.55], ["chat", "Pupilles de chat", 1], ["mignon", "Mignons", 1.1], ["vifs", "Vifs", 0.85]],
    eyeColor: ["#3b2a20", "#6b4a2b", "#2f6fb3", "#4fa3d9", "#3f8f5a", "#7cb342", "#8e6bbf", "#c0392b", "#e6a400", "#9aa5b1", "#1b1b1b", "#00d4ff", "#ff4fd8", "#ffffff"],
    brows: [["naturels", "Naturels", 1, 0.03], ["fins", "Fins", 0.9, 0.018], ["epais", "Épais", 1.05, 0.05], ["arques", "Arqués", 1, 0.03], ["droits", "Droits", 1.1, 0.032], ["aucun", "Aucun", 0, 0]],
    nose: [["petit", "Petit", [0.07, 0.06, 0.06]], ["bouton", "Bouton", [0.09, 0.08, 0.08]], ["long", "Long", [0.07, 0.11, 0.09]], ["large", "Large", [0.12, 0.08, 0.08]], ["fin", "Fin", [0.05, 0.1, 0.07]], ["animal", "Truffe", [0.1, 0.07, 0.08]], ["aucun", "Aucun", [0, 0, 0]]],
    lips: ["#c8696b", "#b5525c", "#d98a8a", "#a0474f", "#7d3a3a", "#e07aa0", "#9b4dca", "#3b3b3b", "#c0392b", "#f0a0a0"],
    hair: [["court", "Court"], ["frange", "Frange"], ["meche", "Mèche sur le côté"], ["mi_long", "Mi-long"], ["long", "Long"], ["carre", "Carré (bob)"], ["queue", "Queue de cheval"],
      ["chignon", "Chignon"], ["couettes", "Couettes"], ["tresses", "Tresses"], ["afro", "Afro"], ["boucles", "Boucles"], ["pics", "Pics (manga)"], ["punk", "Crête punk"], ["rase", "Rasé"], ["chauve", "Chauve"]],
    hairColor: ["#1c1410", "#3a2416", "#5b3a22", "#8a5a33", "#b07a43", "#d8b26e", "#f1dba3", "#e8e8e8", "#9aa0a6", "#a33a2a", "#d2502a",
      "#ff6fae", "#b06bff", "#4b6bff", "#25c2c2", "#3ccf6e", "#111111", "#ffffff"],
    beard: [["aucune", "Aucune"], ["moustache", "Moustache"], ["bouc", "Bouc"], ["courte", "Barbe courte"], ["pleine", "Barbe pleine"]],
    outfit: [["tshirt", "T-shirt"], ["sweat", "Sweat à capuche"], ["chemise", "Chemise"], ["costume", "Costume et cravate"], ["pull", "Pull col roulé"], ["veste", "Veste"],
      ["armure", "Armure"], ["robe", "Robe"], ["kimono", "Kimono"], ["combinaison", "Combinaison spatiale"], ["blouse", "Blouse de labo"], ["debardeur", "Débardeur"]],
    color: ["#1f2937", "#111827", "#f5f5f5", "#7c3aed", "#2563eb", "#0ea5e9", "#10b981", "#84cc16", "#eab308", "#f97316", "#ef4444", "#ec4899", "#a16207", "#6b7280", "#c0c0c8", "#d4af37"],
    acc: [["lunettes", "Lunettes rondes"], ["lunettes_carrees", "Lunettes carrées"], ["soleil", "Lunettes de soleil"], ["casque", "Casque audio"], ["bonnet", "Bonnet"], ["casquette", "Casquette"],
      ["chapeau", "Chapeau"], ["couronne", "Couronne"], ["aureole", "Auréole"], ["cornes", "Cornes"], ["oreilles_chat", "Oreilles de chat"], ["antenne", "Antenne"],
      ["noeud", "Nœud"], ["fleur", "Fleur"], ["boucles", "Boucles d'oreilles"], ["collier", "Collier"], ["echarpe", "Écharpe"], ["masque", "Masque de nuit"], ["taches", "Taches de rousseur"], ["joues", "Joues roses"], ["cicatrice", "Cicatrice"], ["monocle", "Monocle"]],
    expression: [["neutre", "Neutre"], ["sourire", "Souriante"], ["joie", "Joyeuse"], ["malice", "Malicieuse"], ["serieux", "Sérieuse"], ["timide", "Timide"], ["surprise", "Surprise"], ["blase", "Blasée"]],
    bg: [["aucun", "Transparent"], ["theme", "Couleurs du thème"], ["nuit", "Nuit"], ["aube", "Aube"], ["ocean", "Océan"], ["foret", "Forêt"], ["neon", "Néon"], ["studio", "Studio photo"], ["sakura", "Sakura"], ["espace", "Espace"], ["neige", "Neige"], ["pluie", "Pluie"], ["image", "Mon image…"]],
  };
  const DEFAULT = { name: "Nyx", kind: "humain", skin: "#f8d0b4", faceShape: "ovale", headSize: 1, jaw: 1, cheek: 1,
    eyeShape: "mignon", eyeColor: "#8e6bbf", eyeSize: 1, eyeGap: 1, eyeY: 0, brows: "naturels", browColor: "", nose: "petit", noseSize: 1,
    mouthW: 1, lipColor: "#c8696b", lipThick: 1, hair: "carre", hairColor: "#3a2416", hairShine: 0.5, beard: "aucune",
    outfit: "sweat", outfitColor: "#7c3aed", outfitColor2: "#f5f5f5", acc: ["casque"], accColor: "#1f2937", expression: "sourire",
    bg: "sakura", toon: true, rim: "#9b8cff", light: "#fff5ea", track: 1, blink: 1, energy: 1, subtitles: true, autoSpeak: false, model: "depart", frame: "auto", adapt: true };
  const PRESETS = [
    { name: "Nyx", desc: "Assistante au casque", over: {} },
    { name: "Léo", desc: "Lunettes et chemise", over: { skin: "#e0a882", hair: "court", hairColor: "#1c1410", eyeShape: "amande", eyeColor: "#3b2a20", outfit: "chemise", outfitColor: "#f5f5f5", outfitColor2: "#2563eb", acc: ["lunettes_carrees"], beard: "courte", faceShape: "carre", expression: "sourire", lipColor: "#a0474f" } },
    { name: "Sakura", desc: "Manga aux couettes roses", over: { skin: "#ffe0cc", hair: "couettes", hairColor: "#ff6fae", eyeShape: "grand", eyeColor: "#4fa3d9", outfit: "kimono", outfitColor: "#ec4899", outfitColor2: "#f5f5f5", acc: ["fleur", "joues"], faceShape: "chibi", expression: "joie", bg: "sakura" } },
    { name: "Unit-7", desc: "Robot à visière", over: { kind: "robot", skin: "#c0c0c8", hair: "chauve", eyeShape: "rond", eyeColor: "#00d4ff", outfit: "armure", outfitColor: "#6b7280", acc: ["antenne"], expression: "neutre", bg: "neon", rim: "#00d4ff", toon: false } },
    { name: "Minou", desc: "Chat curieux", over: { kind: "chat", skin: "#f1a35b", hair: "chauve", eyeShape: "chat", eyeColor: "#7cb342", nose: "animal", outfit: "echarpe" in {} ? "pull" : "pull", outfitColor: "#ef4444", acc: ["noeud"], expression: "malice", bg: "foret" } },
    { name: "Zorg", desc: "Alien bienveillant", over: { kind: "alien", skin: "#a6e3a1", hair: "chauve", eyeShape: "grand", eyeColor: "#111111", nose: "aucun", outfit: "combinaison", outfitColor: "#c0c0c8", acc: ["antenne"], expression: "surprise", bg: "espace" } },
    { name: "Ambre", desc: "Rousse et taches de rousseur", over: { skin: "#ffe0cc", hair: "long", hairColor: "#d2502a", eyeColor: "#3f8f5a", acc: ["taches", "boucles"], outfit: "pull", outfitColor: "#10b981", expression: "sourire", bg: "aube" } },
    { name: "Kai", desc: "Afro et casque audio", over: { skin: "#6b3f27", hair: "afro", hairColor: "#111111", eyeColor: "#3b2a20", outfit: "sweat", outfitColor: "#f97316", acc: ["casque"], beard: "bouc", expression: "joie", bg: "nuit" } },
    { name: "Reine", desc: "Couronne et robe", over: { hair: "chignon", hairColor: "#f1dba3", eyeColor: "#2f6fb3", outfit: "robe", outfitColor: "#7c3aed", acc: ["couronne", "collier"], expression: "serieux", lipColor: "#b5525c", bg: "studio" } },
    { name: "Spectre", desc: "Fantôme timide", over: { kind: "fantome", skin: "#e8e8f0", hair: "chauve", eyeShape: "rond", eyeColor: "#1b1b1b", nose: "aucun", outfit: "robe", outfitColor: "#e8e8f0", acc: ["joues"], expression: "timide", bg: "nuit" } },
    { name: "Professeur", desc: "Blouse, monocle et barbe", over: { skin: "#eebd9c", hair: "rase", hairColor: "#e8e8e8", beard: "pleine", outfit: "blouse", outfitColor: "#f5f5f5", acc: ["monocle"], eyeShape: "vifs", expression: "malice", bg: "studio" } },
    { name: "Ourson", desc: "Tout doux", over: { kind: "ours", skin: "#8a5638", hair: "chauve", nose: "animal", eyeShape: "rond", eyeColor: "#1b1b1b", outfit: "echarpe" in {} ? "pull" : "pull", outfitColor: "#eab308", acc: ["echarpe"], expression: "joie", bg: "foret" } },
    { name: "Lapinou", desc: "Lapin pastel", over: { kind: "lapin", skin: "#f5f5f5", hair: "chauve", nose: "animal", eyeShape: "grand", eyeColor: "#c0392b", outfit: "tshirt", outfitColor: "#ec4899", acc: ["joues", "noeud"], expression: "sourire", bg: "sakura" } },
    { name: "Démon", desc: "Cornes et crête", over: { skin: "#ff8a65", hair: "punk", hairColor: "#111111", eyeColor: "#e6a400", eyeShape: "chat", outfit: "veste", outfitColor: "#111827", acc: ["cornes", "cicatrice"], expression: "malice", bg: "neon", rim: "#ff4fd8" } },
    { name: "Ange", desc: "Auréole et douceur", over: { hair: "boucles", hairColor: "#f1dba3", eyeColor: "#4fa3d9", outfit: "robe", outfitColor: "#f5f5f5", acc: ["aureole"], expression: "sourire", bg: "aube" } },
  ];
  const BG = { aucun: "transparent", theme: "radial-gradient(120% 90% at 50% 20%, color-mix(in srgb, var(--accent) 35%, transparent), transparent 70%)",
    nuit: "radial-gradient(120% 90% at 50% 10%, #26305a, #0b0e1c 70%)", aube: "linear-gradient(180deg, #ffb59a, #ffd7a8 55%, #f7e6c4)",
    ocean: "linear-gradient(180deg, #0b5a8a, #0a3554 70%, #06243a)", foret: "radial-gradient(120% 90% at 50% 15%, #4e8a4a, #1c3a22 75%)",
    neon: "radial-gradient(90% 70% at 50% 30%, #3a1066, #0c0418 70%), linear-gradient(90deg, #ff4fd822, #00d4ff22)",
    studio: "radial-gradient(80% 70% at 50% 35%, #f2f2f2, #b9b9c2 80%)", sakura: "radial-gradient(110% 80% at 50% 20%, #ffe3ef, #f7b6cf 75%)",
    espace: "radial-gradient(1px 1px at 20% 30%, #fff, transparent), radial-gradient(1px 1px at 70% 60%, #fff, transparent), radial-gradient(1.5px 1.5px at 40% 80%, #fff, transparent), radial-gradient(120% 90% at 50% 20%, #1b1640, #05040d 70%)" };
  const EXPR = {   // sourcils (angle, hauteur), sourire, ouverture de base, paupières
    neutre: { ba: 0, by: 0, sm: 0.1, mo: 0, lid: 1, tilt: 0 }, sourire: { ba: 0.05, by: 0.01, sm: 0.6, mo: 0, lid: 0.95, tilt: 0.03 },
    joie: { ba: 0.12, by: 0.03, sm: 1, mo: 0.25, lid: 0.8, tilt: 0.05 }, malice: { ba: -0.18, by: 0, sm: 0.45, mo: 0, lid: 0.8, tilt: -0.06, asym: 1 },
    serieux: { ba: -0.15, by: -0.015, sm: -0.1, mo: 0, lid: 0.9, tilt: 0 }, timide: { ba: 0.22, by: 0.02, sm: 0.3, mo: 0, lid: 0.75, tilt: 0.1 },
    surprise: { ba: 0.1, by: 0.06, sm: 0, mo: 0.5, lid: 1.15, tilt: 0 }, blase: { ba: -0.05, by: -0.01, sm: -0.05, mo: 0, lid: 0.55, tilt: -0.03 },
    reflexion: { ba: 0.08, by: 0.03, sm: -0.05, mo: 0, lid: 0.85, tilt: 0.08, look: [0.35, 0.3] }, triste: { ba: 0.3, by: 0, sm: -0.5, mo: 0, lid: 0.8, tilt: 0.04 },
  };

  // =============================================================== personnage
  let A = Object.assign({}, DEFAULT);
  try { Object.assign(A, JSON.parse(localStorage.getItem("avatarCfg") || "{}")); } catch (_) {}
  const modern = () => { if (!A.model) A.model = "depart"; if (A.frame === "buste" && !A.frameChosen) A.frame = "auto"; }; modern();   // avant la 1.3, « buste » était imposé
  // Le personnage choisi est aussi gardé par le serveur : toutes les fenêtres (et celle du bureau) montrent le même
  const share = (at) => fetch("/personnage3d", { method: "POST", headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: JSON.stringify({ at, avatarCfg: A, avatarTune: TUNE, voiceProfile: localStorage.getItem("voiceProfile") || "" }) }).catch(() => {});
  const saveCfg = () => { const at = Date.now(); try { localStorage.setItem("avatarCfg", JSON.stringify(A)); localStorage.setItem("avatarAt", String(at)); } catch (_) {} share(at); };
  async function syncCfg() {
    let r; try { r = await (await fetch("/personnage3d", { cache: "no-store" })).json(); } catch (_) { return; }
    const mine = +(localStorage.getItem("avatarAt") || 0);
    if (r.avatarCfg && r.at > mine) {
      A = Object.assign({}, DEFAULT, r.avatarCfg); modern(); TUNE = r.avatarTune || {};
      try { localStorage.setItem("avatarCfg", JSON.stringify(A)); localStorage.setItem("avatarTune", JSON.stringify(TUNE)); localStorage.setItem("avatarAt", String(r.at)); if (r.voiceProfile && window.AVATAR_EMBED) localStorage.setItem("voiceProfile", r.voiceProfile); } catch (_) {}
    } else if (!window.AVATAR_EMBED && localStorage.getItem("avatarCfg") && (!r.at || mine > r.at)) share(mine || 1);
  }
  // Réglages propres à chaque modèle importé (lèvres, suivi, cadrage, sens)
  let TUNE = {}; try { TUNE = JSON.parse(localStorage.getItem("avatarTune") || "{}"); } catch (_) {}
  const tuneOf = (id) => Object.assign({ lip: 1, track: 1, zoom: 1, y: 0, flip: false }, TUNE[id] || {});
  const saveTune = (id, t) => { TUNE[id] = t; try { localStorage.setItem("avatarTune", JSON.stringify(TUNE)); } catch (_) {} saveCfg(); };

  // État animé
  const S = { yaw: 0, pitch: 0, gx: 0, gy: 0, open: 0, wide: 0.5, blink: 0, nextBlink: 2, breath: 0, mood: null, moodUntil: 0, busy: false, talk: 0, wave: 0 };
  const visemes = [];
  S.listenUntil = 0;
  document.addEventListener("input", (e) => { if (e.target && e.target.id === "input") S.listenUntil = performance.now() + 1800; });   // file de formes de bouche [{o, w, d}]
  const mouse = { x: innerWidth / 2, y: innerHeight / 2 };
  addEventListener("mousemove", (e) => { mouse.x = e.clientX; mouse.y = e.clientY; }, { passive: true });
  const VIE = { yeux: true, gestes: true, vise: null, t: 0 };      // réglages du Compagnon : suivre la souris, petits gestes. « vise » : direction donnée par le personnage du bureau

  function viseme(ch) {
    ch = ch.toLowerCase();
    if ("aàâ".includes(ch)) return { o: 0.95, w: 0.65, k: "aa" };
    if ("eéèêë".includes(ch)) return { o: 0.5, w: 0.8, k: "ee" };
    if ("iîïy".includes(ch)) return { o: 0.3, w: 0.95, k: "ih" };
    if ("oôö".includes(ch)) return { o: 0.75, w: 0.25, k: "oh" };
    if ("uùûü".includes(ch)) return { o: 0.4, w: 0.15, k: "ou" };
    if ("mbp".includes(ch)) return { o: 0, w: 0.5 };
    if ("fv".includes(ch)) return { o: 0.12, w: 0.6 };
    if ("lnrdt".includes(ch)) return { o: 0.25, w: 0.55 };
    if ("sz".includes(ch)) return { o: 0.15, w: 0.85 };
    if (/\s|[.,;:!?]/.test(ch)) return { o: 0.04, w: 0.5, pause: /[.,;:!?]/.test(ch) };
    return { o: 0.3, w: 0.5 };
  }
  // Phonèmes du français (approximation à partir de l'écrit) : digrammes (ou, eau, ai, an, on, in, oi, ch…),
  // lettres muettes en fin de mot, et fermeture nette des lèvres sur m / b / p. Chaque son a sa durée relative.
  const DIGRAPHS = [
    ["eaux", "oh", 0.7, 0.25, 1.3], ["eau", "oh", 0.7, 0.25, 1.3], ["aient", "ee", 0.5, 0.8, 1.2], ["ent$", null, 0, 0.5, 0], ["es$", null, 0.05, 0.5, 0.2],
    ["oin", "ou", 0.4, 0.2, 1.2], ["oi", "aa", 0.85, 0.4, 1.3], ["oy", "aa", 0.85, 0.4, 1.3], ["ou", "ou", 0.4, 0.12, 1.2], ["où", "ou", 0.4, 0.12, 1.2],
    ["au", "oh", 0.7, 0.25, 1.2], ["ai", "ee", 0.55, 0.8, 1.15], ["ei", "ee", 0.55, 0.8, 1.15], ["eu", "oh", 0.45, 0.3, 1.1], ["œu", "oh", 0.45, 0.3, 1.1],
    ["ain", "ee", 0.45, 0.75, 1.2], ["ein", "ee", 0.45, 0.75, 1.2], ["in", "ee", 0.45, 0.75, 1.1], ["un", "ee", 0.45, 0.7, 1.1],
    ["an", "aa", 0.75, 0.55, 1.2], ["am", "aa", 0.75, 0.55, 1.2], ["en", "aa", 0.7, 0.55, 1.2], ["em", "aa", 0.7, 0.55, 1.2],
    ["on", "oh", 0.65, 0.2, 1.2], ["om", "oh", 0.65, 0.2, 1.2], ["ch", "ou", 0.25, 0.15, 0.8], ["gn", null, 0.2, 0.6, 0.7], ["qu", null, 0.2, 0.5, 0.6],
    ["th", null, 0.18, 0.55, 0.6], ["ph", null, 0.1, 0.6, 0.7], ["ll", null, 0.25, 0.55, 0.6],
  ];
  function phonemes(word) {
    const w = word.toLowerCase().replace(/[^a-zàâäéèêëîïôöùûüçœ']/g, "");
    const out = [];
    let i = 0;
    while (i < w.length) {
      let hit = null;
      for (const [pat, k, o, wd, len] of DIGRAPHS) {
        const end = pat.endsWith("$"), pp = end ? pat.slice(0, -1) : pat;
        if (w.startsWith(pp, i) && (!end || i + pp.length === w.length)) {
          // « on », « an », « in » nasals seulement si pas suivis d'une voyelle (sinon : « o » + « n »)
          if (/^(an|am|en|em|on|om|in|un|ain|ein|oin)$/.test(pp) && /[aeiouyéèêàâ]/.test(w[i + pp.length] || "")) continue;
          hit = { k, o, w: wd, len, n: pp.length }; break;
        }
      }
      if (hit) { if (hit.len > 0) out.push(hit); i += hit.n; continue; }
      const ch = w[i];
      // lettres muettes en fin de mot (e, s, t, d, x, p, z)
      if (i === w.length - 1 && w.length > 2 && "estdxpz".includes(ch)) { if (ch === "e") out.push({ k: null, o: 0.08, w: 0.5, len: 0.3 }); i++; continue; }
      const v = viseme(ch);
      const vowel = !!v.k, closed = "mbp".includes(ch);
      out.push({ k: v.k || null, o: closed ? 0 : v.o, w: v.w, len: vowel ? 1.0 : closed ? 0.75 : 0.6, closed });
      i++;
    }
    return out;
  }
  function queueText(text, rate) {
    const cps = 14 * (rate || 1);   // caractères lus par seconde (≈ français, vitesse 1)
    let lastK = "aa";
    String(text).split(/(\s+|[.,;:!?…]+)/).forEach(tok => {
      if (!tok) return;
      if (/^[\s]+$/.test(tok)) { visemes.push({ o: 0.03, w: 0.5, k: null, d: 0.35 / cps }); return; }
      if (/^[.,;:!?…]+$/.test(tok)) { visemes.push({ o: 0, w: 0.5, k: null, d: (/[.!?…]/.test(tok) ? 4.5 : 2.6) / cps }); return; }
      const ph = phonemes(tok);
      if (!ph.length) { visemes.push({ o: 0.3, w: 0.5, k: lastK, d: tok.length / cps }); return; }
      const total = ph.reduce((a, b) => a + b.len, 0), dur = Math.max(0.12, tok.length / cps);
      ph.forEach((p, j) => {
        if (p.k) lastK = p.k;
        const emph = j === 0 ? 1.08 : 1;   // un peu plus d'ouverture en début de mot
        visemes.push({ o: Math.min(1, p.o * emph), w: p.w, k: p.k || (p.o > 0.1 ? lastK : null), d: p.len / total * dur, closed: !!p.closed });
      });
    });
    while (visemes.length > 500) visemes.shift();
  }
  addEventListener("voice-word", (e) => { const d = e.detail || {}; if (d.end) return; visemes.length = Math.min(visemes.length, 4); queueText((d.word || "") + " ", d.rate); S.talk = 1; });
  let lastChunk = null;
  addEventListener("voice-chunk", (e) => { lastChunk = e.detail; visemes.length = 0; queueText((e.detail.text || "").slice(0, 26), e.detail.rate); S.talk = 1;
    // si la voix n'envoie pas les mots un par un, on anime toute la phrase au bon rythme
    setTimeout(() => { if (lastChunk === e.detail && visemes.length < 3) queueText(e.detail.text.slice(26), e.detail.rate); }, 450); });
  addEventListener("voice-end", () => { visemes.length = 0; S.talk = 0; });
  addEventListener("voice-start", () => { S.talk = 1; });

  // Humeur selon ce que fait l'IA
  const prevExtra = window.handleExtraEvent;
  window.handleExtraEvent = function (msg) {
    try {
      const t = msg && msg.type;
      if (t === "tool_start" && msg.payload) { const n = String(msg.payload.tool || ""); S.toolG = /python|code|shell|file|write|edit|terminal|git|install/i.test(n) ? "ordinateur" : /search|web|research|read|doc|librar|memory/i.test(n) ? "lire" : /music|spotify/i.test(n) ? "rythme" : "reflechir"; S.toolUntil = performance.now() + 15000; }
      if (t === "stream_start" || t === "error") S.toolUntil = 0;
      if (t === "thinking_chunk" || t === "tool_start" || t === "thought") { S.busy = true; S.mood = "reflexion"; S.moodUntil = performance.now() + 2500; }
      else if (t === "stream_start") { S.mood = null; S.busy = false; }
      else if (t === "error") { S.mood = "triste"; S.moodUntil = performance.now() + 4000; }
      else if (t === "avatar" && msg.payload) { const e = msg.payload.expression; if (e === "clin") { S.blink = 1; S.mood = "malice"; } else S.mood = e; S.moodUntil = performance.now() + (msg.payload.secs || 3) * 1000; }
    } catch (_) {}
    return prevExtra ? prevExtra(msg) : false;
  };
  // Humeur d'après la réponse : excuses → triste, question → curieux, exclamations et émojis joyeux → joie
  function moodFromText(t) {
    t = String(t || "").slice(0, 600).toLowerCase();
    if (/désolée?|malheureusement|impossible|je ne peux pas|erreur/.test(t)) return "triste";
    if (/(waouh|incroyable|wow|oh !|surpris)/.test(t)) return "surprise";
    if (/[😄😊🥳🎉✨😁]|super|génial|parfait|bravo|!\s*$/.test(t)) return "joie";
    if (/\?\s*$/.test(t.trim())) return "timide";
    return "sourire";
  }
  addEventListener("agent-idle", () => { S.busy = false; S.toolUntil = 0; const w1 = performance.now(); const md = moodNow(), pickG = (l) => l[Math.floor(Math.random() * l.length)];
    const rg = md === "joie" ? pickG(["applaudir", "victoire", "rythme", "coeur", "courage"]) : md === "surprise" ? "surprise" : md === "triste" ? "timide" : md === "timide" ? "pointer" : Math.random() < 0.3 ? "oui" : "";
    if (rg && A.adapt !== false) doGesture(rg, 2800); void w1;
    { const w0 = [...document.querySelectorAll("#chat .msg-wrap.agent .bubble")].pop(); S.mood = moodFromText(w0 && (w0.dataset.raw || w0.innerText)); }
    S.moodUntil = performance.now() + 2600;
    // La voix ne parle toute seule QUE si tu l'as demandé : mode voix, ou « Lire chaque réponse » coché (avatar ou réglages)
    if (on && !window.AVATAR_EMBED && A.autoSpeak === true && A.autoSpeakChosen && window.Speech) {
      const w = [...document.querySelectorAll("#chat .msg-wrap.agent")].pop();
      let auto = false; try { auto = !!JSON.parse(localStorage.getItem("uiPrefs") || "{}").autoSpeak; } catch (_) {}
      if (w && !auto && !(window.VoiceMode && window.VoiceMode.on())) { const b = w.querySelector(".bubble"); window.Speech.speak(b.dataset.raw || b.innerText, w.querySelector('[data-act="speak"]')); }
    } });

  const moodNow = () => { const w = [...document.querySelectorAll("#chat .msg-wrap.agent .bubble")].pop(); return w ? moodFromText(w.dataset.raw || w.innerText) : ""; };
  // =============================================================== adaptation à ce qui se passe
  // Son corps suit ce que fait l'IA (elle code, elle lit, elle réfléchit), toi (tu écris, tu t'absentes), la musique et l'heure ;
  // sa lumière suit le thème et le moment de la journée.
  const doGesture = (g, ms) => { S.doG = g; S.doUntil = performance.now() + (ms || 3000); };
  let lastAct = performance.now(), playing = false;
  ["pointermove", "keydown", "wheel", "pointerdown"].forEach(ev => addEventListener(ev, () => { const t = performance.now(); if (t - lastAct > 300000) { S.doG = "saluer"; S.doUntil = t + 3200; } lastAct = t; }, { passive: true }));
  setInterval(async () => { if (!on || document.hidden || window.AVATAR_EMBED || A.adapt === false) return; try { playing = !!(await (await fetch("/music/now")).json()).playing; } catch (_) { playing = false; } }, 12000);
  function bodyFor(c) {
    if (c.adapt === false) return { idle: true };
    const t = performance.now(), g = (x) => ({ pose: "debout", gesture: x });
    if (S.talk) return { pose: "debout" };
    if (t < (S.toolUntil || 0)) return g(S.toolG);
    if (S.busy) return g("reflechir");
    if (t < (S.doUntil || 0)) return g(S.doG);
    if (window.VoiceMode && window.VoiceMode.on && window.VoiceMode.on()) return g("ecouter");
    if (playing) return g("rythme");
    if (t - lastAct > 600000) return g("somnole");
    return { idle: VIE.gestes };
  }
  const themeRim = () => { const m = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim(); return /^#[0-9a-f]{6}$/i.test(m) ? m : null; };
  let tint = { at: 0 };
  function lightFor(c) {
    if (c.adapt === false) return { rim: hex(c.rim), color: hex(c.light) };
    if (!tint.color || performance.now() - tint.at > 3000) {
      const h = new Date().getHours() + new Date().getMinutes() / 60, k = h >= 21 || h < 6 ? [0.86, 0.88, 1] : h >= 17.5 || h < 8 ? [1, 0.93, 0.86] : [1, 1, 1];
      tint = { at: performance.now(), color: hex(c.light).map((v, i) => v * k[i]), rim: hex(c.rim === DEFAULT.rim ? themeRim() || c.rim : c.rim) };
    }
    return tint;
  }

  // =============================================================== dessin du personnage
  // État animé commun au personnage dessiné et aux modèles importés
  S.vis = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 };
  function animate(dt, canvas, c) {
    const moodKey = (S.mood && performance.now() < S.moodUntil) ? S.mood : (S.busy ? "reflexion" : c.expression);
    const ex = EXPR[moodKey] || EXPR.neutre;
    const r = canvas.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height * 0.38;
    let tx = clamp((mouse.x - cx) / (innerWidth * 0.5), -1, 1), ty = clamp((mouse.y - cy) / (innerHeight * 0.5), -1, 1);
    if (!VIE.yeux) tx = ty = 0; else if (VIE.vise && performance.now() - VIE.t < 4000) [tx, ty] = VIE.vise;
    if (ex.look) { tx = ex.look[0]; ty = -ex.look[1]; }
    // Tu écris : il regarde ce que tu tapes (la zone de saisie), avec un petit sourire attentif
    if (performance.now() < S.listenUntil && !S.talk) {
      const inp = document.getElementById("input");
      if (inp) { const ir = inp.getBoundingClientRect(); tx = clamp((ir.left + ir.width * 0.3 + (inp.value.length % 40) * 6 - cx) / (innerWidth * 0.5), -1, 1); ty = clamp((ir.top - cy) / (innerHeight * 0.5), -1, 1); }
    }
    const tr = c.track == null ? 1 : +c.track;
    const k = 1 - Math.pow(0.002, dt);
    S.yaw = lerp(S.yaw, tx * 0.55 * tr, k * 0.6); S.pitch = lerp(S.pitch, ty * 0.32 * tr, k * 0.6);
    S.gx = lerp(S.gx, tx * tr, k); S.gy = lerp(S.gy, ty * tr, k);
    S.breath += dt * 1.6 * (0.6 + 0.4 * (c.energy || 1));
    S.nextBlink -= dt * (c.blink == null ? 1 : +c.blink);
    if (S.nextBlink <= 0) { S.blink = 1; S.nextBlink = 2 + Math.random() * 4 - (Math.random() < 0.15 ? 1.6 : 0); }
    S.blink = Math.max(0, S.blink - dt * 7);
    const blinkAmt = S.blink > 0.5 ? (1 - S.blink) * 2 : S.blink * 2;
    // Au repos la bouche reste fermée : elle ne s'ouvre que pendant la parole (file de visèmes)
    let target = { o: 0, w: 0.5 + ex.sm * 0.25, k: null };
    let closing = false;
    if (visemes.length) {
      const v = visemes[0]; v.d -= dt;
      // anticipation : on glisse déjà vers le son suivant pendant la fin du son actuel (coarticulation)
      const nx = visemes[1], mix = nx && v.d < 0.035 ? 0.35 : 0;
      target = { o: Math.max(ex.mo * 0.5, v.o * 0.9 * (1 - mix) + (nx ? nx.o * 0.9 * mix : 0)), w: v.w, k: v.k || (mix && nx.k) || null };
      closing = !!v.closed;
      if (v.d <= 0) visemes.shift();
    }
    S.open = lerp(S.open, target.o, 1 - Math.pow(0.00002, dt)); S.wide = lerp(S.wide, target.w, 1 - Math.pow(0.0005, dt));
    const kUp = 1 - Math.pow(0.000004, dt), kDown = 1 - Math.pow(closing ? 0.000001 : 0.0006, dt);
    for (const key in S.vis) { const goal = key === target.k ? target.o : 0; S.vis[key] = lerp(S.vis[key], goal, goal > S.vis[key] ? kUp : kDown); }
    return { ex, blinkAmt, moodKey, lid: clamp(ex.lid * (1 - blinkAmt), 0, 1.2) };
  }
  function animFor(dt, canvas, c) {
    const a = animate(dt, canvas, c);
    return { yaw: S.yaw, pitch: S.pitch, gx: S.gx, gy: S.gy, blink: Math.max(a.blinkAmt, a.ex.lid < 0.7 ? (1 - a.ex.lid) * 0.6 : 0), visemes: S.vis, speaking: visemes.length > 0 || S.talk || Object.values(S.vis).some(x => x > 0.04),
      mood: a.moodKey, tilt: a.ex.tilt, breath: S.breath };
  }
  function render(E, w, h, t, dt, canvas, cfg) {
    const c = cfg || A;
    const { ex, blinkAmt } = animate(dt, canvas, c);
    // ---- éclairage
    E.frame(w, h, { dir: [0.35, 0.55, 1], color: hex(c.light), sky: [0.95, 0.95, 1.05], ground: [0.45, 0.4, 0.45], rim: hex(c.rim), rimK: 0.55, toon: !!c.toon });
    const breath = Math.sin(S.breath) * 0.012 * (c.energy || 1);
    const kind = c.kind;
    const skin = hex(c.skin), hairC = hex(c.hairColor), cloth = hex(c.outfitColor), cloth2 = hex(c.outfitColor2), accC = hex(c.accColor);
    const D = (shape, m, col, mat) => E.draw(shape, m, col, mat);
    const T = M.t, Sc = M.s, mul = M.mul;
    const shin = { sh: 60, spec: 0.35 * (c.hairShine == null ? 0.5 : c.hairShine) + 0.05 };
    const metal = { sh: 80, spec: 0.7 };
    const ghost = kind === "fantome";
    // ---- corps
    const body = mul(T(0, -0.95 + breath, 0), M.rz(Math.sin(S.breath * 0.5) * 0.01));
    if (!ghost) {
      const fs = (C.faceShape.find(f => f[0] === c.faceShape) || C.faceShape[0])[2];
      D("cyl", mul(body, mul(T(0, 0.62, -0.02), Sc(0.15 * fs[0], 0.4, 0.14))), skin);   // cou
    }
    drawOutfit(D, body, c, cloth, cloth2, accC, metal, ghost, skin);
    // ---- tête
    const fs = (C.faceShape.find(f => f[0] === c.faceShape) || C.faceShape[0])[2];
    const hs = 0.62 * (c.headSize || 1) * (kind === "alien" ? 1.12 : 1);
    const hx = hs * fs[0] * (kind === "alien" ? 1.05 : 1), hy = hs * fs[1] * (kind === "alien" ? 1.15 : 1), hz = hs * fs[2];
    const head = mul(mul(T(0, 0.32 + breath * 1.4, 0), M.ry(S.yaw)), mul(M.rx(S.pitch), M.rz(ex.tilt + Math.sin(S.breath * 0.7) * 0.015)));
    const H = (m) => mul(head, m);
    if (kind === "robot") {
      D("box", H(Sc(hx * 1.02, hy * 0.98, hz)), skin, metal);
      D("box", H(mul(T(0, hy * 0.08, hz * 0.62), Sc(hx * 0.8, hy * 0.36, hz * 0.45))), [0.05, 0.06, 0.09], { sh: 90, spec: 0.9 });   // visière
    } else {
      D("sphere", H(Sc(hx, hy, hz)), skin, { sh: 30, spec: 0.08 });
      if ((c.jaw || 1) !== 1 || c.faceShape === "carre") D("sphere", H(mul(T(0, -hy * 0.42, hz * 0.05), Sc(hx * 0.78 * (c.jaw || 1), hy * 0.5, hz * 0.85))), skin, { sh: 30, spec: 0.08 });
    }
    // oreilles selon le type
    const earM = (sx) => H(mul(T(sx * hx * 0.98, 0.02, -hz * 0.05), Sc(hx * 0.12, hy * 0.2, hz * 0.14)));
    if (kind === "humain" || kind === "alien") { D("sphere", earM(1), skin); D("sphere", earM(-1), skin); }
    if (kind === "chat" || kind === "renard") [1, -1].forEach(sx => { const m = H(mul(mul(T(sx * hx * 0.55, hy * 0.72, -hz * 0.1), M.rz(-sx * 0.35)), Sc(hx * 0.3, hy * 0.55, hz * 0.18)));
      D("cone", m, skin); D("cone", mul(m, mul(T(0, 0.08, 0.35), Sc(0.6, 0.75, 0.6))), kind === "renard" ? [0.98, 0.95, 0.92] : [1, 0.7, 0.75]); });
    if (kind === "ours") [1, -1].forEach(sx => { D("sphere", H(mul(T(sx * hx * 0.72, hy * 0.72, -hz * 0.1), Sc(hx * 0.26, hy * 0.24, hz * 0.14))), skin); D("sphere", H(mul(T(sx * hx * 0.72, hy * 0.72, -hz * 0.0), Sc(hx * 0.15, hy * 0.14, hz * 0.1))), [0.95, 0.8, 0.7]); });
    if (kind === "lapin") [1, -1].forEach(sx => { const m = H(mul(mul(T(sx * hx * 0.32, hy * 1.25, -hz * 0.1), M.rz(-sx * 0.12)), Sc(hx * 0.18, hy * 0.75, hz * 0.12)));
      D("sphere", m, skin); D("sphere", mul(m, mul(T(0, 0, 0.5), Sc(0.55, 0.85, 0.5))), [1, 0.72, 0.8]); });
    if (kind === "renard" || kind === "chat" || kind === "ours" || kind === "lapin") D("sphere", H(mul(T(0, -hy * 0.32, hz * 0.72), Sc(hx * 0.42, hy * 0.26, hz * 0.3))), kind === "renard" ? [0.98, 0.95, 0.92] : mix(skin, [1, 1, 1], 0.45));
    // ---- yeux
    const es = (C.eyeShape.find(e => e[0] === c.eyeShape) || C.eyeShape[0]);
    const er = hs * 0.155 * (c.eyeSize || 1) * (es[0] === "grand" ? 1.2 : 1) * (kind === "alien" ? 1.5 : 1);
    const ex0 = hx * 0.37 * (c.eyeGap || 1), ey = hy * (-0.04 + (c.eyeY || 0) * 0.1);
    const surfZ = (x, y) => hz * Math.sqrt(Math.max(0.02, 1 - (x * x) / (hx * hx) - (y * y) / (hy * hy)));
    const eyeCol = hex(c.eyeColor);
    const lid = clamp(ex.lid * (1 - blinkAmt), 0, 1.2);
    [1, -1].forEach(sx => {
      const x = sx * ex0, z = surfZ(x, ey) - er * 0.55;
      const base = H(mul(T(x, ey, z), Sc(1, es[2] != null ? 1 : es[2], 1)));
      const flat = es[2] || 1;
      const eye = mul(base, Sc(1, flat, 1));
      if (kind === "robot") {
        D("sphere", H(mul(T(x * 0.9 + S.gx * hx * 0.06, ey + hy * 0.08 - S.gy * hy * 0.03, hz * 1.07), Sc(er * 0.9, Math.max(0.004, er * 0.55 * lid), er * 0.12))), eyeCol, { em: 1.4, spec: 0 });
        return;
      }
      D("sphere", mul(eye, Sc(er, er, er)), kind === "alien" ? [0.05, 0.05, 0.08] : [0.97, 0.97, 0.98], { sh: 80, spec: 0.5 });
      const gaze = mul(eye, mul(M.ry(S.gx * 0.45), M.rx(S.gy * 0.35)));
      if (kind !== "alien") {
        const ir = er * (es[0] === "grand" || es[0] === "mignon" ? 0.68 : 0.55);
        D("sphere", mul(gaze, mul(T(0, 0, er * 0.86), Sc(ir, ir, er * 0.2))), eyeCol, { sh: 90, spec: 0.6 });
        const pw = es[0] === "chat" ? ir * 0.22 : ir * 0.48;
        D("sphere", mul(gaze, mul(T(0, 0, er * 0.94), Sc(pw, ir * (es[0] === "chat" ? 0.9 : 0.48), er * 0.16))), [0.03, 0.03, 0.04], { sh: 90, spec: 0.8 });
      }
      D("sphere", mul(gaze, mul(T(er * 0.3, er * 0.32, er * 0.95), Sc(er * 0.16, er * 0.16, er * 0.08))), [1, 1, 1], { em: 0.9, spec: 0 });
      if (es[0] === "mignon" || es[0] === "grand") D("sphere", mul(gaze, mul(T(-er * 0.25, -er * 0.25, er * 0.97), Sc(er * 0.07, er * 0.07, er * 0.04))), [1, 1, 1], { em: 0.9, spec: 0 });
      // paupières (couleur de peau) : ouvertes ⇄ fermées
      const open = ({ endormi: -0.15, amande: -0.45, vifs: -0.55, chat: -0.62, rond: -0.72, mignon: -0.78, grand: -0.82 }[es[0]] ?? -0.7) - (lid - 1) * 0.8;
      const lidAng = lerp(1.62, open, clamp(lid, 0, 1.2));
      const lidSk = kind === "alien" ? skin : skin;
      D("dome", mul(base, mul(M.rx(lidAng), Sc(er * 1.08, er * 1.08, er * 1.08))), lidSk, { sh: 30, spec: 0.08 });
      D("dome", mul(base, mul(M.rx(-2.55 + (1 - clamp(lid, 0, 1)) * 0.5), Sc(er * 1.06, er * 1.06, er * 1.06))), lidSk, { sh: 30, spec: 0.08 });
      // sourcils
      const br = C.brows.find(b => b[0] === c.brows) || C.brows[0];
      if (br[2] && kind !== "robot" && kind !== "fantome") {
        const asym = ex.asym && sx < 0 ? 0.09 : 0;
        const bm = H(mul(mul(T(x * 1.02, ey + er * 1.55 + ex.by * hs + asym * hs * 0.3 + (S.talk ? Math.sin(S.breath * 6) * 0.004 : 0), surfZ(x, ey + er * 1.5) - 0.01),
          M.rz(sx * (ex.ba + (c.brows === "arques" ? 0.12 : 0)) + (c.brows === "droits" ? 0 : sx * 0.05))), Sc(er * 1.05 * br[2], br[3] * hs * 1.2, 0.03)));
        D("sphere", bm, c.browColor ? hex(c.browColor) : mix(hairC, [0, 0, 0], 0.2));
      }
    });
    // nez
    const ns = (C.nose.find(n => n[0] === c.nose) || C.nose[0])[2].map(v => v * hs * (c.noseSize || 1));
    if (ns[0] && kind !== "robot") D("sphere", H(mul(T(0, -hy * 0.2, surfZ(0, -hy * 0.2) - ns[2] * 0.3), Sc(ns[0], ns[1], ns[2]))), c.nose === "animal" ? [0.22, 0.15, 0.17] : mix(skin, [0.9, 0.5, 0.45], 0.12), { sh: 50, spec: c.nose === "animal" ? 0.6 : 0.12 });
    // bouche
    const my = -hy * 0.4 + (kind === "alien" ? hy * 0.05 : 0), mz = surfZ(0, my);
    const mw = hx * 0.22 * (c.mouthW || 1) * (0.75 + S.wide * 0.5) * (kind === "alien" ? 0.6 : 1);
    const mo = clamp(S.open, 0, 1) * hy * 0.11, sm = ex.sm;
    if (kind === "robot") {
      for (let i = -3; i <= 3; i++) D("box", H(mul(T(i * hx * 0.07, my + hy * 0.02, hz * 0.99), Sc(hx * 0.025, 0.012 + mo * (1 - Math.abs(i) / 4) * 0.7, 0.02))), hex(c.eyeColor), { em: 1.2, spec: 0 });
    } else {
      const lipCol = hex(c.lipColor), lt = (c.lipThick || 1);
      D("sphere", H(mul(T(0, my - mo * 0.45, mz - 0.035), Sc(mw * 0.85, 0.008 + mo * 0.5, 0.04))), [0.25, 0.05, 0.08], { spec: 0 });   // intérieur
      if (mo > 0.01) D("sphere", H(mul(T(0, my - 0.004, mz - 0.03), Sc(mw * 0.62, Math.min(mo * 0.22, 0.016), 0.03))), [0.96, 0.95, 0.92], { spec: 0.3 });   // dents
      const curve = sm * 0.14;
      D("sphere", H(mul(mul(T(0, my + 0.006 + curve * 0.02, mz - 0.01), M.rz(0)), Sc(mw, 0.011 * lt, 0.02))), lipCol, { sh: 50, spec: 0.25 });
      D("sphere", H(mul(T(0, my - 0.012 - mo * 0.9 + curve * 0.02, mz - 0.012), Sc(mw * 0.8, 0.015 * lt, 0.022))), lipCol, { sh: 50, spec: 0.3 });
      [1, -1].forEach(sx => D("sphere", H(mul(T(sx * mw * 0.98, my + curve * 0.12 - (sm < 0 ? 0.01 : 0), mz - 0.025), Sc(0.014, 0.014, 0.02))), mix(lipCol, [0, 0, 0], 0.2)));
    }
    drawHair(D, H, c, hx, hy, hz, hairC, shin, kind);
    drawBeard(D, H, c, hx, hy, hz, hairC, my, mz);
    drawAcc(D, H, body, c, hx, hy, hz, er, ex0, ey, surfZ, accC, metal, skin);
    if (ghost) D("sphere", mul(body, mul(T(0, 0.1, 0), Sc(0.75, 0.75, 0.5))), skin, { sh: 20, spec: 0.05, em: 0.15 });
  }
  function mix(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }

  function drawOutfit(D, body, c, cloth, cloth2, accC, metal, ghost, skin) {
    if (ghost) return;
    const T = M.t, Sc = M.s, mul = M.mul, B = (m) => mul(body, m);
    const o = c.outfit;
    const mat = o === "armure" || o === "combinaison" ? metal : { sh: 12, spec: 0.04 };
    D("sphere", B(mul(T(0, -0.05, -0.02), Sc(0.78, 0.62, 0.42))), cloth, mat);                 // torse
    [1, -1].forEach(sx => D("sphere", B(mul(T(sx * 0.6, 0.18, -0.04), Sc(0.26, 0.24, 0.26))), cloth, mat));   // épaules
    if (o === "debardeur") { [1, -1].forEach(sx => D("sphere", B(mul(T(sx * 0.6, 0.18, -0.04), Sc(0.24, 0.22, 0.24))), skin)); D("sphere", B(mul(T(0, 0.38, 0.06), Sc(0.24, 0.1, 0.2))), skin); }
    if (o === "tshirt" || o === "pull" || o === "sweat") D("thin", B(mul(T(0, 0.52, 0), Sc(0.2, 0.4, 0.18))), mix(cloth, [0, 0, 0], 0.15));
    if (o === "pull") D("cyl", B(mul(T(0, 0.58, -0.01), Sc(0.19, 0.18, 0.17))), cloth, mat);
    if (o === "sweat") { D("torus", B(mul(mul(T(0, 0.5, -0.16), M.rx(1.2)), Sc(0.32, 0.32, 0.32))), cloth, mat);
      [1, -1].forEach(sx => D("cyl", B(mul(mul(T(sx * 0.08, 0.32, 0.36), M.rx(0.25)), Sc(0.008, 0.22, 0.008))), cloth2)); }
    if (o === "chemise" || o === "costume" || o === "blouse" || o === "veste") {
      [1, -1].forEach(sx => D("sphere", B(mul(mul(T(sx * 0.12, 0.42, 0.24), M.rz(sx * 0.6)), Sc(0.11, 0.05, 0.05))), o === "costume" ? cloth2 : o === "blouse" ? cloth : mix(cloth, [1, 1, 1], 0.3)));   // col
      if (o === "costume" || o === "veste" || o === "blouse") [1, -1].forEach(sx => D("sphere", B(mul(mul(T(sx * 0.2, 0.12, 0.34), M.rz(sx * 0.35)), Sc(0.09, 0.32, 0.05))), mix(cloth, [0, 0, 0], 0.18)));   // revers
      if (o === "costume") { D("sphere", B(mul(T(0, 0.15, 0.39), Sc(0.11, 0.34, 0.03))), cloth2); D("sphere", B(mul(T(0, 0.38, 0.38), Sc(0.05, 0.045, 0.03))), accC); D("sphere", B(mul(T(0, 0.16, 0.4), Sc(0.045, 0.24, 0.025))), accC); }
      if (o === "chemise") for (let i = 0; i < 3; i++) D("sphere", B(mul(T(0, 0.25 - i * 0.14, 0.415), Sc(0.014, 0.014, 0.01))), cloth2);
    }
    if (o === "armure") { D("sphere", B(mul(T(0, 0.02, 0.2), Sc(0.5, 0.42, 0.25))), mix(cloth, [1, 1, 1], 0.15), metal); [1, -1].forEach(sx => D("sphere", B(mul(T(sx * 0.62, 0.24, -0.02), Sc(0.3, 0.16, 0.3))), mix(cloth, [1, 1, 1], 0.25), metal)); D("sphere", B(mul(T(0, 0.05, 0.43), Sc(0.06, 0.06, 0.02))), hex(c.rim), { em: 1.2 }); }
    if (o === "robe") { D("cone", B(mul(T(0, -0.7, 0), Sc(0.9, 0.7, 0.55))), cloth, mat); D("thin", B(mul(T(0, 0.43, 0.02), Sc(0.27, 0.5, 0.22))), cloth2); }
    if (o === "kimono") { [1, -1].forEach(sx => D("sphere", B(mul(mul(T(sx * 0.1, 0.18, 0.35), M.rz(sx * 0.55)), Sc(0.06, 0.38, 0.04))), cloth2)); D("cyl", B(mul(T(0, -0.32, 0.02), Sc(0.74, 0.12, 0.42))), cloth2); }
    if (o === "combinaison") { D("cyl", B(mul(T(0, 0.55, -0.02), Sc(0.28, 0.1, 0.26))), mix(cloth, [0, 0, 0], 0.3), metal); D("box", B(mul(T(0.22, 0.05, 0.38), Sc(0.1, 0.07, 0.03))), hex(c.rim), { em: 0.8 }); }
  }
  function drawHair(D, H, c, hx, hy, hz, col, mat, kind) {
    const T = M.t, Sc = M.s, mul = M.mul;
    const h = c.hair;
    if (h === "chauve" || kind === "robot" || kind === "fantome") return;
    if (kind !== "humain" && kind !== "alien" && h === "carre") return;   // animaux : pas de cheveux par défaut
    const cap = (s = 1.06, tilt = -0.32, up = 0.06) => D("dome", H(mul(mul(T(0, hy * up, -hz * 0.03), M.rx(tilt)), Sc(hx * s, hy * s * 1.02, hz * s * 1.05))), col, mat);
    const back = (len = 0.7, w = 1.02) => D("sphere", H(mul(T(0, -hy * (len * 0.45), -hz * 0.44), Sc(hx * w, hy * len, hz * 0.6))), col, mat);
    if (h === "rase") { D("dome", H(mul(mul(T(0, hy * 0.02, -hz * 0.02), M.rx(-0.4)), Sc(hx * 1.01, hy * 1.01, hz * 1.02))), mix(col, [0.5, 0.45, 0.45], 0.35), { spec: 0 }); return; }
    if (h === "afro") { D("sphere", H(mul(T(0, hy * 0.42, -hz * 0.42), Sc(hx * 1.5, hy * 1.12, hz * 1.05))), col, { sh: 8, spec: 0.03 }); D("dome", H(mul(mul(T(0, hy * 0.1, -hz * 0.02), M.rx(-0.38)), Sc(hx * 1.1, hy * 1.08, hz * 1.12))), col, { sh: 8, spec: 0.03 }); return; }
    if (h === "boucles") { cap(1.08); for (let i = 0; i < 14; i++) { const a = i / 14 * TAU; D("sphere", H(mul(T(Math.sin(a) * hx * 1.05, hy * 0.1 + Math.cos(a * 2) * hy * 0.25 - 0.05, -hz * 0.2 + Math.cos(a) * hz * 0.75), Sc(hx * 0.3, hy * 0.28, hz * 0.3))), col, mat); } back(0.9, 1.1); return; }
    cap(h === "pics" || h === "punk" ? 1.04 : 1.07);
    if (h === "court" || h === "pics" || h === "punk" || h === "meche" || h === "frange") back(0.5, 1.0);
    if (h === "frange") D("sphere", H(mul(T(0, hy * 0.62, hz * 0.55), Sc(hx * 0.9, hy * 0.22, hz * 0.32))), col, mat);
    if (h === "meche") D("sphere", H(mul(mul(T(-hx * 0.25, hy * 0.6, hz * 0.55), M.rz(-0.5)), Sc(hx * 0.6, hy * 0.2, hz * 0.3))), col, mat);
    if (h === "mi_long" || h === "long" || h === "carre" || h === "queue" || h === "tresses") {
      back(h === "long" ? 1.25 : h === "mi_long" ? 0.95 : h === "carre" ? 0.78 : 0.6, h === "carre" ? 1.12 : 1.05);
      if (h !== "queue" && h !== "tresses") [1, -1].forEach(sx => D("sphere", H(mul(T(sx * hx * 0.92, -hy * (h === "long" ? 0.5 : h === "carre" ? 0.25 : 0.35), -hz * 0.05), Sc(hx * 0.22, hy * (h === "long" ? 0.95 : h === "carre" ? 0.62 : 0.75), hz * 0.45))), col, mat));
      if (h === "carre") D("sphere", H(mul(T(0, hy * 0.6, hz * 0.5), Sc(hx * 0.95, hy * 0.2, hz * 0.35))), col, mat);
    }
    if (h === "queue") { D("sphere", H(mul(T(0, hy * 0.35, -hz * 1.0), Sc(hx * 0.18, hy * 0.16, hz * 0.18))), mix(col, [0, 0, 0], 0.3)); D("sphere", H(mul(mul(T(0, -hy * 0.2, -hz * 1.15), M.rx(0.25)), Sc(hx * 0.24, hy * 0.75, hz * 0.22))), col, mat); }
    if (h === "chignon") { back(0.55); D("sphere", H(mul(T(0, hy * 1.0, -hz * 0.25), Sc(hx * 0.42, hy * 0.36, hz * 0.42))), col, mat); }
    if (h === "couettes") { back(0.55); [1, -1].forEach(sx => { D("sphere", H(mul(T(sx * hx * 1.05, hy * 0.25, -hz * 0.2), Sc(hx * 0.3, hy * 0.3, hz * 0.3))), col, mat); D("sphere", H(mul(mul(T(sx * hx * 1.25, -hy * 0.35, -hz * 0.25), M.rz(sx * 0.2)), Sc(hx * 0.24, hy * 0.7, hz * 0.24))), col, mat); }); D("sphere", H(mul(T(0, hy * 0.6, hz * 0.52), Sc(hx * 0.9, hy * 0.18, hz * 0.32))), col, mat); }
    if (h === "tresses") [1, -1].forEach(sx => { for (let i = 0; i < 7; i++) D("sphere", H(mul(T(sx * hx * 0.85, -hy * (0.05 + i * 0.2), hz * 0.05), Sc(hx * 0.14, hy * 0.12, hz * 0.14))), col, mat); });
    if (h === "pics") for (let i = 0; i < 9; i++) { const a = -1.1 + i * 0.275; D("cone", H(mul(mul(T(Math.sin(a) * hx * 0.7, hy * 0.62 + Math.cos(a) * hy * 0.2, hz * 0.05 + Math.cos(a * 1.5) * hz * 0.25), mul(M.rz(-a * 0.9), M.rx(0.5))), Sc(hx * 0.22, hy * 0.6, hz * 0.22))), col, mat); }
    if (h === "punk") for (let i = 0; i < 7; i++) D("cone", H(mul(mul(T(0, hy * 0.88 - Math.abs(i - 3) * 0.02, hz * 0.55 - i * hz * 0.27), M.rx(-0.3 + i * 0.12)), Sc(hx * 0.12, hy * 0.55, hz * 0.14))), col, mat);
  }
  function drawBeard(D, H, c, hx, hy, hz, col, my, mz) {
    const T = M.t, Sc = M.s, mul = M.mul, b = c.beard;
    if (!b || b === "aucune" || c.kind !== "humain") return;
    const bc = mix(col, [0, 0, 0], 0.1);
    if (b === "moustache" || b === "bouc" || b === "pleine") [1, -1].forEach(sx => D("sphere", H(mul(mul(T(sx * hx * 0.12, my + 0.045, mz - 0.005), M.rz(sx * 0.25)), Sc(hx * 0.16, 0.025, 0.035))), bc));
    if (b === "bouc") D("sphere", H(mul(T(0, my - hy * 0.2, mz - 0.06), Sc(hx * 0.18, hy * 0.14, 0.08))), bc);
    if (b === "courte" || b === "pleine") D("sphere", H(mul(T(0, -hy * 0.55, hz * 0.18), Sc(hx * (b === "pleine" ? 0.88 : 0.82), hy * (b === "pleine" ? 0.52 : 0.38), hz * 0.78))), b === "courte" ? mix(bc, [0.5, 0.45, 0.45], 0.25) : bc, { sh: 8, spec: 0.03 });
  }
  function drawAcc(D, H, body, c, hx, hy, hz, er, ex0, ey, surfZ, col, metal, skin) {
    const T = M.t, Sc = M.s, mul = M.mul, has = (k) => (c.acc || []).includes(k);
    const frame = has("soleil") ? [0.05, 0.05, 0.06] : col;
    if (has("lunettes") || has("lunettes_carrees") || has("soleil")) {
      [1, -1].forEach(sx => { const x = sx * ex0, z = surfZ(x, ey) + 0.02;
        if (has("soleil")) D("sphere", H(mul(T(x, ey, z), Sc(er * 1.35, er * 1.05, 0.02))), [0.04, 0.05, 0.08], { sh: 120, spec: 1 });
        D(has("lunettes_carrees") ? "box" : "thin", H(mul(mul(T(x, ey, z), M.rx(Math.PI / 2)), has("lunettes_carrees") ? Sc(er * 1.4, 0.012, er * 1.15) : Sc(er * 1.4, er * 1.4, er * 1.4))), frame, metal);
        D("cyl", H(mul(mul(T(sx * hx * 0.82, ey + 0.01, hz * 0.18), M.rx(Math.PI / 2)), Sc(0.008, hz * 0.85, 0.008))), frame, metal); });
      D("cyl", H(mul(mul(T(0, ey + er * 0.25, surfZ(0, ey) + 0.03), M.rz(Math.PI / 2)), Sc(0.01, ex0 * 0.55, 0.01))), frame, metal);
    }
    if (has("monocle")) { const x = -ex0, z = surfZ(x, ey) + 0.02; D("thin", H(mul(mul(T(x, ey, z), M.rx(Math.PI / 2)), Sc(er * 1.35, er * 1.35, er * 1.35))), [0.85, 0.7, 0.3], metal); D("cyl", H(mul(T(x - er * 1.1, ey - er * 2.2, z - 0.02), Sc(0.004, er * 3, 0.004))), [0.85, 0.7, 0.3], metal); }
    if (has("casque")) { D("halfthin", H(mul(T(0, hy * 0.12, -hz * 0.05), Sc(hx * 1.12, hy * 1.05, hz * 0.9))), col, metal);
      [1, -1].forEach(sx => { D("cyl", H(mul(mul(T(sx * hx * 1.05, -hy * 0.02, 0), M.rz(Math.PI / 2)), Sc(hx * 0.3, hx * 0.16, hx * 0.3))), col, metal); D("cyl", H(mul(mul(T(sx * hx * 1.14, -hy * 0.02, 0), M.rz(Math.PI / 2)), Sc(hx * 0.2, hx * 0.04, hx * 0.2))), hex(c.rim), { em: 0.9 }); }); }
    if (has("bonnet")) { D("dome", H(mul(mul(T(0, hy * 0.2, -hz * 0.02), M.rx(-0.2)), Sc(hx * 1.12, hy * 1.0, hz * 1.12))), col, { sh: 6, spec: 0.02 }); D("thin", H(mul(mul(T(0, hy * 0.28, 0), M.rx(-0.2)), Sc(hx * 1.12, hy * 1.6, hz * 1.12))), mix(col, [1, 1, 1], 0.25)); D("sphere", H(mul(T(0, hy * 1.2, -hz * 0.15), Sc(hx * 0.2, hy * 0.18, hz * 0.2))), mix(col, [1, 1, 1], 0.4)); }
    if (has("casquette")) { D("dome", H(mul(mul(T(0, hy * 0.25, 0), M.rx(-0.15)), Sc(hx * 1.08, hy * 0.85, hz * 1.08))), col, { sh: 10, spec: 0.05 }); D("cyl", H(mul(mul(T(0, hy * 0.33, hz * 0.95), M.rx(0.15)), Sc(hx * 0.75, 0.015, hz * 0.55))), mix(col, [0, 0, 0], 0.2)); }
    if (has("chapeau")) { D("cyl", H(mul(T(0, hy * 0.92, -hz * 0.05), Sc(hx * 1.55, 0.02, hz * 1.55))), col, { sh: 10, spec: 0.05 }); D("cyl", H(mul(T(0, hy * 1.12, -hz * 0.05), Sc(hx * 0.85, hy * 0.42, hz * 0.85))), col, { sh: 10, spec: 0.05 }); D("cyl", H(mul(T(0, hy * 0.98, -hz * 0.05), Sc(hx * 0.87, hy * 0.08, hz * 0.87))), hex(c.rim)); }
    if (has("couronne")) { const g = [0.95, 0.76, 0.2]; D("cyl", H(mul(T(0, hy * 0.98, -hz * 0.05), Sc(hx * 0.62, hy * 0.12, hz * 0.62))), g, metal); for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; D("cone", H(mul(T(Math.sin(a) * hx * 0.6, hy * 1.04, -hz * 0.05 + Math.cos(a) * hz * 0.6), Sc(hx * 0.09, hy * 0.2, hz * 0.09))), g, metal); D("sphere", H(mul(T(Math.sin(a) * hx * 0.62, hy * 0.98, -hz * 0.05 + Math.cos(a) * hz * 0.62), Sc(0.018, 0.018, 0.018))), [0.9, 0.15, 0.3], { em: 0.4, sh: 90, spec: 0.9 }); } }
    if (has("aureole")) D("thin", H(mul(T(0, hy * 1.32 + Math.sin(performance.now() / 600) * 0.015, -hz * 0.1), Sc(hx * 0.62, hx * 0.62, hx * 0.62))), [1, 0.92, 0.55], { em: 1.2, spec: 0 });
    if (has("cornes")) [1, -1].forEach(sx => D("cone", H(mul(mul(T(sx * hx * 0.45, hy * 0.78, hz * 0.1), M.rz(-sx * 0.45)), Sc(hx * 0.11, hy * 0.42, hz * 0.11))), [0.22, 0.18, 0.2], { sh: 70, spec: 0.5 }));
    if (has("oreilles_chat")) [1, -1].forEach(sx => { const m = H(mul(mul(T(sx * hx * 0.55, hy * 0.82, -hz * 0.1), M.rz(-sx * 0.35)), Sc(hx * 0.28, hy * 0.42, hz * 0.14))); D("cone", m, hex(c.hairColor)); D("cone", mul(m, mul(T(0, 0.08, 0.4), Sc(0.6, 0.72, 0.5))), [1, 0.7, 0.75]); });
    if (has("antenne")) { D("cyl", H(mul(T(0, hy * 1.18, 0), Sc(0.012, hy * 0.42, 0.012))), [0.6, 0.6, 0.65], metal); D("sphere", H(mul(T(0, hy * 1.42 + Math.sin(performance.now() / 300) * 0.01, 0), Sc(0.05, 0.05, 0.05))), hex(c.rim), { em: 1.3 }); }
    if (has("noeud")) [1, -1].forEach(sx => D("sphere", H(mul(mul(T(sx * hx * 0.2 + hx * 0.45, hy * 0.82, hz * 0.2), M.rz(sx * 0.5)), Sc(hx * 0.2, hy * 0.12, hz * 0.08))), hex(c.accColor === DEFAULT.accColor ? "#ef4444" : c.accColor)));
    if (has("fleur")) for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; D("sphere", H(mul(T(-hx * 0.62 + Math.cos(a) * 0.045, hy * 0.6 + Math.sin(a) * 0.045, hz * 0.55), Sc(0.035, 0.035, 0.02))), [1, 0.75, 0.85]); }
    if (has("fleur")) D("sphere", H(mul(T(-hx * 0.62, hy * 0.6, hz * 0.57), Sc(0.025, 0.025, 0.02))), [1, 0.85, 0.3]);
    if (has("boucles")) [1, -1].forEach(sx => D("thin", H(mul(mul(T(sx * hx * 1.0, -hy * 0.22, 0), M.ry(Math.PI / 2)), Sc(0.035, 0.035, 0.035))), [0.95, 0.8, 0.35], metal));
    if (has("collier")) D("thin", M.mul(body, mul(T(0, 0.5, 0.02), Sc(0.22, 0.42, 0.21))), [0.95, 0.8, 0.35], metal);
    if (has("echarpe")) { D("torus", M.mul(body, mul(T(0, 0.55, 0), Sc(0.24, 0.5, 0.23))), col, { sh: 6, spec: 0.02 }); D("sphere", M.mul(body, mul(mul(T(0.14, 0.25, 0.33), M.rz(0.15)), Sc(0.08, 0.26, 0.04))), col, { sh: 6, spec: 0.02 }); }
    if (has("masque")) D("sphere", H(mul(T(0, ey + 0.01, surfZ(0, ey) - 0.02), Sc(hx * 0.85, er * 1.4, 0.06))), col, { sh: 10, spec: 0.05 });
    if (has("joues")) [1, -1].forEach(sx => D("sphere", H(mul(T(sx * hx * 0.55, -hy * 0.22, surfZ(sx * hx * 0.55, -hy * 0.22) - 0.03), Sc(hx * 0.16, hy * 0.08, 0.05))), mix(skin, [1, 0.45, 0.55], 0.5), { spec: 0 }));
    if (has("taches")) for (let i = 0; i < 14; i++) { const sx = i % 2 ? 1 : -1, x = sx * hx * (0.28 + (i * 37 % 10) / 40), y = -hy * (0.08 + (i * 53 % 10) / 60);
      D("sphere", H(mul(T(x, y, surfZ(x, y) - 0.004), Sc(0.008, 0.008, 0.006))), mix(skin, [0.55, 0.3, 0.15], 0.45), { spec: 0 }); }
    if (has("cicatrice")) D("sphere", H(mul(mul(T(ex0 * 1.05, ey + er * 0.2, surfZ(ex0, ey) + 0.005), M.rz(-0.35)), Sc(0.008, er * 2.4, 0.008))), mix(skin, [0.6, 0.25, 0.25], 0.5), { spec: 0 });
  }

  // =============================================================== portraits (miniatures des personnages)
  const portraits = new Map(); let pE = null, pCanvas = null;
  function portrait(cfg) {
    const key = JSON.stringify(cfg);
    if (portraits.has(key)) return portraits.get(key);
    try {
      if (!pE) { pCanvas = document.createElement("canvas"); pCanvas.width = pCanvas.height = 220; pE = Engine(pCanvas); }
      const keep = Object.assign({}, S, { vis: Object.assign({}, S.vis) }), q = visemes.splice(0);
      Object.assign(S, { yaw: 0.12, pitch: 0.02, gx: 0.15, gy: 0, open: 0, wide: 0.5, blink: 0, nextBlink: 99, breath: 0, mood: null, busy: false, talk: 0 });
      const fake = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 220, height: 220 }) };
      render(pE, 220, 220, 0, 0.001, fake, Object.assign({}, cfg, { track: 0, bg: "aucun" }));
      const c2 = document.createElement("canvas"); c2.width = c2.height = 220; const x = c2.getContext("2d");
      const grad = x.createLinearGradient(0, 0, 0, 220); grad.addColorStop(0, "rgba(140,120,255,.28)"); grad.addColorStop(1, "rgba(20,18,40,.1)"); x.fillStyle = grad; x.fillRect(0, 0, 220, 220);
      x.drawImage(pCanvas, 0, 0);
      const url = c2.toDataURL("image/png");
      Object.assign(S, keep); visemes.push(...q);
      portraits.set(key, url); return url;
    } catch (_) { return ""; }
  }

  // =============================================================== vue (canvas + boucle)
  function proceduralView(canvas, cfgFn) {
    let E = null, raf = 0, last = performance.now(), alive = true;
    try { E = Engine(canvas); } catch (e) { const p = el("p", "av-err", "Ton navigateur ne peut pas afficher la 3D (WebGL désactivé)."); canvas.after(p); return { stop() { p.remove(); } }; }
    const loop = (now) => {
      if (!alive) return;
      raf = requestAnimationFrame(loop);
      if (document.hidden || !canvas.isConnected || !canvas.offsetWidth) return;
      const cap = window.NoctysFPS ? window.NoctysFPS.now() : 0;
      if (cap > 0 && now - last < 1000 / cap - 2) return;
      if (cap < 0 && now - last < 2000) return;
      const dt = Math.min(cap > 0 && cap < 20 ? 0.12 : 0.05, (now - last) / 1000); last = now;
      const dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      try { render(E, w, h, now / 1000, dt, canvas, cfgFn()); } catch (e) { console.warn("avatar", e); }
    };
    raf = requestAnimationFrame(loop);
    return { stop() { alive = false; cancelAnimationFrame(raf); const l = E.gl.getExtension("WEBGL_lose_context"); l && l.loseContext(); } };
  }
  // Une vue = le personnage dessiné, ou le modèle importé (VRM / GLB) si un modèle est choisi.
  // Elle se reconstruit toute seule quand on change de modèle (une toile neuve à chaque fois).
  function View(canvas, cfgFn, onInfo, extra) {
    extra = extra || {};
    let cv = canvas, cur = null, key = null, alive = true, failed = new Map(), tries = {};
    async function build() {
      const c = cfgFn(); const want = c.model && !failed.has(c.model) ? c.model : "";
      if (want === key) return;
      const lastErr = c.model && failed.get(c.model);
      key = want;
      if (cur) { cur.stop(); cur = null; }
      const fresh = cv.cloneNode(false); fresh.style.background = cv.style.background; cv.replaceWith(fresh); cv = fresh;
      cv.parentElement && cv.parentElement.querySelectorAll(".av-empty").forEach(x => x.remove());
      if (!want || !window.VRM) {   // pas de personnage choisi : on propose d'en prendre un (modèles VRM, style VRoid)
        const em = el("div", "av-empty");
        if (lastErr) {   // le modèle choisi n'a pas pu s'afficher : on le dit (même sur le deuxième écran, où les notifications sont coupées)
          em.append(el("b", "", "Ce modèle n'a pas pu s'afficher"), el("span", "", lastErr));
          const again = el("button", "btn-sm", "Réessayer"); again.type = "button";
          again.addEventListener("click", () => { failed.delete(c.model); tries[c.model] = 0; key = null; build(); }); em.appendChild(again);
        } else em.innerHTML = "<b>Choisis ton personnage</b><span>Des personnages VRM gratuits (style VRoid) qui parlent, clignent et te suivent des yeux.</span>";
        if (window.AVATAR_EMBED) { em.innerHTML = "<b>Aucun personnage choisi</b><span>Choisis-en un dans NoctysAI : il apparaîtra ici tout seul.</span>"; cv.after(em); cur = { stop() { em.remove(); } }; onInfo && onInfo(null); return; }
        const go = el("button", lastErr ? "btn-ghost-sm" : "btn-sm", "Ouvrir le marketplace 3D"); go.type = "button";
        go.addEventListener("click", () => window.Market && window.Market.open("reco"));
        em.appendChild(go); cv.after(em);
        // personnages déjà présents dans Téléchargements, sur le Bureau ou dans Documents : un clic suffit
        fetch("/avatars/local", { headers: { "X-Agent-UI": "1" } }).then(r => r.json()).then(r => { const l = (r.items || []).filter(x => /\.vrm$/i.test(x.name)).slice(0, 4); if (!l.length || !em.isConnected || window.AVATAR_EMBED) return;
          em.appendChild(el("span", "", "Déjà sur ton PC :")); l.forEach(x => { const b = el("button", "btn-ghost-sm", x.title || x.name.replace(/\.vrm$/i, "")); b.type = "button"; b.addEventListener("click", () => { b.disabled = true; b.textContent = "Import…"; importLocalPath(x.path, true); }); em.appendChild(b); }); }).catch(() => {});
        cur = { stop() { em.remove(); } }; onInfo && onInfo(null); return;
      }
      const loading = el("div", "av-loading", "Chargement du modèle…"); cv.after(loading);
      try {
        const rec = await window.VRM.store.get(want);
        if (!rec) {   // absent de la bibliothèque : on prend un autre personnage, ou on propose d'en choisir un
          loading.remove(); const other = (await window.VRM.store.list())[0];
          if (A.model === want) { A.model = other ? other.id : ""; if (!window.AVATAR_EMBED) saveCfg(); }
          failed.set(want, "Il n'est plus dans ta bibliothèque."); key = null; return;
        }
        if (!alive || key !== want) { loading.remove(); return; }
        const v = window.VRM.View(cv, rec.buf, { anim: (dt, canvasEl) => animFor(dt, canvasEl, cfgFn()), light: () => lightFor(cfgFn()),
          frame: () => cfgFn().frame || "buste", toon: () => cfgFn().toon !== false, playAnim: () => cfgFn().playAnim !== false,
          tune: () => tuneOf(want), room: extra.room ? () => { const r = extra.room(); return r && (r.pose || "debout") === "debout" && performance.now() < (S.doUntil || 0) ? Object.assign({}, r, { gesture: S.doG }) : r; } : null, body: extra.body || (() => bodyFor(cfgFn())),
          backdrop: () => { const b = extra.frame ? "" : cfgFn().bg; return window.VRM.DECORS.includes(b) ? b : ""; }, orbit: extra.orbit,
          onSnapshot: (url) => { if (!rec.thumbLocal) { rec.thumbLocal = true; window.VRM.store.update(want, { thumb: url, thumbLocal: true }).then(() => document.dispatchEvent(new CustomEvent("avatar-models-changed"))); } } });
        cur = v;
        const info = await v.ready;
        loading.remove();
        onInfo && onInfo(Object.assign({ name: rec.name, credit: rec.credit, id: want }, info));
      } catch (e) {
        loading.remove();
        console.error("avatar : modèle", want, e);
        if (cur) { try { cur.stop(); } catch (_) {} cur = null; }
        // souvent passager (modèle encore en cours d'enregistrement dans une autre fenêtre, carte graphique occupée) : on réessaie
        tries[want] = (tries[want] || 0) + 1;
        key = null;
        if (tries[want] <= 3 && alive) { const l2 = el("div", "av-loading", `Nouvel essai (${tries[want]}/3)…`); cv.after(l2); setTimeout(() => { l2.remove(); if (alive) build(); }, 1200 * tries[want]); key = want; return; }
        failed.set(want, String(e && e.message || e).slice(0, 160));
        toast("Modèle 3D : " + (e.message || e) + " Choisis-en un autre dans le marketplace.", "error");
        build();
      }
    }
    build();
    const tick = setInterval(() => { if (alive) build(); }, 400);
    return { stop() { alive = false; clearInterval(tick); if (cur) cur.stop(); }, canvas: () => cv };
  }

  // =============================================================== fenêtre de l'avatar (mode IA 3D)
  let on = false, win = null, view = null, winRoom = localStorage.getItem("avatarRoom") === "1";
  function paintRoomBtn() { if (!win) return; win.classList.toggle("room-host", winRoom); win.classList.toggle("in-room", winRoom); const b = win.querySelector("[data-a=room]"); b && b.classList.toggle("on", winRoom); }
  const winRoomFn = () => (winRoom && window.Room ? window.Room.roomState() : null);
  // ton image en décor : réduite et gardée sur ce PC
  function pickBg(done) {
    const f = el("input"); f.type = "file"; f.accept = "image/*";
    f.addEventListener("change", async () => {
      try { const im = await createImageBitmap(f.files[0]), k = Math.min(1, 1400 / Math.max(im.width, im.height)), c = document.createElement("canvas"); c.width = im.width * k; c.height = im.height * k; c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
        localStorage.setItem("avatarBgImg", c.toDataURL("image/jpeg", 0.8)); done(); } catch (_) { toast("Cette image n'a pas pu être lue.", "error"); }
    }); f.click();
  }
  function paintBg(node, c) { node.style.background = c.bg === "aucun" ? "transparent" : c.bg === "image" && localStorage.getItem("avatarBgImg") ? `center / cover no-repeat url("${localStorage.getItem("avatarBgImg")}")` : (BG[c.bg] || BG.theme); }
  function buildWin() {
    win = el("div", "av-win");
    win.innerHTML = `<div class="av-bar"><b class="av-name"></b><span class="av-state"></span><span class="av-sp"></span>
      <button type="button" data-a="room" title="Sa chambre 3D (elle y vit sa vie)">🏠</button><button type="button" data-a="size" title="Taille">⤢</button><button type="button" data-a="studio" title="Personnaliser">✎</button><button type="button" data-a="market" title="Marketplace 3D : changer de modèle">🛒</button><button type="button" data-a="voice" title="Studio voix">🔊</button><button type="button" data-a="close" title="Quitter le mode 3D">×</button></div>
      <canvas class="av-canvas" aria-label="Avatar 3D de l'IA"></canvas><div class="av-sub" aria-live="polite"></div>
      <div class="av-hint">Glisser : tourner · molette : zoom</div>`;
    document.body.appendChild(win);
    const sizes = ["s", "m", "l", "xl"];
    win.dataset.size = localStorage.getItem("avatarSize") || "m";
    win.querySelector("[data-a=size]").addEventListener("click", () => { const i = (sizes.indexOf(win.dataset.size) + 1) % sizes.length; win.dataset.size = sizes[i]; localStorage.setItem("avatarSize", sizes[i]); setTimeout(keepIn, 260); });
    addEventListener("resize", keepIn);
    win.querySelector("[data-a=studio]").addEventListener("click", studio);
    win.querySelector("[data-a=room]").addEventListener("click", () => { winRoom = !winRoom; localStorage.setItem("avatarRoom", winRoom ? "1" : "0"); paintRoomBtn(); });
    paintRoomBtn();
    win.querySelector("[data-a=market]").addEventListener("click", () => window.Market && window.Market.open());
    win.querySelector("[data-a=voice]").addEventListener("click", () => window.VoiceStudio && window.VoiceStudio.open(`Bonjour, je suis ${A.name}. Tu m'entends bien ?`));
    win.querySelector("[data-a=close]").addEventListener("click", () => setOn(false));
    // Double-clic sur le personnage : recentrer la caméra (le bouton ✎ ouvre la personnalisation)
    win.addEventListener("click", (e) => { const c = e.target.closest(".av-canvas"); if (c && !c._dragMoved) { S.mood = "joie"; S.moodUntil = performance.now() + 2200; doGesture(["rire", "saluer", "coeur", "surprise", "timide", "tourner"][Math.floor(Math.random() * 6)], 2400); } });
    // Glisser un fichier .vrm / .glb sur l'avatar : il est importé et utilisé tout de suite
    win.addEventListener("dragover", (e) => { e.preventDefault(); win.classList.add("drop"); });
    win.addEventListener("dragleave", () => win.classList.remove("drop"));
    win.addEventListener("drop", (e) => { e.preventDefault(); win.classList.remove("drop"); if (e.dataTransfer.files.length) importFiles(e.dataTransfer.files, true); });
    // glisser par la barre
    const bar = win.querySelector(".av-bar");
    bar.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      e.preventDefault(); bar.setPointerCapture(e.pointerId);
      const r = win.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
      const mv = (ev) => { win.style.left = clamp(ev.clientX - ox, 0, innerWidth - 80) + "px"; win.style.top = clamp(ev.clientY - oy, 0, innerHeight - 60) + "px"; win.style.right = "auto"; win.style.bottom = "auto"; };
      const up = () => { bar.removeEventListener("pointermove", mv); localStorage.setItem("avatarPos", JSON.stringify([win.style.left, win.style.top])); };
      bar.addEventListener("pointermove", mv); bar.addEventListener("pointerup", up, { once: true });
    });
    try { const p = JSON.parse(localStorage.getItem("avatarPos") || "null"); if (p) { win.style.left = p[0]; win.style.top = p[1]; win.style.right = "auto"; win.style.bottom = "auto"; } } catch (_) {}
    // sous-titres
    const sub = win.querySelector(".av-sub");
    addEventListener("voice-chunk", (e) => { if (A.subtitles) { sub.textContent = e.detail.text; sub.classList.add("on"); } });
    addEventListener("voice-end", () => { sub.classList.remove("on"); });
  }
  // la fenêtre reste toujours entièrement visible : changement de taille, d'écran ou de résolution
  function keepIn() {
    if (!win || win.hidden) return; const r = win.getBoundingClientRect();
    if (r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight) return;
    win.style.right = win.style.bottom = "auto";
    win.style.left = Math.max(8, Math.min(r.left, innerWidth - r.width - 8)) + "px"; win.style.top = Math.max(8, Math.min(r.top, innerHeight - r.height - 8)) + "px";
  }
  function paintWin() {
    if (!win) return;
    win.querySelector(".av-name").textContent = A.name || "IA";
    paintBg(win.querySelector(".av-canvas"), A);
  }
  setInterval(() => { if (win && on) win.querySelector(".av-state").textContent = S.talk ? "parle" : S.busy ? "réfléchit…" : ""; }, 300);
  function setOn(v) {
    on = !!v; localStorage.setItem("avatarOn", on ? "1" : "0");
    document.documentElement.classList.toggle("avatar-on", on);
    btn && btn.classList.toggle("on", on);
    if (on) { if (!win) buildWin(); paintWin(); win.hidden = false; keepIn(); if (!view) view = View(win.querySelector(".av-canvas"), () => A, null, { room: winRoomFn });
      if (!A.model && window.VRM) window.VRM.store.list().then(l => { if (!A.model && !l.length && window.Market) firstModel(); else if (!A.model && l.length) { A.model = l[0].id; saveCfg(); } }).catch(() => {}); }
    else if (win) { win.hidden = true; if (view) { view.stop(); view = null; } }
  }

  // =============================================================== modèles importés (VRM / GLB)
  let modelInfo = null;
  async function importBuffer(name, buf, use, extra) {
    const file = new File([buf], name || "modele.vrm");
    return importFile(file, use, extra);
  }
  async function importFile(file, use, extra) {
    if (!window.VRM) return toast("Lecteur de modèles indisponible.", "error");
    if (!/\.(vrm|glb)$/i.test(file.name)) {
      // .zip, .gltf, .obj : converti en .glb par l'app (le modèle est trouvé tout seul dans l'archive)
      if (!/\.(zip|gltf|obj)$/i.test(file.name)) return toast("Formats acceptés : .vrm, .glb, .gltf, .obj, ou un .zip qui en contient.", "error");
      toast(`Ouverture de ${file.name}…`, "info");
      const r = await fetch("/models3d/convert", { method: "POST", headers: { "X-Agent-UI": "1", "X-Filename": encodeURIComponent(file.name), "Content-Type": "application/octet-stream" }, body: file });
      return finishConvert(r, use, extra);
    }
    try {
      const rec = await window.VRM.store.add(file, extra);
      toast(`Modèle « ${rec.name} » importé (${rec.kind}, ${(rec.size / 1048576).toFixed(1).replace(".", ",")} Mo).`, "success");
      if (use) {
        if (st && st.classList.contains("visible")) { draft.model = rec.id; modelInfo = null; refresh(); }
        else { A.model = rec.id; saveCfg(); if (!on) setOn(true); }
        document.dispatchEvent(new CustomEvent("avatar-models-changed", { detail: rec }));
      }
      return rec;
    } catch (e) { toast("Import impossible : " + (e.message || e), "error"); return null; }
  }
  async function finishConvert(r, use, extra) {
    if (!r.ok) { const j = await r.json().catch(() => ({})); toast("Import impossible : " + (j.error || r.status), "error"); return null; }
    const name = decodeURIComponent(r.headers.get("X-Model-Name") || "modele.glb");
    const notes = decodeURIComponent(r.headers.get("X-Model-Notes") || "");
    const ex = Object.assign({}, extra || {});
    if (notes) ex.credit = Object.assign({ source: "archive" }, ex.credit || {}, { notes });
    return importBuffer(/\.(vrm|glb)$/i.test(name) ? name : name + ".glb", await r.arrayBuffer(), use, ex);
  }
  // Plusieurs fichiers d'un dossier (.gltf + .bin + textures) : envoyés ensemble
  async function importFiles(fileList, use) {
    const files = [...fileList];
    if (files.length === 1) return importFile(files[0], use);
    if (files.reduce((a, f) => a + f.size, 0) > 200 * 1048576) return toast("Dossier trop gros (plus de 200 Mo) : fais-en un .zip.", "error");
    const direct = files.find(f => /\.(vrm|glb)$/i.test(f.name)); if (direct) return importFile(direct, use);
    const b64 = (f) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1]); fr.onerror = rej; fr.readAsDataURL(f); });
    const payload = {}; for (const f of files) payload[f.webkitRelativePath || f.name] = await b64(f);
    toast("Assemblage du modèle…", "info");
    const r = await fetch("/models3d/convert", { method: "POST", headers: { "X-Agent-UI": "1", "Content-Type": "application/json" }, body: JSON.stringify({ files: payload }) });
    return finishConvert(r, use);
  }
  async function importLocalPath(path, use, extra) {
    if (/\.(vrm|glb)$/i.test(path)) {
      const res = await fetch("/avatars/local/file?path=" + encodeURIComponent(path), { headers: { "X-Agent-UI": "1" } });
      if (!res.ok) { toast("Lecture impossible.", "error"); return null; }
      return importBuffer(path.split(/[\\/]/).pop(), await res.arrayBuffer(), use, extra);
    }
    const r = await fetch("/models3d/convert?path=" + encodeURIComponent(path), { method: "POST", headers: { "X-Agent-UI": "1" } });
    return finishConvert(r, use, extra);
  }
  async function downloadModel(url, name, btn) {
    const old = btn && btn.textContent;
    if (btn) { btn.disabled = true; btn.textContent = "Téléchargement…"; }
    try {
      const r = await fetch("/avatars/download?url=" + encodeURIComponent(url));
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || "erreur " + r.status); }
      const buf = await r.arrayBuffer();
      const fname = decodeURIComponent(r.headers.get("X-Model-Name") || "") || "modele";
      return await importBuffer((name || fname).replace(/[\\/:*?"<>|]/g, "_") + (/\.(vrm|glb)$/i.test(name || "") ? "" : (/\.glb$/i.test(fname) || /readyplayer/.test(url) ? ".glb" : ".vrm")), buf, true);
    } catch (e) { toast("Téléchargement impossible : " + (e.message || e), "error"); return null; }
    finally { if (btn) { btn.disabled = false; btn.textContent = old; } }
  }
  let catalog = null, catQ = "", catCol = "";
  const SITES = [
    ["VRoid Hub", "https://hub.vroid.com/models", "Des milliers de modèles VRoid. Ouvre un modèle « téléchargeable », télécharge le .vrm, puis « Chercher dans mes téléchargements »."],
    ["VRoid Studio", "https://vroid.com/studio", "Logiciel gratuit pour créer ton propre personnage manga, puis Fichier → Exporter en VRM."],
    ["Booth (VRM)", "https://booth.pm/en/search/VRM", "La boutique des créateurs japonais : modèles VRM gratuits et payants."],
    ["Ready Player Me", "https://readyplayer.me/avatar", "Crée un avatar réaliste depuis une photo, copie son lien .glb et colle-le ci-dessous."],
    ["Sketchfab (VRM)", "https://sketchfab.com/search?features=downloadable&q=vrm&type=models", "Modèles téléchargeables : choisis le format glTF (.glb)."],
    ["Open Source Avatars", "https://www.opensourceavatars.com", "Le site du catalogue intégré ci-dessus (licences CC0 / CC-BY)."],
    ["VRM Posing Desktop / VSeeFace", "https://www.vseeface.icu/", "Pour tester ou animer tes VRM ailleurs."],
  ];
  function paintInfo() {
    const box = st && st.querySelector(".av-minfo"); if (!box) return;
    box.innerHTML = "";
    if (!draft.model) { box.appendChild(el("p", "hint", "Aucun modèle importé utilisé : c'est le personnage dessiné (onglets suivants) qui s'affiche.")); return; }
    if (!modelInfo) { box.appendChild(el("p", "hint", "Chargement du modèle…")); return; }
    const i = modelInfo;
    const ok = (b) => b ? "✓" : "–";
    const has = (k) => (i.expr || []).includes(k), bone = (k) => (i.bones || []).includes(k);
    const cr = i.credit || {};
    box.append(el("b", "", (i.title || i.name || "Modèle") + ((cr.author || i.author) ? " · " + (cr.author || i.author) : "")),
      el("small", "", i.version + ((cr.license && cr.license.label) || cr.license || i.license ? " · licence : " + ((cr.license && cr.license.label) || cr.license || i.license) : "") + (cr.source ? " · " + cr.source : "")));
    if (cr.notes) { const d = el("details", "av-notes"); d.append(el("summary", "", "Licence / notes de l'auteur"), el("pre", "", cr.notes)); box.appendChild(d); }
    if (cr.page) { const a = el("a", "av-credit", "Page d'origine ↗"); a.href = cr.page; a.target = "_blank"; a.rel = "noopener"; box.appendChild(a); }
    const g = el("div", "av-check");
    [["Lèvres (A I U E O)", ["aa", "ih", "ou", "ee", "oh"].filter(has).length >= 2 || has("aa")], ["Clignement", has("blink") || has("blinkL")], ["Sourire / émotions", has("happy") || has("sad")],
     ["Tête qui suit la souris", bone("head")], ["Yeux qui suivent", bone("leftEye") || bone("rightEye")], ["Bras baissés", bone("leftUpperArm") || !!i.anim],
     [i.anim ? "Animation : " + i.anim : "Animation du fichier", !!i.anim], ["Mâchoire (bouche de secours)", bone("jaw")]]
      .forEach(([l, v]) => { const r = el("span", v ? "ok" : "ko", `${ok(v)} ${l}`); g.appendChild(r); });
    box.appendChild(g);
    if (!has("aa") && !has("ih")) box.appendChild(el("p", "hint", bone("jaw") ? "Pas de formes de bouche : c'est la mâchoire qui s'ouvre quand l'IA parle." : "Pas de formes de bouche : la tête hoche au rythme de la voix. Les modèles VRM (VRoid, Open Source Avatars) bougent vraiment les lèvres."));
    // Ajuster ce modèle : chaque modèle a ses propres proportions
    const tn = tuneOf(i.id);
    const adj = el("details", "av-adj"); adj.open = !!TUNE[i.id];
    adj.appendChild(el("summary", "", "Ajuster ce modèle"));
    const g2 = el("div", "av-sls");
    [["Ouverture des lèvres", "lip", 0, 2.5, 0.05], ["Suivi de la souris", "track", 0, 1.6, 0.05], ["Zoom", "zoom", 0.5, 2.5, 0.05], ["Hauteur du cadrage", "y", -1, 1, 0.02]].forEach(([l, k, mn, mx, stp]) => {
      const w = el("label", "av-sl"); const v = el("b", "", (+tn[k]).toFixed(2)); const top = el("span"); top.append(l, v);
      const r = el("input"); r.type = "range"; r.min = mn; r.max = mx; r.step = stp; r.value = tn[k];
      r.addEventListener("input", () => { tn[k] = +r.value; v.textContent = (+r.value).toFixed(2); saveTune(i.id, tn); });
      w.append(top, r); g2.appendChild(w); });
    const fl = el("label", "av-opt"); const fc = el("input"); fc.type = "checkbox"; fc.checked = !!tn.flip; fc.addEventListener("change", () => { tn.flip = fc.checked; saveTune(i.id, tn); });
    fl.append(fc, el("span", "", "Le modèle me tourne le dos : le retourner"));
    const rs = el("button", "btn-ghost-sm", "Réglages d'origine"); rs.type = "button"; rs.addEventListener("click", () => { delete TUNE[i.id]; try { localStorage.setItem("avatarTune", JSON.stringify(TUNE)); } catch (_) {} paintInfo(); });
    const test = el("button", "btn-sm", "▶ Tester les lèvres"); test.type = "button"; test.addEventListener("click", () => window.Speech ? window.Speech.speak("A, é, i, o, ou. Bonjour, je parle avec mes lèvres !") : queueText("a e i o u bonjour", 1));
    const row2 = el("div", "av-chips"); row2.append(test, rs);
    adj.append(g2, fl, row2); box.appendChild(adj);
    if (i.anim) { const l = el("label", "av-opt"); const c = el("input"); c.type = "checkbox"; c.checked = draft.playAnim !== false; c.addEventListener("change", () => { draft.playAnim = c.checked; }); l.append(c, el("span", "", "Jouer l'animation du fichier en boucle")); box.appendChild(l); }
  }
  async function modelsTab(box, sec) {
    // --- modèle utilisé
    const cur = sec("Modèle affiché");
    const info = el("div", "av-minfo"); cur.appendChild(info); paintInfo();
    const row = el("div", "av-chips");
    const mine = await window.VRM.store.list().catch(() => []);
    if (!mine.length) row.appendChild(el("p", "hint", "Aucun personnage pour l'instant : prends-en un dans le marketplace 3D (en bas) ou importe un .vrm."));
    mine.forEach(m => { const b = el("span", "av-chip av-mchip" + (draft.model === m.id ? " on" : "")); const u = el("button", "", m.name);
      if (m.thumb) { const im = el("img"); im.src = m.thumb; im.alt = ""; b.appendChild(im); } u.type = "button"; u.title = `${m.kind} · ${(m.size / 1048576).toFixed(1)} Mo · ${m.file}`;
      u.addEventListener("click", () => { draft.model = m.id; modelInfo = null; refresh(); });
      const x = el("button", "av-mx", "×"); x.type = "button"; x.title = "Supprimer ce modèle de l'app";
      x.addEventListener("click", async () => { if (!confirm(`Supprimer « ${m.name} » de l'app ?`)) return; await window.VRM.store.del(m.id); if (draft.model === m.id) draft.model = ""; if (A.model === m.id) { A.model = ""; saveCfg(); } refresh(); });
      b.append(u, x); row.appendChild(b); });
    cur.appendChild(row);
    const fr = el("div", "av-chips"); [["auto", "Cadrage automatique"], ["visage", "Visage"], ["buste", "Buste"], ["corps", "Corps entier"]].forEach(([k, l]) => { const b = el("button", "av-chip" + ((draft.frame || "auto") === k ? " on" : ""), l); b.type = "button"; b.addEventListener("click", () => { draft.frame = k; draft.frameChosen = true; tab("models"); }); fr.appendChild(b); });
    cur.appendChild(fr);
    const ad = el("label", "av-adapt"), ac = el("input"); ac.type = "checkbox"; ac.checked = draft.adapt !== false; ac.addEventListener("change", () => { draft.adapt = ac.checked; });
    ad.append(ac, el("span", "", "S'adapter à ce qui se passe : ses gestes suivent l'IA, toi, la musique et l'heure ; sa lumière suit le thème")); cur.appendChild(ad);
    // --- importer
    const im = sec("Importer un modèle (.vrm VRoid, .glb)");
    const drop = el("label", "av-drop"); drop.innerHTML = "<b>Glisse ici un .vrm, .glb, .zip, .gltf ou .obj</b><span>ou clique pour le choisir (plusieurs fichiers d'un dossier, c'est possible aussi). Le modèle est trouvé dans l'archive et branché sur l'IA : lèvres, clignements, regard, émotions.</span>";
    const fi = el("input"); fi.type = "file"; fi.multiple = true; fi.accept = ".vrm,.glb,.gltf,.obj,.zip,.bin,.png,.jpg,.jpeg,.mtl"; fi.addEventListener("change", () => fi.files.length && importFiles(fi.files, true).then(() => tab("models")));
    drop.appendChild(fi);
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("on"); }); drop.addEventListener("dragleave", () => drop.classList.remove("on"));
    drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("on"); if (e.dataTransfer.files.length) importFiles(e.dataTransfer.files, true).then(() => tab("models")); });
    im.appendChild(drop);
    const urlRow = el("form", "av-url"); const ui = el("input"); ui.placeholder = "Lien direct .vrm / .glb, ou lien Ready Player Me"; const ub = el("button", "btn-sm", "Importer"); ub.type = "submit";
    urlRow.append(ui, ub); urlRow.addEventListener("submit", async (e) => { e.preventDefault(); if (ui.value.trim()) { await downloadModel(ui.value.trim(), "", ub); tab("models"); } });
    im.appendChild(urlRow);
    const dl = el("button", "btn-secondary btn-sm", "Chercher dans mes téléchargements"); dl.type = "button";
    const dlBox = el("div", "av-local");
    dl.addEventListener("click", async () => {
      dlBox.replaceChildren(el("p", "hint", "Recherche dans Téléchargements, Bureau et Documents…"));
      const r = await (await fetch("/avatars/local")).json().catch(() => ({ items: [] }));
      if (!r.items.length) { dlBox.replaceChildren(el("p", "hint", "Aucun .vrm / .glb trouvé. Télécharge un modèle sur un des sites ci-dessous, puis recommence.")); return; }
      dlBox.replaceChildren(...r.items.map(f => { const b = el("button", "av-lfile"); b.type = "button";
        b.append(el("b", "", f.name), el("small", "", `${(f.size / 1048576).toFixed(1).replace(".", ",")} Mo · ${f.folder} · ${new Date(f.ts * 1000).toLocaleDateString("fr-FR")}`));
        b.addEventListener("click", async () => { b.disabled = true; await importLocalPath(f.path, true); b.disabled = false; tab("models"); });
        return b; }));
    });
    im.append(dl, dlBox);
    // --- marketplace
    const mk = sec("Trouver un modèle gratuit");
    const big = el("button", "av-market", ""); big.type = "button";
    big.innerHTML = "<b>Ouvrir le marketplace 3D</b><span>Personnages VRM style VRoid (Open Source Avatars, VRoid Hub, Booth, Sketchfab…), 100 % gratuits, licences affichées. Un clic : téléchargé, branché sur l'IA.</span>";
    big.addEventListener("click", () => window.Market && window.Market.open("reco"));
    mk.appendChild(big);
  }

  // =============================================================== studio de personnalisation
  let st = null, stView = null, draft = null;
  const TABS = [["models", "Mon personnage"], ["mood", "Comportement et voix"], ["scene", "Fond et lumière"]];
  function studio() {
    draft = JSON.parse(JSON.stringify(A));
    if (!st) {
      st = el("div", "arena av-studio");
      st.setAttribute("role", "dialog"); st.setAttribute("aria-modal", "true"); st.setAttribute("aria-label", "Personnaliser l'avatar");
      st.innerHTML = `<div class="ar-box av-box">
        <header class="ar-head"><div><h2>Personnage 3D</h2><p>Un personnage VRM (style VRoid) : bouge la souris, il te suit des yeux. « Dis-le » pour voir ses lèvres bouger avec la voix choisie.</p></div><button type="button" class="ar-x" aria-label="Fermer">×</button></header>
        <div class="av-layout">
          <div class="av-stage"><canvas class="av-canvas big"></canvas>
            <div class="av-say"><input type="text" value="Salut ! Je suis prête. Qu'est-ce qu'on fait aujourd'hui ?" aria-label="Phrase à dire"><button type="button" class="av-talk">▶ Dis-le</button></div>
            <div class="av-stage-row"><button type="button" class="btn-secondary btn-sm av-mk">🛒 Changer de personnage</button>
              <span class="av-sp"></span><button type="button" class="btn-sm av-save">Utiliser ce personnage</button></div></div>
          <div class="av-panel"><nav class="av-tabs"></nav><div class="av-opts"></div></div>
        </div></div>`;
      document.body.appendChild(st);
      st.querySelector(".ar-x").addEventListener("click", closeStudio);
      st.addEventListener("mousedown", (e) => { if (e.target === st) closeStudio(); });
      st.querySelector(".av-talk").addEventListener("click", () => window.Speech ? window.Speech.speak(st.querySelector(".av-say input").value) : queueText(st.querySelector(".av-say input").value, 1));
      st.querySelector(".av-say input").addEventListener("keydown", (e) => { if (e.key === "Enter") st.querySelector(".av-talk").click(); });
      st.querySelector(".av-mk").addEventListener("click", () => window.Market && window.Market.open("reco"));
      st.querySelector(".av-save").addEventListener("click", () => { A = JSON.parse(JSON.stringify(draft)); saveCfg(); paintWin(); if (!on) setOn(true); toast(`${A.name} est ton avatar.`, "success"); closeStudio(); });
      TABS.forEach(([k, l]) => { const b = el("button", "av-tab", l); b.type = "button"; b.dataset.k = k; b.addEventListener("click", () => tab(k)); st.querySelector(".av-tabs").appendChild(b); });
    }
    st.classList.add("visible");
    if (!stView) stView = View(st.querySelector(".av-canvas.big"), () => draft, (info) => { modelInfo = info; if (st.dataset.tab === "models") paintInfo(); });
    refresh(); tab(st.dataset.tab || "models");
  }
  function closeStudio() { if (!st) return; st.classList.remove("visible"); if (stView) { stView.stop(); stView = null; } }
  function refresh() { if (st) paintBg(st.querySelector(".av-canvas.big"), draft); if (st && st.dataset.tab) tab(st.dataset.tab); }
  function randomize() {
    const r = (a) => a[Math.floor(Math.random() * a.length)];
    Object.assign(draft, { kind: Math.random() < 0.7 ? "humain" : r(C.kind)[0], skin: r(C.skin), faceShape: r(C.faceShape)[0], eyeShape: r(C.eyeShape)[0], eyeColor: r(C.eyeColor),
      brows: r(C.brows)[0], nose: r(C.nose.slice(0, 5))[0], lipColor: r(C.lips), hair: r(C.hair)[0], hairColor: r(C.hairColor), beard: Math.random() < 0.25 ? r(C.beard)[0] : "aucune",
      outfit: r(C.outfit)[0], outfitColor: r(C.color), outfitColor2: r(C.color), acc: C.acc.filter(() => Math.random() < 0.12).map(a => a[0]).slice(0, 3), accColor: r(C.color),
      expression: r(C.expression)[0], bg: r(C.bg)[0], eyeSize: 0.85 + Math.random() * 0.4, headSize: 0.92 + Math.random() * 0.16 });
    refresh();
  }
  function tab(k) {
    st.dataset.tab = k;
    st.querySelectorAll(".av-tab").forEach(b => b.classList.toggle("on", b.dataset.k === k));
    const box = st.querySelector(".av-opts"); box.innerHTML = "";
    const sec = (title) => { const s = el("section", "av-sec"); s.appendChild(el("h4", "", title)); box.appendChild(s); return s; };
    const set = (key, v) => { draft[key] = v; refresh(); };
    const chips = (title, key, list) => { const s = sec(title); const w = el("div", "av-chips");
      list.forEach(([id, label]) => { const b = el("button", "av-chip" + (draft[key] === id ? " on" : ""), label); b.type = "button"; b.addEventListener("click", () => key === "bg" && id === "image" ? pickBg(() => set(key, id)) : set(key, id)); w.appendChild(b); }); s.appendChild(w); };
    const swatches = (title, key, list) => { const s = sec(title); const w = el("div", "av-sw");
      list.forEach(cl => { const b = el("button", "av-swatch" + (String(draft[key]).toLowerCase() === cl.toLowerCase() ? " on" : "")); b.type = "button"; b.style.background = cl; b.title = cl; b.setAttribute("aria-label", "Couleur " + cl); b.addEventListener("click", () => set(key, cl)); w.appendChild(b); });
      const pick = el("input"); pick.type = "color"; pick.value = /^#[0-9a-f]{6}$/i.test(draft[key]) ? draft[key] : "#888888"; pick.title = "Couleur personnalisée";
      pick.addEventListener("input", () => { draft[key] = pick.value; paintBg(st.querySelector(".av-canvas.big"), draft); }); pick.addEventListener("change", () => set(key, pick.value));
      w.appendChild(pick); s.appendChild(w); };
    const slider = (title, key, min, max, step) => { const s = el("label", "av-sl"); const v = el("b", "", (+draft[key]).toFixed(2)); const t = el("span"); t.append(title, v);
      const i = el("input"); i.type = "range"; i.min = min; i.max = max; i.step = step; i.value = draft[key] ?? 1;
      i.addEventListener("input", () => { draft[key] = +i.value; v.textContent = (+i.value).toFixed(2); }); s.append(t, i); return s; };
    const sliders = (title, arr) => { const s = sec(title); const g = el("div", "av-sls"); arr.forEach(a => g.appendChild(slider(...a))); s.appendChild(g); };
    if (k === "models") { modelsTab(box, sec); const n = sec("Nom de l'IA"); const ni = el("input", "av-input"); ni.value = draft.name || ""; ni.maxLength = 24; ni.addEventListener("input", () => { draft.name = ni.value; }); n.appendChild(ni); return; }
    if (k === "presets") {
      const s = sec("Personnages tout prêts"); const g = el("div", "av-presets");
      PRESETS.forEach(p => { const b = el("button", "av-preset av-pimg"); b.type = "button";
        const im = el("img"); im.alt = ""; im.src = portrait(Object.assign({}, DEFAULT, p.over, { name: p.name })); b.append(im, el("b", "", p.name), el("small", "", p.desc));
        b.addEventListener("click", () => { draft = Object.assign({}, DEFAULT, p.over, { name: p.name }); refresh(); }); g.appendChild(b); });
      s.appendChild(g);
      const n = sec("Nom"); const i = el("input", "av-input"); i.value = draft.name || ""; i.maxLength = 24; i.addEventListener("input", () => { draft.name = i.value; }); n.appendChild(i);
    }
    if (k === "body") { chips("Type", "kind", C.kind); swatches("Peau / pelage / matière", "skin", C.skin); sliders("Proportions", [["Taille de la tête", "headSize", 0.8, 1.25, 0.01], ["Mâchoire", "jaw", 0.8, 1.25, 0.01]]); }
    if (k === "face") { chips("Forme du visage", "faceShape", C.faceShape.map(f => [f[0], f[1]])); chips("Sourcils", "brows", C.brows.map(b => [b[0], b[1]])); swatches("Couleur des sourcils (vide = cheveux)", "browColor", C.hairColor); chips("Barbe", "beard", C.beard); }
    if (k === "eyes") { chips("Forme", "eyeShape", C.eyeShape.map(e => [e[0], e[1]])); swatches("Couleur", "eyeColor", C.eyeColor); sliders("Réglages", [["Taille", "eyeSize", 0.7, 1.5, 0.01], ["Écart", "eyeGap", 0.8, 1.25, 0.01], ["Hauteur", "eyeY", -1, 1, 0.05]]); }
    if (k === "mouth") { chips("Nez", "nose", C.nose.map(n => [n[0], n[1]])); swatches("Lèvres", "lipColor", C.lips); sliders("Réglages", [["Taille du nez", "noseSize", 0.6, 1.6, 0.01], ["Largeur de la bouche", "mouthW", 0.7, 1.4, 0.01], ["Épaisseur des lèvres", "lipThick", 0.6, 1.8, 0.01]]); }
    if (k === "hair") { chips("Coiffure", "hair", C.hair); swatches("Couleur", "hairColor", C.hairColor); sliders("Matière", [["Brillance", "hairShine", 0, 1, 0.01]]); }
    if (k === "outfit") { chips("Tenue", "outfit", C.outfit); swatches("Couleur principale", "outfitColor", C.color); swatches("Couleur secondaire (col, cravate, détails)", "outfitColor2", C.color); }
    if (k === "acc") {
      const s = sec("Accessoires (plusieurs possibles)"); const w = el("div", "av-chips");
      C.acc.forEach(([id, label]) => { const b = el("button", "av-chip" + ((draft.acc || []).includes(id) ? " on" : ""), label); b.type = "button";
        b.addEventListener("click", () => { const a = new Set(draft.acc || []); a.has(id) ? a.delete(id) : a.add(id); draft.acc = [...a]; refresh(); }); w.appendChild(b); });
      s.appendChild(w); swatches("Couleur des accessoires", "accColor", C.color);
    }
    if (k === "mood") {
      chips("Expression au repos", "expression", C.expression);
      sliders("Comportement", [["Suivi de la souris", "track", 0, 1.5, 0.05], ["Clignements", "blink", 0, 2, 0.05], ["Énergie (respiration, mouvements)", "energy", 0.2, 2, 0.05]]);
      const s = sec("Parole"); const opt = (key, label) => { const l = el("label", "av-opt"); const i = el("input"); i.type = "checkbox"; i.checked = !!draft[key]; i.checked = key === "autoSpeak" ? !!(draft.autoSpeak && draft.autoSpeakChosen) : !!draft[key]; i.addEventListener("change", () => { draft[key] = i.checked; if (key === "autoSpeak") draft.autoSpeakChosen = true; }); l.append(i, el("span", "", label)); s.appendChild(l); };
      opt("autoSpeak", "Lire chaque réponse à voix haute en mode 3D"); opt("subtitles", "Sous-titres sous l'avatar");
      const v = el("button", "btn-secondary btn-sm", "Régler la voix (studio voix)"); v.type = "button"; v.addEventListener("click", () => window.VoiceStudio && window.VoiceStudio.open()); s.appendChild(v);
    }
    if (k === "scene") { chips("Décor", "bg", C.bg);  swatches("Lumière principale", "light", ["#fff5ea", "#ffffff", "#ffe2b8", "#d6e4ff", "#ffd1f0", "#c8ffd9"]); swatches("Lumière de contour", "rim", ["#9b8cff", "#00d4ff", "#ff4fd8", "#ffb84f", "#7cff9b", "#ffffff", "#000000"]);
      const s = sec("Rendu"); const l = el("label", "av-opt"); const i = el("input"); i.type = "checkbox"; i.checked = !!draft.toon; i.addEventListener("change", () => { draft.toon = i.checked; }); l.append(i, el("span", "", "Style dessin animé (ombres en aplats)")); s.appendChild(l); }
    if (k === "saved") {
      const list = JSON.parse(localStorage.getItem("avatarSaved") || "[]");
      const s = sec("Mes personnages");
      const keep = el("button", "btn-sm", "＋ Garder le personnage actuel"); keep.type = "button";
      keep.addEventListener("click", () => { list.unshift(JSON.parse(JSON.stringify(draft))); localStorage.setItem("avatarSaved", JSON.stringify(list.slice(0, 30))); tab("saved"); });
      s.appendChild(keep);
      const g = el("div", "av-presets");
      list.forEach((p, i) => { const b = el("div", "av-preset av-pimg"); const pim = el("img"); pim.alt = ""; pim.src = portrait(Object.assign({}, DEFAULT, p)); b.appendChild(pim); const o = el("button", "", p.name || "Sans nom"); o.type = "button"; o.addEventListener("click", () => { draft = Object.assign({}, DEFAULT, p); refresh(); });
        const x = el("button", "btn-ghost-sm", "×"); x.type = "button"; x.title = "Supprimer"; x.addEventListener("click", () => { list.splice(i, 1); localStorage.setItem("avatarSaved", JSON.stringify(list)); tab("saved"); });
        b.append(o, el("small", "", `${(C.kind.find(x => x[0] === p.kind) || ["", ""])[1]} · ${(C.hair.find(x => x[0] === p.hair) || ["", ""])[1]}`), x); g.appendChild(b); });
      s.appendChild(g);
      const io = sec("Partager");
      const ex = el("button", "btn-secondary btn-sm", "Exporter (.json)"); ex.type = "button";
      ex.addEventListener("click", () => { const a = el("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" })); a.download = `avatar-${(draft.name || "ia").toLowerCase()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); });
      const im = el("input"); im.type = "file"; im.accept = ".json,application/json"; im.addEventListener("change", async () => { try { draft = Object.assign({}, DEFAULT, JSON.parse(await im.files[0].text())); refresh(); toast("Personnage importé.", "success"); } catch (_) { toast("Fichier invalide.", "error"); } });
      const iml = el("label", "btn-secondary btn-sm av-import", "Importer…"); iml.appendChild(im);
      io.append(ex, iml);
    }
  }

  // =============================================================== entrées
  const anchor = document.getElementById("activity-toggle");
  let btn = null;
  if (anchor) {
    btn = el("button", "icon-btn av-toggle"); btn.type = "button"; btn.title = "Mode IA 3D : un avatar qui parle (clic droit : personnaliser)";
    btn.setAttribute("aria-label", "Mode IA 3D");
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="9" r="5"/><path d="M9.8 8.5h.01M14.2 8.5h.01M10 11.2c1.2.9 2.8.9 4 0"/><path d="M4.5 21c1.2-3.4 4.1-5.2 7.5-5.2s6.3 1.8 7.5 5.2"/></svg>';
    btn.addEventListener("click", () => setOn(!on));
    btn.addEventListener("contextmenu", (e) => { e.preventDefault(); studio(); });
    anchor.before(btn);
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && st && st.classList.contains("visible")) closeStudio(); });
  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Avatar 3D", icon: "☺", label: "Mode IA 3D (oui/non)", run: () => setOn(!on) },
    { group: "Avatar 3D", icon: "☺", label: "Personnaliser l'avatar 3D", run: studio },
  ]);
  window.Avatar = { vie: (o) => { Object.assign(VIE, o); if (o.vise) VIE.t = performance.now(); }, on: (v) => (v === undefined ? on : setOn(v)), studio, importFile, importFiles, importBuffer, importLocalPath, downloadModel,
    use(id) { if (st && st.classList.contains("visible")) { draft.model = id; modelInfo = null; refresh(); } else { A.model = id; saveCfg(); paintWin(); if (!on) setOn(true); } },
    current: () => (st && st.classList.contains("visible") ? draft.model : A.model),
    portrait: (cfg) => portrait(Object.assign({}, DEFAULT, cfg || A)), catalog: C, presets: PRESETS, config: () => A, speakTest: (t) => queueText(t, 1),
    rename(n) { if (n) { A.name = String(n).slice(0, 40); saveCfg(); paintWin(); } }, react(mood, ms) { S.mood = mood; S.moodUntil = performance.now() + (ms || 2500); },
    gesture(g, ms) { doGesture(g, ms || 4000); S.mood = /rire|applau|coeur|victoire|dans|tourn|courage|salu/.test(g) ? "joie" : g === "surprise" ? "surprise" : S.mood; S.moodUntil = performance.now() + (ms || 4000); } };
  // Le deuxième écran affiche le même personnage dans sa propre toile
  // extra.frame : cadrage imposé (« corps » pour le personnage sur le bureau), fond transparent
  // premier lancement : un vrai personnage gratuit (VRoid, CC0) plutôt qu'une silhouette ; le marketplace reste à un clic
  async function firstModel() {
    // déjà proposé une fois, ou des personnages sont déjà sur ce PC : la fenêtre les propose, rien ne s'ouvre tout seul
    if (localStorage.getItem("avatarFirstModel")) return;
    const here = await fetch("/avatars/local", { headers: { "X-Agent-UI": "1" } }).then(r => r.json()).catch(() => ({}));
    if ((here.items || []).some(x => /\.vrm$/i.test(x.name))) return;
    localStorage.setItem("avatarFirstModel", "1");
    if (typeof toast === "function") toast("Je télécharge un personnage gratuit (Sendagaya Shino, CC0, VRoid) en attendant que tu choisisses le tien dans le marketplace 🛒.", "info");
    try { await window.Market.useItem({ source: "vroid", id: "vroid/beta/Sendagaya_Shino.vrm", name: "Sendagaya Shino", author: "VRoid Project",
      url: "https://raw.githubusercontent.com/madjin/vrm-samples/master/vroid/beta/Sendagaya_Shino.vrm", license: { label: "CC0", free: true, commercial: true, credit: false } }); }
    catch (_) { window.Market.open("reco"); }
  }
  window.Avatar.mount = (canvas, extra) => View(canvas, () => (extra && extra.frame ? Object.assign({}, A, { frame: extra.frame, bg: "aucun" }) : A), null, extra);
  window.Avatar.animState = S;
  window.Avatar.state = S;
  syncCfg(); setInterval(() => { if (!document.hidden) syncCfg(); }, window.AVATAR_EMBED ? 4000 : 20000);
  addEventListener("storage", (e) => { if (e.key === "avatarCfg" && e.newValue) { try { A = Object.assign({}, DEFAULT, JSON.parse(e.newValue)); } catch (_) {} } });
  if (!window.AVATAR_EMBED && localStorage.getItem("avatarOn") === "1") setTimeout(() => setOn(true), 300);
})();
