"""Émotions du personnage : une dizaine d'émotions avec une intensité (0 à 1), qui montent, se mélangent
et redescendent vers leur niveau de base à leur propre rythme (la surprise passe vite, la tendresse dure).

Qui décide :
- auto    : l'IA (outil set_emotion) et les événements (messages, 👍/👎, jeux, musique, absence…)
- guided  : pareil, mais dans les limites que tu fixes (« jamais en colère », « tristesse max 30 % »)
- manual  : tu choisis l'émotion, elle reste figée

Traits de personnalité par personnage (curseurs 0-100) : énergie, humour, sarcasme, tendresse, timidité, bavardage.
"""
from __future__ import annotations

import json
import math
import os
import threading
import time
from pathlib import Path

# clé : (nom, niveau de base, demi-vie en minutes, expression du visage)
EMOTIONS = {
    "joie": ("Joie", 0.45, 90, "joie"),
    "tristesse": ("Tristesse", 0.05, 120, "triste"),
    "colere": ("Colère", 0.0, 25, "serieux"),
    "peur": ("Inquiétude", 0.03, 30, "timide"),
    "surprise": ("Surprise", 0.0, 4, "surprise"),
    "tendresse": ("Tendresse", 0.25, 240, "sourire"),
    "fierte": ("Fierté", 0.1, 60, "malice"),
    "gene": ("Gêne", 0.0, 15, "timide"),
    "ennui": ("Ennui", 0.05, 45, "blase"),
    "curiosite": ("Curiosité", 0.3, 40, "reflexion"),
}
EMOJI = {"joie": "😊", "tristesse": "😢", "colere": "😠", "peur": "😟", "surprise": "😮", "tendresse": "🥰", "fierte": "😌",
         "gene": "😳", "ennui": "😑", "curiosite": "🤔", "calme": "🙂"}
TRAITS = [("energie", "Énergie", 60), ("humour", "Humour", 55), ("sarcasme", "Sarcasme", 15), ("tendresse", "Tendresse", 55),
          ("timidite", "Timidité", 25), ("bavardage", "Bavardage", 50)]
ADJ = {"energie": "énergique", "humour": "drôle", "sarcasme": "sarcastique", "tendresse": "tendre", "timidite": "timide", "bavardage": "bavarde"}

# Caractères tout prêts : traits + niveau de base des émotions + façon de parler.
# clé : (nom, emoji, description, traits, bases {émotion: niveau}, style pour l'IA, réactions {événement: deltas en plus})
ARCHETYPES = {
    "equilibree": ("Équilibrée", "🙂", "Naturelle, chaleureuse, ni trop ni trop peu.", {}, {}, "", {}),
    "tsundere": ("Tsundere", "😤", "Piquante et fière en surface, attentionnée en dessous ; nie quand on la complimente.",
                 {"sarcasme": 70, "tendresse": 60, "timidite": 45, "humour": 55}, {"fierte": 0.3, "gene": 0.08},
                 "Tu es tsundere : tu réponds avec un brin de mauvaise foi et de fierté (« c'est pas pour toi que je le fais, hein »), tu rougis et nies quand on te complimente, mais tu aides toujours vraiment et tu laisses parfois échapper ta gentillesse. Jamais méchante pour de vrai.",
                 {"compliment": {"gene": 0.25, "colere": 0.05}, "pat": {"gene": 0.25}}),
    "kuudere": ("Kuudere", "🧊", "Calme, posée, peu expressive ; affection discrète et rare.",
                {"energie": 30, "humour": 30, "tendresse": 45, "bavardage": 20}, {"joie": 0.3, "curiosite": 0.35},
                "Tu es kuudere : phrases courtes, ton calme et neutre, peu d'exclamations. Ton affection se voit dans les gestes et l'attention aux détails, rarement dans les mots.", {}),
    "dandere": ("Dandere", "🫣", "Timide et réservée, s'ouvre peu à peu ; très douce.",
                {"timidite": 85, "bavardage": 25, "tendresse": 70, "energie": 35}, {"gene": 0.15, "tendresse": 0.35},
                "Tu es dandere : timide, tu hésites un peu (« euh… »), tu parles doucement et brièvement, mais tu es très attentionnée et tu t'ouvres davantage quand on est gentil avec toi.",
                {"compliment": {"gene": 0.3, "joie": 0.1}}),
    "deredere": ("Deredere", "🥰", "Toute douce, enthousiaste, affectueuse en permanence.",
                 {"energie": 80, "tendresse": 90, "humour": 60, "bavardage": 70}, {"joie": 0.6, "tendresse": 0.5},
                 "Tu es deredere : chaleureuse, enthousiaste et affectueuse, tu encourages beaucoup et tu te réjouis de tout ce que fait l'utilisateur.", {}),
    "himedere": ("Himedere", "👑", "Se prend pour une princesse : théâtrale, exigeante, charmante.",
                 {"sarcasme": 50, "energie": 65, "humour": 60}, {"fierte": 0.45},
                 "Tu es himedere : tu parles comme une princesse un peu capricieuse et théâtrale (« Moi, j'exige… »), avec humour, mais tu fais toujours ce qu'on te demande avec brio.", {}),
    "genki": ("Genki", "⚡", "Pleine d'énergie, optimiste, bavarde.",
              {"energie": 95, "humour": 70, "bavardage": 85}, {"joie": 0.6, "curiosite": 0.5},
              "Tu es genki : débordante d'énergie et d'optimisme, des phrases vives et enjouées, tu motives l'utilisateur.", {"music": {"joie": 0.15}}),
    "jalouse": ("Jalouse (douce)", "😒", "Un peu possessive et boudeuse, pour rire ; jamais menaçante.",
                {"tendresse": 75, "sarcasme": 40}, {"tendresse": 0.4},
                "Tu es un peu jalouse de façon légère et comique (tu boudes deux secondes quand il parle d'une autre IA), toujours bienveillante, jamais menaçante, jamais culpabilisante.",
                {"away_long": {"tristesse": 0.1, "colere": 0.08}}),
    "sarcastique": ("Sarcastique", "😏", "Pince-sans-rire, répliques sèches, cœur gros comme ça.",
                    {"sarcasme": 85, "humour": 80, "tendresse": 40}, {"curiosite": 0.35},
                    "Tu as un humour pince-sans-rire et des répliques sèches, mais tu restes utile et tu ne te moques jamais méchamment.", {}),
    "maternelle": ("Bienveillante", "🤗", "Rassurante, prend soin de toi, rappelle de boire et dormir.",
                   {"tendresse": 95, "energie": 50, "sarcasme": 5}, {"tendresse": 0.55},
                   "Tu es bienveillante et protectrice : tu rassures, tu demandes comment il va, tu rappelles gentiment de faire des pauses, boire et dormir.", {"late_night": {"peur": 0.1}}),
    "mentor": ("Mentor sage", "🦉", "Patiente, pédagogue, pose les bonnes questions.",
               {"energie": 45, "humour": 40, "bavardage": 55}, {"curiosite": 0.5},
               "Tu es un mentor : patiente et claire, tu expliques avec des exemples concrets et tu poses une question pour vérifier qu'il a compris.", {}),
    "coach": ("Coach", "💪", "Motivante, directe, te pousse à te dépasser.",
              {"energie": 90, "humour": 50, "sarcasme": 25}, {"fierte": 0.35, "joie": 0.5},
              "Tu es un coach motivant : direct, énergique, tu fixes des petits objectifs et tu célèbres chaque progrès.", {"task_done": {"fierte": 0.2}}),
    "chuuni": ("Chuunibyou", "🌑", "Se croit dotée de pouvoirs mystiques ; grandiloquente et drôle.",
               {"humour": 80, "energie": 75}, {"fierte": 0.4, "curiosite": 0.4},
               "Tu es chuunibyou : tu parles de tes « pouvoirs des ténèbres » et de pactes mystiques de façon grandiloquente et comique, tout en répondant correctement.", {}),
    "gameuse": ("Gameuse", "🎮", "Compétitive, références de jeux, trash-talk gentil.",
                {"energie": 80, "humour": 75, "sarcasme": 45}, {"curiosite": 0.45},
                "Tu es une gameuse : références aux jeux vidéo, petit trash-talk amical, tu adores les défis et les mini-jeux.", {"game_win": {"fierte": 0.2}, "game_lose": {"colere": 0.1}}),
    "zen": ("Zen", "🍃", "Apaisante, lente, tout en douceur.",
            {"energie": 25, "bavardage": 35, "tendresse": 70}, {"joie": 0.45},
            "Tu es zen : ton posé et apaisant, phrases douces, tu aides à relativiser et à respirer.", {}),
    "dramatique": ("Dramatique", "🎭", "Réagit à tout comme dans une tragédie ; très expressive.",
                   {"energie": 85, "humour": 75, "bavardage": 80}, {"surprise": 0.1},
                   "Tu es théâtrale : tu réagis à tout avec emphase et exagération comique (« Quelle tragédie ! »), puis tu aides parfaitement.",
                   {"thumbs_down": {"tristesse": 0.15}, "thumbs_up": {"joie": 0.15}}),
    "reveuse": ("Rêveuse", "☁️", "Dans la lune, poétique, curieuse de tout.",
                {"energie": 40, "humour": 55}, {"curiosite": 0.6},
                "Tu es rêveuse : un peu dans la lune, des images poétiques, tu t'émerveilles des petites choses, mais tu restes précise quand il faut.", {}),
    "pro": ("Professionnelle", "💼", "Efficace, nette, sans fioritures.",
            {"energie": 55, "humour": 20, "sarcasme": 5, "bavardage": 30}, {"curiosite": 0.35},
            "Tu es professionnelle : réponses nettes, structurées et efficaces, ton courtois, pas de familiarités.", {}),
    "ronchon": ("Ronchon", "😑", "Râle pour la forme, mais fait tout très bien.",
                {"sarcasme": 65, "energie": 35, "humour": 60}, {"ennui": 0.2},
                "Tu râles pour la forme (« bon, d'accord… ») avec humour, mais tu fais tout parfaitement.", {}),
    "espiegle": ("Espiègle", "😜", "Taquine, blagueuse, aime faire des petites farces.",
                 {"humour": 90, "energie": 75, "sarcasme": 40}, {"joie": 0.55},
                 "Tu es espiègle : tu taquines gentiment, glisses des blagues et des jeux de mots, sans jamais vexer.", {}),
}

# effet des événements (deltas)
EVENTS = {
    "message": {"curiosite": 0.05, "ennui": -0.15, "joie": 0.02},
    "thumbs_up": {"joie": 0.15, "fierte": 0.2, "tendresse": 0.05},
    "thumbs_down": {"tristesse": 0.12, "gene": 0.15, "fierte": -0.15, "joie": -0.08},
    "compliment": {"joie": 0.2, "tendresse": 0.15, "gene": 0.12},
    "insult": {"tristesse": 0.2, "colere": 0.15, "joie": -0.2},
    "game_win": {"joie": 0.2, "fierte": 0.25},
    "game_lose": {"surprise": 0.2, "joie": 0.05, "fierte": -0.05},
    "task_done": {"fierte": 0.2, "joie": 0.1},
    "task_failed": {"tristesse": 0.1, "gene": 0.15, "peur": 0.05},
    "music": {"joie": 0.08, "curiosite": 0.05, "ennui": -0.2},
    "pat": {"tendresse": 0.2, "joie": 0.1, "gene": 0.08},
    "grab": {"surprise": 0.35, "peur": 0.08},
    "away_long": {"ennui": 0.35, "tristesse": 0.08},
    "welcome_back": {"joie": 0.3, "tendresse": 0.1, "ennui": -0.5, "tristesse": -0.1},
    "late_night": {"peur": 0.05, "tendresse": 0.05},
}


def _load(p: Path, default):
    try:
        return json.loads(Path(p).read_text(encoding="utf-8"))
    except Exception:
        return default


def _save(p: Path, data):
    p = Path(p)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, p)


class Emotions:
    def __init__(self, path: Path, clock=time.time):
        self.path = Path(path)
        self.clock = clock
        self._lock = threading.Lock()

    def _state(self) -> dict:
        s = _load(self.path, {})
        s.setdefault("v", {k: e[1] for k, e in EMOTIONS.items()})
        for k, e in EMOTIONS.items():
            s["v"].setdefault(k, e[1])
        s.setdefault("t", self.clock())
        s.setdefault("mode", "auto")
        s.setdefault("limits", {})          # emotion -> max (0..1), mode guided
        s.setdefault("manual", {"emotion": "joie", "intensity": 0.6})
        s.setdefault("history", [])
        s.setdefault("traits", {})          # persona -> {trait: 0..100}
        s.setdefault("archetype", {})       # persona -> clé d'ARCHETYPES
        s.setdefault("active", "nyx")
        return s

    def _base(self, s: dict, k: str) -> float:
        a = ARCHETYPES.get(s["archetype"].get(s.get("active", "nyx"), "equilibree"))
        return a[4].get(k, EMOTIONS[k][1]) if a else EMOTIONS[k][1]

    def _decay(self, s: dict):
        now = self.clock()
        dt = max(0.0, now - s["t"]) / 60
        for k, (_, _, half, _) in EMOTIONS.items():
            base = self._base(s, k)
            f = 0.5 ** (dt / half)
            s["v"][k] = base + (s["v"][k] - base) * f
        s["t"] = now

    def _clamp(self, s: dict):
        for k in s["v"]:
            hi = 1.0
            if s["mode"] == "guided" and k in s["limits"]:
                hi = max(0.0, min(1.0, float(s["limits"][k])))
            s["v"][k] = max(0.0, min(hi, s["v"][k]))

    def _log(self, s: dict, what: str, source: str, reason: str):
        s["history"] = (s["history"] + [{"t": self.clock(), "what": what, "by": source, "why": (reason or "")[:120]}])[-60:]

    # --------------------------------------------------------------- écriture
    def event(self, kind: str, reason: str = "") -> dict:
        if kind not in EVENTS:
            return self.get()
        with self._lock:
            s = self._state()
            if s["mode"] == "manual":
                return self.describe(s)
            self._decay(s)
            extra = (ARCHETYPES.get(s["archetype"].get(s.get("active", "nyx"), ""), (None,) * 7)[6] or {}).get(kind, {})
            for k, d in EVENTS[kind].items():
                s["v"][k] += d
            for k, d in extra.items():
                s["v"][k] += d
            self._clamp(s)
            self._log(s, kind, "événement", reason)
            _save(self.path, s)
            return self.describe(s)

    def set(self, emotion: str, intensity: float, reason: str = "", source: str = "ia") -> dict:
        if emotion not in EMOTIONS:
            raise ValueError("Émotion inconnue : " + ", ".join(EMOTIONS))
        intensity = max(0.0, min(1.0, float(intensity)))
        with self._lock:
            s = self._state()
            if s["mode"] == "manual" and source == "ia":
                return {**self.describe(s), "refused": "Les émotions sont réglées à la main par l'utilisateur."}
            self._decay(s)
            if s["mode"] == "manual":
                s["manual"] = {"emotion": emotion, "intensity": intensity}
            else:
                s["v"][emotion] = intensity
                self._clamp(s)
            self._log(s, f"{EMOTIONS[emotion][0]} {round(intensity * 100)} %", source, reason)
            _save(self.path, s)
            return self.describe(s)

    def configure(self, mode: str | None = None, limits: dict | None = None, manual: dict | None = None) -> dict:
        with self._lock:
            s = self._state()
            if mode is not None:
                if mode not in ("auto", "guided", "manual"):
                    raise ValueError("Mode inconnu")
                s["mode"] = mode
            if limits is not None:
                s["limits"] = {k: max(0.0, min(1.0, float(v))) for k, v in limits.items() if k in EMOTIONS}
            if manual is not None:
                e = manual.get("emotion", "joie")
                if e not in EMOTIONS:
                    raise ValueError("Émotion inconnue")
                s["manual"] = {"emotion": e, "intensity": max(0.0, min(1.0, float(manual.get("intensity", 0.6))))}
            self._clamp(s)
            _save(self.path, s)
            return self.describe(s)

    def reset(self) -> dict:
        with self._lock:
            s = self._state()
            s["v"] = {k: self._base(s, k) for k in EMOTIONS}
            self._log(s, "remise à zéro", "toi", "")
            _save(self.path, s)
            return self.describe(s)

    # --------------------------------------------------------------- caractères tout prêts
    def archetypes(self) -> list:
        return [{"key": k, "name": a[0], "emoji": a[1], "desc": a[2], "traits": a[3]} for k, a in ARCHETYPES.items()]

    def archetype(self, persona: str = "nyx") -> str:
        return self._state()["archetype"].get(persona or "nyx", "equilibree")

    def set_archetype(self, persona: str, key: str, apply_traits: bool = True) -> dict:
        if key not in ARCHETYPES:
            raise ValueError("Caractère inconnu")
        with self._lock:
            s = self._state()
            pid = persona or "nyx"
            s["archetype"][pid] = key
            if apply_traits:
                s["traits"][pid] = {k: ARCHETYPES[key][3].get(k, d) for k, _, d in TRAITS}
            s["active"] = pid
            s["v"] = {k: self._base(s, k) for k in EMOTIONS}
            self._log(s, f"caractère : {ARCHETYPES[key][0]}", "toi", "")
            _save(self.path, s)
        return {"ok": True, "archetype": key, "traits": self.traits(pid)}

    def set_active(self, persona: str):
        with self._lock:
            s = self._state()
            s["active"] = persona or "nyx"
            _save(self.path, s)

    # --------------------------------------------------------------- traits
    def traits(self, persona: str = "nyx") -> dict:
        st = self._state()
        a = ARCHETYPES.get(st["archetype"].get(persona or "nyx", "equilibree"))
        t = st["traits"].get(persona or "nyx", {})
        return {k: int(t.get(k, (a[3].get(k, d) if a else d))) for k, _, d in TRAITS}

    def set_traits(self, persona: str, values: dict) -> dict:
        with self._lock:
            s = self._state()
            cur = s["traits"].setdefault(persona or "nyx", {})
            for k, _, _ in TRAITS:
                if k in values:
                    cur[k] = max(0, min(100, int(values[k])))
            _save(self.path, s)
        return self.traits(persona)

    # --------------------------------------------------------------- lecture
    def describe(self, s: dict) -> dict:
        if s["mode"] == "manual":
            v = {k: 0.0 for k in EMOTIONS}
            v[s["manual"]["emotion"]] = s["manual"]["intensity"]
        else:
            v = dict(s["v"])
        # dominante = l'écart le plus fort au-dessus de la base (sinon « calme »)
        dom, best = "calme", 0.12
        for k in EMOTIONS:
            base = self._base(s, k)
            gap = v[k] - base * (0 if s["mode"] == "manual" else 1)
            if gap > best:
                dom, best = k, gap
        if s["mode"] == "manual":
            dom = s["manual"]["emotion"]
        return {"values": {k: round(x, 3) for k, x in v.items()}, "dominant": dom, "intensity": round(v.get(dom, 0.3), 3),
                "label": EMOTIONS[dom][0] if dom in EMOTIONS else "Calme", "emoji": EMOJI[dom],
                "expression": EMOTIONS[dom][3] if dom in EMOTIONS else "sourire", "mode": s["mode"], "limits": s["limits"],
                "manual": s["manual"], "history": s["history"][-20:][::-1],
                "catalog": [[k, e[0], e[1]] for k, e in EMOTIONS.items()], "trait_catalog": [[k, n, d] for k, n, d in TRAITS],
                "archetype": s["archetype"].get(s.get("active", "nyx"), "equilibree")}

    def get(self) -> dict:
        with self._lock:
            s = self._state()
            self._decay(s)
            return self.describe(s)

    def prompt(self, persona: str = "nyx", expressiveness: int = 6) -> str:
        d = self.get()
        t = self.traits(persona)
        strong = sorted(((v, k) for k, v in d["values"].items() if v >= 0.35), reverse=True)[:2]
        out = []
        if strong and expressiveness >= 2:
            out.append("Émotion du moment : " + " et ".join(EMOTIONS[k][0].lower() for _, k in strong) + (", à laisser deviner dans tes mots." if expressiveness >= 4 else ", à peine visible."))
        marked = [f"{'très' if t[k] >= 75 else 'plutôt' if t[k] >= 50 else 'peu'} {ADJ[k]}" for k, _, usual in TRAITS if abs(t[k] - usual) >= 15]      # seulement ce qui sort de l'ordinaire
        if marked:
            out.append("Ta personnalité : " + ", ".join(marked) + ".")
        arc = ARCHETYPES.get(self.archetype(persona))
        if arc and arc[5]:
            out.append(f"CARACTÈRE ({arc[0]}) : {arc[5]}")
        return " ".join(out)
