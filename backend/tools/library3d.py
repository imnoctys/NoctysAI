"""
Bibliothèque 3D : les personnages (.vrm, .glb) et les animations (.vrma, .fbx, .bvh, .glb) de l'utilisateur.

Un dossier par famille, deux fichiers par élément : « id.bin » (le fichier d'origine, intact) et « id.json » (sa fiche).
Le dossier est dans ~/.noctysai : il survit aux mises à jour et aux réinstallations.
"""
from __future__ import annotations

import json
import re
import secrets
import time
from pathlib import Path

LIMITS = {"modeles": 200 * 1024 * 1024, "animations": 80 * 1024 * 1024}
FIELDS = {"name", "file", "ts", "kind", "credit", "thumb", "thumbLocal", "fav", "dur", "bones", "added"}


class Library3DError(Exception):
    def __init__(self, text: str, status: int = 400):
        super().__init__(text)
        self.status = status


class Library3D:
    def __init__(self, root: Path, provided: Path | None = None):
        self.root = Path(root)
        self.provided = provided      # personnage livré avec NoctysAI (static/personnages) : jamais copié, jamais effacé

    def _given(self, kind: str, item: str) -> Path | None:
        p = self.provided / f"{item}.vrm" if self.provided and kind == "modeles" else None
        return p if p and p.is_file() else None

    def _dir(self, kind: str) -> Path:
        if kind not in LIMITS:
            raise Library3DError("Famille inconnue.", 404)
        return self.root / kind

    def _path(self, kind: str, item: str, suffix: str) -> Path:
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", item or ""):
            raise Library3DError("Identifiant invalide.")
        return self._dir(kind) / (item + suffix)

    @staticmethod
    def _write(path: Path, data: bytes) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(path.suffix + ".tmp")
        tmp.write_bytes(data)
        tmp.replace(path)

    @staticmethod
    def _clean(meta: dict) -> dict:
        out = {k: v for k, v in meta.items() if k in FIELDS}
        for k in ("name", "file"):
            if k in out:
                out[k] = str(out[k] or "")[:160]
        if len(json.dumps(out)) > 600_000:   # miniature démesurée
            out.pop("thumb", None)
        return out

    def list(self, kind: str) -> list[dict]:
        out = []
        for f in self._dir(kind).glob("*.json"):
            try:
                rec = json.loads(f.read_text(encoding="utf-8"))
                rec.update(id=f.stem, size=f.with_suffix(".bin").stat().st_size)
                out.append(rec)
            except (OSError, ValueError):
                continue
        if self.provided and kind == "modeles":
            for f in self.provided.glob("*.json"):
                if self._path(kind, f.stem, ".bin").is_file() or self._path(kind, f.stem, ".cache").is_file():
                    continue
                try:
                    rec = json.loads(f.read_text(encoding="utf-8"))
                    try:      # miniature et nom changés par l'utilisateur
                        rec.update(json.loads(self._path(kind, f.stem, ".fiche").read_text(encoding="utf-8")))
                    except (OSError, ValueError):
                        pass
                    out.append({**rec, "id": f.stem, "size": f.with_suffix(".vrm").stat().st_size, "provided": True})
                except (OSError, ValueError):
                    continue
        return sorted(out, key=lambda r: -(r.get("ts") or r.get("added") or 0))

    def file(self, kind: str, item: str) -> Path:
        p = self._path(kind, item, ".bin")
        if not p.is_file() and self._given(kind, item):
            return self._given(kind, item)
        if not p.is_file():
            raise Library3DError("Ce fichier n'est plus dans la bibliothèque.", 404)
        return p

    def add(self, kind: str, meta: dict, data: bytes) -> dict:
        self._dir(kind)
        if not data:
            raise Library3DError("Fichier vide.")
        if len(data) > LIMITS[kind]:
            raise Library3DError(f"Fichier trop gros (plus de {LIMITS[kind] // 1048576} Mo).", 413)
        if kind == "modeles" and data[:4] != b"glTF":
            raise Library3DError("Ce n'est pas un modèle .vrm ou .glb.")
        item = str(meta.get("id") or "")
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", item):
            item = kind[0] + format(int(time.time() * 1000), "x") + secrets.token_hex(2)
        rec = self._clean(meta)
        rec.setdefault("ts", int(time.time() * 1000))
        self._write(self._path(kind, item, ".bin"), data)      # le fichier d'abord : une fiche a toujours son fichier
        self._write(self._path(kind, item, ".json"), json.dumps(rec, ensure_ascii=False).encode("utf-8"))
        return {**rec, "id": item, "size": len(data)}

    def update(self, kind: str, item: str, patch: dict) -> dict:
        p = self._path(kind, item, ".json")
        if not p.is_file() and self._given(kind, item):
            p = self._path(kind, item, ".fiche")
            old = json.loads(p.read_text(encoding="utf-8")) if p.is_file() else {}
            rec = {**old, **self._clean(patch if isinstance(patch, dict) else {})}
            self._write(p, json.dumps(rec, ensure_ascii=False).encode("utf-8"))
            return {**rec, "id": item}
        if not p.is_file():
            raise Library3DError("Introuvable.", 404)
        rec = {**json.loads(p.read_text(encoding="utf-8")), **self._clean(patch if isinstance(patch, dict) else {})}
        self._write(p, json.dumps(rec, ensure_ascii=False).encode("utf-8"))
        return {**rec, "id": item}

    def delete(self, kind: str, item: str) -> dict:
        if self._given(kind, item) and not self._path(kind, item, ".bin").is_file():
            self._write(self._path(kind, item, ".cache"), b"1")      # masqué dans la bibliothèque, le fichier livré reste en place
            return {"ok": True}
        for s in (".json", ".bin"):
            self._path(kind, item, s).unlink(missing_ok=True)
        return {"ok": True}
