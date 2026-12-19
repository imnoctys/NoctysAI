"""
RAG documentaire : indexe des fichiers (txt, md, code, pdf, docx) en les découpant en fragments
embeddés, pour que l'agent puisse les retrouver par similarité sémantique — en plus de sa mémoire
de notes (memory.py). Même principe (JSON + cosinus), pas de base vectorielle externe.
"""
import json
import math
import time
import uuid
from pathlib import Path

TEXT_EXTENSIONS = {".txt", ".md", ".py", ".js", ".html", ".css", ".json", ".csv", ".yaml", ".yml"}


def _cosine(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return -1.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0 or nb == 0:
        return -1.0
    return dot / (na * nb)


def _chunk_text(text: str, chunk_size: int = 900, overlap: int = 150) -> list[str]:
    chunks = []
    start = 0
    n = len(text)
    while start < n:
        end = min(start + chunk_size, n)
        chunk = text[start:end].strip()
        if chunk:
            chunks.append(chunk)
        if end == n:
            break
        start = end - overlap
    return chunks


class DocumentIndex:
    def __init__(self, llm_client, store_path: str, workspace_dir: str):
        self.llm = llm_client
        self.path = Path(store_path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        if not self.path.exists():
            self.path.write_text("[]", encoding="utf-8")
        self.workspace = Path(workspace_dir).resolve()

    def _load(self) -> list[dict]:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            return []

    def _save(self, entries: list[dict]):
        self.path.write_text(json.dumps(entries, ensure_ascii=False, indent=2), encoding="utf-8")

    def _resolve_path(self, relative_path: str) -> Path:
        full = (self.workspace / relative_path).resolve()
        if self.workspace not in full.parents and full != self.workspace:
            raise PermissionError("Chemin hors du workspace refusé.")
        return full

    def _extract_text(self, full_path: Path) -> str:
        suffix = full_path.suffix.lower()
        if suffix in TEXT_EXTENSIONS:
            return full_path.read_text(encoding="utf-8", errors="replace")
        if suffix == ".pdf":
            from pypdf import PdfReader
            reader = PdfReader(str(full_path))
            return "\n".join((page.extract_text() or "") for page in reader.pages)
        if suffix == ".docx":
            import docx
            d = docx.Document(str(full_path))
            return "\n".join(p.text for p in d.paragraphs)
        raise ValueError(f"Format non supporté : {suffix} (supportés : texte/code, .pdf, .docx)")

    async def index_document(self, relative_path: str) -> str:
        try:
            full = self._resolve_path(relative_path)
        except PermissionError as e:
            return str(e)
        if not full.exists():
            return f"{relative_path} introuvable dans le workspace."
        try:
            text = self._extract_text(full)
        except Exception as e:
            return f"Erreur d'extraction : {e}"
        if not text.strip():
            return f"{relative_path} ne contient pas de texte exploitable."

        chunks = _chunk_text(text)
        entries = self._load()
        entries = [e for e in entries if e.get("source") != relative_path]  # ré-indexation propre

        for chunk in chunks:
            try:
                vector = await self.llm.embed(chunk)
            except Exception as e:
                self._save(entries)
                return f"Erreur d'embedding après {len(entries)} fragments : {e}"
            entries.append({
                "id": str(uuid.uuid4())[:8],
                "source": relative_path,
                "text": chunk,
                "vector": vector,
                "created_at": time.time(),
            })
        self._save(entries)
        return f"{relative_path} indexé : {len(chunks)} fragments, prêts à être retrouvés par recherche sémantique."

    async def search_documents(self, query: str, k: int = 5) -> str:
        entries = self._load()
        if not entries:
            return "Aucun document indexé pour l'instant (utilise index_document)."
        try:
            q_vector = await self.llm.embed(query)
        except Exception as e:
            return f"Erreur d'embedding pour la recherche : {e}"
        scored = [(_cosine(q_vector, e["vector"]), e) for e in entries]
        scored.sort(key=lambda x: x[0], reverse=True)
        top = [s for s in scored[:k] if s[0] > 0]
        if not top:
            return "Rien de pertinent trouvé dans les documents indexés."
        return "\n---\n".join(f"[{e['source']}] (pertinence {s:.2f})\n{e['text']}" for s, e in top)

    async def auto_recall(self, query: str, k: int = 2, min_score: float = 0.5) -> str:
        """Utilisé en interne pour enrichir automatiquement le contexte de chaque réponse,
        au même titre que la mémoire de notes — sans appel LLM supplémentaire (juste un embedding)."""
        entries = self._load()
        if not entries:
            return ""
        try:
            q_vector = await self.llm.embed(query)
        except Exception:
            return ""
        scored = [(_cosine(q_vector, e["vector"]), e) for e in entries]
        scored = [s for s in scored if s[0] >= min_score]
        scored.sort(key=lambda x: x[0], reverse=True)
        top = scored[:k]
        if not top:
            return ""
        return "\n".join(f"- [{e['source']}] {e['text'][:220]}" for _, e in top)

    def list_sources(self) -> list[dict]:
        entries = self._load()
        counts: dict[str, int] = {}
        for e in entries:
            counts[e["source"]] = counts.get(e["source"], 0) + 1
        return [{"source": s, "chunks": c} for s, c in counts.items()]

    def delete_source(self, source: str) -> str:
        entries = self._load()
        new_entries = [e for e in entries if e.get("source") != source]
        if len(new_entries) == len(entries):
            return f"Document introuvable dans l'index : {source}"
        self._save(new_entries)
        return f"{source} retiré de l'index."
