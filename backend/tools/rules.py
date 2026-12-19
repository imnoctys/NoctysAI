"""
Règles personnelles de l'IA, qu'elle peut modifier elle-même (et toi aussi, depuis Réglages).

Ce sont ses habitudes de travail et préférences : ton, format des réponses, langue, façons de faire...
Elles sont ajoutées à son prompt système à chaque message. Chaque changement (le sien ou le tien) est
inscrit dans un journal, avec l'ancienne version, et peut être annulé d'un clic.

Ce qui reste fixe et n'est PAS une règle modifiable : les limites de sécurité du prompt système
(pas de contournement de CAPTCHA/vérifications, pas de contrôle de ton vrai bureau Windows...).
"""
import json
import threading
import time
import uuid
from pathlib import Path

MAX_RULES = 60
MAX_RULE_CHARS = 600

DEFAULT_RULES = [
    "Réponds en français, de façon claire et directe, sauf si on me parle dans une autre langue.",
    "Quand une information peut avoir changé récemment (prix, versions, actualités), je la vérifie avec research avant de répondre.",
    "Quand je modifie une de mes règles ou un de mes réglages, je le dis à l'utilisateur en une phrase.",
]


class RuleStore:
    def __init__(self, path: str, journal_path: str):
        self.path = Path(path)
        self.journal_path = Path(journal_path)
        self._lock = threading.Lock()
        if not self.path.exists():
            now = time.time()
            self._save([{"id": uuid.uuid4().hex[:8], "text": t, "author": "défaut", "enabled": True,
                         "created": now, "updated": now} for t in DEFAULT_RULES])

    # ---------- stockage ----------
    def load(self) -> list[dict]:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            return []

    def _save(self, rules: list[dict]):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(rules, ensure_ascii=False, indent=2), encoding="utf-8")

    def journal(self, limit: int = 100) -> list[dict]:
        try:
            items = json.loads(self.journal_path.read_text(encoding="utf-8"))
        except Exception:
            items = []
        return items[-limit:][::-1]

    def log(self, entry: dict):
        try:
            items = json.loads(self.journal_path.read_text(encoding="utf-8"))
        except Exception:
            items = []
        items.append({"id": uuid.uuid4().hex[:8], "time": time.time(), **entry})
        self.journal_path.parent.mkdir(parents=True, exist_ok=True)
        self.journal_path.write_text(json.dumps(items[-500:], ensure_ascii=False, indent=2), encoding="utf-8")

    # ---------- opérations ----------
    @staticmethod
    def _clean(text: str) -> str:
        return " ".join(str(text or "").split())[:MAX_RULE_CHARS]

    def add(self, text: str, author: str = "toi", reason: str = "") -> str:
        text = self._clean(text)
        if not text:
            return "Règle vide."
        with self._lock:
            rules = self.load()
            if len(rules) >= MAX_RULES:
                return f"Déjà {MAX_RULES} règles : regroupe ou supprime-en avant d'en ajouter."
            if any(r["text"].lower() == text.lower() for r in rules):
                return "Cette règle existe déjà."
            now = time.time()
            rule = {"id": uuid.uuid4().hex[:8], "text": text, "author": author, "enabled": True,
                    "created": now, "updated": now}
            rules.append(rule)
            self._save(rules)
        self.log({"kind": "rule_add", "author": author, "rule_id": rule["id"], "new": text, "reason": reason})
        return f"Règle ajoutée (id {rule['id']})."

    def update(self, rule_id: str, text: str, author: str = "toi", reason: str = "") -> str:
        text = self._clean(text)
        if not text:
            return "Règle vide : utilise remove_rule pour la supprimer."
        with self._lock:
            rules = self.load()
            rule = next((r for r in rules if r["id"] == rule_id), None)
            if not rule:
                return f"Règle introuvable : {rule_id}"
            old = rule["text"]
            rule.update(text=text, updated=time.time(), author=author)
            self._save(rules)
        self.log({"kind": "rule_update", "author": author, "rule_id": rule_id, "old": old, "new": text, "reason": reason})
        return f"Règle {rule_id} modifiée."

    def remove(self, rule_id: str, author: str = "toi", reason: str = "") -> str:
        with self._lock:
            rules = self.load()
            rule = next((r for r in rules if r["id"] == rule_id), None)
            if not rule:
                return f"Règle introuvable : {rule_id}"
            self._save([r for r in rules if r["id"] != rule_id])
        self.log({"kind": "rule_remove", "author": author, "rule_id": rule_id, "old": rule["text"], "reason": reason})
        return f"Règle {rule_id} supprimée."

    def set_enabled(self, rule_id: str, enabled: bool, author: str = "toi") -> str:
        with self._lock:
            rules = self.load()
            for r in rules:
                if r["id"] == rule_id:
                    r["enabled"] = bool(enabled)
            self._save(rules)
        return f"Règle {rule_id} {'activée' if enabled else 'désactivée'}."

    def undo(self, entry_id: str) -> str:
        """Annule une entrée du journal (règle remise comme avant)."""
        entry = next((e for e in self.journal(500) if e["id"] == entry_id), None)
        if not entry:
            return "Entrée du journal introuvable."
        kind = entry["kind"]
        if kind == "rule_add":
            return self.remove(entry["rule_id"], "toi", "annulation")
        if kind == "rule_update":
            return self.update(entry["rule_id"], entry["old"], "toi", "annulation")
        if kind == "rule_remove":
            with self._lock:
                rules = self.load()
                now = time.time()
                rules.append({"id": entry["rule_id"], "text": entry["old"], "author": "toi", "enabled": True,
                              "created": now, "updated": now})
                self._save(rules)
            self.log({"kind": "rule_add", "author": "toi", "rule_id": entry["rule_id"], "new": entry["old"], "reason": "annulation"})
            return "Règle restaurée."
        return "Cette entrée s'annule depuis le réglage concerné."

    # ---------- pour l'agent ----------
    def describe(self) -> str:
        rules = self.load()
        if not rules:
            return "Aucune règle."
        return "\n".join(f"- [{r['id']}] {'' if r.get('enabled', True) else '(désactivée) '}{r['text']}  (par {r['author']})"
                         for r in rules)

    def prompt_section(self) -> str:
        active = [r for r in self.load() if r.get("enabled", True)]
        if not active:
            return ""
        lines = "\n".join(f"- {r['text']}" for r in active)
        return ("\n\nTES RÈGLES PERSONNELLES (toi et l'utilisateur pouvez les modifier ; respecte-les) :\n" + lines)
