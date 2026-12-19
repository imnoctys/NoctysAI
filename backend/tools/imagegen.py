"""
Génération d'images, gratuite :
- local  : Stable Diffusion sur TA carte graphique, si tu fais tourner Forge / AUTOMATIC1111 (API sur 127.0.0.1:7860,
           lancé avec --api) ou ComfyUI (127.0.0.1:8188, workflow texte → image simple). Privé, sans limite.
- pollinations : service en ligne gratuit (modèle FLUX), sans compte. Sans clé, une image environ toutes les 15 s.
Les images sont rangées dans workspace/images/ avec leur description (fichier .json à côté), pour la galerie.
"""
from __future__ import annotations

import json
import random
import re
import time
import urllib.parse
from pathlib import Path

import httpx

POLLI = "https://image.pollinations.ai/prompt/"
A1111 = "http://127.0.0.1:7860"
COMFY = "http://127.0.0.1:8188"

STYLES = {
    "": "",
    "photo": "photographie réaliste, lumière naturelle, très détaillée, 35 mm",
    "anime": "style anime, illustration manga, couleurs vives, traits nets",
    "aquarelle": "aquarelle, papier texturé, couleurs douces",
    "3d": "rendu 3D, style Pixar, éclairage doux, matériaux propres",
    "pixel": "pixel art 16 bits, palette limitée",
    "logo": "logo vectoriel minimaliste, fond uni, formes simples",
    "cinema": "plan de cinéma, éclairage dramatique, grain de film, format large",
    "fantasy": "art fantasy épique, peinture numérique, très détaillé",
    "croquis": "croquis au crayon, hachures, papier",
}


def _slug(s: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")
    return s[:40] or "image"


class ImageGen:
    def __init__(self, workspace: Path):
        self.dir = Path(workspace) / "images"
        self._last_polli = 0.0

    # ---------- moteurs disponibles ----------
    async def engines(self) -> list[dict]:
        out = []
        local = await self._detect_local()
        out.append({"id": "local", "name": "Sur ton PC (Stable Diffusion)", "ready": bool(local), "kind": local or "",
                    "desc": ("Forge / AUTOMATIC1111 détecté : images générées par ta carte graphique, privées, sans limite." if local == "a1111" else
                             "ComfyUI détecté : images générées par ta carte graphique, privées, sans limite." if local == "comfy" else
                             "Lance Forge ou AUTOMATIC1111 avec l'option --api (ou ComfyUI) : l'app le trouvera toute seule.")})
        out.append({"id": "pollinations", "name": "En ligne (FLUX, gratuit)", "ready": True,
                    "desc": "Gratuit et sans compte. Environ une image toutes les 15 secondes."})
        return out

    async def _detect_local(self) -> str:
        try:
            async with httpx.AsyncClient(timeout=1.5) as c:
                r = await c.get(A1111 + "/sdapi/v1/options")
                if r.status_code == 200:
                    return "a1111"
        except Exception:
            pass
        try:
            async with httpx.AsyncClient(timeout=1.5) as c:
                r = await c.get(COMFY + "/system_stats")
                if r.status_code == 200:
                    return "comfy"
        except Exception:
            pass
        return ""

    # ---------- génération ----------
    async def generate(self, prompt: str, width: int = 1024, height: int = 1024, style: str = "", seed: int | None = None,
                       engine: str = "auto", negative: str = "") -> dict:
        prompt = str(prompt or "").strip()[:1500]
        if not prompt:
            return {"error": "Décris l'image à créer."}
        width = max(256, min(2048, int(width or 1024)) // 8 * 8)
        height = max(256, min(2048, int(height or 1024)) // 8 * 8)
        seed = int(seed) if seed not in (None, "", -1) else random.randint(1, 2**31 - 1)
        full = prompt + (", " + STYLES[style] if STYLES.get(style) else "")
        if engine in ("auto", "local"):
            local = await self._detect_local()
            if local:
                try:
                    data = await (self._a1111 if local == "a1111" else self._comfy)(full, width, height, seed, negative)
                    return self._save(data, prompt, style, width, height, seed, "local")
                except Exception as e:
                    if engine == "local":
                        return {"error": f"Stable Diffusion local n'a pas répondu : {e}"}
            elif engine == "local":
                return {"error": "Aucun Stable Diffusion local trouvé (Forge / AUTOMATIC1111 avec --api sur le port 7860, ou ComfyUI sur 8188)."}
        try:
            data = await self._polli(full, width, height, seed)
        except Exception as e:
            return {"error": f"Le service d'images en ligne ne répond pas ({e}). Réessaie dans un instant."}
        return self._save(data, prompt, style, width, height, seed, "pollinations")

    async def _polli(self, prompt: str, w: int, h: int, seed: int) -> bytes:
        wait = 15 - (time.time() - self._last_polli)   # limite du palier gratuit
        if wait > 0:
            import asyncio
            await asyncio.sleep(wait)
        url = POLLI + urllib.parse.quote(prompt, safe="") + "?" + urllib.parse.urlencode(
            {"width": w, "height": h, "seed": seed, "model": "flux", "nologo": "true", "private": "true"})
        async with httpx.AsyncClient(timeout=180, follow_redirects=True, headers={"User-Agent": "NoctysAI"}) as c:
            r = await c.get(url)
        self._last_polli = time.time()
        if r.status_code == 429:
            raise RuntimeError("trop de demandes d'un coup, attends quelques secondes")
        r.raise_for_status()
        if not r.headers.get("content-type", "").startswith("image/"):
            raise RuntimeError("réponse inattendue")
        return r.content

    async def _a1111(self, prompt: str, w: int, h: int, seed: int, negative: str) -> bytes:
        import base64
        body = {"prompt": prompt, "negative_prompt": negative or "flou, déformé, texte illisible, filigrane", "width": w, "height": h,
                "seed": seed, "steps": 28, "cfg_scale": 6, "sampler_name": "DPM++ 2M"}
        async with httpx.AsyncClient(timeout=600) as c:
            r = await c.post(A1111 + "/sdapi/v1/txt2img", json=body)
        r.raise_for_status()
        return base64.b64decode(r.json()["images"][0].split(",", 1)[-1])

    async def _comfy(self, prompt: str, w: int, h: int, seed: int, negative: str) -> bytes:
        import asyncio
        async with httpx.AsyncClient(timeout=30) as c:
            ck = (await c.get(COMFY + "/object_info/CheckpointLoaderSimple")).json()
            names = ck["CheckpointLoaderSimple"]["input"]["required"]["ckpt_name"][0]
            if not names:
                raise RuntimeError("aucun modèle (checkpoint) installé dans ComfyUI")
            g = {"3": {"class_type": "KSampler", "inputs": {"seed": seed, "steps": 25, "cfg": 6, "sampler_name": "euler", "scheduler": "normal", "denoise": 1,
                                                             "model": ["4", 0], "positive": ["6", 0], "negative": ["7", 0], "latent_image": ["5", 0]}},
                 "4": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": names[0]}},
                 "5": {"class_type": "EmptyLatentImage", "inputs": {"width": w, "height": h, "batch_size": 1}},
                 "6": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["4", 1]}},
                 "7": {"class_type": "CLIPTextEncode", "inputs": {"text": negative or "blurry, deformed, watermark", "clip": ["4", 1]}},
                 "8": {"class_type": "VAEDecode", "inputs": {"samples": ["3", 0], "vae": ["4", 2]}},
                 "9": {"class_type": "SaveImage", "inputs": {"filename_prefix": "noctys", "images": ["8", 0]}}}
            pid = (await c.post(COMFY + "/prompt", json={"prompt": g})).json()["prompt_id"]
            for _ in range(600):
                await asyncio.sleep(1)
                h_ = (await c.get(f"{COMFY}/history/{pid}")).json()
                if pid in h_:
                    img = h_[pid]["outputs"]["9"]["images"][0]
                    r = await c.get(COMFY + "/view", params={"filename": img["filename"], "subfolder": img.get("subfolder", ""), "type": img.get("type", "output")})
                    return r.content
        raise RuntimeError("ComfyUI n'a pas fini à temps")

    def _save(self, data: bytes, prompt: str, style: str, w: int, h: int, seed: int, engine: str) -> dict:
        self.dir.mkdir(parents=True, exist_ok=True)
        ext = ".png" if data[:8] == b"\x89PNG\r\n\x1a\n" else ".jpg"
        name = time.strftime("%Y%m%d-%H%M%S") + "-" + _slug(prompt) + ext
        (self.dir / name).write_bytes(data)
        meta = {"file": name, "prompt": prompt, "style": style, "width": w, "height": h, "seed": seed, "engine": engine, "ts": time.time()}
        (self.dir / (name + ".json")).write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
        return dict(meta, path=f"images/{name}")

    def save_upload(self, data: bytes, name: str = "", note: str = "", engine: str = "import", source: str = "") -> dict:
        """Une photo importée (png, jpg, webp…) ou une image retouchée dans l'éditeur, rangée dans la galerie."""
        if not data or len(data) > 40_000_000:
            return {"error": "Image vide ou trop lourde (40 Mo max)."}
        kind = ("png" if data[:8] == b"\x89PNG\r\n\x1a\n" else "jpg" if data[:3] == b"\xff\xd8\xff" else
                "webp" if data[8:12] == b"WEBP" else "gif" if data[:4] == b"GIF8" else "bmp" if data[:2] == b"BM" else "")
        if not kind:
            return {"error": "Format non reconnu : PNG, JPG, WebP, GIF ou BMP."}
        w = h = 0
        try:
            from PIL import Image
            import io as _io
            with Image.open(_io.BytesIO(data)) as im:
                w, h = im.size
        except Exception:
            pass
        self.dir.mkdir(parents=True, exist_ok=True)
        base = _slug(Path(name).stem if name else note or "photo")
        fname = time.strftime("%Y%m%d-%H%M%S") + "-" + base + "." + kind
        (self.dir / fname).write_bytes(data)
        meta = {"file": fname, "prompt": note or (Path(name).name if name else "Photo importée"), "style": "", "width": w, "height": h,
                "seed": 0, "engine": engine, "source": source, "ts": time.time()}
        (self.dir / (fname + ".json")).write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
        return dict(meta, path=f"images/{fname}")

    async def transform(self, file: str, prompt: str, strength: float = 0.55, style: str = "") -> dict:
        """Transformer une image avec l'IA (img2img) : seulement avec Stable Diffusion sur ce PC (Forge / AUTOMATIC1111)."""
        import base64
        src = self.dir / Path(file).name
        if not src.exists():
            return {"error": "Image introuvable."}
        if await self._detect_local() != "a1111":
            return {"error": "Transformer une photo demande Forge ou AUTOMATIC1111 lancé avec --api sur ce PC (gratuit). L'éditeur, lui, marche toujours."}
        w = h = 1024
        try:
            from PIL import Image
            with Image.open(src) as im:
                w, h = im.size
            r = min(1.0, 1280 / max(w, h)); w, h = int(w * r) // 8 * 8, int(h * r) // 8 * 8
        except Exception:
            pass
        full = (prompt or "même image, plus détaillée") + (", " + STYLES[style] if STYLES.get(style) else "")
        body = {"init_images": [base64.b64encode(src.read_bytes()).decode()], "prompt": full, "denoising_strength": max(0.05, min(0.95, float(strength))),
                "width": w, "height": h, "steps": 28, "cfg_scale": 6, "sampler_name": "DPM++ 2M", "seed": random.randint(1, 2**31 - 1)}
        try:
            async with httpx.AsyncClient(timeout=600) as c:
                r = await c.post(A1111 + "/sdapi/v1/img2img", json=body)
            r.raise_for_status()
            data = base64.b64decode(r.json()["images"][0].split(",", 1)[-1])
        except Exception as e:
            return {"error": f"Stable Diffusion n'a pas répondu : {e}"}
        return self._save(data, full, style, w, h, body["seed"], "local")

    def gallery(self, limit: int = 120) -> list[dict]:
        if not self.dir.exists():
            return []
        out = []
        for p in sorted(self.dir.glob("*.json"), key=lambda x: x.stat().st_mtime, reverse=True)[:limit]:
            try:
                m = json.loads(p.read_text(encoding="utf-8"))
            except Exception:
                continue
            if (self.dir / m.get("file", "")).exists():
                out.append(dict(m, path=f"images/{m['file']}"))
        return out

    def delete(self, file: str) -> bool:
        f = self.dir / Path(file).name
        ok = f.exists()
        for p in (f, self.dir / (f.name + ".json")):
            if p.exists():
                p.unlink()
        return ok
