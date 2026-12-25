"""
Le personnage vit : humeur qui évolue (joie, énergie, attachement), plusieurs personnages (nom, personnalité, modèle 3D,
voix), et mini-jeux (quiz généré par l'IA).
"""
import json
import math
import re
import threading
import time
import uuid
from pathlib import Path


def _load(p: Path, default):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return default


def _save(p: Path, data):
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(p)


# =============================================================================== humeur
class Mood:
    """Trois jauges entre 0 et 1, qui reviennent doucement vers leur niveau de base :
    joie (ce que vous vivez ensemble), énergie (l'heure de la journée), attachement (le temps passé ensemble, lent)."""
    BASE = {"joy": 0.6, "energy": 0.7, "bond": 0.3}

    def __init__(self, path: Path):
        self.path = Path(path)
        self._lock = threading.Lock()
        self.can_sulk = lambda: True      # réglage « Peut bouder un peu » de la page Compagnon

    def _state(self) -> dict:
        s = _load(self.path, {})
        for k, v in self.BASE.items():
            s.setdefault(k, v)
        s.setdefault("last_seen", 0)
        s.setdefault("t", time.time())
        s.setdefault("messages", 0)
        s.setdefault("sulk", 0)
        return s

    @staticmethod
    def _energy_for_hour(h: float) -> float:
        # pleine forme en fin de matinée et en début de soirée, fatiguée tard dans la nuit
        return max(0.15, min(1.0, 0.62 + 0.3 * math.sin((h - 7) / 24 * 2 * math.pi) - (0.35 if h >= 23 or h < 6 else 0)))

    def _decay(self, s: dict, now: float):
        dt = max(0.0, now - s.get("t", now)) / 3600
        k = 1 - math.exp(-dt / 6)       # retour vers la base en quelques heures
        s["joy"] += (self.BASE["joy"] - s["joy"]) * k
        h = time.localtime(now).tm_hour + time.localtime(now).tm_min / 60
        s["energy"] += (self._energy_for_hour(h) - s["energy"]) * min(1.0, k * 3 + 0.2)
        s["sulk"] = max(0.0, s.get("sulk", 0) - dt * 0.5) if self.can_sulk() else 0
        s["t"] = now

    def event(self, kind: str) -> dict:
        now = time.time()
        with self._lock:
            s = self._state()
            self._decay(s, now)
            gap = now - s["last_seen"] if s["last_seen"] else 0
            clamp = lambda x: max(0.0, min(1.0, x))  # noqa: E731
            if kind == "message":
                if gap > 8 * 3600:
                    s["joy"] = clamp(s["joy"] + 0.18)          # contente de te revoir
                s["joy"] = clamp(s["joy"] + 0.015)
                s["bond"] = clamp(s["bond"] + 0.004)
                s["messages"] += 1
                s["last_seen"] = now
            elif kind == "thumbs_up":
                s["joy"] = clamp(s["joy"] + 0.08); s["bond"] = clamp(s["bond"] + 0.01); s["sulk"] = 0
            elif kind == "thumbs_down":
                s["joy"] = clamp(s["joy"] - 0.07); s["sulk"] = min(2.0, s.get("sulk", 0) + 0.6) if self.can_sulk() else 0
            elif kind == "game_win":
                s["joy"] = clamp(s["joy"] + 0.06)
            elif kind == "game_lose":
                s["joy"] = clamp(s["joy"] + 0.03)            # elle est bonne joueuse
            elif kind == "compliment":
                s["joy"] = clamp(s["joy"] + 0.1); s["bond"] = clamp(s["bond"] + 0.01)
            _save(self.path, s)
            return self.describe(s)

    def get(self) -> dict:
        with self._lock:
            s = self._state()
            self._decay(s, time.time())
            _save(self.path, s)
            return self.describe(s)

    @staticmethod
    def describe(s: dict) -> dict:
        joy, en, bond = s["joy"], s["energy"], s["bond"]
        if s.get("sulk", 0) > 0.8:
            label, emo, emoji = "un peu vexée", "triste", "😕"
        elif en < 0.3:
            label, emo, emoji = "fatiguée", "calme", "😴"
        elif joy > 0.82:
            label, emo, emoji = "rayonnante", "joie", "😄"
        elif joy > 0.66:
            label, emo, emoji = "de bonne humeur", "sourire", "🙂"
        elif joy < 0.35:
            label, emo, emoji = "morose", "triste", "😔"
        else:
            label, emo, emoji = "sereine", "calme", "😌"
        gap = time.time() - s["last_seen"] if s.get("last_seen") else 0
        return {"joy": round(joy, 3), "energy": round(en, 3), "bond": round(bond, 3), "label": label, "emotion": emo, "emoji": emoji,
                "messages": s.get("messages", 0), "since_last": round(gap)}

    def prompt(self) -> str:
        d = self.get()
        close = "très proche de l'utilisateur" if d["bond"] > 0.7 else "proche de l'utilisateur" if d["bond"] > 0.45 else "en train d'apprendre à le connaître"
        return (f"\nTON HUMEUR DU MOMENT : {d['label']} (énergie {'basse' if d['energy'] < 0.35 else 'bonne' if d['energy'] > 0.65 else 'moyenne'}), "
                f"{close}. Laisse-la colorer légèrement ton ton, sans en parler sauf si on te le demande ; ne laisse jamais ton humeur "
                "nuire à la qualité de l'aide.\n")


# =============================================================================== personnages
DEFAULT_PERSONA = {"id": "nyx", "name": "Nyx", "emoji": "🌙", "color": "#8b7cff", "prompt": "", "avatar": "", "voice": {}, "builtin": True}


class Personas:
    def __init__(self, path: Path):
        self.path = Path(path)
        self._lock = threading.Lock()

    def _data(self) -> dict:
        d = _load(self.path, {})
        d.setdefault("items", [])
        d.setdefault("active", "nyx")
        if not any(x["id"] == "nyx" for x in d["items"]):
            d["items"].insert(0, dict(DEFAULT_PERSONA))
        return d

    def list(self) -> dict:
        return self._data()

    def active(self) -> dict:
        d = self._data()
        return next((x for x in d["items"] if x["id"] == d["active"]), d["items"][0])

    def save(self, p: dict) -> dict:
        name = str(p.get("name", "")).strip()[:40]
        if not name:
            return {"error": "Donne-lui un nom."}
        with self._lock:
            d = self._data()
            it = next((x for x in d["items"] if p.get("id") and x["id"] == p["id"]), None)
            if not it:
                if len(d["items"]) >= 12:
                    return {"error": "12 personnages au plus."}
                it = {"id": uuid.uuid4().hex[:8], "created": time.time()}
                d["items"].append(it)
            v = p.get("voice") if isinstance(p.get("voice"), dict) else {}
            it.update({"name": name, "emoji": str(p.get("emoji") or "✨")[:4], "color": str(p.get("color") or "#8b7cff")[:9],
                       "prompt": str(p.get("prompt") or "")[:2000], "avatar": str(p.get("avatar") or "")[:80],
                       "voice": {"engine": str(v.get("engine") or "")[:20], "voice": str(v.get("voice") or "")[:120]}})
            _save(self.path, d)
            return {"ok": True, "item": it}

    def set_active(self, pid: str) -> dict:
        with self._lock:
            d = self._data()
            if not any(x["id"] == pid for x in d["items"]):
                return {"error": "Personnage introuvable."}
            d["active"] = pid
            _save(self.path, d)
            return {"ok": True, "item": self.active()}

    def delete(self, pid: str) -> bool:
        if pid == "nyx":
            return False
        with self._lock:
            d = self._data()
            d["items"] = [x for x in d["items"] if x["id"] != pid]
            if d["active"] == pid:
                d["active"] = "nyx"
            _save(self.path, d)
            return True

    def prompt(self) -> str:
        a = self.active()
        if a.get("id") == "nyx" and not a.get("prompt"):
            return ""
        return (f"\nTON PERSONNAGE : tu t'appelles {a['name']}." + (f" Ta personnalité : {a['prompt']}" if a.get("prompt") else "")
                + " Garde ce caractère dans toutes tes réponses, sans jamais sacrifier l'exactitude ni la sécurité.\n")


# =============================================================================== mini-jeux
QUIZ_BANK = [
    {"q": "Quelle planète est la plus proche du Soleil ?", "choices": ["Vénus", "Mercure", "Mars", "Terre"], "a": 1, "why": "Mercure tourne à environ 58 millions de km du Soleil."},
    {"q": "Combien de côtés a un hexagone ?", "choices": ["5", "6", "7", "8"], "a": 1, "why": "Hexa = six."},
    {"q": "Qui a peint La Joconde ?", "choices": ["Michel-Ange", "Raphaël", "Léonard de Vinci", "Botticelli"], "a": 2, "why": "Léonard de Vinci, au début du XVIe siècle."},
    {"q": "Quel est le symbole chimique de l'or ?", "choices": ["Ag", "Au", "Or", "Go"], "a": 1, "why": "Du latin aurum."},
    {"q": "En quelle année l'homme a-t-il marché sur la Lune pour la première fois ?", "choices": ["1965", "1969", "1972", "1959"], "a": 1, "why": "Apollo 11, juillet 1969."},
    {"q": "Quel est le plus long fleuve de France ?", "choices": ["La Seine", "Le Rhône", "La Loire", "La Garonne"], "a": 2, "why": "La Loire, environ 1 000 km."},
    {"q": "Combien d'octets dans un kilooctet (au sens SI) ?", "choices": ["1000", "1024", "100", "8"], "a": 0, "why": "Kilo = 1000 ; 1024 octets, c'est un kibioctet."},
    {"q": "Quel langage a été créé par Guido van Rossum ?", "choices": ["Ruby", "Python", "Perl", "Go"], "a": 1, "why": "Python, publié en 1991."},
]

QUIZ_PROMPT = """Écris un quiz de {n} questions en français sur le thème : {theme}. Niveau : {level}.
Réponds UNIQUEMENT avec un tableau JSON, sans texte autour :
[{{"q": "question", "choices": ["choix 1", "choix 2", "choix 3", "choix 4"], "a": 0, "why": "explication courte (une phrase)"}}]
"a" est l'indice (0 à 3) de la bonne réponse. Les faits doivent être exacts et vérifiables ; une seule bonne réponse par question."""


def parse_quiz(text: str, n: int) -> list:
    m = re.search(r"\[[\s\S]*\]", text or "")
    if not m:
        return []
    try:
        arr = json.loads(m.group(0))
    except Exception:
        return []
    out = []
    for it in arr:
        try:
            ch = [str(c)[:120] for c in it["choices"]][:4]
            a = int(it["a"])
            if len(ch) >= 2 and 0 <= a < len(ch) and str(it["q"]).strip():
                out.append({"q": str(it["q"])[:300], "choices": ch, "a": a, "why": str(it.get("why", ""))[:300]})
        except Exception:
            continue
    return out[:n]
