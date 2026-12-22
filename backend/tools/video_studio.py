"""Studio vidéo : des images + un texte + une voix → une vidéo MP4 avec sous-titres, zooms doux et fondus.

- Formats : 16:9 (YouTube), 9:16 (TikTok, Reels, Shorts), 1:1.
- La voix vient du Studio voix (Edge gratuit par défaut, Piper hors ligne…) ; le texte est découpé en phrases,
  réparties sur les images ; chaque image dure le temps de sa phrase.
- Sous-titres incrustés (si FFmpeg le permet), sinon piste de sous-titres activable dans le lecteur.
- Musique de fond facultative (mise en boucle, volume baissé sous la voix).
- FFmpeg : celui du système s'il existe, sinon celui du paquet Python imageio-ffmpeg (installé à la demande, ~30 Mo).
Pas de génération de vidéo par IA (trop lourd en local) : c'est du montage, rapide et fiable.
"""
from __future__ import annotations

import asyncio
import base64
import json
import re
import shutil
import subprocess
import sys
import time
import uuid
from pathlib import Path

FORMATS = {"16:9": (1920, 1080), "9:16": (1080, 1920), "1:1": (1080, 1080)}
NO_WINDOW = 0x08000000 if sys.platform == "win32" else 0


def ffmpeg_path() -> str | None:
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def sentences(text: str) -> list[str]:
    text = re.sub(r"\s+", " ", text or "").strip()
    parts = re.split(r"(?<=[.!?…])\s+(?=[A-ZÀ-ÖØ-Þ0-9«\"])", text)
    out = []
    for p in parts:
        while len(p) > 220:   # phrase trop longue pour un sous-titre : coupe à une virgule
            cut = p.rfind(",", 60, 200)
            cut = cut if cut > 0 else 200
            out.append(p[:cut + 1].strip())
            p = p[cut + 1:].strip()
        if p:
            out.append(p)
    return out


def distribute(sents: list[str], n_images: int) -> list[str]:
    """Répartit les phrases sur les images (au moins une phrase par image, dans l'ordre)."""
    n = max(1, min(n_images, len(sents)))
    groups = [[] for _ in range(n)]
    for i, s in enumerate(sents):
        groups[min(n - 1, i * n // len(sents))].append(s)
    return [" ".join(g) for g in groups]


def srt_time(t: float) -> str:
    ms = int(round(t * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


def wrap(text: str, width: int) -> str:
    words, lines, cur = text.split(), [], ""
    for w in words:
        if len(cur) + len(w) + 1 > width and cur:
            lines.append(cur)
            cur = w
        else:
            cur = (cur + " " + w).strip()
    if cur:
        lines.append(cur)
    return "\n".join(lines[:3])


def media_duration(ff: str, path: Path) -> float:
    r = subprocess.run([ff, "-hide_banner", "-i", str(path)], capture_output=True, text=True, errors="replace", creationflags=NO_WINDOW)
    m = re.search(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)", r.stderr)
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3)) if m else 0.0


class VideoStudio:
    def __init__(self, workspace: Path, tts):
        self.out = Path(workspace) / "videos"
        self.tts = tts
        self.job = {"status": "idle"}

    def status(self) -> dict:
        return {"ffmpeg": bool(ffmpeg_path()), "formats": list(FORMATS), "job": self.job}

    def install_ffmpeg(self) -> dict:
        from tools import py_components as pc
        lines = []
        code, _ = pc.fast_install(Path(sys.executable), ["imageio-ffmpeg>=0.5"], lines.append)
        return {"ok": code == 0 and bool(ffmpeg_path()), "result": "FFmpeg installé (paquet imageio-ffmpeg)." if code == 0
                else "Installation impossible : " + " | ".join(lines[-3:])[-300:]}

    def _step(self, label: str, pct: int):
        self.job.update(label=label, pct=pct)

    async def make(self, images: list[Path], script: str, engine: str = "edge", voice: str = "", fmt: str = "16:9",
                   music: Path | None = None, burn_subs: bool = True, title: str = "") -> dict:
        ff = ffmpeg_path()
        if not ff:
            return {"error": "FFmpeg manquant : clique « Installer FFmpeg » (environ 30 Mo)."}
        if not images:
            return {"error": "Ajoute au moins une image."}
        sents = sentences(script)
        if not sents:
            return {"error": "Écris le texte de la vidéo (ou demande à l'IA de l'écrire)."}
        W, H = FORMATS.get(fmt, FORMATS["16:9"])
        work = self.out / ("_tmp-" + uuid.uuid4().hex[:6])
        work.mkdir(parents=True, exist_ok=True)
        self.job = {"status": "run", "label": "Voix…", "pct": 2, "started": time.time()}
        try:
            parts = distribute(sents, len(images))
            images = images[:len(parts)]
            seg_files, srt, t = [], [], 0.0
            for i, (img, text) in enumerate(zip(images, parts)):
                self._step(f"Voix {i + 1}/{len(parts)}", 5 + int(40 * i / len(parts)))
                res = await self.tts.speak(engine, text, voice, {})
                if res.get("error"):
                    return {"error": "Voix : " + res["error"]}
                aud = work / f"a{i:03d}.mp3"
                aud.write_bytes(base64.b64decode(res["audio"]))
                dur = max(1.5, await asyncio.to_thread(media_duration, ff, aud)) + 0.35
                # sous-titres phrase par phrase, au prorata de leur longueur
                words = res.get("words") or []
                chunks = sentences(text) or [text]
                total = sum(len(c) for c in chunks) or 1
                tt = t
                for c in chunks:
                    d = (dur - 0.35) * len(c) / total
                    srt.append((tt, tt + d, wrap(c, 42 if W >= H else 28)))
                    tt += d
                self._step(f"Image {i + 1}/{len(parts)}", 45 + int(40 * i / len(parts)))
                seg = work / f"s{i:03d}.mp4"
                frames = int(dur * 30)
                zoom = "min(zoom+0.0007,1.12)" if i % 2 == 0 else "if(eq(on,0),1.12,max(zoom-0.0007,1.0))"
                vf = (f"scale={W * 2}:{H * 2}:force_original_aspect_ratio=increase,crop={W * 2}:{H * 2},"
                      f"zoompan=z='{zoom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={W}x{H}:fps=30,"
                      f"fade=t=in:st=0:d=0.35,fade=t=out:st={max(0.0, dur - 0.35):.2f}:d=0.35,format=yuv420p")
                cmd = [ff, "-y", "-hide_banner", "-loglevel", "error", "-loop", "1", "-i", str(img), "-i", str(aud), "-vf", vf,
                       "-t", f"{dur:.2f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "160k",
                       "-ar", "48000", "-af", "apad", "-shortest", str(seg)]
                r = await asyncio.to_thread(subprocess.run, cmd, capture_output=True, text=True, errors="replace", creationflags=NO_WINDOW)
                if r.returncode != 0:
                    return {"error": f"Montage de l'image {i + 1} impossible : {r.stderr[-300:]}"}
                seg_files.append(seg)
                t += dur
            (work / "liste.txt").write_text("".join(f"file '{p.name}'\n" for p in seg_files), encoding="utf-8")
            (work / "subs.srt").write_text("".join(f"{k + 1}\n{srt_time(a)} --> {srt_time(b)}\n{txt}\n\n" for k, (a, b, txt) in enumerate(srt)),
                                           encoding="utf-8")
            self._step("Assemblage…", 88)
            self.out.mkdir(parents=True, exist_ok=True)
            name = (re.sub(r"[^\w-]+", "_", title or sents[0][:40]).strip("_")[:40] or "video") + time.strftime("-%Y%m%d-%H%M%S") + ".mp4"
            joined = work / "joined.mp4"
            r = await asyncio.to_thread(subprocess.run, [ff, "-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0",
                                                         "-i", "liste.txt", "-c", "copy", "joined.mp4"],
                                        capture_output=True, text=True, errors="replace", cwd=str(work), creationflags=NO_WINDOW)
            if r.returncode != 0:
                return {"error": "Assemblage impossible : " + r.stderr[-300:]}
            inputs, filters, amap = ["-i", "joined.mp4"], [], "0:a"
            if music and Path(music).is_file():
                inputs += ["-stream_loop", "-1", "-i", str(Path(music).resolve())]
                filters.append("[1:a]volume=0.12[m];[0:a][m]amix=inputs=2:duration=first:dropout_transition=2[a]")
                amap = "[a]"
            final = self.out / name
            subs_note = ""
            if burn_subs:
                style = "FontName=Arial,FontSize=%d,PrimaryColour=&H00FFFFFF,OutlineColour=&H80000000,BorderStyle=1,Outline=2,Shadow=0,MarginV=%d" % (
                    18 if W >= H else 14, 40 if W >= H else 120)
                cmd = [ff, "-y", "-hide_banner", "-loglevel", "error", *inputs, "-vf", f"subtitles=subs.srt:force_style='{style}'"]
                if filters:
                    cmd += ["-filter_complex", filters[0]]
                cmd += ["-map", "0:v", "-map", amap, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "160k",
                        "-movflags", "+faststart", str(final.resolve())]
                r = await asyncio.to_thread(subprocess.run, cmd, capture_output=True, text=True, errors="replace", cwd=str(work), creationflags=NO_WINDOW)
                if r.returncode != 0:
                    burn_subs = False
                    subs_note = " (sous-titres en piste séparée : ce FFmpeg ne sait pas les incruster)"
            if not burn_subs:   # piste de sous-titres activable (marche partout)
                cmd = [ff, "-y", "-hide_banner", "-loglevel", "error", *inputs, "-i", "subs.srt"]
                sidx = 2 if music and Path(music).is_file() else 1
                if filters:
                    cmd += ["-filter_complex", filters[0]]
                cmd += ["-map", "0:v", "-map", amap, "-map", f"{sidx}:s", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-c:s", "mov_text",
                        "-metadata:s:s:0", "language=fre", "-movflags", "+faststart", str(final.resolve())]
                r = await asyncio.to_thread(subprocess.run, cmd, capture_output=True, text=True, errors="replace", cwd=str(work), creationflags=NO_WINDOW)
                if r.returncode != 0:
                    return {"error": "Finalisation impossible : " + r.stderr[-300:]}
            dur = await asyncio.to_thread(media_duration, ff, final)
            (final.with_suffix(".json")).write_text(json.dumps({"script": script, "format": fmt, "voice": [engine, voice], "images": [str(i) for i in images],
                                                                "duration": dur, "created": time.time()}, ensure_ascii=False), encoding="utf-8")
            self.job = {"status": "ok", "pct": 100, "label": "Terminé", "path": f"videos/{name}", "duration": round(dur, 1)}
            return {"ok": True, "path": f"videos/{name}", "duration": round(dur, 1), "note": subs_note}
        except Exception as e:  # noqa: BLE001
            self.job = {"status": "erreur", "label": str(e)[:200]}
            return {"error": f"Erreur : {e}"}
        finally:
            shutil.rmtree(work, ignore_errors=True)
            if self.job.get("status") == "run":
                self.job = {"status": "erreur", "label": "interrompu"}

    def list(self) -> list[dict]:
        if not self.out.exists():
            return []
        out = []
        for f in sorted(self.out.glob("*.mp4"), key=lambda x: -x.stat().st_mtime)[:40]:
            meta = {}
            try:
                meta = json.loads(f.with_suffix(".json").read_text(encoding="utf-8"))
            except (OSError, ValueError):
                pass
            out.append({"path": f"videos/{f.name}", "name": f.name, "size": f.stat().st_size, "created": f.stat().st_mtime,
                        "duration": meta.get("duration"), "format": meta.get("format")})
        return out
