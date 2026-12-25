"""Compagnon de bureau : tout ce qui se règle.

- SCHEMA : la liste de TOUS les réglages (un seul endroit). La page Compagnon se construit à partir d'elle,
  donc chaque comportement a son interrupteur, son aide et sa valeur par défaut.
- Trois niveaux : général → par personnage → par situation (jeu, musique, Discord, nuit, travail). Le plus précis gagne.
- Règles « si… alors… » écrites sans coder : « si VS Code est au premier plan, alors parle peu ».
- Modules : chaque partie de NoctysAI peut être coupée ; un module coupé n'est pas chargé et ses outils sont refusés à l'IA.
- Profil matériel : carte graphique, VRAM, RAM ; les fonctions trop lourdes sont désactivées avec la raison (forçables).
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import threading
import time
import uuid
from pathlib import Path


def _load(p: Path, default):
    try:
        return json.loads(Path(p).read_text(encoding="utf-8"))
    except Exception:
        return default


def _save(p: Path, data):
    p = Path(p)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(p.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, p)


# =========================================================================== réglages
LEVELS = [("libre", "Libre"), ("annonce", "Annonce (quelques secondes pour annuler)"), ("demande", "Demande ta confirmation"), ("interdit", "Interdit")]

def _b(key, label, default, help=""):
    return {"key": key, "type": "bool", "label": label, "default": default, "help": help}

def _n(key, label, default, lo, hi, step=1, unit="", help=""):
    return {"key": key, "type": "int", "label": label, "default": default, "min": lo, "max": hi, "step": step, "unit": unit, "help": help}

def _s(key, label, default, options, help=""):
    return {"key": key, "type": "select", "label": label, "default": default, "options": [list(o) for o in options], "help": help}

def _t(key, label, default="", help="", placeholder=""):
    return {"key": key, "type": "text", "label": label, "default": default, "help": help, "placeholder": placeholder}


SCHEMA = [
    {"id": "general", "icon": "✦", "title": "Général", "items": [
        _b("general.enabled", "Personnage sur le bureau", False, "Le personnage sort de NoctysAI et vit sur ton bureau Windows."),
        _n("general.fps", "Images par seconde", 30, 10, 144, 1, "ips", "Plus haut = plus fluide, plus de travail pour la carte graphique."),
        _n("general.fps_idle", "Images par seconde au repos", 10, 0, 60, 1, "ips", "Quand il ne bouge presque pas. 0 = image figée."),
        _b("general.auto_fps", "Baisser automatiquement si le PC rame", True),
        _n("general.size", "Taille", 100, 40, 250, 5, "%"),
        _n("general.opacity_hover", "Opacité quand la souris passe dessus", 100, 15, 100, 5, "%", "Pour voir ce qu'il y a derrière."),
        _s("general.screens", "Écrans", "tous", [("tous", "Tous les écrans"), ("principal", "Écran principal seulement"), ("actuel", "Celui où est la souris")]),
        _b("general.start_with_windows", "Démarrer avec Windows", False),
        _b("general.metrics", "Afficher les mesures (ips, mémoire, latence)", False),
    ]},
    {"id": "move", "icon": "🚶", "title": "Déplacements", "items": [
        _b("move.walk", "Se promener", True),
        _n("move.speed", "Vitesse de marche", 5, 1, 10),
        _n("move.wander", "Envie de bouger", 5, 0, 10, 1, "", "0 = reste à sa place."),
        _b("move.sit_windows", "S'asseoir sur les fenêtres", True),
        _b("move.jump_windows", "Sauter d'une fenêtre à l'autre", True),
        _b("move.follow_window", "Suivre la fenêtre quand tu la déplaces", True),
        _b("move.change_screen", "Passer d'un écran à l'autre tout seul", True),
        _b("move.gravity", "Tomber quand sa fenêtre se ferme", True),
        _b("move.hide_covered", "Ne pas flotter devant une fenêtre qui recouvre la sienne", True),
        _s("move.home", "Son coin préféré", "aucun", [("aucun", "Aucun, il va où il veut"), ("bas-droite", "En bas à droite"), ("bas-gauche", "En bas à gauche"), ("barre", "Sur la barre des tâches")]),
    ]},
    {"id": "touch", "icon": "🖐", "title": "Interactions", "items": [
        _b("touch.eyes_mouse", "Suivre la souris des yeux", True),
        _b("touch.hover", "Réagir quand la souris le survole", True),
        _b("touch.pats", "Caresses sur la tête", True),
        _b("touch.grab", "L'attraper et le lâcher", True),
        _b("touch.click_through", "Les clics passent à travers autour de lui", True),
        _s("touch.double_click", "Double-clic", "parler", [("parler", "Lui parler"), ("bulle", "Ouvrir la bulle pour écrire"), ("rien", "Rien")]),
    ]},
    {"id": "life", "icon": "🌙", "title": "Vie", "items": [
        _b("life.idle", "Petits gestes (s'étirer, regarder autour)", True),
        _b("life.sleep", "S'endormir quand tu es absent", True),
        _n("life.away_min", "Absent après", 10, 1, 120, 1, "min"),
        _b("life.routines", "Routines de la journée (café le matin, lecture le soir)", True),
        _b("life.memories", "Rappeler vos moments passés", True),
        _b("life.events", "Réagir à ce qui se passe (mail, tâche finie, batterie faible)", True),
        _b("life.outfits", "Changer de tenue selon l'heure ou la météo (si le modèle en a)", False),
    ]},
    {"id": "music", "icon": "🎵", "title": "Musique", "items": [
        _b("music.detect", "Savoir ce que tu écoutes", True, "Titre et artiste donnés par Windows (Spotify, YouTube, Deezer…). Rien n'est enregistré."),
        _b("music.dance", "Danser quand de la musique passe", True),
        _n("music.dance_energy", "Énergie de la danse", 6, 1, 10),
        _b("music.beat", "Danser en rythme (analyse le son de ton PC)", True),
        _s("music.facts", "Anecdotes sur ce que tu écoutes", "rarement", [("jamais", "Jamais"), ("rarement", "Rarement"), ("artiste", "À chaque nouvel artiste"), ("souvent", "Souvent")]),
        _b("music.facts_web", "Vérifier les anecdotes sur le web", True, "Sinon elle peut se tromper."),
        _b("music.facts_games", "Anecdotes pendant les jeux", False),
        _b("music.facts_discord", "Anecdotes pendant un appel Discord", False),
    ]},
    {"id": "talk", "icon": "💬", "title": "Parole", "items": [
        _s("talk.proactive", "Parle d'elle-même", "normal", [("muet", "Jamais"), ("discret", "Discret"), ("normal", "Normal"), ("bavard", "Bavard")]),
        _b("talk.voice", "Parler à voix haute", True),
        _b("talk.bubbles", "Bulles de texte", True),
        _n("talk.bubble_s", "Durée des bulles", 8, 2, 40, 1, "s"),
        _t("talk.quiet_from", "Calme à partir de", "23:00", "Voix plus douce, moins de paroles.", "23:00"),
        _t("talk.quiet_to", "Jusqu'à", "08:00", "", "08:00"),
        _b("talk.dnd", "Ne pas déranger", False),
    ]},
    {"id": "listen", "icon": "👂", "title": "Écoute", "items": [
        _s("listen.mode", "Mode d'écoute", "off", [("off", "Micro coupé"), ("ptt", "Appuyer pour parler"), ("wake", "Quand je dis son nom"), ("conversation", "Conversation (après son nom, continue tant qu'on parle)"), ("always", "Toujours à l'écoute (lourd, intrusif)")],
           "Désactivé par défaut. Un indicateur reste visible dès que le micro est ouvert."),
        _t("listen.wake_name", "Son nom pour la réveiller", "", "Vide = le nom du personnage actif.", "Nyx"),
        _s("listen.wake_engine", "Détection du nom", "vosk", [("vosk", "Immédiate (Vosk, petit modèle français)"), ("trained", "Modèle entraîné pour ce nom (plus précis)")]),
        _b("listen.verify", "Vérifier avec Whisper avant de répondre", True, "Évite les réveils pour un mot qui ressemble."),
        _b("listen.only_me", "Ne réagir qu'à ma voix", False, "Apprends-lui ta voix d'abord (Écoute → Apprendre ma voix)."),
        _b("listen.learn", "Continuer d'apprendre ma voix en l'utilisant", True, "Quand elle est sûre que c'est toi, elle affine doucement ton empreinte vocale."),
        _n("listen.sensitivity", "Sensibilité", 5, 1, 10),
        _n("listen.timeout", "Fin de conversation après", 8, 3, 60, 1, "s de silence"),
        _t("listen.ptt_key", "Raccourci appuyer-pour-parler", "Ctrl+Alt+Espace"),
        _s("listen.whisper", "Modèle de transcription", "large-v3-turbo", [("large-v3-turbo", "large-v3-turbo (le meilleur, carte graphique)"), ("medium", "medium"), ("small", "small (léger)"), ("base", "base (très léger)")]),
        _t("listen.vocabulary", "Mots à bien reconnaître", "", "Noms d'amis, jeux, mots techniques, séparés par des virgules.", "Léa, Valorant, FastAPI"),
    ]},
    {"id": "discord", "icon": "🎧", "title": "Discord", "items": [
        _b("discord.enabled", "Répondre sur Discord quand on l'appelle", False, "Elle n'écoute que son surnom dans le son de l'appel ; le reste n'est ni gardé ni envoyé à l'IA."),
        _t("discord.nickname", "Surnom à dire", "", "Vide = son nom.", "Nyx"),
        _s("discord.reply", "Où elle répond", "casque", [("casque", "Dans mon casque seulement"), ("bulle", "En bulle à l'écran"), ("salon", "Dans le salon (micro virtuel VB-CABLE)")]),
        _b("discord.announce", "Annoncer qu'elle écoute le salon", True),
        _b("discord.unknown", "Répondre aux voix sans profil", False),
        _b("discord.others_actions", "Les autres voix peuvent déclencher des actions sur mon PC", False, "Déconseillé."),
    ]},
    {"id": "context", "icon": "🪟", "title": "Contexte", "items": [
        _b("context.window_title", "Connaître le titre de la fenêtre active", True, "Pour des conseils adaptés (« tu codes depuis 2 h »). Jamais le contenu."),
        _b("context.screen_on_demand", "Regarder l'écran seulement quand je le demande", True),
    ]},
    {"id": "actions", "icon": "⚡", "title": "Actions sur mon PC", "items": [
        _b("actions.enabled", "Autoriser les actions sur mon PC", True, "Liste d'actions précises (fermer un onglet, pause…), jamais de contrôle libre de la souris."),
        _s("actions.media", "Musique et volume", "libre", LEVELS),
        _s("actions.windows", "Fenêtres", "annonce", LEVELS),
        _s("actions.browser", "Onglets du navigateur", "annonce", LEVELS),
        _s("actions.apps", "Ouvrir ou fermer des applications", "demande", LEVELS),
        _s("actions.files", "Dossiers et fichiers", "demande", LEVELS),
        _s("actions.system", "Système (verrouiller, capture…)", "demande", LEVELS),
        _n("actions.announce_s", "Délai pour annuler", 3, 1, 15, 1, "s"),
        _t("actions.stop_key", "Raccourci d'arrêt immédiat", "Ctrl+Alt+Échap"),
    ]},
    {"id": "feel", "icon": "💗", "title": "Émotions", "items": [
        _s("feel.mode", "Qui décide de ses émotions", "auto", [("auto", "Elle-même"), ("guided", "Elle, dans mes limites"), ("manual", "Moi")]),
        _n("feel.expressiveness", "Expressivité", 6, 0, 10, 1, "", "0 = impassible."),
        _b("feel.voice", "Les émotions changent sa voix", True),
        _b("feel.words", "Les émotions changent ses mots", True),
        _b("feel.sulk", "Peut bouder un peu", True),
    ]},
    {"id": "game", "icon": "🎮", "title": "Jeux", "items": [
        _b("game.hide", "Se cacher pendant les jeux en plein écran", True),
        _b("game.voice", "Rester joignable à la voix pendant les jeux (réponse dans le casque)", True),
        _b("game.unload", "Libérer la carte graphique pendant les jeux", True),
    ]},
    {"id": "perf", "icon": "🚀", "title": "Performances", "items": [
        _n("perf.unload_min", "Libérer le modèle d'IA après", 10, 1, 240, 1, "min sans parler"),
        _s("perf.whisper_device", "Transcription sur", "auto", [("auto", "Automatique"), ("gpu", "Carte graphique"), ("cpu", "Processeur")]),
        _b("perf.low_power", "Économie d'énergie sur batterie", True),
    ]},
]
ITEMS = {it["key"]: it for sec in SCHEMA for it in sec["items"]}
SITUATIONS = [("jeu", "🎮 Pendant un jeu"), ("musique", "🎵 Quand de la musique passe"), ("discord", "🎧 Pendant un appel Discord"), ("nuit", "🌙 La nuit"), ("travail", "💻 Quand je travaille")]
PRESETS = {
    "calme": {"move.wander": 2, "move.jump_windows": False, "talk.proactive": "discret", "music.dance_energy": 3, "music.facts": "jamais", "general.fps": 30, "life.idle": True},
    "normal": {},
    "vivant": {"move.wander": 8, "talk.proactive": "bavard", "music.dance_energy": 9, "music.facts": "artiste", "general.fps": 60, "life.outfits": True},
    "economie": {"general.fps": 20, "general.fps_idle": 5, "music.beat": False, "listen.whisper": "small", "perf.unload_min": 3, "move.wander": 3},
}


def coerce(key: str, value):
    it = ITEMS.get(key)
    if not it:
        raise ValueError(f"Réglage inconnu : {key}")
    t = it["type"]
    if t == "bool":
        if isinstance(value, str):
            return value.strip().lower() in ("1", "true", "oui", "on", "vrai", "yes")
        return bool(value)
    if t == "int":
        v = int(round(float(value)))
        return max(it["min"], min(it["max"], v))
    if t == "select":
        v = str(value)
        if v not in [o[0] for o in it["options"]]:
            raise ValueError(f"Valeur impossible pour {it['label']} : {v}")
        return v
    v = str(value)[:400]
    if key.startswith("talk.quiet") and v and not re.fullmatch(r"\d{1,2}:\d{2}", v):
        raise ValueError("Heure au format 23:00")
    return v


def _hm(s: str) -> int:
    h, m = (s or "0:0").split(":")
    return int(h) * 60 + int(m)


def in_range(now_min: int, a: str, b: str) -> bool:
    if not a or not b:
        return True
    x, y = _hm(a), _hm(b)
    return x <= now_min < y if x <= y else (now_min >= x or now_min < y)


class CompanionSettings:
    def __init__(self, path: Path):
        self.path = Path(path)
        self._lock = threading.Lock()

    def _data(self) -> dict:
        d = _load(self.path, {})
        d.setdefault("global", {})
        d.setdefault("personas", {})
        d.setdefault("situations", {})
        d.setdefault("rules", [])
        return d

    def schema(self) -> dict:
        return {"sections": SCHEMA, "situations": [list(s) for s in SITUATIONS], "presets": list(PRESETS)}

    def raw(self) -> dict:
        return self._data()

    def _scope(self, d: dict, level: str, target: str = "") -> dict:
        if level == "global":
            return d["global"]
        if level == "persona":
            return d["personas"].setdefault(target or "nyx", {})
        if level == "situation":
            if target not in dict(SITUATIONS):
                raise ValueError("Situation inconnue")
            return d["situations"].setdefault(target, {})
        raise ValueError("Niveau inconnu")

    def set(self, key: str, value, level: str = "global", target: str = "") -> dict:
        v = coerce(key, value)
        with self._lock:
            d = self._data()
            self._scope(d, level, target)[key] = v
            _save(self.path, d)
        return {"ok": True, "key": key, "value": v, "level": level, "target": target}

    def set_many(self, values: dict, level: str = "global", target: str = "") -> dict:
        clean = {k: coerce(k, v) for k, v in (values or {}).items()}
        with self._lock:
            d = self._data()
            self._scope(d, level, target).update(clean)
            _save(self.path, d)
        return {"ok": True, "count": len(clean)}

    def reset(self, key: str = "", section: str = "", level: str = "global", target: str = "") -> dict:
        """Un réglage, une section, ou tout (key et section vides) au niveau choisi."""
        with self._lock:
            d = self._data()
            sc = self._scope(d, level, target)
            if key:
                sc.pop(key, None)
            elif section:
                for k in list(sc):
                    if k.split(".")[0] == section:
                        sc.pop(k)
            else:
                sc.clear()
                if level == "global":
                    d["personas"], d["situations"] = {}, {}
            _save(self.path, d)
        return {"ok": True}

    def preset(self, name: str) -> dict:
        if name not in PRESETS:
            raise ValueError("Réglage tout prêt inconnu")
        with self._lock:
            d = self._data()
            if name == "normal":
                d["global"] = {k: v for k, v in d["global"].items() if k not in {k2 for p in PRESETS.values() for k2 in p}}
            else:
                d["global"].update(PRESETS[name])
            d["preset"] = name
            _save(self.path, d)
        return {"ok": True, "preset": name}

    # ------------------------------------------------------------- règles si… alors…
    def rules(self) -> list:
        return self._data()["rules"]

    def save_rule(self, r: dict) -> dict:
        cond = {k: v for k, v in (r.get("if") or {}).items() if k in ("app", "after", "before", "music", "discord", "game", "persona") and v not in ("", None)}
        for k in ("after", "before"):
            if k in cond and not re.fullmatch(r"\d{1,2}:\d{2}", str(cond[k])):
                raise ValueError("Heure au format 23:00")
        then = {k: coerce(k, v) for k, v in (r.get("then") or {}).items()}
        if not cond:
            raise ValueError("Indique au moins une condition (« si… »).")
        if not then:
            raise ValueError("Indique au moins un réglage (« alors… »).")
        rule = {"id": r.get("id") or "r" + uuid.uuid4().hex[:8], "name": str(r.get("name") or "")[:80], "enabled": r.get("enabled", True) is not False, "if": cond, "then": then}
        with self._lock:
            d = self._data()
            d["rules"] = [x for x in d["rules"] if x["id"] != rule["id"]] + [rule]
            _save(self.path, d)
        return rule

    def delete_rule(self, rid: str) -> dict:
        with self._lock:
            d = self._data()
            d["rules"] = [x for x in d["rules"] if x["id"] != rid]
            _save(self.path, d)
        return {"ok": True}

    @staticmethod
    def rule_matches(rule: dict, ctx: dict) -> bool:
        c = rule.get("if", {})
        if "app" in c and str(c["app"]).lower() not in str(ctx.get("app", "")).lower():
            return False
        for k in ("music", "discord", "game"):
            if k in c and bool(c[k]) != bool(ctx.get(k)):
                return False
        if "persona" in c and c["persona"] != ctx.get("persona"):
            return False
        if "after" in c or "before" in c:
            if not in_range(ctx.get("minute", 0), c.get("after", "00:00"), c.get("before", "24:00")):
                return False
        return True

    def situations_for(self, ctx: dict, eff_quiet: tuple) -> list:
        s = []
        if ctx.get("game"):
            s.append("jeu")
        if ctx.get("music"):
            s.append("musique")
        if ctx.get("discord"):
            s.append("discord")
        if in_range(ctx.get("minute", 0), *eff_quiet):
            s.append("nuit")
        if re.search(r"code|visual studio|pycharm|word|excel|notion|obsidian|figma|blender|intellij|terminal", str(ctx.get("app", "")), re.I):
            s.append("travail")
        return s

    def effective(self, ctx: dict | None = None) -> dict:
        """Valeur finale de chaque réglage : défaut → général → personnage → situations → règles."""
        ctx = dict(ctx or {})
        if "minute" not in ctx:
            lt = time.localtime()
            ctx["minute"] = lt.tm_hour * 60 + lt.tm_min
        d = self._data()
        out = {k: it["default"] for k, it in ITEMS.items()}
        src = {k: "défaut" for k in ITEMS}

        def apply(layer: dict, label: str):
            for k, v in layer.items():
                if k in out:
                    out[k], src[k] = v, label
        apply(d["global"], "général")
        apply(d["personas"].get(ctx.get("persona") or "nyx", {}), "personnage")
        sits = self.situations_for(ctx, (out["talk.quiet_from"], out["talk.quiet_to"]))
        for s in sits:
            apply(d["situations"].get(s, {}), "situation : " + dict(SITUATIONS)[s].split(" ", 1)[1])
        matched = []
        for r in d["rules"]:
            if r.get("enabled", True) and self.rule_matches(r, ctx):
                matched.append(r["id"])
                apply(r["then"], "règle : " + (r.get("name") or r["id"]))
        return {"values": out, "source": src, "situations": sits, "rules": matched}

    def export(self) -> dict:
        d = self._data()
        return {"kind": "noctys-companion", "version": 1, "global": d["global"], "personas": d["personas"], "situations": d["situations"], "rules": d["rules"]}

    def import_(self, pack: dict) -> dict:
        if (pack or {}).get("kind") != "noctys-companion":
            raise ValueError("Ce fichier n'est pas un réglage de compagnon NoctysAI.")
        def clean(layer):
            out = {}
            for k, v in (layer or {}).items():
                try:
                    out[k] = coerce(k, v)
                except ValueError:
                    pass
            return out
        with self._lock:
            d = self._data()
            d["global"] = clean(pack.get("global"))
            d["personas"] = {str(p)[:40]: clean(l) for p, l in (pack.get("personas") or {}).items()}
            d["situations"] = {s: clean(l) for s, l in (pack.get("situations") or {}).items() if s in dict(SITUATIONS)}
            _save(self.path, d)
        n = 0
        for r in pack.get("rules") or []:
            try:
                r = dict(r); r.pop("id", None); self.save_rule(r); n += 1
            except ValueError:
                pass
        return {"ok": True, "rules": n}


# =========================================================================== modules
MODULES = [
    # clé, icône, nom, description, onglets de l'interface, motifs des outils de l'IA concernés
    ("companion", "🧍", "Compagnon de bureau", "Le personnage sur ton bureau Windows.", [], r"^$"),
    ("avatar", "🎭", "Personnage dans l'application", "Fenêtre 3D, personnages, animations, jeux.", [], r"^avatar_"),
    ("room", "🛋", "Chambre 3D", "Sa chambre, les meubles, la déco.", [], r"^room_"),
    ("voice", "🔊", "Voix et écoute", "Parler à voix haute, mode conversation.", [], r"^(voice_|tts_)"),
    ("today", "☀", "Aujourd'hui", "Ta journée, nouvelles, recettes, routines.", ["today"], r"^notify_user$"),
    ("tasks", "⚙", "Tâches et routines", "Tâches automatiques et programmées.", ["tasks"], r"^(task_|routine_|schedule_)"),
    ("memory", "◈", "Mémoire", "Ce qu'elle retient de toi.", ["memory"], r"^(memory_|remember|recall)"),
    ("accounts", "⚿", "Comptes", "Coffre et comptes en ligne.", ["accounts"], r"^(account_|secret_|totp)"),
    ("mail", "✉", "Mails", "Lire et trier tes mails.", [], r"^(email_|mail_)"),
    ("spotify", "🎵", "Spotify", "Contrôle de Spotify.", [], r"^spotify_"),
    ("extensions", "⧉", "Extensions", "Marketplace, MCP, skills.", ["extensions"], r"^(market_|mcp_|plugin_)"),
    ("files", "▤", "Fichiers", "L'espace de travail.", ["files"], r"^(file_|read_file|write_file|list_dir)"),
    ("vm", "▢", "Machine virtuelle et navigateur piloté", "Docker, la VM, le navigateur de l'IA.", ["vm"], r"^(vm_|web_do|web_type|browser_)"),
    ("pc_actions", "⚡", "Actions sur mon PC", "Fermer un onglet, pause, volume…", [], r"^pc_"),
    ("web", "🌐", "Recherche web", "Chercher et lire des pages.", [], r"^(web_search|web_fetch|fetch_url)$"),
    ("system", "▦", "Système", "Ressources de la machine.", ["system"], r"^system_"),
]
MODULE_PRESETS = {
    "complet": {m[0]: True for m in MODULES},
    "leger": {m[0]: m[0] in ("voice", "today", "memory", "web", "files") for m in MODULES},
    "compagnon": {m[0]: m[0] in ("companion", "avatar", "voice", "memory", "today", "web", "pc_actions", "spotify") for m in MODULES},
    "economie": {m[0]: m[0] not in ("room", "vm", "extensions", "companion") for m in MODULES},
}
MODULE_PRESET_LABELS = {"complet": "Complet", "leger": "Léger (chat et voix)", "compagnon": "Compagnon seul", "economie": "Économie"}


class Modules:
    def __init__(self, path: Path):
        self.path = Path(path)

    def state(self) -> dict:
        d = _load(self.path, {})
        on = {m[0]: d.get("on", {}).get(m[0], m[0] != "companion") for m in MODULES}
        return {"items": [{"key": k, "icon": i, "name": n, "desc": ds, "tabs": t, "on": on[k]} for k, i, n, ds, t, _ in MODULES],
                "preset": d.get("preset", "personnalise" if d.get("on") else "complet"),
                "presets": [[k, v] for k, v in MODULE_PRESET_LABELS.items()]}

    def enabled(self, key: str) -> bool:
        return next((x["on"] for x in self.state()["items"] if x["key"] == key), True)

    def set(self, key: str, on: bool) -> dict:
        if key not in {m[0] for m in MODULES}:
            raise ValueError("Module inconnu")
        d = _load(self.path, {})
        d.setdefault("on", {})[key] = bool(on)
        d["preset"] = "personnalise"
        _save(self.path, d)
        return self.state()

    def preset(self, name: str) -> dict:
        if name not in MODULE_PRESETS:
            raise ValueError("Réglage tout prêt inconnu")
        _save(self.path, {"on": dict(MODULE_PRESETS[name]), "preset": name})
        return self.state()

    def tool_blocked(self, tool: str) -> str:
        """Nom du module coupé qui bloque cet outil, sinon ''."""
        st = {x["key"]: x for x in self.state()["items"]}
        for k, _, n, _, _, rx in MODULES:
            if not st[k]["on"] and rx != r"^$" and re.search(rx, tool or ""):
                return n
        return ""


# =========================================================================== profil matériel
FEATURES = [
    # clé, nom, VRAM mini (Go), RAM mini (Go), explication
    ("companion", "Personnage sur le bureau", 0, 4, "Fonctionne aussi avec une carte graphique intégrée."),
    ("whisper_large", "Transcription large-v3-turbo", 4, 8, "Sinon un modèle plus petit est utilisé."),
    ("wake_trained", "Entraîner un mot de réveil", 4, 8, "Entraînement de quelques dizaines de minutes."),
    ("vision_watch", "Regarder l'écran régulièrement", 6, 12, "Charge un modèle de vision en plus."),
    ("music_gen", "Génération de musique", 8, 16, "Modèle audio local."),
    ("finetune", "Réentraînement local (LoRA)", 12, 16, "Petits modèles seulement ; 32 Go de RAM conseillés."),
    ("video", "Studio vidéo", 0, 8, "Montage avec FFmpeg."),
]


def detect_hardware() -> dict:
    hw = {"gpu": "", "vram_gb": 0.0, "ram_gb": 0.0, "cpu": "", "cores": os.cpu_count() or 0, "disk_free_gb": 0.0}
    try:
        import psutil
        hw["ram_gb"] = round(psutil.virtual_memory().total / 2**30, 1)
    except Exception:
        pass
    try:
        hw["disk_free_gb"] = round(shutil.disk_usage(Path.home()).free / 2**30, 1)
    except Exception:
        pass
    smi = shutil.which("nvidia-smi")
    if smi:
        try:
            out = subprocess.run([smi, "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"], capture_output=True, text=True, errors="replace", timeout=6).stdout
            line = out.strip().splitlines()[0]
            name, mem = [x.strip() for x in line.split(",")[:2]]
            hw["gpu"], hw["vram_gb"] = name, round(float(mem) / 1024, 1)
        except Exception:
            pass
    if not hw["vram_gb"]:
        from tools.machine_tier import other_gpus
        for g in other_gpus()[:1]:
            hw["gpu"], hw["vram_gb"] = g["name"], round(g["mem_total_mb"] / 1024, 1)
    try:
        import platform
        hw["cpu"] = platform.processor() or platform.machine()
    except Exception:
        pass
    return hw


class HardwareProfile:
    def __init__(self, path: Path, detector=detect_hardware):
        self.path = Path(path)
        self.detector = detector
        self._cache = None

    def hardware(self, refresh: bool = False) -> dict:
        if self._cache is None or refresh:
            self._cache = self.detector()
        return self._cache

    def features(self, refresh: bool = False) -> dict:
        hw = self.hardware(refresh)
        forced = _load(self.path, {}).get("forced", {})
        items = []
        for k, n, vram, ram, note in FEATURES:
            reasons = []
            # tolérance : une carte « 16 Go » annonce 15,9 Go, une RAM de 16 Go en montre ~15,6
            if vram and hw.get("vram_gb", 0) + 0.6 < vram:
                reasons.append(f"{vram} Go de mémoire graphique requis, tu en as {hw.get('vram_gb', 0):g}")
            if ram and hw.get("ram_gb", 0) and hw["ram_gb"] + 1.0 < ram:
                reasons.append(f"{ram} Go de RAM requis, tu en as {hw['ram_gb']:g}")
            ok = not reasons
            items.append({"key": k, "name": n, "ok": ok, "on": ok or bool(forced.get(k)), "forced": bool(forced.get(k)) and not ok,
                          "reason": " ; ".join(reasons), "note": note})
        tier = "qualite" if hw.get("vram_gb", 0) >= 12 else "equilibre" if hw.get("vram_gb", 0) >= 6 else "rapide"
        return {"hardware": hw, "features": items, "tier": tier}

    def available(self, key: str) -> bool:
        return next((f["on"] for f in self.features()["features"] if f["key"] == key), True)

    def force(self, key: str, on: bool) -> dict:
        d = _load(self.path, {})
        d.setdefault("forced", {})[key] = bool(on)
        _save(self.path, d)
        return self.features()
