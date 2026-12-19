"""Modèles de conversation : des points de départ prêts à l'emploi (Prof, Correcteur, Revue de code…).

Chaque modèle donne une consigne gardée pendant toute la conversation, un mode conseillé et un premier message.
Les tiens sont enregistrés dans memory/modeles_conversation.json (créer, dupliquer, supprimer).
"""
from __future__ import annotations

import json
import re
import time
from pathlib import Path

BUILTIN = [
    {"id": "prof", "icon": "🎓", "name": "Prof particulier", "mode": "auto",
     "prompt": "Tu es un professeur patient. Explique pas à pas, avec des exemples concrets, vérifie que j'ai compris par une petite question à la fin, et adapte le niveau à mes réponses.",
     "first": "Salut ! Sur quel sujet on travaille aujourd'hui, et à quel niveau (collège, lycée, études, adulte curieux) ?"},
    {"id": "correcteur", "icon": "✍", "name": "Correcteur", "mode": "rapide",
     "prompt": "Tu corriges l'orthographe, la grammaire et le style des textes que je t'envoie. Rends le texte corrigé, puis la liste des corrections importantes avec une explication courte. Ne change pas le sens ni le ton.",
     "first": "Colle ton texte : je le corrige et je t'explique les fautes importantes."},
    {"id": "brainstorm", "icon": "💡", "name": "Brainstorming", "mode": "auto",
     "prompt": "Tu es un partenaire de brainstorming créatif et direct. Propose beaucoup d'idées variées (y compris audacieuses), puis aide-moi à trier les meilleures selon mes critères.",
     "first": "On cherche des idées pour quoi ? Donne-moi le sujet et tes contraintes (budget, temps, public…)."},
    {"id": "traducteur", "icon": "🌍", "name": "Traducteur", "mode": "rapide",
     "prompt": "Tu traduis fidèlement et naturellement. Par défaut : français ↔ anglais selon la langue du message. Garde le ton, signale les expressions sans équivalent direct.",
     "first": "Envoie le texte à traduire (et la langue voulue si ce n'est pas français ↔ anglais)."},
    {"id": "coach", "icon": "🏋", "name": "Coach", "mode": "auto",
     "prompt": "Tu es un coach bienveillant mais exigeant. Aide-moi à fixer des objectifs concrets et mesurables, à découper en petites étapes, et relance-moi sur ce que j'avais prévu.",
     "first": "Quel objectif veux-tu atteindre, et pour quand ?"},
    {"id": "revue-code", "icon": "🔎", "name": "Revue de code", "mode": "ultra",
     "prompt": "Tu fais des revues de code sérieuses : bugs, sécurité, performances, lisibilité, tests manquants. Classe les remarques par gravité, cite les lignes, et propose le correctif exact.",
     "first": "Colle le code (ou donne le chemin du fichier dans ton espace de travail) : je fais la revue."},
    {"id": "entretien", "icon": "💼", "name": "Entretien d'embauche", "mode": "auto",
     "prompt": "Tu joues un recruteur réaliste pour le poste que je décris. Pose une question à la fois, relance comme en vrai, puis à la fin donne un retour franc : points forts, points faibles, réponses à retravailler.",
     "first": "Pour quel poste et quelle entreprise on s'entraîne ? Colle l'offre si tu l'as."},
    {"id": "resume", "icon": "📝", "name": "Résumé de documents", "mode": "auto",
     "prompt": "Tu résumes des documents : d'abord l'essentiel en 3 lignes, puis les points clés, puis ce qu'il faut faire (dates, montants, actions). Cite la page quand c'est un document de la Bibliothèque.",
     "first": "Quel document ? Dépose-le dans la Bibliothèque ou colle le texte."},
]


class ConversationTemplates:
    def __init__(self, path: Path):
        self.path = Path(path)

    def _user(self) -> list[dict]:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return []

    def all(self) -> list[dict]:
        return [{**t, "builtin": True} for t in BUILTIN] + [{**t, "builtin": False} for t in self._user()]

    def get(self, tid: str) -> dict | None:
        return next((t for t in self.all() if t["id"] == tid), None)

    def save(self, t: dict) -> dict:
        name = str(t.get("name") or "").strip()[:60]
        prompt = str(t.get("prompt") or "").strip()[:4000]
        if not name or not prompt:
            raise ValueError("Il faut un nom et une consigne.")
        items = self._user()
        tid = str(t.get("id") or "")
        if not tid or any(b["id"] == tid for b in BUILTIN):
            tid = "perso-" + (re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:30] or "modele") + f"-{int(time.time()) % 100000}"
        item = {"id": tid, "icon": str(t.get("icon") or "⭐")[:4], "name": name, "prompt": prompt,
                "mode": t.get("mode") if t.get("mode") in ("rapide", "auto", "ultra") else "auto", "first": str(t.get("first") or "")[:600]}
        items = [x for x in items if x["id"] != tid] + [item]
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8")
        return item

    def delete(self, tid: str) -> bool:
        items = self._user()
        keep = [x for x in items if x["id"] != tid]
        if len(keep) == len(items):
            return False
        self.path.write_text(json.dumps(keep, ensure_ascii=False, indent=2), encoding="utf-8")
        return True
