"""Bibliothèque des langages de programmation de la sandbox.

Le catalogue est dans sandbox/langages.json. Le choix de l'utilisateur est gardé dans langages.json à la
racine (jamais touché par les mises à jour). Avant chaque construction de l'image, sync() écrit les
listes que lit le Dockerfile (sandbox/langages-apt.txt, -npm.txt, -sh.txt).

Uniquement la bibliothèque standard : l'installateur l'utilise avant que l'environnement Python existe.
"""
from __future__ import annotations

import json
import re
import uuid
from pathlib import Path


def _root(root: Path | str | None) -> Path:
    return Path(root) if root else Path(__file__).resolve().parent.parent.parent


def catalog(root=None) -> list[dict]:
    try:
        data = json.loads((_root(root) / "sandbox" / "langages.json").read_text(encoding="utf-8"))
        return [l for l in data.get("langages", []) if isinstance(l, dict) and l.get("id")]
    except (OSError, ValueError):
        return []


def by_id(root=None) -> dict[str, dict]:
    return {l["id"]: l for l in catalog(root)}


def selection_path(root=None) -> Path:
    return _root(root) / "langages.json"


def selected(root=None) -> list[str]:
    """Langages choisis ; par défaut ceux marqués « default » dans le catalogue."""
    known = by_id(root)
    try:
        ids = json.loads(selection_path(root).read_text(encoding="utf-8")).get("selected", [])
        ids = [i for i in ids if i in known]
    except (OSError, ValueError):
        ids = [i for i, l in known.items() if l.get("default")]
    # Ceux intégrés à l'image de base sont toujours là
    return sorted(set(ids) | {i for i, l in known.items() if l.get("builtin")}, key=list(known).index)


def save(ids: list[str], root=None) -> list[str]:
    known = by_id(root)
    ids = [i for i in dict.fromkeys(ids) if i in known]
    selection_path(root).write_text(json.dumps({"selected": ids}, ensure_ascii=False, indent=1), encoding="utf-8")
    sync(root)
    return selected(root)


def sync(root=None) -> dict:
    """Écrit les listes lues par le Dockerfile à partir du choix actuel. Renvoie ce qui sera installé."""
    r = _root(root)
    known = by_id(r)
    apt, npm, sh = [], [], []
    for i in selected(r):
        l = known[i]
        apt += [p for p in l.get("apt", []) if re.fullmatch(r"[a-z0-9][a-z0-9.+-]*", p)]
        npm += [p for p in l.get("npm", []) if re.fullmatch(r"(@[a-z0-9-]+/)?[a-z0-9][a-z0-9._-]*", p)]
        if l.get("sh"):
            sh.append(f"# {l['name']}\n{l['sh']}")
    apt, npm = list(dict.fromkeys(apt)), list(dict.fromkeys(npm))
    head = "# Généré automatiquement depuis langages.json (racine) : ne pas modifier à la main\n"
    (r / "sandbox" / "langages-apt.txt").write_text(head + "\n".join(apt) + "\n", encoding="utf-8", newline="\n")
    (r / "sandbox" / "langages-npm.txt").write_text(head + "\n".join(npm) + "\n", encoding="utf-8", newline="\n")
    (r / "sandbox" / "langages-sh.txt").write_text(head + "\n".join(sh) + "\n", encoding="utf-8", newline="\n")
    return {"apt": apt, "npm": npm, "sh": len(sh)}


def run_command(lang: dict) -> tuple[str, str]:
    """(nom du fichier, commande shell) pour exécuter un code dans ce langage."""
    fname = lang.get("file") or f"main.{lang.get('ext', 'txt')}"
    base = fname.split(".")[0]
    return fname, lang["run"].replace("{f}", fname).replace("{b}", base)


def find(name: str, root=None) -> dict | None:
    """Retrouve un langage par identifiant, nom ou extension (« js », « C++ », « golang »…)."""
    n = (name or "").strip().lower()
    alias = {"js": "javascript", "node": "javascript", "nodejs": "javascript", "ts": "typescript", "py": "python",
             "python3": "python", "sh": "bash", "shell": "bash", "c++": "cpp", "cxx": "cpp", "golang": "go",
             "rs": "rust", "rb": "ruby", "cs": "csharp", "c#": "csharp", "kt": "kotlin", "hs": "haskell",
             "lisp": "commonlisp", "asm": "assembly", "nasm": "assembly", "sqlite": "sql", "f90": "fortran"}
    n = alias.get(n, n)
    for l in catalog(root):
        if n in (l["id"], l["name"].lower(), l.get("ext", "").lower()):
            return l
    return None


def new_run_dir() -> str:
    return f".executions/{uuid.uuid4().hex[:8]}"
