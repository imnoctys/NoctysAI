"""
Leçons apprises : ce que l'IA retient de ses erreurs (corrections de l'utilisateur, réponses notées 👎,
défis ratés). Chaque leçon est une règle courte et générale. Les plus pertinentes pour le message en
cours sont ajoutées à ses instructions : c'est un vrai apprentissage, qui survit aux redémarrages,
sans réentraîner le modèle.
"""
from __future__ import annotations

import json
import re
import time
import unicodedata
import uuid
from pathlib import Path

_STOP = set("""le la les un une des de du d l et ou a au aux en dans sur pour par avec sans que qui quoi est sont ce cet cette ces
mon ma mes ton ta tes son sa ses je tu il elle on nous vous ils elles me te se y ne pas plus moins tres fais fait faire moi toi
peux peut veux veut comment quand quel quelle quels quelles toujours jamais bien tout tous quand avant apres the and for""".split())


def _words(text: str) -> set:
    t = unicodedata.normalize("NFKD", str(text).lower()).encode("ascii", "ignore").decode()
    return {w[:6] for w in re.findall(r"[a-z0-9+#]{3,}", t) if w not in _STOP}


class LessonStore:
    def __init__(self, path: Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)

    def _load(self) -> list[dict]:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            return []

    def _save(self, items: list[dict]):
        self.path.write_text(json.dumps(items, ensure_ascii=False, indent=1), encoding="utf-8")

    def list(self) -> list[dict]:
        return sorted(self._load(), key=lambda x: -x.get("created", 0))

    def add(self, text: str, category: str = "général", source: str = "", context: str = "") -> dict | None:
        text = re.sub(r"\s+", " ", str(text or "")).strip().strip("-•* ")
        if len(text) < 8:
            return None
        items = self._load()
        # Pas de doublon : une leçon presque identique est renforcée au lieu d'être recopiée
        w = _words(text)
        for it in items:
            iw = _words(it["text"])
            if w and iw and len(w & iw) / max(1, len(w | iw)) > 0.7:
                it["weight"] = it.get("weight", 1) + 1
                it["updated"] = time.time()
                self._save(items)
                return it
        item = {"id": uuid.uuid4().hex[:10], "text": text[:400], "category": str(category or "général")[:40],
                "source": str(source or "")[:80], "context": str(context or "")[:300], "created": time.time(),
                "enabled": True, "uses": 0, "weight": 1}
        items.append(item)
        if len(items) > 400:   # on garde les plus utiles
            items.sort(key=lambda x: (x.get("weight", 1) + x.get("uses", 0) * 0.2, x.get("created", 0)))
            items = items[-400:]
        self._save(items)
        return item

    def update(self, lid: str, **changes) -> bool:
        items = self._load()
        for it in items:
            if it["id"] == lid:
                for k in ("text", "category", "enabled"):
                    if k in changes and changes[k] is not None:
                        it[k] = changes[k] if k == "enabled" else str(changes[k])[:400]
                self._save(items)
                return True
        return False

    def delete(self, lid: str) -> bool:
        items = self._load()
        n = len(items)
        items = [i for i in items if i["id"] != lid]
        self._save(items)
        return len(items) != n

    def relevant(self, message: str, k: int = 6) -> list[dict]:
        items = [i for i in self._load() if i.get("enabled", True)]
        if not items:
            return []
        mw = _words(message)
        scored = []
        now = time.time()
        for it in items:
            overlap = len(mw & (_words(it["text"]) | _words(it.get("context", "")) | _words(it.get("category", ""))))
            general = 0.6 if it.get("category") in ("général", "style", "méthode") else 0
            recency = 0.5 if now - it.get("created", 0) < 3 * 86400 else 0
            score = overlap * 1.5 + general + recency + min(2, it.get("weight", 1) * 0.3)
            if overlap or general:
                scored.append((score, it))
        scored.sort(key=lambda x: -x[0])
        picked = [it for _, it in scored[:k]]
        if picked:   # compteur d'utilisation (pour garder les leçons utiles)
            ids = {p["id"] for p in picked}
            all_items = self._load()
            for it in all_items:
                if it["id"] in ids:
                    it["uses"] = it.get("uses", 0) + 1
            self._save(all_items)
        return picked

    def prompt_section(self, message: str) -> str:
        picked = self.relevant(message)
        if not picked:
            return ""
        lines = "\n".join(f"- {p['text']}" for p in picked)
        return ("\n\nLEÇONS QUE TU AS APPRISES (de tes erreurs passées et des corrections de l'utilisateur — applique-les) :\n"
                + lines + "\n")

    def stats(self) -> dict:
        items = self._load()
        cats: dict[str, int] = {}
        for i in items:
            cats[i.get("category", "général")] = cats.get(i.get("category", "général"), 0) + 1
        return {"total": len(items), "enabled": sum(1 for i in items if i.get("enabled", True)), "categories": cats}


LESSON_PROMPT = """Tu analyses une de tes erreurs pour en tirer UNE leçon durable.

Situation :
{situation}

Écris UNE seule leçon : une règle générale, courte (une ou deux phrases, 35 mots max), à l'impératif, utile pour
des cas SIMILAIRES à l'avenir (pas seulement celui-ci). Pas de préambule, pas de guillemets, pas de liste.
Commence par la catégorie entre crochets parmi : [code] [maths] [recherche] [style] [méthode] [outils] [faits] [français].
Exemple : [maths] Pour un pourcentage de remise, retrouve le prix initial en divisant par (1 − remise), jamais en ajoutant la remise."""


def parse_lesson(raw: str) -> tuple[str, str]:
    raw = re.sub(r"<think>[\s\S]*?</think>", "", raw or "")
    # Une « leçon » qui ressemble à du code ou à un appel d'outil n'en est pas une
    if "<tool_call" in raw or raw.strip().startswith("{"):
        return "", "général"
    lines = [re.sub(r"[*`]", "", l).strip().strip('"«» ') for l in raw.strip().splitlines()]
    lines = [l for l in lines if l]
    raw = next((l for l in lines if re.match(r"^\[[^\]]{2,20}\]", l)), lines[-1] if lines else "")
    if raw.count("{") > 1 or len(raw) > 400:
        return "", "général"
    m = re.match(r"^\[([^\]]{2,20})\]\s*(.+)$", raw)
    if m:
        return m.group(2).strip(), m.group(1).strip().lower()
    return raw, "général"
