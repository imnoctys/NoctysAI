"""Outils de manipulation de fichiers, bornés au dossier workspace/."""
import os
import re
import shutil
from pathlib import Path

# Dossiers ignorés par la recherche et l'arborescence (bruit, ou gros dossiers générés)
SKIP_DIRS = {"__pycache__", ".git", "node_modules", ".venv", "venv", ".pytest_cache", ".ruff_cache"}


class FileTools:
    def __init__(self, workspace_dir: str, history=None, source: str = "IA"):
        self.workspace = Path(workspace_dir).resolve()
        self.workspace.mkdir(parents=True, exist_ok=True)
        self.history = history  # ChangeHistory : sauvegarde avant chaque modification (annulable)
        self.source = source

    def _rel(self, path: Path) -> str:
        return str(path.relative_to(self.workspace)).replace("\\", "/")

    @staticmethod
    def _text_or_none(path: Path) -> str | None:
        if not path.is_file():
            return None
        try:
            return path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            return None  # fichier binaire : pas d'instantané texte

    def _record(self, path: Path, before: str | None, after: str | None):
        if self.history is not None:
            self.history.record(self._rel(path), before, after, self.source)

    def _safe_path(self, relative_path: str) -> Path:
        """Empêche de sortir du workspace (anti path-traversal)."""
        target = (self.workspace / relative_path).resolve()
        if self.workspace not in target.parents and target != self.workspace:
            raise PermissionError(f"Chemin hors du workspace refusé : {relative_path}")
        return target

    def write_file(self, relative_path: str, content: str) -> str:
        path = self._safe_path(relative_path)
        before = self._text_or_none(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
        self._record(path, before, content)
        return f"Fichier écrit : {relative_path} ({len(content)} caractères)"

    def read_file(self, relative_path: str) -> str:
        path = self._safe_path(relative_path)
        if not path.exists():
            return f"Erreur : {relative_path} n'existe pas."
        return path.read_text(encoding="utf-8", errors="replace")

    def list_files(self, relative_path: str = ".") -> str:
        path = self._safe_path(relative_path)
        if not path.exists():
            return f"Erreur : {relative_path} n'existe pas."
        entries = sorted(os.listdir(path))
        return "\n".join(entries) if entries else "(dossier vide)"

    def delete_file(self, relative_path: str) -> str:
        path = self._safe_path(relative_path)
        if path.is_file():
            before = self._text_or_none(path)
            path.unlink()
            self._record(path, before, None)
            return f"Supprimé : {relative_path}"
        if path.is_dir():
            shutil.rmtree(path)
            return f"Dossier supprimé : {relative_path}"
        return f"Erreur : {relative_path} introuvable."

    # ---------- Outils de développeur ----------

    def read_lines(self, relative_path: str, start: int = 1, end: int | None = None) -> str:
        """Lit un fichier avec les numéros de ligne (pour s'y repérer avant une modification).
        Les numéros ne font PAS partie du fichier : ne les recopie pas dans edit_file."""
        path = self._safe_path(relative_path)
        if not path.is_file():
            return f"Erreur : {relative_path} n'existe pas."
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
        start = max(1, int(start))
        end = len(lines) if end is None else min(len(lines), int(end))
        if not lines:
            return "(fichier vide)"
        width = len(str(end))
        body = "\n".join(f"{i:>{width}} | {lines[i - 1]}" for i in range(start, end + 1))
        return f"{relative_path} — lignes {start} à {end} sur {len(lines)}\n{body}"

    def edit_file(self, relative_path: str, old_text: str, new_text: str, replace_all: bool = False) -> str:
        """Remplace un passage EXACT par un autre. Bien plus sûr que de réécrire tout un fichier :
        le reste du fichier ne peut pas être abîmé par erreur."""
        path = self._safe_path(relative_path)
        if not path.is_file():
            return f"Erreur : {relative_path} n'existe pas (utilise write_file pour le créer)."
        content = path.read_text(encoding="utf-8", errors="replace")
        count = content.count(old_text)
        if not old_text or count == 0:
            close = self._closest_line(content, old_text)
            hint = f" Ligne la plus proche trouvée : {close!r}" if close else ""
            return ("Erreur : old_text introuvable tel quel (vérifie espaces, indentation, retours à la ligne ; "
                    "relis le fichier avec read_lines)." + hint)
        if count > 1 and not replace_all:
            return (f"Erreur : old_text apparaît {count} fois. Ajoute des lignes de contexte pour qu'il soit "
                    "unique, ou passe replace_all=true.")
        updated = content.replace(old_text, new_text) if replace_all else content.replace(old_text, new_text, 1)
        path.write_text(updated, encoding="utf-8")
        self._record(path, content, updated)
        line_no = content[: content.index(old_text)].count("\n") + 1
        return f"Modifié : {relative_path} ({count if replace_all else 1} remplacement(s), à partir de la ligne {line_no})."

    @staticmethod
    def _closest_line(content: str, old_text: str) -> str:
        first = old_text.strip().splitlines()[0].strip() if old_text.strip() else ""
        if not first:
            return ""
        for line in content.splitlines():
            if first[:25] and first[:25] in line:
                return line.strip()
        return ""

    def search_files(self, pattern: str, relative_path: str = ".", glob: str = "*", max_results: int = 60) -> str:
        """Cherche une expression régulière dans les fichiers texte du workspace (comme grep)."""
        root = self._safe_path(relative_path)
        try:
            regex = re.compile(pattern)
        except re.error as e:
            return f"Expression régulière invalide : {e}"
        results = []
        files = [root] if root.is_file() else sorted(root.rglob(glob))
        for f in files:
            if not f.is_file() or any(part in SKIP_DIRS for part in f.parts) or f.stat().st_size > 2_000_000:
                continue
            try:
                for n, line in enumerate(f.read_text(encoding="utf-8").splitlines(), 1):
                    if regex.search(line):
                        results.append(f"{f.relative_to(self.workspace)}:{n}: {line.strip()[:200]}")
                        if len(results) >= max_results:
                            return "\n".join(results) + f"\n[... limité à {max_results} résultats]"
            except (UnicodeDecodeError, OSError):
                continue
        return "\n".join(results) if results else "Aucun résultat."

    def tree(self, relative_path: str = ".", max_depth: int = 3) -> str:
        """Arborescence d'un dossier, pour comprendre la structure d'un projet d'un coup d'œil."""
        root = self._safe_path(relative_path)
        if not root.is_dir():
            return f"Erreur : {relative_path} n'est pas un dossier."
        lines = [f"{relative_path.rstrip('/') or '.'}/"]

        def walk(folder: Path, prefix: str, depth: int):
            if depth > max_depth:
                return
            entries = sorted(
                [e for e in folder.iterdir() if not e.name.startswith(".") and e.name not in SKIP_DIRS],
                key=lambda e: (not e.is_dir(), e.name.lower()),
            )
            for i, entry in enumerate(entries):
                last = i == len(entries) - 1
                connector = "└── " if last else "├── "
                size = "" if entry.is_dir() else f"  ({entry.stat().st_size} o)"
                lines.append(f"{prefix}{connector}{entry.name}{'/' if entry.is_dir() else ''}{size}")
                if entry.is_dir():
                    walk(entry, prefix + ("    " if last else "│   "), depth + 1)
                if len(lines) > 400:
                    return

        walk(root, "", 1)
        return "\n".join(lines[:400])

    def move_file(self, source: str, destination: str) -> str:
        src, dst = self._safe_path(source), self._safe_path(destination)
        if not src.exists():
            return f"Erreur : {source} n'existe pas."
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(src), str(dst))
        return f"Déplacé : {source} -> {destination}"

    def copy_file(self, source: str, destination: str) -> str:
        src, dst = self._safe_path(source), self._safe_path(destination)
        if not src.exists():
            return f"Erreur : {source} n'existe pas."
        dst.parent.mkdir(parents=True, exist_ok=True)
        if src.is_dir():
            shutil.copytree(src, dst, dirs_exist_ok=True)
        else:
            shutil.copy2(src, dst)
        return f"Copié : {source} -> {destination}"

    def make_dir(self, relative_path: str) -> str:
        self._safe_path(relative_path).mkdir(parents=True, exist_ok=True)
        return f"Dossier prêt : {relative_path}"
