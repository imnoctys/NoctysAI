"""
Mémoire à long terme de l'agent : stocke des notes/faits avec leur embedding,
et permet de retrouver les plus pertinents pour une requête donnée (recherche
sémantique locale, sans base de données externe — juste un JSON + cosinus).

Ça rend l'agent "plus intelligent" dans la durée : il peut se souvenir de tes
préférences, de décisions prises, de résultats de recherches passées, etc.,
d'une session à l'autre.
"""
import json
import math
import time
import uuid
from pathlib import Path


def _cosine(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return -1.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0 or nb == 0:
        return -1.0
    return dot / (na * nb)


class MemoryStore:
    def __init__(self, llm_client, store_path: str):
        self.llm = llm_client
        self.path = Path(store_path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        if not self.path.exists():
            self.path.write_text("[]", encoding="utf-8")

    def _load(self) -> list[dict]:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            return []

    def _save(self, entries: list[dict]):
        self.path.write_text(json.dumps(entries, ensure_ascii=False, indent=2), encoding="utf-8")

    async def remember(self, text: str, tags: str = "") -> str:
        """Enregistre une information pour s'en souvenir plus tard."""
        try:
            vector = await self.llm.embed(text)
        except Exception as e:
            vector = []
            note = f" (embedding indisponible : {e} — le modèle d'embedding est-il configuré/pullé ?)"
        else:
            note = ""
        entries = self._load()
        entries.append({
            "id": str(uuid.uuid4())[:8],
            "text": text,
            "tags": tags,
            "vector": vector,
            "created_at": time.time(),
        })
        self._save(entries)
        return f"Mémorisé (id: {entries[-1]['id']}).{note}"

    async def recall(self, query: str, k: int = 5) -> str:
        """Retrouve les souvenirs les plus pertinents par rapport à une requête."""
        entries = self._load()
        if not entries:
            return "Aucun souvenir enregistré pour l'instant."
        try:
            q_vector = await self.llm.embed(query)
        except Exception as e:
            return f"Erreur d'embedding pour la recherche : {e}"

        scored = []
        for entry in entries:
            if not entry.get("vector"):
                continue
            score = _cosine(q_vector, entry["vector"])
            scored.append((score, entry))
        scored.sort(key=lambda x: x[0], reverse=True)

        top = scored[:k]
        if not top:
            return "Aucun souvenir exploitable (embeddings manquants)."
        lines = [f"- [{e['id']}] {e['text']} (pertinence {s:.2f})" for s, e in top]
        return "\n".join(lines)

    async def auto_recall_context(self, query: str, k: int = 3, min_score: float = 0.5) -> str:
        """Utilisé en interne par l'agent pour injecter automatiquement des souvenirs pertinents
        avant chaque réponse, sans que l'utilisateur ait besoin de demander explicitement."""
        entries = self._load()
        if not entries:
            return ""
        try:
            q_vector = await self.llm.embed(query)
        except Exception:
            return ""
        scored = []
        for entry in entries:
            if not entry.get("vector"):
                continue
            score = _cosine(q_vector, entry["vector"])
            if score >= min_score:
                scored.append((score, entry))
        scored.sort(key=lambda x: x[0], reverse=True)
        top = scored[:k]
        if not top:
            return ""
        return "\n".join(f"- {e['text']}" for _, e in top)

    def list_all(self) -> list[dict]:
        entries = self._load()
        # on n'expose pas les vecteurs bruts à l'UI, trop volumineux
        return [{"id": e["id"], "text": e["text"], "tags": e.get("tags", ""), "created_at": e["created_at"],
                 "pinned": bool(e.get("pinned")), "updated_at": e.get("updated_at"), "uses": e.get("uses", 0)} for e in entries]

    async def update(self, entry_id: str, text: str | None = None, tags: str | None = None, pinned: bool | None = None) -> dict:
        """Corriger un souvenir (le texte est ré-indexé), changer ses étiquettes, l'épingler (toujours rappelé à l'IA)."""
        entries = self._load()
        e = next((x for x in entries if x["id"] == entry_id), None)
        if not e:
            return {"error": "Souvenir introuvable."}
        if text is not None and text.strip() and text.strip() != e["text"]:
            e["text"] = text.strip()[:2000]
            try:
                e["vector"] = await self.llm.embed(e["text"])
            except Exception:
                pass
        if tags is not None:
            e["tags"] = str(tags)[:200]
        if pinned is not None:
            e["pinned"] = bool(pinned)
        e["updated_at"] = time.time()
        self._save(entries)
        return {"ok": True}

    def pinned_context(self) -> str:
        pins = [e["text"] for e in self._load() if e.get("pinned")][:12]
        return ("\n".join(f"- {t}" for t in pins)) if pins else ""

    def delete(self, entry_id: str) -> str:
        entries = self._load()
        new_entries = [e for e in entries if e["id"] != entry_id]
        if len(new_entries) == len(entries):
            return f"Souvenir introuvable : {entry_id}"
        self._save(new_entries)
        return f"Souvenir {entry_id} supprimé."
