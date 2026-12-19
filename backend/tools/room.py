"""Chambre 3D de l'IA : un petit « cerveau » qui décide ce que le personnage fait quand personne ne lui parle.

Un modèle léger (1 à 4 milliards de paramètres, déjà installé dans Ollama) choisit la prochaine activité : lieu, geste,
émotion et une courte pensée. Sans modèle adapté (ou s'il tarde), des règles simples prennent le relais : le personnage
ne reste jamais figé. Rien ici n'agit en dehors de la chambre : ce ne sont que des animations dans l'interface.
"""
from __future__ import annotations

import json
import random
import re
import time
from pathlib import Path

ACTIONS = {
    "flaner": "se promener tranquillement dans la pièce",
    "regarder_fenetre": "regarder par la fenêtre",
    "lire": "lire assise sur le pouf",
    "ordinateur": "travailler à l'ordinateur du bureau",
    "dormir": "faire une sieste sur le lit",
    "s_etirer": "s'étirer",
    "danser": "danser un peu",
    "saluer": "faire coucou à l'utilisateur",
    "reflechir": "réfléchir, debout, une main au menton",
    "arroser": "s'occuper de la plante",
    "ranger": "ranger l'étagère",
    "s_asseoir_lit": "s'asseoir au bord du lit",
}
# lieu où chaque action se fait (la chambre connaît les coordonnées)
ACTION_SPOT = {"regarder_fenetre": "fenetre", "lire": "pouf", "ordinateur": "bureau", "dormir": "lit", "arroser": "plante",
               "ranger": "etagere", "s_asseoir_lit": "bord_lit"}
SPOTS = ["centre", "fenetre", "pouf", "bureau", "lit", "bord_lit", "plante", "etagere", "porte"]
EMOTIONS = ["neutre", "sourire", "joie", "reflexion", "timide", "surprise", "triste", "blase", "serieux"]

PROMPT = """Tu es {name}, un personnage 3D qui vit dans sa petite chambre (lit, bureau avec ordinateur, fenêtre, pouf, plante, étagère).
Personne ne te parle en ce moment : choisis librement ta prochaine activité, comme une vraie personne.
Il est {hour}. Tu viens de : {last}. Ton humeur : {mood}.
{context}
Activités possibles : {actions}.
Émotions possibles : {emotions}.
Réponds UNIQUEMENT avec ce JSON, sans rien d'autre :
{{"action": "...", "emotion": "...", "pensee": "une pensée courte à la première personne, 12 mots max", "duree": 20}}
(duree en secondes, entre 15 et 90 ; varie, ne répète pas la même activité deux fois de suite)"""

SMALL = re.compile(r"(?:^|[:\-_ ])(0\.\d|[1-4](?:\.\d)?)b\b|(?:^|[:\-_])e[24]b\b|mini|tiny|small|nano|smol|1\.5b|1\.7b|0\.6b", re.I)
NOT_CHAT = re.compile(r"embed|nomic|bge|minilm|rerank|whisper|clip|llava(?!.*\d+b)|moondream|vision-only|tts", re.I)


def _params(name: str) -> float:
    m = re.search(r"(\d+(?:\.\d+)?)b\b", name.lower())
    if m:
        return float(m.group(1))
    m = re.search(r"e(\d)b", name.lower())
    return float(m.group(1)) if m else 99.0


def pick_model(models: list[dict], loaded: list[str], prefer: str = "") -> str | None:
    """Le plus petit modèle de discussion installé (1 à 4 B, rapide, pèse peu sur la carte graphique). À défaut, un modèle
    déjà chargé (pour ne rien recharger). Sinon rien : les règles s'en occupent."""
    names = [m["name"] for m in models if not NOT_CHAT.search(m["name"])]
    if prefer and prefer in names:
        return prefer
    small = [n for n in names if _params(n) <= 4.5 or (SMALL.search(n) and _params(n) == 99.0)]
    small = [n for n in small if next((m.get("size_gb", 0) for m in models if m["name"] == n), 0) <= 4.0]
    if small:
        # préférence : déjà chargé, puis familles connues pour bien suivre un format (qwen3, gemma3, llama3.2, phi)
        def score(n):
            fam = 3 if re.search(r"qwen3|qwen2\.5", n, re.I) else 2 if re.search(r"gemma3|llama3\.2|phi", n, re.I) else 0
            return (n in loaded) * 5 + fam + min(_params(n), 4) * 0.5
        return max(small, key=score)
    return loaded[0] if loaded else None


def parse(text: str) -> dict | None:
    m = re.search(r"\{.*\}", text or "", re.S)
    if not m:
        return None
    try:
        d = json.loads(m.group(0))
    except Exception:
        return None
    act = str(d.get("action", "")).strip().lower().replace(" ", "_").replace("'", "_")
    act = next((a for a in ACTIONS if a == act or a.replace("_", "") == act.replace("_", "")), None)
    if not act:
        return None
    emo = str(d.get("emotion", "neutre")).lower()
    emo = emo if emo in EMOTIONS else "neutre"
    try:
        dur = int(float(d.get("duree", 30)))
    except Exception:
        dur = 30
    thought = re.sub(r"\s+", " ", str(d.get("pensee", "") or ""))[:90]
    return {"action": act, "spot": ACTION_SPOT.get(act, random.choice(["centre", "fenetre", "porte"]) if act == "flaner" else "centre"),
            "emotion": emo, "pensee": thought, "duree": max(12, min(120, dur))}


THOUGHTS = {
    "flaner": ["Je fais un petit tour.", "Un peu de mouvement, ça fait du bien.", "Qu'est-ce que je pourrais faire…"],
    "regarder_fenetre": ["Il fait beau dehors ?", "J'aime regarder le ciel.", "Le monde bouge, là-dehors."],
    "lire": ["Encore un chapitre…", "Ce livre est passionnant.", "J'apprends des choses."],
    "ordinateur": ["Je range mes notes.", "Je prépare des idées pour plus tard.", "Voyons les nouveautés."],
    "dormir": ["Petite sieste…", "Zzz…", "Juste cinq minutes."],
    "s_etirer": ["Ah, ça fait du bien !", "On se dégourdit."],
    "danser": ["J'ai une chanson dans la tête !", "Un, deux, un, deux…"],
    "saluer": ["Coucou !", "Tu es là ?"],
    "reflechir": ["Hmm, intéressant…", "Je réfléchis à notre dernière discussion."],
    "arroser": ["Ma plante a soif.", "Elle pousse bien."],
    "ranger": ["Un peu de rangement.", "Tout à sa place."],
    "s_asseoir_lit": ["Une petite pause.", "Je me pose un moment."],
}


def rules(last: str = "", hour: int | None = None) -> dict:
    """Sans modèle : un emploi du temps simple qui dépend de l'heure (sieste plus probable la nuit)."""
    h = time.localtime().tm_hour if hour is None else hour
    w = {a: 1.0 for a in ACTIONS}
    w["saluer"] = 0.4
    if h >= 23 or h < 7:
        w["dormir"] = 6
        w["danser"] = 0.2
    elif 12 <= h < 14:
        w["lire"] = 2.5
    elif 9 <= h < 12 or 14 <= h < 18:
        w["ordinateur"] = 3
    else:
        w["danser"] = 1.8
        w["regarder_fenetre"] = 2
    if last in w:
        w[last] = 0.05
    act = random.choices(list(w), weights=list(w.values()))[0]
    emo = {"dormir": "blase", "danser": "joie", "saluer": "joie", "reflechir": "reflexion", "lire": "sourire"}.get(act, random.choice(["neutre", "sourire"]))
    return {"action": act, "spot": ACTION_SPOT.get(act, random.choice(["centre", "fenetre", "porte"]) if act == "flaner" else "centre"),
            "emotion": emo, "pensee": random.choice(THOUGHTS[act]), "duree": random.randint(18, 55) if act != "dormir" else random.randint(45, 110)}


# Meubles et objets RÉELS de la chambre : modèles 3D Poly Haven (photoscannés / modélisés par des artistes, licence CC0),
# téléchargés une fois puis gardés sur le PC. Pour chaque place, plusieurs choix ; « » = rien à cette place.
CATALOG = {
    "lit": {"label": "Lit", "options": ["GothicBed_01", "old_bed_frame", "vintage_day_bed"]},
    "table_nuit": {"label": "Table de nuit", "options": ["ClassicNightstand_01", "painted_wooden_nightstand", "side_table_01", ""]},
    "bureau": {"label": "Bureau", "options": ["metal_office_desk", "SchoolDesk_01", "WoodenTable_02", "painted_wooden_table"]},
    "chaise": {"label": "Chaise du bureau", "options": ["modern_arm_chair_01", "WoodenChair_01", "dining_chair_02", "SchoolChair_01"]},
    "ordinateur": {"label": "Sur le bureau", "options": ["classic_laptop", "Television_01", "boombox", ""]},
    "lampe": {"label": "Lampe du bureau", "options": ["desk_lamp_arm_01", "vintage_oil_lamp", ""]},
    "pouf": {"label": "Coin lecture", "options": ["Ottoman_01", "ArmChair_01", "mid_century_lounge_chair", "GreenChair_01", "Rockingchair_01"]},
    "table_basse": {"label": "Table basse", "options": ["coffee_table_round_01", "CoffeeTable_01", "modern_coffee_table_01", ""]},
    "etagere": {"label": "Étagère", "options": ["wooden_bookshelf_worn", "Shelf_01", "wooden_display_shelves_01", "painted_wooden_shelves"]},
    "plante": {"label": "Plante", "options": ["potted_plant_01", "potted_plant_02", "potted_plant_04", ""]},
    "deco": {"label": "Au mur", "options": ["hanging_picture_frame_01", "fancy_picture_frame_01", "wall_clock", "ornate_mirror_01", ""]},
    "meuble": {"label": "Meuble en plus", "options": ["", "vintage_cabinet_01", "drawer_cabinet", "GothicCommode_01", "chinese_commode"]},
}
# Vraies textures (photos de matériaux, Poly Haven, CC0) pour le sol et les murs
FLOORS = ["laminate_floor_02", "herringbone_parquet", "plank_flooring_02", "diagonal_parquet", "rectangular_parquet", "dark_wooden_planks", "floor_tiles_06", "concrete_floor_02"]
WALLS = ["beige_wall_001", "beige_wall_002", "grey_plaster", "grey_plaster_02", "castle_brick_02_white", "brick_wall_001", "brown_planks_05", "bamboo_wall"]
ASSET_RX = re.compile(r"^(?:(?:polyhaven|sketchfab|polypizza|khronos|mine):)?[A-Za-z0-9_\-]{2,80}$")
# Sources d'objets pour la chambre (toutes avec une image de chaque objet)
OBJECT_SOURCES = [
    {"id": "polyhaven", "name": "Poly Haven", "desc": "Objets photoréalistes scannés, CC0", "key": False},
    {"id": "khronos", "name": "Khronos (démos glTF)", "desc": "Canapés, chaises, lampes, jeux d'échecs… de démonstration, très réalistes", "key": False},
    {"id": "polypizza", "name": "Poly Pizza", "desc": "10 000+ objets low-poly (Kenney, Quaternius)", "key": True},
    {"id": "sketchfab", "name": "Sketchfab", "desc": "Des millions d'objets Creative Commons", "key": True},
    {"id": "mine", "name": "Mes modèles", "desc": "Tes propres fichiers .glb importés", "key": False},
]


def _num(v, lo, hi, default):
    try:
        x = float(v)
        if x != x:   # NaN
            return default
        return max(lo, min(hi, x))
    except Exception:
        return default


def clean_place(d) -> dict:
    """Position libre d'un objet (mode « Disposer ») : x, z au sol, y hauteur, yaw en radians, s échelle."""
    if not isinstance(d, dict):
        return {}
    out = {"x": _num(d.get("x"), -3.2, 3.2, 0.0), "z": _num(d.get("z"), -2.7, 2.7, 0.0)}
    if d.get("y") is not None:
        out["y"] = _num(d.get("y"), 0.0, 2.6, 0.0)
    out["yaw"] = _num(d.get("yaw"), -7.0, 7.0, 0.0)
    out["s"] = _num(d.get("s"), 0.1, 4.0, 1.0)
    return out


def split_key(key: str) -> tuple[str, str]:
    """« sketchfab:abc » → (sketchfab, abc) ; un nom seul = Poly Haven."""
    src, _, ident = (key or "").partition(":")
    return (src, ident) if ident else ("polyhaven", key)


def allowed_asset(slug: str) -> bool:
    """Un nom de modèle Poly Haven (les meubles du catalogue ou n'importe quel objet ajouté depuis le marketplace)."""
    return bool(ASSET_RX.match(slug or ""))


class RoomConfig:
    DEFAULT = {"on": True, "model": "", "brain": "auto", "thoughts": True, "every": 1.0, "items": {}, "turn": {}, "extras": [], "walls": "", "floor": "", "meta": {}, "floor_tex": "laminate_floor_02", "wall_tex": "beige_wall_001", "place": {},
               "quality": "haute", "light": {"mode": "auto", "power": 1.0, "warm": 0.0, "lamp": "auto"}}

    def __init__(self, path: Path):
        self.path = path

    def get(self) -> dict:
        try:
            return dict(self.DEFAULT, **json.loads(self.path.read_text(encoding="utf-8")))
        except Exception:
            return dict(self.DEFAULT)

    def set(self, patch: dict) -> dict:
        cur = self.get()
        for k in self.DEFAULT:
            if k in patch:
                cur[k] = patch[k]
        cur["brain"] = cur["brain"] if cur["brain"] in ("auto", "regles") else "auto"
        cur["items"] = {k: v for k, v in dict(cur.get("items") or {}).items() if k in CATALOG and (v == "" or ASSET_RX.match(str(v)))}
        meta = {}
        for k, v in dict(cur.get("meta") or {}).items():
            if ASSET_RX.match(str(k)) and isinstance(v, dict):
                u, th = str(v.get("url") or ""), str(v.get("thumb") or "")
                meta[k] = {"name": str(v.get("name") or "")[:80], "thumb": th[:400] if th.startswith("https://") else "",
                           "url": u[:500] if u.startswith("https://") else "", "author": str(v.get("author") or "")[:80], "license": str(v.get("license") or "")[:40]}
        cur["meta"] = dict(list(meta.items())[-60:])
        ex = []
        for e in list(cur.get("extras") or [])[:24]:
            if isinstance(e, dict) and ASSET_RX.match(str(e.get("slug", ""))):
                try:
                    one = {"slug": e["slug"], "x": max(-3.1, min(3.1, float(e.get("x", 0)))), "z": max(-2.6, min(2.6, float(e.get("z", 0)))),
                           "turn": int(e.get("turn", 0)) % 4}
                    if e.get("yaw") is not None or e.get("s") is not None or e.get("y") is not None:
                        pl = clean_place(dict(e, x=one["x"], z=one["z"]))
                        one.update({k: pl[k] for k in ("yaw", "s", "y") if k in pl})
                    ex.append(one)
                except Exception:
                    pass
        cur["extras"] = ex
        cur["place"] = {k: clean_place(v) for k, v in dict(cur.get("place") or {}).items() if k in CATALOG and isinstance(v, dict)}
        cur["floor_tex"] = cur["floor_tex"] if cur.get("floor_tex") in FLOORS or cur.get("floor_tex") == "" else "laminate_floor_02"
        cur["wall_tex"] = cur["wall_tex"] if cur.get("wall_tex") in WALLS or cur.get("wall_tex") == "" else "beige_wall_001"
        cur["quality"] = cur.get("quality") if cur.get("quality") in ("standard", "haute", "uhd") else "haute"
        li = cur.get("light") if isinstance(cur.get("light"), dict) else {}
        cur["light"] = {"mode": li.get("mode") if li.get("mode") in ("auto", "jour", "soir", "nuit") else "auto",
                        "power": _num(li.get("power"), 0.4, 1.8, 1.0), "warm": _num(li.get("warm"), -1.0, 1.0, 0.0),
                        "lamp": li.get("lamp") if li.get("lamp") in ("auto", "on", "off") else "auto"}
        for k in ("walls", "floor"):
            cur[k] = cur[k] if re.match(r"^#[0-9a-fA-F]{6}$", str(cur.get(k) or "")) else ""
        cur["turn"] = {k: int(v) % 4 for k, v in dict(cur.get("turn") or {}).items() if k in CATALOG and str(v).lstrip("-").isdigit()}
        try:
            cur["every"] = max(0.3, min(3.0, float(cur["every"])))
        except Exception:
            cur["every"] = 1.0
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(cur, ensure_ascii=False), encoding="utf-8")
        return cur


def prompt_for(state: dict) -> str:
    hour = time.strftime("%H h %M")
    ctx = []
    if state.get("topic"):
        ctx.append(f"Dernier sujet avec l'utilisateur : {str(state['topic'])[:160]}")
    if state.get("away"):
        ctx.append("L'utilisateur n'est pas devant l'écran depuis un moment.")
    return PROMPT.format(name=str(state.get("name") or "Nyx")[:30], hour=hour, last=ACTIONS.get(state.get("last", ""), "arriver dans la chambre"),
                         mood=str(state.get("mood") or "calme")[:30], context="\n".join(ctx),
                         actions=", ".join(f"{k} ({v})" for k, v in ACTIONS.items()), emotions=", ".join(EMOTIONS))
