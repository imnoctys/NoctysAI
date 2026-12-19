"""
Sûreté de NoctysAI : sauvegarde / restauration, verrou du coffre (code PIN), journal d'activité
de l'IA, mode invité, rapport de test anonymisé.

- Sauvegarde (.noctys) : un zip de memory/ et conversations/ (et du workspace si demandé). Les secrets restent
  scellés par Windows (DPAPI) : une sauvegarde automatique se restaure telle quelle sur ce PC. Pour changer de
  PC, la sauvegarde « portable » les rechiffre avec une phrase secrète (PBKDF2 + AES-GCM).
- Verrou : code PIN haché (PBKDF2, 200 000 tours) ; déverrouillé pour N minutes ; 5 erreurs = 1 minute d'attente.
- Journal : chaque outil lancé par l'IA (date, outil, résumé des arguments sans les secrets, réussite, durée).
"""
import base64
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import shutil
import threading
import time
import zipfile
from pathlib import Path

SECRET_KEYS = re.compile(r"pass|secret|token|key|totp|pin|cookie|auth|code", re.I)
BACKUP_VERSION = 1


def _now() -> float:
    return time.time()


# =============================================================================== sauvegardes
class Backups:
    INCLUDE = ("memory", "conversations")
    SKIP = re.compile(r"(^|/)(room_assets|cache|thumbs|previews|voices|__pycache__|historique/blobs)(/|$)|\.(part|tmp|lock)$", re.I)

    def __init__(self, data: Path, root: Path):
        self.data, self.root = Path(data), Path(root)
        self.dir = self.data / "sauvegardes"
        self.dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()

    def _files(self, workspace: bool):
        dirs = list(self.INCLUDE) + (["workspace"] if workspace else [])
        for d in dirs:
            base = self.data / d
            if not base.exists():
                continue
            for f in base.rglob("*"):
                rel = f.relative_to(self.data).as_posix()
                if f.is_file() and not self.SKIP.search(rel) and f.stat().st_size < 200_000_000:
                    yield f, rel

    def list(self) -> list[dict]:
        out = []
        for f in sorted(self.dir.glob("*.noctys"), key=lambda p: p.stat().st_mtime, reverse=True):
            try:
                with zipfile.ZipFile(f) as z:
                    man = json.loads(z.read("noctys.json"))
            except Exception:
                man = {}
            out.append({"name": f.name, "size": f.stat().st_size, "date": f.stat().st_mtime, "auto": f.name.startswith("auto-"),
                        "portable": bool(man.get("portable")), "files": man.get("files", 0), "version": man.get("version", ""),
                        "workspace": bool(man.get("workspace"))})
        return out

    def create(self, auto: bool = False, workspace: bool = False, passphrase: str = "", version: str = "") -> dict:
        """Crée une sauvegarde. Avec une phrase secrète, les secrets sont rechiffrés pour un autre PC (portable)."""
        from tools.accounts import unseal
        with self._lock:
            stamp = time.strftime("%Y-%m-%d_%H-%M-%S")
            name = f"{'auto' if auto else 'sauvegarde'}-{stamp}.noctys"
            dst = self.dir / name
            n = 0
            key = salt = None
            if passphrase:
                salt = secrets.token_bytes(16)
                key = hashlib.pbkdf2_hmac("sha256", passphrase.encode(), salt, 200_000, 32)
            with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as z:
                for f, rel in self._files(workspace):
                    data = f.read_bytes()
                    if key and f.suffix == ".json":
                        data = _reseal_json(data, lambda v: "noctys:" + _encrypt(key, unseal(v).encode()))
                    z.writestr(rel, data)
                    n += 1
                z.writestr("noctys.json", json.dumps({"format": BACKUP_VERSION, "version": version, "date": _now(), "files": n,
                                                     "workspace": workspace, "portable": bool(key),
                                                     "salt": base64.b64encode(salt).decode() if salt else ""}))
            if auto:
                autos = sorted(self.dir.glob("auto-*.noctys"), key=lambda p: p.stat().st_mtime, reverse=True)
                for old in autos[7:]:
                    old.unlink(missing_ok=True)
            return {"ok": True, "name": name, "files": n, "size": dst.stat().st_size}

    def path(self, name: str) -> Path | None:
        if not re.fullmatch(r"[\w.-]+\.noctys", name or ""):
            return None
        p = self.dir / name
        return p if p.exists() else None

    @staticmethod
    def inspect(data: bytes) -> dict:
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                man = json.loads(z.read("noctys.json"))
                names = z.namelist()
        except Exception:
            return {"error": "Ce fichier n'est pas une sauvegarde NoctysAI (.noctys)."}
        parts = sorted({n.split("/")[0] for n in names if "/" in n})
        return {"ok": True, "manifest": man, "parts": parts, "files": len(names) - 1}

    def restore(self, data: bytes, passphrase: str = "", version: str = "") -> dict:
        """Restaure : d'abord une sauvegarde automatique de l'état actuel, puis on remplace memory/ et conversations/."""
        from tools.accounts import seal
        info = self.inspect(data)
        if info.get("error"):
            return info
        man = info["manifest"]
        key = None
        if man.get("portable"):
            if not passphrase:
                return {"error": "Cette sauvegarde est protégée : tape la phrase secrète choisie à sa création.", "needs_pass": True}
            key = hashlib.pbkdf2_hmac("sha256", passphrase.encode(), base64.b64decode(man.get("salt", "")), 200_000, 32)
        before = self.create(auto=True, version=version)
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            names = [n for n in z.namelist() if n != "noctys.json"]
            # vérification de la phrase avant de toucher à quoi que ce soit
            if key:
                try:
                    for n in names:
                        if n.endswith(".json"):
                            _reseal_json(z.read(n), lambda v: seal(_decrypt(key, v[7:]).decode()) if v.startswith("noctys:") else v)
                except ValueError:
                    return {"error": "Phrase secrète incorrecte : rien n'a été modifié.", "needs_pass": True}
            for n in names:
                if n.startswith("/") or ".." in n.split("/") or n.split("/")[0] not in ("memory", "conversations", "workspace"):
                    continue
                out = self.data / n
                out.parent.mkdir(parents=True, exist_ok=True)
                raw = z.read(n)
                if key and n.endswith(".json"):
                    raw = _reseal_json(raw, lambda v: seal(_decrypt(key, v[7:]).decode()) if v.startswith("noctys:") else v)
                out.write_bytes(raw)
        return {"ok": True, "files": len(names), "safety": before["name"], "restart": True}

    def due(self) -> bool:
        autos = sorted(self.dir.glob("auto-*.noctys"), key=lambda p: p.stat().st_mtime, reverse=True)
        return not autos or _now() - autos[0].stat().st_mtime > 23 * 3600


def _reseal_json(data: bytes, fn) -> bytes:
    """Applique fn à chaque valeur scellée (dpapi:/b64:/noctys:) d'un fichier JSON ; le reste ne bouge pas."""
    try:
        obj = json.loads(data.decode("utf-8"))
    except Exception:
        return data
    def walk(x):
        if isinstance(x, dict):
            return {k: walk(v) for k, v in x.items()}
        if isinstance(x, list):
            return [walk(v) for v in x]
        if isinstance(x, str) and re.match(r"^(dpapi|b64|noctys):[A-Za-z0-9+/=_-]+$", x):
            return fn(x)
        return x
    return json.dumps(walk(obj), ensure_ascii=False, indent=1).encode("utf-8")


def _encrypt(key: bytes, raw: bytes) -> str:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    nonce = secrets.token_bytes(12)
    return base64.urlsafe_b64encode(nonce + AESGCM(key).encrypt(nonce, raw, b"noctys")).decode()


def _decrypt(key: bytes, token: str) -> bytes:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    try:
        b = base64.urlsafe_b64decode(token)
        return AESGCM(key).decrypt(b[:12], b[12:], b"noctys")
    except Exception as e:
        raise ValueError("phrase incorrecte") from e


def crypto_ok() -> bool:
    try:
        import cryptography  # noqa: F401
        return True
    except Exception:
        return False


# =============================================================================== verrou du coffre
class VaultLock:
    def __init__(self, path: Path):
        self.path = Path(path)
        self.unlocked_until = 0.0
        self.fails, self.block_until = 0, 0.0
        
    def _load(self) -> dict:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            return {}

    def _save(self, d: dict):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(d), encoding="utf-8")

    def status(self) -> dict:
        d = self._load()
        on = bool(d.get("pin"))
        return {"enabled": on, "locked": on and _now() > self.unlocked_until, "minutes": d.get("minutes", 15),
                "until": self.unlocked_until if on else 0, "ai_needs_unlock": d.get("ai", True),
                "blocked": max(0, int(self.block_until - _now()))}

    def is_locked(self) -> bool:
        s = self.status()
        return s["enabled"] and s["locked"]

    def ai_blocked(self) -> bool:
        s = self.status()
        return s["enabled"] and s["locked"] and s["ai_needs_unlock"]

    @staticmethod
    def _hash(pin: str, salt: bytes) -> str:
        return base64.b64encode(hashlib.pbkdf2_hmac("sha256", pin.encode(), salt, 200_000)).decode()

    def set_pin(self, pin: str, old: str = "", minutes: int = 15, ai: bool = True) -> dict:
        d = self._load()
        if d.get("pin") and not self._check(d, old):
            return {"error": "Ancien code incorrect."}
        if pin and not re.fullmatch(r"\d{4,12}", pin):
            return {"error": "Le code doit faire 4 à 12 chiffres."}
        if not pin:
            self._save({})
            self.unlocked_until = 0
            return {"ok": True, "result": "Verrou retiré."}
        salt = secrets.token_bytes(16)
        d.update({"pin": self._hash(pin, salt), "salt": base64.b64encode(salt).decode(), "minutes": max(1, min(240, int(minutes))), "ai": bool(ai)})
        self._save(d)
        self.unlocked_until = _now() + d["minutes"] * 60
        return {"ok": True, "result": "Code enregistré."}

    def settings(self, minutes=None, ai=None) -> dict:
        d = self._load()
        if not d.get("pin"):
            return {"error": "Choisis d'abord un code."}
        if minutes is not None:
            d["minutes"] = max(1, min(240, int(minutes)))
        if ai is not None:
            d["ai"] = bool(ai)
        self._save(d)
        return {"ok": True}

    def _check(self, d: dict, pin: str) -> bool:
        if not d.get("pin"):
            return True
        return hmac.compare_digest(d["pin"], self._hash(pin or "", base64.b64decode(d["salt"])))

    def unlock(self, pin: str) -> dict:
        if _now() < self.block_until:
            return {"error": f"Trop d'essais : réessaie dans {int(self.block_until - _now())} s."}
        d = self._load()
        if not self._check(d, pin):
            self.fails += 1
            if self.fails >= 5:
                self.block_until, self.fails = _now() + 60, 0
            return {"error": "Code incorrect."}
        self.fails = 0
        self.unlocked_until = _now() + d.get("minutes", 15) * 60
        return {"ok": True, "until": self.unlocked_until}

    def lock(self):
        self.unlocked_until = 0


# =============================================================================== journal d'activité
CATEGORIES = [
    ("fichiers", re.compile(r"^(read_file|write_file|edit_file|delete_file|list_dir|search_files|file_|move_|copy_)")),
    ("web", re.compile(r"^(web_|research|fetch|browse|search_web|download)")),
    ("comptes", re.compile(r"^(account_|vault_)")),
    ("commandes", re.compile(r"^(run_|shell|python|exec|install_|pip_|sandbox)")),
    ("vm", re.compile(r"^vm_")),
    ("mémoire", re.compile(r"^(remember|forget|memory_|recall)")),
    ("extensions", re.compile(r"^(market_|mcp_|plugin_|create_tool|skill_)")),
    ("e-mails", re.compile(r"^(email_|mail_)")),
]


def category(tool: str) -> str:
    for name, rx in CATEGORIES:
        if rx.search(tool or ""):
            return name
    return "autre"


def summarize(args) -> str:
    """Résumé lisible des arguments, sans les secrets ni les longs contenus."""
    if not isinstance(args, dict):
        return ""
    parts = []
    for k, v in list(args.items())[:6]:
        if SECRET_KEYS.search(k) and k not in ("account",):
            v = "•••"
        elif isinstance(v, (dict, list)):
            v = json.dumps(v, ensure_ascii=False)[:60]
        else:
            v = str(v).replace("\n", " ")
            v = v[:80] + ("…" if len(v) > 80 else "")
        parts.append(f"{k}={v}")
    return " · ".join(parts)


class Audit:
    def __init__(self, folder: Path):
        self.dir = Path(folder)
        self.dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()

    def _file(self, t: float) -> Path:
        return self.dir / f"activite-{time.strftime('%Y-%m', time.localtime(t))}.jsonl"

    def add(self, tool: str, args, ok: bool, ms: int, result: str = "", guest: bool = False):
        t = _now()
        rec = {"t": t, "tool": tool, "cat": category(tool), "args": summarize(args), "ok": ok, "ms": ms,
               "res": (result or "").replace("\n", " ")[:140], "guest": guest}
        with self._lock, open(self._file(t), "a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")

    def query(self, q: str = "", cat: str = "", days: int = 30, limit: int = 400, only_errors: bool = False) -> dict:
        since = _now() - days * 86400
        rows = []
        for f in sorted(self.dir.glob("activite-*.jsonl"), reverse=True)[:3]:
            try:
                lines = f.read_text(encoding="utf-8").splitlines()
            except Exception:
                continue
            for ln in lines:
                try:
                    r = json.loads(ln)
                except Exception:
                    continue
                if r["t"] < since or (cat and r.get("cat") != cat) or (only_errors and r.get("ok")):
                    continue
                if q and q.lower() not in (r["tool"] + " " + r.get("args", "") + " " + r.get("res", "")).lower():
                    continue
                rows.append(r)
        rows.sort(key=lambda r: r["t"], reverse=True)
        counts = {}
        for r in rows:
            counts[r["cat"]] = counts.get(r["cat"], 0) + 1
        return {"items": rows[:limit], "total": len(rows), "counts": counts, "errors": sum(1 for r in rows if not r.get("ok"))}

    def csv(self, **kw) -> str:
        import csv as _csv
        buf = io.StringIO()
        w = _csv.writer(buf, delimiter=";")
        w.writerow(["date", "catégorie", "outil", "arguments", "réussi", "durée (ms)", "résultat"])
        for r in self.query(limit=100000, **kw)["items"]:
            w.writerow([time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(r["t"])), r["cat"], r["tool"], r["args"], "oui" if r["ok"] else "non", r["ms"], r["res"]])
        return buf.getvalue()


# =============================================================================== rapport de test anonymisé
def scrub(text: str) -> str:
    text = re.sub(r"[\w.+-]+@[\w-]+\.[\w.-]+", "<e-mail>", text)
    text = re.sub(r"(?i)([A-Z]:\\Users\\)[^\\\s\"']+", r"\1<toi>", text)
    text = re.sub(r"(/home/|/Users/)[^/\s\"']+", r"\1<toi>", text)
    text = re.sub(r"(?i)\b(sk|pk|rk|ghp|gho|github_pat|hf|xox[abp]|AIza)[-_A-Za-z0-9]{12,}", "<clé>", text)
    text = re.sub(r"(?i)(bearer|token|api[_-]?key|password|mot de passe)([\"':= ]+)[^\s\"',]{6,}", r"\1\2<masqué>", text)
    text = re.sub(r"\b(?:\d{1,3}\.){3}\d{1,3}\b", lambda m: m.group(0) if m.group(0).startswith(("127.", "0.", "192.168.", "10.")) else "<ip>", text)
    return text


def build_report(root: Path, diag: dict, checklist: list, notes: str, extra: dict) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("rapport.json", scrub(json.dumps({"date": time.strftime("%Y-%m-%d %H:%M"), "diagnostic": diag, "checklist": checklist,
                                                     "notes": notes, **extra}, ensure_ascii=False, indent=1)))
        logs = Path(root) / "logs"
        if logs.exists():
            for f in sorted(logs.glob("*.log"), key=lambda p: p.stat().st_mtime, reverse=True)[:6]:
                try:
                    lines = f.read_text(encoding="utf-8", errors="replace").splitlines()[-600:]
                except Exception:
                    continue
                z.writestr("journaux/" + f.name, scrub("\n".join(lines)))
        z.writestr("LISEZ-MOI.txt", "Rapport de test NoctysAI, anonymisé : e-mails, chemins personnels, clés et adresses IP publiques remplacés.\n"
                                     "Aucun mot de passe, aucune conversation, aucun fichier personnel n'est inclus.\n")
    return buf.getvalue()
