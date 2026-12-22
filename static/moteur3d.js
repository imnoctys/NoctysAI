// ===================================================================================
// Moteur 3D des personnages : three.js + three-vrm (embarqués dans static/vendor, marche hors connexion).
// Rendu MToon officiel, cheveux et vêtements physiques, expressions et regard VRM 0 / VRM 1, GLB de toute origine
// (Mixamo, Ready Player Me, Blender, Sketchfab ; Draco, Meshopt et KTX2 compris), animations .vrma .fbx .bvh .glb.
// Le corps est animé dans un espace commun : face à +Z, bras gauche vers +X, T-pose. Une pose marche donc sur tous.
// ===================================================================================
(() => {
  "use strict";
  let libs = null;
  function lib() {
    return libs || (libs = new Promise((ok, no) => {
      if (window.N3) return ok(window.N3);
      const s = document.createElement("script"); s.src = "/static/vendor/three-vrm.min.js";
      s.onload = () => {
        const N = window.N3; if (!N) return no(new Error("moteur 3D illisible"));
        // un personnage VRoid déclenche des milliers de fois cet avertissement sans conséquence, ce qui ralentit le chargement
        N.THREE.setConsoleFunction((type, msg, ...rest) => { if (!/Missing min\/max/.test(msg)) console[type](msg, ...rest); });
        ok(N);
      };
      s.onerror = () => { libs = null; no(new Error("Le moteur 3D n'a pas pu se charger. Relance NoctysAI.")); };
      document.head.append(s);
    }));
  }

  // ---------------------------------------------------------------- noms d'os
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  const MIX = { Hips: "hips", Spine: "spine", Spine1: "chest", Spine2: "upperChest", Neck: "neck", Head: "head", LeftEye: "leftEye", RightEye: "rightEye" };
  const UE = { pelvis: "hips", spine_01: "spine", spine_02: "chest", spine_03: "upperChest", neck_01: "neck", head: "head" };
  ["left", "right"].forEach(s => {
    const S = cap(s), c = s[0];
    Object.assign(MIX, { [S + "Shoulder"]: s + "Shoulder", [S + "Arm"]: s + "UpperArm", [S + "ForeArm"]: s + "LowerArm", [S + "Hand"]: s + "Hand",
      [S + "UpLeg"]: s + "UpperLeg", [S + "Leg"]: s + "LowerLeg", [S + "Foot"]: s + "Foot", [S + "ToeBase"]: s + "Toes" });
    Object.assign(UE, { ["clavicle_" + c]: s + "Shoulder", ["upperarm_" + c]: s + "UpperArm", ["lowerarm_" + c]: s + "LowerArm", ["hand_" + c]: s + "Hand",
      ["thigh_" + c]: s + "UpperLeg", ["calf_" + c]: s + "LowerLeg", ["foot_" + c]: s + "Foot", ["ball_" + c]: s + "Toes" });
    ["Thumb", "Index", "Middle", "Ring", "Pinky"].forEach(f => (f === "Thumb" ? ["Metacarpal", "Proximal", "Distal"] : ["Proximal", "Intermediate", "Distal"]).forEach((p, i) => {
      const bone = s + (f === "Pinky" ? "Little" : f) + p;
      MIX[S + "Hand" + f + (i + 1)] = bone; UE[f.toLowerCase() + "_0" + (i + 1) + "_" + c] = bone;
    }));
  });
  // Noms libres (Blender, VRoid sans extension, Biped…) : côté + partie
  const PARTS = [["UpperArm", /upper_?arm|(^|_)arm($|_)/], ["LowerArm", /(lower|fore)_?arm|elbow/], ["Hand", /hand$|wrist|(^|_)hand(_|$)/], ["Shoulder", /shoulder|clavicle/],
    ["UpperLeg", /upper_?leg|thigh|up_?leg/], ["LowerLeg", /lower_?leg|calf|shin|knee|(^|_)leg($|_)/], ["Foot", /foot|ankle/], ["Eye", /eye$|(^|_)eye(_|$)/]];
  function guessBone(raw) {
    const n = String(raw || "").replace(/^.*[:|]/, "").replace(/^mixamorig\d*_?/i, "");
    if (MIX[n]) return MIX[n];
    const l = n.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase().replace(/[\s.\-]+/g, "_");
    if (UE[l]) return UE[l];
    if (/twist|roll|(^|_)ik|pole|helper|end$|brow|lid|lash|socket|target|ctrl|control|finger|thumb|index|middle|ring|pinky|little/.test(l)) return null;
    const side = /(^|_)(left|l)(_|$)/.test(l) || /left/.test(l) ? "left" : /(^|_)(right|r)(_|$)/.test(l) || /right/.test(l) ? "right" : "";
    if (side) { const p = PARTS.find(([k, rx]) => rx.test(l) && !(k === "UpperArm" && /lower|fore/.test(l)) && !(k === "LowerLeg" && /up/.test(l))); return p ? side + p[0] : null; }
    if (/(^|_)(hips?|pelvis)(_|$)/.test(l)) return "hips";
    if (/upper_?chest/.test(l)) return "upperChest"; if (/chest/.test(l)) return "chest";
    if (/(^|_)spine_?0*1?$/.test(l)) return "spine"; if (/(^|_)spine_?0*2$/.test(l)) return "chest"; if (/(^|_)spine_?0*3$/.test(l)) return "upperChest";
    if (/(^|_)neck/.test(l)) return "neck"; if (/(^|_)head($|_)/.test(l)) return "head"; if (/(^|_)jaw/.test(l)) return "jaw";
    return null;
  }
  function boneMap(root) {
    const m = {};
    root.traverse(o => { const k = !o.isMesh && guessBone(o.name); if (k && !m[k]) m[k] = o; });
    return m;
  }
  const MORPH = { aa: /^(a|aa|viseme_aa|jawopen|mouthopen|mouth_open|mouth_a|vrc\.v_aa|fcl_mth_a)$/i, ih: /^(i|ih|viseme_i|mouth_i|vrc\.v_ih|fcl_mth_i)$/i,
    ou: /^(u|ou|viseme_u|mouthfunnel|mouth_u|vrc\.v_ou|fcl_mth_u)$/i, ee: /^(e|ee|viseme_e|mouth_e|vrc\.v_e|fcl_mth_e)$/i,
    oh: /^(o|oh|viseme_o|mouthpucker|mouth_o|vrc\.v_oh|fcl_mth_o)$/i, blink: /^(blink|eyeblink|eyesclosed|fcl_eye_close|eye_close|vrc\.blink|eyeblink_?l(eft)?|eyeblink_?r(ight)?|blink_?l(eft)?|blink_?r(ight)?)$/i,
    happy: /^(joy|happy|smile|mouthsmile|mouthsmile_?l(eft)?|mouthsmile_?r(ight)?|fcl_all_joy)$/i, sad: /^(sorrow|sad|mouthfrown_?l(eft)?|mouthfrown_?r(ight)?|fcl_all_sorrow)$/i,
    surprised: /^(surprised|browinnerup|fcl_all_surprised)$/i, angry: /^(angry|browdown_?l(eft)?|browdown_?r(ight)?|fcl_all_angry)$/i, relaxed: /^(relaxed|fun|fcl_all_fun)$/i };

  // ---------------------------------------------------------------- lecture d'un fichier
  function loaderFor(N, renderer, json, vrm) {
    const used = JSON.stringify([json.extensionsUsed || [], json.extensionsRequired || []]), L = new N.GLTFLoader(), free = [];
    if (/draco/.test(used)) { const d = new N.DRACOLoader().setDecoderPath("/static/vendor/draco/"); L.setDRACOLoader(d); free.push(d); }
    if (/basisu/.test(used) && renderer) { const k = new N.KTX2Loader().setTranscoderPath("/static/vendor/basis/").detectSupport(renderer); L.setKTX2Loader(k); free.push(k); }
    L.setMeshoptDecoder(N.MeshoptDecoder);
    if (vrm) L.register(p => new N.VRMLoaderPlugin(p));
    return { L, done: () => free.forEach(x => x.dispose()) };
  }
  async function readGLB(N, buf, renderer, asVrm) {
    const { json } = window.VRM.parseGLB(buf), isVrm = asVrm && json.extensions && (json.extensions.VRM || json.extensions.VRMC_vrm);
    const go = async (vrm) => { const { L, done } = loaderFor(N, renderer, json, vrm); try { return await L.parseAsync(buf.slice(0), ""); } finally { done(); } };
    if (!isVrm) return go(false);
    // VRM abîmé (os obligatoire absent, matériau inconnu…) : affiché comme un modèle 3D ordinaire plutôt que pas du tout
    try { return await go(true); } catch (e) { console.warn("VRM lu comme un simple GLB :", e); return go(false); }
  }

  // ---------------------------------------------------------------- animations : .vrma, .glb, .fbx (Mixamo), .bvh
  async function parseClip(buf, name) {
    const N = await lib(), T = N.THREE, txt = String.fromCharCode(...new Uint8Array(buf, 0, Math.min(64, buf.byteLength)));
    let root, clip, map = {};
    if (txt.startsWith("glTF")) {
      const g = await readGLB(N, buf, null, false); root = g.scene; clip = g.animations[0];
      const hb = ((g.parser.json.extensions || {}).VRMC_vrm_animation || {}).humanoid;
      if (hb) for (const [k, v] of Object.entries(hb.humanBones || {})) map[k] = await g.parser.getDependency("node", v.node);
    } else if (/^Kaydara FBX|^; ?FBX/.test(txt)) { root = new N.FBXLoader().parse(buf.slice(0), ""); clip = [...root.animations].sort((a, b) => b.duration - a.duration)[0]; }
    else if (/^\s*HIERARCHY/.test(txt)) { const r = new N.BVHLoader().parse(new TextDecoder().decode(buf)); root = new T.Group(); root.add(r.skeleton.bones[0]); clip = r.clip; }
    else throw new Error("format non reconnu. Accepté : .vrma, .fbx (Mixamo), .bvh ou .glb.");
    if (!clip) throw new Error("ce fichier ne contient aucune animation.");
    if (!Object.keys(map).length) map = boneMap(root);
    if (Object.keys(map).length < 6 || !map.hips) throw new Error("squelette humain non reconnu dans cette animation.");
    root.updateMatrixWorld(true);
    const V = () => new T.Vector3(), Qn = () => new T.Quaternion(), l = map.leftUpperArm || map.leftUpperLeg, r = map.rightUpperArm || map.rightUpperLeg;
    const flip = !!(l && r && l.getWorldPosition(V()).x < r.getWorldPosition(V()).x);
    const tr = {}; clip.tracks.forEach(t => { const i = t.name.lastIndexOf("."); tr[t.name.slice(0, i).replace(/^\.bones\[(.*)\]$/, "$1") + t.name.slice(i)] = t; });
    const n = Math.max(2, Math.min(5400, Math.ceil(clip.duration * 30) + 1)), tracks = {}, q = Qn(), at = (f) => Math.min(clip.duration, f / 30);
    for (const [k, node] of Object.entries(map)) {
      const t = tr[(node.name || node.uuid) + ".quaternion"] || tr[node.uuid + ".quaternion"]; if (!t || k === "jaw" || /Eye$/.test(k)) continue;
      const pw = node.parent ? node.parent.getWorldQuaternion(Qn()) : Qn(), bw = node.getWorldQuaternion(Qn()).invert(), it = t.createInterpolant(), out = new Float32Array(n * 4);
      for (let f = 0; f < n; f++) { q.fromArray(it.evaluate(at(f))).premultiply(pw).multiply(bw).normalize(); out.set(flip ? [-q.x, q.y, -q.z, q.w] : [q.x, q.y, q.z, q.w], f * 4); }
      tracks[k] = out;
    }
    if (!Object.keys(tracks).length) throw new Error("aucun mouvement du corps dans cette animation.");
    // déplacement du bassin, en proportion de sa hauteur : il s'adapte à la taille de chaque personnage
    let hips = null; const ht = tr[(map.hips.name || map.hips.uuid) + ".position"], h0 = map.hips.getWorldPosition(V());
    if (ht) {
      const it = ht.createInterpolant(), M = map.hips.parent ? map.hips.parent.matrixWorld : new T.Matrix4(), v = V(), s0 = V();
      s0.fromArray(it.evaluate(0)).applyMatrix4(M); const hy = h0.y > 1e-4 ? h0.y : s0.y;   // un .bvh a souvent le bassin à l'origine au repos
      if (hy > 1e-4) {
        hips = new Float32Array(n * 3);
        for (let f = 0; f < n; f++) { v.fromArray(it.evaluate(at(f))).applyMatrix4(M); hips.set([(v.x - s0.x) / hy * (flip ? -1 : 1), v.y / hy - 1, (v.z - s0.z) / hy * (flip ? -1 : 1)], f * 3); }
        if (hips.some(x => !isFinite(x) || Math.abs(x) > 6)) hips = null;
      }
    }
    return { name: name || clip.name || "animation", dur: Math.max(0.1, clip.duration), n, tracks, hips, bones: Object.keys(tracks).length };
  }

  // ---------------------------------------------------------------- poses et gestes
  // Bras : direction du haut du bras puis de l'avant-bras, pour le côté gauche [vers l'extérieur, vers le haut, vers l'avant]
  const REST = [[0.2, -0.97, 0.04], [0.1, -0.96, 0.24]];
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  function pose(b, t, talk, mood) {   // b : { pose, gesture, phase } → angles du corps et bras
    const s = Math.sin, P = { L: REST, R: REST, curl: 0.28, legs: [0, 0, 0, 0], splay: 0.02, hips: [0, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0], head: [0, 0, 0], y: 0, legsOff: false };
    const g = b.gesture || "", p = b.pose || "debout", w = s(t * 0.55) * 0.5 + s(t * 0.23) * 0.5;
    if (p === "debout" && g !== "danser") {   // debout : le poids passe doucement d'une jambe à l'autre
      P.hips[2] = w * 0.035; P.spine[2] = -w * 0.045; P.head[2] = w * 0.02; P.legs = [-0.02 - Math.max(0, w) * 0.05, -0.02 - Math.max(0, -w) * 0.05, 0.04 + Math.max(0, w) * 0.1, 0.04 + Math.max(0, -w) * 0.1];
      P.L = [mix(REST[0], [0.24, -0.96, 0.1], 0.5 + w / 2), REST[1]]; P.R = [mix(REST[0], [0.24, -0.96, 0.1], 0.5 - w / 2), REST[1]];
    }
    if (p === "marche") {
      const f = b.phase || 0, a = s(f), c = Math.cos(f);
      P.legs = [-a * 0.52, a * 0.52, 0.12 + Math.max(0, c) * 0.95, 0.12 + Math.max(0, -c) * 0.95];
      P.hips = [0.04, a * 0.1, c * 0.03]; P.spine = [0.04, -a * 0.13, 0]; P.head = [0, a * 0.04, 0];
      P.L = [[0.16, -0.95, -a * 0.42], [0.02, -0.9, 0.38 - a * 0.42]]; P.R = [[0.16, -0.95, a * 0.42], [0.02, -0.9, 0.38 + a * 0.42]];
    }
    if (p === "assis" || p === "assis_sol") {
      // sur une chaise : genoux serrés ; par terre : à genoux, assis sur les talons
      P.legs = p === "assis" ? [-1.5, -1.5, 1.48, 1.48] : [-1.42, -1.42, 2.62, 2.62]; P.splay = -0.05; P.spine = [0.04, 0, 0]; P.legsOff = true; P.point = p === "assis_sol" ? 1.1 : 0;
      P.L = P.R = [[0.14, -0.93, 0.32], [-0.12, -0.42, 0.9]]; P.curl = 0.35;
      if (p === "assis_sol") P.L = P.R = [[0.12, -0.95, 0.25], [-0.3, -0.62, 0.7]];
    }
    if (p === "allonge") { P.L = [[0.3, -0.95, 0.05], [-0.35, -0.75, 0.55]]; P.R = [[0.3, -0.95, 0], [0.15, -0.98, 0.05]]; P.legs = [-0.12, 0, 0.22, 0]; P.legsOff = true; }
    if (p === "tenu") { P.L = P.R = [[0.45, 0.85, 0.15], [0.1, 0.97, 0.15]]; P.legs = [-0.35 + s(t * 5) * 0.25, -0.35 - s(t * 5) * 0.25, 0.6, 0.6]; P.legsOff = true; P.spine = [0.08, 0, s(t * 3) * 0.08]; P.curl = 0.6; }
    if (p === "chute" || p === "saut") { P.L = [[0.8, 0.55 + s(t * 14) * 0.12, 0.1], [0.55, 0.8, 0.1]]; P.R = [[0.8, 0.55 - s(t * 14) * 0.12, 0.1], [0.55, 0.8, 0.1]]; P.legs = p === "saut" ? [-0.9, -0.2, 1.3, 0.9] : [-0.5, 0.15, 0.7, 0.5]; P.legsOff = true; P.curl = 0.05; }
    if (p === "dort") { P.legs = [-1.42, -1.42, 2.62, 2.62]; P.splay = -0.05; P.legsOff = true; P.point = 1.1; P.spine = [0.28, 0, 0]; P.head = [0.42, 0, 0.12]; P.L = P.R = [[0.18, -0.93, 0.25], [-0.45, -0.4, 0.8]]; }

    if (g === "saluer") { P.R = [[0.6, -0.22, 0.4], [0.2 + s(t * 8.5) * 0.36, 0.95, 0.18]]; P.curl = 0.06; P.head[2] = 0.1; }
    if (g === "s_etirer") { const k = 0.5 - 0.5 * Math.cos(t * 1.15); P.L = P.R = [mix(REST[0], [0.32, 0.94, -0.08], k), mix(REST[1], [-0.2, 0.97, -0.05], k)]; P.spine = [-0.14 * k, 0, s(t * 0.6) * 0.1 * k]; P.head = [-0.18 * k, 0, 0]; }
    if (g === "danser") {
      const f = t * 7.4, a = s(f / 2), c = s(f), k = Math.abs(a);
      P.legs = [-0.22 - Math.max(0, a) * 0.3, -0.22 - Math.max(0, -a) * 0.3, 0.44 + Math.max(0, a) * 0.55, 0.44 + Math.max(0, -a) * 0.55]; P.splay = 0.09;
      P.hips = [0, s(f / 4) * 0.3, a * 0.12]; P.spine = [0.04, -s(f / 4) * 0.18, -a * 0.15]; P.chest = [0, 0, -a * 0.06]; P.head = [c * 0.05, 0, a * 0.12]; P.y = -0.035 - (1 - k) * 0.02;
      const v = Math.floor(t / 5) % 5;
      if (v === 0) { P.L = [[0.62, -0.25 + a * 0.5, 0.55], [-0.1, 0.7 + a * 0.3, 0.6]]; P.R = [[0.62, -0.25 - a * 0.5, 0.55], [-0.1, 0.7 - a * 0.3, 0.6]]; }
      else if (v === 1) { P.L = [[0.55, 0.75, 0.2], [0.1 + a * 0.45, 0.92, 0.2]]; P.R = [[0.55, 0.75, 0.2], [0.1 - a * 0.45, 0.92, 0.2]]; }
      else if (v === 2) { P.L = [[0.6, -0.3, 0.7], [-0.62, 0.72 + c * 0.1, 0.25]]; P.R = P.L; P.hips[1] = 0; }   // cœur
      else if (v === 3) { P.R = [[0.45, 0.72, 0.4], [0.05, 0.98, 0.15 + c * 0.1]]; P.L = [[0.76, -0.62, -0.1], [-0.7, -0.62, 0.3]]; P.hips[2] = a * 0.2; }   // disco
      else { P.L = P.R = [[0.75, -0.55, 0.15 + a * 0.35], [-0.05, 0.12 + c * 0.2, 0.95]]; }
    }
    if (g === "reflechir") { P.R = [[0.12, -0.78, 0.6], [-0.42, 0.84, 0.34]]; P.L = [[0.1, -0.88, 0.42], [-0.96, 0.02, 0.28]]; P.head = [0.06, -0.06, 0.1]; P.curl = 0.5; }
    if (g === "ordinateur") { const j = s(t * 13) * 0.035; P.L = [[0.16, -0.82, 0.52], [-0.12, 0.02 + j, 1]]; P.R = [[0.16, -0.82, 0.52], [-0.12, 0.02 - j, 1]]; P.spine = [0.1, 0, 0]; P.head = [0.1, s(t * 0.4) * 0.06, 0]; P.curl = 0.42; }
    if (g === "lire") { P.L = P.R = [[0.12, -0.84, 0.5], [-0.22, 0.3, 0.92]]; P.head = [0.32, s(t * 0.5) * 0.08, 0]; P.curl = 0.5; }
    if (g === "arroser") { P.R = [[0.14, -0.4, 0.9], [-0.05, -0.12 + s(t * 1.8) * 0.06, 1]]; P.spine = [0.16, 0, 0]; P.head = [0.22, 0, 0]; P.curl = 0.8; }
    if (g === "ranger") { const k = s(t * 1.6); P.L = [[0.16, 0.2 + k * 0.4, 0.95], [0, 0.4 + k * 0.4, 0.9]]; P.R = [[0.16, 0.2 - k * 0.4, 0.95], [0, 0.4 - k * 0.4, 0.9]]; P.head = [-0.1, k * 0.12, 0]; }
    const FACE = [[0.16, -0.9, 0.42], [-0.4, 0.84, 0.36]];   // la main devant la bouche
    if (g === "rythme") { const f = t * 6.6, a = s(f), k = s(f / 2); P.hips = [0, 0, k * 0.05]; P.spine = [0.02, k * 0.05, -k * 0.05]; P.head = [Math.max(0, a) * 0.13, k * 0.05, k * 0.07]; P.y = -Math.max(0, a) * 0.012; P.legs = [-0.06 - Math.max(0, a) * 0.05, -0.06 - Math.max(0, a) * 0.05, 0.12 + Math.max(0, a) * 0.1, 0.12 + Math.max(0, a) * 0.1]; P.L = P.R = [[0.3, -0.92, 0.18], [0, -0.35 + a * 0.12, 0.9]]; P.curl = 0.45; }
    if (g === "somnole") { const k = s(t * 0.7) * 0.5 + 0.5; P.spine = [0.08, 0, s(t * 0.35) * 0.03]; P.head = [0.3 + k * 0.12, 0.05, 0.1]; }
    if (g === "bailler") { P.R = FACE; P.head = [-0.14, 0, 0.05]; P.chest = [-0.06, 0, 0]; P.curl = 0.2; }
    if (g === "ecouter") { P.R = [[0.5, -0.42, 0.35], [-0.12, 0.98, 0.02]]; P.head = [0.04, -0.12, -0.14]; P.spine = [0.07, 0, 0]; P.curl = 0.2; }
    // émotions et petites scènes
    if (g === "applaudir") { const c = 0.5 + 0.5 * s(t * 15); P.L = P.R = [[0.2, -0.78, 0.58], [-0.2 - c * 0.17, 0.42, 0.88]]; P.head = [0.02, 0, s(t * 3) * 0.07]; P.y = -c * 0.008; P.curl = 0.06; }
    if (g === "rire") { const v = s(t * 17); P.R = FACE; P.L = [[0.14, -0.9, 0.4], [-0.86, -0.08, 0.5]]; P.spine = [0.1 + v * 0.018, 0, 0.03]; P.head = [-0.06 + v * 0.025, 0, 0.1]; P.y = v * 0.004; P.curl = 0.25; }
    if (g === "coeur") { const v = s(t * 4) * 0.03; P.L = P.R = [[0.42, -0.72 + v, 0.55], [-0.74, 0.58, 0.34]]; P.head = [0.02, 0, s(t * 1.8) * 0.1]; P.hips[2] = s(t * 1.8) * 0.05; P.curl = 0.55; }
    if (g === "victoire") { P.R = [[0.5, -0.35, 0.55], [0.02, 0.97, 0.2]]; P.L = [[0.74, -0.62, -0.1], [-0.7, -0.64, 0.3]]; P.hips[2] = 0.07; P.head = [0, 0, 0.13]; P.fR = { Index: 0, Middle: 0, Ring: 1.45, Little: 1.45 }; P.curl = 0.4; }
    if (g === "surprise") { P.L = P.R = FACE; P.spine = [-0.1, 0, 0]; P.head = [-0.08, 0, 0]; P.y = -0.012; P.curl = 0.2; }
    if (g === "timide") { const v = s(t * 1.3); P.L = P.R = [[0.1, -0.96, 0.24], [-0.4, -0.76, 0.5]]; P.head = [0.2, v * 0.12, 0.13]; P.spine = [0.04, v * 0.07, 0]; P.splay = -0.05; P.curl = 0.4; }
    if (g === "pointer") { P.R = [[0.16, -0.14, 0.98], [-0.04, 0.06, 1]]; P.fR = { Index: 0, Middle: 1.4, Ring: 1.4, Little: 1.4 }; P.spine = [0.03, 0.1, 0]; }
    if (g === "reverence") { const k = 0.5 - 0.5 * Math.cos(Math.min(2 * Math.PI, (b.el == null ? t % 3 : b.el) * 2.1)); P.hips = [0.42 * k, 0, 0]; P.spine = [0.22 * k, 0, 0]; P.head = [0.2 * k, 0, 0]; P.legs = [-0.42 * k, -0.42 * k, 0, 0]; P.L = P.R = [[0.1, -0.96, 0.2 + k * 0.1], [-0.34, -0.8, 0.48]]; }
    if (g === "oui") P.head = [0.1 + s(t * 7) * 0.14, 0, 0]; if (g === "non") P.head = [0.04, s(t * 7) * 0.24, 0];
    if (g === "tourner") { P.turn = t * 4.2; P.L = P.R = [[0.86, -0.36, 0.1], [0.92, -0.2, 0.2]]; P.legs = [-0.1, -0.35, 0.15, 0.8]; P.curl = 0.1; }
    if (g === "courage") { const k = Math.abs(s(t * 5)); P.L = P.R = [[0.3, -0.72 - k * 0.12, 0.5], [-0.1, 0.92, 0.38]]; P.y = -k * 0.02; P.legs = [-0.08 - k * 0.1, -0.08 - k * 0.1, 0.16 + k * 0.2, 0.16 + k * 0.2]; P.curl = 1.5; P.head = [-0.03, 0, 0]; }
    if (g === "hanches") { P.L = P.R = [[0.78, -0.6, -0.12], [-0.72, -0.62, 0.3]]; P.curl = 0.5; P.head[2] += 0.06; }
    if (g === "cheveux") { P.R = [[0.5, -0.1, 0.6], [-0.18, 0.96, -0.12]]; P.head = [0.04, 0.12, 0.12]; }
    if (g === "mains_dos") { P.L = P.R = [[0.26, -0.92, -0.3], [-0.72, -0.6, -0.36]]; P.curl = 0.4; P.chest = [-0.05, 0, 0]; P.head[2] -= 0.05; }
    // en parlant : les mains accompagnent
    if (talk > 0.02 && !g && (p === "debout" || p === "assis")) {
      const k = Math.min(1, talk * 3), a = s(t * 2.3) * 0.5 + s(t * 3.7) * 0.5, c = s(t * 1.9 + 1) * 0.5 + s(t * 3.1) * 0.5;
      P.L = [mix(P.L[0], [0.26, -0.88, 0.36], k), mix(P.L[1], [0.12 + a * 0.3, 0.18 + a * 0.3, 0.92], k)]; P.R = [mix(P.R[0], [0.26, -0.88, 0.36], k), mix(P.R[1], [0.12 + c * 0.3, 0.12 + c * 0.35, 0.92], k * 0.8)]; P.curl = 0.18;
    }
    if (mood === "triste") { P.spine[0] += 0.09; P.head[0] += 0.14; }
    if (mood === "joie") P.y -= Math.abs(s(t * 5)) * 0.006;
    return P;
  }
  const FIDGETS = ["hanches", "cheveux", "mains_dos", "s_etirer", "reflechir"], SLEEPY = ["bailler", "s_etirer", "mains_dos", "bailler"];
  const isLate = () => { const h = new Date().getHours(); return h >= 23 || h < 6; };

  // ================================================================ une vue
  function View(canvas, buf, opts) {
    const st = { alive: true, raf: 0, last: performance.now(), frames: 0, warned: false, R: null }, orb = { yaw: 0, pitch: 0, zoom: 1, pan: 0, t: 0 }, off = [];
    const on = (ev, fn, o) => { canvas.addEventListener(ev, fn, o); off.push(() => canvas.removeEventListener(ev, fn, o)); };
    if (opts.orbit !== false) {
      let d = null; canvas.style.touchAction = "none";
      on("contextmenu", e => e.preventDefault());
      on("pointerdown", e => { d = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey }; canvas._dragMoved = false; try { canvas.setPointerCapture(e.pointerId); } catch (_) {} });
      on("pointermove", e => { if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY; if (dx || dy) canvas._dragMoved = true;
        if (d.pan) orb.pan = Math.max(-1.2, Math.min(1.2, orb.pan + dy * 0.004)); else { orb.yaw -= dx * 0.01; orb.pitch = Math.max(-0.12, Math.min(0.9, orb.pitch + dy * 0.006)); } orb.t = performance.now(); });
      const up = () => { d = null; }; on("pointerup", up); on("pointercancel", up);
      on("wheel", e => { e.preventDefault(); orb.zoom = Math.max(0.35, Math.min(4, orb.zoom * Math.exp(-e.deltaY * 0.0012))); orb.t = performance.now(); }, { passive: false });
      on("dblclick", () => { orb.yaw = orb.pitch = orb.pan = 0; orb.zoom = 1; });
    }
    const ready = lib().then(N => build(N));
    async function build(N) {
      const T = N.THREE; if (!st.alive) return {};
      let R;
      try { R = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" }); }
      catch (_) { throw new Error("La carte graphique n'est pas disponible pour la 3D (WebGL). Active l'accélération matérielle du navigateur."); }
      st.R = R; R.setClearColor(0, 0); R.toneMapping = T.NeutralToneMapping; R.shadowMap.type = T.PCFSoftShadowMap;
      on("webglcontextlost", e => { e.preventDefault(); st.lost = true; }); on("webglcontextrestored", () => { st.lost = false; });
      const scene = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, 0.01, 100), holder = new T.Group(), pivot = new T.Group(); holder.add(pivot); scene.add(holder);
      const pm = new T.PMREMGenerator(R), env = pm.fromScene(new N.RoomEnvironment(), 0.04).texture; pm.dispose(); scene.environment = env; scene.environmentIntensity = 0.45;
      const sun = new T.DirectionalLight(0xffffff, 2.6), sky = new T.HemisphereLight(0xffffff, 0x9a90a8, 0.9), rim = new T.DirectionalLight(0xffffff, 0.8), lamp = new T.PointLight(0xffffff, 0, 0, 2);
      scene.add(sun, sun.target, sky, rim, rim.target, lamp);

      const gltf = await readGLB(N, buf, R, true); if (!st.alive) { R.dispose(); return {}; }
      const vrm = gltf.userData.vrm || null, model = vrm ? vrm.scene : gltf.scene, J = gltf.parser.json;
      if (vrm) { try { N.VRMUtils.removeUnnecessaryVertices(model); N.VRMUtils.combineSkeletons(model); } catch (_) {} }
      model.updateMatrixWorld(true);
      // ---- squelette commun
      let hum = vrm && vrm.humanoid;
      const raw = boneMap(model), jaw = raw.jaw || null, jaw0 = jaw && jaw.quaternion.clone(); delete raw.jaw;
      if (!hum && raw.hips && raw.head) { hum = new N.VRMHumanoid(Object.fromEntries(Object.entries(raw).map(([k, node]) => [k, { node }]))); model.add(hum.normalizedHumanBonesRoot); }
      const nb = (k) => hum && hum.getNormalizedBoneNode(k), wp = (o) => o.getWorldPosition(new T.Vector3());
      model.updateMatrixWorld(true);
      const la = nb("leftUpperArm") || nb("leftUpperLeg"), ra = nb("rightUpperArm") || nb("rightUpperLeg"), flip = !!(la && ra && wp(la).x < wp(ra).x), fx = flip ? -1 : 1;
      const box = new T.Box3().setFromObject(model, true); if (box.isEmpty()) box.set(new T.Vector3(-0.5, 0, -0.5), new T.Vector3(0.5, 1, 0.5));
      const size = box.getSize(new T.Vector3()), headN = nb("head"), hipsN = nb("hips");
      // GLB à l'échelle inconnue (centimètres, géants…) : ramené à une taille humaine
      const k0 = vrm ? 1 : (headN ? 1.45 / Math.max(1e-6, wp(headN).y - box.min.y) : 1.6 / Math.max(size.x, size.y, size.z, 1e-6));
      pivot.scale.setScalar(k0); pivot.rotation.y = flip ? Math.PI : 0; pivot.position.y = -box.min.y * k0;
      if (!headN) { pivot.position.x = -(box.min.x + box.max.x) / 2 * k0; pivot.position.z = -(box.min.z + box.max.z) / 2 * k0; }
      pivot.add(model); scene.updateMatrixWorld(true);
      const H = size.y * k0, headY = headN ? wp(headN).y : H, headX = headN ? wp(headN).x : 0, sc = headN ? Math.max(0.2, headY / 1.45) : H / 1.6, hipsY = hipsN ? wp(hipsN).y : 0.9 * sc, hips0 = hipsN && hipsN.position.clone();
      const mats = new Set(), bodyMeshes = [];
      model.traverse(o => { if (!o.isMesh) return; o.frustumCulled = false; o.castShadow = o.receiveShadow = true; bodyMeshes.push(o); [].concat(o.material).forEach(m => mats.add(m)); });
      const toon = [...mats].filter(m => m.isMToonMaterial).map(m => ({ m, t: m.shadingToonyFactor, s: m.shadingShiftFactor }));
      const aniso = Math.min(8, R.capabilities.getMaxAnisotropy());
      mats.forEach(m => { if (m.isMToonMaterial || m.isMeshBasicMaterial) m.toneMapped = false; ["map", "normalMap", "shadeMultiplyTexture"].forEach(k => { if (m[k]) m[k].anisotropy = aniso; }); });
      // ---- expressions
      const ex = vrm && vrm.expressionManager, morphs = {}, has = {};
      if (ex) ["aa", "ih", "ou", "ee", "oh", "blink", "blinkLeft", "blinkRight", "happy", "sad", "angry", "surprised", "relaxed"].forEach(k => { const e = ex.getExpression(k); if (e && (e.binds || e._binds || []).length) has[k] = 1; });
      if (!ex || !has.aa) bodyMeshes.forEach(o => Object.entries(o.morphTargetDictionary || {}).forEach(([n, i]) => { for (const k in MORPH) if (!has[k] && MORPH[k].test(n)) (morphs[k] = morphs[k] || []).push([o, i]); }));
      // ---- directions de repos des bras (T-pose ou A-pose : la même pose donne le même résultat)
      const canon = (v) => new T.Vector3(v.x * fx, v.y, v.z * fx).normalize(), arm = {};
      ["left", "right"].forEach(s => { const lo = nb(s + "LowerArm"), ha = nb(s + "Hand"); if (lo) arm[s] = { u: canon(lo.position), l: ha ? canon(ha.position) : canon(lo.position) }; });
      const fingers = []; if (hum) ["left", "right"].forEach(s => ["Index", "Middle", "Ring", "Little"].forEach((f, i) => ["Proximal", "Intermediate", "Distal"].forEach(p => { const k = s + f + p; if (nb(k)) fingers.push([k, s === "left" ? -1 : 1, 0.8 + i * 0.14, s, f]); })));
      const BONES = hum ? Object.keys(hum.humanBones).filter(k => nb(k)) : [], cur = {}, from = {}; BONES.forEach(k => { cur[k] = new T.Quaternion(); from[k] = new T.Quaternion(); });
      const hipCur = new T.Vector3(), hipFrom = new T.Vector3(), eul = new T.Euler(), q1 = new T.Quaternion(), q2 = new T.Quaternion(), v1 = new T.Vector3(), v2 = new T.Vector3();
      const mixer = gltf.animations.length ? new T.AnimationMixer(model) : null;
      let idle = null;
      if (mixer) { const A = gltf.animations, pick = A.find(a => /idle|breath|stand|repos|wait/i.test(a.name)) || A.find(a => !/walk|run|jump|attack|die|death|hit|punch|kick|t.?pose/i.test(a.name)) || A[0]; idle = mixer.clipAction(pick); idle.play(); }

      // ombre douce sous les pieds
      const sh = document.createElement("canvas"); sh.width = sh.height = 128; const sx = sh.getContext("2d"), gr = sx.createRadialGradient(64, 64, 6, 64, 64, 62); gr.addColorStop(0, "rgba(0,0,0,.55)"); gr.addColorStop(1, "rgba(0,0,0,0)"); sx.fillStyle = gr; sx.fillRect(0, 0, 128, 128);
      const blob = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: new T.CanvasTexture(sh), transparent: true, depthWrite: false, toneMapped: false })); blob.scale.set(0.8 * sc, 1, 0.6 * sc); scene.add(blob);

      const room = Room(N, scene, R), decor = Decor(N, scene);
      const shot = { h: 0, y: null };   // cadrage en cours, adouci
      let turn = 0, spin = 0, talkEnv = 0, lastClip = null, fade = 1, first = true, fidget = "", fidgetEnd = 0, fidgetNext = performance.now() + 14000; const moodW = {}, lastPos = new T.Vector3();
      const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
      const setE = (a) => q1.setFromEuler(eul.set(a[0], a[1], a[2], "YXZ"));

      function animateBody(a, dt, b, clipOn) {
        const now = performance.now(), t = now / 1000, V = a.visemes, tk = Math.max(V.aa || 0, V.oh || 0, V.ee || 0, V.ou || 0, V.ih || 0);
        talkEnv = damp(talkEnv, a.speaking ? Math.max(tk, 0.12) : 0, 4, dt);
        // petits gestes spontanés quand il ne se passe rien
        const free = b.idle && !b.gesture && (b.pose || "debout") === "debout" && talkEnv < 0.03;
        if (!free) { fidget = ""; fidgetNext = Math.max(fidgetNext, now + 9000); } else if (fidget && now > fidgetEnd) { fidget = ""; fidgetNext = now + 14000 + Math.random() * 22000; }
        else if (!fidget && now > fidgetNext) { { const F = isLate() ? SLEEPY : FIDGETS; fidget = F[Math.floor(Math.random() * F.length)]; } fidgetEnd = now + 3800 + Math.random() * 3500; }
        if (fidget === "bailler") a.yawn = Math.sin(Math.min(1, (fidgetEnd - now) / 3000) * Math.PI);
        const P = pose(fidget ? { ...b, gesture: fidget } : b, t, talkEnv, a.mood), tgt = {};
        const put = (k, q) => { tgt[k] = q.clone(); };
        const br = Math.sin(a.breath);
        put("hips", setE(P.hips)); put("spine", setE([P.spine[0] + br * 0.008, P.spine[1], P.spine[2]])); put("chest", setE([P.chest[0] - br * 0.022, P.chest[1], P.chest[2]]));
        const nod = Math.sin(t * 4.7) * 0.07 * talkEnv, sway = Math.sin(t * 1.9) * 0.1 * talkEnv, nk = nb("neck") ? 0.4 : 0;
        const hd = [a.pitch + P.head[0] + nod, a.yaw + P.head[1] + sway, a.tilt + P.head[2]];
        if (nk) put("neck", setE(hd.map(v => v * nk))); put("head", setE(hd.map(v => v * (1 - nk))));
        ["left", "right"].forEach((s, i) => {
          const m = i ? -1 : 1, A = arm[s], D = i ? P.R : P.L;
          if (A) {
            v1.set(D[0][0] * m, D[0][1], D[0][2]).normalize(); const qU = new T.Quaternion().setFromUnitVectors(A.u, v1);
            v2.set(D[1][0] * m, D[1][1], D[1][2]).normalize().applyQuaternion(q2.copy(qU).invert());
            put(s + "UpperArm", qU); put(s + "LowerArm", q1.setFromUnitVectors(A.l, v2));
            put(s + "Shoulder", setE([0, 0, m * (Math.max(0, D[0][1]) * 0.28 + br * 0.012)]));
          }
          const comp = P.legsOff ? 0 : -P.hips[2];   // les pieds restent plantés quand le bassin bouge
          put(s + "UpperLeg", setE([P.legs[i], 0, m * P.splay + comp])); put(s + "LowerLeg", setE([P.legs[i + 2], 0, 0])); put(s + "Foot", setE([P.legsOff ? P.point || 0 : -(P.legs[i] + P.legs[i + 2]) * 0.75, 0, 0]));
        });
        fingers.forEach(([k, m, w, sd, f]) => { const o = sd === "right" && P.fR ? P.fR[f] : null; put(k, setE([0, 0, m * (o != null ? o : P.curl * w)])); }); turn = P.turn || 0;
        const fast = b.pose === "marche" || /danser|ordinateur|saluer|applaudir|rire|oui|non|courage/.test(b.gesture || "") ? 18 : 7, k = first ? 1 : 1 - Math.exp(-fast * dt), kh = first ? 1 : 1 - Math.exp(-14 * dt); first = false;
        // animation importée : fondu depuis la pose du moment, puis suivi exact
        const CL = clipOn ? window.VRM.clip : null;
        if (CL !== lastClip) { lastClip = CL; fade = 0; BONES.forEach(n => from[n].copy(cur[n])); hipFrom.copy(hipCur); }
        let F = null;
        if (CL) { fade = Math.min(1, fade + dt / 0.35); const c = CL.clip, el = t - CL.t0; if (!CL.loop && el > c.dur) window.VRM.clip = null; const f = Math.min(c.n - 1.001, (CL.loop ? Math.max(0, el) % c.dur : Math.min(Math.max(0, el), c.dur)) * 30), i = Math.floor(f); F = { c, i, u: f - i, w: fade * fade * (3 - 2 * fade) }; }
        BONES.forEach(n => {
          const q = cur[n], tr = F && F.c.tracks[n];
          if (tr) { q1.fromArray(tr, F.i * 4); q2.fromArray(tr, F.i * 4 + 4); q.copy(from[n]).slerp(q1.slerp(q2, F.u), F.w); }
          else if (F && F.c.bones > 8 && !/Eye|Index|Middle|Ring|Little|Thumb|head|neck/.test(n)) q.slerp(q1.identity(), k);
          else q.slerp(tgt[n] || q1.identity(), n === "head" || n === "neck" ? kh : k);
          nb(n).quaternion.set(q.x * fx, q.y, q.z * fx, q.w);
        });
        if (hipsN) {
          if (F && F.c.hips) { const h = F.c.hips, g = (j) => h[F.i * 3 + j] + (h[F.i * 3 + 3 + j] - h[F.i * 3 + j]) * F.u; v1.set(g(0), g(1), g(2)); v1.x = Math.max(-0.5, Math.min(0.5, v1.x)); v1.z = Math.max(-0.5, Math.min(0.5, v1.z)); hipCur.copy(hipFrom).lerp(v1.multiplyScalar(hipsY / k0), F.w); }
          else hipCur.lerp(v1.set(0, P.y * sc / k0, 0), k);
          hipsN.position.set(hips0.x + hipCur.x * fx, hips0.y + hipCur.y, hips0.z + hipCur.z * fx);
        }
        // yeux
        if (vrm && vrm.lookAt) { vrm.lookAt.target = null; vrm.lookAt.yaw = a.gx * 24; vrm.lookAt.pitch = a.gy * 14; }
        else ["leftEye", "rightEye"].forEach(n => { const e = nb(n); if (e) { setE([a.gy * 0.14, a.gx * 0.24, 0]); e.quaternion.set(q1.x * fx, q1.y, q1.z * fx, q1.w); } });
      }
      function face(a, dt) {
        const V = a.visemes, w = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 }; if (a.speaking) for (const k in w) w[k] = Math.min(1, V[k] || 0);
        const talking = Math.max(...Object.values(w)), calm = 1 - Math.min(1, talking * 1.6) * 0.6, m = a.mood, M = {}, rx = has.relaxed || morphs.relaxed;
        if (m === "sourire") M[rx ? "relaxed" : "happy"] = rx ? 0.6 : 0.25;
        if (m === "joie") { if (rx) { M.relaxed = 0.55; M.happy = 0.3; } else M.happy = 0.5; }
        if (m === "triste") M.sad = 0.7; if (m === "surprise") M.surprised = 0.6; if (m === "serieux") M.angry = 0.25; if (m === "reflexion" || m === "blase") M.relaxed = 0.25;
        ["happy", "sad", "angry", "surprised", "relaxed"].forEach(k => { moodW[k] = damp(moodW[k] || 0, M[k] || 0, 6, dt); w[k] = moodW[k] * calm; });
        if (a.yawn > 0.05) { w.aa = Math.max(w.aa, a.yawn * 0.8); a.blink = Math.max(a.blink, a.yawn); }
        w.blink = a.blink * (1 - (w.happy || 0) * 0.6);
        if (ex) { for (const k in w) if (k !== "blink" || has.blink) ex.setValue(k, w[k]); if (!has.blink) { ex.setValue("blinkLeft", w.blink); ex.setValue("blinkRight", w.blink); } }
        const sum = new Map(); for (const k in w) (morphs[k] || []).forEach(([o, i]) => { const id = o.id + ":" + i, v = Math.min(1, (sum.get(id) || 0) + w[k]); sum.set(id, v); o.morphTargetInfluences[i] = v; });
        // pas de forme de bouche : la mâchoire s'ouvre si elle existe
        if (jaw && !has.aa && !morphs.aa) jaw.quaternion.copy(jaw0).multiply(q1.setFromEuler(eul.set(talking * 0.3, 0, 0)));
      }

      function draw(a, light) {
        const rs = opts.room && opts.room(), q = rs && rs.quality, tune = (opts.tune && opts.tune()) || {}, dt = a.dt;
        let dpr = q === "uhd" ? Math.max(2, Math.min(3, (devicePixelRatio || 1) * 1.5)) : q === "standard" ? 1 : Math.min(2, devicePixelRatio || 1);
        const cw = canvas.clientWidth, chh = canvas.clientHeight, lim = q === "uhd" ? 3840 * 2160 : 2560 * 1440; if (cw * chh * dpr * dpr > lim) dpr = Math.sqrt(lim / (cw * chh));
        const w = Math.max(1, Math.round(cw * dpr)), h = Math.max(1, Math.round(chh * dpr)); if (canvas.width !== w || canvas.height !== h) R.setSize(w, h, false);
        const tr = (tune.track == null ? 1 : +tune.track) * (rs ? rs.track ?? 0.4 : 1), lg = tune.lip == null ? 1 : +tune.lip;
        a = { ...a, yaw: a.yaw * tr, pitch: a.pitch * tr, gx: a.gx * tr, gy: a.gy * tr, visemes: Object.fromEntries(Object.entries(a.visemes).map(([k, v]) => [k, Math.min(1, v * lg)])) };
        const bd = rs || (opts.body && opts.body()) || { idle: true }, CL = window.VRM.clip, clipOn = !!(CL && CL.clip && hum), fileAnim = !!idle && opts.playAnim() && !clipOn && !rs && !(bd.gesture || (bd.pose && bd.pose !== "debout"));
        if ((rs && rs.sleep) || bd.pose === "dort") a.blink = 1; if (bd.gesture === "somnole") a.blink = Math.max(a.blink, 0.9);
        // ---- place dans la pièce
        const p = bd.pose, sol = p === "assis_sol" || p === "dort"; holder.rotation.set(0, tune.flip ? Math.PI : 0, 0); holder.position.set(0, 0, 0);
        if (rs) {
          let y = (rs.y || 0) * sc; if (p === "assis") y = (rs.seat || 0.46) * sc + 0.075 * sc - hipsY; if (p === "allonge") y = (rs.seat || 0.55) * sc + 0.1 * sc; if (sol) y = 0.2 * sc - hipsY;
          holder.position.set((rs.x || 0) * sc, y + (rs.bob || 0) * sc, (rs.z || 0) * sc);
          holder.rotation.set(p === "allonge" ? -Math.PI / 2 : 0, (rs.yaw || 0) + (tune.flip ? Math.PI : 0), 0, "YXZ");
        } else if (p) { holder.rotation.y += bd.yaw || 0; if (sol) holder.position.y = 0.2 * sc - hipsY; if (bd.bob) holder.position.y += bd.bob * sc; }
        if (fileAnim) { if (hum) hum.autoUpdateHumanBones = false; mixer.update(dt); } else if (hum) { hum.autoUpdateHumanBones = true; animateBody(a, dt, bd, clipOn); }
        face(a, dt);
        // déplacement brusque (changement de lieu) : les cheveux ne s'envolent pas
        const jump = lastPos.distanceTo(holder.position) > 0.5 * sc || !st.frames; lastPos.copy(holder.position);
        if (vrm) { vrm.update(opts.physics === false ? 0 : dt); if (jump && vrm.springBoneManager) { scene.updateMatrixWorld(true); vrm.springBoneManager.reset(); } } else if (hum && !fileAnim) hum.update();
        // tour sur soi-même : la rotation finit toujours face à toi
        if (turn) spin = turn; else if (spin) { spin %= Math.PI * 2; spin += (Math.PI * 2 - spin) * (1 - Math.exp(-6 * dt)); if (Math.PI * 2 - spin < 0.01) spin = 0; } if (spin && hum) model.rotation.y = spin; else model.rotation.y = 0;
        // ---- lumière
        const lc = rs && rs.light ? rs.light : light.color, tn = opts.toon();
        if (tn !== st.toon) { st.toon = tn; toon.forEach(o => { o.m.shadingToonyFactor = tn ? o.t : 0; o.m.shadingShiftFactor = tn ? o.s : 0; }); }
        sun.color.setRGB(lc[0], lc[1], lc[2]); rim.color.setRGB(light.rim[0], light.rim[1], light.rim[2]);
        // ---- caméra
        // cadrage automatique : le corps entier dans une fenêtre haute, le visage dans une petite, le buste sinon
        let fr = opts.frame() || "buste"; if (fr === "auto") fr = chh >= 430 && w / h < 0.95 ? "corps" : chh < 170 ? "visage" : "buste"; const tz = Math.max(0.3, +(tune.zoom || 1)); let eye, at, fov = 0.52, near, far;
        if (orb.t && performance.now() - orb.t > 7000) { const k = Math.min(1, dt * 1.5); orb.yaw += (Math.round(orb.yaw / (2 * Math.PI)) * 2 * Math.PI - orb.yaw) * k; orb.pitch -= orb.pitch * k; orb.pan -= orb.pan * k; }
        if (rs) {
          const c = rs.cam || {}, D = (c.dist || 5.2) * sc * Math.max(1, 0.92 / (w / h)) / (tz * orb.zoom * (c.zoom || 1)), an = (c.yaw ?? 0.5) + orb.yaw, pc = Math.max(0.05, Math.min(1.2, (c.pitch ?? 0.32) + orb.pitch * 0.7));
          at = [holder.position.x * 0.6, (c.y || 0.9) * sc, -0.25 * sc + holder.position.z * 0.45];
          eye = [at[0] + Math.sin(an) * Math.cos(pc) * D, at[1] + Math.sin(pc) * D, at[2] + Math.cos(an) * Math.cos(pc) * D]; fov = 0.9; near = 0.05 * sc; far = 60 * sc;
        } else {
          const asp = w / h; let half = Math.max((fr === "visage" ? 0.18 : 0.39) * sc, (fr === "visage" ? 0.13 : 0.27) * sc / asp); at = [headX, headY + (fr === "visage" ? 0.06 : -0.06) * sc, 0];
          // il se baisse, s'assoit ou lève les bras : la caméra suit
          if (headN && fr !== "corps") at[1] += headN.getWorldPosition(v1).y - headY;
          if (fr === "corps") { half = Math.max(0.5 * H * 1.06, 0.36 * sc / asp); at = [headX, H * 0.5, 0];
            if (opts.orbit !== false) { let top = H; ["leftHand", "rightHand"].forEach(k => { const o = nb(k); if (o) top = Math.max(top, o.getWorldPosition(v1).y + 0.16 * sc); }); half *= top / H; at[1] = top * 0.5; } }
          if (!headN) { half = Math.max(size.y, size.x / asp, size.z / asp) * k0 * 0.56; at = [0, H / 2, 0]; }
          if (opts.orbit !== false) { const k = shot.h ? 1 - Math.exp(-5 * dt) : 1; shot.h = (shot.h || half) + (half - (shot.h || half)) * k; shot.y = shot.y == null ? at[1] : shot.y + (at[1] - shot.y) * k; half = shot.h; at[1] = shot.y; }
          half /= tz * orb.zoom; at[1] += (+(tune.y || 0)) * 0.3 * sc + orb.pan * 0.45 * sc;
          const D = half / Math.tan(fov / 2), cp = Math.cos(orb.pitch); eye = [at[0] + Math.sin(orb.yaw) * cp * D, at[1] + 0.03 * sc + Math.sin(orb.pitch) * D, at[2] + Math.cos(orb.yaw) * cp * D]; near = Math.max(0.01, D * 0.02); far = D * 20 + 50;
        }
        if (clipOn && hipsN && !rs) { const d = hipCur.x * k0; at[0] += d; eye[0] += d; }   // une danse qui se déplace reste dans le cadre
        cam.fov = fov * 180 / Math.PI; cam.aspect = w / h; cam.near = near; cam.far = far; cam.position.set(...eye); cam.lookAt(...at); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
        const ox = holder.position.x, oz = holder.position.z;
        rim.position.set(ox - 1.5 * sc, 2.2 * sc, oz - 2.5 * sc); rim.target.position.set(ox, sc, oz);
        blob.position.set(ox + (clipOn ? hipCur.x * k0 : 0), 0.006 * sc, oz + (clipOn ? hipCur.z * k0 : 0)); blob.visible = !!headN && p !== "allonge" && (rs ? true : fr === "corps" && !/tenu|chute|saut/.test(p || "")); blob.material.opacity = rs ? 0.5 : 0.7;
        const shadows = !!rs && q !== "standard"; if (R.shadowMap.enabled !== shadows) { R.shadowMap.enabled = shadows; scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => { m.needsUpdate = true; }); }); }
        room.update(rs, sc, { sun, sky, lamp, cam, accent: light.rim });
        const kind = rs ? "" : (opts.backdrop && opts.backdrop()) || "", BD = decor.update(kind, sc, { cam, w, h, yaw: orb.yaw, accent: light.rim, headY, full: fr === "corps" });
        if (rs) picks(); else {
          canvas._roomPick = canvas._roomRay = canvas._roomPickY = null;
          sun.position.set(0.35 * sc + at[0], 0.6 * sc + at[1], 1.6 * sc); sun.target.position.set(...at); sun.castShadow = false; sun.intensity = 2.55; sky.intensity = 0.5; sky.color.set(0xffffff);
          if (BD) { sun.color.multiply(sky.color.setRGB(...BD.key)); sun.intensity = 2.55 * BD.power; sky.color.setRGB(...BD.amb); sky.intensity = 0.62; rim.color.setRGB(...BD.rim); rim.intensity = 1.5; } else rim.intensity = 0.8; lamp.intensity = 0; scene.environmentIntensity = 0.45;
        }
        R.render(scene, cam);
      }
      const ray = new T.Raycaster(), nd = new T.Vector2();
      function picks() {   // souris → rayon et point du sol, en mètres de la pièce
        canvas._roomRay = (x, y) => { const r = canvas.getBoundingClientRect(); nd.set((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2); ray.setFromCamera(nd, cam); return { o: ray.ray.origin.clone().divideScalar(sc).toArray(), d: ray.ray.direction.toArray() }; };
        canvas._roomPickY = (x, y, h) => { const r = canvas._roomRay(x, y); if (Math.abs(r.d[1]) < 1e-6) return null; const t = (h - r.o[1]) / r.d[1]; return t < 0 ? null : { x: r.o[0] + r.d[0] * t, z: r.o[2] + r.d[2] * t }; };
        canvas._roomPick = (x, y) => canvas._roomPickY(x, y, 0);
      }
      st.free = () => { try { mixer && mixer.stopAllAction(); N.VRMUtils.deepDispose(scene); env.dispose(); room.dispose(); decor.dispose(); } catch (_) {} };
      st.debug = { sc, flip, H, headY, hipsY };

      function loop(now) {
        if (!st.alive) return; st.raf = requestAnimationFrame(loop);
        if (st.lost || document.hidden || !canvas.isConnected || !canvas.offsetWidth) return;
        const lim = window.NoctysFPS ? window.NoctysFPS.now() : 0;   // images par seconde réglables (page Compagnon), moins au repos
        if ((lim > 0 && now - st.last < 1000 / lim - 2) || (lim < 0 && now - st.last < 2000)) return;
        const dt = Math.min(lim > 0 && lim < 20 ? 0.12 : 0.05, Math.max(0.001, (now - st.last) / 1000)); st.last = now;
        try {
          const a = opts.anim(dt, canvas); a.dt = dt; draw(a, opts.light()); st.frames++;
          if (opts.onSnapshot && !st.snapped && st.frames > 40 && !(opts.room && opts.room())) { st.snapped = true; const c = document.createElement("canvas"); c.width = c.height = 256; const z = Math.min(canvas.width, canvas.height); c.getContext("2d").drawImage(canvas, (canvas.width - z) / 2, 0, z, z, 0, 0, 256, 256); opts.onSnapshot(c.toDataURL("image/webp", 0.9)); }
        } catch (e) { if (!st.warned) { st.warned = true; console.error("moteur 3D", e); } }
      }
      st.raf = requestAnimationFrame(loop);
      const ext = J.extensions || {}, meta = (ext.VRM && ext.VRM.meta) || (ext.VRMC_vrm && ext.VRMC_vrm.meta) || {};
      return { title: meta.title || meta.name || "", author: meta.author || (meta.authors || []).join(", "), version: ext.VRMC_vrm ? "VRM 1.0" : ext.VRM ? "VRM 0.x" : "glTF / GLB", license: meta.licenseName || meta.licenseUrl || meta.commercialUsageName || "",
        bones: BONES, expr: [...new Set([...Object.keys(has), ...Object.keys(morphs)])], anim: idle ? idle.getClip().name || "animation" : "", anims: gltf.animations.length };
    }
    return { ready, debug: () => st.debug, frames: () => st.frames, tooMany: () => false,
      stop() { st.alive = false; cancelAnimationFrame(st.raf); off.forEach(f => f()); if (st.free) st.free(); if (st.R) { st.R.dispose(); st.R.forceContextLoss(); } } };
  }

  // ================================================================ décors animés derrière le personnage
  // Un seul shader plein écran (le ciel, l'horizon et le sol suivent la caméra) et des particules en 3D autour de lui.
  // Chaque décor éclaire aussi le personnage : il a l'air d'y être.
  const DECORS = {   // n° dans le shader, lumière, ambiance, contour, force, particules
    studio: [0, [1, 1, 1], [1, 1, 1.02], [1, 1, 1], 1, ""], nuit: [1, [0.78, 0.84, 1], [0.6, 0.68, 1], [0.6, 0.75, 1], 0.86, "lucioles"], aube: [2, [1, 0.9, 0.8], [1, 0.86, 0.86], [1, 0.72, 0.5], 1, "poussiere"],
    ocean: [3, [1, 0.88, 0.78], [0.86, 0.84, 1], [1, 0.62, 0.36], 0.97, "poussiere"], foret: [4, [0.98, 1, 0.9], [0.82, 1, 0.82], [0.85, 1, 0.6], 0.94, "poussiere"], neon: [5, [0.95, 0.88, 1], [0.85, 0.72, 1], [1, 0.25, 0.85], 0.9, "pluie"],
    sakura: [6, [1, 0.96, 0.97], [1, 0.9, 0.95], [1, 0.75, 0.86], 1, "petales"], espace: [7, [0.88, 0.88, 1], [0.72, 0.66, 1], [0.5, 0.6, 1], 0.9, "poussiere"], neige: [8, [0.96, 0.98, 1], [0.9, 0.95, 1], [0.9, 0.96, 1], 1, "neige"], pluie: [9, [0.88, 0.93, 1], [0.8, 0.87, 0.98], [0.75, 0.86, 1], 0.9, "pluie"] };
  const SKY = `precision highp float; varying vec2 v; uniform float T, A, H, Y; uniform int K; uniform vec3 C;
    float h1(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h1(i), h1(i+vec2(1,0)), f.x), mix(h1(i+vec2(0,1)), h1(i+vec2(1,1)), f.x), f.y); }
    float fb(vec2 p){ float a = .5, r = 0.; for (int i = 0; i < 5; i++) { r += a * n2(p); p = p * 2.03 + 17.; a *= .5; } return r; }
    float stars(vec2 q, float s){ vec2 g = floor(q*s), f = fract(q*s) - .5; float r = h1(g); if (r < .86) return 0.; vec2 o = vec2(h1(g+3.), h1(g+7.)) - .5; float d = length(f - o*.7); return smoothstep(.09*h1(g+1.)+.02, 0., d) * (.55 + .45*sin(T*(1.+r*3.) + r*40.)); }
    float ridge(float x, float s, float a){ return a * (n2(vec2(x*s, 3.)) * .7 + n2(vec2(x*s*2.7, 9.)) * .3); }
    vec3 city(vec2 q){ vec3 c = mix(vec3(.30,.07,.36), vec3(.035,.02,.10), smoothstep(0., 1.1, q.y)); c += vec3(.35,.05,.3) * exp(-q.y*3.5);
      for (int L = 0; L < 3; L++) { float l = float(L), s = 3.2 - l*.75, x = q.x*s + l*7.3; float b = floor(x), ht = (.34 + .62*h1(vec2(b, l))) * (1.05 - l*.22), e = fract(x);
        if (q.y < ht && e > .05) { vec3 w = vec3(.05,.035,.11) * (1. - l*.22); vec2 g = vec2(e*7., q.y*30.), gi = floor(g), gf = fract(g); float on = step(.62, h1(gi + b*13. + l*31.)); vec3 k = h1(gi + b) > .5 ? vec3(1.,.72,.4) : h1(gi*2. + b) > .5 ? vec3(.3,.85,1.) : vec3(1.,.35,.8);
          w += k * on * step(.2, gf.x) * step(gf.x, .8) * step(.25, gf.y) * step(gf.y, .8) * (.5 - l*.12); if (h1(vec2(b, l + 5.)) > .72 && abs(e - .14) < .035 && q.y > .1) w += (h1(vec2(b,9.)) > .5 ? vec3(1.,.15,.65) : vec3(.1,.8,1.)) * 1.1; c = w + vec3(.10,.02,.12) * (1. - l*.4) * exp(-q.y*2.); } }
      return c; }
    vec3 bokeh(vec2 q, vec3 a, vec3 b){ vec3 c = vec3(0.); for (int i = 0; i < 12; i++) { float f = float(i); vec2 o = vec2(mod(h1(vec2(f,1.))*5. + T*.012*(h1(vec2(f,4.))-.5), 5.) - 2.5, h1(vec2(f,2.))*1.7 - .25); float r = .07 + .13*h1(vec2(f,3.)); c += mix(a, b, h1(vec2(f,5.))) * smoothstep(r, r*.82, length(q - o)) * (.10 + .10*h1(vec2(f,6.))); } return c; }
    void main(){ vec2 q = vec2(v.x*A + Y, v.y - H); float g = -q.y; vec3 c = vec3(0.);
      if (K == 0) { float d = length(vec2(v.x*A*.8, v.y*.8 - .12)); c = mix(vec3(.90,.90,.93), vec3(.60,.60,.66), smoothstep(.1, 1.5, d)); c = mix(c, c*C*1.25, .16); float f = smoothstep(.02, -.32, q.y); c = mix(c, mix(vec3(.84,.84,.87), vec3(.52,.52,.58), smoothstep(.3, 1.8, length(vec2(v.x*A, g*1.6)))), f*.75); }
      else if (K == 1) { c = mix(vec3(.17,.20,.46), vec3(.02,.03,.11), smoothstep(0., 1.1, q.y)); c += (stars(q, 9.) + stars(q + 4., 17.)*.7) * smoothstep(.12, .4, q.y); float mw = fb(q*vec2(1.3,2.6) + vec2(q.y*2., 0.)); c += vec3(.16,.13,.30) * smoothstep(.45, .8, mw);
        vec2 m = q - vec2(.62, .72); float d = length(m); vec3 mo = vec3(.98,.96,.86) * (.86 + .14*n2(m*22.)); c += vec3(.35,.38,.55) * exp(-d*5.5); c = mix(c, mo, smoothstep(.105, .10, d));
        float a = ridge(q.x + 3., 1.1, .34) + .03, b = ridge(q.x + 9., 1.9, .2); c = mix(c, vec3(.075,.095,.24), smoothstep(.004, -.004, q.y - a)); c = mix(c, vec3(.035,.05,.13), smoothstep(.004, -.004, q.y - b)); if (q.y < 0.) c = mix(vec3(.045,.085,.13), vec3(.02,.035,.06), smoothstep(0., 1., g)) + .012*n2(vec2(q.x*30./(g+.15), 9./(g+.05))); }
      else if (K == 2) { c = mix(vec3(1.,.66,.44), vec3(.50,.52,.80), smoothstep(-.02, .95, q.y)); float d = length((q - vec2(-.45,.14))*vec2(1.,1.15)); c += vec3(1.,.55,.25)*exp(-d*3.2); c = mix(c, vec3(1.,.96,.82), smoothstep(.10,.085,d)); float k = fb(q*vec2(1.3,3.8) + vec2(T*.012, 0.)); c = mix(c, vec3(1.,.80,.76), smoothstep(.46,.74,k)*.75*smoothstep(.05,.3,q.y));
        c = mix(c, vec3(.74,.46,.52), smoothstep(.006,-.006, q.y - ridge(q.x+2.,1.2,.30) - .02)); c = mix(c, vec3(.52,.32,.44), smoothstep(.006,-.006, q.y - ridge(q.x+7.,2.1,.17))); if (q.y < 0.) c = mix(vec3(.62,.42,.40), vec3(.34,.24,.32), smoothstep(0.,1.,g)) + .05*n2(vec2(q.x*22./(g+.2), 8./(g+.05))); }
      else if (K == 3) { c = mix(vec3(1.,.55,.32), vec3(.22,.20,.48), smoothstep(-.02, .9, q.y)); float d = length(q - vec2(.4,.13)); c += vec3(1.,.42,.16)*exp(-d*3.4); c = mix(c, vec3(1.,.92,.68), smoothstep(.115,.10,d)); float k = fb(q*vec2(1.1,4.4) + vec2(T*.01,2.)); c = mix(c, vec3(1.,.46,.42), smoothstep(.47,.76,k)*.7*smoothstep(.03,.25,q.y));
        if (q.y < 0.) { float z = 1./(g + .035); vec2 w = vec2(q.x*z*1.4, z*2.2 + T*.45); float r = n2(w*vec2(1.2,1.)) * .6 + n2(w*vec2(3.1,2.3) + T*.35)*.4; vec3 s = mix(vec3(.72,.38,.38), vec3(.06,.16,.34), smoothstep(0.,.55,g)); s += vec3(1.,.62,.34) * smoothstep(.62,.86,r) * exp(-abs(q.x-.4)*(1.2+g)) * 1.1; s += .05*smoothstep(.5,.9,r);
          float sh = .62 + .045*sin(q.x*2.1 + T*.55) + .02*n2(vec2(q.x*4., T*.2)); vec3 sand = mix(vec3(.62,.46,.38), vec3(.86,.68,.52), smoothstep(sh, sh+.35, g)) * (.94+.06*n2(q*90.)); c = mix(s, sand, smoothstep(sh-.012, sh+.012, g)); c = mix(c, vec3(1.,.93,.88), smoothstep(.035,.0,abs(g-sh))*.75); } }
      else if (K == 4) { c = mix(vec3(.74,.90,.62), vec3(.30,.52,.36), smoothstep(0.,1.2,q.y)); for (int L = 0; L < 4; L++) { float l = float(L), s = 5.6 - l*1.15, x = q.x*s + l*3.7 + sin(q.y*2. + l)*.05; float b = floor(x), e = fract(x) - .5 - (h1(vec2(b,l))-.5)*.5, w = .07 + .07*h1(vec2(b,l+2.)); vec3 k = mix(vec3(.46,.62,.40), vec3(.10,.16,.09), (l+1.)/4.); c = mix(c, k, smoothstep(w, w*.75, abs(e)) * step(.25, h1(vec2(b,l+8.))) * step(-.02*l-.02, q.y)); c = mix(c, k*1.25 + vec3(.02,.08,0.), smoothstep(.50, .62, fb(vec2(q.x*(2.6-l*.3)+l*5., q.y*2.6 + sin(T*.3+l)*.02)) + (q.y-.75)*.55)); }
        float r = max(0., fb(vec2((q.x*.9 + q.y*.55)*3.4, T*.04)) - .42); c += vec3(1.,.95,.6) * r * 1.1 * smoothstep(-.35,.8,q.y); if (q.y < 0.) c = mix(vec3(.34,.48,.22), vec3(.13,.21,.10), smoothstep(0.,1.,g)) * (.8 + .4*n2(vec2(q.x*26./(g+.25), 9./(g+.06)))); }
      else if (K == 5) { if (q.y >= 0.) c = city(q); else { float r = n2(vec2(q.x*9., g*26. + T*1.6)); c = city(vec2(q.x + (r-.5)*.07*(1.+g*2.), g*.9 + .01)) * (.62 - g*.28) + vec3(.03,.01,.05); } c = c*1.55 + vec3(.05,.01,.07); }
      else if (K == 6) { c = mix(vec3(1.,.90,.92), vec3(.72,.84,.98), smoothstep(0.,1.1,q.y)); c = mix(c, vec3(.98,.80,.87), smoothstep(.006,-.006, q.y - ridge(q.x+4.,1.3,.26)-.02)*.7); float k = fb(vec2(q.x*2.1 + sin(T*.25)*.02, q.y*2.3)) + (q.y-.70)*.75 + abs(q.x)*.10; c = mix(c, mix(vec3(.95,.60,.74), vec3(1.,.83,.90), fb(q*9.)*1.3-.15), smoothstep(.50,.60,k)); c += bokeh(q, vec3(1.,.8,.88), vec3(1.,.95,.9))*.55; if (q.y < 0.) c = mix(vec3(.86,.80,.74), vec3(.78,.62,.66), smoothstep(0.,1.,g)) + vec3(.14,.02,.07)*smoothstep(.62,.8,n2(vec2(q.x*34./(g+.3), 14./(g+.08)))); }
      else if (K == 7) { float a = fb(q*1.3 + vec2(T*.006, 0.)), b = fb(q*1.9 + a*1.6 - T*.004); c = vec3(.012,.01,.045) + vec3(.44,.10,.55)*smoothstep(.42,.95,a)*.95 + vec3(.05,.30,.62)*smoothstep(.45,.95,b)*.95 + C*.10*b; c += stars(q,8.) + stars(q+5.,15.)*.8 + stars(q+11.,27.)*.6; vec2 m = q - vec2(-.72,.66); float d = length(m); if (d < .27) { float z = sqrt(.0729 - d*d)/.27; vec3 nn = vec3(m/.27, z); float li = max(0., dot(nn, normalize(vec3(.7,.45,.5)))); c = mix(vec3(.36,.24,.62), vec3(.92,.62,.55), fb(vec2(m.x*3., m.y*13.) + a))*li*1.15 + vec3(.3,.4,.9)*pow(1.-z,3.)*.5; } else c += vec3(.25,.35,.9)*exp(-(d-.27)*16.)*.35;
        float e = abs(m.y*1.0 + m.x*.34); float el = length(vec2(m.x, (m.y + m.x*.34)*5.2)); if (el > .36 && el < .52 && !(d < .27 && m.y + m.x*.34 > 0.)) c = mix(c, vec3(.88,.74,.80), .55*(.6+.4*sin(el*170.))); if (q.y < 0.) { vec2 w = vec2(q.x/(g+.04), 1./(g+.04)); vec2 gr = abs(fract(w*.8 + vec2(0.,T*.04)) - .5); float ln = smoothstep(.47,.5, max(gr.x, gr.y)); c = c*.25 + C*ln*.55*smoothstep(.02,.5,g) + vec3(.02,.015,.05); } }
      else if (K == 8) { c = mix(vec3(.88,.93,1.), vec3(.52,.68,.90), smoothstep(0.,1.1,q.y)); c = mix(c, vec3(.76,.85,.96), smoothstep(.006,-.006, q.y - ridge(q.x+5.,1.,.46)-.04)); for (int L = 0; L < 2; L++) { float l = float(L), s = 4.6 - l*1.4, x = q.x*s + l*2.3, b = floor(x), e = abs(fract(x)-.5), ht = (.26+.24*h1(vec2(b,l)))*(1.+l*.35), y = q.y/ht; float w = .36*(1.-y)*(.72+.28*fract(y*4.6)); if (y > -.05 && y < 1. && e < w) { c = mix(vec3(.42,.56,.66), vec3(.24,.38,.46), l); c = mix(c, vec3(.95,.98,1.), smoothstep(.45,.95,fract(y*4.6))*.75); } } if (q.y < 0.) c = mix(vec3(.90,.94,1.), vec3(.74,.82,.95), smoothstep(0.,1.1,g)) - .03*n2(vec2(q.x*8./(g+.3), 4./(g+.1))); }
      else { vec2 p = q; c = mix(vec3(.46,.53,.62), vec3(.24,.29,.38), smoothstep(0.,1.,q.y)); c = mix(c, vec3(.62,.67,.74), smoothstep(.4,.8,fb(p*vec2(1.2,2.6)+vec2(T*.02,0.)))*.5); for (int L = 0; L < 2; L++) { float l = float(L), x = q.x*(2.8-l*.9)+l*4.1, b = floor(x), ht = .25+.45*h1(vec2(b,l+3.)); c = mix(c, mix(vec3(.34,.40,.49), vec3(.22,.27,.35), l), smoothstep(.02,-.02,q.y-ht)*step(-.0,q.y)); } c += bokeh(q*vec2(1.,1.2), vec3(1.,.75,.4), vec3(.5,.8,1.))*.9*smoothstep(-.1,.2,q.y); if (q.y < 0.) { c = mix(vec3(.34,.40,.48), vec3(.16,.20,.27), smoothstep(0.,1.,g)); vec2 w = vec2(q.x/(g+.2)*3., 2.4/(g+.1)); vec2 i = floor(w*2.), f = fract(w*2.)-.5; float a = fract(T*.9 + h1(i)), d = length(f*vec2(1.,1.)); c += .22*smoothstep(.06,.0,abs(d-a*.45))*(1.-a); } }
      c *= 1. - .30*dot(v*vec2(.62,.62), v*vec2(.62,.62)); c += (h1(gl_FragCoord.xy + T) - .5)/160.; gl_FragColor = vec4(c, 1.); }`;
  function Decor(N, scene) {
    const T = N.THREE; let quad = null, pts = null, was = "";
    const PART = { petales: [150, 0.05, [1, 0.72, 0.82], -0.32, 0.5], neige: [420, 0.024, [1, 1, 1], -0.42, 0.3], lucioles: [46, 0.04, [0.85, 1, 0.45], 0.02, 0.25], poussiere: [70, 0.014, [1, 0.95, 0.85], 0.03, 0.12], pluie: [420, 0.09, [0.75, 0.85, 1], -5.2, 0.05] };
    function particles(kind) {
      const [n, size, col, fall, sway] = PART[kind], g = new T.BufferGeometry(), a = new Float32Array(n * 3), b = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { a.set([(Math.random() - 0.5) * 5, Math.random() * 3.4, (Math.random() - 0.5) * 4.4 - 0.2], i * 3); b.set([Math.random() * 6.28, 0.6 + Math.random() * 0.8], i * 2); }
      g.setAttribute("position", new T.BufferAttribute(a, 3)); g.setAttribute("aR", new T.BufferAttribute(b, 2));
      const id = Object.keys(PART).indexOf(kind), m = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: kind === "lucioles" ? T.AdditiveBlending : T.NormalBlending, uniforms: { T: { value: 0 }, S: { value: 1 }, P: { value: 500 }, C: { value: new T.Vector3(...col) } },
        vertexShader: `attribute vec2 aR; uniform float T, S, P; varying vec2 vR; varying float vF; void main(){ vec3 p = position; p.y = mod(p.y + T*${fall.toFixed(3)}*aR.y, 3.4) - .1; p.x += sin(T*.9*aR.y + aR.x)*${sway.toFixed(3)}; p.z += cos(T*.7*aR.y + aR.x*2.)*${(sway * 0.6).toFixed(3)}; vec4 q = modelViewMatrix*vec4(p, 1.); gl_Position = projectionMatrix*q; gl_PointSize = ${size.toFixed(3)}*S*aR.y*P/max(.05, -q.z); vR = aR; vF = smoothstep(.25, .9, -q.z/S); }`,
        fragmentShader: `uniform float T; uniform vec3 C; varying vec2 vR; varying float vF; void main(){ vec2 p = gl_PointCoord - .5; float a = 0.; vec3 c = C;
          ${id === 0 ? "float r = vR.x + T*1.4*vR.y; p = mat2(cos(r), -sin(r), sin(r), cos(r))*p; p.x *= 1.4 + 1.1*abs(sin(T*1.7 + vR.x)); a = smoothstep(.46, .38, length(p*vec2(1., 1.15 - p.y*.5))); c *= .86 + .28*(p.y + .5);" : id === 4 ? "a = smoothstep(.028, .0, abs(p.x + p.y*.03)) * smoothstep(.5, .1, abs(p.y)) * .5;" : id === 2 ? "float d = length(p); a = (exp(-d*9.) + smoothstep(.09, .04, d)) * (.35 + .65*sin(T*1.6*vR.y + vR.x*3.)*.5 + .3) * smoothstep(.5, .3, d);" : "a = smoothstep(.5, .12, length(p)) * " + (id === 1 ? ".92" : ".42") + ";"}
          gl_FragColor = vec4(c, clamp(a, 0., 1.)*vF); }` });
      const o = new T.Points(g, m); o.frustumCulled = false; return o;
    }
    const clear = () => { [quad, pts].forEach(o => { if (o) { scene.remove(o); o.geometry.dispose(); o.material.dispose(); } }); quad = pts = null; };
    return {
      update(kind, sc, L) {
        const D = DECORS[kind]; if (kind !== was) { was = kind; clear(); if (D) {
          quad = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { T: { value: 0 }, A: { value: 1 }, H: { value: 0 }, Y: { value: 0 }, K: { value: D[0] }, C: { value: new T.Vector3(1, 1, 1) } }, vertexShader: "varying vec2 v; void main(){ v = position.xy; gl_Position = vec4(position.xy, 1., 1.); }", fragmentShader: SKY }));
          quad.frustumCulled = false; quad.renderOrder = -1000; scene.add(quad); if (D[5]) { pts = particles(D[5]); pts.renderOrder = 5; scene.add(pts); } } }
        if (!D) return null; const t = (performance.now() / 1000) % 3600, u = quad.material.uniforms, f = new T.Vector3(); L.cam.getWorldDirection(f);
        const tn = Math.tan(L.cam.fov * Math.PI / 360), pitch = Math.asin(Math.max(-1, Math.min(1, f.y)));
        // horizon : à la hauteur des hanches en pied, plus bas en plan serré (on voit surtout le ciel derrière le visage)
        u.T.value = t; u.A.value = L.w / L.h; u.H.value = Math.max(-1.4, Math.min(0.6, -Math.tan(pitch) / tn * 0.5 + (L.full ? -0.42 : -0.62))); u.Y.value = L.yaw * 1.6; u.C.value.set(...L.accent);
        if (pts) { const p = pts.material.uniforms; p.T.value = t; p.S.value = sc; p.P.value = L.h / (2 * tn); pts.scale.setScalar(sc); }
        return { key: D[1], amb: D[2], rim: D[3], power: D[4] };
      },
      dispose: clear,
    };
  }

  // ================================================================ la chambre
  function Room(N, scene, R) {
    const T = N.THREE, G = new T.Group(), shell = new T.Group(), items = new T.Group(), marks = new T.Group(), props = new Map(), tex = new Map(); G.add(shell, items, marks); G.visible = false; scene.add(G);
    let sig = "", parts = [], skyKey = "", lastTex = "", camSc = 0;
    const col = (c) => new T.Color().setRGB(c[0], c[1], c[2], T.SRGBColorSpace);
    function texture(url) {   // une texture absente laisse la couleur unie
      let e = tex.get(url); if (e) return e;
      e = { ready: false, bad: false, t: null }; tex.set(url, e);
      e.t = new T.TextureLoader().load(url, t => { t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = R.capabilities.getMaxAnisotropy(); e.ready = true; }, undefined, () => { e.bad = true; });
      return e;
    }
    function boxOf(b) {
      const g = new T.BoxGeometry(...b.s);
      if (b.tile) { const [w, h, d] = b.s, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]], uv = g.attributes.uv; for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) uv.setXY(f * 4 + i, uv.getX(f * 4 + i) * dims[f][0] / b.tile, uv.getY(f * 4 + i) * dims[f][1] / b.tile); }
      const m = b.key === "sky" ? new T.MeshBasicMaterial({ toneMapped: false }) : new T.MeshStandardMaterial({ color: col(b.col), roughness: b.tex === "floor" ? 0.55 : 0.9, metalness: 0, transparent: (b.alpha || 1) < 1, opacity: b.alpha || 1 });
      const o = new T.Mesh(g, m); o.position.set(...b.c); o.receiveShadow = true; o.castShadow = b.key !== "sky" && b.s[1] < 2; o.userData = b; return o;
    }
    // ciel de la fenêtre : dégradé, étoiles la nuit, nuages le jour
    function skyTex(c, night) {
      const k = document.createElement("canvas"); k.width = 512; k.height = 400; const x = k.getContext("2d"), rgb = (v, m) => `rgb(${v.slice(0, 3).map(u => Math.round(Math.min(1, u * m) * 255)).join(",")})`, g = x.createLinearGradient(0, 0, 0, 400);
      g.addColorStop(0, rgb(c, night ? 0.7 : 0.82)); g.addColorStop(1, rgb(c, night ? 1.9 : 1.22)); x.fillStyle = g; x.fillRect(0, 0, 512, 400);
      let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
      if (night) for (let i = 0; i < 130; i++) { x.globalAlpha = 0.25 + rnd() * 0.7; x.fillStyle = "#fff"; x.beginPath(); x.arc(rnd() * 512, rnd() * 330, 0.5 + rnd() * 1.3, 0, 7); x.fill(); }
      else for (let i = 0; i < 9; i++) { const cx = rnd() * 512, cy = 50 + rnd() * 190, z = 30 + rnd() * 50; for (let j = 0; j < 7; j++) { const px = cx + (rnd() - 0.5) * z * 2.6, py = cy + (rnd() - 0.5) * z * 0.4, q = x.createRadialGradient(px, py, 0, px, py, z); q.addColorStop(0, "rgba(255,255,255,.22)"); q.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = q; x.fillRect(px - z, py - z, z * 2, z * 2); } }
      const t = new T.CanvasTexture(k); t.colorSpace = T.SRGBColorSpace; return t;
    }
    // tapis, rideaux et halo de la lampe
    const extra = new T.Group(); G.add(extra); let extraKey = "", halo = null;
    function dress(accent, hasTable) {
      extra.children.slice().forEach(o => { extra.remove(o); N.VRMUtils.deepDispose(o); });
      const c = new T.Color().setRGB(...accent, T.SRGBColorSpace), k = document.createElement("canvas"); k.width = k.height = 512; const x = k.getContext("2d"), css = (m) => "#" + c.clone().lerp(new T.Color(m < 0 ? 0x1a1420 : 0xfff6ee), Math.abs(m)).getHexString();
      x.fillStyle = css(0.72); x.fillRect(0, 0, 512, 512); [[250, -0.25], [236, 0.72], [196, 0.3], [186, 0.72], [120, 0.45], [110, 0.72], [52, 0.05]].forEach(([r, m]) => { x.fillStyle = css(m); x.beginPath(); x.arc(256, 256, r, 0, 7); x.fill(); });
      x.fillStyle = css(-0.2); for (let i = 0; i < 24; i++) { const a = i / 24 * 6.283; x.beginPath(); x.arc(256 + Math.cos(a) * 216, 256 + Math.sin(a) * 216, 9, 0, 7); x.fill(); } for (let i = 0; i < 9000; i++) { x.fillStyle = Math.random() < 0.5 ? "rgba(0,0,0,.05)" : "rgba(255,255,255,.06)"; x.fillRect(Math.random() * 512, Math.random() * 512, 2, 2); }
      const t = new T.CanvasTexture(k); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; const rug = new T.Mesh(new T.CylinderGeometry(1.25, 1.25, 0.014, 64), [new T.MeshStandardMaterial({ color: c, roughness: 1 }), new T.MeshStandardMaterial({ map: t, roughness: 1 }), new T.MeshStandardMaterial()]); rug.position.set(0.15, 0.007, 0.75); rug.receiveShadow = true; extra.add(rug);
      const cloth = new T.MeshStandardMaterial({ color: c.clone().lerp(new T.Color(0xffffff), 0.45), roughness: 0.95, side: T.DoubleSide });
      [-1, 1].forEach(s => { const g = new T.PlaneGeometry(0.42, 1.62, 40, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 62) * 0.03); g.computeVertexNormals(); const m = new T.Mesh(g, cloth); m.position.set(-0.1 + s * 0.98, 1.62, -2.66); m.castShadow = m.receiveShadow = true; m.userData.wall = true; extra.add(m); });
      const rod = new T.Mesh(new T.CylinderGeometry(0.014, 0.014, 2.5, 12).rotateZ(Math.PI / 2), new T.MeshStandardMaterial({ color: 0x4a3a34, metalness: 0.5, roughness: 0.4 })); rod.position.set(-0.1, 2.45, -2.66); rod.userData.wall = true; extra.add(rod);
      const h = document.createElement("canvas"); h.width = h.height = 128; const y = h.getContext("2d"), gr = y.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, "rgba(255,214,150,.5)"); gr.addColorStop(0.35, "rgba(255,180,100,.22)"); gr.addColorStop(1, "rgba(255,160,80,0)"); y.fillStyle = gr; y.fillRect(0, 0, 128, 128);
      halo = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(h), blending: T.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false })); halo.scale.setScalar(0.95); extra.add(halo);
    }
    const drop = (e) => { if (e.o) { items.remove(e.o); N.VRMUtils.deepDispose(e.o); } };
    function loadProp(p) {
      let e = props.get(p.id); if (e && e.buf === p.buf) return e;
      if (e) drop(e); e = { buf: p.buf, o: null }; props.set(p.id, e);
      readGLB(N, p.buf, R, false).then(g => { if (props.get(p.id) !== e) return; const o = new T.Group(); o.matrixAutoUpdate = false; o.add(g.scene); g.scene.traverse(m => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; [].concat(m.material).forEach(x => { if (x.map) x.map.anisotropy = 8; }); } }); e.o = o; items.add(o); })
        .catch(err => console.warn("objet de la chambre", p.id, err));
      return e;
    }
    return {
      update(rs, sc, L) {
        G.visible = !!rs; if (!rs) return; G.scale.setScalar(sc);
        if (sig !== rs.layoutSig) { sig = rs.layoutSig; parts.forEach(o => { o.geometry.dispose(); o.material.dispose(); }); shell.clear(); parts = (rs.layout || []).map(boxOf); if (parts.length) shell.add(...parts); skyKey = lastTex = ""; }
        const sk = rs.dyn && rs.dyn.sky, night = !!sk && sk.color[2] < 0.35 && sk.color[0] < 0.3, skk = JSON.stringify(sk);
        if (sk && skk !== skyKey) { skyKey = skk; parts.filter(o => o.userData.key === "sky").forEach(o => { if (o.material.map) o.material.map.dispose(); o.material.map = skyTex(sk.color, night); o.material.needsUpdate = true; }); }
        const tk = JSON.stringify([rs.textures, rs.texTint]);
        if (tk !== lastTex) { let all = true; parts.forEach(o => { const k = o.userData.tex, u = k && rs.textures && rs.textures[k]; if (!k) return; const e = u ? texture(u) : null; if (e && !e.ready && !e.bad) { all = false; return; } const t = e && e.ready ? e.t : null; o.material.map = t; o.material.color = t ? col((rs.texTint && rs.texTint[k]) || [1, 1, 1]) : col(o.userData.col); o.material.needsUpdate = true; }); if (all) lastTex = tk; }
        const ak = L.accent.map(v => v.toFixed(2)).join(); if (ak !== extraKey) { extraKey = ak; dress(L.accent); }
        halo.visible = !!rs.lamp; if (rs.lamp) halo.position.set(...rs.lamp.p);
        const keep = new Set(); (rs.props || []).forEach(p => { keep.add(p.id); const e = loadProp(p); if (e.o) { e.o.matrix.fromArray(p.matrix); e.o.matrixWorldNeedsUpdate = true; } });
        for (const [id, e] of props) if (!keep.has(id)) { drop(e); props.delete(id); }
        // vu de l'extérieur, le mur s'efface pour laisser voir la pièce
        const ex = L.cam.position.x / sc, ez = L.cam.position.z / sc; parts.forEach(o => { const c = o.userData.c; o.visible = !(c[2] < -2.6 && ez < -2.85) && !(c[0] < -3.2 && ex < -3.35); }); extra.children.forEach(o => { if (o.userData.wall) o.visible = ez > -2.85; });
        // disposition : boîtes de sélection
        const mk = rs.marks || []; while (marks.children.length > mk.length) marks.remove(marks.children[marks.children.length - 1]);
        while (marks.children.length < mk.length) { const g = new T.BoxGeometry(1, 1, 1), o = new T.Group(); o.add(new T.Mesh(g, new T.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false })), new T.LineSegments(new T.EdgesGeometry(g), new T.LineBasicMaterial({ toneMapped: false }))); marks.add(o); }
        mk.forEach((m, i) => { const o = marks.children[i], c = m.col || [0.62, 0.5, 1]; o.position.set(m.x, (m.y || 0) + m.h / 2, m.z); o.rotation.y = m.yaw || 0; o.scale.set(m.w + 0.03, m.h + 0.03, m.d + 0.03); o.children[0].material.color.setRGB(...c); o.children[0].material.opacity = m.hover ? 0.08 : 0.14 + 0.06 * Math.sin(performance.now() / 260); o.children[1].material.color.setRGB(...c); });
        // lumière : soleil, ciel, lampe
        const lc = rs.light || [1, 1, 1];
        L.sun.position.set(2.6 * sc, 4.2 * sc, 3.4 * sc); L.sun.target.position.set(-0.4 * sc, 0.4 * sc, -0.8 * sc); L.sun.intensity = night ? 1.15 : 2.3; L.sky.intensity = night ? 0.55 : 1.05; L.sky.color.setRGB(lc[0], lc[1], lc[2]);
        scene.environmentIntensity = (night ? 0.16 : 0.38) * Math.min(1.5, Math.max(...lc)); L.sun.castShadow = true;
        if (camSc !== sc) { camSc = sc; const S = L.sun.shadow, s = S.camera; S.mapSize.set(2048, 2048); S.bias = -0.0004; S.normalBias = 0.025; S.radius = 5; s.left = s.bottom = -4.6 * sc; s.right = s.top = 4.6 * sc; s.near = 0.1 * sc; s.far = 14 * sc; s.updateProjectionMatrix(); }
        if (rs.lamp) { const m = Math.max(...rs.lamp.c); L.lamp.position.set(...rs.lamp.p.map(v => v * sc)); L.lamp.color.setRGB(...rs.lamp.c.map(v => v / m)); L.lamp.intensity = 2.4 * m * sc * sc; } else L.lamp.intensity = 0;
      },
      dispose() { tex.forEach(e => e.t && e.t.dispose()); },
    };
  }

  window.VRM = Object.assign(window.VRM || {}, { View, parseClip, lib, clip: null, DECORS: Object.keys(DECORS),
    GESTES: [["saluer", "Coucou"], ["rire", "Rire"], ["applaudir", "Applaudir"], ["coeur", "Cœur"], ["victoire", "Victoire"], ["danser", "Danser"], ["tourner", "Tourner"], ["rythme", "En rythme"], ["surprise", "Surprise"], ["timide", "Timide"], ["courage", "Courage !"], ["reverence", "Révérence"], ["pointer", "Pointer"], ["oui", "Oui"], ["non", "Non"], ["reflechir", "Réfléchir"], ["hanches", "Mains sur les hanches"], ["mains_dos", "Mains dans le dos"], ["cheveux", "Se recoiffer"], ["s_etirer", "S'étirer"], ["bailler", "Bâiller"], ["ecouter", "Écouter"], ["lire", "Lire"], ["ordinateur", "Taper au clavier"]],
    play(clip, loop) { window.VRM.clip = clip ? { clip, t0: performance.now() / 1000, loop: !!loop } : null; }, stop() { window.VRM.clip = null; } });
})();
