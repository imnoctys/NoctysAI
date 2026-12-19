"""
Historique des modifications de fichiers du workspace.

Avant chaque écriture, modification ou suppression (par l'IA ou par toi depuis l'éditeur), l'état
précédent du fichier est sauvegardé. Chaque changement a donc un diff lisible et peut être annulé.
Stocké hors du workspace (memory/historique) pour que l'IA ne le parcoure pas par erreur.

Couvre write_file, edit_file, delete_file (fichiers) et l'éditeur de l'interface. Les effets d'un
script ou d'une commande shell ne sont pas suivis : pour ça, l'IA peut versionner avec git.
"""
import difflib
import json
import threading
import time
import uuid
from pathlib import Path

MAX_SNAPSHOT_BYTES = 2_000_000
MAX_ENTRIES = 500


class ChangeHistory:
    def __init__(self, store_dir: str, workspace_dir: str):
        self.dir = Path(store_dir)
        (self.dir / "versions").mkdir(parents=True, exist_ok=True)
        self.index_path = self.dir / "index.json"
        self.workspace = Path(workspace_dir).resolve()
        self._lock = threading.Lock()  # les outils tournent dans des threads
        self.last_change_id = None

    # ---------- stockage ----------

    def _load(self) -> list[dict]:
        try:
            return json.loads(self.index_path.read_text(encoding="utf-8"))
        except Exception:
            return []

    def _save(self, entries: list[dict]):
        self.index_path.write_text(json.dumps(entries, ensure_ascii=False, indent=1), encoding="utf-8")

    def _version_path(self, change_id: str, which: str) -> Path:
        return self.dir / "versions" / f"{change_id}.{which}"

    def _read_version(self, change_id: str, which: str) -> str | None:
        p = self._version_path(change_id, which)
        return p.read_text(encoding="utf-8") if p.exists() else None

    # ---------- enregistrement ----------

    def record(self, rel_path: str, before: str | None, after: str | None, source: str) -> str | None:
        """before/after = contenu texte, ou None si le fichier n'existe pas (création / suppression)."""
        if before == after:
            return None
        for content in (before, after):
            if content is not None and len(content.encode("utf-8", errors="replace")) > MAX_SNAPSHOT_BYTES:
                return None  # trop gros pour être gardé : on ne bloque pas l'écriture pour autant
        change_id = uuid.uuid4().hex[:10]
        diff_lines = list(difflib.unified_diff((before or "").splitlines(), (after or "").splitlines(), lineterm=""))
        added = sum(1 for l in diff_lines if l.startswith("+") and not l.startswith("+++"))
        removed = sum(1 for l in diff_lines if l.startswith("-") and not l.startswith("---"))
        with self._lock:
            if before is not None:
                self._version_path(change_id, "before").write_text(before, encoding="utf-8")
            if after is not None:
                self._version_path(change_id, "after").write_text(after, encoding="utf-8")
            entries = self._load()
            entries.append({
                "id": change_id, "t": time.time(), "path": rel_path.replace("\\", "/"), "source": source,
                "kind": "création" if before is None else "suppression" if after is None else "modification",
                "added": added, "removed": removed, "undone": False,
            })
            for old in entries[:-MAX_ENTRIES]:
                for which in ("before", "after"):
                    self._version_path(old["id"], which).unlink(missing_ok=True)
            self._save(entries[-MAX_ENTRIES:])
            self.last_change_id = change_id
        return change_id

    # ---------- consultation ----------

    def list_changes(self, limit: int = 50, path: str | None = None) -> list[dict]:
        entries = self._load()
        if path:
            entries = [e for e in entries if e["path"] == path.replace("\\", "/")]
        return list(reversed(entries))[: max(1, int(limit))]

    def get(self, change_id: str) -> dict | None:
        return next((e for e in self._load() if e["id"] == change_id), None)

    def diff(self, change_id: str, max_lines: int = 400) -> str:
        entry = self.get(change_id)
        if not entry:
            return f"Changement introuvable : {change_id}"
        before = self._read_version(change_id, "before") or ""
        after = self._read_version(change_id, "after") or ""
        lines = list(difflib.unified_diff(before.splitlines(), after.splitlines(),
                                          fromfile=f"a/{entry['path']}", tofile=f"b/{entry['path']}", lineterm=""))
        if len(lines) > max_lines:
            lines = lines[:max_lines] + [f"... ({len(lines) - max_lines} lignes de diff en plus)"]
        return "\n".join(lines) or "(aucune différence de contenu)"

    def describe(self, limit: int = 15) -> str:
        """Liste lisible pour l'IA."""
        items = self.list_changes(limit)
        if not items:
            return "Aucune modification enregistrée."
        return "\n".join(
            f"- {e['id']} | {time.strftime('%H:%M:%S', time.localtime(e['t']))} | {e['kind']} {e['path']} "
            f"(+{e['added']} -{e['removed']}) par {e['source']}{' [annulé]' if e['undone'] else ''}"
            for e in items
        )

    # ---------- annulation ----------

    def undo(self, change_id: str, force: bool = False) -> str:
        """Remet le fichier dans l'état où il était juste avant ce changement."""
        with self._lock:
            entries = self._load()
            entry = next((e for e in entries if e["id"] == change_id), None)
            if not entry:
                return f"Changement introuvable : {change_id}"
            if entry["undone"]:
                return "Ce changement a déjà été annulé."
            target = (self.workspace / entry["path"]).resolve()
            if target != self.workspace and self.workspace not in target.parents:
                return "Chemin hors du workspace."
            before = self._read_version(change_id, "before")
            after = self._read_version(change_id, "after")
            current = target.read_text(encoding="utf-8", errors="replace") if target.is_file() else None
            if current != after and not force:
                return (f"{entry['path']} a été modifié depuis ce changement : annuler écraserait ces modifications "
                        "plus récentes. Annule d'abord les changements plus récents, ou passe force=true.")
            if before is None:
                if target.is_file():
                    target.unlink()
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(before, encoding="utf-8")
            entry["undone"] = True
            self._save(entries)
        # L'annulation est elle-même un changement, donc elle s'annule aussi
        self.record(entry["path"], current, before, "annulation")
        return f"Annulé : {entry['path']} est revenu à son état d'avant ({entry['kind']} {change_id})."
