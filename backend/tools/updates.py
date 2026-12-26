"""
Mises à jour automatiques : l'app repère toute seule une nouvelle version
- dans tes Téléchargements / sur ton Bureau (le zip NoctysAI que tu viens de télécharger),
- ou publiée sur GitHub (si un dépôt est réglé),
lit son numéro et ses nouveautés, et te la propose (ou l'installe quand l'IA ne fait rien, selon ton réglage).
L'installation passe par outils/mise_a_jour.py : sauvegarde, vérification du code, relance, et retour automatique
à l'ancienne version si la nouvelle ne démarre pas.
"""
from __future__ import annotations

import json
import re
import time
import zipfile
from pathlib import Path


def vkey(v: str) -> tuple:
    nums = [int(x) for x in re.findall(r"\d+", v or "")]
    return tuple(nums) if nums else (0,)


def notes_for(readme: str, version: str) -> str:
    """Texte des nouveautés de cette version dans le README (section « Nouveautés de la version X »)."""
    m = re.search(rf"^##[^\n]*{re.escape(version)}[^\n]*\n(.*?)(?=^## |\Z)", readme or "", re.S | re.M)
    return m.group(1).strip() if m else ""


def notes_between(readme: str, current: str, new: str) -> str:
    """Toutes les nouveautés entre la version installée (exclue) et la nouvelle (incluse)."""
    out = []
    for m in re.finditer(r"^## Nouveautés de la version ([\d.]+)\s*\n(.*?)(?=^## |\Z)", readme or "", re.S | re.M):
        v = m.group(1)
        if vkey(current) < vkey(v) <= vkey(new):
            out.append(f"### Version {v}\n\n" + m.group(2).strip())
    return "\n\n".join(out)


class Updates:
    def __init__(self, root: Path, data: Path):
        self.root = Path(root)
        self.dir = self.root / "_mises_a_jour"
        self.found: dict | None = None
        self.online: dict | None = None      # version publiée sur GitHub, plus récente que celle-ci
        self.online_next = 0.0
        self._seen: dict[str, float] = {}

    def current(self) -> str:
        try:
            return (self.root / "VERSION").read_text(encoding="utf-8").strip()
        except OSError:
            return "0"

    def places(self) -> list[Path]:
        h = Path.home()
        return [h / "Downloads", h / "Téléchargements", h / "Desktop", h / "Bureau", self.root.parent, self.dir]

    def inspect(self, path: Path) -> dict | None:
        try:
            z = zipfile.ZipFile(path)
            names = z.namelist()
            mains = [n for n in names if n.endswith("backend/main.py")]
            if not mains:
                return None
            prefix = min(mains, key=len)[: -len("backend/main.py")]
            version = z.read(prefix + "VERSION").decode("utf-8", "replace").strip() if prefix + "VERSION" in names else ""
            readme = "\n\n".join(z.read(prefix + f).decode("utf-8", "replace") for f in ("README.md", "NOUVEAUTES.md") if prefix + f in names)      # version en cours, puis les précédentes
        except (zipfile.BadZipFile, OSError, KeyError):
            return None
        st = path.stat()
        return {"path": str(path), "name": path.name, "version": version, "size": st.st_size, "date": st.st_mtime,
                "notes": notes_between(readme, self.current(), version) or notes_for(readme, version), "source": "fichier"}

    def left(self, version: str) -> bool:
        """La version que l'utilisateur vient de quitter (retour en arrière) : ne pas la lui remettre d'office."""
        last = self.last() or {}
        return last.get("mode") == "retour" and vkey(version) == vkey(str(last.get("from") or "0"))

    def scan(self) -> dict | None:
        """La version la plus récente trouvée sur ce PC, si elle est plus récente que celle installée."""
        cur = vkey(self.current())
        best = None
        for d in self.places():
            if not d.is_dir():
                continue
            try:
                files = [f for f in d.glob("*.zip") if any(k in f.name.lower() for k in ("noctys", "agent")) and f.stat().st_size > 50_000]
            except OSError:
                continue
            for f in files:
                key = f"{f}:{f.stat().st_mtime}"
                if key in self._seen and self._seen[key] == 0:
                    continue   # déjà inspecté : pas une version plus récente
                info = self.inspect(f)
                if not info or vkey(info["version"]) <= cur:
                    self._seen[key] = 0
                    continue
                if self.left(info["version"]):
                    continue
                if not best or vkey(info["version"]) > vkey(best["version"]) or (info["version"] == best["version"] and info["date"] > best["date"]):
                    best = info
        if best:
            best["source_label"] = "dans " + Path(best["path"]).parent.name
        elif self.online and self.vkey_newer(self.online["version"]) and not self.left(self.online["version"]):
            best = self.online      # rien dans les Téléchargements : celle de GitHub
        self.found = best
        return best

    def vkey_newer(self, v: str) -> bool:
        return vkey(v) > vkey(self.current())

    def last(self) -> dict | None:
        try:
            return json.loads((self.dir / "derniere.json").read_text(encoding="utf-8"))
        except Exception:
            return None
