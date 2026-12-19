"""Écoute : mot de réveil sérieux, profils vocaux avec consentement, écoute de Discord par surnom.

Chaîne en trois filtres (rien ne tourne tant que personne ne parle) :
  1. détecteur de voix (énergie + webrtcvad si présent)
  2. détection du nom : Vosk avec une grammaire limitée au nom (immédiat), ou un modèle entraîné
  3. vérification : Whisper réécoute les ~2 s et confirme que le nom a bien été dit (pas un mot proche)
Option « seulement ma voix » / reconnaissance des amis : empreinte vocale (resemblyzer si présent),
uniquement pour les personnes qui ont enregistré leur profil en acceptant.

Discord : on écoute le SON QUI SORT du PC (pas de bot, pas de connexion au compte). Seule la phrase qui
commence par le surnom est transcrite et envoyée à l'IA ; le reste est jeté aussitôt, rien n'est enregistré.

Les dépendances lourdes sont facultatives : status() dit ce qui manque, l'installateur les ajoute selon les modules.
"""
from __future__ import annotations

import json
import os
import re
import threading
import time
import unicodedata
import uuid
from pathlib import Path


def fold(t: str) -> str:
    t = unicodedata.normalize("NFD", t or "")
    return "".join(c for c in t if unicodedata.category(c) != "Mn").lower()


def _lev(a: str, b: str) -> int:
    if a == b:
        return 0
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


class WakeMatcher:
    """Reconnaît « (hey|dis|ok|…) <nom>, la suite » dans une transcription, avec une petite tolérance
    (Whisper écrit parfois « Nix » pour « Nyx ») mais sans se déclencher sur un mot quelconque."""
    PREFIX = r"(?:hey|he|hé|eh|dis|ok|okay|salut|coucou|yo|bon)"

    def __init__(self, names: list[str], strict: bool = False, aliases: list[str] | None = None):
        self.names = [fold(n).strip() for n in list(names) + list(aliases or []) if n and n.strip()]
        self.strict = strict

    def _close(self, word: str, name: str) -> bool:
        if word == name:
            return True
        if self.strict or len(name) < 3:
            return False
        tol = 1 if len(name) <= 5 else 2
        return _lev(word, name) <= tol and word[0] == name[0]

    def match(self, text: str) -> dict | None:
        raw = (text or "").strip()
        t = fold(raw)
        words = re.findall(r"[a-z0-9']+", t)
        if not words:
            return None
        # le nom doit être au début (après un éventuel « hey/dis »), ou seul dans la phrase
        for name in self.names:
            parts = name.split()
            n = len(parts)
            for start in (0, 1):
                if start == 1 and not re.fullmatch(self.PREFIX, words[0]):
                    continue
                seg = words[start:start + n]
                if len(seg) == n and all(self._close(w, p) for w, p in zip(seg, parts)):
                    # reste de la phrase, pris dans le texte original
                    consumed = " ".join(words[:start + n])
                    idx = 0
                    for w in words[:start + n]:
                        idx = t.find(w, idx) + len(w)
                    rest = raw[idx:].lstrip(" ,!.?:;-").strip()
                    return {"name": name, "rest": rest, "exact": " ".join(seg) == name, "consumed": consumed}
        return None


# =========================================================================== empreinte vocale
ENROLL_PHRASES = [
    ("wake", "{hey} {name}, tu es là ?"),
    ("phrase", "Bonjour, c'est moi. Je t'enregistre ma voix pour que tu me reconnaisses."),
    ("wake", "{name}, mets la musique en pause."),
    ("phrase", "Le vif renard brun saute par-dessus le chien paresseux, puis repart en courant."),
    ("wake", "{dis} {name}, quel temps fait-il demain ?"),
    ("phrase", "J'aimerais que tu me rappelles d'appeler ma famille ce soir vers vingt heures."),
    ("wake", "{name}, ferme cet onglet s'il te plaît."),
    ("phrase", "Les chiffres : un, deux, trois, quatre, cinq, six, sept, huit, neuf, dix."),
    ("free", "Parle librement une dizaine de secondes : raconte ta journée, ce que tu aimes…"),
    ("wake", "{hey} {name} !"),
]


def enroll_script(name: str) -> list:
    n = (name or "Nyx").strip() or "Nyx"
    return [{"i": i, "kind": k, "text": t.format(name=n, hey="Hey", dis="Dis")} for i, (k, t) in enumerate(ENROLL_PHRASES)]


def read_wav(data: bytes):
    """WAV PCM 16 bits (mono ou stéréo, toute fréquence) -> float32 mono 16 kHz."""
    import struct
    import numpy as np
    if data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        raise ValueError("Ce n'est pas un fichier WAV.")
    pos, fmt, raw = 12, None, None
    while pos + 8 <= len(data):
        cid, size = data[pos:pos + 4], struct.unpack("<I", data[pos + 4:pos + 8])[0]
        body = data[pos + 8:pos + 8 + size]
        if cid == b"fmt ":
            fmt = struct.unpack("<HHIIHH", body[:16])
        elif cid == b"data":
            raw = body
        pos += 8 + size + (size & 1)
    if not fmt or raw is None or fmt[5] != 16:
        raise ValueError("WAV non pris en charge (PCM 16 bits attendu).")
    ch, sr = fmt[1], fmt[2]
    x = np.frombuffer(raw[: len(raw) // (2 * ch) * 2 * ch], dtype="<i2").astype(np.float32) / 32768.0
    if ch > 1:
        x = x.reshape(-1, ch).mean(axis=1)
    if sr != 16000 and len(x):
        n = int(len(x) * 16000 / sr)
        x = np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x).astype(np.float32)
    return x


def quality(x) -> dict:
    """Contrôle d'un enregistrement : durée, volume, saturation, part de parole."""
    import numpy as np
    dur = len(x) / 16000
    if not len(x):
        return {"ok": False, "duration": 0, "reason": "Enregistrement vide."}
    fr = x[: len(x) // 400 * 400].reshape(-1, 400)
    e = np.sqrt((fr ** 2).mean(axis=1)) if len(fr) else np.zeros(1)
    rms = float(np.sqrt((x ** 2).mean()))
    clip = float((np.abs(x) > 0.985).mean())
    floor = float(np.percentile(e, 15)) if len(e) else 0.0
    speech = float((e > max(0.012, floor * 3)).mean()) if len(e) else 0.0
    snr = 20 * np.log10((float(np.percentile(e, 90)) + 1e-6) / (floor + 1e-6))
    reason = ""
    if dur < 1.2:
        reason = "Trop court : lis toute la phrase."
    elif rms < 0.008 or speech < 0.2:
        reason = "Je t'entends à peine : rapproche-toi du micro ou monte son volume."
    elif clip > 0.01:
        reason = "Ça sature : éloigne-toi un peu du micro ou baisse son volume."
    elif snr < 10:
        reason = "Il y a beaucoup de bruit autour : essaie dans un endroit plus calme."
    return {"ok": not reason, "duration": round(dur, 2), "rms": round(rms, 4), "speech": round(speech, 2), "snr_db": round(float(snr), 1), "reason": reason}


def _mel_filters(n_fft=512, n_mels=40, sr=16000):
    import numpy as np
    hz2mel = lambda f: 2595 * np.log10(1 + f / 700)
    mel2hz = lambda m: 700 * (10 ** (m / 2595) - 1)
    pts = mel2hz(np.linspace(hz2mel(60), hz2mel(7600), n_mels + 2))
    bins = np.floor((n_fft + 1) * pts / sr).astype(int)
    fb = np.zeros((n_mels, n_fft // 2 + 1))
    for i in range(1, n_mels + 1):
        a, c, b = bins[i - 1], bins[i], bins[i + 1]
        fb[i - 1, a:c] = (np.arange(a, c) - a) / max(1, c - a)
        fb[i - 1, c:b] = (b - np.arange(c, b)) / max(1, b - c)
    return fb


def mfcc_embed(x):
    """Empreinte vocale légère sans dépendance (MFCC + statistiques), utilisée si resemblyzer n'est pas installé.
    Moins précise qu'un vrai modèle, mais suffisante pour distinguer quelques voix enregistrées proprement."""
    import numpy as np
    x = np.asarray(x, dtype=np.float32)
    x = np.append(x[0], x[1:] - 0.97 * x[:-1])
    n, hop = 400, 160
    if len(x) < n:
        x = np.pad(x, (0, n - len(x)))
    frames = np.lib.stride_tricks.sliding_window_view(x, n)[::hop] * np.hamming(n)
    power = np.abs(np.fft.rfft(frames, 512)) ** 2 / 512
    energy = power.sum(axis=1)
    keep = energy > np.percentile(energy, 40)          # seulement les trames où l'on parle
    power = power[keep] if keep.sum() > 10 else power
    mel = np.log(power @ _mel_filters().T + 1e-8)
    k = np.arange(40)
    dct = np.cos(np.pi / 40 * (k[None, :] + 0.5) * np.arange(1, 21)[:, None])
    c = mel @ dct.T                                      # 20 coefficients (sans l'énergie globale)
    d = np.diff(c, axis=0) if len(c) > 2 else np.zeros_like(c)
    v = np.concatenate([c.mean(0), c.std(0), d.std(0)])
    v = (v - v.mean()) / (v.std() + 1e-8)
    return (v / (np.linalg.norm(v) + 1e-8)).astype(np.float32)


class Embedder:
    """resemblyzer (réseau de neurones, précis) si installé, sinon MFCC."""

    def __init__(self):
        self._enc = None
        self.kind = "mfcc"
        try:
            from resemblyzer import VoiceEncoder  # type: ignore  # noqa
            self.kind = "neural"
        except Exception:
            pass

    def __call__(self, x):
        import numpy as np
        if self.kind == "neural":
            from resemblyzer import VoiceEncoder, preprocess_wav  # type: ignore
            self._enc = self._enc or VoiceEncoder()
            return np.asarray(self._enc.embed_utterance(preprocess_wav(x, source_sr=16000)), dtype=np.float32)
        return mfcc_embed(x)


class VoiceProfiles:
    """Profils vocaux. Chaque profil exige le consentement explicite de la personne concernée."""

    def __init__(self, folder: Path):
        self.dir = Path(folder)
        self.dir.mkdir(parents=True, exist_ok=True)
        self.index = self.dir / "profils.json"
        self._lock = threading.Lock()

    def _data(self) -> list:
        try:
            return json.loads(self.index.read_text(encoding="utf-8"))
        except Exception:
            return []

    def _write(self, items):
        self.index.write_text(json.dumps(items, ensure_ascii=False, indent=1), encoding="utf-8")

    def list(self) -> list:
        out = []
        for p in self._data():
            d = {k: v for k, v in p.items() if k not in ("file", "embedding", "samples")}
            d["has_sample"] = (self.dir / p.get("file", "_")).exists() or bool(p.get("samples"))
            d["samples"] = len(p.get("samples", []))
            out.append(d)
        return out

    def add(self, name: str, consent: bool, owner: bool = False, sample: bytes | None = None,
            can_wake: bool = True, can_act: bool = False) -> dict:
        name = (name or "").strip()[:40]
        if not name:
            raise ValueError("Donne un prénom ou un pseudo.")
        if not consent:
            raise ValueError("La personne doit accepter que sa voix soit reconnue (case à cocher).")
        with self._lock:
            items = self._data()
            if owner:
                for p in items:
                    p["owner"] = False
            pid = "v" + uuid.uuid4().hex[:8]
            rec = {"id": pid, "name": name, "owner": bool(owner), "consent_at": time.time(), "can_wake": bool(can_wake),
                   "can_act": bool(owner or can_act), "file": f"{pid}.wav", "embedding": None}
            if sample:
                (self.dir / rec["file"]).write_bytes(sample)
            items.append(rec)
            self._write(items)
        return {k: v for k, v in rec.items() if k != "file"}

    def update(self, pid: str, **kw) -> dict:
        with self._lock:
            items = self._data()
            p = next((x for x in items if x["id"] == pid), None)
            if not p:
                raise ValueError("Profil introuvable")
            for k in ("can_wake", "can_act", "name"):
                if k in kw:
                    p[k] = kw[k] if k == "name" else bool(kw[k])
            if p.get("owner"):
                p["can_act"] = True
            self._write(items)
            return {k: v for k, v in p.items() if k != "file"}

    def delete(self, pid: str) -> dict:
        with self._lock:
            items = self._data()
            p = next((x for x in items if x["id"] == pid), None)
            if p:
                try:
                    (self.dir / p["file"]).unlink()
                except FileNotFoundError:
                    pass
                import shutil
                shutil.rmtree(self.dir / pid, ignore_errors=True)
            self._write([x for x in items if x["id"] != pid])
        return {"ok": True}

    def owner(self) -> dict | None:
        return next((p for p in self._data() if p.get("owner")), None)

    # ---------------------------------------------------------------- apprentissage de la voix
    def _embedder(self):
        if not hasattr(self, "_emb"):
            self._emb = Embedder()
        return self._emb

    def _pdir(self, pid: str) -> Path:
        d = self.dir / pid
        d.mkdir(parents=True, exist_ok=True)
        return d

    def add_sample(self, pid: str, wav: bytes, kind: str = "phrase", text: str = "", index: int | None = None) -> dict:
        """Ajoute un enregistrement au profil : contrôle qualité, empreinte, puis recalcule le profil."""
        import numpy as np
        x = read_wav(wav)
        q = quality(x)
        if not q["ok"]:
            return {"ok": False, "quality": q}
        with self._lock:
            items = self._data()
            p = next((x2 for x2 in items if x2["id"] == pid), None)
            if not p:
                raise ValueError("Profil introuvable")
            emb = self._embedder()(x)
            samples = p.setdefault("samples", [])
            if index is not None:
                samples[:] = [s2 for s2 in samples if s2.get("i") != index]
            sid = "s" + uuid.uuid4().hex[:8]
            (self._pdir(pid) / f"{sid}.wav").write_bytes(wav)
            samples.append({"id": sid, "i": index, "kind": kind, "text": (text or "")[:200], "q": q, "emb": [round(float(v), 5) for v in emb],
                            "engine": self._embedder().kind, "t": time.time()})
            self._recompute(p)
            self._write(items)
            return {"ok": True, "quality": q, "sample": sid, "profile": self._public(p)}

    def delete_sample(self, pid: str, sid: str) -> dict:
        with self._lock:
            items = self._data()
            p = next((x for x in items if x["id"] == pid), None)
            if not p:
                raise ValueError("Profil introuvable")
            p["samples"] = [s2 for s2 in p.get("samples", []) if s2["id"] != sid]
            try:
                (self.dir / pid / f"{sid}.wav").unlink()
            except FileNotFoundError:
                pass
            self._recompute(p)
            self._write(items)
            return self._public(p)

    def _recompute(self, p: dict):
        """Empreinte moyenne + seuil personnel calibré sur ses propres enregistrements."""
        import numpy as np
        eng = self._embedder().kind
        embs = [np.array(s2["emb"], dtype=np.float32) for s2 in p.get("samples", []) if s2.get("engine") == eng]
        if not embs:
            p["embedding"], p["threshold"], p["trained"] = None, None, 0
            return
        c = np.mean(embs, axis=0)
        c = c / (np.linalg.norm(c) + 1e-8)
        sims = [float(np.dot(e / (np.linalg.norm(e) + 1e-8), c)) for e in embs]
        base = 0.75 if eng == "neural" else 0.55
        thr = min(max(base, float(np.mean(sims) - 2.5 * (np.std(sims) + 0.02))), 0.9 if eng == "mfcc" else 0.92) if len(sims) >= 3 else base
        p["embedding"], p["threshold"], p["trained"], p["engine"] = [round(float(v), 5) for v in c], round(thr, 3), len(embs), eng
        p["consistency"] = round(float(np.mean(sims)), 3)

    def learn(self, pid: str, x, weight: float = 0.05) -> None:
        """Apprentissage continu : une reconnaissance très sûre affine doucement l'empreinte."""
        import numpy as np
        with self._lock:
            items = self._data()
            p = next((y for y in items if y["id"] == pid), None)
            if not p or not p.get("embedding"):
                return
            e = self._embedder()(x)
            c = (1 - weight) * np.array(p["embedding"]) + weight * (e / (np.linalg.norm(e) + 1e-8))
            p["embedding"] = [round(float(v), 5) for v in c / (np.linalg.norm(c) + 1e-8)]
            p["learned"] = p.get("learned", 0) + 1
            self._write(items)

    def identify(self, x, learn: bool = False) -> dict:
        """Qui parle ? Meilleur profil, score, et si c'est sûr (au-dessus de son seuil et nettement devant le 2e)."""
        import numpy as np
        q = quality(x)
        e = self._embedder()(x)
        e = e / (np.linalg.norm(e) + 1e-8)
        scores = []
        for p in self._data():
            if p.get("embedding") and p.get("engine", "mfcc") == self._embedder().kind:
                scores.append((float(np.dot(e, np.array(p["embedding"]))), p))
        scores.sort(key=lambda t: -t[0])
        if not scores:
            return {"ok": False, "reason": "Aucune voix apprise pour l'instant.", "quality": q}
        best, p = scores[0]
        second = scores[1][0] if len(scores) > 1 else -1.0
        sure = best >= (p.get("threshold") or 0.7) and (best - second) >= 0.04
        if sure and learn and best >= (p.get("threshold") or 0.7) + 0.05 and q["ok"]:
            self.learn(p["id"], x)
        return {"ok": True, "speaker": self._public(p) if sure else None, "best": p["name"], "score": round(best, 3),
                "threshold": p.get("threshold"), "sure": sure, "quality": q,
                "ranking": [{"name": pp["name"], "score": round(sc, 3)} for sc, pp in scores[:5]]}

    @staticmethod
    def _public(p: dict) -> dict:
        out = {k: v for k, v in p.items() if k not in ("file", "embedding", "samples")}
        out["samples"] = [{k: v for k, v in s2.items() if k != "emb"} for s2 in p.get("samples", [])]
        return out

    def get(self, pid: str) -> dict:
        p = next((x for x in self._data() if x["id"] == pid), None)
        if not p:
            raise ValueError("Profil introuvable")
        return self._public(p)


def can_act(speaker: dict | None, settings: dict) -> bool:
    """Qui peut déclencher une action sur le PC : le propriétaire ; les autres seulement si autorisé deux fois."""
    if speaker is None:
        return False
    if speaker.get("owner"):
        return True
    return bool(settings.get("discord.others_actions")) and bool(speaker.get("can_act"))


def status() -> dict:
    """Ce qui est installé pour l'écoute sur ce PC."""
    def has(mod):
        try:
            __import__(mod)
            return True
        except Exception:
            return False
    return {"vosk": has("vosk"), "faster_whisper": has("faster_whisper"), "sounddevice": has("sounddevice"),
            "loopback": has("pyaudiowpatch") or has("soundcard"), "webrtcvad": has("webrtcvad"), "speaker_id": has("resemblyzer"),
            "numpy": has("numpy")}


class Listener:
    """Boucle d'écoute native (micro ou son du PC). Démarrée seulement si le mode d'écoute est activé.
    Appelle on_command(texte, orateur, source) quand le nom a été dit et vérifié."""

    def __init__(self, names_fn, settings_fn, on_command, on_state=None, profiles: VoiceProfiles | None = None, models_dir: Path | None = None):
        self.names_fn, self.settings_fn, self.on_command = names_fn, settings_fn, on_command
        self.on_state = on_state or (lambda s: None)
        self.profiles = profiles
        self.models_dir = Path(models_dir or ".")
        self.threads = {}
        self.stop_flags = {}
        self._whisper = None

    def running(self) -> dict:
        return {k: t.is_alive() for k, t in self.threads.items()}

    def start(self, source: str = "mic") -> dict:
        st = status()
        need = ["numpy", "vosk"] + (["loopback"] if source == "discord" else ["sounddevice"])
        missing = [n for n in need if not st.get(n)]
        if missing:
            return {"ok": False, "error": "À installer pour l'écoute : " + ", ".join(missing), "missing": missing}
        if self.threads.get(source) and self.threads[source].is_alive():
            return {"ok": True, "already": True}
        self.stop_flags[source] = threading.Event()
        t = threading.Thread(target=self._loop, args=(source,), daemon=True, name=f"ecoute-{source}")
        self.threads[source] = t
        t.start()
        return {"ok": True}

    def stop(self, source: str | None = None) -> dict:
        for s, f in self.stop_flags.items():
            if source in (None, s):
                f.set()
        return {"ok": True}

    # -- implémentation (testée ce soir sur le vrai PC)
    def _vosk_model(self):
        import vosk  # type: ignore
        p = self.models_dir / "vosk-model-small-fr-0.22"
        if not p.exists():
            raise RuntimeError("Modèle Vosk français absent (l'installateur le télécharge avec le module Écoute).")
        return vosk.Model(str(p))

    def _whisper_model(self):
        if self._whisper is None:
            from faster_whisper import WhisperModel  # type: ignore
            s = self.settings_fn()
            dev = s.get("perf.whisper_device", "auto")
            device = "cuda" if dev in ("auto", "gpu") else "cpu"
            try:
                self._whisper = WhisperModel(s.get("listen.whisper", "large-v3-turbo"), device=device, compute_type="float16" if device == "cuda" else "int8")
            except Exception:
                self._whisper = WhisperModel("small", device="cpu", compute_type="int8")
        return self._whisper

    def transcribe(self, audio_f32, vocabulary: str = "") -> str:
        m = self._whisper_model()
        segs, _ = m.transcribe(audio_f32, language="fr", vad_filter=True, initial_prompt=(vocabulary or None), beam_size=5)
        return " ".join(s.text for s in segs).strip()

    def _loop(self, source: str):
        import numpy as np  # type: ignore
        import vosk  # type: ignore
        flag = self.stop_flags[source]
        model = self._vosk_model()
        names = self.names_fn(source)
        grammar = json.dumps([fold(n) for n in names] + ["[unk]"])
        rec = vosk.KaldiRecognizer(model, 16000, grammar)
        matcher = WakeMatcher(names)
        ring = []                              # ~8 s d'audio pour la vérification et la commande
        self.on_state({"source": source, "state": "veille"})
        for chunk in self._frames(source, flag):
            ring.append(chunk)
            ring = ring[-80:]                  # 80 × 0,1 s
            if rec.AcceptWaveform((chunk * 32767).astype(np.int16).tobytes()):
                txt = json.loads(rec.Result()).get("text", "")
                if not any(fold(n) in txt for n in names):
                    continue
                self.on_state({"source": source, "state": "entendu"})
                # on laisse la phrase se terminer (silence 0,8 s, max 8 s), puis Whisper confirme et transcrit
                tail, quiet = [], 0
                for c2 in self._frames(source, flag):
                    tail.append(c2)
                    quiet = quiet + 1 if float(np.sqrt((c2 ** 2).mean())) < 0.01 else 0
                    if quiet >= 8 or len(tail) >= 80:
                        break
                audio = np.concatenate(ring[-25:] + tail)
                s = self.settings_fn()
                text = self.transcribe(audio, s.get("listen.vocabulary", "")) if s.get("listen.verify", True) else txt
                m = matcher.match(text)
                if not m:
                    self.on_state({"source": source, "state": "veille", "note": "faux réveil évité"})
                    continue
                speaker = self.identify(audio)
                if source == "discord" and not speaker and not s.get("discord.unknown"):
                    self.on_state({"source": source, "state": "veille", "note": "voix sans profil ignorée"})
                    continue
                self.on_command(m["rest"], speaker, source)
                ring = []
                self.on_state({"source": source, "state": "veille"})
        self.on_state({"source": source, "state": "arret"})

    def identify(self, audio):
        """Qui parle (profil vocal appris) ; None si personne n'est reconnu avec assez de certitude."""
        if not self.profiles:
            return None
        try:
            r = self.profiles.identify(audio, learn=bool(self.settings_fn().get("listen.learn", True)))
            return r.get("speaker")
        except Exception:
            pass
        try:
            from resemblyzer import VoiceEncoder, preprocess_wav  # type: ignore
            import numpy as np  # type: ignore
        except Exception:
            return None
        enc = getattr(self, "_enc", None) or VoiceEncoder()
        self._enc = enc
        e = enc.embed_utterance(preprocess_wav(audio, source_sr=16000))
        best, score = None, 0.0
        for p in self.profiles._data():
            if p.get("embedding") is None:
                f = self.profiles.dir / p["file"]
                if not f.exists():
                    continue
                p["embedding"] = enc.embed_utterance(preprocess_wav(str(f))).tolist()
            sc = float(np.dot(e, np.array(p["embedding"])))
            if sc > score:
                best, score = p, sc
        return best if score >= 0.75 else None

    def _frames(self, source: str, flag):
        """Morceaux de 0,1 s en float32 mono 16 kHz, depuis le micro ou le son qui sort du PC."""
        import numpy as np  # type: ignore
        if source == "discord":
            import soundcard as sc  # type: ignore
            spk = sc.default_speaker()
            with sc.get_microphone(id=str(spk.name), include_loopback=True).recorder(samplerate=16000, channels=1) as r:
                while not flag.is_set():
                    yield r.record(numframes=1600)[:, 0].astype(np.float32)
        else:
            import sounddevice as sd  # type: ignore
            with sd.InputStream(samplerate=16000, channels=1, dtype="float32", blocksize=1600) as st:
                while not flag.is_set():
                    data, _ = st.read(1600)
                    yield data[:, 0]
