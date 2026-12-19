"""
Conversion de modèles 3D en un seul fichier .glb, lisible par l'avatar :
- .zip (VRoid Hub, Booth, Quaternius, Kenney, Sketchfab…) : on y cherche un .vrm / .glb, sinon un .gltf
  avec ses fichiers (.bin, textures), sinon un .obj (+ .mtl + texture) ;
- .gltf + fichiers séparés (dossier) ;
- .obj (+ .mtl et texture) : maillage fixe, converti en glTF.
Rien d'externe : zipfile, json, struct. Les fichiers restent sur ce PC.
"""
from __future__ import annotations

import base64
import io
import json
import math
import posixpath
import re
import struct
import zipfile

MODEL_EXT = (".vrm", ".glb")
MIME = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".ktx2": "image/ktx2"}
MAX_TOTAL = 300 * 1024 * 1024


class ConvertError(Exception):
    pass


def make_glb(gltf: dict, bin_data: bytes) -> bytes:
    js = json.dumps(gltf, separators=(",", ":")).encode()
    js += b" " * ((4 - len(js) % 4) % 4)
    bin_data = bytes(bin_data) + b"\0" * ((4 - len(bin_data) % 4) % 4)
    total = 12 + 8 + len(js) + (8 + len(bin_data) if bin_data else 0)
    out = struct.pack("<III", 0x46546C67, 2, total) + struct.pack("<II", len(js), 0x4E4F534A) + js
    if bin_data:
        out += struct.pack("<II", len(bin_data), 0x004E4942) + bin_data
    return out


def pack_gltf(gltf: dict, read) -> bytes:
    """gltf (dict) + read(chemin relatif) -> octets  ⇒  .glb à un seul tampon."""
    out = bytearray()
    offsets = []
    for b in gltf.get("buffers", []):
        uri = b.get("uri", "")
        data = base64.b64decode(uri.split(",", 1)[1]) if uri.startswith("data:") else read(uri)
        if data is None:
            raise ConvertError(f"Fichier manquant dans l'archive : {uri}")
        while len(out) % 8:
            out.append(0)
        offsets.append(len(out))
        out += data[: b.get("byteLength", len(data))]
    for bv in gltf.get("bufferViews", []):
        bv["byteOffset"] = bv.get("byteOffset", 0) + offsets[bv.get("buffer", 0)]
        bv["buffer"] = 0
    for img in gltf.get("images", []):
        uri = img.get("uri")
        if not uri:
            continue
        if uri.startswith("data:"):
            head, b64 = uri.split(",", 1)
            data, mime = base64.b64decode(b64), head[5:].split(";")[0]
        else:
            data = read(uri)
            mime = MIME.get(posixpath.splitext(uri.lower())[1], "image/png")
        if data is None:
            continue   # texture absente : le modèle reste utilisable, en couleur unie
        while len(out) % 4:
            out.append(0)
        gltf.setdefault("bufferViews", []).append({"buffer": 0, "byteOffset": len(out), "byteLength": len(data)})
        out += data
        img.pop("uri", None)
        img["bufferView"] = len(gltf["bufferViews"]) - 1
        img["mimeType"] = mime
    gltf["buffers"] = [{"byteLength": len(out)}] if out else []
    return make_glb(gltf, bytes(out))


def obj_to_glb(text: str, read) -> bytes:
    """OBJ (+ MTL, texture diffuse) → GLB : un maillage fixe par matériau."""
    v, vt, vn = [], [], []
    groups: dict[str, list] = {}
    mat = "default"
    mtl_files = []
    for line in text.splitlines():
        p = line.strip().split()
        if not p:
            continue
        if p[0] == "v" and len(p) >= 4:
            v.append(tuple(float(x) for x in p[1:4]))
        elif p[0] == "vt" and len(p) >= 3:
            vt.append((float(p[1]), 1 - float(p[2])))
        elif p[0] == "vn" and len(p) >= 4:
            vn.append(tuple(float(x) for x in p[1:4]))
        elif p[0] == "usemtl" and len(p) > 1:
            mat = p[1]
        elif p[0] == "mtllib" and len(p) > 1:
            mtl_files.append(" ".join(p[1:]))
        elif p[0] == "f" and len(p) >= 4:
            def idx(tok):
                a = (tok.split("/") + ["", ""])[:3]
                f = lambda s, n: (int(s) - 1 if int(s) > 0 else n + int(s)) if s else -1
                return f(a[0], len(v)), f(a[1], len(vt)), f(a[2], len(vn))
            pts = [idx(t) for t in p[1:]]
            for k in range(1, len(pts) - 1):   # éventail
                groups.setdefault(mat, []).extend([pts[0], pts[k], pts[k + 1]])
    if not v or not groups:
        raise ConvertError("Fichier .obj vide ou illisible.")
    # matériaux
    mats = {}
    for mf in mtl_files:
        data = read(mf)
        if not data:
            continue
        cur = None
        for line in data.decode("utf-8", "replace").splitlines():
            p = line.strip().split()
            if not p:
                continue
            if p[0] == "newmtl":
                cur = " ".join(p[1:]); mats[cur] = {}
            elif cur and p[0] == "Kd" and len(p) >= 4:
                mats[cur]["kd"] = [float(x) for x in p[1:4]]
            elif cur and p[0] == "map_Kd":
                mats[cur]["tex"] = p[-1].replace("\\", "/")
    out = bytearray()
    gltf = {"asset": {"version": "2.0", "generator": "NoctysAI obj2glb"}, "scene": 0, "scenes": [{"nodes": [0]}],
            "nodes": [{"mesh": 0, "name": "obj"}], "meshes": [{"primitives": []}], "accessors": [], "bufferViews": [], "materials": []}
    images, textures = [], []

    def push(data: bytes, target=None):
        while len(out) % 4:
            out.append(0)
        bv = {"buffer": 0, "byteOffset": len(out), "byteLength": len(data)}
        if target:
            bv["target"] = target
        gltf["bufferViews"].append(bv)
        out.extend(data)
        return len(gltf["bufferViews"]) - 1

    for name, tri in groups.items():
        pos, nor, uv = [], [], []
        for (a, b, c) in [tri[i:i + 3] for i in range(0, len(tri), 3)]:
            P = [v[a[0]], v[b[0]], v[c[0]]]
            if a[2] < 0 or b[2] < 0 or c[2] < 0 or not vn:   # normale de face
                e1 = [P[1][i] - P[0][i] for i in range(3)]; e2 = [P[2][i] - P[0][i] for i in range(3)]
                n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
                ln = math.sqrt(sum(x * x for x in n)) or 1
                N = [tuple(x / ln for x in n)] * 3
            else:
                N = [vn[a[2]], vn[b[2]], vn[c[2]]]
            T = [vt[a[1]] if a[1] >= 0 and vt else (0, 0), vt[b[1]] if b[1] >= 0 and vt else (0, 0), vt[c[1]] if c[1] >= 0 and vt else (0, 0)]
            pos += P; nor += N; uv += T
        n = len(pos)
        mn = [min(p[i] for p in pos) for i in range(3)]; mx = [max(p[i] for p in pos) for i in range(3)]
        a_pos = len(gltf["accessors"])
        gltf["accessors"].append({"bufferView": push(b"".join(struct.pack("<3f", *p) for p in pos), 34962), "componentType": 5126, "count": n, "type": "VEC3", "min": mn, "max": mx})
        gltf["accessors"].append({"bufferView": push(b"".join(struct.pack("<3f", *p) for p in nor), 34962), "componentType": 5126, "count": n, "type": "VEC3"})
        gltf["accessors"].append({"bufferView": push(b"".join(struct.pack("<2f", *p) for p in uv), 34962), "componentType": 5126, "count": n, "type": "VEC2"})
        m = mats.get(name, {})
        material = {"name": name, "pbrMetallicRoughness": {"baseColorFactor": (m.get("kd") or [0.8, 0.8, 0.8]) + [1], "metallicFactor": 0, "roughnessFactor": 0.9}}
        if m.get("tex"):
            data = read(m["tex"]) or read(posixpath.basename(m["tex"]))
            if data:
                images.append({"bufferView": push(data), "mimeType": MIME.get(posixpath.splitext(m["tex"].lower())[1], "image/png")})
                textures.append({"source": len(images) - 1})
                material["pbrMetallicRoughness"]["baseColorTexture"] = {"index": len(textures) - 1}
                material["pbrMetallicRoughness"]["baseColorFactor"] = [1, 1, 1, 1]
        gltf["materials"].append(material)
        gltf["meshes"][0]["primitives"].append({"attributes": {"POSITION": a_pos, "NORMAL": a_pos + 1, "TEXCOORD_0": a_pos + 2}, "material": len(gltf["materials"]) - 1})
    if images:
        gltf["images"], gltf["textures"] = images, textures
    gltf["buffers"] = [{"byteLength": len(out)}]
    return make_glb(gltf, bytes(out))


def _resolver(files: dict[str, bytes], base: str):
    lower = {k.lower(): k for k in files}

    def read(rel: str):
        rel = rel.replace("\\", "/")
        try:
            from urllib.parse import unquote
            rel = unquote(rel)
        except Exception:
            pass
        for cand in (posixpath.normpath(posixpath.join(base, rel)), rel, posixpath.basename(rel)):
            k = lower.get(cand.lower().lstrip("./"))
            if k:
                return files[k]
        # dernier recours : même nom de fichier n'importe où dans l'archive
        name = posixpath.basename(rel).lower()
        for k in files:
            if posixpath.basename(k).lower() == name:
                return files[k]
        return None
    return read


def convert_files(files: dict[str, bytes]) -> tuple[bytes, str, str]:
    """Un ensemble de fichiers (contenu d'un zip ou d'un dossier) → (glb, nom, notes de licence)."""
    if sum(len(b) for b in files.values()) > MAX_TOTAL:
        raise ConvertError("Archive trop grosse (plus de 300 Mo).")
    # zip dans le zip (fréquent sur Booth)
    for name in list(files):
        if name.lower().endswith(".zip"):
            try:
                with zipfile.ZipFile(io.BytesIO(files[name])) as z:
                    for info in z.infolist():
                        if not info.is_dir() and info.file_size < MAX_TOTAL:
                            files[posixpath.join(posixpath.splitext(name)[0], info.filename)] = z.read(info)
            except zipfile.BadZipFile:
                pass
    notes = ""
    for name, data in files.items():
        if re.search(r"(licen[cs]e|readme|利用規約|terms)[^/]*\.(txt|md)$", name, re.I) and len(data) < 200_000:
            notes = data.decode("utf-8", "replace").strip()[:1500]
            break
    names = sorted(files, key=lambda n: (n.count("/"), -len(files[n])))
    # 1) un .vrm (préféré : fait pour les avatars), sinon un .glb
    for ext in (".vrm", ".glb"):
        cands = [n for n in names if n.lower().endswith(ext) and files[n][:4] == b"glTF"]
        if cands:
            best = max(cands, key=lambda n: len(files[n])) if ext == ".glb" else cands[0]
            return files[best], posixpath.basename(best), notes
    # 2) .gltf + fichiers
    for n in names:
        if n.lower().endswith(".gltf"):
            gltf = json.loads(files[n].decode("utf-8", "replace"))
            return pack_gltf(gltf, _resolver(files, posixpath.dirname(n))), posixpath.splitext(posixpath.basename(n))[0] + ".glb", notes
    # 3) .obj
    for n in names:
        if n.lower().endswith(".obj"):
            return obj_to_glb(files[n].decode("utf-8", "replace"), _resolver(files, posixpath.dirname(n))), posixpath.splitext(posixpath.basename(n))[0] + ".glb", notes
    fbx = [n for n in names if n.lower().endswith((".fbx", ".blend", ".pmx", ".dae", ".3ds", ".max", ".unitypackage"))]
    if fbx:
        raise ConvertError(f"Ce paquet ne contient qu'un format non pris en charge ({posixpath.splitext(fbx[0])[1]}). "
                           "Ouvre-le dans Blender (gratuit) et exporte en .glb, ou cherche une version .vrm / .glb du modèle.")
    raise ConvertError("Aucun modèle 3D (.vrm, .glb, .gltf, .obj) trouvé dans ces fichiers.")


def convert_bytes(data: bytes, filename: str) -> tuple[bytes, str, str]:
    low = filename.lower()
    if data[:4] == b"glTF":
        return data, filename, ""
    if data[:2] == b"PK" or low.endswith(".zip"):
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                files = {}
                total = 0
                for info in z.infolist():
                    if info.is_dir() or "__MACOSX" in info.filename:
                        continue
                    total += info.file_size
                    if total > MAX_TOTAL:
                        raise ConvertError("Archive trop grosse une fois décompressée (plus de 300 Mo).")
                    raw = info.filename
                    if not (info.flag_bits & 0x800):   # noms japonais en Shift-JIS (Booth)
                        try:
                            raw = info.filename.encode("cp437").decode("cp932")
                        except (UnicodeEncodeError, UnicodeDecodeError):
                            pass
                    files[raw] = z.read(info)
        except zipfile.BadZipFile:
            raise ConvertError("Archive .zip abîmée ou incomplète.")
        return convert_files(files)
    if low.endswith(".gltf"):
        gltf = json.loads(data.decode("utf-8", "replace"))
        return pack_gltf(gltf, lambda rel: None), posixpath.splitext(filename)[0] + ".glb", ""
    if low.endswith(".obj"):
        return obj_to_glb(data.decode("utf-8", "replace"), lambda rel: None), posixpath.splitext(filename)[0] + ".glb", ""
    raise ConvertError("Format non reconnu : donne un .vrm, .glb, .gltf, .obj ou un .zip qui en contient.")
