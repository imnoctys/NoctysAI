// ===================================================================================
// Modèles 3D importés : VRM (VRoid Studio, VRoid Hub…) et GLB (Ready Player Me, Blender…).
// Lecteur glTF + rendu WebGL2 écrits ici (aucune bibliothèque externe : marche hors connexion).
// Le modèle se branche tout seul sur l'IA : os humanoïdes (tête, cou, yeux, bras), expressions
// (A I U E O pour les lèvres, clignement, joie…), suivi de la souris, respiration, bras baissés si le
// modèle est en T-pose. Les fichiers sont gardés dans le navigateur de l'app (IndexedDB), jamais envoyés.
// ===================================================================================
(function () {
  "use strict";
  // ---------------------------------------------------------------- quaternions / matrices
  const Q = {
    mul: (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
      a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]],
    inv: (q) => [-q[0], -q[1], -q[2], q[3]],
    axis(ax, an) { const s = Math.sin(an / 2), l = Math.hypot(ax[0], ax[1], ax[2]) || 1; return [ax[0] / l * s, ax[1] / l * s, ax[2] / l * s, Math.cos(an / 2)]; },
    rot(q, v) { const p = Q.mul(Q.mul(q, [v[0], v[1], v[2], 0]), Q.inv(q)); return [p[0], p[1], p[2]]; },
  };
  function trs(t, r, s) {
    const [x, y, z, w] = r, x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
    return [(1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0, (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
      (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0, t[0], t[1], t[2], 1];
  }
  function inv4(m) {   // inverse d'une matrice 4×4 (colonnes)
    const a = m, o = new Float32Array(16);
    const b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4], b03 = a[1] * a[6] - a[2] * a[5], b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6];
    const b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12], b08 = a[8] * a[15] - a[11] * a[12], b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06; if (!det) return o; det = 1 / det;
    o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * det; o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * det; o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * det; o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * det;
    o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * det; o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * det; o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * det; o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * det;
    o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * det; o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * det; o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * det; o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * det;
    o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * det; o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * det; o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * det; o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * det;
    return o;
  }
  function mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; }
  function decompose(m) {   // matrice → [t, r, s]
    const sx = Math.hypot(m[0], m[1], m[2]), sy = Math.hypot(m[4], m[5], m[6]), sz = Math.hypot(m[8], m[9], m[10]);
    const a = [m[0] / sx, m[1] / sx, m[2] / sx, m[4] / sy, m[5] / sy, m[6] / sy, m[8] / sz, m[9] / sz, m[10] / sz];
    const tr = a[0] + a[4] + a[8]; let q;
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(a[5] - a[7]) / s, (a[6] - a[2]) / s, (a[1] - a[3]) / s, 0.25 * s]; }
    else if (a[0] > a[4] && a[0] > a[8]) { const s = Math.sqrt(1 + a[0] - a[4] - a[8]) * 2; q = [0.25 * s, (a[3] + a[1]) / s, (a[6] + a[2]) / s, (a[5] - a[7]) / s]; }
    else if (a[4] > a[8]) { const s = Math.sqrt(1 + a[4] - a[0] - a[8]) * 2; q = [(a[3] + a[1]) / s, 0.25 * s, (a[7] + a[5]) / s, (a[6] - a[2]) / s]; }
    else { const s = Math.sqrt(1 + a[8] - a[0] - a[4]) * 2; q = [(a[6] + a[2]) / s, (a[7] + a[5]) / s, 0.25 * s, (a[1] - a[3]) / s]; }
    return [[m[12], m[13], m[14]], q, [sx, sy, sz]];
  }
  const persp = (fov, asp, n, f) => { const t = 1 / Math.tan(fov / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]; };
  function lookAt(eye, at) {
    let z = [eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]]; const zl = Math.hypot(...z); z = z.map(v => v / zl);
    let x = [z[2], 0, -z[0]]; const xl = Math.hypot(...x) || 1; x = x.map(v => v / xl);
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -(x[0] * eye[0] + x[1] * eye[1] + x[2] * eye[2]), -(y[0] * eye[0] + y[1] * eye[1] + y[2] * eye[2]), -(z[0] * eye[0] + z[1] * eye[1] + z[2] * eye[2]), 1];
  }

  // ---------------------------------------------------------------- lecture GLB / VRM
  const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  function parseGLB(buf) {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546c67) throw new Error("Ce n'est pas un fichier .vrm / .glb (glTF binaire).");
    let off = 12, json = null, bin = null;
    while (off < buf.byteLength) {
      const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
      if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
      else if (type === 0x004e4942) bin = new Uint8Array(buf, off + 8, len);
      off += 8 + len;
    }
    if (!json) throw new Error("Fichier glTF sans description.");
    return { json, bin };
  }
  function accessor(g, i, asFloat) {
    const a = g.json.accessors[i], n = NCOMP[a.type], T = COMP[a.componentType];
    const out = new (asFloat ? Float32Array : T)(a.count * n);
    if (a.bufferView != null) {
      const bv = g.json.bufferViews[a.bufferView], stride = bv.byteStride || n * T.BYTES_PER_ELEMENT;
      const base = (bv.byteOffset || 0) + (a.byteOffset || 0);
      const dv = new DataView(g.bin.buffer, g.bin.byteOffset);
      const get = { 5120: "getInt8", 5121: "getUint8", 5122: "getInt16", 5123: "getUint16", 5125: "getUint32", 5126: "getFloat32" }[a.componentType];
      const norm = asFloat && a.normalized ? { 5121: 255, 5123: 65535, 5120: 127, 5122: 32767 }[a.componentType] || 1 : 1;
      for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = dv[get](base + k * stride + c * T.BYTES_PER_ELEMENT, true) / norm;
    }
    if (a.sparse) {   // valeurs éparses (certains exports de morphs)
      const s = a.sparse, iv = g.json.bufferViews[s.indices.bufferView], vv = g.json.bufferViews[s.values.bufferView];
      const IT = COMP[s.indices.componentType];
      const idx = new IT(g.bin.buffer.slice(g.bin.byteOffset + (iv.byteOffset || 0) + (s.indices.byteOffset || 0), g.bin.byteOffset + (iv.byteOffset || 0) + (s.indices.byteOffset || 0) + s.count * IT.BYTES_PER_ELEMENT));
      const vals = new Float32Array(g.bin.buffer.slice(g.bin.byteOffset + (vv.byteOffset || 0) + (s.values.byteOffset || 0), g.bin.byteOffset + (vv.byteOffset || 0) + (s.values.byteOffset || 0) + s.count * n * 4));
      for (let k = 0; k < s.count; k++) for (let c = 0; c < n; c++) out[idx[k] * n + c] = vals[k * n + c];
    }
    return out;
  }

  // Noms des expressions et des os, quel que soit l'export (VRM 0, VRM 1, Ready Player Me, ARKit, Blender)
  const EXPR_ALIASES = {
    aa: /^(a|aa|viseme_aa|jawopen|mouthopen|mouth_a|vrc\.v_aa|fcl_mth_a)$/i, ih: /^(i|ih|viseme_i|mouth_i|vrc\.v_ih|fcl_mth_i)$/i,
    ou: /^(u|ou|viseme_u|mouthfunnel|mouth_u|vrc\.v_ou|fcl_mth_u)$/i, ee: /^(e|ee|viseme_e|mouth_e|vrc\.v_e|fcl_mth_e)$/i,
    oh: /^(o|oh|viseme_o|mouthpucker|mouth_o|vrc\.v_oh|fcl_mth_o)$/i, blink: /^(blink|eyeblink|eyesclosed|fcl_eye_close|eye_close)$/i,
    blinkL: /^(blink_l|blinkleft|eyeblinkleft|eyeblink_l)$/i, blinkR: /^(blink_r|blinkright|eyeblinkright|eyeblink_r)$/i,
    happy: /^(joy|happy|smile|mouthsmile|fcl_all_joy)$/i, sad: /^(sorrow|sad|fcl_all_sorrow)$/i, surprised: /^(surprised|fcl_all_surprised)$/i,
    angry: /^(angry|fcl_all_angry)$/i, relaxed: /^(relaxed|fun)$/i,
  };
  const VRM0_PRESET = { a: "aa", i: "ih", u: "ou", e: "ee", o: "oh", blink: "blink", blink_l: "blinkL", blink_r: "blinkR", joy: "happy", sorrow: "sad", angry: "angry", fun: "relaxed", surprised: "surprised" };
  const BONE_RX = { head: /(^|[^a-z])head$|^j_bip_c_head$/i, neck: /neck/i, chest: /(upper)?chest|spine2/i, spine: /^(j_bip_c_)?spine$|spine1?$/i,
    leftEye: /(left|_l$|l_|\.l$).*eye|eye.*(left|_l$|\.l$)/i, rightEye: /(right|_r$|r_|\.r$).*eye|eye.*(right|_r$|\.r$)/i,
    leftUpperArm: /(left|_l_|\.l$|l_).*upper.?arm|upperarm.*(left|_l$|\.l$)|^leftarm$/i, rightUpperArm: /(right|_r_|\.r$|r_).*upper.?arm|upperarm.*(right|_r$|\.r$)|^rightarm$/i,
    jaw: /jaw/i, hips: /^(j_bip_c_)?hips$|pelvis/i,
    leftUpperLeg: /(left|_l_|\.l$|l_).*(up.?leg|thigh)|(up.?leg|thigh).*(left|_l$|\.l$)/i, rightUpperLeg: /(right|_r_|\.r$|r_).*(up.?leg|thigh)|(up.?leg|thigh).*(right|_r$|\.r$)/i,
    leftLowerLeg: /(left|_l_|\.l$|l_).*(lower.?leg|calf|shin|knee)|^leftleg$/i, rightLowerLeg: /(right|_r_|\.r$|r_).*(lower.?leg|calf|shin|knee)|^rightleg$/i,
    leftLowerArm: /(left|_l_|\.l$|l_).*(lower.?arm|forearm)|(lower.?arm|forearm).*(left|_l$|\.l$)/i, rightLowerArm: /(right|_r_|\.r$|r_).*(lower.?arm|forearm)|(lower.?arm|forearm).*(right|_r$|\.r$)/i };

  async function load(gl, buf) {
    const g = parseGLB(buf), J = g.json, ext = J.extensions || {};
    const isV0 = !!ext.VRM, isV1 = !!ext.VRMC_vrm;
    // ---- nœuds
    const nodes = (J.nodes || []).map((n, i) => {
      let t = n.translation || [0, 0, 0], r = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1];
      if (n.matrix) [t, r, s] = decompose(n.matrix);
      return { i, name: n.name || "", t: t.slice(), r: r.slice(), s: s.slice(), r0: r.slice(), t0: t.slice(), s0: s.slice(), children: n.children || [], mesh: n.mesh, skin: n.skin, parent: -1, world: null, wq: null };
    });
    nodes.forEach(n => n.children.forEach(c => { if (nodes[c]) nodes[c].parent = n.i; }));
    const roots = nodes.filter(n => n.parent < 0).map(n => n.i);
    // ---- textures
    const texCache = new Map();
    async function texture(ti) {
      if (ti == null) return null;
      if (texCache.has(ti)) return texCache.get(ti);
      const t = J.textures[ti], src = t.source != null ? t.source : (t.extensions && (t.extensions.KHR_texture_basisu || t.extensions.EXT_texture_webp || {}).source);
      const img = J.images[src];
      let tex = null;
      try {
        const bv = J.bufferViews[img.bufferView];
        const blob = new Blob([g.bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength)], { type: img.mimeType || "image/png" });
        const bmp = await createImageBitmap(blob);
        tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        const smp = (J.samplers || [])[t.sampler] || {};
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, smp.wrapS || gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, smp.wrapT || gl.REPEAT);
      } catch (_) { tex = null; }
      texCache.set(ti, tex);
      return tex;
    }
    // ---- matériaux (MToon approché : ombre en aplat, couleur d'ombre, contour lumineux)
    const v0mat = isV0 ? (ext.VRM.materialProperties || []) : [];
    const mats = await Promise.all((J.materials || []).map(async (m, i) => {
      const pbr = m.pbrMetallicRoughness || {};
      const mt = (m.extensions || {}).VRMC_materials_mtoon || {};
      const p0 = v0mat.find(x => x.name === m.name) || v0mat[i] || {};
      const shade = mt.shadeColorFactor || (p0.vectorProperties && p0.vectorProperties._ShadeColor) || null;
      let alpha = m.alphaMode || "OPAQUE";
      if (p0.keywordMap && p0.keywordMap._ALPHABLEND_ON) alpha = "BLEND"; else if (p0.keywordMap && p0.keywordMap._ALPHATEST_ON) alpha = "MASK";
      const unlit = /unlit|mtoon/i.test(p0.shader || "") || !!(m.extensions || {}).KHR_materials_unlit;
      // VRM 1.0 (glTF) : facteurs de couleur en espace LINÉAIRE ; notre rendu travaille en sRGB comme les textures.
      // Sans conversion, une teinte de cheveux (ex. rose léger) ressort trop saturée (cheveux trop magenta).
      const toS = (c) => c && !isV0 ? c.map((x, k) => k < 3 ? Math.pow(Math.max(0, x), 1 / 2.2) : x) : c;
      return { color: toS(pbr.baseColorFactor) || [1, 1, 1, 1], tex: await texture(pbr.baseColorTexture && pbr.baseColorTexture.index), alpha,
        cut: m.alphaCutoff != null ? m.alphaCutoff : (p0.floatProperties && p0.floatProperties._Cutoff) || 0.5, double: !!m.doubleSided || (p0.floatProperties && p0.floatProperties._CullMode === 0),
        shade: shade ? toS(shade.slice(0, 3)) : null, toon: unlit || !!mt.shadeColorFactor, emissive: toS(m.emissiveFactor) || [0, 0, 0], name: m.name || "" };
    }));
    // ---- maillages
    const meshes = (J.meshes || []).map((me, mi) => {
      const names = (me.extras && me.extras.targetNames) || (me.primitives[0] && me.primitives[0].extras && me.primitives[0].extras.targetNames) || [];
      return { names, weights: new Float32Array(Math.max(names.length, (me.primitives[0] && (me.primitives[0].targets || []).length) || 0)), prims: me.primitives.map(pr => {
        const A = pr.attributes; if (A.POSITION == null) return null;
        const pos = accessor(g, A.POSITION, true), n = pos.length / 3;
        const nor = A.NORMAL != null ? accessor(g, A.NORMAL, true) : new Float32Array(n * 3).fill(0).map((_, k) => k % 3 === 1 ? 1 : 0);
        const uv = A.TEXCOORD_0 != null ? accessor(g, A.TEXCOORD_0, true) : new Float32Array(n * 2);
        const jo = A.JOINTS_0 != null ? accessor(g, A.JOINTS_0, true) : null, we = A.WEIGHTS_0 != null ? accessor(g, A.WEIGHTS_0, true) : null;
        let idx = pr.indices != null ? accessor(g, pr.indices) : null;
        if (!idx) { idx = new Uint32Array(n); for (let k = 0; k < n; k++) idx[k] = k; }
        if (!(idx instanceof Uint32Array)) idx = Uint32Array.from(idx);
        const mk = (data, target = gl.ARRAY_BUFFER, usage = gl.STATIC_DRAW) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, usage); return b; };
        const targets = (pr.targets || []).map(t => t.POSITION != null ? accessor(g, t.POSITION, true) : null);
        return { n, count: idx.length, mat: mats[pr.material] || { color: [0.8, 0.8, 0.8, 1], alpha: "OPAQUE", cut: 0.5, toon: true },
          bPos: mk(pos, gl.ARRAY_BUFFER, targets.length ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW), bNor: mk(nor), bUV: mk(uv),
          bJ: jo ? mk(jo) : null, bW: we ? mk(we) : null, bI: mk(idx, gl.ELEMENT_ARRAY_BUFFER), base: targets.length ? pos : null, targets, work: targets.length ? new Float32Array(pos.length) : null, last: "" };
      }).filter(Boolean) };
    });
    const skins = (J.skins || []).map(s => ({ joints: s.joints, ibm: s.inverseBindMatrices != null ? accessor(g, s.inverseBindMatrices, true) : null }));
    // ---- os humanoïdes
    const bones = {};
    if (isV0) (ext.VRM.humanoid && ext.VRM.humanoid.humanBones || []).forEach(b => { bones[b.bone] = b.node; });
    if (isV1) Object.entries(ext.VRMC_vrm.humanoid && ext.VRMC_vrm.humanoid.humanBones || {}).forEach(([k, v]) => { bones[k] = v.node; });
    for (const k in BONE_RX) if (bones[k] == null) { const n = nodes.find(n => BONE_RX[k].test(n.name.replace(/^mixamorig:?/i, ""))); if (n) bones[k] = n.i; }
    // ---- expressions → liste de (maillage, cible, poids)
    const expr = {};
    const add = (key, mesh, index, weight) => { if (mesh == null || index == null || !meshes[mesh]) return; (expr[key] = expr[key] || []).push({ mesh, index, weight }); };
    if (isV0) (ext.VRM.blendShapeMaster && ext.VRM.blendShapeMaster.blendShapeGroups || []).forEach(gr => {
      const key = VRM0_PRESET[(gr.presetName || "").toLowerCase()] || Object.keys(EXPR_ALIASES).find(k => EXPR_ALIASES[k].test(gr.name || ""));
      if (key) (gr.binds || []).forEach(b => add(key, b.mesh, b.index, (b.weight || 100) / 100));
    });
    if (isV1) { const ex = ext.VRMC_vrm.expressions || {};
      Object.entries(Object.assign({}, ex.preset || {}, ex.custom || {})).forEach(([name, e]) => {
        const key = ({ aa: "aa", ih: "ih", ou: "ou", ee: "ee", oh: "oh", blink: "blink", blinkLeft: "blinkL", blinkRight: "blinkR", happy: "happy", sad: "sad", angry: "angry", surprised: "surprised", relaxed: "relaxed" })[name]
          || Object.keys(EXPR_ALIASES).find(k => EXPR_ALIASES[k].test(name));
        if (key) (e.morphTargetBinds || []).forEach(b => add(key, nodes[b.node] && nodes[b.node].mesh, b.index, b.weight != null ? b.weight : 1));
      }); }
    // Sans VRM (ou expressions manquantes) : on cherche par le nom des morphs
    meshes.forEach((me, mi) => me.names.forEach((nm, ti) => { for (const k in EXPR_ALIASES) if (!expr[k] || !isV0 && !isV1) { if (EXPR_ALIASES[k].test(nm)) add(k, mi, ti, 1); } }));
    if (!expr.blink && expr.blinkL && expr.blinkR) expr.blink = expr.blinkL.concat(expr.blinkR);
    // ---- animations du fichier (idle, danse…) : on joue la plus « repos » en boucle
    const anims = (J.animations || []).map(an => ({ name: an.name || "", channels: an.channels.map(ch => {
      const smp = an.samplers[ch.sampler];
      return { node: ch.target.node, path: ch.target.path, times: accessor(g, smp.input, true), values: accessor(g, smp.output, true), interp: smp.interpolation || "LINEAR" };
    }).filter(c => c.node != null && c.path !== "weights") })).filter(a => a.channels.length);
    anims.forEach(a => { a.dur = Math.max(...a.channels.map(c => c.times[c.times.length - 1] || 0)); });
    const idle = anims.find(a => /idle|breath|stand|repos|wait/i.test(a.name)) || anims.find(a => !/walk|run|jump|attack|die|death|hit|punch|kick/i.test(a.name)) || anims[0] || null;
    // ---- boîte englobante (positions de repos) pour cadrer n'importe quel modèle, quelle que soit son échelle
    const bbox = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] };
    (J.nodes || []).forEach((n, i) => { if (n.mesh == null) return; (J.meshes[n.mesh].primitives || []).forEach(pr => {
      const a = J.accessors[pr.attributes.POSITION]; if (!a || !a.min || !a.max) return;
      // approximatif : on ignore la transformation du nœud pour les maillages avec squelette (déjà en espace modèle)
      for (let k = 0; k < 3; k++) { bbox.min[k] = Math.min(bbox.min[k], a.min[k]); bbox.max[k] = Math.max(bbox.max[k], a.max[k]); }
    }); });
    const lookAtBones = isV0 ? !(ext.VRM.firstPerson && /blendshape/i.test(ext.VRM.firstPerson.lookAtTypeName || "")) : isV1 ? (ext.VRMC_vrm.lookAt || {}).type !== "expression" : true;
    const meta = isV0 ? (ext.VRM.meta || {}) : isV1 ? (ext.VRMC_vrm.meta || {}) : {};
    // ---- physique des cheveux, jupes, rubans (spring bones VRM 0 et 1)
    const springs = [];
    try {
      const v3 = (o, d) => o ? (Array.isArray(o) ? o.slice(0, 3) : [o.x || 0, o.y || 0, o.z || 0]) : d;
      if (isV0 && ext.VRM.secondaryAnimation) {
        const sa = ext.VRM.secondaryAnimation;
        const cgs = (sa.colliderGroups || []).map(cg => (cg.colliders || []).map(c => ({ node: cg.node, offset: v3(c.offset, [0, 0, 0]), radius: c.radius || 0 })));
        (sa.boneGroups || []).forEach(bg => {
          const prm = { stiffness: bg.stiffiness ?? bg.stiffness ?? 1, gravity: bg.gravityPower || 0, gdir: v3(bg.gravityDir, [0, -1, 0]), drag: bg.dragForce ?? 0.4, hit: bg.hitRadius || 0.02 };
          const cols = (bg.colliderGroups || []).flatMap(i => cgs[i] || []);
          // VRM 0 : chaque os listé est la racine d'une chaîne qui suit tous ses descendants
          (bg.bones || []).forEach(root => { const walk = (i) => { (nodes[i] && nodes[i].children || []).forEach(c => { springs.push(Object.assign({ node: c, cols }, prm)); walk(c); }); }; springs.push(Object.assign({ node: root, cols }, prm)); walk(root); });
        });
      } else if (ext.VRMC_springBone) {
        const sb = ext.VRMC_springBone, colliders = (sb.colliders || []).map(c => { const sh = c.shape || {}; const sp = sh.sphere || sh.capsule || {}; return { node: c.node, offset: v3(sp.offset, [0, 0, 0]), radius: sp.radius || 0 }; });
        const groups = (sb.colliderGroups || []).map(g2 => (g2.colliders || []).map(i => colliders[i]).filter(Boolean));
        (sb.springs || []).forEach(spg => {
          const cols = (spg.colliderGroups || []).flatMap(i => groups[i] || []);
          (spg.joints || []).forEach(j => springs.push({ node: j.node, cols, stiffness: j.stiffness ?? 1, gravity: j.gravityPower || 0, gdir: v3(j.gravityDir, [0, -1, 0]), drag: j.dragForce ?? 0.4, hit: j.hitRadius || 0.02 }));
        });
      }
    } catch (_) {}
    return { nodes, roots, meshes, skins, bones, expr, isV0, isV1, lookAtBones, idle, bbox, springs,
      info: { title: meta.title || meta.name || "", author: meta.author || (meta.authors || []).join(", "), version: isV0 ? "VRM 0.x" : isV1 ? "VRM 1.0" : "glTF / GLB",
        license: meta.licenseName || meta.licenseUrl || meta.commercialUsageName || "", bones: Object.keys(bones).filter(k => bones[k] != null), expr: Object.keys(expr),
        anim: idle ? (idle.name || "animation") : "", anims: anims.length } };
  }


  // ---- animations importées (.vrma, ou .glb/.gltf binaire d'un squelette humanoïde, Mixamo compris) ----
  // Les rotations sont ramenées dans « l'espace normalisé » (T-pose, axes du monde) : elles s'appliquent ensuite à
  // n'importe quel personnage, quelles que soient les orientations de ses os.
  const HUM_PARENT = { spine: "hips", chest: "spine", upperChest: "chest", neck: "upperChest|chest", head: "neck",
    leftShoulder: "upperChest|chest", leftUpperArm: "leftShoulder|upperChest|chest", leftLowerArm: "leftUpperArm", leftHand: "leftLowerArm",
    rightShoulder: "upperChest|chest", rightUpperArm: "rightShoulder|upperChest|chest", rightLowerArm: "rightUpperArm", rightHand: "rightLowerArm",
    leftUpperLeg: "hips", leftLowerLeg: "leftUpperLeg", leftFoot: "leftLowerLeg", rightUpperLeg: "hips", rightLowerLeg: "rightUpperLeg", rightFoot: "rightLowerLeg" };
  const CLIP_BONES = ["hips", "spine", "chest", "upperChest", "neck", "head", "leftShoulder", "leftUpperArm", "leftLowerArm", "leftHand",
    "rightShoulder", "rightUpperArm", "rightLowerArm", "rightHand", "leftUpperLeg", "leftLowerLeg", "leftFoot", "rightUpperLeg", "rightLowerLeg", "rightFoot"];
  const MIXAMO = { Hips: "hips", Spine: "spine", Spine1: "chest", Spine2: "upperChest", Neck: "neck", Head: "head", LeftShoulder: "leftShoulder",
    LeftArm: "leftUpperArm", LeftForeArm: "leftLowerArm", LeftHand: "leftHand", RightShoulder: "rightShoulder", RightArm: "rightUpperArm",
    RightForeArm: "rightLowerArm", RightHand: "rightHand", LeftUpLeg: "leftUpperLeg", LeftLeg: "leftLowerLeg", LeftFoot: "leftFoot",
    RightUpLeg: "rightUpperLeg", RightLeg: "rightLowerLeg", RightFoot: "rightFoot" };
  function parseClip(buf, name) {
    const g = parseGLB(buf), J = g.json, nodes = J.nodes || [];
    if (!(J.animations || []).length) throw new Error("Ce fichier ne contient aucune animation.");
    // os humanoïdes : extension VRMA, sinon noms Mixamo, sinon noms reconnus
    const bone = {};
    const vrma = J.extensions && J.extensions.VRMC_vrm_animation;
    if (vrma && vrma.humanoid) Object.entries(vrma.humanoid.humanBones || {}).forEach(([k, v]) => { bone[v.node] = k; });
    else nodes.forEach((n, i) => { const nm = (n.name || "").replace(/^mixamorig\d*:?/i, ""); const k = MIXAMO[nm] || Object.keys(BONE_RX).find(b => BONE_RX[b].test(nm)); if (k && !Object.values(bone).includes(k)) bone[i] = k; });
    if (Object.keys(bone).length < 6) throw new Error("Squelette humanoïde non reconnu (il faut un .vrma ou un squelette Mixamo / VRM).");
    // rotations de repos dans le monde (pour ramener chaque piste dans l'espace normalisé)
    const parent = {}; nodes.forEach((n, i) => (n.children || []).forEach(c => { parent[c] = i; }));
    const wq = {}; const W = (i) => { if (wq[i]) return wq[i]; const r = nodes[i].rotation || [0, 0, 0, 1]; return (wq[i] = parent[i] != null ? Q.mul(W(parent[i]), r) : r.slice()); };
    const an = J.animations[0], tracks = {};
    let dur = 0, hipsT = null;
    an.channels.forEach(ch => {
      const k = bone[ch.target.node]; if (!k) return;
      const smp = an.samplers[ch.sampler], times = accessor(g, smp.input, true), vals = accessor(g, smp.output, true);
      dur = Math.max(dur, times[times.length - 1] || 0);
      if (ch.target.path === "rotation") {
        const ni = ch.target.node, pw = parent[ni] != null ? W(parent[ni]) : [0, 0, 0, 1], bw = W(ni);
        const cubic = smp.interpolation === "CUBICSPLINE", stride = cubic ? 12 : 4, off = cubic ? 4 : 0, out = new Float32Array(times.length * 4);
        for (let f = 0; f < times.length; f++) {
          const q = [vals[f * stride + off], vals[f * stride + off + 1], vals[f * stride + off + 2], vals[f * stride + off + 3]];
          const nq = Q.mul(Q.mul(pw, q), Q.inv(bw));   // local animé → rotation normalisée (T-pose, axes du monde)
          out.set(nq, f * 4);
        }
        tracks[k] = { node: -1, path: "rotation", times, values: out, interp: smp.interpolation === "STEP" ? "STEP" : "LINEAR" };
      } else if (ch.target.path === "translation" && k === "hips") {
        hipsT = { node: -1, path: "translation", times, values: vals, interp: smp.interpolation || "LINEAR" };
      }
    });
    if (!Object.keys(tracks).length) throw new Error("Aucune rotation d'os humanoïde dans cette animation.");
    let y0 = null; if (hipsT) y0 = hipsT.values[1];
    return { name: name || an.name || "animation", dur: dur || 1, tracks, hipsT, hipsY0: y0, bones: Object.keys(tracks).length };
  }

  function sample(ch, t) {
    const T = ch.times, n = ch.path === "rotation" ? 4 : 3, cubic = ch.interp === "CUBICSPLINE", stride = cubic ? n * 3 : n, off = cubic ? n : 0;
    let i = 0; while (i < T.length - 2 && t > T[i + 1]) i++;
    const t0 = T[i], t1 = T[Math.min(i + 1, T.length - 1)], f = ch.interp === "STEP" || t1 === t0 ? 0 : Math.max(0, Math.min(1, (t - t0) / (t1 - t0)));
    const a = [], b = [];
    for (let k = 0; k < n; k++) { a.push(ch.values[i * stride + off + k]); b.push(ch.values[Math.min(i + 1, T.length - 1) * stride + off + k]); }
    if (n === 4) {   // interpolation sphérique simplifiée (nlerp)
      let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]; const sg = d < 0 ? -1 : 1;
      const q = a.map((v, k) => v * (1 - f) + b[k] * sg * f), l = Math.hypot(...q) || 1; return q.map(v => v / l);
    }
    return a.map((v, k) => v * (1 - f) + b[k] * f);
  }
  // Boîte englobante réelle d'un .glb (transformations des nœuds comprises), sans carte graphique : pour placer un objet
  function bounds(buf) {
    const J = parseGLB(buf).json, nodes = J.nodes || [];
    const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
    const kids = new Set(); nodes.forEach(n => (n.children || []).forEach(c => kids.add(c)));
    const scene = (J.scenes && J.scenes[J.scene || 0] && J.scenes[J.scene || 0].nodes) || nodes.map((_, i) => i).filter(i => !kids.has(i));
    const visit = (i, pm) => {
      const n = nodes[i]; if (!n) return;
      let local; if (n.matrix) local = Float32Array.from(n.matrix); else local = trs(n.translation || [0, 0, 0], n.rotation || [0, 0, 0, 1], n.scale || [1, 1, 1]);
      const w = pm ? mul(pm, local) : Float32Array.from(local);
      if (n.mesh != null && J.meshes[n.mesh]) (J.meshes[n.mesh].primitives || []).forEach(pr => {
        const a = J.accessors[pr.attributes.POSITION]; if (!a || !a.min || !a.max) return;
        for (let k = 0; k < 8; k++) {
          const v = [k & 1 ? a.max[0] : a.min[0], k & 2 ? a.max[1] : a.min[1], k & 4 ? a.max[2] : a.min[2]];
          for (let c = 0; c < 3; c++) { const x = w[c] * v[0] + w[4 + c] * v[1] + w[8 + c] * v[2] + w[12 + c]; if (x < min[c]) min[c] = x; if (x > max[c]) max[c] = x; }
        }
      });
      (n.children || []).forEach(c => visit(c, w));
    };
    scene.forEach(i => visit(i, null));
    return { min, max };
  }
  // Fiche d'un personnage, sans carte graphique : ce qu'il sait faire avec l'IA (lèvres, regard, clignements, émotions,
  // physique des cheveux), poids et complexité
  function analyze(buf) {
    const g = parseGLB(buf), J = g.json, ext = J.extensions || {};
    const isV0 = !!ext.VRM, isV1 = !!ext.VRMC_vrm;
    const bones = {};
    if (isV0) (ext.VRM.humanoid && ext.VRM.humanoid.humanBones || []).forEach(b => { bones[b.bone] = b.node; });
    if (isV1) Object.entries(ext.VRMC_vrm.humanoid && ext.VRMC_vrm.humanoid.humanBones || {}).forEach(([k, v]) => { bones[k] = v.node; });
    if (!isV0 && !isV1) (J.nodes || []).forEach((n, i) => { for (const k in BONE_RX) if (bones[k] == null && BONE_RX[k].test(n.name || "")) bones[k] = i; });
    const ex = new Set();
    if (isV0) ((ext.VRM.blendShapeMaster || {}).blendShapeGroups || []).forEach(gp => { const k = VRM0_PRESET[(gp.presetName || "").toLowerCase()] || null; if (k && (gp.binds || []).length) ex.add(k); });
    if (isV1) { const pr = (ext.VRMC_vrm.expressions || {}).preset || {}; Object.keys(pr).forEach(k => ex.add({ blinkLeft: "blinkL", blinkRight: "blinkR" }[k] || k)); }
    (J.meshes || []).forEach(me => { const names = (me.extras && me.extras.targetNames) || (me.primitives[0] && me.primitives[0].extras && me.primitives[0].extras.targetNames) || [];
      names.forEach(nm => { for (const k in EXPR_ALIASES) if (EXPR_ALIASES[k].test(nm)) ex.add(k); }); });
    let springs = 0;
    if (isV0 && ext.VRM.secondaryAnimation) (ext.VRM.secondaryAnimation.boneGroups || []).forEach(bg => springs += (bg.bones || []).length);
    if (ext.VRMC_springBone) (ext.VRMC_springBone.springs || []).forEach(sp => springs += (sp.joints || []).length);
    let tris = 0; (J.meshes || []).forEach(me => (me.primitives || []).forEach(pr => { const a = J.accessors[pr.indices != null ? pr.indices : pr.attributes.POSITION]; if (a) tris += Math.floor(a.count / 3); }));
    const lips = ["aa", "ih", "ou", "ee", "oh"].filter(k => ex.has(k));
    const emo = ["happy", "sad", "angry", "surprised", "relaxed"].filter(k => ex.has(k));
    const meta = isV0 ? ext.VRM.meta || {} : isV1 ? ext.VRMC_vrm.meta || {} : {};
    return { kind: isV0 ? "VRM 0.x" : isV1 ? "VRM 1.0" : "GLB", bones: Object.keys(bones).length, head: bones.head != null,
      eyes: bones.leftEye != null && bones.rightEye != null, arms: bones.leftUpperArm != null && bones.rightUpperArm != null, legs: bones.leftUpperLeg != null && bones.rightUpperLeg != null,
      lips, blink: ex.has("blink") || (ex.has("blinkL") && ex.has("blinkR")), emotions: emo, springs, tris, textures: (J.images || []).length, materials: (J.materials || []).length,
      animations: (J.animations || []).length, author: meta.author || (meta.authors || []).join(", ") || "", license: meta.licenseName || meta.licenseUrl || meta.otherLicenseUrl || "",
      title: meta.title || meta.name || "", version: meta.version || "" };
  }
  // Hauteur de la surface au milieu d'un meuble (matelas, assise, plateau) : point le plus haut parmi les sommets situés
  // dans la zone centrale (fraction f de la largeur et de la profondeur) — les montants, dossiers et têtes de lit sont exclus
  function surface(buf, f = 0.35, dz = 0) {
    const g = parseGLB(buf), J = g.json, nodes = J.nodes || [], bb = bounds(buf);
    const cx = (bb.min[0] + bb.max[0]) / 2, cz = (bb.min[2] + bb.max[2]) / 2 + dz * (bb.max[2] - bb.min[2]);
    const hx = (bb.max[0] - bb.min[0]) * f / 2, hz = (bb.max[2] - bb.min[2]) * f / 2;
    let top = -1e9;
    const kids = new Set(); nodes.forEach(n => (n.children || []).forEach(c => kids.add(c)));
    const scene = (J.scenes && J.scenes[J.scene || 0] && J.scenes[J.scene || 0].nodes) || nodes.map((_, i) => i).filter(i => !kids.has(i));
    const visit = (i, pm) => {
      const n = nodes[i]; if (!n) return;
      const local = n.matrix ? Float32Array.from(n.matrix) : trs(n.translation || [0, 0, 0], n.rotation || [0, 0, 0, 1], n.scale || [1, 1, 1]);
      const w = pm ? mul(pm, local) : Float32Array.from(local);
      if (n.mesh != null && J.meshes[n.mesh]) (J.meshes[n.mesh].primitives || []).forEach(pr => {
        if (pr.attributes.POSITION == null) return;
        const P = accessor(g, pr.attributes.POSITION, true);
        for (let k = 0; k < P.length; k += 3) {
          const x = w[0] * P[k] + w[4] * P[k + 1] + w[8] * P[k + 2] + w[12], y = w[1] * P[k] + w[5] * P[k + 1] + w[9] * P[k + 2] + w[13], z = w[2] * P[k] + w[6] * P[k + 1] + w[10] * P[k + 2] + w[14];
          if (Math.abs(x - cx) <= hx && Math.abs(z - cz) <= hz && y > top) top = y;
        }
      });
      (n.children || []).forEach(c => visit(c, w));
    };
    scene.forEach(i => visit(i, null));
    return top > -1e8 ? top - bb.min[1] : bb.max[1] - bb.min[1];
  }
  // ---------------------------------------------------------------- rendu
  function vsrc(NJ) { return `#version 300 es
    in vec3 p; in vec3 n; in vec2 uv; in vec4 j; in vec4 w;
    uniform mat4 uVP, uM; uniform bool uSkin; uniform mat4 uJ[${NJ}];
    out vec3 vN; out vec2 vUV; out vec3 vW;
    void main(){ mat4 sk = uM; if (uSkin) { sk = w.x*uJ[int(j.x)] + w.y*uJ[int(j.y)] + w.z*uJ[int(j.z)] + w.w*uJ[int(j.w)]; float s = w.x+w.y+w.z+w.w; if (s < 0.01) sk = uM; }
      vec4 wp = sk * vec4(p, 1.0); vW = wp.xyz; vN = mat3(sk) * n; vUV = uv; gl_Position = uVP * wp; }`; }
  const FS = `#version 300 es
    precision highp float; in vec3 vN; in vec2 vUV; in vec3 vW; out vec4 o;
    uniform sampler2D tex; uniform bool uTex, uToon; uniform vec4 uC; uniform float uCut; uniform vec3 uL, uCam, uShade, uRim, uLC, uEm; uniform int uMode;
    uniform float uHQ; uniform vec3 uLampP, uLampC;
    void main(){ vec4 b = uC * (uTex ? texture(tex, vUV) : vec4(1.0));
      if (uMode == 1 && b.a < uCut) discard;
      vec3 N = normalize(vN); vec3 V = normalize(uCam - vW); if (!gl_FrontFacing) N = -N;
      float d = dot(N, uL);
      // lampe de la chambre (lumière chaude qui décroît avec la distance)
      vec3 Lp = uLampP - vW; float dist = max(length(Lp), 0.05); float lw = max(dot(N, Lp / dist), 0.0) / (1.0 + dist * dist * 0.35);
      vec3 col;
      if (uToon) { float lit = smoothstep(-0.1, 0.15, d); col = mix(b.rgb * uShade, b.rgb, lit) * uLC + b.rgb * uLampC * lw * 0.5; }
      else if (uHQ > 0.5) {
        // rendu « haute qualité » : ciel/sol (hémisphère), soleil, reflets doux, lampe
        vec3 hemi = mix(vec3(0.30, 0.28, 0.33), vec3(0.50, 0.52, 0.58), N.y * 0.5 + 0.5);
        vec3 H = normalize(uL + V); float sp = pow(max(dot(N, H), 0.0), 40.0) * 0.10;
        col = b.rgb * (hemi * uLC + max(d, 0.0) * 0.62 * uLC + uLampC * lw * 1.3) + sp * uLC;
      }
      else { col = b.rgb * (0.45 + 0.65 * max(d, 0.0)) * uLC + b.rgb * uLampC * lw; }
      col += uRim * pow(1.0 - max(dot(N, V), 0.0), 4.0) * 0.35 + uEm;
      if (uHQ > 0.5) col = col * (1.0 + col * 0.08) / (1.0 + col * 0.32) * 1.18;   // courbe de tons douce (pas de blancs brûlés)
      o = vec4(col, uMode == 2 ? b.a : 1.0); }`;

  function View(canvas, buf, opts) {
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: false });
    if (!gl) throw new Error("WebGL 2 indisponible : impossible d'afficher un modèle importé.");
    const maxV = gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS);
    const NJ = Math.max(32, Math.min(256, Math.floor((maxV - 40) / 4)));
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, vsrc(NJ))); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
    gl.bindAttribLocation(pr, 0, "p"); gl.linkProgram(pr); gl.useProgram(pr);
    const U = {}; ["uVP", "uM", "uSkin", "uJ", "tex", "uTex", "uToon", "uC", "uCut", "uL", "uCam", "uShade", "uRim", "uLC", "uEm", "uMode", "uHQ", "uLampP", "uLampC"].forEach(k => U[k] = gl.getUniformLocation(pr, k));
    const L = {}; ["p", "n", "uv", "j", "w"].forEach(k => L[k] = gl.getAttribLocation(pr, k));
    let M = null, alive = true, raf = 0, last = performance.now(), err = null, frames = 0;
    const ready = load(gl, buf).then(m => { M = m; prepare(); return m.info; }).catch(e => { err = e; throw e; });
    let rootQ = [0, 0, 0, 1], baseRootQ = [0, 0, 0, 1], lastFlip = false, restWorldQ = [], cam = null, restHead = [0, 1.4, 0], tooMany = false;
    // Caméra libre : glisser pour tourner autour du personnage, molette pour zoomer, clic droit (ou Maj) + glisser pour
    // monter / descendre. Elle revient doucement de face après quelques secondes sans toucher (désactivable : opts.orbit=false).
    const orb = { yaw: 0, pitch: 0, zoom: 1, pan: 0, t: 0 };
    // Chambre 3D (opts.room) : position, orientation et pose du personnage dans une pièce meublée
    let rootT = [0, 0, 0], ext = null, wasRoom = false, roomGeo = null, roomSc = 1;
    if (opts.orbit !== false) {
      let d = null;
      canvas.style.touchAction = "none";
      canvas.addEventListener("contextmenu", (e) => e.preventDefault());
      canvas.addEventListener("pointerdown", (e) => { d = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey, moved: false }; canvas._dragMoved = false; try { canvas.setPointerCapture(e.pointerId); } catch (_) {} });
      canvas.addEventListener("pointermove", (e) => {
        if (!d) return;
        const dx = e.clientX - d.x, dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY;
        if (Math.abs(dx) + Math.abs(dy) > 0) { d.moved = true; canvas._dragMoved = true; }
        if (d.pan) orb.pan = Math.max(-1.2, Math.min(1.2, orb.pan + dy * 0.004));
        else { orb.yaw += dx * 0.01; orb.pitch = Math.max(-0.7, Math.min(0.9, orb.pitch + dy * 0.006)); }
        orb.t = performance.now();
      });
      const up = () => { d = null; };
      canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
      canvas.addEventListener("wheel", (e) => { e.preventDefault(); orb.zoom = Math.max(0.35, Math.min(4, orb.zoom * Math.exp(-e.deltaY * 0.0012))); orb.t = performance.now(); }, { passive: false });
      canvas.addEventListener("dblclick", () => { orb.yaw = orb.pitch = orb.pan = 0; orb.zoom = 1; });
    }
    function worldPass(useRest) {
      const W = [];
      const visit = (i, parentM, parentQ) => {
        const n = M.nodes[i];
        const r = useRest ? n.r0 : n.r;
        const local = trs(n.t, r, n.s);
        n.world = parentM ? mul(parentM, local) : mul(trs(rootT, rootQ, [1, 1, 1]), local);
        n.wq = Q.mul(parentQ, r);
        n.children.forEach(c => visit(c, n.world, n.wq));
      };
      M.roots.forEach(i => visit(i, null, rootQ));
      return W;
    }
    const pos = (n) => [n.world[12], n.world[13], n.world[14]];
    function prepare() {
      rootQ = M.isV0 ? Q.axis([0, 1, 0], Math.PI) : [0, 0, 0, 1];   // VRM 0 regarde vers -Z : on le retourne
      worldPass(true);
      // Modèles GLB quelconques : s'il a son bras gauche du côté -X, il nous tourne le dos → on le retourne
      if (!M.isV0 && !M.isV1) {
        const L = M.nodes[M.bones.leftUpperArm], R = M.nodes[M.bones.rightUpperArm];
        if (L && R && L.world[12] < R.world[12] - 1e-4) { rootQ = Q.axis([0, 1, 0], Math.PI); worldPass(true); M.autoFlipped = true; }
      }
      baseRootQ = rootQ.slice();
      restWorldQ = M.nodes.map(n => n.wq.slice());
      const head = M.nodes[M.bones.head];
      restHead = head ? pos(head) : [0, 1.4, 0];
      tooMany = M.skins.some(s => s.joints.length > NJ);
      { const P = (k) => M.bones[k] != null && M.nodes[M.bones[k]] ? pos(M.nodes[M.bones[k]]) : null;
        const hp = P("hips"), ul = P("leftUpperLeg"), ll = P("leftLowerLeg"), ft = P("leftFoot");
        const d3 = (a, b) => a && b ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) : 0;
        const sc0 = Math.max(0.2, restHead[1] / 1.45);
        M.rig = { hipsY: hp ? hp[1] : 0.9 * sc0, thigh: d3(ul, ll) || 0.42 * sc0, shin: d3(ll, ft) || 0.42 * sc0, sc: sc0 }; }
      // bras le long du corps si le modèle est en T-pose (on calcule la rotation dans l'espace du monde)
      M.armFix = {};
      ["left", "right"].forEach(side => {
        const up = M.nodes[M.bones[side + "UpperArm"]], low = M.nodes[M.bones[side + "LowerArm"]];
        if (!up || !low) return;
        const a = pos(up), b = pos(low), d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1;
        const dir = d.map(v => v / l);
        if (dir[1] > -0.5) {   // presque horizontal : on l'abaisse à ~70° sous l'horizontale
          const target = [Math.sign(dir[0] || 1) * Math.cos(1.2), -Math.sin(1.2), 0.08];
          const axis = [dir[1] * target[2] - dir[2] * target[1], dir[2] * target[0] - dir[0] * target[2], dir[0] * target[1] - dir[1] * target[0]];
          const ang = Math.acos(Math.max(-1, Math.min(1, dir[0] * target[0] + dir[1] * target[1] + dir[2] * target[2])));
          M.armFix[side] = Q.axis(axis, ang);
        }
      });
    }
    // rotation exprimée dans l'espace du monde → rotation locale de l'os
    function applyWorldRot(boneIdx, qWorld) {
      const n = M.nodes[boneIdx]; if (!n) return;
      const pq = n.parent >= 0 ? (curWorldQ[n.parent] || restWorldQ[n.parent]) : rootQ;
      n.r = Q.mul(Q.mul(Q.mul(Q.inv(pq), qWorld), pq), n.r);
    }
    let curWorldQ = [], animT = 0;
    function setExpr(weights) {
      // remise à zéro puis cumul (plusieurs expressions peuvent viser le même morph)
      M.meshes.forEach(me => me.weights.fill(0));
      for (const k in weights) { const w = weights[k]; if (!w || !M.expr[k]) continue;
        M.expr[k].forEach(b => { const me = M.meshes[b.mesh]; if (b.index < me.weights.length) me.weights[b.index] = Math.min(1, me.weights[b.index] + w * b.weight); }); }
      M.meshes.forEach(me => me.prims.forEach(p => {
        if (!p.base) return;
        const key = Array.from(me.weights, x => x.toFixed(2)).join(",");
        if (key === p.last) return; p.last = key;
        p.work.set(p.base);
        for (let t = 0; t < p.targets.length; t++) { const w = me.weights[t], d = p.targets[t]; if (!w || !d) continue; for (let k = 0; k < d.length; k++) p.work[k] += d[k] * w; }
        gl.bindBuffer(gl.ARRAY_BUFFER, p.bPos); gl.bufferSubData(gl.ARRAY_BUFFER, 0, p.work);
      }));
    }
    // ---- spring bones : chaque os « ressort » garde la direction de sa queue, tirée par l'inertie, la raideur et la gravité,
    // et repoussée par les sphères de collision (tête, corps). Cheveux, jupes et rubans bougent avec les mouvements.
    let springState = null;
    const v3sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], v3add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], v3mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
    const v3len = (a) => Math.hypot(a[0], a[1], a[2]) || 1e-9, v3norm = (a) => v3mul(a, 1 / v3len(a));
    function fromTo(a, b) {   // quaternion qui tourne la direction a vers b
      const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      if (d > 0.999999) return [0, 0, 0, 1];
      if (d < -0.999999) { const ax = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]; return Q.axis([a[1] * ax[2] - a[2] * ax[1], a[2] * ax[0] - a[0] * ax[2], a[0] * ax[1] - a[1] * ax[0]], Math.PI); }
      const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], w = 1 + d, l = Math.hypot(c[0], c[1], c[2], w);
      return [c[0] / l, c[1] / l, c[2] / l, w / l];
    }
    function springInit() {
      const st = [];
      (M.springs || []).forEach(sp => {
        const n = M.nodes[sp.node]; if (!n || n.parent < 0) return;
        const child = n.children.length ? M.nodes[n.children[0]] : null;
        // direction et longueur de la « queue » : vers le premier enfant, sinon prolongement de 7 cm dans l'axe de l'os
        let axisL = child ? child.t0.slice() : v3mul(v3norm(n.t0), 0.07);
        if (v3len(axisL) < 1e-5) axisL = [0, -0.07, 0];
        const head = pos(n), wq = n.wq, tailW = v3add(head, Q.rot(wq, axisL));
        st.push({ sp, n, axisL: v3norm(axisL), len: v3len(Q.rot(wq, axisL)), cur: tailW, prev: tailW.slice() });
      });
      springState = st;
    }
    function springStep(dt) {
      if (!M.springs || !M.springs.length) return;
      if (!springState) springInit();
      dt = Math.max(0.001, Math.min(1 / 30, dt));
      springState.forEach(j => {
        const n = j.n, par = M.nodes[n.parent];
        // monde du nœud avec sa rotation de repos sous le parent (déjà à jour)
        const local = trs(n.t, n.r0, n.s), W = mul(par.world, local), head = [W[12], W[13], W[14]];
        const restQ = Q.mul(par.wq, n.r0), restDir = Q.rot(restQ, j.axisL);
        const inertia = v3mul(v3sub(j.cur, j.prev), 1 - j.sp.drag);
        let next = v3add(v3add(v3add(j.cur, inertia), v3mul(restDir, j.sp.stiffness * dt)), v3mul(j.sp.gdir, j.sp.gravity * dt));
        next = v3add(head, v3mul(v3norm(v3sub(next, head)), j.len));
        for (const c of j.sp.cols) {
          const cn = M.nodes[c.node]; if (!cn || !cn.world) continue;
          const cw = cn.world, cc = [cw[0] * c.offset[0] + cw[4] * c.offset[1] + cw[8] * c.offset[2] + cw[12], cw[1] * c.offset[0] + cw[5] * c.offset[1] + cw[9] * c.offset[2] + cw[13], cw[2] * c.offset[0] + cw[6] * c.offset[1] + cw[10] * c.offset[2] + cw[14]];
          const d = v3sub(next, cc), r = c.radius + j.sp.hit, dl = v3len(d);
          if (dl < r) { next = v3add(cc, v3mul(d, r / dl)); next = v3add(head, v3mul(v3norm(v3sub(next, head)), j.len)); }
        }
        j.prev = j.cur; j.cur = next;
        const q = fromTo(v3norm(restDir), v3norm(v3sub(next, head)));
        n.r = Q.mul(Q.mul(Q.mul(Q.inv(par.wq), q), par.wq), n.r0);
        n.world = mul(par.world, trs(n.t, n.r, n.s)); n.wq = Q.mul(par.wq, n.r);
      });
      worldPass(false);
    }
    let lastSpringT = 0;

    // Gestes du personnage dans la chambre (rotations ajoutées par-dessus la pose de repos, bras déjà baissés)
    function roomPose(st, qx, qy, qz, tt) {
      const B = M.bones, R = (k, q) => { if (B[k] != null) applyWorldRot(B[k], q); };
      const legs = (lu, ru, ll, rl) => { R("leftUpperLeg", qx(lu)); R("rightUpperLeg", qx(ru)); R("leftLowerLeg", qx(ll)); R("rightLowerLeg", qx(rl)); };
      const ph = st.phase || 0, g = st.gesture || "";
      if (st.pose === "marche") {
        const a = Math.sin(ph), k = 0.5;
        legs(-a * k, a * k, Math.max(0, a) * 0.7, Math.max(0, -a) * 0.7);
        R("leftUpperArm", qx(a * 0.35)); R("rightUpperArm", qx(-a * 0.35));
      }
      if (st.pose === "assis") {
        legs(-1.45, -1.45, 1.45, 1.45);
        R("spine", qx(0.08));
      }
      if (g === "saluer") { R("rightUpperArm", qz(-2.25)); R("rightLowerArm", qz(-0.4 + Math.sin(tt * 9) * 0.35)); }
      if (g === "s_etirer") { const k = 0.5 + 0.5 * Math.sin(tt * 1.2); R("leftUpperArm", qz(2.6 * k + 0.2)); R("rightUpperArm", qz(-2.6 * k - 0.2)); R("spine", qx(-0.12 * k)); }
      if (g === "danser") {
        const b = tt * 4.2;
        R("hips", qz(Math.sin(b) * 0.12)); R("spine", qz(-Math.sin(b) * 0.1)); R("chest", qy(Math.sin(b * 0.5) * 0.25));
        R("leftUpperArm", qz(1.3 + Math.sin(b) * 0.6)); R("rightUpperArm", qz(-1.3 + Math.sin(b) * 0.6));
        R("leftLowerArm", qz(0.6)); R("rightLowerArm", qz(-0.6));
        legs(-Math.max(0, Math.sin(b)) * 0.25, -Math.max(0, -Math.sin(b)) * 0.25, Math.max(0, Math.sin(b)) * 0.45, Math.max(0, -Math.sin(b)) * 0.45);
      }
      if (g === "reflechir") { R("rightUpperArm", qx(-0.9)); R("rightLowerArm", qx(-1.9)); R("leftUpperArm", qx(-0.35)); R("leftLowerArm", qz(1.2)); R("head", qz(0.12)); }
      if (g === "ordinateur") { const j = Math.sin(tt * 11) * 0.04; R("leftUpperArm", qx(-0.75)); R("rightUpperArm", qx(-0.75)); R("leftLowerArm", qx(-0.8 + j)); R("rightLowerArm", qx(-0.8 - j)); }
      if (g === "lire") { R("leftUpperArm", qx(-0.55)); R("rightUpperArm", qx(-0.55)); R("leftLowerArm", qx(-1.25)); R("rightLowerArm", qx(-1.25)); R("neck", qx(0.28)); }
      if (g === "arroser") { R("rightUpperArm", qx(-0.95)); R("rightLowerArm", qx(-0.2)); R("spine", qx(0.15)); R("neck", qx(0.25)); }
      if (g === "ranger") { const k = Math.sin(tt * 1.6); R("leftUpperArm", qx(-1.5 - k * 0.3)); R("rightUpperArm", qx(-1.2 + k * 0.3)); R("leftLowerArm", qx(-0.4)); R("rightLowerArm", qx(-0.4)); }
    }

    // ---- la pièce : boîtes colorées (sol, murs, lit, bureau, fenêtre…), construites une fois
    function boxGeo(list) {
      const out = [];
      list.forEach(b => {
        const [cx, cy, cz] = b.c, [sx, sy, sz] = b.s.map(v => v / 2);
        const P = [], N = [], I = [], UV = [], tile = b.tile || 0;
        const faces = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, -1]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [0, 0, -1], [1, 0, 0]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]];
        faces.forEach(([n, u, v]) => {
          const base = P.length / 3;
          const ext3 = (vec) => [vec[0] * sx, vec[1] * sy, vec[2] * sz];
          const nn = ext3(n), uu = ext3(u), vv = ext3(v);
          const ul = Math.hypot(...uu) * 2, vl = Math.hypot(...vv) * 2;
          [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, bb]) => { P.push(cx + nn[0] + uu[0] * a + vv[0] * bb, cy + nn[1] + uu[1] * a + vv[1] * bb, cz + nn[2] + uu[2] * a + vv[2] * bb); N.push(...n);
            UV.push(tile ? (a + 1) / 2 * ul / tile : 0, tile ? (bb + 1) / 2 * vl / tile : 0); });
          I.push(base, base + 1, base + 2, base, base + 2, base + 3, base, base + 2, base + 1, base, base + 3, base + 2);
        });
        out.push({ P: new Float32Array(P), N: new Float32Array(N), UV: new Float32Array(UV), I: new Uint32Array(I), color: b.col, em: b.em || null, alpha: b.alpha || 1, key: b.key || "", texKey: b.tex || "" });
      });
      return out;
    }
    function upload(geo) {
      const mk = (data, target = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
      return geo.map(g => ({ bPos: mk(g.P), bNor: mk(g.N), bUV: g.UV ? mk(g.UV) : null, bI: mk(g.I, gl.ELEMENT_ARRAY_BUFFER), count: g.I.length, color: g.color, em: g.em, alpha: g.alpha, key: g.key, texKey: g.texKey || "" }));
    }
    // Objets réels (modèles .glb du marketplace) posés dans la chambre : chargés une fois par vue, dessinés en pose fixe
    const props = new Map();
    function propModel(pr) {
      let e = props.get(pr.id);
      if (e && e.buf === pr.buf) return e.state === "ready" ? e.P : null;
      e = { buf: pr.buf, state: "loading", P: null }; props.set(pr.id, e);
      load(gl, pr.buf).then(P => {
        const visit = (i, pm) => { const n = P.nodes[i]; const w = pm ? mul(pm, trs(n.t, n.r, n.s)) : trs(n.t, n.r, n.s); n.world = w; n.children.forEach(c => visit(c, w)); };
        P.roots.forEach(i => visit(i, null));
        e.P = P; e.state = "ready";
      }).catch(err => { e.state = "error"; console.warn("objet de la chambre", pr.id, err); });
      return null;
    }
    function drawStatic(P, base) {
      const bind = (loc, b, size) => { if (loc < 0) return; if (!b) { gl.disableVertexAttribArray(loc); gl.vertexAttrib4f(loc, 0, 0, 0, 0); return; } gl.enableVertexAttribArray(loc); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); };
      const jm = P.skins.map(sk => { const arr = new Float32Array(NJ * 16); sk.joints.forEach((ji, k) => { if (k >= NJ) return; const m = sk.ibm ? mul(mul(base, P.nodes[ji].world), sk.ibm.subarray(k * 16, k * 16 + 16)) : mul(base, P.nodes[ji].world); arr.set(m, k * 16); }); return arr; });
      const later = [];
      const one = (n, p) => {
        const mt = p.mat;
        if (mt.double) gl.disable(gl.CULL_FACE); else { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); }
        bind(L.p, p.bPos, 3); bind(L.n, p.bNor, 3); bind(L.uv, p.bUV, 2); bind(L.j, p.bJ, 4); bind(L.w, p.bW, 4);
        const skinned = n.skin != null && p.bJ && p.bW;
        gl.uniform1i(U.uSkin, skinned ? 1 : 0); if (skinned) gl.uniformMatrix4fv(U.uJ, false, jm[n.skin]);
        gl.uniformMatrix4fv(U.uM, false, mul(base, n.world));
        gl.uniform4fv(U.uC, mt.color); gl.uniform1f(U.uCut, mt.cut); gl.uniform1i(U.uMode, mt.alpha === "MASK" ? 1 : mt.alpha === "BLEND" ? 2 : 0);
        gl.uniform1i(U.uToon, 0); gl.uniform3fv(U.uEm, mt.emissive || [0, 0, 0]);
        gl.uniform1i(U.uTex, mt.tex ? 1 : 0);
        if (mt.tex) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, mt.tex); gl.uniform1i(U.tex, 0); }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, p.bI); gl.drawElements(gl.TRIANGLES, p.count, gl.UNSIGNED_INT, 0);
      };
      P.nodes.forEach(n => { if (n.mesh == null) return; P.meshes[n.mesh].prims.forEach(p => { if (p.mat.alpha === "BLEND") later.push([n, p]); else one(n, p); }); });
      if (later.length) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); later.forEach(([n, p]) => one(n, p)); gl.disable(gl.BLEND); }
    }
    const roomTex = new Map();   // url → { tex, ready }
    function roomTexture(url) {
      if (!url) return null;
      let e = roomTex.get(url);
      if (!e) {
        e = { tex: null, ready: false }; roomTex.set(url, e);
        const im = new Image(); im.crossOrigin = "anonymous";
        im.onload = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
          gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
          const an = gl.getExtension("EXT_texture_filter_anisotropic"); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(16, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 8));
          e.tex = t; e.ready = true; };
        im.src = url;
      }
      return e.ready ? e.tex : null;
    }
    function drawRoom(room, sc) {
      if (!roomGeo || roomGeo.sig !== room.layoutSig) {
        roomGeo = { sig: room.layoutSig, parts: upload(boxGeo(room.layout || [])) };
      }
      const S = new Float32Array([sc, 0, 0, 0, 0, sc, 0, 0, 0, 0, sc, 0, 0, 0, 0, 1]);
      gl.uniform1i(U.uSkin, 0); gl.uniform1i(U.uTex, 0); gl.uniform1i(U.uToon, 0); gl.uniform1f(U.uCut, 0.5);
      [L.uv, L.j, L.w].forEach(loc => { if (loc >= 0) { gl.disableVertexAttribArray(loc); gl.vertexAttrib4f(loc, 0, 0, 0, 0); } });
      gl.disable(gl.CULL_FACE);
      const dyn = room.dyn || {};
      const drawPart = (p, M4) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, p.bPos); gl.enableVertexAttribArray(L.p); gl.vertexAttribPointer(L.p, 3, gl.FLOAT, false, 0, 0);
        if (L.n >= 0) { gl.bindBuffer(gl.ARRAY_BUFFER, p.bNor); gl.enableVertexAttribArray(L.n); gl.vertexAttribPointer(L.n, 3, gl.FLOAT, false, 0, 0); }
        gl.uniformMatrix4fv(U.uM, false, M4);
        const d = dyn[p.key] || {};
        const tx = p.texKey && room.textures ? roomTexture(room.textures[p.texKey]) : null;
        if (tx && p.bUV && L.uv >= 0) { gl.bindBuffer(gl.ARRAY_BUFFER, p.bUV); gl.enableVertexAttribArray(L.uv); gl.vertexAttribPointer(L.uv, 2, gl.FLOAT, false, 0, 0);
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tx); gl.uniform1i(U.tex, 0); gl.uniform1i(U.uTex, 1); }
        else { gl.uniform1i(U.uTex, 0); if (L.uv >= 0) { gl.disableVertexAttribArray(L.uv); gl.vertexAttrib4f(L.uv, 0, 0, 0, 0); } }
        gl.uniform4fv(U.uC, tx ? (room.texTint && room.texTint[p.texKey]) || [1, 1, 1, 1] : (d.color || p.color)); gl.uniform3fv(U.uEm, d.em || p.em || [0, 0, 0]); gl.uniform1i(U.uMode, p.alpha < 1 ? 2 : 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, p.bI); gl.drawElements(gl.TRIANGLES, p.count, gl.UNSIGNED_INT, 0);
      };
      gl.disable(gl.BLEND); gl.depthMask(true);
      roomGeo.parts.forEach(p => { if (p.alpha >= 1) drawPart(p, S); });
      (room.props || []).forEach(pr => { const P = propModel(pr); if (P) { try { drawStatic(P, mul(S, pr.matrix)); } catch (_) {} } });
      [L.uv, L.j, L.w].forEach(loc => { if (loc >= 0) { gl.disableVertexAttribArray(loc); gl.vertexAttrib4f(loc, 0, 0, 0, 0); } });
      gl.uniform1i(U.uSkin, 0); gl.uniform1i(U.uTex, 0); gl.disable(gl.CULL_FACE);
      // ombre douce sous le personnage
      if (!roomGeo.shadow) {   // disque sombre et doux sous les pieds
        const P = [0, 0.004, 0], N = [0, 1, 0], I = [];
        for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI * 2; P.push(Math.cos(a) * 0.34, 0.004, Math.sin(a) * 0.26); N.push(0, 1, 0); if (i) I.push(0, i, i + 1); }
        roomGeo.shadow = upload([{ P: new Float32Array(P), N: new Float32Array(N), I: new Uint32Array(I), color: [0, 0, 0, 0.3], alpha: 0.3 }])[0];
      }
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      // mode « Disposer » : boîte de sélection translucide + socle lumineux au sol
      if (room.marks && room.marks.length) {
        if (!roomGeo.mark) roomGeo.mark = upload(boxGeo([{ c: [0, 0.5, 0], s: [1, 1, 1], col: [1, 1, 1, 1], alpha: 0.5 }]))[0];
        room.marks.forEach(m => {
          const c = Math.cos(m.yaw || 0), sn = Math.sin(m.yaw || 0), col = m.col || [0.62, 0.5, 1];
          const box = (w, h, d, y, a) => { gl.uniform4fv(U.uC, [col[0], col[1], col[2], a]); gl.uniform3fv(U.uEm, [col[0] * 0.6, col[1] * 0.6, col[2] * 0.6]);
            const M4 = new Float32Array([c * w * sc, 0, -sn * w * sc, 0, 0, h * sc, 0, 0, sn * d * sc, 0, c * d * sc, 0, m.x * sc, y * sc, m.z * sc, 1]);
            const p = roomGeo.mark;
            gl.bindBuffer(gl.ARRAY_BUFFER, p.bPos); gl.enableVertexAttribArray(L.p); gl.vertexAttribPointer(L.p, 3, gl.FLOAT, false, 0, 0);
            if (L.n >= 0) { gl.bindBuffer(gl.ARRAY_BUFFER, p.bNor); gl.enableVertexAttribArray(L.n); gl.vertexAttribPointer(L.n, 3, gl.FLOAT, false, 0, 0); }
            gl.uniformMatrix4fv(U.uM, false, M4); gl.uniform1i(U.uTex, 0); gl.uniform1i(U.uMode, 2);
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, p.bI); gl.drawElements(gl.TRIANGLES, p.count, gl.UNSIGNED_INT, 0); };
          const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 260);
          box(m.w + 0.06, 0.012, m.d + 0.06, (m.y || 0) + 0.003, 0.35 + 0.2 * pulse);
          box(m.w + 0.02, m.h + 0.02, m.d + 0.02, (m.y || 0) - 0.01, m.hover ? 0.08 : 0.12 + 0.06 * pulse);
        });
        gl.uniform3fv(U.uEm, [0, 0, 0]);
      }
      if (room.pose !== "allonge") drawPart(roomGeo.shadow, new Float32Array([sc, 0, 0, 0, 0, sc, 0, 0, 0, 0, sc, 0, rootT[0], (room.pose === "assis" ? (room.seat || 0) * sc : 0) + 0.002, rootT[2], 1]));
      roomGeo.parts.forEach(p => { if (p.alpha < 1) drawPart(p, S); });
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
    function draw(anim, light) {
      // qualité : en UHD la chambre est calculée en plus haute définition (jusqu'à ~4K, puis réduite = image très nette)
      const rq = opts.room && opts.room(), q = rq && rq.quality;
      let dpr = q === "uhd" ? Math.max(2, Math.min(3, (devicePixelRatio || 1) * 1.5)) : q === "standard" ? 1 : Math.min(2, devicePixelRatio || 1);
      const px = canvas.clientWidth * canvas.clientHeight * dpr * dpr, cap = q === "uhd" ? 3840 * 2160 : 2560 * 1440;
      if (px > cap) dpr *= Math.sqrt(cap / px);
      const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (!M) return;
      const tune = (opts.tune && opts.tune()) || {};
      if (!!tune.flip !== lastFlip) { lastFlip = !!tune.flip; rootQ = lastFlip ? Q.mul(Q.axis([0, 1, 0], Math.PI), baseRootQ) : baseRootQ.slice(); worldPass(true); restWorldQ = M.nodes.map(n => n.wq.slice()); const hd = M.nodes[M.bones.head]; if (hd) restHead = pos(hd); }
      const tr = tune.track == null ? 1 : +tune.track, lg = tune.lip == null ? 1 : +tune.lip;
      anim = Object.assign({}, anim, { yaw: anim.yaw * tr, pitch: anim.pitch * tr, gx: anim.gx * tr, gy: anim.gy * tr,
        visemes: Object.fromEntries(Object.entries(anim.visemes).map(([k, v]) => [k, Math.min(1, v * lg)])) });
      // ---- chambre : où est le personnage, tourné vers où, allongé ou non
      const room = rq || null;
      if (room) {
        const sc = M.rig.sc; roomSc = sc;
        ext = Q.axis([0, 1, 0], room.yaw || 0);
        if (room.pose === "allonge") ext = Q.mul(ext, Q.axis([1, 0, 0], -Math.PI / 2));
        rootQ = Q.mul(ext, baseRootQ);
        let y = (room.y || 0) * sc;
        if (room.pose === "assis") y = (room.seat || 0.46) * sc + 0.07 * sc - M.rig.hipsY;
        if (room.pose === "allonge") y = (room.seat || 0.55) * sc + 0.11 * sc;
        rootT = [(room.x || 0) * sc, y + (room.bob || 0) * sc, (room.z || 0) * sc];
        anim = Object.assign({}, anim, { yaw: anim.yaw * (room.track ?? 0.4), pitch: anim.pitch * (room.track ?? 0.4), gx: anim.gx * (room.track ?? 0.4), gy: anim.gy * (room.track ?? 0.4) });
        if (room.sleep) anim.blink = 1;
        wasRoom = true;
      } else if (wasRoom) {
        wasRoom = false; ext = null; rootT = [0, 0, 0];
        rootQ = lastFlip ? Q.mul(Q.axis([0, 1, 0], Math.PI), baseRootQ) : baseRootQ.slice();
      }
      // ---- pose
      M.nodes.forEach(n => { n.r = n.r0.slice(); n.t = n.t0 ? n.t0.slice() : n.t; n.s = n.s0 ? n.s0.slice() : n.s; });
      // animation du fichier
      if (M.idle && opts.playAnim()) {
        animT = (animT + anim.dt) % (M.idle.dur || 1);
        M.idle.channels.forEach(ch => { const n = M.nodes[ch.node]; if (!n) return; const v = sample(ch, animT);
          if (ch.path === "rotation") n.r = v; else if (ch.path === "translation") n.t = v; else if (ch.path === "scale") n.s = v; });
      }
      worldPass(false); curWorldQ = M.nodes.map(n => n.wq.slice());
      const yaw = anim.yaw, pitch = anim.pitch;
      const CL = window.VRM && window.VRM.clip, clipOn = !!(CL && CL.clip);
      // rotation « vue » → monde ; dans la chambre, on la calcule face caméra puis on la tourne avec le personnage
      const view = ext ? (q) => { const b = Q.mul(Q.mul(Q.inv(baseRootQ), q), baseRootQ); return Q.mul(Q.mul(ext, b), Q.inv(ext)); }
        : (q) => Q.mul(Q.mul(Q.inv(rootQ), q), rootQ);
      const turnFix = (f) => ext ? Q.mul(Q.mul(ext, f), Q.inv(ext)) : f;
      const qx = (a) => view(Q.axis([1, 0, 0], a)), qy = (a) => view(Q.axis([0, 1, 0], a)), qz = (a) => view(Q.axis([0, 0, 1], a));
      const turn = (part) => Q.mul(qy(yaw * part), qx(pitch * part));
      if (M.bones.neck != null) applyWorldRot(M.bones.neck, Q.mul(turn(0.4), qz(anim.tilt * 0.5)));
      if (M.bones.head != null) applyWorldRot(M.bones.head, Q.mul(turn(M.bones.neck != null ? 0.6 : 1), qz(anim.tilt)));
      const br = anim.breath;
      if (M.bones.chest != null) applyWorldRot(M.bones.chest, qx(Math.sin(br) * 0.02));
      else if (M.bones.spine != null) applyWorldRot(M.bones.spine, qx(Math.sin(br) * 0.015));
      if (!(M.idle && opts.playAnim()) && !clipOn) ["left", "right"].forEach(side => { const f = M.armFix[side], b = M.bones[side + "UpperArm"]; if (f && b != null) applyWorldRot(b, Q.mul(turnFix(f), qz((side === "left" ? 1 : -1) * Math.sin(br) * 0.012))); });
      // Vie : léger balancement du corps quand le fichier n'a pas d'animation, petits mouvements de tête en parlant
      const tt = performance.now() / 1000;
      if (clipOn) {
        // animation importée : chaque os prend la rotation normalisée du clip (fondu d'entrée et de sortie)
        const now = performance.now() / 1000, c = CL.clip, el = now - CL.t0;
        let t = CL.loop ? el % c.dur : Math.min(el, c.dur);
        let w = Math.min(1, el / 0.35);
        if (!CL.loop && el > c.dur - 0.35) w = Math.max(0, (c.dur - el) / 0.35);
        if (!CL.loop && el > c.dur + 0.05) { window.VRM.clip = null; }
        else CLIP_BONES.forEach(k => { const tr = c.tracks[k]; if (!tr || M.bones[k] == null) return;
          let q = sample(tr, t); if (w < 1) { const l = Math.hypot(q[0] * w, q[1] * w, q[2] * w, 1 - w + q[3] * w) || 1; q = [q[0] * w / l, q[1] * w / l, q[2] * w / l, (1 - w + q[3] * w) / l]; }
          applyWorldRot(M.bones[k], view(q)); });
      }
      if (!(M.idle && opts.playAnim()) && !clipOn) {
        if (M.bones.spine != null) applyWorldRot(M.bones.spine, qz(Math.sin(tt * 0.33) * 0.016));
        if (M.bones.hips != null) applyWorldRot(M.bones.hips, qz(Math.sin(tt * 0.33 + 0.7) * 0.01));
      }
      if (room && !clipOn) roomPose(room, qx, qy, qz, tt);
      const tk = Math.max(anim.visemes.aa || 0, anim.visemes.oh || 0, anim.visemes.ee || 0, anim.visemes.ou || 0, anim.visemes.ih || 0);
      M.talkEnv = (M.talkEnv || 0) * 0.92 + tk * 0.08;
      if (M.talkEnv > 0.02 && M.bones.head != null) applyWorldRot(M.bones.head, Q.mul(qx(Math.sin(tt * 4.7) * 0.03 * M.talkEnv), qy(Math.sin(tt * 1.9) * 0.05 * M.talkEnv)));
      if (M.lookAtBones) ["leftEye", "rightEye"].forEach(k => { if (M.bones[k] != null) applyWorldRot(M.bones[k], Q.mul(qy(anim.gx * 0.22), qx(anim.gy * 0.14))); });
      worldPass(false);
      // ---- expressions (lèvres, clignement, humeur, regard par expressions si pas d'os d'yeux)
      const v = anim.visemes, ex = { aa: v.aa, ih: v.ih, ou: v.ou, ee: v.ee, oh: v.oh, blink: anim.blink };
      if (!M.expr.blink && M.expr.blinkL) { ex.blinkL = anim.blink; ex.blinkR = anim.blink; }
      const mood = anim.mood;
      // Humeurs : dosées pour garder la bouche FERMÉE au repos. Chez VRoid, « Joy » et « Surprised » ouvrent grand la
      // bouche : le sourire passe d'abord par « relaxed » (sourire bouche fermée), et tout s'efface pendant la parole.
      const talking = Math.max(v.aa, v.oh, v.ou, v.ee, v.ih), calm = 1 - Math.min(1, talking * 1.6);
      if (mood === "sourire") { if (M.expr.relaxed) ex.relaxed = 0.55; else ex.happy = 0.18; }
      if (mood === "joie") { if (M.expr.relaxed) ex.relaxed = 0.7; ex.happy = M.expr.relaxed ? 0.15 : 0.3; }
      if (mood === "triste") ex.sad = 0.55; if (mood === "surprise") ex.surprised = 0.35; if (mood === "serieux") ex.angry = 0.2; if (mood === "reflexion" || mood === "blase") ex.relaxed = 0.25;
      ["happy", "surprised", "relaxed", "sad", "angry"].forEach(k => { if (ex[k]) ex[k] *= 0.4 + 0.6 * calm; });
      // pas de parole : formes de bouche à zéro (aucun reste de « a » qui laisse la bouche entrouverte)
      if (!anim.speaking) { ex.aa = ex.ih = ex.ou = ex.ee = ex.oh = 0; }
      if (ex.happy && M.expr.happy) ex.blink = Math.max(ex.blink, 0) * (1 - ex.happy * 0.6);
      setExpr(ex);
      // Pas de formes de bouche dans le fichier : on ouvre la mâchoire si elle existe, sinon la tête « parle » (petits hochements)
      const talk = Math.max(v.aa, v.oh, v.ou, v.ee, v.ih);
      if (!M.expr.aa && !M.expr.ih && talk > 0.02) {
        if (M.bones.jaw != null) { applyWorldRot(M.bones.jaw, qx(talk * 0.35)); }
        else if (M.bones.head != null) applyWorldRot(M.bones.head, qx(talk * 0.06));
        else M.talkBob = talk;
      } else M.talkBob = 0;
      worldPass(false);
      if (M.springs && M.springs.length && opts.physics !== false) {
        const now = performance.now(); const dt = lastSpringT ? (now - lastSpringT) / 1000 : 1 / 60; lastSpringT = now;
        try { springStep(dt); } catch (_) { M.springs = []; }
      }
      // ---- caméra : cadrage buste / visage / corps entier
      const head = M.nodes[M.bones.head]; const hp = head ? [head.world[12], head.world[13], head.world[14]] : restHead;
      const fr = opts.frame() || "buste";
      const bb = M.bbox, H = Math.max(0.05, bb.max[1] - bb.min[1]), sc = M.bones.head != null ? Math.max(0.2, restHead[1] / 1.45) : H / 1.6;
      let half = (fr === "visage" ? 0.17 : fr === "corps" ? 0.95 : 0.36) * sc, fov = 0.52;
      let tgt = fr === "corps" ? [restHead[0], restHead[1] * 0.52, restHead[2]] : [restHead[0], restHead[1] - (fr === "visage" ? 0.01 : 0.17) * sc, restHead[2]];
      if (M.bones.head == null) {   // objet ou créature sans tête repérée : on cadre tout le modèle
        const c = [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, (bb.min[2] + bb.max[2]) / 2];
        const cw = Q.rot(rootQ, c); half = Math.max(H, bb.max[0] - bb.min[0]) * 0.62; tgt = [cw[0], cw[1] + (M.talkBob || 0) * H * 0.01, cw[2]];
      }
      half /= Math.max(0.3, +(tune.zoom || 1)); tgt = [tgt[0], tgt[1] + (+(tune.y || 0)) * 0.3 * sc, tgt[2]];
      // retour progressif de face après 7 s sans interaction (le zoom choisi est gardé)
      if (orb.t && performance.now() - orb.t > 7000) { const k = Math.min(1, (anim.dt || 0.016) * 1.5); orb.yaw += (Math.round(orb.yaw / (2 * Math.PI)) * 2 * Math.PI - orb.yaw) * k; orb.pitch -= orb.pitch * k; orb.pan -= orb.pan * k; }
      half /= orb.zoom; tgt = [tgt[0], tgt[1] + orb.pan * 0.45 * sc, tgt[2]];
      const dist = half / Math.tan(fov / 2);
      const cp = Math.cos(orb.pitch);
      let eye = [tgt[0] + Math.sin(orb.yaw) * cp * dist, tgt[1] + 0.03 * sc + Math.sin(orb.pitch) * dist, tgt[2] + Math.cos(orb.yaw) * cp * dist];
      let near = Math.max(0.01, dist * 0.02), far = dist * 20 + 50;
      if (room) {
        // caméra de la chambre : vue d'ensemble en biais, qui suit un peu le personnage (glisser / molette pour bouger)
        const s2 = roomSc, cam = room.cam || {}, z0 = Math.max(0.3, +(tune.zoom || 1)) * orb.zoom * (cam.zoom || 1);
        const c = [rootT[0] * 0.45, (cam.y || 0.95) * s2, (-0.25 * s2) + rootT[2] * 0.4];
        const D = (cam.dist || 5.4) * s2 / z0, a = (cam.yaw ?? 0.5) + orb.yaw, pc = Math.max(0.05, Math.min(1.2, (cam.pitch ?? 0.32) + orb.pitch * 0.7));
        eye = [c[0] + Math.sin(a) * Math.cos(pc) * D, c[1] + Math.sin(pc) * D, c[2] + Math.cos(a) * Math.cos(pc) * D];
        tgt = c; fov = 0.9; near = 0.05 * s2; far = 60 * s2;
      }
      const VP = mul(persp(fov, w / h, near, far), lookAt(eye, tgt));
      if (room) {
        // clic dans la chambre → point du sol (en mètres de la pièce) sous la souris
        const IV = inv4(VP), sc0 = roomSc;
        canvas._roomPick = (clientX, clientY) => {
          const r = canvas.getBoundingClientRect(), nx = (clientX - r.left) / r.width * 2 - 1, ny = 1 - (clientY - r.top) / r.height * 2;
          const un = (z) => { const v = [nx, ny, z, 1], o = [0, 0, 0, 0]; for (let i = 0; i < 4; i++) o[i] = IV[i] * v[0] + IV[4 + i] * v[1] + IV[8 + i] * v[2] + IV[12 + i] * v[3]; return [o[0] / o[3], o[1] / o[3], o[2] / o[3]]; };
          const a = un(-1), b = un(1), dy = b[1] - a[1]; if (Math.abs(dy) < 1e-9) return null;
          const t = -a[1] / dy; if (t < 0) return null;
          return { x: (a[0] + (b[0] - a[0]) * t) / sc0, z: (a[2] + (b[2] - a[2]) * t) / sc0 };
        };
        // rayon de la souris (en mètres de la pièce) : pour choisir un objet, même posé sur un meuble
        canvas._roomRay = (clientX, clientY) => {
          const r = canvas.getBoundingClientRect(), nx = (clientX - r.left) / r.width * 2 - 1, ny = 1 - (clientY - r.top) / r.height * 2;
          const un = (z) => { const v = [nx, ny, z, 1], o = [0, 0, 0, 0]; for (let i = 0; i < 4; i++) o[i] = IV[i] * v[0] + IV[4 + i] * v[1] + IV[8 + i] * v[2] + IV[12 + i] * v[3]; return [o[0] / o[3] / sc0, o[1] / o[3] / sc0, o[2] / o[3] / sc0]; };
          const a = un(-1), b = un(1), d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d);
          return { o: a, d: d.map(v => v / l) };
        };
        // point sous la souris sur un plan horizontal à la hauteur y (déplacer un objet posé sur un meuble)
        canvas._roomPickY = (clientX, clientY, y) => {
          const R = canvas._roomRay(clientX, clientY); if (!R || Math.abs(R.d[1]) < 1e-6) return null;
          const t = (y - R.o[1]) / R.d[1]; if (t < 0) return null;
          return { x: R.o[0] + R.d[0] * t, z: R.o[2] + R.d[2] * t };
        };
      } else { canvas._roomPick = null; canvas._roomRay = null; canvas._roomPickY = null; }
      gl.uniformMatrix4fv(U.uVP, false, VP); gl.uniform3fv(U.uCam, eye);
      const ld = [0.35, 0.6, 1], ll = Math.hypot(...ld); gl.uniform3fv(U.uL, ld.map(x => x / ll)); gl.uniform3fv(U.uRim, light.rim); gl.uniform3fv(U.uLC, room && room.light ? room.light : light.color);
      gl.uniform1f(U.uHQ, room && room.quality && room.quality !== "standard" ? 1 : 0);
      if (room && room.lamp) { gl.uniform3fv(U.uLampP, room.lamp.p.map(v => v * roomSc)); gl.uniform3fv(U.uLampC, room.lamp.c); }
      else { gl.uniform3fv(U.uLampP, [0, 50, 0]); gl.uniform3fv(U.uLampC, [0, 0, 0]); }
      // ---- matrices des os
      const jointMats = M.skins.map(s => {
        const arr = new Float32Array(NJ * 16);
        s.joints.forEach((ji, k) => { if (k >= NJ) return; const m = s.ibm ? mul(M.nodes[ji].world, s.ibm.subarray(k * 16, k * 16 + 16)) : M.nodes[ji].world; arr.set(m, k * 16); });
        return arr;
      });
      gl.enable(gl.DEPTH_TEST);
      if (room) drawRoom(room, roomSc);
      const blend = [];
      const drawPrim = (n, p) => {
        const mt = p.mat;
        if (mt.double) gl.disable(gl.CULL_FACE); else { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); }
        const bind = (loc, b, size) => { if (loc < 0) return; if (!b) { gl.disableVertexAttribArray(loc); gl.vertexAttrib4f(loc, 0, 0, 0, 0); return; } gl.enableVertexAttribArray(loc); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); };
        bind(L.p, p.bPos, 3); bind(L.n, p.bNor, 3); bind(L.uv, p.bUV, 2); bind(L.j, p.bJ, 4); bind(L.w, p.bW, 4);
        const skinned = n.skin != null && p.bJ && p.bW;
        gl.uniform1i(U.uSkin, skinned ? 1 : 0);
        if (skinned) gl.uniformMatrix4fv(U.uJ, false, jointMats[n.skin]);
        gl.uniformMatrix4fv(U.uM, false, n.world);
        gl.uniform4fv(U.uC, mt.color); gl.uniform1f(U.uCut, mt.cut); gl.uniform1i(U.uMode, mt.alpha === "MASK" ? 1 : mt.alpha === "BLEND" ? 2 : 0);
        gl.uniform1i(U.uToon, mt.toon && opts.toon() ? 1 : 0); gl.uniform3fv(U.uShade, mt.shade || [0.72, 0.68, 0.76]); gl.uniform3fv(U.uEm, mt.emissive || [0, 0, 0]);
        gl.uniform1i(U.uTex, mt.tex ? 1 : 0);
        if (mt.tex) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, mt.tex); gl.uniform1i(U.tex, 0); }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, p.bI);
        gl.drawElements(gl.TRIANGLES, p.count, gl.UNSIGNED_INT, 0);
      };
      gl.disable(gl.BLEND); gl.depthMask(true);
      M.nodes.forEach(n => { if (n.mesh == null) return; M.meshes[n.mesh].prims.forEach(p => { if (p.mat.alpha === "BLEND") blend.push([n, p]); else drawPrim(n, p); }); });
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      blend.forEach(([n, p]) => drawPrim(n, p));
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
    function loop(now) {
      if (!alive) return;
      raf = requestAnimationFrame(loop);
      if (document.hidden || !canvas.isConnected || !canvas.offsetWidth) return;
      // images par seconde réglables (page Compagnon) : 30 par défaut, moins au repos
      const cap = window.NoctysFPS ? window.NoctysFPS.now() : 0;
      if (cap > 0 && now - last < 1000 / cap - 2) return;
      if (cap < 0 && now - last < 2000) return;
      const dt = Math.min(cap > 0 && cap < 20 ? 0.12 : 0.05, (now - last) / 1000); last = now;
      try { const a = opts.anim(dt, canvas); a.dt = dt; draw(a, opts.light()); frames++;
        if (M && opts.onSnapshot && frames === 40) { try { const c2 = document.createElement("canvas"); c2.width = c2.height = 192; const sz = Math.min(canvas.width, canvas.height);
          c2.getContext("2d").drawImage(canvas, (canvas.width - sz) / 2, 0, sz, sz, 0, 0, 192, 192); opts.onSnapshot(c2.toDataURL("image/png")); } catch (_) {} } } catch (e) { if (!err) { err = e; console.warn("vrm", e); } }
    }
    raf = requestAnimationFrame(loop);
    return { ready, stop() { alive = false; cancelAnimationFrame(raf); const lose = gl.getExtension("WEBGL_lose_context"); lose && lose.loseContext(); }, tooMany: () => tooMany };
  }

  // ---------------------------------------------------------------- stockage (IndexedDB)
  const DB = "noctysModels";
  function db() { return new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore("models", { keyPath: "id" }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
  async function tx(mode, fn) { const d = await db(); return new Promise((res, rej) => { const t = d.transaction("models", mode); const out = fn(t.objectStore("models")); t.oncomplete = () => res(out && out.result !== undefined ? out.result : out); t.onerror = () => rej(t.error); }); }
  const store = {
    async add(file, extra) {
      const buf = await file.arrayBuffer();
      const g = parseGLB(buf);   // vérifie le format avant d'enregistrer
      const ext = g.json.extensions || {}, meta = ext.VRM ? ext.VRM.meta || {} : ext.VRMC_vrm ? ext.VRMC_vrm.meta || {} : {};
      const id = "m" + Date.now().toString(36);
      const rec = { id, name: (extra && extra.name) || meta.title || meta.name || file.name.replace(/\.(vrm|glb)$/i, ""), file: file.name, size: buf.byteLength, ts: Date.now(),
        kind: ext.VRM ? "VRM 0.x" : ext.VRMC_vrm ? "VRM 1.0" : "GLB", buf, credit: (extra && extra.credit) || null, thumb: (extra && extra.thumb) || "" };
      if (!rec.credit && (meta.author || meta.authors)) rec.credit = { author: meta.author || (meta.authors || []).join(", "), license: meta.licenseName || meta.licenseUrl || "", source: "fichier" };
      // miniature : celle du VRM si elle existe (gardée en local, marche hors connexion)
      try {
        const ti = ext.VRM ? meta.texture : null, ii = ext.VRMC_vrm ? meta.thumbnailImage : (ti != null && g.json.textures[ti] ? g.json.textures[ti].source : null);
        const img = ii != null ? g.json.images[ii] : null;
        if (img && img.bufferView != null) {
          const bv = g.json.bufferViews[img.bufferView];
          const bmp = await createImageBitmap(new Blob([g.bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength)], { type: img.mimeType || "image/png" }));
          const cv = document.createElement("canvas"); cv.width = cv.height = 160; cv.getContext("2d").drawImage(bmp, 0, 0, 160, 160);
          rec.thumb = cv.toDataURL("image/jpeg", 0.82);
        }
      } catch (_) {}
      await tx("readwrite", s => s.put(rec));
      return rec;
    },
    async list() { const all = await tx("readonly", s => s.getAll()); return (all || []).map(({ buf, ...r }) => r).sort((a, b) => b.ts - a.ts); },
    async update(id, patch) { const r = await tx("readonly", s => s.get(id)); if (!r) return; Object.assign(r, patch); await tx("readwrite", s => s.put(r)); },
    async get(id) { return tx("readonly", s => s.get(id)); },
    async del(id) { return tx("readwrite", s => s.delete(id)); },
  };
  window.VRM = { View, store, parseGLB, bounds, surface, analyze, parseClip, clip: null,
    play(clip, loop) { window.VRM.clip = clip ? { clip, t0: performance.now() / 1000, loop: !!loop } : null; }, stop() { window.VRM.clip = null; } };
})();
