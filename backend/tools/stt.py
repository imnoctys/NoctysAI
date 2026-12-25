"""
Dictée locale avec Whisper (faster-whisper) : ce que tu dis est transcrit SUR TON PC, sans Internet,
par ta carte graphique (CUDA) si possible, sinon par le processeur. Gratuit, open source.
Le moteur s'installe en un clic (pip install faster-whisper) ; le modèle choisi se télécharge au premier usage.
"""
from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import threading
import time

MODELS = [("large-v3-turbo", "Turbo : le meilleur rapport qualité/vitesse (≈ 1,6 Go, carte graphique conseillée)"),
          ("medium", "Moyen : très bon, plus lent sur processeur (≈ 1,5 Go)"),
          ("small", "Petit : rapide partout, un peu moins précis (≈ 0,5 Go)"),
          ("base", "Très petit : instantané, pour les PC modestes (≈ 150 Mo)")]


class STT:
    def __init__(self):
        self._model = None
        self._key = None
        self._lock = threading.Lock()
        self.installing = False
        self.last_error = ""
        self.prefs = lambda: {}      # réglages de la page Compagnon : modèle, processeur ou carte graphique, mots à bien reconnaître

    @staticmethod
    def installed() -> bool:
        import importlib.util
        try:
            return importlib.util.find_spec("faster_whisper") is not None
        except Exception:
            return False

    @staticmethod
    def cuda() -> bool:
        try:
            import ctranslate2
            return ctranslate2.get_cuda_device_count() > 0
        except Exception:
            return False

    def status(self) -> dict:
        inst = self.installed()
        return {"installed": inst, "installing": self.installing, "gpu": self.cuda() if inst else False,
                "loaded": self._key[0] if self._key else "", "models": [{"id": i, "desc": d} for i, d in MODELS], "error": self.last_error}

    def install(self) -> dict:
        self.installing = True
        try:
            from pathlib import Path as _P
            from tools.py_components import fast_install
            lines = []
            code, _ = fast_install(_P(sys.executable), ["--upgrade", "faster-whisper"], lines.append)
            import importlib
            importlib.invalidate_caches()
            ok = code == 0
            return {"ok": ok, "msg": "Whisper installé." if ok else "Installation impossible : " + " | ".join(lines[-4:])[-400:]}
        except Exception as e:
            return {"ok": False, "msg": f"Installation impossible : {e}"}
        finally:
            self.installing = False

    def _load(self, name: str):
        from faster_whisper import WhisperModel
        tries = [("cuda", "float16"), ("cpu", "int8")] if self.cuda() and self.prefs().get("perf.whisper_device") != "cpu" else [("cpu", "int8")]
        err = None
        for dev, ct in tries:
            if self._key == (name, dev) and self._model is not None:
                return self._model, dev
            try:
                self._model = WhisperModel(name, device=dev, compute_type=ct)
                self._key = (name, dev)
                return self._model, dev
            except Exception as e:   # pilotes CUDA absents (cuBLAS / cuDNN) : on retombe sur le processeur
                err = e
        raise RuntimeError(f"modèle Whisper impossible à charger : {err}")

    def transcribe(self, data: bytes, ext: str = ".webm", model: str = "", lang: str = "fr", hint: str = "") -> dict:
        """hint : le nom du personnage, pour que Whisper l'écrive bien (« Dis Nyx » et pas « D'inix »)."""
        if not self.installed():
            return {"error": "Whisper n'est pas installé : Studio voix → Dictée → « Installer »."}
        if not data or len(data) < 800:
            return {"text": "", "ms": 0}
        p, known = self.prefs(), [m[0] for m in MODELS]
        gpu = self.cuda() and p.get("perf.whisper_device") != "cpu"
        name = model if model in known else p.get("listen.whisper") if p.get("listen.whisper") in known and (gpu or p["listen.whisper"] in ("small", "base")) else ("large-v3-turbo" if gpu else "small")
        words = str(p.get("listen.vocabulary") or "").strip()[:300]
        words = " ".join(x for x in (f"Hey {hint}. Dis {hint}, tu m'entends ?" if hint else "", words) if x) or None
        clear = lambda segs: " ".join(s.text.strip() for s in segs if not (s.no_speech_prob > 0.6 and s.avg_logprob < -1)).strip()      # noqa: E731 — un bruit n'est pas une phrase
        t0 = time.time()
        fd, path = tempfile.mkstemp(suffix=ext if ext.startswith(".") else "." + ext)
        try:
            with os.fdopen(fd, "wb") as f:
                f.write(data)
            with self._lock:
                try:
                    m, dev = self._load(name)
                    segs, info = m.transcribe(path, language=(lang or None), vad_filter=True, beam_size=5 if dev == "cuda" else 1,
                                              condition_on_previous_text=False, initial_prompt=words)
                    text = clear(segs)
                except RuntimeError as e:
                    if self._key and self._key[1] == "cuda":   # erreur CUDA à l'exécution : une seconde chance sur le processeur
                        self._model, self._key = None, None
                        from faster_whisper import WhisperModel
                        self._model, self._key = WhisperModel(name, device="cpu", compute_type="int8"), (name, "cpu")
                        segs, info = self._model.transcribe(path, language=(lang or None), vad_filter=True, beam_size=1, initial_prompt=words)
                        text, dev = clear(segs), "cpu"
                    else:
                        raise e
            self.last_error = ""
            return {"text": text, "ms": int((time.time() - t0) * 1000), "device": dev, "model": name}
        except Exception as e:
            self.last_error = str(e)[:300]
            return {"error": f"Transcription impossible : {str(e)[:300]}"}
        finally:
            try:
                os.unlink(path)
            except OSError:
                pass
