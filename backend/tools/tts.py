"""
Voix IA réalistes pour NoctysAI. Plusieurs moteurs, tous utilisables gratuitement et testables dans le Studio voix :

- edge       : voix neuronales de Microsoft Edge (Denise, Henri, Vivienne, Rémy…), 400+ voix, 100 % gratuites,
               en ligne, sans compte. Donne le moment exact de chaque mot → lèvres de l'avatar parfaitement synchronisées.
- piper      : voix neuronales qui tournent SUR CE PC (hors ligne, gratuites, open source). Chaque voix se télécharge
               une fois (20 à 110 Mo). Réglages : vitesse, expressivité, variation, locuteur (voix multi-locuteurs).
- elevenlabs : les voix d'ElevenLabs avec un compte gratuit (10 000 caractères par mois, usage personnel).
               Stabilité, similarité, style, vitesse ; quota restant affiché.
- gemini     : voix de Google Gemini (30 voix, très expressives) avec une clé Google AI Studio ; on peut dire
               « comment » parler (joyeux, chuchoté, comme un conteur…).
- fish       : Fish Audio, bibliothèque de milliers de voix de la communauté + clonage de SA voix.
- cartesia   : Cartesia Sonic, voix ultra-réalistes à très faible latence, émotions (joyeuse, calme, triste…).
- inworld    : Inworld TTS, voix expressives multilingues, avec le moment exact de chaque mot (lèvres synchronisées).
- kokoro     : Kokoro (82 M paramètres), voix neuronales open source qui tournent SUR CE PC, sans Internet.

Les clés sont chiffrées avec la session Windows et ne sont jamais montrées à l'IA.
Les moteurs se téléchargent à la demande (pip) : rien n'est installé tant qu'on ne clique pas.
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import io
import json
import re
import subprocess
import sys
import threading
import time
import wave
from pathlib import Path

import httpx

try:
    from .accounts import seal, unseal
except Exception:   # tests
    def seal(x): return x
    def unseal(x): return x

PIPER_HF = "https://huggingface.co/rhasspy/piper-voices/resolve/main/"
PIPER_SAMPLES = "https://rhasspy.github.io/piper-samples/samples/"
ELEVEN = "https://api.elevenlabs.io/v1"
FISH = "https://api.fish.audio"
FISH_CDN = "https://public-platform.r2.fish.audio/"


def _fish_url(p: str) -> str:
    p = str(p or "")
    return p if not p or p.startswith("http") else FISH_CDN + p.lstrip("/")
GEMINI = "https://generativelanguage.googleapis.com/v1beta/models/"
CARTESIA = "https://api.cartesia.ai"
CARTESIA_VERSIONS = ["2026-08-14", "2025-04-16", "2024-11-13"]   # la plus récente d'abord ; repli si le service la refuse
CARTESIA_MODELS = [("sonic-3.6", "Sonic 3.6 : la plus naturelle"), ("sonic-3.5", "Sonic 3.5"), ("sonic-3", "Sonic 3 : stable")]
CARTESIA_EMOTIONS = ["neutral", "calm", "happy", "sad", "angry", "excited", "content", "curious"]
INWORLD = "https://api.inworld.ai/tts/v1"
INWORLD_MODELS = [("inworld-tts-2", "TTS 2 : la plus expressive"), ("inworld-tts-1.5-max", "TTS 1.5 Max"), ("inworld-tts-1.5-mini", "TTS 1.5 Mini : rapide")]
KOKORO_REL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/"
KOKORO_FILES = [("kokoro-v1.0.onnx", 310_000_000), ("voices-v1.0.bin", 27_000_000)]
# Voix de Kokoro v1.0 (d'après VOICES.md du modèle) : id, nom, langue, genre
KOKORO_VOICES = [
    ("ff_siwis", "Siwis", "fr-fr", "f"),
    ("af_heart", "Heart", "en-us", "f"), ("af_bella", "Bella", "en-us", "f"), ("af_nicole", "Nicole", "en-us", "f"),
    ("af_sarah", "Sarah", "en-us", "f"), ("af_sky", "Sky", "en-us", "f"), ("af_nova", "Nova", "en-us", "f"),
    ("am_michael", "Michael", "en-us", "m"), ("am_fenrir", "Fenrir", "en-us", "m"), ("am_puck", "Puck", "en-us", "m"),
    ("bf_emma", "Emma", "en-gb", "f"), ("bf_isabella", "Isabella", "en-gb", "f"), ("bm_george", "George", "en-gb", "m"),
    ("bm_fable", "Fable", "en-gb", "m"), ("ef_dora", "Dora", "es", "f"), ("em_alex", "Alex", "es", "m"),
    ("if_sara", "Sara", "it", "f"), ("im_nicola", "Nicola", "it", "m"), ("pf_dora", "Dora (pt)", "pt-br", "f"),
    ("jf_alpha", "Alpha", "ja", "f"), ("zf_xiaobei", "Xiaobei", "cmn", "f"), ("hf_alpha", "Alpha (hi)", "hi", "f"),
]
GEMINI_MODELS = ["gemini-2.5-flash-preview-tts", "gemini-2.5-pro-preview-tts"]
GEMINI_VOICES = [  # nom, caractère (d'après la documentation Google)
    ("Zephyr", "Lumineuse", "f"), ("Puck", "Enjouée", "m"), ("Charon", "Informative", "m"), ("Kore", "Ferme", "f"),
    ("Fenrir", "Vive", "m"), ("Leda", "Jeune", "f"), ("Orus", "Ferme", "m"), ("Aoede", "Légère", "f"),
    ("Callirrhoe", "Décontractée", "f"), ("Autonoe", "Lumineuse", "f"), ("Enceladus", "Soufflée", "m"),
    ("Iapetus", "Claire", "m"), ("Umbriel", "Décontractée", "m"), ("Algieba", "Douce", "m"), ("Despina", "Douce", "f"),
    ("Erinome", "Claire", "f"), ("Algenib", "Rocailleuse", "m"), ("Rasalgethi", "Informative", "m"),
    ("Laomedeia", "Enjouée", "f"), ("Achernar", "Douce", "f"), ("Alnilam", "Ferme", "m"), ("Schedar", "Posée", "m"),
    ("Gacrux", "Mûre", "f"), ("Pulcherrima", "Directe", "f"), ("Achird", "Amicale", "m"), ("Zubenelgenubi", "Détendue", "m"),
    ("Vindemiatrix", "Douce", "f"), ("Sadachbia", "Vive", "m"), ("Sadaltager", "Savante", "m"), ("Sulafat", "Chaleureuse", "f"),
]
ELEVEN_MODELS = [("eleven_flash_v2_5", "Flash v2.5 : rapide, moitié moins de crédits"),
                 ("eleven_multilingual_v2", "Multilingual v2 : la plus naturelle"),
                 ("eleven_v3", "v3 : la plus expressive (émotions entre crochets)")]

ENGINES = [
    {"id": "edge", "name": "Voix neuronales Edge", "where": "En ligne, sans compte", "price": "Gratuit",
     "desc": "400+ voix très naturelles (Denise, Henri, Vivienne, Rémy…), en français de France, de Belgique, de Suisse et du Canada. Les lèvres de l'avatar suivent chaque mot.",
     "pip": "edge-tts"},
    {"id": "piper", "name": "Piper (hors ligne)", "where": "Sur ce PC, sans Internet", "price": "Gratuit, open source",
     "desc": "Voix neuronales qui tournent sur ton PC : rien ne sort de chez toi. Chaque voix se télécharge une fois.",
     "pip": "piper-tts"},
    {"id": "elevenlabs", "name": "ElevenLabs", "where": "En ligne, compte gratuit", "price": "10 000 caractères / mois gratuits",
     "desc": "Les voix les plus réalistes du marché. Le compte gratuit suffit pour les réponses courtes ; usage personnel seulement.",
     "pip": None, "key": True, "key_url": "https://elevenlabs.io/app/settings/api-keys"},
    {"id": "fish", "name": "Fish Audio", "where": "En ligne, clé API", "price": "Compte gratuit, l'API consomme des crédits",
     "desc": "Une bibliothèque de milliers de voix créées par la communauté (personnages, narrateurs, voix douces ou d'anime), avec photo et extrait audio. "
             "Et ta propre voix : clone une voix à partir de 10 à 30 secondes d'audio.",
     "pip": None, "key": True, "key_url": "https://fish.audio/app/api-keys/", "library": True, "clone": True},
    {"id": "gemini", "name": "Google Gemini", "where": "En ligne, clé gratuite", "price": "Palier gratuit Google AI Studio",
     "desc": "30 voix très expressives, multilingues. Tu peux lui dire comment parler : joyeuse, chuchotée, comme un conteur…",
     "pip": None, "key": True, "key_url": "https://aistudio.google.com/apikey"},
    {"id": "cartesia", "name": "Cartesia Sonic", "where": "En ligne, clé API", "price": "Compte gratuit avec crédits",
     "desc": "Voix ultra-réalistes qui répondent presque instantanément, avec une vraie émotion (calme, joyeuse, triste, en colère…). "
             "Une grande bibliothèque de voix, dont des voix françaises.",
     "pip": None, "key": True, "key_url": "https://play.cartesia.ai/keys", "library": True},
    {"id": "inworld", "name": "Inworld", "where": "En ligne, clé API", "price": "Crédits gratuits, puis à l'usage (peu cher)",
     "desc": "Voix expressives pensées pour les personnages, en français et 15 langues. Donne le moment exact de chaque mot : "
             "les lèvres de l'avatar suivent parfaitement.",
     "pip": None, "key": True, "key_url": "https://platform.inworld.ai/", "library": True},
    {"id": "kokoro", "name": "Kokoro (hors ligne)", "where": "Sur ce PC, sans Internet", "price": "Gratuit, open source",
     "desc": "Un petit modèle neuronal (82 M) très naturel qui tourne sur ton PC, même sans carte graphique. "
             "Une voix française (Siwis) et des dizaines d'autres langues. Téléchargement unique de 340 Mo.",
     "pip": "kokoro-onnx"},
]


def _wav(pcm: bytes, rate: int = 24000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); w.writeframes(pcm)
    return buf.getvalue()


def _pct(x: float) -> str:
    v = int(round((float(x) - 1) * 100))
    return f"{'+' if v >= 0 else ''}{v}%"


class TTS:
    def __init__(self, data_dir: Path, api_models=None):
        self.dir = Path(data_dir)
        self.keys_path = self.dir / "memory" / "tts_keys.json"
        self.piper_dir = self.dir / "voices" / "piper"
        self.cache = self.dir / "cache" / "tts"
        self.api_models = api_models
        self._piper_loaded: dict[str, object] = {}
        self._edge_voices: list | None = None
        self._piper_index: dict | None = None
        self._installing: dict[str, str] = {}
        self._lock = threading.Lock()

    # ---------------- clés ----------------
    def _keys(self) -> dict:
        try:
            return json.loads(self.keys_path.read_text(encoding="utf-8"))
        except Exception:
            return {}

    def key(self, engine: str) -> str:
        v = self._keys().get(engine, "")
        try:
            k = unseal(v) if v else ""
        except Exception:
            k = ""
        if not k and engine == "gemini" and self.api_models is not None:
            try:
                k = self.api_models._key("gemini")   # la clé Gemini déjà donnée pour les modèles API
            except Exception:
                k = ""
        return k

    def set_key(self, engine: str, key: str):
        d = self._keys()
        if key:
            d[engine] = seal(key.strip())
        else:
            d.pop(engine, None)
        self.keys_path.parent.mkdir(parents=True, exist_ok=True)
        self.keys_path.write_text(json.dumps(d), encoding="utf-8")

    # ---------------- état des moteurs ----------------
    @staticmethod
    def _has(module: str) -> bool:
        import importlib.util
        try:
            return importlib.util.find_spec(module) is not None
        except Exception:
            return False

    def engines(self) -> list[dict]:
        out = []
        for e in ENGINES:
            d = dict(e)
            if e["id"] == "edge":
                d["ready"] = self._has("edge_tts")
            elif e["id"] == "piper":
                d["ready"] = self._has("piper")
                d["downloaded"] = len(self.piper_installed())
            elif e["id"] == "kokoro":
                d["ready"] = self._has("kokoro_onnx") and self.kokoro_files_ok()
                d["model_ready"] = self.kokoro_files_ok()
            elif e.get("key"):
                d["ready"] = bool(self.key(e["id"]))
                d["has_key"] = d["ready"]
            else:
                d["ready"] = True
            d["installing"] = self._installing.get(e["id"], "")
            out.append(d)
        return out

    async def ensure_edge(self) -> dict:
        """Installe la voix neuronale si elle manque (une seule fois, même si plusieurs phrases la demandent)."""
        if not hasattr(self, "_edge_lock"):
            self._edge_lock = asyncio.Lock()
        async with self._edge_lock:
            return {"ok": True} if self._has("edge_tts") else await asyncio.to_thread(self.install, "edge")

    def install(self, engine: str) -> dict:
        pkg = next((e["pip"] for e in ENGINES if e["id"] == engine), None)
        if not pkg:
            return {"ok": True, "msg": "Rien à installer."}
        self._installing[engine] = "en cours"
        try:
            from pathlib import Path as _P
            from tools.py_components import fast_install
            lines = []
            code, _ = fast_install(_P(sys.executable), ["--upgrade", *str(pkg).split()], lines.append)
            ok = code == 0
            import importlib
            importlib.invalidate_caches()
            tail = lines[-4:]
            if ok and engine == "kokoro":
                err = self.kokoro_download()
                if err:
                    return {"ok": False, "msg": err}
            return {"ok": ok, "msg": "Installé." if ok else "L'installation a échoué : " + " ".join(tail)[-400:]}
        except Exception as e:
            return {"ok": False, "msg": f"L'installation a échoué : {e}"}
        finally:
            self._installing.pop(engine, None)

    # ---------------- catalogues de voix ----------------
    async def voices(self, engine: str, q: str = "", scope: str = "", page: int = 1) -> list[dict]:
        if engine == "fish":
            return await self._fish_list(q, scope, page)
        if engine == "elevenlabs" and scope == "library":
            return await self._eleven_library(q, page)
        if engine == "edge":
            await self.ensure_edge()
            return await self._edge_list()
        if engine == "piper":
            return await self._piper_list()
        if engine == "elevenlabs":
            return await self._eleven_list()
        if engine == "gemini":
            return [{"id": n, "name": n, "lang": "multi", "gender": g, "tags": [style], "desc": f"Voix {style.lower()}"}
                    for n, style, g in GEMINI_VOICES]
        if engine == "cartesia":
            return await self._cartesia_list(q, scope)
        if engine == "inworld":
            return await self._inworld_list(q)
        if engine == "kokoro":
            return [{"id": i, "name": n, "lang": lg, "gender": g, "tags": ["hors ligne"] + (["français"] if lg.startswith("fr") else []),
                     "desc": "Voix Kokoro, calculée sur ton PC"} for i, n, lg, g in KOKORO_VOICES]
        return []

    async def _edge_list(self) -> list[dict]:
        if self._edge_voices is None:
            import edge_tts
            raw = await edge_tts.list_voices()
            from tools.langue_voix import VOICES      # voix qui parlent mais que Microsoft ne liste plus toujours (dont celle par défaut)
            known = {v.get("ShortName") for v in raw}
            self._edge_voices = [{"ShortName": n, "Locale": n[:5], "Gender": g} for pair in VOICES.values() for n, g in zip(pair, ("Female", "Male"))
                                 if n not in known] + raw
        out = []
        for v in self._edge_voices:
            loc = v.get("Locale", "")
            tag = v.get("VoiceTag") or {}
            short = v.get("ShortName", "")
            nice = re.sub(r"^[a-z]{2}-[A-Z]{2}-", "", short).replace("Neural", "").replace("Multilingual", " multilingue")
            out.append({"id": short, "name": nice.strip(), "lang": loc, "gender": "f" if v.get("Gender") == "Female" else "m",
                        "tags": (tag.get("VoicePersonalities") or [])[:3] + (["multilingue"] if "Multilingual" in short else []),
                        "desc": v.get("FriendlyName", "")})
        return out

    async def _piper_index_load(self) -> dict:
        if self._piper_index is None:
            cache = self.piper_dir / "voices.json"
            try:
                async with httpx.AsyncClient(timeout=20, follow_redirects=True) as c:
                    r = await c.get(PIPER_HF + "voices.json")
                    r.raise_for_status()
                    self._piper_index = r.json()
                    cache.parent.mkdir(parents=True, exist_ok=True)
                    cache.write_text(r.text, encoding="utf-8")
            except Exception:
                self._piper_index = json.loads(cache.read_text(encoding="utf-8")) if cache.exists() else {}
        return self._piper_index

    def piper_installed(self) -> list[str]:
        if not self.piper_dir.exists():
            return []
        return sorted(p.stem for p in self.piper_dir.glob("*.onnx") if (p.with_suffix(".onnx.json")).exists())

    async def _piper_list(self) -> list[dict]:
        idx = await self._piper_index_load()
        have = set(self.piper_installed())
        out = []
        for key, v in idx.items():
            lang = (v.get("language") or {})
            files = v.get("files") or {}
            onnx = next((f for f in files if f.endswith(".onnx")), "")
            size = (files.get(onnx) or {}).get("size_bytes", 0)
            spk = v.get("num_speakers", 1) or 1
            sample = PIPER_SAMPLES + onnx.rsplit("/", 1)[0] + "/speaker_0.mp3" if onnx else ""
            out.append({"id": key, "name": f"{(v.get('name') or key).replace('_', ' ').title()}",
                        "lang": (lang.get("code") or "").replace("_", "-"), "quality": v.get("quality", ""),
                        "speakers": spk, "speaker_names": list((v.get("speaker_id_map") or {}).keys())[:200],
                        "size_mb": round(size / 1e6), "downloaded": key in have, "sample": sample, "tags": [v.get("quality", "")]})
        for k in have - {o["id"] for o in out}:
            out.append({"id": k, "name": k, "lang": k.split("-")[0].replace("_", "-"), "downloaded": True, "speakers": 1, "tags": []})
        return out

    async def piper_download(self, key: str, progress=None) -> dict:
        idx = await self._piper_index_load()
        v = idx.get(key)
        if not v:
            return {"ok": False, "msg": "Voix inconnue."}
        self.piper_dir.mkdir(parents=True, exist_ok=True)
        try:
            async with httpx.AsyncClient(timeout=None, follow_redirects=True) as c:
                for f in v.get("files", {}):
                    if not (f.endswith(".onnx") or f.endswith(".onnx.json")):
                        continue
                    dest = self.piper_dir / Path(f).name
                    tmp = dest.with_suffix(dest.suffix + ".part")
                    async with c.stream("GET", PIPER_HF + f) as r:
                        r.raise_for_status()
                        with open(tmp, "wb") as out:
                            async for chunk in r.aiter_bytes(1 << 16):
                                out.write(chunk)
                    tmp.replace(dest)
        except Exception as e:
            return {"ok": False, "msg": f"Téléchargement impossible : {e}"}
        return {"ok": True, "msg": "Voix téléchargée."}

    def piper_delete(self, key: str) -> bool:
        ok = False
        for p in (self.piper_dir / f"{key}.onnx", self.piper_dir / f"{key}.onnx.json"):
            if p.exists():
                p.unlink(); ok = True
        self._piper_loaded.pop(key, None)
        return ok

    async def _eleven_list(self) -> list[dict]:
        k = self.key("elevenlabs")
        if not k:
            return []
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.get(f"{ELEVEN}/voices", headers={"xi-api-key": k})
            r.raise_for_status()
            vs = r.json().get("voices", [])
        out = []
        for v in vs:
            lb = v.get("labels") or {}
            out.append({"id": v.get("voice_id"), "name": v.get("name", ""), "lang": lb.get("language", "multi") or "multi",
                        "gender": "f" if lb.get("gender") == "female" else "m",
                        "tags": [x for x in (lb.get("accent"), lb.get("description") or lb.get("descriptive"), lb.get("use_case") or lb.get("use case"), v.get("category")) if x][:4],
                        "sample": v.get("preview_url", "")})
        return out

    # ---------------- Fish Audio : bibliothèque de la communauté + clonage ----------------
    async def _fish_list(self, q: str = "", scope: str = "", page: int = 1) -> list[dict]:
        k = self.key("fish")
        if not k:
            return []
        params = {"page_size": 40, "page_number": max(1, int(page or 1)), "sort_by": "score"}
        if scope == "mine":
            params["self"] = "true"
        else:
            if q:
                params["title"] = q
            else:
                params["language"] = "fr"
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.get(f"{FISH}/model", params=params, headers={"Authorization": f"Bearer {k}"})
            if r.status_code in (401, 403):
                raise RuntimeError("clé Fish Audio refusée")
            r.raise_for_status()
            items = r.json().get("items", [])
        out = []
        for m in items:
            if m.get("type") not in (None, "tts"):
                continue
            smp = next((x.get("audio") for x in (m.get("samples") or []) if x.get("audio")), "")
            langs = m.get("languages") or []
            au = m.get("author") or {}
            out.append({"id": m.get("_id"), "name": m.get("title", "Voix"), "lang": (langs[0] if langs else "multi"), "gender": "",
                        "tags": (m.get("tags") or [])[:4], "desc": (m.get("description") or "")[:160], "sample": _fish_url(smp),
                        "cover": _fish_url(m.get("cover_image")), "author": au.get("nickname", ""), "likes": m.get("like_count", 0),
                        "uses": m.get("task_count", 0), "mine": scope == "mine", "state": m.get("state", "")})
        return out

    async def fish_clone(self, audio: bytes, title: str, filename: str = "voix.webm", text: str = "") -> dict:
        k = self.key("fish")
        if not k:
            return {"error": "Ajoute ta clé Fish Audio pour cloner une voix."}
        if len(audio) < 20_000:
            return {"error": "Enregistrement trop court : il faut au moins 10 secondes de voix claire."}
        files = [("voices", (filename, audio, "application/octet-stream"))]
        data = {"type": "tts", "train_mode": "fast", "title": (title or "Ma voix")[:60], "visibility": "private", "enhance_audio_quality": "true"}
        if text:
            data["texts"] = text[:2000]
        async with httpx.AsyncClient(timeout=120) as c:
            r = await c.post(f"{FISH}/model", data=data, files=files, headers={"Authorization": f"Bearer {k}"})
        if r.status_code >= 400:
            try:
                msg = r.json().get("message") or r.text[:200]
            except Exception:
                msg = r.text[:200]
            return {"error": f"Fish Audio : {msg}"}
        m = r.json()
        return {"id": m.get("_id"), "name": m.get("title"), "state": m.get("state", "")}

    async def _fish(self, text: str, voice: str, o: dict) -> dict:
        k = self.key("fish")
        if not k:
            return {"error": "Ajoute ta clé Fish Audio pour utiliser ces voix."}
        if not voice:
            return {"error": "Choisis une voix Fish Audio."}
        body = {"text": text, "reference_id": voice, "format": "mp3", "latency": "balanced",
                "prosody": {"speed": max(0.5, min(2.0, float(o.get("rate", 1)))), "volume": 0},
                "temperature": float(o.get("temperature", 0.7)), "top_p": 0.7}
        headers = {"Authorization": f"Bearer {k}", "Content-Type": "application/json"}
        if o.get("model"):
            headers["model"] = str(o["model"])
        async with httpx.AsyncClient(timeout=90) as c:
            r = await c.post(f"{FISH}/v1/tts", json=body, headers=headers)
        if r.status_code >= 400:
            try:
                msg = r.json().get("message") or ""
            except Exception:
                msg = r.text[:200]
            return {"error": f"Fish Audio : {msg or r.status_code}", "quota": r.status_code == 402}
        return {"audio": base64.b64encode(r.content).decode(), "mime": "audio/mpeg", "words": []}

    # ---------------- ElevenLabs : bibliothèque publique de voix ----------------
    async def _eleven_library(self, q: str = "", page: int = 1) -> list[dict]:
        k = self.key("elevenlabs")
        if not k:
            return []
        params = {"page_size": 40, "page": max(0, int(page or 1) - 1)}
        if q:
            params["search"] = q
        else:
            params["language"] = "fr"
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.get(f"{ELEVEN}/shared-voices", params=params, headers={"xi-api-key": k})
            r.raise_for_status()
            vs = r.json().get("voices", [])
        return [{"id": v.get("voice_id"), "owner": v.get("public_owner_id"), "name": v.get("name", ""), "lang": v.get("language") or "multi",
                 "gender": "f" if v.get("gender") == "female" else "m" if v.get("gender") == "male" else "",
                 "tags": [x for x in (v.get("accent"), v.get("age"), v.get("use_case"), v.get("descriptive")) if x][:4],
                 "desc": (v.get("description") or "")[:160], "sample": v.get("preview_url", ""), "library": True,
                 "uses": v.get("cloned_by_count", 0)} for v in vs]

    async def eleven_add(self, owner: str, voice_id: str, name: str) -> dict:
        k = self.key("elevenlabs")
        if not k:
            return {"error": "Ajoute ta clé ElevenLabs."}
        async with httpx.AsyncClient(timeout=30) as c:
            r = await c.post(f"{ELEVEN}/voices/add/{owner}/{voice_id}", json={"new_name": (name or "Voix")[:60]}, headers={"xi-api-key": k})
        if r.status_code >= 400:
            try:
                d = r.json().get("detail"); msg = d.get("message") if isinstance(d, dict) else str(d)
            except Exception:
                msg = r.text[:200]
            return {"error": f"ElevenLabs : {msg}"}
        return {"id": r.json().get("voice_id", voice_id)}

    async def quota(self, engine: str) -> dict:
        if engine != "elevenlabs" or not self.key("elevenlabs"):
            return {}
        try:
            async with httpx.AsyncClient(timeout=15) as c:
                r = await c.get(f"{ELEVEN}/user/subscription", headers={"xi-api-key": self.key("elevenlabs")})
                r.raise_for_status()
                j = r.json()
            return {"used": j.get("character_count", 0), "limit": j.get("character_limit", 0), "tier": j.get("tier", ""),
                    "reset": j.get("next_character_count_reset_unix")}
        except Exception as e:
            return {"error": str(e)[:200]}

    async def test_key(self, engine: str, key: str) -> str:
        try:
            async with httpx.AsyncClient(timeout=15) as c:
                if engine == "elevenlabs":
                    r = await c.get(f"{ELEVEN}/voices", headers={"xi-api-key": key})
                elif engine == "fish":
                    r = await c.get(f"{FISH}/model", params={"self": "true", "page_size": 1}, headers={"Authorization": f"Bearer {key}"})
                elif engine == "cartesia":
                    r = await self._cartesia_get(c, "/voices", {"limit": 1}, key)
                elif engine == "inworld":
                    r = await c.get(f"{INWORLD}/voices", params={"filter": "language=fr"}, headers=self._inworld_headers(key))
                else:
                    r = await c.get(f"{GEMINI.rstrip('/')}?key={key}")
            if r.status_code in (401, 403):
                return "Clé refusée par le service : vérifie que tu l'as copiée en entier."
            if r.status_code >= 400:
                return f"Le service répond {r.status_code}."
        except Exception as e:
            return f"Impossible de joindre le service : {e}"
        return ""

    # ---------------- synthèse ----------------
    def _cache_get(self, key: str):
        p = self.cache / f"{key}.json"
        if p.exists():
            try:
                return json.loads(p.read_text(encoding="utf-8"))
            except Exception:
                return None
        return None

    def _cache_put(self, key: str, res: dict):
        try:
            self.cache.mkdir(parents=True, exist_ok=True)
            (self.cache / f"{key}.json").write_text(json.dumps(res), encoding="utf-8")
            files = sorted(self.cache.glob("*.json"), key=lambda p: p.stat().st_mtime)
            for p in files[:-400]:
                p.unlink(missing_ok=True)
        except Exception:
            pass

    async def speak(self, engine: str, text: str, voice: str = "", opts: dict | None = None) -> dict:
        """Renvoie {audio: base64, mime, words: [{t, d, w}] } ; t et d en secondes."""
        opts = opts or {}
        text = str(text or "").strip()[:2500]
        if not text:
            return {"error": "Rien à dire."}
        ctx = str(opts.pop("ctx", "") or "") if "ctx" in (opts := dict(opts)) else ""
        if engine == "edge" and ctx and opts.get("auto_lang", True):      # langue du message entier : « Sure! » reste en anglais
            from tools.langue_voix import detect
            opts["lang"] = detect(ctx, (voice or "fr").split("-")[0].lower())
        ck = hashlib.sha1(json.dumps([engine, voice, text, opts], sort_keys=True, ensure_ascii=False).encode()).hexdigest()
        hit = self._cache_get(ck)
        if hit:
            return hit
        if engine == "edge":
            res = await self._edge(text, voice or "fr-FR-VivienneMultilingualNeural", opts)
        elif engine == "piper":
            res = await asyncio.get_running_loop().run_in_executor(None, self._piper, text, voice, opts)
        elif engine == "elevenlabs":
            res = await self._eleven(text, voice, opts)
        elif engine == "gemini":
            res = await self._gemini(text, voice or "Kore", opts)
        elif engine == "fish":
            res = await self._fish(text, voice, opts)
        elif engine == "cartesia":
            res = await self._cartesia(text, voice, opts)
        elif engine == "inworld":
            res = await self._inworld(text, voice, opts)
        elif engine == "kokoro":
            res = await asyncio.get_running_loop().run_in_executor(None, self._kokoro, text, voice or "ff_siwis", opts)
        else:
            return {"error": "Moteur inconnu."}
        if res.get("audio"):
            self._cache_put(ck, res)
        return res

    async def _edge(self, text: str, voice: str, o: dict) -> dict:
        try:
            import edge_tts
        except ImportError:      # première phrase : le petit module (3 Mo) s'installe tout seul
            r = await self.ensure_edge()
            if not r.get("ok"):
                return {"error": "La voix neuronale n'a pas pu s'installer : " + r.get("msg", "")}
            import edge_tts
        if o.get("auto_lang", True):
            from tools.langue_voix import voice_for
            wanted, voice = voice, voice_for(text, voice, o.get("lang", ""))
        kw = dict(rate=_pct(o.get("rate", 1)), volume=_pct(o.get("volume", 1)),
                  pitch=f"{'+' if int(o.get('pitch_hz', 0)) >= 0 else ''}{int(o.get('pitch_hz', 0))}Hz")
        try:
            comm = edge_tts.Communicate(text, voice, boundary="WordBoundary", **kw)
        except TypeError:
            comm = edge_tts.Communicate(text, voice, **kw)
        audio = bytearray()
        words = []
        try:
            async for ch in comm.stream():
                if ch.get("type") == "audio":
                    audio += ch["data"]
                elif ch.get("type") == "WordBoundary":
                    words.append({"t": ch["offset"] / 1e7, "d": ch["duration"] / 1e7, "w": ch.get("text", "")})
        except Exception as e:
            if o.get("auto_lang", True) and voice != wanted and "NoAudio" in type(e).__name__:      # cette voix a été retirée : la tienne prend le relais
                return await self._edge(text, wanted, {**o, "auto_lang": False})
            return {"error": f"Voix Edge indisponible : {e}"}
        if not audio and o.get("auto_lang", True) and voice != wanted:
            return await self._edge(text, wanted, {**o, "auto_lang": False})
        if not audio:
            return {"error": "Edge n'a renvoyé aucun son (connexion Internet ?)."}
        return {"audio": base64.b64encode(bytes(audio)).decode(), "mime": "audio/mpeg", "words": words}

    def _piper(self, text: str, voice: str, o: dict) -> dict:
        try:
            from piper import PiperVoice
        except ImportError:
            return {"error": "Piper n'est pas installé : clique sur « Installer »."}
        if not voice:
            have = self.piper_installed()
            voice = next((v for v in have if v.startswith("fr_")), have[0] if have else "")
        path = self.piper_dir / f"{voice}.onnx"
        if not path.exists():
            return {"error": "Télécharge d'abord cette voix (bouton « Télécharger »)."}
        with self._lock:
            pv = self._piper_loaded.get(voice)
            if pv is None:
                try:
                    pv = PiperVoice.load(str(path), use_cuda=bool(o.get("cuda")))
                except TypeError:
                    pv = PiperVoice.load(str(path))
                self._piper_loaded = {voice: pv}   # une voix à la fois en mémoire
        length = 1 / max(0.3, float(o.get("rate", 1)))
        spk = o.get("speaker")
        buf = io.BytesIO()
        try:
            with wave.open(buf, "wb") as wf:
                try:   # piper-tts ≥ 1.3
                    from piper import SynthesisConfig
                    cfg = SynthesisConfig(speaker_id=int(spk) if spk not in (None, "") else None, length_scale=length,
                                          noise_scale=float(o.get("expressive", 0.667)), noise_w_scale=float(o.get("variation", 0.8)),
                                          volume=float(o.get("volume", 1)))
                    pv.synthesize_wav(text, wf, syn_config=cfg)
                except ImportError:   # anciennes versions
                    pv.synthesize(text, wf, speaker_id=int(spk) if spk not in (None, "") else None, length_scale=length,
                                  noise_scale=float(o.get("expressive", 0.667)), noise_w=float(o.get("variation", 0.8)))
        except Exception as e:
            return {"error": f"Piper n'a pas pu lire ce texte : {e}"}
        return {"audio": base64.b64encode(buf.getvalue()).decode(), "mime": "audio/wav", "words": []}

    async def _eleven(self, text: str, voice: str, o: dict) -> dict:
        k = self.key("elevenlabs")
        if not k:
            return {"error": "Ajoute ta clé ElevenLabs (gratuite) pour utiliser ces voix."}
        if not voice:
            return {"error": "Choisis une voix ElevenLabs."}
        body = {"text": text, "model_id": o.get("model") or "eleven_flash_v2_5",
                "voice_settings": {"stability": float(o.get("stability", 0.5)), "similarity_boost": float(o.get("similarity", 0.75)),
                                   "style": float(o.get("style", 0)), "use_speaker_boost": True,
                                   "speed": max(0.7, min(1.2, float(o.get("rate", 1))))}}
        async with httpx.AsyncClient(timeout=60) as c:
            r = await c.post(f"{ELEVEN}/text-to-speech/{voice}/with-timestamps?output_format=mp3_44100_128",
                             headers={"xi-api-key": k, "Content-Type": "application/json"}, json=body)
        if r.status_code == 401:
            return {"error": "Clé ElevenLabs refusée."}
        if r.status_code >= 400:
            msg = ""
            try:
                d = r.json().get("detail")
                msg = d.get("message") if isinstance(d, dict) else str(d)
            except Exception:
                msg = r.text[:200]
            low = (msg or "").lower()
            if "quota" in low:
                msg = "quota gratuit du mois épuisé. L'IA repasse sur une autre voix."
            plan = "library voice" in low or "paid" in low or "upgrade your subscription" in low or "free users" in low
            if plan:
                msg = ("cette voix vient de la bibliothèque, réservée aux abonnements payants d'ElevenLabs. Avec un compte gratuit, "
                       "prends une voix de l'onglet « Mes voix ». L'IA repasse sur une autre voix en attendant.")
            return {"error": f"ElevenLabs : {msg}", "quota": plan or "quota" in low}
        j = r.json()
        words = []
        al = j.get("alignment") or {}
        chars, starts, ends = al.get("characters") or [], al.get("character_start_times_seconds") or [], al.get("character_end_times_seconds") or []
        cur, t0 = "", None
        for ch, s, e in zip(chars, starts, ends):
            if ch.isspace():
                if cur:
                    words.append({"t": t0, "d": max(0.05, e - t0), "w": cur}); cur = ""
                continue
            if not cur:
                t0 = s
            cur += ch
        if cur and t0 is not None:
            words.append({"t": t0, "d": max(0.05, (ends[-1] if ends else t0 + 0.2) - t0), "w": cur})
        return {"audio": j.get("audio_base64", ""), "mime": "audio/mpeg", "words": words}

    async def _gemini(self, text: str, voice: str, o: dict) -> dict:
        k = self.key("gemini")
        if not k:
            return {"error": "Ajoute une clé Google AI Studio (gratuite) pour utiliser les voix Gemini."}
        style = str(o.get("style_prompt") or "").strip()
        prompt = f"{style} : {text}" if style else text
        body = {"contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"responseModalities": ["AUDIO"],
                                     "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}}}}
        model = o.get("model") if o.get("model") in GEMINI_MODELS else GEMINI_MODELS[0]
        async with httpx.AsyncClient(timeout=90) as c:
            r = await c.post(f"{GEMINI}{model}:generateContent", headers={"x-goog-api-key": k}, json=body)
        if r.status_code >= 400:
            try:
                msg = r.json().get("error", {}).get("message", "")
            except Exception:
                msg = r.text[:200]
            if r.status_code == 429:
                msg = "limite gratuite atteinte pour le moment, réessaie plus tard."
            return {"error": f"Gemini : {msg[:300]}", "quota": r.status_code == 429}
        try:
            part = r.json()["candidates"][0]["content"]["parts"][0]["inlineData"]
            pcm = base64.b64decode(part["data"])
            m = re.search(r"rate=(\d+)", part.get("mimeType", ""))
            return {"audio": base64.b64encode(_wav(pcm, int(m.group(1)) if m else 24000)).decode(), "mime": "audio/wav", "words": []}
        except Exception:
            return {"error": "Gemini n'a pas renvoyé de son."}

    # ---------------- Cartesia Sonic ----------------
    async def _cartesia_get(self, c: httpx.AsyncClient, path: str, params: dict, key: str = "") -> httpx.Response:
        key = key or self.key("cartesia")
        r = None
        for ver in CARTESIA_VERSIONS:
            r = await c.get(CARTESIA + path, params=params, headers={"Authorization": f"Bearer {key}", "Cartesia-Version": ver})
            if r.status_code != 400 or "version" not in r.text.lower():
                return r
        return r

    async def _cartesia_list(self, q: str = "", scope: str = "") -> list[dict]:
        if not self.key("cartesia"):
            return []
        params = {"limit": 60}
        if scope == "mine":
            params["is_owner"] = "true"
        elif q:
            params["q"] = q
        else:
            params["language"] = "fr"
        async with httpx.AsyncClient(timeout=20) as c:
            r = await self._cartesia_get(c, "/voices", params)
            if r.status_code in (401, 403):
                raise RuntimeError("clé Cartesia refusée")
            r.raise_for_status()
            j = r.json()
        items = j.get("data") if isinstance(j, dict) else j
        out = []
        for v in items or []:
            acc = v.get("accents") or []
            loc = (acc[0].get("locale") if acc else None) or v.get("language") or "multi"
            g = v.get("gender") or ""
            out.append({"id": v.get("id"), "name": v.get("name", "Voix"), "lang": loc,
                        "gender": "f" if g.startswith("fem") else "m" if g.startswith("mas") else "",
                        "tags": [x for x in (v.get("tagline"), "pro" if v.get("is_pro") else "", "à moi" if v.get("is_owner") else "") if x][:3],
                        "desc": (v.get("description") or "")[:160],
                        "sample": f"/tts/preview/cartesia/{v.get('id')}", "mine": bool(v.get("is_owner"))})
        return out

    async def cartesia_preview(self, voice_id: str) -> bytes | None:
        """Extrait audio d'une voix Cartesia (le lien demande la clé : on le récupère ici, puis on le garde)."""
        if not re.fullmatch(r"[A-Za-z0-9_-]{4,80}", voice_id or "") or not self.key("cartesia"):
            return None
        p = self.cache / "previews" / f"cartesia_{voice_id}.bin"
        if p.exists():
            return p.read_bytes()
        async with httpx.AsyncClient(timeout=20, follow_redirects=True) as c:
            r = await self._cartesia_get(c, f"/voices/{voice_id}", {"expand[]": "preview_file_url"})
            if r.status_code >= 400:
                return None
            url = (r.json() or {}).get("preview_file_url")
            if not url:
                return None
            a = await c.get(url, headers={"Authorization": f"Bearer {self.key('cartesia')}", "Cartesia-Version": CARTESIA_VERSIONS[0]})
            if a.status_code >= 400 or not a.content:
                return None
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(a.content)
        return a.content

    async def _cartesia(self, text: str, voice: str, o: dict) -> dict:
        k = self.key("cartesia")
        if not k:
            return {"error": "Ajoute ta clé Cartesia pour utiliser ces voix."}
        if not voice:
            return {"error": "Choisis une voix Cartesia."}
        model = o.get("model") if o.get("model") in [m for m, _ in CARTESIA_MODELS] else CARTESIA_MODELS[0][0]
        gen = {"speed": max(0.6, min(1.5, float(o.get("rate", 1)))), "volume": max(0.5, min(2.0, float(o.get("volume", 1))))}
        if o.get("emotion") in CARTESIA_EMOTIONS and o.get("emotion") != "neutral":
            gen["emotion"] = o["emotion"]
        body = {"model_id": model, "transcript": text, "voice": {"mode": "id", "id": voice},
                "output_format": {"container": "mp3", "sample_rate": 44100, "bit_rate": 128000},
                "language": str(o.get("lang") or "fr")[:5], "generation_config": gen}
        r = None
        async with httpx.AsyncClient(timeout=60) as c:
            for ver in CARTESIA_VERSIONS:
                r = await c.post(f"{CARTESIA}/tts/bytes", json=body,
                                 headers={"Authorization": f"Bearer {k}", "Cartesia-Version": ver, "Content-Type": "application/json"})
                if r.status_code == 400 and "version" in r.text.lower():
                    continue
                if r.status_code == 400 and "generation_config" in r.text:
                    body.pop("generation_config", None)   # modèle plus ancien : sans réglages
                    r = await c.post(f"{CARTESIA}/tts/bytes", json=body,
                                     headers={"Authorization": f"Bearer {k}", "Cartesia-Version": ver, "Content-Type": "application/json"})
                break
        if r.status_code >= 400:
            try:
                j = r.json(); msg = j.get("message") or j.get("error") or r.text[:200]
            except Exception:
                msg = r.text[:200]
            if r.status_code == 401:
                msg = "clé refusée"
            return {"error": f"Cartesia : {msg}", "quota": r.status_code in (402, 429)}
        return {"audio": base64.b64encode(r.content).decode(), "mime": "audio/mpeg", "words": []}

    # ---------------- Inworld ----------------
    @staticmethod
    def _inworld_headers(key: str) -> dict:
        key = (key or "").strip()
        if key.lower().startswith("basic "):
            key = key[6:].strip()
        if ":" in key:   # « id:secret » collé tel quel : on l'encode comme le portail
            key = base64.b64encode(key.encode()).decode()
        return {"Authorization": f"Basic {key}", "Content-Type": "application/json"}

    async def _inworld_list(self, q: str = "") -> list[dict]:
        k = self.key("inworld")
        if not k:
            return []
        params = {} if q else {"filter": "language=fr"}
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.get(f"{INWORLD}/voices", params=params, headers=self._inworld_headers(k))
            if r.status_code in (401, 403):
                raise RuntimeError("clé Inworld refusée")
            r.raise_for_status()
            vs = r.json().get("voices", [])
        ql = (q or "").lower()
        out = []
        for v in vs:
            name = v.get("displayName") or v.get("voiceId", "")
            if ql and ql not in (name + " " + (v.get("description") or "") + " " + " ".join(v.get("tags") or [])).lower():
                continue
            tags = [t for t in (v.get("tags") or []) if t][:3]
            out.append({"id": v.get("voiceId"), "name": name, "lang": ((v.get("languages") or ["multi"])[0]),
                        "gender": "f" if "female" in tags else "m" if "male" in tags else "",
                        "tags": tags + (["à moi"] if v.get("isCustom") else []), "desc": (v.get("description") or "")[:160],
                        "mine": bool(v.get("isCustom"))})
        return out

    async def _inworld(self, text: str, voice: str, o: dict) -> dict:
        k = self.key("inworld")
        if not k:
            return {"error": "Ajoute ta clé Inworld pour utiliser ces voix."}
        if not voice:
            return {"error": "Choisis une voix Inworld."}
        models = [m for m, _ in INWORLD_MODELS]
        first = o.get("model") if o.get("model") in models else models[0]
        order = [first] + [m for m in models if m != first]
        r = None
        async with httpx.AsyncClient(timeout=60) as c:
            for model in order:
                body = {"text": text[:2000], "voiceId": voice, "modelId": model, "timestampType": "WORD",
                        "audioConfig": {"audioEncoding": "MP3", "speakingRate": max(0.5, min(1.5, float(o.get("rate", 1))))}}
                if model != "inworld-tts-2":
                    body["temperature"] = max(0.1, min(2.0, float(o.get("temperature", 1.0))))
                r = await c.post(f"{INWORLD}/voice", json=body, headers=self._inworld_headers(k))
                if r.status_code in (400, 404) and "model" in r.text.lower():
                    continue   # modèle pas (ou plus) proposé : on prend le suivant
                break
        if r.status_code >= 400:
            try:
                msg = r.json().get("message") or r.text[:200]
            except Exception:
                msg = r.text[:200]
            if r.status_code in (401, 403):
                msg = "clé refusée"
            return {"error": f"Inworld : {msg}", "quota": r.status_code in (402, 429)}
        j = r.json()
        words = []
        wa = ((j.get("timestampInfo") or {}).get("wordAlignment")) or {}
        for w, t0, t1 in zip(wa.get("words") or [], wa.get("wordStartTimeSeconds") or [], wa.get("wordEndTimeSeconds") or []):
            try:
                words.append({"t": float(t0), "d": max(0.05, float(t1) - float(t0)), "w": str(w)})
            except Exception:
                pass
        if not j.get("audioContent"):
            return {"error": "Inworld n'a pas renvoyé de son."}
        return {"audio": j["audioContent"], "mime": "audio/mpeg", "words": words}

    # ---------------- Kokoro (sur ce PC) ----------------
    @property
    def kokoro_dir(self) -> Path:
        return self.dir / "voices" / "kokoro"

    def kokoro_files_ok(self) -> bool:
        return all((self.kokoro_dir / n).exists() and (self.kokoro_dir / n).stat().st_size > sz * 0.5 for n, sz in KOKORO_FILES)

    def kokoro_download(self) -> str:
        """Télécharge le modèle Kokoro (une fois). Reprend un fichier commencé. Renvoie un message d'erreur ou ''."""
        self.kokoro_dir.mkdir(parents=True, exist_ok=True)
        for name, approx in KOKORO_FILES:
            dst = self.kokoro_dir / name
            if dst.exists() and dst.stat().st_size > approx * 0.5:
                continue
            part = dst.with_suffix(dst.suffix + ".part")
            for attempt in range(4):
                try:
                    have = part.stat().st_size if part.exists() else 0
                    headers = {"Range": f"bytes={have}-"} if have else {}
                    with httpx.stream("GET", KOKORO_REL + name, headers=headers, follow_redirects=True, timeout=60) as r:
                        if r.status_code == 416:
                            break
                        r.raise_for_status()
                        mode = "ab" if have and r.status_code == 206 else "wb"
                        total = int(r.headers.get("content-length") or 0) + (have if mode == "ab" else 0)
                        done = have if mode == "ab" else 0
                        with open(part, mode) as f:
                            for chunk in r.iter_bytes(1 << 20):
                                f.write(chunk)
                                done += len(chunk)
                                if total:
                                    self._installing["kokoro"] = f"{name} : {int(100 * done / total)} %"
                    break
                except Exception as e:  # noqa: BLE001
                    if attempt == 3:
                        return f"Téléchargement du modèle Kokoro impossible : {e}"
                    time.sleep(2 + attempt * 3)
            part.replace(dst)
        return ""

    def _kokoro(self, text: str, voice: str, o: dict) -> dict:
        try:
            from kokoro_onnx import Kokoro
        except ImportError:
            return {"error": "Kokoro n'est pas installé : clique sur « Installer »."}
        if not self.kokoro_files_ok():
            return {"error": "Le modèle Kokoro n'est pas encore téléchargé : clique sur « Installer »."}
        lang = next((lg for i, _, lg, _ in KOKORO_VOICES if i == voice), "fr-fr")
        try:
            with self._lock:
                k = self._piper_loaded.get("__kokoro__")
                if k is None:
                    k = Kokoro(str(self.kokoro_dir / KOKORO_FILES[0][0]), str(self.kokoro_dir / KOKORO_FILES[1][0]))
                    self._piper_loaded["__kokoro__"] = k
                samples, rate = k.create(text, voice=voice, speed=max(0.5, min(2.0, float(o.get("rate", 1)))), lang=lang)
            import numpy as np
            pcm = (np.clip(np.asarray(samples, dtype="float32"), -1, 1) * 32767).astype("<i2").tobytes()
        except Exception as e:  # noqa: BLE001
            return {"error": f"Kokoro : {e}"}
        return {"audio": base64.b64encode(_wav(pcm, int(rate))).decode(), "mime": "audio/wav", "words": []}
