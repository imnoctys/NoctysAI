"""Thèmes personnalisés de l'interface : créés dans l'éditeur, importés en JSON, ou installés depuis GitHub
(par l'utilisateur ou par l'IA).

Format d'un thème :
    {"id": "aube", "name": "Aube", "tone": "dark",
     "vars": {"--bg": "#05040b", "--panel": "#0d0b17", "--accent": "#c084fc", ...},
     "bg": "nebuleuse",                       # fond animé (facultatif)
     "options": {"radius": 18, "font": "Inter", "fontSize": 15, "glass": 0.85, "motion": 1}}
Un thème de couleurs VS Code (fichier .json avec "colors") est converti automatiquement.
Toutes les valeurs sont vérifiées : seules des couleurs, des nombres bornés et des noms de police passent.
"""
from __future__ import annotations

import json
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path

VAR_KEYS = ["--bg", "--panel", "--panel-raised", "--text", "--text-dim", "--accent", "--accent-soft", "--border",
            "--success", "--danger", "--info", "--fx-a", "--fx-b", "--fx-c", "--user-bubble", "--agent-bubble"]
BG_MODES = {"constellation", "nebuleuse", "galaxie", "hyperespace", "boreale", "ondes", "particules", "grille",
            "vagues", "tunnel", "cubes", "sphere", "pluie", "terrain", "bokeh", "flux", "adn", "etoiles", "lave", "neige", "circuit", "orbites", "feux", "vortex", "aurore", "aucun"}
OPTIONS = {"radius": (0, 32), "fontSize": (12, 19), "glass": (0.4, 1.0), "motion": (0.0, 2.0), "blur": (0, 40),
           "bgSpeed": (0.0, 3.0), "bgIntensity": (0.0, 1.0), "lineHeight": (1.3, 2.0), "density": (0.8, 1.25),
           "chatWidth": (600, 1400), "sidebarWidth": (220, 360), "tilt": (0.0, 1.0), "glow": (0.0, 1.0),
           "shadow": (0.0, 1.0), "bubbleRadius": (0, 28), "letterSpacing": (-0.02, 0.06)}
CHOICES = {"bubble": ("bulles", "plein", "minimal"), "texture": ("aucune", "grain", "lignes", "points")}
_COLOR = re.compile(r"^(#[0-9a-fA-F]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$")
_FONT = re.compile(r"^[\w\s,'\"\-.]{1,120}$")


def _slug(text: str) -> str:
    import unicodedata
    text = "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c))
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s[:40] or f"theme-{int(time.time())}"


def validate(raw: dict, source: str = "") -> dict:
    """Thème propre et sûr à partir de n'importe quel dict (erreur explicite sinon)."""
    if not isinstance(raw, dict):
        raise ValueError("Un thème est un objet JSON.")
    if "colors" in raw and isinstance(raw["colors"], dict) and "vars" not in raw:
        raw = from_vscode(raw)
    name = str(raw.get("name") or raw.get("id") or "Thème").strip()[:40]
    vars_in = raw.get("vars") or {}
    clean = {}
    for k in VAR_KEYS:
        v = str(vars_in.get(k, "")).strip()
        if v and _COLOR.match(v):
            clean[k] = v
    for k in ("--bg", "--text", "--accent"):
        if k not in clean:
            raise ValueError(f"Il manque la couleur {k} (au minimum : --bg, --text, --accent).")
    # NoctysAI n'a pas de mode clair : un thème clair (ou à fond clair) est refusé
    if raw.get("tone") == "light" or _tone(clean["--bg"]) == "light":
        raise ValueError("Pas de mode clair dans NoctysAI : utilise un fond sombre (--bg foncé, texte clair).")
    tone = "dark"
    opts = {}
    for k, (lo, hi) in OPTIONS.items():
        try:
            if k in (raw.get("options") or {}):
                opts[k] = min(hi, max(lo, float(raw["options"][k])))
        except (TypeError, ValueError):
            pass
    for k, allowed in CHOICES.items():
        v = (raw.get("options") or {}).get(k)
        if v in allowed:
            opts[k] = v
    font = str((raw.get("options") or {}).get("font", "")).strip()
    if font and _FONT.match(font):
        opts["font"] = font
    bg = raw.get("bg") if raw.get("bg") in BG_MODES else None
    out = {"id": "u-" + _slug(str(raw.get("id") or name).removeprefix("u-")), "name": name, "tone": tone,
           "vars": clean, "options": opts, "source": source or str(raw.get("source", ""))[:200],
           "author": str(raw.get("author", ""))[:60], "created": raw.get("created") or time.time()}
    if bg:
        out["bg"] = bg
    return out


def _tone(color: str) -> str:
    m = re.match(r"#([0-9a-fA-F]{6})", color)
    if not m:
        return "dark"
    r, g, b = (int(m.group(1)[i:i + 2], 16) for i in (0, 2, 4))
    return "light" if (0.299 * r + 0.587 * g + 0.114 * b) > 140 else "dark"


def from_vscode(t: dict) -> dict:
    """Convertit un thème de couleurs VS Code en thème de NoctysAI."""
    c = {k: v for k, v in (t.get("colors") or {}).items() if isinstance(v, str)}

    def pick(*keys):
        for k in keys:
            if c.get(k):
                return c[k]
        return ""
    token = {}
    for tc in t.get("tokenColors") or []:
        scopes = tc.get("scope") or []
        scopes = [scopes] if isinstance(scopes, str) else scopes
        fg = (tc.get("settings") or {}).get("foreground")
        for s in scopes:
            if fg and isinstance(s, str):
                token.setdefault(s.split(".")[0], fg)
    bg = pick("editor.background", "sideBar.background")
    return {
        "name": t.get("name") or "Thème VS Code",
        "tone": "light" if str(t.get("type", "")).lower() == "light" else "dark",
        "vars": {
            "--bg": bg, "--panel": pick("sideBar.background", "editor.background"),
            "--panel-raised": pick("editorWidget.background", "dropdown.background", "input.background"),
            "--text": pick("editor.foreground", "foreground"),
            "--text-dim": pick("descriptionForeground", "editorLineNumber.foreground", "tab.inactiveForeground"),
            "--accent": pick("button.background", "focusBorder", "textLink.foreground", "activityBarBadge.background"),
            "--accent-soft": pick("textLink.foreground", "textLink.activeForeground"),
            "--border": pick("panel.border", "editorGroup.border", "sideBar.border", "contrastBorder"),
            "--success": pick("terminal.ansiGreen", "gitDecoration.addedResourceForeground"),
            "--danger": pick("errorForeground", "terminal.ansiRed"),
            "--info": pick("terminal.ansiBlue", "editorInfo.foreground"),
            "--fx-a": pick("terminal.ansiMagenta") or token.get("keyword", ""),
            "--fx-b": pick("terminal.ansiBlue") or token.get("entity", ""),
            "--fx-c": pick("terminal.ansiCyan") or token.get("string", ""),
        },
    }


class ThemeStore:
    def __init__(self, path: Path):
        self.path = path

    def list(self) -> list[dict]:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            return []

    def builtin(self) -> list[dict]:
        """Les thèmes fournis, lus dans l'interface elle-même : l'IA n'annonce jamais un thème qui n'existe plus."""
        out, static = [], Path(__file__).resolve().parents[2] / "static"
        for name, start in (("features.js", "const THEMES = ["), ("presets.js", "window.THEME_PRESETS = [")):
            try:
                src = (static / name).read_text(encoding="utf-8")
            except OSError:
                continue
            i = src.find(start)
            part = src[i:src.find("\n  ];" if name == "presets.js" else "\n];", i)] if i >= 0 else ""
            for m in re.finditer(r'\{ id: "([^"]+)", name: "([^"]+)"(.*?)tone: "(\w+)"', part, re.S):
                if m[1] != "custom" and (m[4] == "dark" or name == "presets.js"):      # les anciens thèmes clairs simples ont été retirés de l'interface
                    out.append({"id": m[1], "name": m[2], "tone": m[4]})
        return out

    def find(self, wanted: str) -> tuple[dict | None, list[str]]:
        """Un thème par son id ou son nom (« Halloween », « thème tokyo »), et sinon les noms les plus proches."""
        import difflib
        items = self.list() + self.builtin()
        w = re.sub(r"^(le |la |mon )?(theme|mode) ", "", _slug(wanted).replace("-", " ")).strip()
        keys = {_slug(k).replace("-", " "): t for t in reversed(items) for k in (t["name"], t["id"])}
        hit = keys.get(w) or keys.get("u " + w) or keys.get("p " + w)
        if not hit and len(w) > 2:
            hit = next((t for k, t in sorted(keys.items(), key=lambda x: len(x[0])) if re.search(rf"\b{re.escape(w)}\b", k)), None)
            near = difflib.get_close_matches(w, keys, 1, 0.8)
            hit = hit or (keys[near[0]] if near else None)
        return hit, [] if hit else sorted({keys[k]["name"] for k in difflib.get_close_matches(w, keys, 5, 0.4)})

    def _write(self, items: list[dict]):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8")

    def save(self, raw: dict, source: str = "") -> dict:
        theme = validate(raw, source)
        items = [t for t in self.list() if t["id"] != theme["id"]]
        items.append(theme)
        self._write(items)
        return theme

    def delete(self, theme_id: str) -> bool:
        items = self.list()
        kept = [t for t in items if t["id"] != theme_id]
        self._write(kept)
        return len(kept) != len(items)

    # ---------- GitHub ----------
    @staticmethod
    def _get(url: str, limit: int = 2_000_000) -> bytes:
        req = urllib.request.Request(url, headers={"User-Agent": "agent-ia", "Accept": "application/vnd.github+json"})
        with urllib.request.urlopen(req, timeout=20) as r:
            data = r.read(limit + 1)
        if len(data) > limit:
            raise ValueError("Fichier trop gros pour un thème.")
        return data

    def _candidates(self, url: str) -> list[str]:
        """Adresses brutes des fichiers .json de thèmes à partir de n'importe quel lien GitHub."""
        url = url.strip()
        if "raw.githubusercontent.com" in url or "gist.githubusercontent.com" in url:
            return [url]
        m = re.match(r"https?://github\.com/([^/]+)/([^/#?]+)(?:/(blob|tree)/([^/]+)/?(.*))?", url)
        if not m:
            if re.fullmatch(r"[\w.-]+/[\w.-]+", url):
                return self._candidates(f"https://github.com/{url}")
            raise ValueError("Donne un lien GitHub (dépôt, dossier ou fichier .json).")
        owner, repo, kind, branch, path = m.groups()
        repo = repo.removesuffix(".git")
        if kind == "blob":
            return [f"https://raw.githubusercontent.com/{owner}/{repo}/{branch}/{path}"]
        api = f"https://api.github.com/repos/{owner}/{repo}/contents/{path or ''}"
        if branch:
            api += f"?ref={urllib.parse.quote(branch)}"
        listing = json.loads(self._get(api))
        if isinstance(listing, dict):
            listing = [listing]
        files = [f for f in listing if f.get("type") == "file" and f["name"].lower().endswith(".json")
                 and f["name"].lower() not in ("package.json", "package-lock.json", "tsconfig.json")]
        dirs = [f for f in listing if f.get("type") == "dir" and f["name"].lower() in ("themes", "theme", "dist")]
        for d in dirs[:2]:
            sub = json.loads(self._get(d["url"]))
            files += [f for f in sub if f.get("type") == "file" and f["name"].lower().endswith(".json")]
        return [f["download_url"] for f in files[:20] if f.get("download_url")]

    def install_github(self, url: str) -> dict:
        installed, errors = [], []
        for raw_url in self._candidates(url):
            try:
                text = self._get(raw_url).decode("utf-8", "replace")
                text = re.sub(r"^\s*//.*$", "", text, flags=re.M)       # commentaires des thèmes VS Code
                text = re.sub(r",(\s*[}\]])", r"\1", text)                # virgules finales
                data = json.loads(text)
            except Exception as e:  # noqa: BLE001
                errors.append(f"{raw_url.rsplit('/', 1)[-1]} : illisible ({e})")
                continue
            entries = data.get("themes") if isinstance(data, dict) and isinstance(data.get("themes"), list) else [data]
            for entry in entries:
                try:
                    installed.append(self.save(entry, source=url))
                except ValueError as e:
                    errors.append(f"{raw_url.rsplit('/', 1)[-1]} : {e}")
        if not installed and not errors:
            errors.append("Aucun fichier de thème (.json) trouvé à cette adresse.")
        return {"installed": installed, "errors": errors}
