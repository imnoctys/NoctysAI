"""
Marketplace de modèles 3D 100 % gratuits, branché sur plusieurs sources :
- Open Source Avatars : 300+ avatars VRM (CC0 / CC-BY), sans compte, lèvres et regard compatibles.
- Sketchfab : des centaines de milliers de modèles téléchargeables sous licence Creative Commons.
  La recherche marche sans compte ; le téléchargement demande un jeton API gratuit (compte Sketchfab gratuit).
- Poly Pizza : 10 000+ modèles low-poly CC0 / CC-BY (Quaternius, Kenney, Google Poly…), clé API gratuite.
Les jetons sont chiffrés avec la session Windows (comme les clés API) et ne sont jamais montrés à l'IA.
Chaque modèle garde son auteur, sa licence et sa page d'origine (crédit obligatoire pour CC-BY).
"""
from __future__ import annotations

import json
import time
import urllib.parse
from pathlib import Path

try:
    from .accounts import seal, unseal
except Exception:   # tests
    def seal(x): return x
    def unseal(x): return x

OSA_BASE = "https://raw.githubusercontent.com/ToxSam/open-source-avatars/main/data/"
SKETCHFAB = "https://api.sketchfab.com/v3"
POLYPIZZA = "https://api.poly.pizza/v1"
KHRONOS_RAW = "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/"
KHRONOS_SKIP = {"testing", "pbrtest", "test", "core"}   # modèles de test techniques : cachés sauf recherche précise

LICENSES = {   # libellé → (court, crédit obligatoire, usage commercial)
    "cc0": ("CC0", False, True), "cc attribution": ("CC-BY", True, True), "cc-by": ("CC-BY", True, True),
    "cc attribution-sharealike": ("CC-BY-SA", True, True), "cc attribution-noderivs": ("CC-BY-ND", True, True),
    "cc attribution-noncommercial": ("CC-BY-NC", True, False), "cc attribution-noncommercial-sharealike": ("CC-BY-NC-SA", True, False),
    "cc attribution-noncommercial-noderivs": ("CC-BY-NC-ND", True, False), "free standard": ("Standard gratuite", True, True),
    "public domain": ("CC0", False, True), "cc-by 3.0": ("CC-BY", True, True), "cc-by 4.0": ("CC-BY", True, True),
}


def lic(label: str) -> dict:
    k = (label or "").strip().lower()
    short, credit, commercial = LICENSES.get(k, (label or "?", True, True))
    if k.startswith("cc0") or "public domain" in k:
        short, credit, commercial = "CC0", False, True
    return {"label": short, "credit": credit, "commercial": commercial}


def _ipfs(u: str) -> str:
    u = str(u or "")
    return "https://ipfs.io/ipfs/" + u[7:] if u.startswith("ipfs://") else u


# Personnages officiels du projet VRoid (ceux de VRoid Studio), en VRM avec bouche (a i u e o), clignements, regard et
# émotions. Copies publiques sur GitHub (dépôt madjin/vrm-samples). Conditions : usage libre selon VRoid
# (https://vroid.pixiv.help/hc/en-us/articles/4402614652569) — A, B, C « conditions particulières », les autres CC0.
VROID_RAW = "https://raw.githubusercontent.com/madjin/vrm-samples/master/"
VROID_LIC_URL = "https://vroid.pixiv.help/hc/en-us/articles/4402614652569"
VROID_SAMPLES = [
    ("AvatarSample_A", "vroid/stable/AvatarSample_A.vrm", "Fille aux cheveux longs, tenue d'écolière", "free", 15.1),
    ("AvatarSample_B", "vroid/stable/AvatarSample_B.vrm", "Fille aux couettes, style casual", "free", 15.4),
    ("AvatarSample_C", "vroid/stable/AvatarSample_C.vrm", "Garçon aux cheveux courts", "free", 13.1),
    ("Sendagaya Shino", "vroid/beta/Sendagaya_Shino.vrm", "Fille manga, uniforme", "cc0", 15.1),
    ("Sendagaya Shibu", "vroid/beta/Sendagaya_Shibu.vrm", "Garçon manga, uniforme", "cc0", 17.0),
    ("Sakurada Fumiriya", "vroid/beta/Sakurada_Fumiriya.vrm", "Fille aux cheveux roses", "cc0", 19.3),
    ("Vita", "vroid/beta/Vita.vrm", "Fille mignonne aux grands yeux", "cc0", 14.4),
    ("Vivi", "vroid/beta/Vivi.vrm", "Fille élégante", "cc0", 18.1),
    ("Victoria Rubin", "vroid/beta/Victoria_Rubin.vrm", "Jeune femme rousse", "cc0", 15.5),
    ("Darkness Shibu", "vroid/beta/Darkness_Shibu.vrm", "Version sombre, tenue gothique", "cc0", 20.4),
    ("VRoid féminin", "vroid/fem_vroid.vrm", "Base féminine VRoid, sobre", "cc0", 12.0),
    ("VRoid masculin", "vroid/masc_vroid.vrm", "Base masculine VRoid, sobre", "cc0", 11.8),
    ("Seed-san", "Seed-san/vrm/Seed-san.vrm", "Mascotte officielle du format VRM", "free", 10.7),
]

SOURCES = [
    {"id": "vroid", "name": "Personnages VRoid", "desc": "Les personnages officiels de VRoid Studio, style manga : bouche qui parle (a i u e o), "
     "clignements, regard et émotions. Gratuits, sans compte.", "kind": "VRM", "key": None, "site": "https://vroid.com/en/studio"},
    {"id": "osa", "name": "Open Source Avatars", "desc": "300+ avatars VRM gratuits (CC0 / CC-BY) : lèvres, clignements et regard compatibles.",
     "kind": "VRM", "key": None, "site": "https://www.opensourceavatars.com"},
    {"id": "sketchfab", "name": "Sketchfab", "desc": "Le plus grand catalogue : personnages, créatures, robots… en licence Creative Commons. "
     "Recherche libre ; pour télécharger, un jeton API gratuit (compte Sketchfab gratuit → Paramètres → Mot de passe et API).",
     "kind": "GLB", "key": "token", "key_url": "https://sketchfab.com/settings/password", "site": "https://sketchfab.com"},
    {"id": "polyhaven", "name": "Poly Haven", "desc": "Décors et objets photoréalistes en CC0 (plantes, meubles, statues…) — pas de personnages. "
     "Parfait pour meubler la chambre 3D de l'IA.", "kind": "GLB", "key": None, "site": "https://polyhaven.com/models"},
    {"id": "khronos", "name": "Khronos glTF", "desc": "Les modèles de démonstration officiels du format glTF : canapés en velours, chaises, lampes, "
     "jeu d'échecs, appareil photo ancien… très réalistes. Gratuits, sans compte (licence indiquée sur chaque fiche).",
     "kind": "GLB", "key": None, "site": "https://github.com/KhronosGroup/glTF-Sample-Assets"},
    {"id": "polypizza", "name": "Poly Pizza", "desc": "10 000+ modèles low-poly CC0 / CC-BY (Quaternius, Kenney, Google Poly). "
     "Clé API gratuite à créer sur poly.pizza.", "kind": "GLB", "key": "key", "key_url": "https://poly.pizza/settings/api", "site": "https://poly.pizza"},
]

EXTERNAL = [
    {"name": "Open Game Art (3D)", "url": "https://opengameart.org/art-search-advanced?field_art_type_tid%5B%5D=10", "desc": "Modèles libres (CC0, CC-BY, GPL) ; importe le .zip tel quel.", "kind": "zip"},
    {"name": "Smithsonian 3D", "url": "https://3d.si.edu/explore", "desc": "Scans de musée en CC0 (statues, fossiles…), téléchargeables en .glb.", "kind": "GLB"},
    {"name": "NASA 3D", "url": "https://science.nasa.gov/3d-resources/", "desc": "Fusées, sondes, astronautes, domaine public.", "kind": "GLB"},
    {"name": "Itch.io (3D gratuits)", "url": "https://itch.io/game-assets/free/tag-3d", "desc": "Packs de personnages gratuits ; importe le .zip, l'app trouve le modèle dedans.", "kind": "zip"},
    {"name": "VRoid Hub", "url": "https://hub.vroid.com/en/models?is_downloadable=1", "desc": "Des milliers d'avatars VRoid ; choisis-en un « téléchargeable », il sera repéré dans tes Téléchargements.", "kind": "VRM"},
    {"name": "VRoid Studio", "url": "https://vroid.com/en/studio", "desc": "Gratuit : crée ton propre personnage manga, puis Fichier → Exporter en VRM.", "kind": "Créer"},
    {"name": "Booth (VRM gratuits)", "url": "https://booth.pm/en/search/VRM?max_price=0", "desc": "Boutique des créateurs japonais, filtrée sur les modèles VRM gratuits.", "kind": "VRM"},
    {"name": "Quaternius", "url": "https://quaternius.com/", "desc": "Packs de personnages low-poly animés en CC0 (glTF / GLB).", "kind": "GLB"},
    {"name": "KayKit", "url": "https://kaylousberg.itch.io/", "desc": "Personnages et aventuriers stylisés CC0, animés.", "kind": "GLB"},
    {"name": "Kenney", "url": "https://kenney.nl/assets/category:3D", "desc": "Milliers d'objets et personnages CC0 (GLB).", "kind": "GLB"},
    {"name": "Mixamo", "url": "https://www.mixamo.com/", "desc": "Personnages riggés et animations gratuits (compte Adobe), export FBX → convertir en GLB avec Blender.", "kind": "FBX"},
]


class Marketplace:
    def __init__(self, path: Path, http_factory, offline=lambda: False):
        self.path = Path(path)
        self.http = http_factory          # () -> httpx.AsyncClient
        self.offline = offline
        self.cache_osa: dict | None = None
        self.cache_osa_ts = 0.0

    # ---------- clés ----------
    def _load(self) -> dict:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            return {}

    def _key(self, source: str) -> str:
        v = self._load().get(source, "")
        try:
            return unseal(v) if v else ""
        except Exception:
            return ""

    def set_key(self, source: str, key: str) -> None:
        d = self._load()
        if key:
            d[source] = seal(key.strip())
        else:
            d.pop(source, None)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(d), encoding="utf-8")

    def sources(self) -> dict:
        keys = self._load()
        return {"sources": [dict(s, has_key=bool(keys.get(s["id"])) if s["key"] else True) for s in SOURCES], "external": EXTERNAL}

    async def test_key(self, source: str, key: str) -> tuple[bool, str]:
        try:
            async with self.http() as c:
                if source == "sketchfab":
                    r = await c.get(f"{SKETCHFAB}/me", headers={"Authorization": f"Token {key}"})
                    return r.status_code == 200, ("Jeton Sketchfab accepté." if r.status_code == 200 else f"Jeton refusé ({r.status_code}).")
                if source == "polypizza":
                    r = await c.get(f"{POLYPIZZA}/search/robot", params={"limit": 1}, headers={"X-Auth-Token": key})
                    return r.status_code == 200, ("Clé Poly Pizza acceptée." if r.status_code == 200 else f"Clé refusée ({r.status_code}).")
        except Exception as e:
            return False, f"Vérification impossible : {e}"
        return False, "Source inconnue."

    # ---------- recherche ----------
    async def search(self, source: str, q: str = "", cursor: str = "", license: str = "", characters: bool = True, animated: bool = False) -> dict:
        if self.offline():
            return {"items": [], "error": "Mode hors connexion : le marketplace a besoin d'internet."}
        if source == "vroid":
            return self._vroid(q)
        if source == "osa":
            return await self._osa(q, cursor, license)
        if source == "sketchfab":
            return await self._sketchfab(q, cursor, license, characters, animated)
        if source == "polypizza":
            return await self._polypizza(q, cursor, license, animated)
        if source == "polyhaven":
            return await self._polyhaven(q, cursor)
        if source == "khronos":
            return await self._khronos(q, cursor)
        return {"items": [], "error": "Source inconnue."}

    async def _khronos_index(self) -> list:
        if not getattr(self, "cache_kh", None) or time.time() - getattr(self, "cache_kh_ts", 0) > 86400:
            async with self.http() as c:
                r = await c.get(KHRONOS_RAW + "model-index.json")
                r.raise_for_status()
                rows = []
                for m in r.json():
                    name, glb = m.get("name"), (m.get("variants") or {}).get("glTF-Binary")
                    if not name or not glb:
                        continue
                    tags = set(m.get("tags") or [])
                    shot = m.get("screenshot") or ""
                    page = f"https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/{name}"
                    rows.append({"source": "khronos", "id": name, "name": m.get("label") or name, "author": "Khronos glTF Sample Assets",
                                 "license": {"label": "CC0 / CC-BY", "credit": True, "commercial": True, "url": page},
                                 "thumb": (KHRONOS_RAW + f"{name}/{shot}") if shot else "", "url": KHRONOS_RAW + f"{name}/glTF-Binary/{glb}",
                                 "page": page, "format": "GLB", "animated": False, "lips": False,
                                 "tech": bool(tags & KHRONOS_SKIP) and "showcase" not in tags, "showcase": "showcase" in tags,
                                 "tags": " ".join(tags)})
                rows.sort(key=lambda x: (not x["showcase"], x["tech"], x["name"]))
                self.cache_kh, self.cache_kh_ts = rows, time.time()
        return self.cache_kh

    async def _khronos(self, q, cursor):
        rows = await self._khronos_index()
        t = (q or "").lower().strip()
        if t:
            rows = [i for i in rows if t in (i["name"] + " " + i["id"] + " " + i["tags"]).lower()]
        else:
            rows = [i for i in rows if not i["tech"]]
        start = int(cursor or 0)
        return {"items": rows[start:start + 30], "next": str(start + 30) if start + 30 < len(rows) else "", "total": len(rows)}

    async def khronos_url(self, name: str) -> str:
        """Lien du .glb d'un modèle Khronos, pris dans l'index officiel (jamais un lien venu de l'extérieur)."""
        try:
            for i in await self._khronos_index():
                if i["id"] == name:
                    return i["url"]
        except Exception:
            pass
        return KHRONOS_RAW + f"{name}/glTF-Binary/{name}.glb"

    def _vroid(self, q):
        t = (q or "").lower().strip()
        rows = []
        for name, path, desc, kind, mb in VROID_SAMPLES:
            if t and t not in (name + " " + desc).lower() and not any(w in desc.lower() for w in t.split()):
                continue
            url = VROID_RAW + path
            rows.append({"source": "vroid", "id": path, "name": name, "author": "VRoid Project", "collection": desc,
                         "license": {"label": "CC0" if kind == "cc0" else "Libre (VRoid)", "free": True, "commercial": True, "credit": False, "url": VROID_LIC_URL},
                         "thumb": "/models3d/vrmthumb?url=" + urllib.parse.quote(url, safe=""), "url": url, "page": VROID_LIC_URL,
                         "format": "VRM", "lips": True, "animated": False, "size_mb": mb})
        return {"items": rows, "next": "", "total": len(rows)}

    async def _osa(self, q, cursor, license):
        if not self.cache_osa or time.time() - self.cache_osa_ts > 86400:
            items = []
            async with self.http() as c:
                projects = (await c.get(OSA_BASE + "projects.json")).json()
                for p in projects:
                    if not p.get("is_public", True) or not p.get("avatar_data_file"):
                        continue
                    try:
                        data = (await c.get(OSA_BASE + p["avatar_data_file"])).json()
                    except Exception:
                        continue
                    for a in (data if isinstance(data, list) else data.get("avatars", [])):
                        if not a.get("model_file_url") or a.get("is_draft") or not a.get("is_public", True):
                            continue
                        L = lic(p.get("license", ""))
                        items.append({"source": "osa", "id": a.get("id"), "name": a.get("name") or "Avatar", "author": p.get("creator_id", ""),
                                      "collection": p.get("name", ""), "license": L, "thumb": _ipfs(a.get("thumbnail_url")),
                                      "url": _ipfs(a.get("model_file_url")), "page": "https://www.opensourceavatars.com", "format": "VRM",
                                      "lips": True, "animated": False})
            self.cache_osa, self.cache_osa_ts = items, time.time()
        t = (q or "").lower().strip()
        rows = [i for i in self.cache_osa if (not t or t in (i["name"] + " " + i["collection"]).lower())
                and (license != "cc0" or i["license"]["label"] == "CC0")]
        start = int(cursor or 0)
        return {"items": rows[start:start + 30], "next": str(start + 30) if start + 30 < len(rows) else "", "total": len(rows)}

    async def _sketchfab(self, q, cursor, license, characters, animated):
        params = {"type": "models", "downloadable": "true", "count": 24, "sort_by": "-likeCount", "archives_flavours": "false"}
        if q:
            params["q"] = q
        if characters:
            params["categories"] = "characters-creatures"
        if animated:
            params["animated"] = "true"
        if license == "cc0":
            params["license"] = "cc0"
        elif license == "commercial":
            params["license"] = "by"
        if cursor:
            params["cursor"] = cursor
        async with self.http() as c:
            r = await c.get(f"{SKETCHFAB}/search", params=params)
        if r.status_code != 200:
            return {"items": [], "error": f"Sketchfab a répondu {r.status_code}."}
        d = r.json()
        items = []
        for m in d.get("results", []):
            if m.get("isAgeRestricted"):
                continue   # contenu réservé aux adultes : jamais proposé
            thumbs = sorted((m.get("thumbnails") or {}).get("images", []), key=lambda x: abs((x.get("width") or 0) - 360))
            glb = (m.get("archives") or {}).get("glb") or {}
            tags = " ".join(t.get("slug", "") for t in m.get("tags") or [])
            items.append({"source": "sketchfab", "id": m["uid"], "name": m.get("name", "Modèle"), "author": (m.get("user") or {}).get("displayName", ""),
                          "author_url": (m.get("user") or {}).get("profileUrl", ""), "license": lic((m.get("license") or {}).get("label", "")),
                          "thumb": thumbs[0]["url"] if thumbs else "", "page": m.get("viewerUrl", ""), "format": "GLB",
                          "size": glb.get("size"), "faces": glb.get("faceCount") or m.get("faceCount"), "animated": bool(m.get("animationCount")),
                          "lips": "vrm" in tags or "vrm" in m.get("name", "").lower() or "viseme" in tags})
        return {"items": items, "next": (d.get("cursors") or {}).get("next") or "", "needs_key": not self._key("sketchfab")}

    async def _polypizza(self, q, cursor, license, animated):
        key = self._key("polypizza")
        if not key:
            return {"items": [], "needs_key": True, "error": "Ajoute ta clé Poly Pizza gratuite pour chercher dans ce catalogue."}
        params = {"limit": 30}
        if cursor:
            params["cursor"] = cursor
        if animated:
            params["animated"] = "true"
        if license == "cc0":
            params["license"] = 0
        async with self.http() as c:
            r = await c.get(f"{POLYPIZZA}/search/{urllib.parse.quote(q or 'character')}", params=params, headers={"X-Auth-Token": key})
        if r.status_code != 200:
            return {"items": [], "error": f"Poly Pizza a répondu {r.status_code}."}
        d = r.json()
        items = []
        for m in d.get("results", []):
            if not m.get("Download"):
                continue
            cr = m.get("Creator") or {}
            items.append({"source": "polypizza", "id": m.get("ID"), "name": m.get("Title", "Modèle"), "author": cr.get("Username", ""),
                          "author_url": cr.get("PURL", ""), "license": lic(m.get("Licence", "")), "thumb": m.get("Thumbnail", ""),
                          "url": m.get("Download"), "page": f"https://poly.pizza/m/{m.get('ID')}", "format": "GLB",
                          "faces": m.get("TriangleCount"), "animated": bool(m.get("Animated")), "lips": False})
        return {"items": items, "next": str(d.get("cursor") or "") if d.get("results") else "", "total": d.get("total")}

    async def _polyhaven(self, q, cursor):
        if not getattr(self, "cache_ph", None):
            async with self.http() as c:
                r = await c.get("https://api.polyhaven.com/assets", params={"t": "models"})
            self.cache_ph = [{"source": "polyhaven", "id": slug, "name": a.get("name", slug), "author": ", ".join((a.get("authors") or {}).keys()),
                              "license": lic("CC0"), "thumb": f"https://cdn.polyhaven.com/asset_img/thumbs/{slug}.png?width=360",
                              "page": f"https://polyhaven.com/a/{slug}", "format": "GLB", "animated": False, "lips": False,
                              "tags": " ".join((a.get("tags") or []) + (a.get("categories") or [])), "dl": a.get("download_count", 0)}
                             for slug, a in r.json().items()]
            self.cache_ph.sort(key=lambda x: -x["dl"])
        t = (q or "").lower().strip()
        rows = [i for i in self.cache_ph if not t or t in (i["name"] + " " + i["tags"]).lower()]
        start = int(cursor or 0)
        return {"items": rows[start:start + 30], "next": str(start + 30) if start + 30 < len(rows) else "", "total": len(rows)}

    # ---------- téléchargement ----------
    async def download(self, source: str, mid: str, url: str = "") -> tuple[bytes, str]:
        if self.offline():
            raise RuntimeError("Mode hors connexion activé.")
        async with self.http() as c:
            if source == "polyhaven":   # glTF en plusieurs fichiers → un seul .glb
                from .gltf_pack import pack_gltf
                files = (await c.get(f"https://api.polyhaven.com/files/{urllib.parse.quote(mid)}")).json()
                res = (files.get("gltf") or {})
                entry = (res.get("1k") or res.get("2k") or next(iter(res.values()), {})).get("gltf")
                if not entry:
                    raise RuntimeError("Pas de version glTF pour ce modèle.")
                gltf = (await c.get(entry["url"])).json()
                blobs = {}
                for rel, f in (entry.get("include") or {}).items():
                    rr = await c.get(f["url"])
                    if rr.status_code == 200:
                        blobs[rel] = rr.content
                lower = {k.lower(): k for k in blobs}
                data = pack_gltf(gltf, lambda rel: blobs.get(lower.get(rel.lower().lstrip("./"), ""), None))
                return data, "GLB"
            if source == "sketchfab":
                key = self._key("sketchfab")
                if not key:
                    raise PermissionError("Pour télécharger depuis Sketchfab, ajoute ton jeton API gratuit (bouton « Jeton » de la source).")
                r = await c.get(f"{SKETCHFAB}/models/{mid}/download", headers={"Authorization": f"Token {key}"})
                if r.status_code == 401:
                    raise PermissionError("Jeton Sketchfab refusé : recopie-le depuis sketchfab.com/settings/password.")
                if r.status_code != 200:
                    raise RuntimeError(f"Sketchfab refuse le téléchargement ({r.status_code}) : modèle peut-être plus téléchargeable.")
                d = r.json()
                link = (d.get("glb") or {}).get("url")
                if not link:
                    raise RuntimeError("Ce modèle n'existe pas en .glb sur Sketchfab.")
                url = link
            if not url:
                raise RuntimeError("Lien de téléchargement manquant.")
            r = await c.get(_ipfs(url))
        if r.status_code != 200:
            raise RuntimeError(f"Le site a répondu {r.status_code}.")
        data = r.content
        if len(data) > 150 * 1024 * 1024:
            raise RuntimeError("Fichier trop gros (plus de 150 Mo).")
        if data[:4] != b"glTF":
            raise RuntimeError("Le fichier reçu n'est pas un modèle .glb / .vrm.")
        return data, "VRM" if b'"VRM"' in data[:200000] or b'"VRMC_vrm"' in data[:200000] else "GLB"
