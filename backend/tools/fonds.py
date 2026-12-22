"""
Fonds de l'interface V2 : les vidéos, images et GIF de l'utilisateur, avec leurs réglages.

Rangés dans ~/.noctysai/fonds, hors du programme : ils survivent aux mises à jour et aux réinstallations.
Chaque fond : « id.<format> » (le fichier d'origine), « id.jpg » dans miniatures/, « id.json » (sa fiche et ses réglages).
Le format est reconnu d'après le contenu du fichier, jamais d'après son nom.
"""
from __future__ import annotations

import json
import re
import secrets
import shutil
import subprocess
import threading
import time
from pathlib import Path

MAX_BYTES = 4 * 1024 ** 3
TYPES = {"mp4": "video/mp4", "webm": "video/webm", "mkv": "video/x-matroska", "avi": "video/x-msvideo",
         "jpg": "image/jpeg", "png": "image/png", "gif": "image/gif", "webp": "image/webp", "avif": "image/avif", "bmp": "image/bmp"}
VIDEO = {"mp4", "webm", "mkv", "avi"}
EXTS = {".mp4", ".m4v", ".mov", ".webm", ".mkv", ".avi", ".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".bmp"}
STATE_DEFAULT = {"actif": None, "looks": {}, "options": {}}


class FondError(Exception):
    def __init__(self, text: str, status: int = 400):
        super().__init__(text)
        self.status = status


def sniff(head: bytes) -> str:
    """Format réel du fichier d'après ses premiers octets ('' : pas une image ni une vidéo connue)."""
    if head[4:8] == b"ftyp":
        return "avif" if head[8:12] in (b"avif", b"avis") else "" if head[8:12] in (b"heic", b"heix", b"mif1", b"M4A ") else "mp4"
    if head[4:8] in (b"moov", b"mdat", b"wide", b"free"):      # anciens .mov
        return "mp4"
    if head[:4] == b"\x1a\x45\xdf\xa3":
        return "webm" if b"webm" in head[:64] else "mkv"
    if head[:4] == b"RIFF":
        return {b"WEBP": "webp", b"AVI ": "avi"}.get(head[8:12], "")
    if head[:3] == b"\xff\xd8\xff":
        return "jpg"
    if head[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if head[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    return "bmp" if head[:2] == b"BM" else ""


class Fonds:
    def __init__(self, root: Path):
        self.root = Path(root)
        self.pc: dict[str, Path] = {}          # jetons au hasard → fichiers trouvés sur le PC (rien d'autre n'est lisible)
        self.jobs: dict[str, dict] = {}
        self._lock = threading.Lock()

    # ---------- fiches ----------
    def _json(self, item: str) -> Path:
        if not re.fullmatch(r"f[a-z0-9]{6,30}", item or ""):
            raise FondError("Identifiant invalide.")
        return self.root / (item + ".json")

    def _read(self, item: str) -> dict:
        try:
            rec = json.loads(self._json(item).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            raise FondError("Ce fond n'est plus dans ta bibliothèque.", 404)
        if rec.get("ext") not in TYPES:
            raise FondError("Fiche abîmée.", 404)
        return rec

    @staticmethod
    def _write(path: Path, data: bytes) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(path.name + ".tmp")
        tmp.write_bytes(data)
        tmp.replace(path)

    def _card(self, item: str, rec: dict) -> dict:
        return {**rec, "id": item, "video": rec["ext"] in VIDEO, "thumb": (self.root / "miniatures" / (item + ".jpg")).is_file()}

    def list(self) -> list[dict]:
        out = []
        for f in self.root.glob("f*.json"):
            try:
                rec = self._read(f.stem)
                if (self.root / f"{f.stem}.{rec['ext']}").is_file():
                    out.append(self._card(f.stem, rec))
            except FondError:
                continue
        return sorted(out, key=lambda r: -r.get("ts", 0))

    def file(self, item: str) -> tuple[Path, str]:
        ext = self._read(item)["ext"]
        p = self.root / f"{item}.{ext}"
        if not p.is_file():
            raise FondError("Ce fond n'est plus dans ta bibliothèque.", 404)
        return p, TYPES[ext]

    def thumb(self, item: str) -> Path:
        self._json(item)
        p = self.root / "miniatures" / (item + ".jpg")
        if not p.is_file():
            raise FondError("Pas de miniature.", 404)
        return p

    def set_thumb(self, item: str, data: bytes) -> dict:
        self._read(item)
        if sniff(data[:16]) != "jpg" or len(data) > 400_000:
            raise FondError("Miniature refusée.")
        self._write(self.root / "miniatures" / (item + ".jpg"), data)
        return {"ok": True}

    # ---------- ajout ----------
    def temp(self) -> Path:
        self.root.mkdir(parents=True, exist_ok=True)
        for old in self.root.glob("envoi-*.part"):      # envois interrompus
            try:
                if time.time() - old.stat().st_mtime > 3600:
                    old.unlink()
            except OSError:
                pass
        return self.root / f"envoi-{secrets.token_hex(6)}.part"

    def room(self, size: int) -> None:
        if size > MAX_BYTES:
            raise FondError("Fichier trop gros (4 Go au plus).", 413)
        self.root.mkdir(parents=True, exist_ok=True)
        if shutil.disk_usage(self.root).free < size + 500 * 1024 * 1024:
            raise FondError("Pas assez de place sur le disque pour ce fichier.", 507)

    def commit(self, tmp: Path, name: str) -> dict:
        with open(tmp, "rb") as f:
            ext = sniff(f.read(128))
        if not ext:
            tmp.unlink(missing_ok=True)
            raise FondError("Format non reconnu. Mets une vidéo (mp4, webm, mov, mkv, avi) ou une image (jpg, png, gif, webp, avif).")
        item = "f" + format(int(time.time() * 1000), "x") + secrets.token_hex(3)
        rec = {"name": re.sub(r"\.[A-Za-z0-9]{2,5}$", "", str(name or "Fond"))[:120] or "Fond", "ext": ext, "size": tmp.stat().st_size, "ts": int(time.time() * 1000)}
        tmp.replace(self.root / f"{item}.{ext}")
        self._write(self._json(item), json.dumps(rec, ensure_ascii=False).encode("utf-8"))
        return self._card(item, rec)

    def update(self, item: str, patch: dict) -> dict:
        rec = self._read(item)
        for k, t in (("name", str), ("w", int), ("h", int), ("dur", (int, float)), ("lum", list), ("teinte", str)):
            if k in patch and isinstance(patch[k], t):
                rec[k] = patch[k][:120] if t is str else patch[k][:4] if t is list else patch[k]
        self._write(self._json(item), json.dumps(rec, ensure_ascii=False).encode("utf-8"))
        return self._card(item, rec)

    def delete(self, item: str) -> dict:
        rec = self._read(item)
        (self.root / f"{item}.{rec['ext']}").unlink(missing_ok=True)      # refusé par Windows si la vidéo est encore lue : l'erreur remonte
        (self.root / "miniatures" / (item + ".jpg")).unlink(missing_ok=True)
        self._json(item).unlink(missing_ok=True)
        s = self.state()
        s["looks"].pop(item, None)
        if (s.get("actif") or {}).get("id") == item:
            s["actif"] = None
        self.set_state(s)
        return {"ok": True}

    # ---------- état commun à toutes les fenêtres ----------
    def state(self) -> dict:
        try:
            s = json.loads((self.root / "choix.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            s = {}
        return {k: s[k] if isinstance(s.get(k), type(v) if v is not None else dict) else (dict(v) if isinstance(v, dict) else v) for k, v in STATE_DEFAULT.items()}

    def set_state(self, s: dict) -> dict:
        s = {k: s.get(k, v) for k, v in STATE_DEFAULT.items()}
        data = json.dumps(s, ensure_ascii=False).encode("utf-8")
        if len(data) > 200_000 or not isinstance(s["looks"], dict) or not isinstance(s["options"], dict):
            raise FondError("Réglages illisibles.")
        with self._lock:
            self._write(self.root / "choix.json", data)
        return s

    # ---------- déjà sur le PC ----------
    def scan(self, folders: list[Path], limit: int = 60) -> list[dict]:
        found, seen, t0 = [], set(), time.time()
        for folder in folders:
            stack = [(folder, 0)]
            while stack and time.time() - t0 < 4:
                d, depth = stack.pop()
                try:
                    entries = list(d.iterdir())
                except OSError:
                    continue
                for p in entries:
                    try:
                        if p.is_symlink() or p.name.startswith("."):
                            continue
                        if p.is_dir():
                            if depth < 2 and p.name.lower() not in ("node_modules", "venv", "noctysai") and not (p / "backend" / "main.py").exists():
                                stack.append((p, depth + 1))
                            continue
                        ext = p.suffix.lower()
                        if ext not in EXTS or str(p) in seen:
                            continue
                        st = p.stat()
                        video = ext in (".mp4", ".m4v", ".mov", ".webm", ".mkv", ".avi")
                        # petites images et captures : rarement un fond d'écran
                        if st.st_size < (150_000 if not video else 200_000) or st.st_size > MAX_BYTES:
                            continue
                        seen.add(str(p))
                        found.append((video, ext == ".gif", st.st_mtime, st.st_size, p))
                    except OSError:
                        continue
        found.sort(key=lambda x: -x[2])
        keep = [x for x in found if x[0]][:limit // 3] + [x for x in found if x[1]][:limit // 3] + [x for x in found if not x[0] and not x[1]][:limit // 3]
        old = {v: k for k, v in self.pc.items()}
        self.pc, out = {}, []
        for video, gif, _, size, p in keep:
            tok = old.get(p) or secrets.token_urlsafe(18)
            self.pc[tok] = p
            out.append({"token": tok, "name": p.stem, "ext": p.suffix.lower()[1:], "video": video, "gif": gif, "size": size, "folder": p.parent.name})
        return out

    def pc_file(self, token: str) -> tuple[Path, str]:
        p = self.pc.get(token)
        if not p or not p.is_file():
            raise FondError("Ce fichier n'est plus là.", 404)
        with open(p, "rb") as f:
            ext = sniff(f.read(128))
        if not ext:
            raise FondError("Format non reconnu.")
        return p, TYPES[ext]

    def pc_add(self, token: str) -> dict:
        p, _ = self.pc_file(token)
        for it in self.list():      # déjà copié : pas de doublon
            if it["size"] == p.stat().st_size and it["name"] == p.stem[:120]:
                return it
        self.room(p.stat().st_size)
        tmp = self.temp()
        shutil.copyfile(p, tmp)
        return self.commit(tmp, p.name)

    # ---------- conversion (format que l'interface ne sait pas lire, ou vidéo trop lourde) ----------
    def convert(self, item: str, ffmpeg: str) -> dict:
        rec = self._read(item)
        if rec["ext"] not in VIDEO and rec["ext"] != "gif":
            raise FondError("Seules les vidéos et les GIF se convertissent.")
        if self.jobs.get(item, {}).get("etat") == "en cours":
            return self.jobs[item]
        job = self.jobs[item] = {"etat": "en cours", "part": 0.0}
        threading.Thread(target=self._convert, args=(item, rec, ffmpeg, job), daemon=True).start()
        return job

    def _convert(self, item: str, rec: dict, ffmpeg: str, job: dict) -> None:
        src, out = self.root / f"{item}.{rec['ext']}", self.root / f"envoi-{item}.part"
        base = [ffmpeg, "-y", "-hide_banner", "-nostdin", "-i", str(src), "-map", "0:v:0", "-an", "-vf",
                "scale='min(1920,iw)':'min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,fps=30", "-pix_fmt", "yuv420p"]
        tail = ["-movflags", "+faststart", "-progress", "pipe:1", "-f", "mp4", str(out)]
        flags = {"creationflags": 0x08000000} if hasattr(subprocess, "STARTUPINFO") else {}
        try:
            code = 1
            for enc in (["-c:v", "h264_nvenc", "-preset", "p5", "-cq", "24"], ["-c:v", "libx264", "-preset", "veryfast", "-crf", "22"]):
                p = subprocess.Popen(base + enc + tail, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8", errors="replace", **flags)
                for line in p.stdout:
                    m = re.match(r"out_time_us=(\d+)", line)
                    if m and rec.get("dur"):
                        job["part"] = min(0.99, int(m.group(1)) / 1e6 / float(rec["dur"]))
                code = p.wait()
                if code == 0 and out.is_file() and out.stat().st_size > 1000:
                    break
            if code != 0:
                raise FondError("La conversion a échoué : le fichier est peut-être abîmé.")
            new = {**rec, "ext": "mp4", "size": out.stat().st_size, "rev": int(time.time())}
            for k in ("w", "h", "dur"):
                new.pop(k, None)
            dest = self.root / f"{item}.mp4"
            for i in range(20):      # Windows : le fichier peut être encore lu par l'interface
                try:
                    out.replace(dest)
                    break
                except PermissionError:
                    time.sleep(0.5)
            else:
                raise FondError("Le fond est encore affiché : choisis-en un autre, puis relance la conversion.")
            self._write(self._json(item), json.dumps(new, ensure_ascii=False).encode("utf-8"))
            if src != dest:
                src.unlink(missing_ok=True)
            job.update(etat="fini", part=1.0)
        except (OSError, FondError) as e:
            out.unlink(missing_ok=True)
            job.update(etat="erreur", erreur=str(e))
