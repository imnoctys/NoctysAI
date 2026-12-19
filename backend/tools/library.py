"""Bibliothèque de documents : tes fichiers, rangés en collections, retrouvés avec citations (« rapport.pdf, p. 12 »).

- Formats : PDF (page par page), Word (.docx), Excel (.xlsx, une « page » par feuille), PowerPoint (.pptx, une par
  diapositive), texte, Markdown, code, CSV, HTML ; images avec lecture du texte si Tesseract est installé.
- Découpage en passages d'environ 1 000 caractères, chacun avec sa page.
- Recherche hybride : sens (embeddings du modèle de mémoire, en local) + mots exacts (BM25 simplifié), pour retrouver
  aussi bien « les conditions de résiliation » qu'un numéro de facture précis.
- Indexation en arrière-plan avec avancement ; une collection peut être « active » pour le chat.
Tout reste dans memory/bibliotheque/ : rien n'est envoyé en ligne.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import math
import re
import shutil
import time
import unicodedata
import uuid
from pathlib import Path

TEXT_EXT = {".txt", ".md", ".markdown", ".py", ".js", ".ts", ".html", ".htm", ".css", ".json", ".csv", ".yaml", ".yml", ".xml",
            ".ini", ".log", ".sql", ".java", ".c", ".cpp", ".h", ".cs", ".go", ".rs", ".php", ".rb", ".sh", ".bat", ".ps1", ".tex"}
DOC_EXT = {".pdf", ".docx", ".xlsx", ".pptx"}
IMG_EXT = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"}
SUPPORTED = TEXT_EXT | DOC_EXT | IMG_EXT
WORD = re.compile(r"[a-z0-9]{2,}")
STOP = set("le la les un une des de du et ou en au aux a à ce ces cet cette pour par sur dans avec sans que qui quoi est sont "
           "the of and to in is for on with this that be are it as an or by at".split())


def fold(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s.lower()) if unicodedata.category(c) != "Mn")


def words(s: str) -> list[str]:
    return [w for w in WORD.findall(fold(s)) if w not in STOP]


def cosine(a, b) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na, nb = math.sqrt(sum(x * x for x in a)), math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


def chunk(text: str, size: int = 1000, overlap: int = 150) -> list[str]:
    text = re.sub(r"[ \t]+", " ", text).strip()
    out, i = [], 0
    while i < len(text):
        end = min(len(text), i + size)
        if end < len(text):   # coupe de préférence à la fin d'une phrase ou d'un paragraphe
            cut = max(text.rfind("\n", i + size // 2, end), text.rfind(". ", i + size // 2, end))
            if cut > i:
                end = cut + 1
        part = text[i:end].strip()
        if part:
            out.append(part)
        if end >= len(text):
            break
        i = max(end - overlap, i + 1)
    return out


def extract(path: Path) -> list[tuple[str, str]]:
    """[(page, texte)] : page = numéro de page, nom de feuille ou de diapositive, ou ''."""
    ext = path.suffix.lower()
    if ext == ".pdf":
        from pypdf import PdfReader
        r = PdfReader(str(path))
        return [(str(i + 1), (p.extract_text() or "")) for i, p in enumerate(r.pages)]
    if ext == ".docx":
        import docx
        d = docx.Document(str(path))
        parts = [p.text for p in d.paragraphs]
        for t in d.tables:
            for row in t.rows:
                parts.append(" | ".join(c.text for c in row.cells))
        return [("", "\n".join(parts))]
    if ext == ".xlsx":
        try:
            import openpyxl
        except ImportError:
            raise RuntimeError("lecture Excel indisponible : pip install openpyxl")
        wb = openpyxl.load_workbook(str(path), read_only=True, data_only=True)
        out = []
        for ws in wb.worksheets:
            rows = []
            for row in ws.iter_rows(values_only=True):
                vals = [str(v) for v in row if v is not None]
                if vals:
                    rows.append(" | ".join(vals))
                if len(rows) > 20000:
                    break
            out.append((ws.title, "\n".join(rows)))
        return out
    if ext == ".pptx":
        try:
            from pptx import Presentation
        except ImportError:
            raise RuntimeError("lecture PowerPoint indisponible : pip install python-pptx")
        prs = Presentation(str(path))
        out = []
        for i, slide in enumerate(prs.slides):
            texts = [sh.text_frame.text for sh in slide.shapes if getattr(sh, "has_text_frame", False) and sh.text_frame.text]
            out.append((str(i + 1), "\n".join(texts)))
        return out
    if ext in IMG_EXT:
        try:
            import pytesseract
            from PIL import Image
        except ImportError:
            raise RuntimeError("lecture du texte des images indisponible (Tesseract non installé)")
        return [("", pytesseract.image_to_string(Image.open(path), lang="fra+eng"))]
    if ext in TEXT_EXT:
        raw = path.read_bytes()
        for enc in ("utf-8", "cp1252", "latin-1"):
            try:
                txt = raw.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        if ext in (".html", ".htm"):
            txt = re.sub(r"<script.*?</script>|<style.*?</style>", " ", txt, flags=re.S | re.I)
            txt = re.sub(r"<[^>]+>", " ", txt)
        return [("", txt)]
    raise RuntimeError(f"format non pris en charge : {ext}")


class Library:
    def __init__(self, root: Path, embed=None):
        self.root = Path(root)
        self.files = self.root / "fichiers"
        self.root.mkdir(parents=True, exist_ok=True)
        self.embed = embed            # async fn(texte) -> vecteur ; None = recherche par mots seulement
        self.job = {"status": "idle"}
        self._cache: dict[str, dict] = {}

    # ---------- stockage ----------
    def _cpath(self, cid: str) -> Path:
        if not re.fullmatch(r"[a-z0-9-]{1,40}", cid):
            raise ValueError("collection invalide")
        return self.root / f"{cid}.json"

    def _load(self, cid: str) -> dict:
        if cid in self._cache:
            return self._cache[cid]
        p = self._cpath(cid)
        try:
            d = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            d = {"id": cid, "name": cid, "created": time.time(), "docs": {}, "chunks": []}
        self._cache[cid] = d
        return d

    def _save(self, d: dict):
        p = self._cpath(d["id"])
        tmp = p.with_suffix(".tmp")
        tmp.write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8")
        tmp.replace(p)
        self._cache[d["id"]] = d

    def _meta_path(self) -> Path:
        return self.root / "bibliotheque.json"

    def meta(self) -> dict:
        try:
            return json.loads(self._meta_path().read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {"active": ""}

    def set_active(self, cid: str):
        m = self.meta()
        m["active"] = cid if cid and self._cpath(cid).exists() else ""
        self._meta_path().write_text(json.dumps(m), encoding="utf-8")
        return m["active"]

    # ---------- collections ----------
    def collections(self) -> list[dict]:
        out = []
        active = self.meta().get("active", "")
        for p in sorted(self.root.glob("*.json")):
            if p.name == "bibliotheque.json":
                continue
            d = self._load(p.stem)
            out.append({"id": d["id"], "name": d.get("name", d["id"]), "docs": len(d["docs"]), "chunks": len(d["chunks"]),
                        "created": d.get("created", 0), "active": d["id"] == active,
                        "items": sorted(({"id": k, **{x: v.get(x) for x in ("name", "pages", "chunks", "added", "size", "error", "file")}}
                                         for k, v in d["docs"].items()), key=lambda x: -(x["added"] or 0))})
        return out

    def create(self, name: str) -> dict:
        name = (name or "").strip()[:60] or "Ma collection"
        base = re.sub(r"[^a-z0-9]+", "-", fold(name)).strip("-")[:30] or "collection"
        cid, n = base, 2
        while self._cpath(cid).exists():
            cid, n = f"{base}-{n}", n + 1
        d = {"id": cid, "name": name, "created": time.time(), "docs": {}, "chunks": []}
        self._save(d)
        return {"id": cid, "name": name}

    def delete(self, cid: str) -> bool:
        p = self._cpath(cid)
        if not p.exists():
            return False
        p.unlink()
        self._cache.pop(cid, None)
        shutil.rmtree(self.files / cid, ignore_errors=True)
        if self.meta().get("active") == cid:
            self.set_active("")
        return True

    def remove_doc(self, cid: str, did: str) -> bool:
        d = self._load(cid)
        doc = d["docs"].pop(did, None)
        if not doc:
            return False
        d["chunks"] = [c for c in d["chunks"] if c["doc"] != did]
        if doc.get("file"):
            try:
                (self.files / cid / doc["file"]).unlink()
            except OSError:
                pass
        self._save(d)
        return True

    # ---------- ajout ----------
    def store_file(self, cid: str, name: str, data: bytes) -> Path:
        """Copie le fichier dans la bibliothèque (pour pouvoir l'ouvrir à la bonne page plus tard)."""
        self._load(cid)
        safe = re.sub(r"[^\w.\- ]+", "_", Path(name).name)[:120] or "document"
        dest = self.files / cid
        dest.mkdir(parents=True, exist_ok=True)
        p = dest / safe
        if p.exists() and p.read_bytes() != data:
            p = dest / f"{p.stem}-{uuid.uuid4().hex[:4]}{p.suffix}"
        p.write_bytes(data)
        return p

    async def add_paths(self, cid: str, paths: list[Path]):
        """Indexe une liste de fichiers (en arrière-plan : suivre self.job)."""
        d = self._load(cid)
        files = []
        for p in paths:
            if p.is_dir():
                files += [f for f in p.rglob("*") if f.is_file() and f.suffix.lower() in SUPPORTED]
            elif p.is_file() and p.suffix.lower() in SUPPORTED:
                files.append(p)
        self.job = {"status": "run", "collection": cid, "total": len(files), "done": 0, "current": "", "errors": [], "started": time.time(),
                    "chunks": 0}
        for f in files:
            self.job["current"] = f.name
            try:
                await self._index_one(d, f)
            except Exception as e:  # noqa: BLE001
                self.job["errors"].append(f"{f.name} : {e}")
            self.job["done"] += 1
            self._save(d)
        self.job.update(status="ok", current="", ended=time.time())
        return self.job

    async def _index_one(self, d: dict, f: Path):
        data = f.read_bytes()
        h = hashlib.sha1(data).hexdigest()[:16]
        for did, doc in list(d["docs"].items()):   # même fichier déjà indexé : on remplace
            if doc.get("hash") == h or doc.get("name") == f.name and doc.get("src") == str(f):
                d["docs"].pop(did)
                d["chunks"] = [c for c in d["chunks"] if c["doc"] != did]
        if not str(f).startswith(str(self.files)):
            f = self.store_file(d["id"], f.name, data)
        pages = await asyncio.to_thread(extract, f)
        did = uuid.uuid4().hex[:8]
        n = 0
        for page, text in pages:
            for part in chunk(text):
                emb = None
                if self.embed:
                    try:
                        emb = await self.embed(part[:2000])
                    except Exception:
                        emb = None
                d["chunks"].append({"id": uuid.uuid4().hex[:8], "doc": did, "page": page, "text": part, "emb": emb,
                                    "w": list(dict.fromkeys(words(part)))[:400]})
                n += 1
                self.job["chunks"] = self.job.get("chunks", 0) + 1
        if n == 0:
            raise RuntimeError("aucun texte lisible (PDF scanné ? installe la lecture du texte des images)")
        d["docs"][did] = {"name": f.name, "file": f.name, "src": str(f), "hash": h, "pages": len(pages), "chunks": n, "added": time.time(),
                          "size": len(data)}

    # ---------- recherche ----------
    async def search(self, query: str, cid: str = "", k: int = 6) -> list[dict]:
        cols = [cid] if cid else [c["id"] for c in self.collections()]
        qw = words(query)
        qemb = None
        if self.embed:
            try:   # modèle de mémoire lent ou absent : on cherche quand même, par mots exacts
                qemb = await asyncio.wait_for(self.embed(query), timeout=2.5)
            except Exception:
                qemb = None
        scored = []
        for c in cols:
            d = self._load(c)
            n = max(1, len(d["chunks"]))
            df: dict[str, int] = {}
            for ch in d["chunks"]:
                for w in set(ch.get("w") or ()):
                    if w in qw:
                        df[w] = df.get(w, 0) + 1
            for ch in d["chunks"]:
                ws = set(ch.get("w") or ())
                kw = sum(math.log(1 + n / (1 + df.get(w, 0))) for w in qw if w in ws)
                kw = kw / (1 + sum(math.log(1 + n / (1 + df.get(w, 0))) for w in qw)) if qw else 0
                sem = cosine(qemb, ch.get("emb")) if qemb else 0
                score = (0.65 * sem + 0.35 * kw) if qemb and ch.get("emb") else kw
                if score > 0.05:
                    doc = d["docs"].get(ch["doc"], {})
                    scored.append({"score": round(score, 3), "collection": c, "doc": ch["doc"], "name": doc.get("name", "?"), "page": ch["page"],
                                   "text": ch["text"], "cite": doc.get("name", "?") + (f", p. {ch['page']}" if ch["page"] and ch["page"].isdigit()
                                                                                         else f", {ch['page']}" if ch["page"] else "")})
        scored.sort(key=lambda x: -x["score"])
        out, seen = [], set()
        for s in scored:   # pas deux fois le même passage, au plus 3 par document
            key = (s["doc"], s["page"], s["text"][:60])
            if key in seen or sum(1 for o in out if o["doc"] == s["doc"]) >= 3:
                continue
            seen.add(key)
            out.append(s)
            if len(out) >= k:
                break
        return out

    def file_of(self, cid: str, did: str) -> Path | None:
        doc = self._load(cid)["docs"].get(did)
        if not doc:
            return None
        p = self.files / cid / doc.get("file", "")
        return p if p.is_file() else None

    @staticmethod
    def format_for_ai(results: list[dict]) -> str:
        if not results:
            return "Rien de pertinent dans la bibliothèque."
        return "\n---\n".join(f"[{i + 1}] {r['cite']} (pertinence {r['score']:.2f})\n{r['text']}" for i, r in enumerate(results)) + \
            "\n\nCite tes sources sous la forme [1], [2]… avec le nom du document et la page."
