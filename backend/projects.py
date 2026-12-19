"""
Projets (espaces de travail) : des conversations regroupées, avec leurs propres consignes pour l'IA
et leur dossier dans le workspace. L'IA reçoit les consignes du projet à chaque message de ses
conversations.
"""
from __future__ import annotations

import json
import re
import time
import unicodedata
import uuid
from pathlib import Path


def slug(name: str) -> str:
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:40] or "projet"


class ProjectStore:
    def __init__(self, path: Path, workspace: Path):
        self.path, self.workspace = Path(path), Path(workspace)

    def _load(self) -> list[dict]:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            return []

    def _save(self, items):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(items, ensure_ascii=False, indent=1), encoding="utf-8")

    def list(self) -> list[dict]:
        return self._load()

    def get(self, pid: str | None) -> dict | None:
        return next((p for p in self._load() if p["id"] == pid), None) if pid else None

    def create(self, name: str, emoji: str = "📁", color: str = "", instructions: str = "") -> dict:
        name = str(name or "").strip()[:60]
        if not name:
            raise ValueError("Donne un nom au projet.")
        items = self._load()
        base, folder, n = slug(name), slug(name), 2
        while any(p.get("folder") == folder for p in items):
            folder, n = f"{base}-{n}", n + 1
        p = {"id": uuid.uuid4().hex[:8], "name": name, "emoji": (str(emoji or "📁").strip() or "📁")[:4],
             "color": str(color or "")[:20], "instructions": str(instructions or "")[:6000], "folder": folder, "created": time.time()}
        items.append(p)
        self._save(items)
        try:
            (self.workspace / "projets" / folder).mkdir(parents=True, exist_ok=True)
        except Exception:
            pass
        return p

    def update(self, pid: str, **ch) -> dict | None:
        items = self._load()
        for p in items:
            if p["id"] == pid:
                if ch.get("name") is not None and str(ch["name"]).strip():
                    p["name"] = str(ch["name"]).strip()[:60]
                if ch.get("emoji") is not None:
                    p["emoji"] = (str(ch["emoji"]).strip() or "📁")[:4]
                if ch.get("color") is not None:
                    p["color"] = str(ch["color"])[:20]
                if ch.get("instructions") is not None:
                    p["instructions"] = str(ch["instructions"])[:6000]
                self._save(items)
                return p
        return None

    def delete(self, pid: str) -> bool:
        items = self._load()
        n = len(items)
        self._save([p for p in items if p["id"] != pid])
        return n != len(self._load())

    def context(self, pid: str | None) -> str:
        p = self.get(pid)
        if not p:
            return ""
        out = f"\n\nPROJET EN COURS : {p['emoji']} {p['name']}\n"
        if p.get("instructions", "").strip():
            out += f"Consignes du projet (à respecter dans toute cette conversation) :\n{p['instructions'].strip()}\n"
        out += (f"Dossier du projet dans ton workspace : projets/{p['folder']}/ — enregistre-y les fichiers de ce projet "
                "et regarde ce qu'il contient déjà (list_files) quand c'est utile.\n")
        return out
