// ===================================================================================
// Fichiers 3D : lecture du format .vrm / .glb (fiche du modèle, taille, hauteur d'une assise) et bibliothèque.
// L'affichage et les animations sont dans moteur3d.js. Aucun fichier ne quitte ce PC.
// ===================================================================================
(function () {
  "use strict";
  function trs(t, r, s) {
    const [x, y, z, w] = r, x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
    return [(1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0, (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
      (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0, t[0], t[1], t[2], 1];
  }
  function mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; }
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
  // ---------------------------------------------------------------- bibliothèque (sur le serveur : ~/.noctysai/modeles3d)
  // Les mêmes modèles et animations dans la fenêtre de NoctysAI, un navigateur, le deuxième écran et le personnage du
  // bureau, et après une mise à jour. Avant la 1.3, ils étaient dans le navigateur : ils sont repris automatiquement.
  async function ask(method, url, body, headers) {
    const r = await fetch(url, { method, headers: { "X-Agent-UI": "1", ...(headers || {}) }, body });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || `erreur ${r.status}`); }
    return r;
  }
  const metaHeader = (m) => ({ "Content-Type": "application/octet-stream", "X-Meta": encodeURIComponent(JSON.stringify(m)) });
  async function shrink(meta) {   // miniature trop lourde pour un en-tête : réduite
    if (!meta.thumb || meta.thumb.length < 9000 || !meta.thumb.startsWith("data:")) return meta;
    try { const im = await createImageBitmap(await (await fetch(meta.thumb)).blob()), c = document.createElement("canvas"); c.width = c.height = 128; c.getContext("2d").drawImage(im, 0, 0, 128, 128); return { ...meta, thumb: c.toDataURL("image/webp", 0.8) }; }
    catch (_) { return { ...meta, thumb: "" }; }
  }
  function shelf(kind) {
    const base = "/bibliotheque3d/" + kind; let last = null;   // seul le dernier fichier reste en mémoire
    const list = async () => { await moved; return (await (await ask("GET", base)).json()).items; };
    const file = async (id) => { if (!last || last.id !== id) last = { id, buf: await (await ask("GET", `${base}/${encodeURIComponent(id)}/fichier`)).arrayBuffer() }; return last.buf; };
    return {
      list, file,
      async put(meta, buf) { return (await ask("POST", base, buf, metaHeader(await shrink(meta)))).json(); },
      async get(id) { const rec = (await list()).find(x => x.id === id); return rec ? { ...rec, buf: await file(id) } : null; },
      async update(id, patch) { await ask("PATCH", `${base}/${encodeURIComponent(id)}`, JSON.stringify(patch), { "Content-Type": "application/json" }); },
      async del(id) { last = null; await ask("DELETE", `${base}/${encodeURIComponent(id)}`); },
    };
  }
  // reprise unique de ce que ce navigateur gardait (l'original n'est pas effacé). « __ » : propre à ce navigateur, jamais synchronisé
  async function oldRows(db, st) {
    if (indexedDB.databases) { const l = await indexedDB.databases().catch(() => null); if (l && !l.some(x => x.name === db)) return []; }
    return new Promise(res => { const r = indexedDB.open(db, 1); r.onupgradeneeded = () => r.transaction.abort(); r.onerror = () => res([]);
      r.onsuccess = () => { const d = r.result, end = (v) => { d.close(); res(v || []); }; if (!d.objectStoreNames.contains(st)) return end(); const q = d.transaction(st, "readonly").objectStore(st).getAll(); q.onsuccess = () => end(q.result); q.onerror = () => end(); }; });
  }
  const moved = (async () => {
    try {
      if (localStorage.getItem("__biblio3d")) return;
      for (const [kind, db, st] of [["modeles", "noctysModels", "models"], ["animations", "noctys-anims", "clips"]]) {
        const rows = await oldRows(db, st); if (!rows.length) continue;
        const have = new Set((await (await ask("GET", "/bibliotheque3d/" + kind)).json()).items.map(x => x.id));
        for (const { buf, ...meta } of rows) if (buf && !have.has(meta.id)) await ask("POST", "/bibliotheque3d/" + kind, buf, metaHeader(await shrink(meta)));
      }
      localStorage.setItem("__biblio3d", "1");
    } catch (e) { console.warn("reprise des modèles 3D", e); }   // on réessaiera à la prochaine ouverture
  })();
  const models = shelf("modeles"), clips = shelf("animations");
  const store = {
    ...models,
    async add(file, extra) {
      const buf = await file.arrayBuffer();
      const g = parseGLB(buf);   // vérifie le format avant d'enregistrer
      const ext = g.json.extensions || {}, meta = ext.VRM ? ext.VRM.meta || {} : ext.VRMC_vrm ? ext.VRMC_vrm.meta || {} : {};
      const rec = { name: (extra && extra.name) || meta.title || meta.name || file.name.replace(/\.(vrm|glb)$/i, ""), file: file.name, ts: Date.now(),
        kind: ext.VRM ? "VRM 0.x" : ext.VRMC_vrm ? "VRM 1.0" : "GLB", credit: (extra && extra.credit) || null, thumb: (extra && extra.thumb) || "" };
      if (!rec.credit && (meta.author || meta.authors)) rec.credit = { author: meta.author || (meta.authors || []).join(", "), license: meta.licenseName || meta.licenseUrl || "", source: "fichier" };
      // miniature : celle du VRM si elle existe
      try {
        const ti = ext.VRM ? meta.texture : null, ii = ext.VRMC_vrm ? meta.thumbnailImage : (ti != null && g.json.textures[ti] ? g.json.textures[ti].source : null);
        const img = ii != null ? g.json.images[ii] : null;
        if (img && img.bufferView != null) {
          const bv = g.json.bufferViews[img.bufferView];
          const bmp = await createImageBitmap(new Blob([g.bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength)], { type: img.mimeType || "image/png" }));
          const cv = document.createElement("canvas"); cv.width = cv.height = 160; cv.getContext("2d").drawImage(bmp, 0, 0, 160, 160);
          rec.thumb = cv.toDataURL("image/jpeg", 0.7);
        }
      } catch (_) {}
      return models.put(rec, buf);
    },
  };
  window.VRM = Object.assign(window.VRM || {}, { store, clips, parseGLB, bounds, surface, analyze });
})();
