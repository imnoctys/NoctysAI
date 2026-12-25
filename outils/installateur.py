# -*- coding: utf-8 -*-
"""Installateur plein écran de NoctysAI.

Lancé par install.bat (via outils/installer.ps1, qui s'assure d'abord que Python est là).
Uniquement la bibliothèque standard de Python : rien à installer pour l'afficher.

Chaque barre avance avec le vrai travail :
  - modèles : octets reçus par l'API d'Ollama (/api/pull) ;
  - bibliothèques Python : nombre de paquets + octets de chaque fichier (pip --progress-bar raw) ;
  - winget, Chromium, images Docker : pourcentages et tailles lus dans leur sortie.
Quand un outil ne donne aucune mesure (installation d'un programme par exemple), la barre
le dit honnêtement : une lueur qui va et vient, et le temps écoulé.

Journal complet : logs/installation.log
Options : --simple (affichage ligne par ligne), --sans-question (ne propose pas de lancer l'IA).
"""

import json
import math
import os
import random
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from collections import deque
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
IS_WIN = os.name == "nt"
LOG_PATH = ROOT / "logs" / "installation.log"
# Qwen 3.8 27B non censuré, version 3 bits (14 Go) : le meilleur modèle pour Python qui tient
# entièrement dans 16 Go de mémoire graphique. Demande Ollama 0.17.1 ou plus récent.
MAIN_MODEL = "huihui_ai/Qwen3.8-abliterated:27b-q3_K"
MIN_OLLAMA = (0, 17, 1)
EMBED_MODEL = "nomic-embed-text"
OLLAMA_URL = os.environ.get("AGENT_OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
SNAP_DIR = os.environ.get("AGENT_SNAP_DIR")  # tests : copies des images de l'écran
ARGS = set(sys.argv[1:])

# Textes affichés : la mise à jour (outils/mise_a_jour.py) réutilise cet écran avec les siens
WORDS = {
    "subtitle": "Installation de ton IA locale. Ce qui est déjà fait est sauté.",
    "done_title": "Tout est prêt.",
    "done_msg": "Ton IA est installée. Pour la lancer plus tard : l'icône « NoctysAI » du bureau.",
    "fail_title": "Il reste un problème.",
    "fail_msg": "Corrige ce qui est en rouge puis relance install.bat : ce qui est déjà fait ne sera pas refait.",
    "hint": "Ctrl+C pour interrompre. Relancer install.bat reprend là où ça s'est arrêté.",
    "window": "Installation de NoctysAI",
    "recap_ok": "NoctysAI : installation terminée",
    "recap_fail": "NoctysAI : installation incomplète",
    "log_title": "Installation",
    "tips": [
        "Astuce : Ctrl+K dans l'app ouvre la palette de commandes (tout est cherchable).",
        "Astuce : /web dans le chat, et l'IA fait la tâche sur un site pendant que tu regardes.",
        "Astuce : ton personnage 3D a sa chambre : clique sur un meuble, il s'en sert.",
        "Astuce : Studio voix → « Cloner ma voix » pour que l'IA parle avec ta voix.",
        "Astuce : Comptes → « Se connecter à » : tu te connectes, le compte s'enregistre tout seul.",
        "Astuce : Modèles → « Modèle par mode » choisit un modèle rapide pour le mode Rapide.",
        "Astuce : le double écran affiche le personnage, sa chambre et les réponses sur un 2e écran.",
        "Astuce : tout tourne sur ton PC ; rien n'est envoyé ailleurs sans que tu le décides.",
    ],
}

# Les adresses locales ne doivent jamais passer par un proxy (urllib lit celui de Windows)
_HTTP = urllib.request.build_opener(urllib.request.ProxyHandler({}))


# ======================================================================
#  Outils
# ======================================================================

_log_lock = threading.Lock()


def log(text):
    with _log_lock:
        try:
            with open(LOG_PATH, "a", encoding="utf-8") as f:
                f.write(f"[{time.strftime('%H:%M:%S')}] {text}\n")
        except OSError:
            pass


def size(n):
    """Tailles en unités décimales, comme Ollama et winget (24 Go = 24 milliards d'octets)."""
    n = float(n or 0)
    if n >= 1e9:
        return f"{n / 1e9:.1f} Go".replace(".", ",")
    if n >= 1e6:
        return f"{n / 1e6:.0f} Mo" if n >= 1e8 else f"{n / 1e6:.1f} Mo".replace(".", ",")
    if n >= 1e3:
        return f"{n / 1e3:.0f} Ko"
    return f"{n:.0f} o"


def duration(s):
    if s is None or s != s or s < 0 or s == float("inf"):
        return "?"
    s = int(s)
    if s >= 3600:
        return f"{s // 3600} h {(s % 3600) // 60:02d}"
    if s >= 60:
        return f"{s // 60} min {s % 60:02d} s"
    return f"{s} s"


def fit(text, n):
    text = str(text)
    if n <= 0:
        return ""
    return text if len(text) <= n else text[: max(0, n - 1)] + "…"


def which(name):
    return shutil.which(name) is not None


def refresh_path():
    """Après winget : relit le PATH de Windows pour trouver les programmes juste installés."""
    if not IS_WIN:
        return
    import winreg
    parts = []
    for hive, key in ((winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment"),
                      (winreg.HKEY_CURRENT_USER, r"Environment")):
        try:
            with winreg.OpenKey(hive, key) as k:
                value, _ = winreg.QueryValueEx(k, "Path")
                parts.append(os.path.expandvars(value))
        except OSError:
            pass
    if parts:
        os.environ["PATH"] = ";".join(parts)


_ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07")
CURRENT_PROC = None


def run(cmd, on_line=None, env=None, timeout=None):
    """Lance une commande et lit sa sortie au fil de l'eau (coupée sur \\r et \\n,
    pour attraper les barres de progression qui se réécrivent)."""
    global CURRENT_PROC
    log("$ " + " ".join(str(c) for c in cmd))
    full_env = dict(os.environ)
    full_env.update({"PYTHONUNBUFFERED": "1", "PYTHONIOENCODING": "utf-8"})
    if env:
        full_env.update(env)
    flags = 0x08000000 if IS_WIN and os.environ.get("AGENT_SHOW_CHILDREN") is None else 0  # CREATE_NO_WINDOW
    try:
        proc = subprocess.Popen([str(c) for c in cmd], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                stdin=subprocess.DEVNULL, cwd=str(ROOT), env=full_env, creationflags=flags)
    except OSError as exc:
        log(f"  impossible de lancer : {exc}")
        return 127
    CURRENT_PROC = proc
    started = time.time()
    buf = b""
    try:
        while True:
            chunk = proc.stdout.read1(65536) if hasattr(proc.stdout, "read1") else proc.stdout.read(1)
            if not chunk:
                break
            buf += chunk
            pieces = re.split(rb"[\r\n]", buf)
            buf = pieces.pop()
            for piece in pieces:
                _emit(piece, on_line)
            if timeout and time.time() - started > timeout:
                proc.kill()
                log("  temps dépassé, commande arrêtée")
                break
        if buf:
            _emit(buf, on_line)
        proc.wait()
    finally:
        CURRENT_PROC = None
    log(f"  -> code {proc.returncode}")
    return proc.returncode


def _emit(raw, on_line):
    try:
        line = raw.decode("utf-8")
    except UnicodeDecodeError:
        line = raw.decode("cp850" if IS_WIN else "latin-1", "replace")
    line = _ANSI.sub("", line).strip()
    if not line or re.fullmatch(r"[-\\|/ ]+", line):
        return
    log("  " + line)
    if on_line:
        try:
            on_line(line)
        except Exception as exc:  # un analyseur ne doit jamais casser l'installation
            log(f"  (analyse : {exc})")


def capture(cmd, timeout=20):
    try:
        out = subprocess.run([str(c) for c in cmd], capture_output=True, timeout=timeout, cwd=str(ROOT),
                             creationflags=0x08000000 if IS_WIN else 0)
        return out.returncode, out.stdout.decode("utf-8", "replace").strip()
    except (OSError, subprocess.SubprocessError):
        return 1, ""


def http_json(path, timeout=3):
    try:
        with _HTTP.open(OLLAMA_URL + path, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8"))
    except Exception:
        return None


_UNITS = {"b": 1, "o": 1, "kb": 1e3, "ko": 1e3, "kib": 1024, "mb": 1e6, "mo": 1e6, "mib": 1024 ** 2,
          "gb": 1e9, "go": 1e9, "gib": 1024 ** 3}


def to_bytes(num, unit):
    try:
        return float(num.replace(",", ".")) * _UNITS.get(unit.lower(), 1)
    except ValueError:
        return 0.0


# ======================================================================
#  État partagé entre l'installation et l'affichage
# ======================================================================

class Step:
    def __init__(self, key, title, desc, weight, critical=False):
        self.key, self.title, self.desc, self.weight, self.critical = key, title, desc, weight, critical
        self.status = "pending"  # pending, run, ok, skip, warn, fail
        self.detail = ""
        self.t0 = self.t1 = None

    @property
    def took(self):
        if not self.t0:
            return 0
        return (self.t1 or time.time()) - self.t0


class State:
    def __init__(self, steps):
        self.lock = threading.RLock()
        self.steps = steps
        self.index = -1
        self.started = time.time()
        self.machine = ""
        self.finished_at = None
        self.critical = False
        self.config = None      # écrans de configuration (avant l'installation)
        self.downloaded = 0.0
        self.lines = deque(maxlen=60)
        self._eta = self._eta_t = self._eta_up = None    # temps restant montré : il descend, voir overall_eta()
        self._peak = 0.0
        self._reset()

    def _reset(self):
        self.label = ""
        self.frac = 0.0
        self.frac_t = time.time()   # dernier vrai progrès
        self.until, self.tau = None, 0.0
        self.window = deque(maxlen=60)   # (instant, octets) des 15 dernières secondes : débit pour le temps restant
        self.indet = True
        self.pulse = False
        self.bytes_done = 0.0
        self.bytes_total = 0.0
        self.items_done = 0
        self.items_total = 0
        self.items_name = "éléments"
        self.speed = 0.0
        self.speed_at = 0.0
        self.hist = deque(maxlen=240)
        self._s_t = 0.0
        self._s_b = 0.0

    # --- appelé par les étapes ---
    @property
    def step(self):
        return self.steps[self.index] if 0 <= self.index < len(self.steps) else None

    def begin(self, key):
        with self.lock:
            self.index = next(i for i, s in enumerate(self.steps) if s.key == key)
            st = self.steps[self.index]
            st.status, st.t0 = "run", time.time()
            self._reset()
            self.label = st.desc
        log(f"--- {st.title}")

    def end(self, status, detail):
        with self.lock:
            st = self.step
            st.status, st.detail, st.t1 = status, detail, time.time()
            if status == "fail" and st.critical:
                self.critical = True
        log(f"    [{status}] {detail}")

    def say(self, label):
        with self.lock:
            self.label = label

    def line(self, text):
        with self.lock:
            self.lines.append(text)

    def wait(self, label=None):
        """Aucune mesure possible : la barre le montre au lieu de mentir."""
        with self.lock:
            self.indet = True
            self.pulse = self.frac > 0
            if label:
                self.label = label

    def progress(self, frac=None, label=None, bytes_done=None, bytes_total=None, items_done=None,
                 items_total=None, items_name=None, monotonic=True, until=None, tau=0.0):
        """« until » et « tau » : prochain palier et durée habituelle pour l'atteindre ; la barre avance doucement vers lui."""
        with self.lock:
            if label:
                self.label = label
            if frac is not None:
                frac = min(1.0, max(0.0, frac))
                new = max(self.real_frac() if self.until else self.frac, frac) if monotonic else frac
                if new != self.frac or until != self.until:
                    self.frac_t = time.time()
                self.frac, self.until, self.tau = new, until, tau
                self.indet = False
                self.pulse = False
            if items_done is not None:
                self.items_done = items_done
            if items_total is not None:
                self.items_total = items_total
            if items_name:
                self.items_name = items_name
            if bytes_total is not None:
                self.bytes_total = bytes_total
            if bytes_done is not None:
                now = time.time()
                if bytes_done < self._s_b or not self._s_t:
                    self._s_t, self._s_b = now, bytes_done
                elif now - self._s_t >= 0.5:
                    inst = (bytes_done - self._s_b) / (now - self._s_t)
                    self.speed = inst if self.speed <= 0 else 0.7 * self.speed + 0.3 * inst
                    self.speed_at = now
                    self._s_t, self._s_b = now, bytes_done
                if self.window and bytes_done < self.window[-1][1]:
                    self.window.clear()
                if not self.window or now - self.window[-1][0] >= 0.4:
                    self.window.append((now, bytes_done))
                while len(self.window) > 2 and now - self.window[0][0] > 15:
                    self.window.popleft()
                gained = bytes_done - self.bytes_done if bytes_done >= self.bytes_done else bytes_done
                self.downloaded += max(0.0, gained)
                self.bytes_done = bytes_done

    # --- lu par l'affichage ---
    def real_frac(self):
        """Avancement de l'étape. Entre deux paliers, il glisse vers le suivant sans jamais l'atteindre."""
        if self.until and self.until > self.frac and self.tau > 0:
            return self.frac + (self.until - self.frac) * 0.95 * (1 - math.exp(-1.6 * (time.time() - self.frac_t) / self.tau))
        return self.frac

    def eta(self):
        """Temps restant de l'étape en cours, ou None si rien ne permet de l'estimer."""
        st = self.step
        if not st or st.status != "run":
            return None
        w = self.window
        if self.bytes_total and len(w) > 1 and time.time() - w[-1][0] < 5 and w[-1][1] > w[0][1] and w[-1][0] - w[0][0] > 1:
            return max(0.0, (self.bytes_total - self.bytes_done) * (w[-1][0] - w[0][0]) / (w[-1][1] - w[0][1]))
        f = self.real_frac()
        if not self.indet and 0.05 < f < 1:
            # Mesuré au dernier vrai progrès puis décompté : calculé en direct, il grandirait d'une seconde par seconde.
            t = max(0.0, (self.frac_t if not self.until else time.time()) - st.t0)
            own = t * (1 - f) / f if t > 3 else st.weight * (1 - f)
            left = f * own + (1 - f) * st.weight * (1 - f)
            return max(0.0, left - (0 if self.until else time.time() - self.frac_t))
        return None

    def overall(self):
        with self.lock:
            total = sum(s.weight for s in self.steps) or 1
            done = sum(s.weight for s in self.steps if s.status not in ("pending", "run"))
            st = self.step
            if st and st.status == "run":
                f = self.real_frac()
                if self.indet and not self.pulse:      # rien à mesurer : avance de plus en plus doucement, jamais jusqu'au bout
                    f = max(f, 0.9 * st.took / (st.took + max(4, st.weight)))
                done += st.weight * f
            self._peak = max(self._peak, min(1.0, done / total))      # une barre ne recule pas
            return self._peak

    def overall_eta(self):
        """Temps restant total, lissé : il descend avec l'horloge, rejoint vite une meilleure estimation, et ne remonte
        que si le retard est net (débit effondré), au plus une fois toutes les 20 s."""
        with self.lock:
            st, now = self.step, time.time()
            if not st or st.status != "run":
                return self._eta
            cur = self.eta()
            if cur is None:
                cur = st.weight * st.weight / (st.weight + st.took) if self.indet else st.weight * (1 - self.real_frac())
            raw = cur + sum(s.weight for s in self.steps if s.status == "pending")
            if self._eta is None:
                self._eta, self._eta_t, self._eta_up = raw, now, now
                return raw
            dt, self._eta_t = now - self._eta_t, now
            left = max(0.0, self._eta - dt)
            if raw < left:
                left -= (left - raw) * min(1.0, dt * 0.35)
            elif raw > left * 1.5 + 25 and now - self._eta_up > 20:
                left, self._eta_up = raw, now
            else:
                left = max(0.0, self._eta - dt * 0.45)      # un peu en retard : on décompte moins vite
            self._eta = left
            return left


# ======================================================================
#  Couleurs et glyphes
# ======================================================================

# Windows Terminal sait tout afficher ; l'ancienne console (police Consolas) n'a ni braille ni ✔ :
# on s'en tient alors aux caractères qu'elle possède. AGENT_GLYPHES=simple ou riche pour forcer.
RICH = (not IS_WIN) or bool(os.environ.get("WT_SESSION")) or os.environ.get("TERM_PROGRAM") == "vscode"
if os.environ.get("AGENT_GLYPHES") in ("simple", "riche"):
    RICH = os.environ["AGENT_GLYPHES"] == "riche"
G = {
    "spin": "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏" if RICH else "▌▀▐▄",
    "ok": "✔" if RICH else "√", "fail": "✘" if RICH else "×", "warn": "!", "skip": "–",
    "pending": "○" if RICH else "·",
    "tl": "╭" if RICH else "┌", "tr": "╮" if RICH else "┐", "bl": "╰" if RICH else "└", "br": "╯" if RICH else "┘",
    "eighths": " ▏▎▍▌▋▊▉" if RICH else "    ▌▌▌▌",
    "spark": " ▁▂▃▄▅▆▇█" if RICH else "  ▄▄▄▄███",
}

BG = (8, 7, 13)
PANEL = (13, 12, 21)
TRACK = (31, 29, 46)
LINE = (44, 41, 64)
TEXT = (236, 234, 244)
MUTED = (146, 141, 168)
DIM = (88, 84, 108)
GREEN = (98, 230, 160)
AMBER = (251, 191, 36)
RED = (248, 113, 113)
STOPS = [(94, 234, 212), (125, 145, 250), (189, 129, 252), (247, 112, 178), (255, 170, 110)]


def mix(a, b, t):
    t = min(1.0, max(0.0, t))
    return (int(a[0] + (b[0] - a[0]) * t), int(a[1] + (b[1] - a[1]) * t), int(a[2] + (b[2] - a[2]) * t))


def grad(t, stops=STOPS, cyclic=False):
    if cyclic:
        stops = stops + [stops[0]]
        t %= 1.0
    t = min(1.0, max(0.0, t))
    pos = t * (len(stops) - 1)
    i = min(int(pos), len(stops) - 2)
    return mix(stops[i], stops[i + 1], pos - i)


STATUS_COLOR = {"ok": GREEN, "skip": DIM, "warn": AMBER, "fail": RED, "pending": DIM, "run": TEXT}


# ======================================================================
#  Écran : un tableau de cellules, envoyé au terminal par différences
# ======================================================================

class Canvas:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.cells = [[(" ", None, BG, 0)] * w for _ in range(h)]

    def put(self, x, y, text, fg=TEXT, bg=None, bold=0):
        if not 0 <= y < self.h:
            return
        row = self.cells[y]
        for i, ch in enumerate(text):
            xx = x + i
            if 0 <= xx < self.w:
                row[xx] = (ch, fg, row[xx][2] if bg is None else bg, bold)

    def fill(self, x, y, w, h, bg):
        for yy in range(max(0, y), min(self.h, y + h)):
            row = self.cells[yy]
            for xx in range(max(0, x), min(self.w, x + w)):
                row[xx] = (" ", None, bg, 0)


def sgr(fg, bg, bold):
    s = "\x1b[0"
    if bold:
        s += ";1"
    if fg:
        s += ";38;2;%d;%d;%d" % fg
    if bg:
        s += ";48;2;%d;%d;%d" % bg
    return s + "m"


def diff(prev, cur):
    out = []
    for y in range(cur.h):
        row, old = cur.cells[y], (prev.cells[y] if prev else None)
        x = 0
        while x < cur.w:
            if old is not None and row[x] == old[x]:
                x += 1
                continue
            out.append(f"\x1b[{y + 1};{x + 1}H")
            last = None
            while x < cur.w and (old is None or row[x] != old[x] or (x + 1 < cur.w and row[x + 1] != old[x + 1])):
                ch, fg, bg, b = row[x]
                key = (fg if ch != " " else None, bg, b)
                if key != last:
                    out.append(sgr(*key))
                    last = key
                out.append(ch)
                x += 1
    return "".join(out)


# --- logo « AGENT IA » en lettres de pixels ---
FONT = {
    "A": [".###.", "#...#", "#####", "#...#", "#...#"],
    "G": [".####", "#....", "#..##", "#...#", ".###."],
    "E": ["#####", "#....", "####.", "#....", "#####"],
    "N": ["#...#", "##..#", "#.#.#", "#..##", "#...#"],
    "T": ["#####", "..#..", "..#..", "..#..", "..#.."],
    "I": ["###", ".#.", ".#.", ".#.", "###"],
    "O": [".###.", "#...#", "#...#", "#...#", ".###."],
    "C": [".####", "#....", "#....", "#....", ".####"],
    "Y": ["#...#", ".#.#.", "..#..", "..#..", "..#.."],
    "S": [".####", "#....", ".###.", "....#", "####."],
    " ": ["..", "..", "..", "..", ".."],
}


def logo_bitmap(word="AGENT IA"):
    rows = [""] * 5
    for i, letter in enumerate(word):
        for r in range(5):
            rows[r] += FONT[letter][r] + ("." if i < len(word) - 1 else "")
    return rows


LOGO = logo_bitmap("NOCTYS")

# --- la mascotte (le chat de NoctysAI) : cligne des yeux, remue la queue, saute de joie à la fin ---
CAT = {
    "idle": [r" /\_/\  ", r"( o.o ) ", r" > ^ <  "],
    "blink": [r" /\_/\  ", r"( -.- ) ", r" > ^ <  "],
    "work": [r" /\_/\  ", r"( •.• ) ", r" /|_|\  "],
    "happy": [r" /\_/\  ", r"( ^.^ ) ", r" \ ♥ /  "],
    "sad": [r" /\_/\  ", r"( T.T ) ", r" > ~ <  "],
}


class Screen:
    def __init__(self, state):
        self.s = state
        self.prev = None
        self.size = None
        self.t0 = time.time()
        self.sparkles = []
        self.done_at = None
        self.snap_n = 0

    # -------- décor vivant : étoiles qui scintillent et dérivent, étoiles filantes, aurore sous le logo --------
    def draw_sky(self, cv, t):
        if not RICH:
            return
        if getattr(self, "_stars_for", None) != (cv.w, cv.h):
            rnd = random.Random(cv.w * 1000 + cv.h)
            self._stars_for = (cv.w, cv.h)
            self.stars = [(rnd.random() * cv.w, rnd.random() * cv.h, rnd.random(), rnd.choice("··.·∙*+") , rnd.random() * 6.28, 0.3 + rnd.random() * 1.4)
                          for _ in range(max(40, cv.w * cv.h // 55))]
        for x, y, depth, ch, ph, sp in self.stars:
            xx = int((x - t * (0.4 + depth * 1.6)) % cv.w)   # parallaxe : les étoiles proches défilent plus vite
            yy = int(y)
            tw = 0.5 + 0.5 * math.sin(t * sp * 2.2 + ph)
            col = mix(BG, mix((120, 130, 200), (255, 255, 255), depth), (0.18 + 0.55 * tw) * (0.4 + depth * 0.6))
            cv.put(xx, yy, ch if depth > 0.55 else "·", col)
        # étoile filante toutes les ~7 s
        k = int(t / 7.0)
        age = t - k * 7.0
        if age < 1.1:
            rnd = random.Random(k)
            sx, sy = rnd.random() * cv.w * 0.7 + cv.w * 0.25, rnd.random() * cv.h * 0.35
            for i in range(14):
                px, py = int(sx - (age * 38) + i * 1.9), int(sy + age * 9 - i * 0.45)
                if 0 <= px < cv.w and 0 <= py < cv.h:
                    cv.put(px, py, "━" if i else "✦", mix(BG, (255, 255, 255), max(0.0, 1 - i / 14) * (1 - age / 1.1)))

    def draw_aurora(self, cv, t, y, x0, width):
        if not RICH:
            return
        for i in range(width):
            u = i / max(1, width - 1)
            hgt = math.sin(u * 9 + t * 1.6) * 0.5 + math.sin(u * 4.3 - t * 0.9) * 0.5
            ch = G["spark"][max(1, min(8, int(4 + hgt * 3.5)))]
            cv.put(x0 + i, y, ch, mix(BG, grad(u - t * 0.05, cyclic=True), 0.35 + 0.25 * math.sin(u * 6 + t * 2)))

    def draw_cat(self, cv, t, x, y):
        s = self.s
        if self.done_at is not None:
            mood = "sad" if s.critical else "happy"
        else:
            mood = "work" if (s.step and s.step.status == "run" and int(t * 0.5) % 4 == 0) else "idle"
            if (t % 4.3) < 0.16:
                mood = "blink"
        art = CAT[mood]
        hop = 0
        if self.done_at is not None and not s.critical:
            hop = -1 if int((t - self.done_at) * 4) % 2 == 0 and t - self.done_at < 6 else 0
        body = grad(0.55 + 0.1 * math.sin(t * 0.8))
        for r, line in enumerate(art):
            cv.put(x, y + r + hop, line, body, None, 1)
        # queue qui remue
        tail = ["  ~", " ~ ", "~  ", " ~ "][int(t * 5) % 4]
        cv.put(x + 8, y + 1 + hop, tail, mix(body, TEXT, 0.3))
        if mood == "happy":
            for i in range(3):
                age = (t * 0.9 + i / 3) % 1
                cv.put(x + 2 + i * 2, y - 1 - int(age * 3), "♥", mix(BG, (247, 112, 178), 1 - age))

    # -------- dessin --------
    def frame(self, w, h):
        cv = Canvas(w, h)
        t = time.time() - self.t0
        s = self.s
        self.draw_sky(cv, t)
        with s.lock:
            big = w >= 92 and h >= 34
            y = 1
            if w >= 50 and h >= 24:
                lh = self.draw_logo(cv, t, y, big)
                lw = len(LOGO[0]) * (2 if big else 1)
                lx = max(1, (w - lw) // 2)
                if lx >= 12 and h >= 26:
                    self.draw_cat(cv, t, lx - 12, y + (1 if big else 0))
                if big:
                    self.draw_aurora(cv, t, y + lh, lx, lw)
                y += lh + 1
            else:
                cv.put(2, y, "AGENT IA", grad(0.3), bold=1)
                y += 2
            sub = WORDS["subtitle"]
            cv.put(max(0, (w - len(sub)) // 2), y, fit(sub, w - 2), MUTED)
            y += 1
            if s.machine:
                cv.put(max(0, (w - len(s.machine)) // 2), y, fit(s.machine, w - 2), DIM)
            y += 2
            foot = 5
            body_h = h - y - foot
            left_w = min(42, max(30, w // 3))
            if s.config is not None and body_h >= 8:
                self.draw_config(cv, 2, y, w - 4, body_h, left_w, t)
                self.draw_keys(cv, 2, h - foot, w - 4)
                return cv
            if body_h >= 8:
                self.draw_steps(cv, 2, y, left_w, body_h, t)
                self.draw_detail(cv, 2 + left_w + 2, y, w - left_w - 6, body_h, t)
            self.draw_footer(cv, 2, h - foot, w - 4, t)
            self.draw_sparkles(cv, t)
        return cv

    def draw_logo(self, cv, t, y, big):
        cols = len(LOGO[0])
        pw = 2 if big else 1
        width = cols * pw
        x0 = max(1, (cv.w - width) // 2)
        reveal = min(1.0, max(0.0, (t - 0.15) / 1.1))
        sweep = (t * 0.32) % 1.9 - 0.45
        finished = self.done_at is not None
        if big:
            # ombre portée : donne du relief aux lettres
            for r, row in enumerate(LOGO):
                for c, px in enumerate(row):
                    if px == "#" and c / cols <= reveal:
                        cv.put(x0 + c * pw + 2, y + r + 1, "██", mix(BG, grad(c / cols * 0.9 + 0.1), 0.14))
            for r, row in enumerate(LOGO):
                for c, px in enumerate(row):
                    if px != "#":
                        continue
                    u = c / cols
                    if u > reveal + 0.02:
                        continue
                    speed = 0.25 if finished else 0.06
                    col = grad(u * 0.85 - t * speed, cyclic=True)
                    d = abs(u - sweep - r * 0.025)
                    if d < 0.07:
                        col = mix(col, (255, 255, 255), (1 - d / 0.07) * 0.8)
                    ch = "██"
                    if reveal < 1 and u > reveal - 0.05:  # bord de l'apparition : grésillement
                        ch = random.choice(["▓▓", "▒▒", "░▓"])
                        col = mix(col, (255, 255, 255), 0.5)
                    cv.put(x0 + c * pw, y + r, ch, col)
            return 6
        # petit format : deux rangées de pixels par ligne de texte
        for ry in range(3):
            for c in range(cols):
                top = LOGO[ry * 2][c] == "#"
                bot = ry * 2 + 1 < 5 and LOGO[ry * 2 + 1][c] == "#"
                if not (top or bot) or c / cols > reveal:
                    continue
                ch = "█" if top and bot else ("▀" if top else "▄")
                col = grad(c / cols * 0.85 - t * 0.06, cyclic=True)
                d = abs(c / cols - sweep)
                if d < 0.07:
                    col = mix(col, (255, 255, 255), (1 - d / 0.07) * 0.8)
                cv.put(x0 + c, y + ry, ch, col)
        return 3

    def panel(self, cv, x, y, w, h, title, right=""):
        cv.fill(x, y, w, h, PANEL)
        edge = LINE
        cv.put(x, y, G["tl"] + "─" * (w - 2) + G["tr"], edge, PANEL)
        cv.put(x, y + h - 1, G["bl"] + "─" * (w - 2) + G["br"], edge, PANEL)
        for yy in range(y + 1, y + h - 1):
            cv.put(x, yy, "│", edge, PANEL)
            cv.put(x + w - 1, yy, "│", edge, PANEL)
        cv.put(x + 2, y, f" {title} ", MUTED, PANEL, 1)
        if right:
            cv.put(x + w - len(right) - 4, y, f" {right} ", DIM, PANEL)

    def draw_steps(self, cv, x, y, w, h, t):
        s = self.s
        n = len(s.steps)
        done = sum(1 for st in s.steps if st.status not in ("pending", "run"))
        self.panel(cv, x, y, w, h, "Étapes", f"{done}/{n}")
        rows = h - 2
        first = 0
        if n > rows:
            first = min(max(0, s.index - rows // 2), n - rows)
        for i in range(first, min(n, first + rows)):
            st = s.steps[i]
            yy = y + 1 + i - first
            name_w = w - 12
            if st.status == "run":
                glow = mix(PANEL, grad((t * 0.3) % 1, cyclic=True), 0.10 + 0.06 * math.sin(t * 4))
                cv.fill(x + 1, yy, w - 2, 1, glow)
                cv.put(x + 1, yy, "▌", grad((t * 0.3) % 1, cyclic=True), glow)
                spin = G["spin"][int(t * 12) % len(G["spin"])]
                cv.put(x + 3, yy, spin, grad(0.45), PANEL, 1)
                cv.put(x + 5, yy, fit(st.title, name_w), TEXT, PANEL, 1)
                cv.put(x + w - 8, yy, f"{duration(st.took):>6}", MUTED, PANEL)
            else:
                icon = G[st.status]
                # petit éclair de couleur pendant 1 s quand l'étape vient de finir
                if st.t1 and st.status == "ok" and time.time() - st.t1 < 1.0:
                    k2 = 1 - (time.time() - st.t1)
                    cv.fill(x + 1, yy, w - 2, 1, mix(PANEL, GREEN, 0.22 * k2))
                cv.put(x + 3, yy, icon, STATUS_COLOR[st.status], None, 1)
                color = DIM if st.status in ("pending", "skip") else (MUTED if st.status == "ok" else STATUS_COLOR[st.status])
                cv.put(x + 5, yy, fit(st.title, name_w), color, PANEL)
                if st.t1 and st.took >= 1 and st.status != "skip":
                    cv.put(x + w - 8, yy, f"{duration(st.took):>6}", DIM, PANEL)

    def draw_bar(self, cv, x, y, w, frac, t, rows=1, indet=False, pulse=False, bg=PANEL):
        if w <= 0:
            return
        filled = frac * w
        full = int(filled)
        rem = filled - full
        shimmer = ((t * 0.55) % 1.5 - 0.25) * max(filled, 1)
        comet = None
        if indet:
            lo = full if pulse else 0
            span = max(1, w - lo)
            comet = lo + (math.sin(t * 1.7) * 0.5 + 0.5) * (span - 1)
        for i in range(w):
            col = grad(i / max(1, w - 1))
            if i < full and not (indet and not pulse):
                d = abs(i - shimmer)
                if d < 5:
                    col = mix(col, (255, 255, 255), 0.4 * (1 - d / 5))
                if i == full - 1 and frac < 1:
                    col = mix(col, (255, 255, 255), 0.45)
                cell = ("█", col, bg)
            elif i == full and rem > 0 and not indet:
                k = int(rem * 8)
                ch = G["eighths"][k]
                cell = (ch, mix(col, (255, 255, 255), 0.45), TRACK) if ch.strip() else ("█", TRACK, bg)
            else:
                cell = ("█", TRACK, bg)
                if comet is not None and i >= (full if pulse else 0):
                    d = abs(i - comet)
                    if d < 9:
                        cell = ("█", mix(TRACK, col, (1 - d / 9) ** 1.5), bg)
            for r in range(rows):
                cv.put(x + i, y + r, cell[0], cell[1], cell[2])

    def draw_detail(self, cv, x, y, w, h, t):
        s = self.s
        st = s.step
        if self.done_at is not None:
            return self.draw_summary(cv, x, y, w, h, t)
        self.panel(cv, x, y, w, h, "En cours", f"étape {s.index + 1} sur {len(s.steps)}" if st else "")
        if not st:
            cv.put(x + 3, y + 2, "Préparation…", MUTED, PANEL)
            return
        iw = w - 6
        ix = x + 3
        cv.put(ix, y + 2, fit(st.title, iw), TEXT, PANEL, 1)
        cv.put(ix, y + 3, fit(s.label or st.desc, iw), MUTED, PANEL)
        # grande barre
        pct = "" if s.indet and not s.pulse else f"{s.frac * 100:5.1f} %".replace(".", ",")
        if s.indet and s.pulse:
            pct = f"{s.frac * 100:5.1f} %".replace(".", ",")
        bw = iw - 10
        self.draw_bar(cv, ix, y + 5, bw, s.frac, t, rows=2, indet=s.indet, pulse=s.pulse)
        if pct:
            cv.put(ix + bw + 2, y + 5, pct.strip().rjust(8), TEXT, PANEL, 1)
        else:
            cv.put(ix + bw + 2, y + 5, "en cours".rjust(8), MUTED, PANEL)
        # chiffres
        cols = []
        if s.bytes_total:
            cols.append(("Téléchargé", f"{size(s.bytes_done)} sur {size(s.bytes_total)}"))
        elif s.bytes_done:
            cols.append(("Reçu", size(s.bytes_done)))
        if s.items_total:
            cols.append((s.items_name.capitalize(), f"{s.items_done} sur {s.items_total}"))
        live = s.speed > 0 and time.time() - s.speed_at < 4
        if live:
            cols.append(("Débit", size(s.speed) + "/s"))
        eta = s.eta()
        cols.append(("Temps restant", duration(eta) if eta is not None else "—"))
        cols.append(("Écoulé", duration(st.took)))
        widths = [max(len(a), len(b)) + 4 for a, b in cols]
        while len(cols) > 2 and sum(widths) > iw:  # écran étroit : on garde les plus utiles
            drop = 1 if len(cols) > 3 else 0
            cols.pop(drop)
            widths.pop(drop)
        cx = ix
        for (lab, val), cw in zip(cols, widths):
            cv.put(cx, y + 8, fit(lab, cw - 2), DIM, PANEL)
            cv.put(cx, y + 9, fit(val, cw - 2), TEXT, PANEL, 1)
            cx += cw
        # courbe de débit
        top = y + 11
        if h >= 18 and s.hist and max(s.hist) > 0:
            self.draw_spark(cv, ix, top, iw, list(s.hist))
            top += 4
        # journal
        room = y + h - 2 - top
        if room >= 2:
            cv.put(ix, top, "Journal", DIM, PANEL)
            lines = list(s.lines)[-(room - 1):]
            for i, ln in enumerate(lines):
                fade = 0.35 + 0.65 * (i + 1) / len(lines)
                cv.put(ix, top + 1 + i, "›", mix(PANEL, grad(0.4), fade), PANEL)
                cv.put(ix + 2, top + 1 + i, fit(ln, iw - 2), mix(PANEL, MUTED, fade), PANEL)

    def draw_spark(self, cv, x, y, w, hist):
        vals = hist[-w:]
        peak = max(vals) or 1
        cv.put(x, y, "Débit", DIM, PANEL)
        top = f"max {size(peak)}/s"
        cv.put(x + w - len(top), y, top, DIM, PANEL)
        levels = len(G["spark"]) - 1
        for i, v in enumerate(vals):
            lv = int(round(v / peak * levels * 2))
            col = grad(i / max(1, len(vals) - 1))
            hi, lo = max(0, lv - levels), min(levels, lv)
            cv.put(x + i, y + 2, G["spark"][lo] if lo else " ", col, PANEL)
            if hi:
                cv.put(x + i, y + 1, G["spark"][hi], col, PANEL)

    def draw_summary(self, cv, x, y, w, h, t):
        import textwrap
        s = self.s
        ok = not s.critical
        self.panel(cv, x, y, w, h, "Terminé" if ok else "Interrompu", time.strftime("%H:%M", time.localtime(s.finished_at)))
        ix, iw = x + 3, w - 6
        if ok:
            title, col = WORDS["done_title"], grad((t * 0.25) % 1, cyclic=True)
            msg = WORDS["done_msg"]
        else:
            title, col = WORDS["fail_title"], RED
            msg = WORDS["fail_msg"]
        cv.put(ix, y + 2, title, col, PANEL, 1)
        yy = y + 3
        for ln in textwrap.wrap(msg, iw)[:2]:
            cv.put(ix, yy, ln, MUTED, PANEL)
            yy += 1
        # chiffres
        yy += 1
        done = sum(1 for st in s.steps if st.status in ("ok", "skip"))
        figs = [(size(s.downloaded) if s.downloaded else "rien", "téléchargés"),
                (duration(s.finished_at - s.started), "de bout en bout"),
                (f"{done} sur {len(s.steps)}", "étapes sans souci")]
        fx = ix
        for big, small in figs:
            cv.put(fx, yy, big, TEXT, PANEL, 1)
            cv.put(fx, yy + 1, small, DIM, PANEL)
            fx += max(len(big), len(small)) + 6
        yy += 3
        # ce qui demande un œil
        todo = [st for st in s.steps if st.status in ("fail", "warn")]
        limit = y + h - 4
        if todo and yy < limit:
            cv.put(ix, yy, "À regarder" if ok else "À corriger", MUTED, PANEL, 1)
            yy += 1
            for st in sorted(todo, key=lambda z: z.status != "fail"):
                if yy >= limit:
                    break
                cv.put(ix, yy, G[st.status], STATUS_COLOR[st.status], PANEL, 1)
                cv.put(ix + 2, yy, fit(st.title, iw - 2), STATUS_COLOR[st.status], PANEL, 1)
                yy += 1
                for ln in textwrap.wrap(st.detail, iw - 2):
                    if yy >= limit:
                        break
                    cv.put(ix + 2, yy, ln, MUTED, PANEL)
                    yy += 1
                yy += 1
        elif yy < limit:
            cv.put(ix, yy, "Rien à signaler : tout s'est bien passé.", MUTED, PANEL)
        if "--sans-question" not in ARGS:
            keys = [("Entrée", "lancer l'IA maintenant"), ("Échap", "fermer")] if ok else [("Entrée", "fermer")]
            kx = ix
            for k, lab in keys:
                cv.put(kx, y + h - 2, f" {k} ", BG, grad(0.35), 1)
                cv.put(kx + len(k) + 3, y + h - 2, lab, TEXT, PANEL)
                kx += len(k) + len(lab) + 7

    # ---------- écrans de configuration ----------
    def draw_config(self, cv, x, y, w, h, left_w, t):
        import textwrap
        cfg = self.s.config
        menu = cfg.get("menu")
        self.panel(cv, x, y, left_w, h, "Configuration")
        if menu:
            for k, pg in enumerate(menu.pages):
                yy = y + 2 + k * 2
                if yy >= y + h - 1:
                    break
                cur = k == menu.i
                done = k < menu.i
                if cur:
                    cv.put(x + 1, yy, "▌", grad((t * 0.3) % 1, cyclic=True), PANEL)
                mark = G["ok"] if done else f"{k + 1}"
                cv.put(x + 3, yy, mark, GREEN if done else (grad(0.45) if cur else DIM), PANEL, 1)
                cv.put(x + 6, yy, fit(pg["title"], left_w - 8), TEXT if cur else (MUTED if done else DIM), PANEL, 1 if cur else 0)
        rx, rw = x + left_w + 2, w - left_w - 2
        if cfg.get("detecting") or not menu:
            self.panel(cv, rx, y, rw, h, "Détection")
            spin = G["spin"][int(t * 12) % len(G["spin"])]
            cv.put(rx + 3, y + 2, spin + "  Je regarde ta carte graphique, ta mémoire et ce qui est déjà installé…", MUTED, PANEL)
            return
        pg = menu.page
        self.panel(cv, rx, y, rw, h, pg["title"], f"{menu.i + 1} sur {len(menu.pages)}")
        ix, iw = rx + 3, rw - 6
        yy = y + 2
        for ln in textwrap.wrap(pg.get("help", ""), iw)[:2]:
            cv.put(ix, yy, ln, MUTED, PANEL)
            yy += 1
        yy += 1
        bottom = y + h - 2
        if pg["kind"] == "info":
            self.draw_machine(cv, ix, yy, iw, bottom, cfg["mach"])
            return
        if pg["kind"] == "confirm":
            for lab, val in menu_summary(menu, cfg["mach"]):
                if yy >= bottom - 3:
                    break
                cv.put(ix, yy, lab, DIM, PANEL)
                lines = textwrap.wrap(val, iw - 16) or [""]
                for k, ln in enumerate(lines[:2]):
                    cv.put(ix + 16, yy + k, ln, TEXT, PANEL, 1 if k == 0 else 0)
                yy += len(lines[:2]) + 1
            cta = "  Entrée  lancer l'installation  "
            cv.put(ix, bottom - 1, cta, BG, grad((t * 0.2) % 1, cyclic=True), 1)
            return
        if pg["id"] == "model":
            cx = ix
            for key, lab in (("uncensored", "Non censurés"), ("official", "Officiels"), ("all", "Tous")):
                on = pg["filter"] == key
                cv.put(cx, yy, f" {lab} ", BG if on else MUTED, grad(0.35) if on else mix(PANEL, TEXT, 0.08), 1 if on else 0)
                cx += len(lab) + 3
            cv.put(cx + 1, yy, "Tab pour changer", DIM, PANEL)
            yy += 2
        items = pg["items"]
        sel = pg.get("sel", 0)
        detail_rows = 3
        room = max(1, bottom - yy - detail_rows - 1)
        first = min(max(0, sel - room // 2), max(0, len(items) - room))
        for k in range(first, min(len(items), first + room)):
            it = items[k]
            cur = k == sel
            row_bg = mix(PANEL, grad(0.4), 0.16) if cur else PANEL
            cv.put(ix - 1, yy, " " * (iw + 2), TEXT, row_bg)
            if cur:
                cv.put(ix - 1, yy, "▌", grad((t * 0.3) % 1, cyclic=True), row_bg)
            if pg["kind"] == "multi":
                box = "[" + ("■" if it["on"] else " ") + "]"
                cv.put(ix + 1, yy, box, grad(0.45) if it["on"] else DIM, row_bg, 1)
            else:
                cv.put(ix + 1, yy, "●" if cur else "○", grad(0.45) if cur else DIM, row_bg, 1)
            label = it.get("custom") or it["label"]
            if menu.typing is not None and cur:
                label = menu.typing + ("▏" if int(t * 2) % 2 == 0 else " ")
            cv.put(ix + 5, yy, fit(label, iw - 34), TEXT if cur else MUTED, row_bg, 1 if cur else 0)
            right = ix + iw
            if it.get("badge"):
                col = {"gpu": GREEN, "mixte": AMBER, "trop": RED}.get(it.get("level", ""), DIM)
                right -= len(it["badge"])
                cv.put(right, yy, it["badge"], col, row_bg)
            if it.get("size"):
                txt = f"{it['size']:g} Go"
                right -= len(txt) + 3
                cv.put(right, yy, txt, DIM, row_bg)
            if it.get("best"):
                right -= 13
                cv.put(right, yy, " recommandé ", BG, grad(0.25), 1)
            elif it.get("have"):
                right -= 10
                cv.put(right, yy, " déjà là ", BG, GREEN, 1)
            yy += 1
        it = items[sel] if items else {}
        dy = bottom - detail_rows + 1
        cv.put(ix, dy - 1, "─" * iw, LINE, PANEL)
        text = pg.get("error") or it.get("detail", "")
        for k, ln in enumerate(textwrap.wrap(text, iw)[:detail_rows - 1]):
            cv.put(ix, dy + k, ln, RED if pg.get("error") else MUTED, PANEL)

    def draw_machine(self, cv, ix, yy, iw, bottom, m):
        rows = [("Carte graphique", m["gpu"] or "non détectée (NVIDIA)"),
                ("Mémoire graphique", f"{m['vram']:.0f} Go" if m["vram"] else "—"),
                ("Mémoire vive", f"{m['ram']:.0f} Go" + (f" ({m['ram_detail']})" if m.get("ram_detail") else "")),
                ("Processeur", (m["cpu"] or "?") + (f", {m['cores']} cœurs" if m.get("cores") else "")),
                ("Système", m.get("os") or "?"),
                ("Disques", "   ".join(f"{d['path'].rstrip(chr(92))} {size(d['free'])} libres" for d in m["drives"][:4]) or "?")]
        half = iw // 2
        for lab, val in rows:
            if yy >= bottom:
                return
            cv.put(ix, yy, lab, DIM, PANEL)
            cv.put(ix + 20, yy, fit(val, iw - 20), TEXT, PANEL, 1)
            yy += 1
        yy += 1
        if yy < bottom:
            cv.put(ix, yy, "Programmes", MUTED, PANEL, 1)
            yy += 1
        comps = m["components"]
        for k, c in enumerate(comps):
            col_x = ix + (k % 2) * half
            row_y = yy + k // 2
            if row_y >= bottom:
                break
            ok = c["status"] == "ok"
            cv.put(col_x, row_y, G["ok"] if ok else "!", GREEN if ok else AMBER, PANEL, 1)
            cv.put(col_x + 2, row_y, fit(c["name"], 15), TEXT, PANEL)
            cv.put(col_x + 18, row_y, fit((c["version"] if ok else c["status"]) or "", half - 19), DIM if ok else AMBER, PANEL)

    def draw_keys(self, cv, x, y, w):
        menu = (self.s.config or {}).get("menu")
        cv.put(x, y, "─" * w, LINE)
        if not menu:
            return
        pg = menu.page
        keys = [("↑↓", "choisir"), ("Entrée", "valider")]
        if pg["kind"] == "multi":
            keys.insert(1, ("Espace", "cocher"))
        if pg["id"] == "model":
            keys.append(("Tab", "non censurés / officiels / tous"))
        if menu.i:
            keys.append(("Échap", "revenir"))
        keys.append(("Ctrl+C", "quitter"))
        kx = x
        for k, lab in keys:
            cv.put(kx, y + 2, f" {k} ", BG, mix(PANEL, TEXT, 0.75), 1)
            cv.put(kx + len(k) + 3, y + 2, lab, MUTED)
            kx += len(k) + len(lab) + 6

    def draw_footer(self, cv, x, y, w, t):
        s = self.s
        frac = 1.0 if self.done_at else s.overall()
        cv.put(x, y, "─" * w, LINE)
        cv.put(x, y + 1, "Progression totale", MUTED, None, 1)
        el = (s.finished_at or time.time()) - s.started
        right = f"écoulé {duration(el)}"
        eta = None if self.done_at else s.overall_eta()
        if eta is not None and s.index >= 1 and s.eta() is not None:
            right += f"      reste environ {duration(eta)}"
        cv.put(x + w - len(right), y + 1, right, DIM)
        pct = f"{int(frac * 100)} %"
        self.draw_bar(cv, x, y + 2, w - 8, frac, t, bg=BG)
        cv.put(x + w - len(pct), y + 2, pct, TEXT, None, 1)
        hint = WORDS["hint"]
        if not self.done_at:
            # une ligne qui vit : le rappel (Ctrl+C) puis des astuces, tapées lettre par lettre
            items = [hint] + list(WORDS.get("tips") or [])
            i = int(t / 7) % len(items)
            age = t % 7
            line = items[i]
            shown = line[:int(age * 45)] if i and age < 6.2 else line
            fade = 1.0 if age < 6.3 else max(0.0, (7 - age) / 0.7)
            col = DIM if i == 0 else mix(BG, grad(0.35 + 0.2 * math.sin(t)), 0.85 * fade)
            cv.put(x, y + 3, fit(shown, w), col)

    def draw_sparkles(self, cv, t):
        if self.done_at is None or t - self.done_at > 3.5:
            return
        if not self.sparkles:
            width = len(LOGO[0]) * 2
            x0 = max(1, (cv.w - width) // 2)
            for _ in range(70):
                self.sparkles.append((x0 - 6 + random.random() * (width + 12), random.random() * 8,
                                      random.random() * 0.8, random.choice("·+*✦" if RICH else "·+*°"),
                                      random.random()))
        for sx, sy, delay, ch, hue in self.sparkles:
            age = t - self.done_at - delay
            if 0 < age < 2.2:
                fade = 1 - age / 2.2
                yy, xx = max(0, int(sy - age * 1.2)), int(sx)
                if 0 <= xx < cv.w and yy < cv.h and cv.cells[yy][xx][0] == " ":
                    cv.put(xx, yy, ch, mix(BG, grad(hue), fade))

    # -------- boucle --------
    def paint(self, out):
        w, h = shutil.get_terminal_size((118, 40))
        w = max(40, w - 1)  # jamais la dernière colonne : évite les retours à la ligne parasites
        h = max(16, h)
        if (w, h) != self.size:
            self.size = (w, h)
            self.prev = None
            out.write("\x1b[0m\x1b[2J")
        cv = self.frame(w, h - 1)
        out.write(diff(self.prev, cv))
        out.flush()
        self.prev = cv
        if SNAP_DIR:
            self.snap_n += 1
            if self.snap_n % 5 == 0:
                Path(SNAP_DIR).mkdir(parents=True, exist_ok=True)
                with open(Path(SNAP_DIR) / f"f{self.snap_n:05d}.ans", "w", encoding="utf-8") as f:
                    f.write(diff(None, cv))


# ======================================================================
#  Terminal
# ======================================================================

class Terminal:
    def __init__(self):
        self.ok = sys.stdout.isatty() and "--simple" not in ARGS
        self._modes = None
        if self.ok and IS_WIN:
            self.ok = self._enable_windows()
        if self.ok:
            try:
                sys.stdout.reconfigure(encoding="utf-8", errors="replace")
            except Exception:
                pass

    def _enable_windows(self):
        import ctypes
        from ctypes import wintypes
        k = ctypes.windll.kernel32
        try:
            k.SetConsoleOutputCP(65001)
            out, inp = k.GetStdHandle(-11), k.GetStdHandle(-10)
            m_out, m_in = wintypes.DWORD(), wintypes.DWORD()
            if not k.GetConsoleMode(out, ctypes.byref(m_out)):
                return False
            k.GetConsoleMode(inp, ctypes.byref(m_in))
            self._modes = (out, m_out.value, inp, m_in.value)
            # 0x4 : séquences VT ; 0x8 : pas de retour à la ligne automatique
            if not k.SetConsoleMode(out, m_out.value | 0x0001 | 0x0004 | 0x0008):
                if not k.SetConsoleMode(out, m_out.value | 0x0001 | 0x0004):
                    return False
            # Sans « édition rapide », un clic dans la fenêtre ne met plus l'installation en pause
            k.SetConsoleMode(inp, (m_in.value | 0x0080) & ~0x0040)
            return True
        except Exception:
            return False

    def enter(self):
        sys.stdout.write("\x1b[?1049h\x1b[?25l\x1b[2J")
        sys.stdout.flush()

    def leave(self):
        sys.stdout.write("\x1b[0m\x1b[?25h\x1b[?1049l")
        sys.stdout.flush()
        if self._modes and IS_WIN:
            import ctypes
            out, mo, inp, mi = self._modes
            ctypes.windll.kernel32.SetConsoleMode(out, mo)
            ctypes.windll.kernel32.SetConsoleMode(inp, mi)

    @staticmethod
    def title(text):
        sys.stdout.write(f"\x1b]0;{text}\x07")


class LiveUI:
    """Affichage plein écran, redessiné ~12 fois par seconde dans un fil à part."""

    def __init__(self, state, term):
        self.s, self.term = state, term
        self.screen = Screen(state)
        self.stop = threading.Event()
        self.lock = threading.Lock()
        self.thread = threading.Thread(target=self._loop, daemon=True)

    def start(self):
        self.term.enter()
        self.thread.start()

    def _loop(self):
        last_hist = last_title = 0.0
        while not self.stop.is_set():
            now = time.time()
            with self.s.lock:
                if now - last_hist >= 0.5:
                    last_hist = now
                    if self.s.step and self.s.step.status == "run" and (self.s.bytes_done or self.s.speed):
                        live = now - self.s.speed_at < 4
                        self.s.hist.append(self.s.speed if live else 0.0)
            with self.lock:
                try:
                    if now - last_title >= 1:
                        last_title = now
                        pct = 100 if self.screen.done_at else int(self.s.overall() * 100)
                        Terminal.title(f"{WORDS['window']} - {pct} %")
                    self.screen.paint(sys.stdout)
                except Exception as exc:
                    log(f"affichage : {exc}")
            time.sleep(1 / (20 if RICH else 12))

    def finish(self):
        self.screen.done_at = time.time() - self.screen.t0

    def close(self):
        self.stop.set()
        self.thread.join(timeout=1)
        with self.lock:
            self.term.leave()


class PlainUI:
    """Affichage ligne par ligne, si le terminal ne sait pas dessiner (ou avec --simple)."""

    def __init__(self, state):
        self.s = state
        self.stop = threading.Event()
        self.thread = threading.Thread(target=self._loop, daemon=True)
        self.seen = {}

    def start(self):
        print("\n  AGENT IA  -  installation\n")
        self.thread.start()

    def _loop(self):
        last = ""
        while not self.stop.is_set():
            with self.s.lock:
                for i, st in enumerate(self.s.steps):
                    prev = self.seen.get(i, "pending")
                    if st.status != prev:
                        self.seen[i] = st.status
                        if prev == "pending":
                            print(f"  [{i + 1:2d}/{len(self.s.steps)}] {st.title}")
                        if st.status not in ("run", "pending"):
                            print(f"         {G[st.status]} {st.detail}")
                st = self.s.step
                if st and st.status == "run":
                    eta = self.s.eta()
                    bar = "#" * int(self.s.frac * 30) + "-" * (30 - int(self.s.frac * 30))
                    line = f"         [{bar}] {int(self.s.frac * 100):3d} %  {fit(self.s.label, 50)}"
                    if eta is not None:
                        line += f"  reste {duration(eta)}"
                    if line != last:
                        last = line
                        print(line)
            time.sleep(3)

    def finish(self):
        pass

    def close(self):
        self.stop.set()
        time.sleep(0.1)


# ======================================================================
#  Les étapes
# ======================================================================

def venv_python():
    if os.environ.get("AGENT_VENV_PY"):
        return Path(os.environ["AGENT_VENV_PY"])
    return ROOT / "venv" / ("Scripts/python.exe" if IS_WIN else "bin/python")


def wait_ollama(seconds=20):
    """Attend qu'Ollama réponde (il peut redémarrer pendant un long téléchargement)."""
    end = time.time() + seconds
    while time.time() < end:
        if http_json("/api/tags", timeout=3) is not None:
            return True
        time.sleep(1)
    return False


def ollama_models():
    data = http_json("/api/tags", timeout=4)
    if not data:
        return None
    return {m.get("name", "") for m in data.get("models", [])}


def model_present(models, name):
    low = {m.lower() for m in (models or ())}
    return name.lower() in low or f"{name.lower()}:latest" in low


# Choix faits dans les écrans de configuration (ou valeurs par défaut en mode express)
CHOICES = {"model": MAIN_MODEL, "model_title": "Qwen 3.8 27B", "model_size": 14, "mode": "app",
           "data_dir": "", "options": {"docker": True, "mcp": True, "chromium": True, "browser_use": False},
           "components": ["fenetre", "documents", "voix", "navigateur"]}


def _components_module():
    sys.path.insert(0, str(ROOT / "backend"))
    from tools import py_components
    return py_components


def _tier_module():
    sys.path.insert(0, str(ROOT / "backend"))
    from tools import machine_tier
    return machine_tier


def machine_env() -> dict:
    """Réglages d'Ollama pour CE PC (mémoire graphique, RAM), et non une recette unique."""
    t = _tier_module()
    try:
        m = detect_machine()
        d = t.detect([{"mem_total_mb": m["vram"] * 1024}], m["ram"], m["cores"])
        log(f"profil de la machine : {d['tier']} ({d['why']})")
        return t.ollama_env(d["tier"], d["gpus"], t.reserve_for(m["vram"]))
    except Exception as exc:  # noqa: BLE001
        log(f"profil de la machine : {exc}")
        return t.ollama_env("standard")


def _languages_module():
    import importlib.util
    spec = importlib.util.spec_from_file_location("languages", ROOT / "backend" / "tools" / "languages.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def sync_languages(ids=None):
    """Enregistre les langages choisis (None : garde le choix précédent, ou ceux par défaut) et prépare
    les listes lues par le Dockerfile de la sandbox."""
    lang = _languages_module()
    if ids is not None:
        lang.save(list(ids), ROOT)
    else:
        lang.sync(ROOT)
    return lang.selected(ROOT)


BUILD_TIMES = {     # part de l'étape, puis durée de chaque instruction du Dockerfile et de l'enregistrement final
    "local-agent-sandbox": ((0.0, 0.3), (4, 15, 9, 22, 1, 2, 1, 1, 1, 1, 24)),
    "local-agent-vm-desktop": ((0.3, 1.0), (2, 106, 1, 25, 1, 1, 1, 1, 1, 1, 1, 71)),
}


def build_label(cmd):
    """Une instruction de Dockerfile en français : « RUN apt-get update && … » ne dit rien à personne."""
    for key, text in (("FROM", "système de base"), ("playwright", "navigateur"), ("code --", "extensions de VS Code"), ("microsoft", "VS Code"),
                      ("apt-get", "programmes Linux"), ("pip install", "bibliothèques Python"), ("npm", "outils JavaScript"),
                      ("langages", "langages de programmation"), ("COPY", "copie des réglages")):
        if key in cmd:
            return text
    return "réglages"


def build_plan():
    models = ollama_models() or set()
    opt = CHOICES["options"]
    docker = which("docker")
    venv = venv_python().exists()

    def w(present, small, big):
        return small if present else big

    return [
        Step("machine", "Ta machine", "Mémoire, carte graphique et place libre", 2),
        Step("donnees", "Emplacement des données", "Dossier choisi pour tes données et tes modèles", 3),
        Step("python", "Python", "Le moteur de l'interface et de l'IA", 1, critical=True),
        Step("git", "Git", "Pour installer des plugins depuis GitHub", w(which("git"), 1, 45)),
        Step("ollama", "Ollama", "Le moteur qui fait tourner le modèle", w(which("ollama"), 1, 90), critical=True),
        Step("docker", "Docker Desktop", "Sandbox isolée et bureau virtuel (optionnel)",
             w(docker or not opt["docker"], 1, 240)),
        Step("node", "Node.js et uv", "Serveurs MCP et intégrations (optionnel)",
             w((which("npx") and which("uvx")) or not opt["mcp"], 1, 90)),
        Step("reglages", "Réglages d'Ollama", "Flash attention et cache q8_0 pour un long contexte", 8, critical=True),
        Step("modele", "Modèle principal", f"{CHOICES['model_title']}, environ {CHOICES['model_size']:g} Go",
             w(model_present(models, CHOICES["model"]) or not CHOICES["model"], 2, int(CHOICES["model_size"] * 38)),
             critical=bool(CHOICES["model"])),
        Step("embed", "Modèle de mémoire", "nomic-embed-text, environ 270 Mo",
             w(model_present(models, EMBED_MODEL), 1, 15)),
        Step("libs", "Cœur de NoctysAI", "Bibliothèques Python essentielles, installées en parallèle avec uv", w(venv, 6, 35),
             critical=True),
        Step("composants", "Composants choisis", ", ".join(_components_module().COMPONENTS[k]["label"] for k in CHOICES.get("components", [])
                                                            if k in _components_module().COMPONENTS) or "aucun",
             max(1, sum(_components_module().COMPONENTS[k]["mb"] for k in CHOICES.get("components", []) if k in _components_module().COMPONENTS) // 8)),
        Step("chromium", "Navigateur de l'IA", "Chromium sans fenêtre, téléchargé en arrière-plan", 1),
        Step("images", "Sandbox et bureau virtuel", "Construction des images Docker",
             290 if docker and opt["docker"] and not opt.get("images_later") else 1),
        Step("icone", "Icône sur le bureau", "Raccourci « NoctysAI »", 2),
        Step("inscription", "Inscription dans Windows", "Paramètres → Applications, avec désinstallation propre", 1),
    ]


class Installer:
    def __init__(self, state):
        self.s = state
        self.py = venv_python()
        self.env_ok = False
        self.ollama_up = False

    # ---------- outils communs ----------
    def winget(self, pkg, label):
        """Installe avec winget en lisant sa barre (octets ou pourcentage)."""
        s = self.s
        if not which("winget"):
            return False, "winget indisponible"
        s.wait(f"Téléchargement de {label} avec winget…")
        phase = {"dl": False}

        def on(line):
            if not re.search(r"\d\s*%|/\s*[\d.,]+\s*[KMG]i?[BbOo]", line):
                s.line(line)
            m = re.search(r"([\d.,]+)\s*(KB|MB|GB|Ko|Mo|Go|KiB|MiB|GiB)\s*/\s*([\d.,]+)\s*(KB|MB|GB|Ko|Mo|Go|KiB|MiB|GiB)",
                          line, re.I)
            if m:
                done, total = to_bytes(m.group(1), m.group(2)), to_bytes(m.group(3), m.group(4))
                if total:
                    phase["dl"] = True
                    s.progress(frac=0.8 * done / total, bytes_done=done, bytes_total=total,
                               label=f"Téléchargement de {label}")
                    if done >= total:
                        s.wait(f"Installation de {label} (Windows peut demander une autorisation)…")
                return
            m = re.search(r"(\d{1,3}(?:[.,]\d)?)\s?%", line)
            if m:
                pct = float(m.group(1).replace(",", "."))
                s.progress(frac=0.8 * pct / 100, label=f"Téléchargement de {label}")
                if pct >= 100:
                    s.wait(f"Installation de {label} (Windows peut demander une autorisation)…")
                return
            low = line.lower()
            if any(k in low for k in ("install", "démarrage", "starting package")):
                s.wait(f"Installation de {label} (Windows peut demander une autorisation)…")

        code = run(["winget", "install", "-e", "--id", pkg, "--accept-package-agreements",
                    "--accept-source-agreements", "--silent", "--disable-interactivity"], on)
        refresh_path()
        # 0x8A15002B : déjà installé, rien à mettre à jour
        ok = code == 0 or code in (-1978335189, 2316632107)
        if ok:
            s.progress(frac=1.0)
        return ok, f"code {code}"

    def pip(self, args, what):
        """pip avec une vraie progression : nombre de paquets + octets du fichier en cours."""
        s = self.s
        raw = self.pip_raw
        report = Path(tempfile.gettempdir()) / f"agent-pip-{os.getpid()}.json"
        # 1. Ce qu'il y a vraiment à installer (pip le calcule sans rien installer)
        s.wait(f"Analyse de {what}…")
        found = {"n": 0}

        def on_dry(line):
            m = re.match(r"(Collecting|Requirement already satisfied:)\s+(\S+)", line)
            if m:
                found["n"] += 1
                s.say(f"Analyse des dépendances : {found['n']} paquets vus ({m.group(2)})")
            s.line(line)

        todo = []
        if run([self.py, "-m", "pip", "install", *args, "--dry-run", "--report", report,
                "--disable-pip-version-check", "--progress-bar", "off"], on_dry) == 0:
            try:
                data = json.loads(report.read_text(encoding="utf-8"))
                todo = [i.get("metadata", {}).get("name", "?") for i in data.get("install", [])]
            except (OSError, ValueError):
                todo = []
        try:
            report.unlink()
        except OSError:
            pass
        n = len(todo)
        if n == 0 and found["n"]:
            s.progress(frac=1.0, items_done=found["n"], items_total=found["n"], items_name="paquets")
            return 0, [], 0
        # 2. Installation, en suivant chaque téléchargement
        st = {"files": 0, "done_bytes": 0.0, "cur": 0.0, "cur_total": 0.0, "name": "", "pending": False}
        total_n = max(1, n)
        errors = []

        def push():
            cur = st["cur"] / st["cur_total"] if st["cur_total"] else 0.0
            frac = 0.85 * min(1.0, (st["files"] + cur) / total_n)
            s.progress(frac=frac, bytes_done=st["done_bytes"] + st["cur"], items_done=st["files"],
                       items_total=n or None, items_name="paquets")

        def on(line):
            m = re.match(r"Progress (\d+) of (\d+)", line)
            if m:
                st["cur"], st["cur_total"] = float(m.group(1)), float(m.group(2))
                push()
                return
            s.line(line)
            m = re.match(r"Collecting (\S+)", line)
            if m:
                st["name"] = re.split(r"[<>=!~;\[ ]", m.group(1))[0]
                s.say(f"Préparation de {st['name']}")
                return
            m = re.match(r"(Downloading|Using cached) (\S+)(?: \(([\d.,]+) ?(\w+)\))?", line)
            if m:
                # un nouveau fichier commence : le précédent est terminé
                if st["pending"]:
                    st["files"] = min(total_n, st["files"] + 1)
                    st["done_bytes"] += st["cur_total"] or st["cur"]
                st["pending"] = m.group(1) == "Downloading"
                if not st["pending"]:
                    st["files"] = min(total_n, st["files"] + 1)
                st["cur"] = 0.0
                st["cur_total"] = to_bytes(m.group(3), m.group(4)) if m.group(3) and st["pending"] else 0.0
                verb = "Téléchargement" if st["pending"] else "Déjà en cache"
                s.say(f"{verb} : {fit(m.group(2), 60)}" + (f" ({size(st['cur_total'])})" if st["cur_total"] else ""))
                push()
                return
            if line.startswith("Installing collected packages"):
                if st["pending"]:
                    st["done_bytes"] += st["cur_total"] or st["cur"]
                st["pending"] = False
                st["files"] = total_n
                st["cur"] = st["cur_total"] = 0.0
                push()
                s.wait(f"Installation de {n} paquets dans l'environnement (une à deux minutes)…")
                return
            if line.startswith("Successfully installed"):
                s.progress(frac=1.0, items_done=n, items_total=n or None)
                return
            if line.startswith("ERROR"):
                errors.append(line)

        cmd = [self.py, "-m", "pip", "install", *args, "--disable-pip-version-check",
               "--retries", "8", "--timeout", "60", "--progress-bar", "raw" if raw else "off"]
        code = run(cmd, on)
        # Réseau capricieux : pip a déjà réessayé chaque fichier ; on relance encore 2 fois l'ensemble
        net = ("connection", "timed out", "read timed out", "temporary failure", "ssl", "remote end closed", "max retries")
        for attempt in (2, 3):
            if code == 0 or not any(k in " ".join(errors).lower() for k in net):
                break
            for k in range(10 * attempt, 0, -1):
                s.wait(f"Réseau instable : nouvel essai {attempt}/3 dans {k} s…")
                time.sleep(1)
            errors.clear()
            code = run(cmd, on)
        return code, errors, n

    # ---------- 1 ----------
    def step_machine(self):
        s = self.s
        s.begin("machine")
        usable = installed = 0.0
        sticks, slots = [], 0
        if IS_WIN:
            import ctypes

            class MEM(ctypes.Structure):
                _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                            ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                            ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                            ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                            ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]
            m = MEM()
            m.dwLength = ctypes.sizeof(MEM)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m)):
                usable = m.ullTotalPhys / 1024 ** 3
            kb = ctypes.c_ulonglong()
            if ctypes.windll.kernel32.GetPhysicallyInstalledSystemMemory(ctypes.byref(kb)):
                installed = kb.value / 1024 ** 2
            s.say("Lecture des barrettes de mémoire…")
            code, out = capture(["powershell", "-NoProfile", "-Command",
                                 "$m=@(Get-CimInstance Win32_PhysicalMemory|%{[math]::Round($_.Capacity/1GB)});"
                                 "$s=(Get-CimInstance Win32_PhysicalMemoryArray|Measure-Object MemoryDevices -Sum).Sum;"
                                 "($m -join ',')+'|'+$s"])
            if code == 0 and "|" in out:
                a, b = out.splitlines()[-1].split("|", 1)
                sticks = [int(x) for x in a.split(",") if x.strip().isdigit()]
                slots = int(b) if b.strip().isdigit() else 0
        else:
            try:
                for ln in open("/proc/meminfo", encoding="utf-8"):
                    if ln.startswith("MemTotal"):
                        usable = int(ln.split()[1]) / 1024 ** 2
            except OSError:
                pass
        if os.environ.get("AGENT_FAKE_RAM"):  # tests
            usable, installed, sticks, slots = 15.8, 16.0, [8, 8], 4
        s.progress(frac=0.5)
        gpu = ""
        code, out = capture(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"])
        if code == 0 and "," in out:
            name, mem = out.splitlines()[0].split(",", 1)
            try:
                gpu = f"{name.strip().replace('NVIDIA GeForce ', '')} {round(int(mem.strip()) / 1024)} Go"
            except ValueError:
                gpu = name.strip()
        free = shutil.disk_usage(str(Path.home())).free / 1024 ** 3
        ram = round(usable)
        parts = ([gpu] if gpu else []) + [f"{ram} Go de RAM", f"{round(free)} Go libres"]
        s.machine = "   ".join(parts)
        s.progress(frac=1.0)
        if usable and installed >= usable + 6:
            why = (f"{round(installed)} Go installés mais Windows n'en utilise que {ram} "
                   "(réservés par le matériel ou limités par le BIOS)")
            s.line(why)
            s.end("warn", why + ".")
        elif usable and usable < 24:
            s.end("ok", s.machine)
        elif free < 25:
            s.end("warn", f"{round(free)} Go libres : prévois environ 25 Go pour tout installer")
        else:
            s.end("ok", s.machine)

    # ---------- 2 ----------
    def step_python(self):
        s = self.s
        s.begin("python")
        v = sys.version_info
        s.progress(frac=1.0)
        s.end("skip", f"Python {v.major}.{v.minor}.{v.micro} déjà là")

    # ---------- 3 à 6 : programmes ----------
    def step_program(self, key, cmds, pkg, label, url, fail_status, fail_text):
        s = self.s
        s.begin(key)
        if all(which(c) for c in cmds):
            s.progress(frac=1.0)
            return s.end("skip", "déjà installé")
        ok, why = self.winget(pkg, label)
        if ok and all(which(c) for c in cmds):
            return s.end("ok", "installé")
        if ok:
            return s.end("ok", "installé (actif après redémarrage de la session)")
        s.end(fail_status, f"{fail_text} ({why}) : {url}")

    def step_ollama(self):
        """Installe Ollama, ou le met à jour s'il est trop ancien pour Qwen 3.8."""
        s = self.s
        s.begin("ollama")
        if not which("ollama"):
            ok, why = self.winget("Ollama.Ollama", "Ollama")
            if ok and which("ollama"):
                return s.end("ok", "installé")
            if ok:
                return s.end("ok", "installé (actif après redémarrage de la session)")
            return s.end("fail", f"Ollama est indispensable ({why}) : https://ollama.com/download/windows")
        code, out = capture(["ollama", "--version"])
        found = re.search(r"(\d+)\.(\d+)\.(\d+)", out or "")
        version = tuple(int(x) for x in found.groups()) if found else None
        label = ".".join(map(str, version)) if version else "?"
        if version and version >= MIN_OLLAMA:
            s.progress(frac=1.0)
            return s.end("skip", f"Ollama {label} déjà à jour")
        if not version:
            s.progress(frac=1.0)
            return s.end("skip", "déjà installé")
        need = ".".join(map(str, MIN_OLLAMA))
        if not which("winget"):
            return s.end("fail", f"Ollama {label} est trop ancien (il faut {need}) : https://ollama.com/download/windows")
        s.say(f"Ollama {label} est trop ancien pour Qwen 3.8 : mise à jour…")
        code = run(["winget", "upgrade", "-e", "--id", "Ollama.Ollama", "--accept-package-agreements",
                    "--accept-source-agreements", "--silent", "--disable-interactivity"], s.line)
        refresh_path()
        code2, out = capture(["ollama", "--version"])
        found = re.search(r"(\d+)\.(\d+)\.(\d+)", out or "")
        now = tuple(int(x) for x in found.groups()) if found else version
        if now >= MIN_OLLAMA:
            s.progress(frac=1.0)
            return s.end("ok", f"mis à jour : {label} → {'.'.join(map(str, now))}")
        s.end("fail", f"Ollama {label} est trop ancien (il faut {need}) et la mise à jour a échoué : "
                      "https://ollama.com/download/windows")

    def step_node(self):
        s = self.s
        s.begin("node")
        missing = [(c, p, lab) for c, p, lab in (("npx", "OpenJS.NodeJS.LTS", "Node.js"), ("uvx", "astral-sh.uv", "uv"))
                   if not which(c)]
        if not missing:
            s.progress(frac=1.0)
            return s.end("skip", "Node.js et uv déjà installés")
        if not which("winget"):
            return s.end("warn", "winget indisponible : installe Node.js (nodejs.org) et uv si tu veux ces serveurs MCP")
        for i, (c, p, lab) in enumerate(missing):
            self.winget(p, lab)
        still = [lab for c, p, lab in missing if not which(c)]
        if still:
            s.end("warn", "non installé : " + ", ".join(still) + " (seuls les serveurs MCP qui en ont besoin manqueront)")
        else:
            s.end("ok", "Node.js et uv prêts")

    # ---------- 7 ----------
    def step_reglages(self):
        s = self.s
        s.begin("reglages")
        values = machine_env()
        CHOICES["ollama_env"] = dict(values)
        if os.environ.get("OLLAMA_MODELS") and CHOICES.get("data_dir"):
            values["OLLAMA_MODELS"] = os.environ["OLLAMA_MODELS"]  # modèles dans le dossier choisi
        os.environ.update(values)
        if IS_WIN:
            s.say("Enregistrement des réglages dans ton compte Windows…")
            for k, v in values.items():
                capture(["setx", k, v])
            s.progress(frac=0.2)
            s.wait("Redémarrage d'Ollama pour appliquer les réglages…")
            capture(["taskkill", "/F", "/IM", "ollama app.exe"])
            capture(["taskkill", "/F", "/IM", "ollama.exe"])
            time.sleep(2)
            tray = Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Ollama" / "ollama app.exe"
            try:
                if tray.exists():
                    subprocess.Popen([str(tray)], creationflags=0x00000008)  # DETACHED_PROCESS
                elif which("ollama"):
                    subprocess.Popen(["ollama", "serve"], creationflags=0x08000000 | 0x00000008,
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            except OSError as exc:
                log(f"démarrage d'Ollama : {exc}")
        elif not http_json("/api/version") and which("ollama"):
            subprocess.Popen(["ollama", "serve"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                             start_new_session=True)
        for i in range(40):
            if http_json("/api/version"):
                self.ollama_up = True
                break
            s.progress(frac=0.2 + 0.8 * i / 40, label=f"Attente d'Ollama… {i} s")
            time.sleep(1)
        if self.ollama_up:
            s.progress(frac=1.0)
            s.end("ok", "flash attention et cache q8_0 activés, Ollama prêt")
        else:
            s.end("fail", "Ollama ne répond pas : ouvre-le depuis le menu Démarrer puis relance install.bat")

    # ---------- 8 et 9 ----------
    def step_model(self, key, name, label):
        s = self.s
        s.begin(key)
        if not self.ollama_up:
            return s.end("fail", "sauté : Ollama ne répond pas")
        if model_present(ollama_models(), name):
            s.progress(frac=1.0)
            return s.end("skip", f"déjà téléchargé ({name})")
        names = {"pulling manifest": "Lecture du manifeste", "verifying sha256 digest":
                 "Vérification de l'intégrité du fichier (peut prendre une minute)",
                 "writing manifest": "Enregistrement", "success": "Terminé", "removing any unused layers": "Nettoyage"}
        layers = {}
        last_exc = None
        # Coupure réseau, Wi-Fi qui saute, Ollama qui redémarre : on réessaie tout seul (Ollama reprend où il en était)
        for attempt in range(1, 6):
            try:
                self._pull_once(name, label, names, layers)
                last_exc = None
                break
            except Exception as exc:  # noqa: BLE001
                last_exc = exc
                log(f"téléchargement (essai {attempt}/5) : {exc}")
                if "not found" in str(exc).lower() or "file does not exist" in str(exc).lower():
                    break
                if attempt < 5:
                    wait = min(30, 3 * attempt * attempt)
                    for k in range(wait, 0, -1):
                        s.wait(f"Connexion perdue, nouvel essai {attempt + 1}/5 dans {k} s…")
                        time.sleep(1)
                    if not wait_ollama(20):
                        continue
        if last_exc is not None:
            return s.end("fail", f"téléchargement échoué : {last_exc} (relance install.bat : il reprend où il s'est arrêté)")
        s.progress(frac=1.0)
        total = sum(t for _, t in layers.values())
        s.end("ok", f"{name} téléchargé ({size(total)})")

    def _pull_once(self, name, label, names, layers):
        s = self.s
        if True:
            req = urllib.request.Request(OLLAMA_URL + "/api/pull",
                                         data=json.dumps({"model": name, "name": name, "stream": True}).encode(),
                                         headers={"Content-Type": "application/json"})
            with _HTTP.open(req, timeout=900) as r:
                for raw in r:
                    raw = raw.strip()
                    if not raw:
                        continue
                    j = json.loads(raw.decode("utf-8"))
                    if j.get("error"):
                        raise RuntimeError(j["error"])
                    status = j.get("status", "")
                    if j.get("digest") and j.get("total"):
                        layers[j["digest"]] = (float(j.get("completed") or 0), float(j["total"]))
                        done = sum(c for c, _ in layers.values())
                        total = sum(t for _, t in layers.values())
                        s.progress(frac=0.98 * done / total, bytes_done=done, bytes_total=total,
                                   label=f"Téléchargement de {label}")
                        if done >= total and len(layers) > 0:
                            s.wait("Fin du téléchargement…")
                    else:
                        if status.startswith("pulling") and status != "pulling manifest":
                            continue
                        if status:
                            s.line(names.get(status, status))
                        if status in ("verifying sha256 digest", "writing manifest"):
                            s.wait(names[status])
                        elif status:
                            s.say(names.get(status, status))

    # ---------- 10 ----------
    def step_libs(self):
        s = self.s
        s.begin("libs")
        vdir = ROOT / "venv"
        if not os.environ.get("AGENT_VENV_PY"):
            if self.py.exists() and capture([self.py, "-c", "import sys"])[0] != 0:
                s.wait("Environnement Python abîmé : recréation…")
                shutil.rmtree(vdir, ignore_errors=True)
            if not self.py.exists():
                s.wait("Création de l'environnement Python…")
                run([sys.executable, "-m", "venv", str(vdir)], s.line)
        if not self.py.exists():
            return s.end("fail", "impossible de créer l'environnement Python (voir logs\\installation.log)")
        # uv : téléchargements en parallèle, installation 10 à 50 fois plus rapide que pip (repli automatique sur pip)
        pc = _components_module()
        st = {"n": 0, "total": 0}

        def on(line):
            s.line(line)
            m = re.match(r"Resolved (\d+) packages?", line)
            if m:
                st["total"] = int(m.group(1))
                s.wait(f"{st['total']} paquets à vérifier : téléchargement en parallèle…")
                return
            m = re.match(r"Prepared (\d+) packages?", line)
            if m:
                s.progress(frac=0.8, items_done=int(m.group(1)), items_total=int(m.group(1)), items_name="paquets")
                s.wait("Installation dans l'environnement…")
                return
            if re.match(r"\s*\+ ", line) or line.startswith(("Collecting", "Downloading")):
                st["n"] += 1
                s.say(f"{fit(line.strip(' +'), 60)}")
                if st["total"]:
                    s.progress(frac=min(0.95, 0.8 + 0.15 * st["n"] / st["total"]))
            if "ajout de l'installeur rapide" in line.lower():
                s.wait(line)
        s.wait("Préparation de l'installeur rapide (uv)…")
        code, engine = pc.fast_install(self.py, ["-r", str(ROOT / "requirements.txt")], on)
        if code == 0:
            self.env_ok = True
            try:  # la mise à jour ne réinstalle les bibliothèques que si requirements.txt change
                import hashlib
                (ROOT / "venv" / ".agent-requirements.sha256").write_text(
                    hashlib.sha256((ROOT / "requirements.txt").read_bytes()).hexdigest())
            except OSError:
                pass
            s.progress(frac=1.0)
            s.end("ok", f"prêt ({engine}{', ' + str(st['n']) + ' paquets' if st['n'] else ''})")
        else:
            s.end("fail", "installation échouée : voir logs\\installation.log (connexion, antivirus ou proxy ?)")

    def step_components(self):
        """Composants optionnels choisis (voix, Word, fenêtre…) : un échec ne bloque rien, ils s'ajoutent aussi depuis l'application."""
        s = self.s
        s.begin("composants")
        keys = [k for k in CHOICES.get("components", []) if k != "navigateur" or CHOICES["options"].get("chromium")]
        if not self.env_ok:
            return s.end("skip", "sauté (cœur absent)")
        pc = _components_module()
        keys = [k for k in keys if k in pc.COMPONENTS and not (pc.COMPONENTS[k].get("windows_only") and not IS_WIN)]
        if not keys:
            s.progress(frac=1.0)
            return s.end("skip", "aucun : à ajouter quand tu veux dans Réglages → Composants")
        done, failed = [], []
        for i, k in enumerate(keys):
            c = pc.COMPONENTS[k]
            s.wait(f"{c['label']} ({i + 1}/{len(keys)})…")
            s.progress(frac=i / len(keys), items_done=i, items_total=len(keys), items_name="composants")
            code, _ = pc.fast_install(self.py, list(c["pkgs"]), s.line)
            (done if code == 0 else failed).append(c["label"])
        s.progress(frac=1.0, items_done=len(keys), items_total=len(keys), items_name="composants")
        if failed:
            s.end("warn", f"{len(done)} prêt(s) ; à réessayer depuis Réglages → Composants : {', '.join(failed)}")
        else:
            s.end("ok", ", ".join(done))

    def step_inscription(self):
        """Comme un vrai programme : NoctysAI apparaît dans Paramètres → Applications, avec « Désinstaller »."""
        s = self.s
        s.begin("inscription")
        if not IS_WIN:
            return s.end("skip", "seulement sous Windows")
        ps = ROOT / "outils" / "inscription_windows.ps1"
        code = run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps, "-Racine", ROOT], s.line)
        s.progress(frac=1.0)
        s.end("ok" if code == 0 else "warn", "visible dans Paramètres → Applications" if code == 0 else "non inscrite (sans gravité)")

    # ---------- 11 ----------
    def step_browseruse(self):
        """browser-use (github.com/browser-use/browser-use) : facultatif, un échec ne bloque rien."""
        s = self.s
        s.begin("browseruse")
        if not self.env_ok:
            return s.end("skip", "sauté (bibliothèques Python absentes)")
        if capture([self.py, "-c", "import browser_use"], timeout=60)[0] == 0:
            return s.end("ok", "déjà installé")
        s.say("Installation de browser-use…")
        code = run([self.py, "-m", "pip", "install", "browser-use==1.0.8", "--disable-pip-version-check",
                    "--no-warn-script-location"], lambda line: s.say(line[-90:]) if line.strip() else None)
        if code == 0:
            s.end("ok", "prêt : l'IA peut naviguer en plusieurs étapes (Extensions → Navigateur IA)")
        else:
            s.end("warn", "non installé : à réessayer plus tard depuis Extensions → Navigateur IA")

    def step_chromium(self):
        s = self.s
        s.begin("chromium")
        if not self.env_ok:
            return s.end("skip", "sauté (bibliothèques Python absentes)")
        st = {"i": 0, "name": "Chromium"}

        def on(line):
            m = re.search(r"(\d{1,3})%\s+of\s+([\d.,]+)\s*(\w+)", line)
            if m:
                pct, total = int(m.group(1)), to_bytes(m.group(2), m.group(3))
                s.progress(frac=min(0.97, (st["i"] - 1 + pct / 100) / 3) if st["i"] else pct / 300,
                           bytes_done=total * pct / 100, bytes_total=total,
                           label=f"Téléchargement de {st['name']}")
                return
            s.line(line)
            m = re.match(r"Downloading (.+?)(?: \d[\d.]*)?(?: \(playwright build v\d+\))? from", line)
            if m:
                st["i"] += 1
                st["name"] = m.group(1)
                s.progress(bytes_done=0, bytes_total=0)
                s.say(f"Téléchargement de {st['name']}")

        # Plus d'attente : Chromium (version sans fenêtre, ~2 fois plus légère) se télécharge en arrière-plan
        # pendant le reste de l'installation et après. L'IA s'en sert dès qu'il est prêt.
        pc = _components_module()
        if pc.chromium_ready():
            s.progress(frac=1.0)
            return s.end("ok", "Chromium déjà présent")
        if capture([self.py, "-c", "import playwright"], timeout=60)[0] != 0:
            return s.end("skip", "Playwright absent : à ajouter dans Réglages → Composants")
        ok = pc.start_chromium_background(self.py, ROOT)
        s.progress(frac=1.0)
        if ok:
            s.end("ok", "téléchargement en arrière-plan (quelques minutes, journal logs\\chromium.log)")
        else:
            s.end("warn", "non lancé : réessaie depuis Réglages → Composants")

    # ---------- 13 ----------
    def step_images(self):
        s = self.s
        s.begin("images")
        if not which("docker"):
            return s.end("skip", "Docker absent : la sandbox fonctionnera en mode local")
        if CHOICES["options"].get("images_later"):
            return s.end("skip", "se prépare toute seule après l'ouverture")

        def up():
            return capture(["docker", "info"], timeout=15)[0] == 0

        ready = up()
        if not ready:
            if IS_WIN:
                sys.path.insert(0, str(ROOT / "backend"))
                from tools import docker_launch
                docker_launch.start()   # ne relance pas s'il démarre déjà (erreur « launcher.lock »)
            t0 = time.time()
            while not ready and time.time() - t0 < 120:
                s.wait(f"Démarrage de Docker Desktop… {int(time.time() - t0)} s sur 120")
                time.sleep(3)
                ready = up()
        if not ready and IS_WIN:
            # Cause n° 1 : WSL bloqué (erreur Docker « Wsl/CommandTimedOut »). On le vérifie et on le répare ici.
            t0 = time.time()
            code = capture(["wsl", "--version"], timeout=15)[0]
            if code == 124 or time.time() - t0 > 6 or code is None:
                s.say("WSL est bloqué (erreur Docker « Wsl/CommandTimedOut ») : réparation, accepte la fenêtre de Windows…")
                script = ROOT / "outils" / "reparer_wsl.ps1"
                run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command",
                     f"Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass',"
                     f"'-File','\"{script}\"','-NoPause'"], None)
                try:
                    result = (ROOT / "logs" / "reparer_wsl.resultat").read_text(encoding="ascii", errors="ignore").strip()
                except OSError:
                    result = ""
                if result == "reboot":
                    return s.end("warn", "WSL réparé : redémarre le PC pour terminer, les images se construiront au premier lancement")
                if result == "ok":
                    t0 = time.time()
                    while not ready and time.time() - t0 < 150:
                        s.wait(f"Redémarrage de Docker Desktop… {int(time.time() - t0)} s")
                        time.sleep(3)
                        ready = up()
        if not ready:
            return s.end("warn", "Docker ne répond pas : les images seront construites au premier lancement "
                                 "(si l'erreur « Wsl/CommandTimedOut » s'affiche : reparer_wsl.bat)")
        try:   # langages choisis dans le menu → listes lues par le Dockerfile de la sandbox
            sync_languages(CHOICES.get("languages"))
        except Exception as e:  # noqa: BLE001
            s.line(f"Langages : {e}")
        images = [("local-agent-sandbox", "sandbox", "sandbox"), ("local-agent-vm-desktop", "vm_sandbox", "bureau virtuel")]
        ok_all = True
        for idx, (tag, ctx, label) in enumerate(images):
            s.say(f"Construction : {label}")
            # Durées mesurées (secondes) de chaque instruction du Dockerfile, puis de l'enregistrement de l'image :
            # une seule instruction prend la moitié du temps, des parts égales figeraient la barre.
            part, times = BUILD_TIMES[tag]
            seen = {"n": 0}

            def at(k, text, part=part, times=times, seen=seen):
                if k <= seen["n"]:
                    return
                seen["n"], total = k, sum(times)
                lo, hi = sum(times[:k - 1]) / total, sum(times[:k]) / total
                s.progress(frac=part[0] + (part[1] - part[0]) * lo, until=part[0] + (part[1] - part[0]) * hi, tau=max(2, times[k - 1]), label=text)

            def on(line, idx=idx, label=label, times=times):
                m = re.match(r"#\d+ \[(?:[^\]]*?)(\d+)/(\d+)\] (.+)$", line)
                if m:
                    a, b = int(m.group(1)), int(m.group(2))
                    at(max(1, min(len(times) - 1, round(a * (len(times) - 1) / b))), f"{label.capitalize()}, étape {a} sur {b} : {build_label(m.group(3))}")
                elif re.match(r"#\d+ exporting to image", line):
                    at(len(times), f"{label.capitalize()} : enregistrement de l'image")
                m = re.search(r"sha256:\w+ ([\d.]+)(\w+) / ([\d.]+)(\w+)", line)
                if m:
                    s.progress(bytes_done=to_bytes(m.group(1), m.group(2)), bytes_total=to_bytes(m.group(3), m.group(4)))
                if not line.startswith("#") or " [" in line or "ERROR" in line or "DONE" in line:
                    s.line(line)

            if run(["docker", "build", "--progress=plain", "-t", tag, ctx], on) != 0:
                ok_all = False
            else:
                try:
                    sys.path.insert(0, str(ROOT / "backend"))
                    from tools.docker_doctor import context_hash, save_built_hash
                    save_built_hash(ROOT, tag, context_hash(ROOT / ctx))
                except Exception as exc:  # noqa: BLE001
                    log(f"empreinte de l'image : {exc}")
        if ok_all:
            s.progress(frac=1.0)
            s.end("ok", "sandbox et bureau virtuel prêts")
        else:
            s.end("warn", "construction incomplète : nouvel essai automatique au lancement (voir le journal)")

    # ---------- 14 ----------
    def step_icone(self):
        s = self.s
        s.begin("icone")
        if not IS_WIN:
            return s.end("skip", "seulement sous Windows")
        code = run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
                    ROOT / "outils" / "creer_raccourci.ps1", "-Racine", ROOT], s.line)
        if code == 0:
            s.progress(frac=1.0)
            s.end("ok", "sur le bureau et dans le menu Démarrer")
        else:
            s.end("warn", "non créée : lance creer_raccourci.bat")

    def skipped(self, key, why="désactivé dans la configuration"):
        self.s.begin(key)
        self.s.progress(frac=1.0)
        self.s.end("skip", why)

    def step_donnees(self):
        """Écrit l'emplacement choisi ; s'il y a déjà des données ou des modèles ailleurs, les copie."""
        s = self.s
        s.begin("donnees")
        target = CHOICES.get("data_dir")
        if not target:
            s.progress(frac=1.0)
            return s.end("skip", "dans le dossier de l'IA")
        sys.path.insert(0, str(ROOT / "backend"))
        from storage import StorageManager, data_root, models_dir, read_choice, storage_file
        mgr = StorageManager(ROOT)
        dest = Path(target)
        what = []
        if data_root(ROOT).resolve() != dest.resolve():
            what.append("data")
        if models_dir().resolve() != (dest / "modeles").resolve():
            what.append("models")
        if not what:
            s.progress(frac=1.0)
            return s.end("skip", f"déjà dans {dest}")
        st = mgr.status()
        has_data = st["data_bytes"] > 0 and "data" in what
        has_models = st["models_bytes"] > 0 and "models" in what
        if not has_data and not has_models:
            # Rien à copier (première installation) : on écrit simplement le choix
            choice = read_choice(ROOT)
            choice.update({"data_dir": str(dest), "models_dir": str(dest / "modeles")})
            dest.mkdir(parents=True, exist_ok=True)
            (dest / "modeles").mkdir(exist_ok=True)
            storage_file(ROOT).write_text(json.dumps(choice, ensure_ascii=False, indent=2), encoding="utf-8")
            os.environ["OLLAMA_MODELS"] = str(dest / "modeles")
            s.progress(frac=1.0)
            return s.end("ok", f"tes données et tes modèles iront dans {dest}")
        r = mgr.start_move(str(dest), what)
        if r.get("error"):
            return s.end("warn", r["error"] + " : tout reste à l'emplacement actuel")
        while mgr.job.get("status") == "running":
            j = mgr.job
            s.progress(frac=j["done"] / (j["total"] or 1), bytes_done=j["done"], bytes_total=j["total"],
                       label=fit(j.get("current") or "Copie…", 90))
            time.sleep(0.3)
        if mgr.job.get("status") != "done":
            return s.end("warn", "copie interrompue : " + str(mgr.job.get("error", "")) + ". Rien n'a été basculé.")
        moved = r.get("what") or what
        if "models" in moved:
            os.environ["OLLAMA_MODELS"] = str(dest / "modeles")
        s.progress(frac=1.0)
        if r.get("partial"):
            return s.end("warn", f"données déplacées dans {dest}." + r["result"].split("lancé.", 1)[-1])
        s.end("ok", f"déplacé dans {dest} (une ancienne copie éventuelle se supprime depuis Réglages → Stockage)")

    def apply_settings(self):
        """Mode d'ouverture et rôles des modèles, lus par le lanceur et par l'IA au démarrage."""
        try:
            (ROOT / "lancement.json").write_text(json.dumps({"mode": CHOICES["mode"], **({"ollama_env": CHOICES["ollama_env"]} if CHOICES.get("ollama_env") else {})}), encoding="utf-8")
            if CHOICES.get("model"):
                sys.path.insert(0, str(ROOT / "backend"))
                from storage import data_root
                path = data_root(ROOT) / "memory" / "settings.json"
                path.parent.mkdir(parents=True, exist_ok=True)
                try:
                    saved = json.loads(path.read_text(encoding="utf-8"))
                except (OSError, ValueError):
                    saved = {}
                for role in ("general", "coder", "vision"):
                    saved[f"model.roles.{role}"] = CHOICES["model"]
                path.write_text(json.dumps(saved, ensure_ascii=False, indent=2), encoding="utf-8")
            (ROOT / "installation.json").write_text(json.dumps(CHOICES, ensure_ascii=False, indent=2), encoding="utf-8")
        except OSError as exc:
            log(f"réglages : {exc}")

    def run_all(self):
        self.pip_raw = False
        opt = CHOICES["options"]
        self.step_machine()
        self.step_donnees()
        self.step_python()
        if not opt.get("git", True):
            self.skipped("git")
        else:
            self.step_program("git", ["git"], "Git.Git", "Git", "https://git-scm.com/download/win", "warn",
                              "non installé, seuls les plugins GitHub manqueront")
        self.step_ollama()
        if opt["docker"]:
            self.step_program("docker", ["docker"], "Docker.DockerDesktop", "Docker Desktop",
                              "https://www.docker.com/products/docker-desktop/", "warn",
                              "non installé, la sandbox fonctionnera en mode local")
        else:
            self.skipped("docker")
        if opt["mcp"]:
            self.step_node()
        else:
            self.skipped("node")
        self.step_reglages()
        if CHOICES.get("model"):
            self.step_model("modele", CHOICES["model"], CHOICES["model_title"])
        else:
            self.skipped("modele", "à choisir plus tard dans l'onglet Modèles")
        self.step_model("embed", EMBED_MODEL, "nomic-embed-text")
        self.step_libs()
        self.step_components()
        self.step_chromium() if opt["chromium"] else self.skipped("chromium")
        self.step_images() if opt["docker"] else self.skipped("images")
        self.step_icone()
        self.step_inscription()
        self.apply_settings()


# ======================================================================
#  Configuration avant l'installation : détection et menus au clavier
# ======================================================================

def detect_machine() -> dict:
    """Carte graphique, mémoire, processeur, disques et programmes déjà installés."""
    m = {"gpu": "", "vram": 0.0, "ram": 0.0, "ram_detail": "", "cpu": "", "cores": 0, "os": "", "drives": [],
         "components": []}
    code, out = capture(["nvidia-smi", "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader,nounits"])
    if code == 0 and "," in out:
        parts = [x.strip() for x in out.splitlines()[0].split(",")]
        m["gpu"] = parts[0].replace("NVIDIA GeForce ", "")
        try:
            m["vram"] = int(parts[1]) / 1024
        except ValueError:
            pass
        m["driver"] = parts[2] if len(parts) > 2 else ""
    if not m["vram"]:      # AMD ou Intel
        for g in _tier_module().other_gpus()[:1]:
            m["gpu"], m["vram"] = g["name"], g["mem_total_mb"] / 1024
    if os.environ.get("AGENT_FAKE_RAM"):  # tests
        m["ram"], m["ram_detail"] = 15.8, "2 × 8 Go, 2 emplacements vides"
        m["cpu"], m["cores"], m["os"] = "AMD Ryzen 7 9800X3D 8-Core Processor", 8, "Windows 11 Famille"
    elif IS_WIN:
        code, out = capture(["powershell", "-NoProfile", "-Command",
                             "$c=Get-CimInstance Win32_ComputerSystem; $p=Get-CimInstance Win32_Processor | Select-Object -First 1;"
                             "$o=Get-CimInstance Win32_OperatingSystem;"
                             "$m=@(Get-CimInstance Win32_PhysicalMemory|%{[math]::Round($_.Capacity/1GB)});"
                             "$s=(Get-CimInstance Win32_PhysicalMemoryArray|Measure-Object MemoryDevices -Sum).Sum;"
                             "\"$($c.TotalPhysicalMemory)|$($p.Name)|$($p.NumberOfCores)|$($o.Caption)|$($m -join ',')|$s\""],
                            timeout=30)
        if code == 0 and out.count("|") >= 5:
            tot, cpu, cores, osname, sticks, slots = out.splitlines()[-1].split("|")[:6]
            m["ram"] = int(tot) / 1024 ** 3 if tot.isdigit() else 0
            m["cpu"], m["os"] = cpu.strip(), osname.replace("Microsoft ", "").strip()
            m["cores"] = int(cores) if cores.isdigit() else 0
            st = [x for x in sticks.split(",") if x.strip()]
            if st:
                empty = max(0, (int(slots) if slots.strip().isdigit() else len(st)) - len(st))
                m["ram_detail"] = (f"{len(st)} × {st[0]} Go" if len(set(st)) == 1 else " + ".join(st) + " Go") + \
                    (f", {empty} emplacement{'s' if empty > 1 else ''} vide{'s' if empty > 1 else ''}" if empty else "")
    else:
        try:
            for ln in open("/proc/meminfo", encoding="utf-8"):
                if ln.startswith("MemTotal"):
                    m["ram"] = int(ln.split()[1]) / 1024 ** 2
        except OSError:
            pass
        m["cpu"], m["cores"], m["os"] = platform_name(), os.cpu_count() or 0, "Linux"
    # Disques
    if IS_WIN:
        import string
        for letter in string.ascii_uppercase:
            root = f"{letter}:\\"
            if os.path.exists(root):
                try:
                    u = shutil.disk_usage(root)
                    if u.total > 2e9:
                        m["drives"].append({"path": root, "free": u.free, "total": u.total})
                except OSError:
                    pass
    else:
        u = shutil.disk_usage(str(Path.home()))
        m["drives"].append({"path": str(Path.home()), "free": u.free, "total": u.total})
    # Programmes
    def ver(cmd, rx=r"(\d+\.\d+(?:\.\d+)?)"):
        if not which(cmd[0]):
            return None
        c, o = capture(cmd, timeout=15)
        f = re.search(rx, o or "")
        return f.group(1) if f else "?"
    comps = [("Python", f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}", "ok"),
             ("Git", ver(["git", "--version"]), None), ("Ollama", ver(["ollama", "--version"]), None),
             ("Docker Desktop", ver(["docker", "--version"]), None), ("Node.js", ver(["node", "--version"]), None)]
    for name, v, st in comps:
        if st is None:
            if not v:
                st = "à installer"
            elif name == "Ollama" and v != "?" and tuple(int(x) for x in v.split(".")[:3]) < MIN_OLLAMA:
                st = "à mettre à jour"
            elif name == "Node.js" and v != "?" and tuple(int(x) for x in v.split(".")[:2]) < (22, 12):
                st = "à mettre à jour"
            else:
                st = "ok"
        m["components"].append({"name": name, "version": v or "", "status": st})
    if IS_WIN:
        c, _ = capture(["wsl", "--status"], timeout=15)
        m["components"].append({"name": "WSL 2", "version": "", "status": "ok" if c == 0 else "à installer"})
    return m


def platform_name() -> str:
    try:
        for ln in open("/proc/cpuinfo", encoding="utf-8"):
            if ln.startswith("model name"):
                return ln.split(":", 1)[1].strip()
    except OSError:
        pass
    return ""


class Keys:
    """Touches du clavier, une par une (Windows : msvcrt ; ailleurs : terminal en mode caractère)."""
    def __enter__(self):
        self.old = None
        if not IS_WIN and sys.stdin.isatty():
            import termios
            import tty
            self.fd = sys.stdin.fileno()
            self.old = termios.tcgetattr(self.fd)
            tty.setcbreak(self.fd)
        return self

    def __exit__(self, *a):
        if self.old is not None:
            import termios
            termios.tcsetattr(self.fd, termios.TCSADRAIN, self.old)

    def get(self) -> str:
        if IS_WIN:
            import msvcrt
            ch = msvcrt.getwch()
            if ch in ("\x00", "\xe0"):
                return {"H": "up", "P": "down", "K": "left", "M": "right", "G": "home", "O": "end"}.get(msvcrt.getwch(), "")
        else:
            import codecs
            import select
            fd = sys.stdin.fileno()
            dec = codecs.getincrementaldecoder("utf-8")("ignore")
            ch = ""
            while not ch:  # lecture octet par octet, sans le tampon de Python (sinon select ne voit rien)
                ch = dec.decode(os.read(fd, 1))
            if ch == "\x1b":
                if select.select([fd], [], [], 0.05)[0]:
                    seq = os.read(fd, 2).decode("ascii", "ignore")
                    return {"[A": "up", "[B": "down", "[D": "left", "[C": "right", "[H": "home", "[F": "end"}.get(seq, "esc")
                return "esc"
        return {"\r": "enter", "\n": "enter", "\x1b": "esc", "\t": "tab", " ": "space", "\x08": "back",
                "\x7f": "back", "\x03": "ctrl-c"}.get(ch, ch)


class Menu:
    """Pages de configuration. Chaque page : titre, aide, éléments ; type single (un choix), multi (cases),
    info (lecture) ou confirm (résumé)."""
    def __init__(self, pages):
        self.pages = pages
        self.i = 0
        self.typing = None      # saisie d'un chemin en cours (texte)
        self.done = False
        self.cancelled = False

    @property
    def page(self):
        return self.pages[self.i]


def build_menu(mach: dict, installed: set) -> Menu:
    sys.path.insert(0, str(ROOT / "backend"))
    from model_catalog import ranked, recommend
    prev = {}
    try:
        prev = json.loads((ROOT / "installation.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        pass
    vram, ram = mach["vram"], mach["ram"]
    best = recommend(vram, ram, uncensored=True)["name"]

    def model_items(flt):
        items = []
        for e in ranked(vram, ram, None if flt == "all" else flt == "uncensored"):
            lvl = e["fit"]["level"]
            badge = {"gpu": "sur la carte", "mixte": f"+{e['fit']['over_gb']:g} Go en RAM".replace(".", ","),
                     "trop": "trop gros", "inconnu": "?"}[lvl]
            items.append({"id": e["name"], "label": f"{e['title']}  {e['variant']}", "size": e["size_gb"],
                          "badge": badge, "level": lvl, "detail": e["desc"], "best": e["name"] == best,
                          "have": model_present(installed, e["name"]), "uncensored": e["uncensored"],
                          "title": e["title"]})
        items.append({"id": "", "label": "Choisir plus tard", "size": 0, "badge": "", "level": "",
                      "detail": "Aucun modèle téléchargé maintenant : tu le choisiras dans l'onglet Modèles.",
                      "best": False, "have": False})
        return items

    want = prev.get("model") or best
    models_page = {"id": "model", "title": "Modèle principal", "kind": "single", "filter": "uncensored",
                   "help": "Le cerveau de ton IA. Classés pour ta machine : le premier est le meilleur compromis. "
                           "Tab : non censurés, officiels ou tous.",
                   "make": model_items}
    models_page["items"] = model_items("uncensored")
    models_page["sel"] = next((k for k, it in enumerate(models_page["items"]) if it["id"] == want), 0)

    mode = prev.get("mode", "app")
    mode_items = [{"id": "app", "label": "Application", "detail": "Sa propre fenêtre, sans barre d'adresse, comme un vrai logiciel.",
                   "badge": "conseillé"},
                  {"id": "navigateur", "label": "Navigateur", "detail": "Un onglet de ton navigateur habituel (Chrome, Firefox, Edge…).",
                   "badge": ""}]
    sep = "\\" if IS_WIN else "/"
    data_items = [{"id": "", "label": "Dans le dossier de l'IA", "detail": str(ROOT), "badge": "par défaut"}]
    for d in mach["drives"]:
        base = d["path"].rstrip("\\/")
        data_items.append({"id": f"{base}{sep}NoctysAI", "label": f"{base}{sep}NoctysAI",
                           "detail": f"Données et modèles sur ce disque ({size(d['free'])} libres sur {size(d['total'])}).",
                           "badge": f"{size(d['free'])} libres"})
    if prev.get("data_dir") and not any(it["id"] == prev["data_dir"] for it in data_items):
        data_items.insert(1, {"id": prev["data_dir"], "label": prev["data_dir"], "detail": "Ton choix précédent.", "badge": ""})
    data_items.append({"id": "__autre__", "label": "Autre dossier…", "detail": "Tape le chemin complet (Entrée pour valider).",
                       "badge": ""})
    opts_prev = prev.get("options", {})
    docker_ok = any(c["name"] == "Docker Desktop" and c["status"] == "ok" for c in mach["components"])
    opt_items = [
        {"id": "docker", "label": "Sandbox et bureau virtuel (Docker)", "on": opts_prev.get("docker", True),
         "detail": "Le code de l'IA tourne isolé, et elle a son propre bureau Linux. Environ 4 Go." +
                   ("" if docker_ok else " Installe Docker Desktop.")},
        {"id": "mcp", "label": "Serveurs MCP (Node.js et uv)", "on": opts_prev.get("mcp", True),
         "detail": "Le marketplace : Gmail, GitHub, Notion, Vercel, Playwright, mémoire en graphe… (Node.js et uv)."},
        {"id": "chromium", "label": "Navigateur automatisé (Chromium)", "on": opts_prev.get("chromium", True),
         "detail": "Pour que l'IA navigue et clique sur des sites. Environ 300 Mo."},
        {"id": "browser_use", "label": "Navigateur IA (browser-use)", "on": opts_prev.get("browser_use", True),
         "detail": "L'IA mène seule une tâche sur de vrais sites (recherche, filtres, comparaison), suivie en direct. Environ 150 Mo."},
    ]
    # Bibliothèque des langages : ceux de base sont toujours là, les autres se cochent
    lang_items = []
    try:
        lmod = _languages_module()
        chosen = set(lmod.selected(ROOT))
        for l in lmod.catalog(ROOT):
            pk = ", ".join(l.get("apt", []) + l.get("npm", [])) or ("téléchargement officiel" if l.get("sh") else "")
            lang_items.append({"id": l["id"], "label": l["name"], "on": l["id"] in chosen or bool(l.get("builtin")),
                               "locked": bool(l.get("builtin")), "badge": "intégré" if l.get("builtin") else l.get("group", ""),
                               "detail": f"{l['name']} ({l.get('group', '')})"
                                         + (" : toujours inclus dans la sandbox." if l.get("builtin") else f" : {pk}.")})
    except Exception as e:  # noqa: BLE001
        lang_items.append({"id": "", "label": "Catalogue des langages introuvable", "on": False, "locked": True,
                           "detail": str(e)})
    pages = [
        {"id": "machine", "title": "Ta machine", "kind": "info", "help": "Ce que l'installateur a trouvé. Entrée pour continuer.",
         "items": []},
        models_page,
        {"id": "mode", "title": "Ouverture", "kind": "single", "items": mode_items,
         "sel": 0 if mode == "app" else 1, "help": "Comment l'icône « NoctysAI » ouvre l'interface. Modifiable à tout moment dans Réglages."},
        {"id": "data", "title": "Emplacement", "kind": "single", "items": data_items,
         "sel": next((k for k, it in enumerate(data_items) if it["id"] == prev.get("data_dir", "")), 0),
         "help": "Où ranger tes données (mémoire, conversations, workspace…) et tes modèles. Le code reste ici."},
        {"id": "options", "title": "Options", "kind": "multi", "items": opt_items, "sel": 0,
         "help": "Espace pour cocher ou décocher. Tout peut s'ajouter plus tard en relançant install.bat."},
        {"id": "langages", "title": "Langages", "kind": "multi", "items": lang_items, "sel": 0,
         "help": "Langages de programmation de la sandbox (Espace pour cocher). Modifiable à tout moment : "
                 "Extensions → Langages."},
        {"id": "resume", "title": "Résumé", "kind": "confirm", "items": [], "help": "Entrée pour lancer l'installation."},
    ]
    return Menu(pages)


def menu_summary(menu: Menu, mach: dict) -> list[tuple[str, str]]:
    pg = {p["id"]: p for p in menu.pages}
    model = pg["model"]["items"][pg["model"]["sel"]]
    mode = pg["mode"]["items"][pg["mode"]["sel"]]
    data = pg["data"]["items"][pg["data"]["sel"]]
    opts = [it["label"] for it in pg["options"]["items"] if it["on"]]
    dl = (0 if model.get("have") else model.get("size", 0)) + 1.5
    dl += 4 if pg["options"]["items"][0]["on"] else 0
    dl += 0.3 if next((it["on"] for it in pg["options"]["items"] if it["id"] == "chromium"), False) else 0
    return [("Modèle", f"{model['label'].strip()}" + (f" ({model['size']:g} Go, {model['badge']})" if model["id"] else "")),
            ("Ouverture", mode["label"]),
            ("Données", data.get("custom") or data["label"]),
            ("Options", ", ".join(opts) if opts else "aucune"),
            ("Langages", (lambda ls: f"{len(ls)} : " + ", ".join(ls[:9]) + (" …" if len(ls) > 9 else ""))(
                [it["label"] for it in pg.get("langages", {}).get("items", []) if it["on"]])),
            ("À télécharger", f"environ {dl:.0f} Go au plus (ce qui est déjà là est sauté)")]


def configure(state, screen_ok: bool) -> bool:
    """Écrans de configuration. Renvoie False si l'utilisateur a quitté."""
    state.machine = "Détection de ta machine…"
    with state.lock:
        state.config = {"menu": None, "detecting": True}
    mach = detect_machine()
    installed = ollama_models() or set()
    menu = build_menu(mach, installed)
    with state.lock:
        state.config = {"menu": menu, "mach": mach, "detecting": False}
        parts = ([f"{mach['gpu']} {round(mach['vram'])} Go"] if mach["gpu"] else []) + [f"{round(mach['ram'])} Go de RAM"]
        state.machine = "   ".join(parts)
    with Keys() as keys:
        while not menu.done:
            k = keys.get()
            with state.lock:
                if k == "ctrl-c":
                    menu.cancelled = menu.done = True
                    break
                handle_key(menu, k)
    with state.lock:
        state.config = None
    if menu.cancelled:
        return False
    pg = {p["id"]: p for p in menu.pages}
    model = pg["model"]["items"][pg["model"]["sel"]]
    data = pg["data"]["items"][pg["data"]["sel"]]
    CHOICES.update({"model": model["id"], "model_title": model.get("title", ""), "model_size": model.get("size", 0),
                    "mode": pg["mode"]["items"][pg["mode"]["sel"]]["id"],
                    "data_dir": data.get("custom") or ("" if data["id"] == "__autre__" else data["id"]),
                    "options": {it["id"]: it["on"] for it in pg["options"]["items"]},
                    "languages": [it["id"] for it in pg.get("langages", {}).get("items", []) if it["on"] and it["id"]]})
    try:
        sync_languages(CHOICES["languages"])   # enregistré tout de suite : utilisé même si Docker vient plus tard
    except Exception:
        pass
    return True


def handle_key(menu: Menu, k: str):
    p = menu.page
    if menu.typing is not None:  # saisie d'un chemin
        if k == "enter":
            path = menu.typing.strip().strip('"')
            if path and os.path.isabs(path):
                p["items"][p["sel"]]["custom"] = path
                p["items"][p["sel"]]["label"] = path
                menu.typing = None
                menu.i += 1
            else:
                p["error"] = "Donne un chemin complet, par exemple D:\\NoctysAI."
        elif k == "esc":
            menu.typing = None
        elif k == "back":
            menu.typing = menu.typing[:-1]
        elif len(k) == 1 and k.isprintable():
            menu.typing += k
            p.pop("error", None)
        return
    n = len(p.get("items", []))
    if k == "up" and n:
        p["sel"] = (p.get("sel", 0) - 1) % n
    elif k == "down" and n:
        p["sel"] = (p.get("sel", 0) + 1) % n
    elif k == "home" and n:
        p["sel"] = 0
    elif k == "end" and n:
        p["sel"] = n - 1
    elif k in ("esc", "left"):
        if menu.i > 0:
            menu.i -= 1
    elif k == "tab" and p["id"] == "model":
        order = ["uncensored", "official", "all"]
        p["filter"] = order[(order.index(p["filter"]) + 1) % 3]
        cur = p["items"][p["sel"]]["id"]
        p["items"] = p["make"](p["filter"])
        p["sel"] = next((i for i, it in enumerate(p["items"]) if it["id"] == cur), 0)
    elif k == "space" and p["kind"] == "multi":
        it = p["items"][p["sel"]]
        if not it.get("locked"):
            it["on"] = not it["on"]
    elif k in ("enter", "right"):
        if p["kind"] == "single" and p["items"][p["sel"]]["id"] == "__autre__" and k == "enter":
            menu.typing = p["items"][p["sel"]].get("custom", "")
            return
        if p["kind"] == "confirm":
            if k == "enter":
                menu.done = True
            return
        menu.i = min(len(menu.pages) - 1, menu.i + 1)
    elif k in ("q", "Q") and p["kind"] != "multi":
        menu.cancelled = menu.done = True


# ======================================================================
#  Programme principal
# ======================================================================

def read_key():
    """Entrée ou Échap à la fin (Windows : touche directe ; ailleurs : ligne)."""
    if "--sans-question" in ARGS or not sys.stdin or not sys.stdin.isatty():
        return "esc"
    if IS_WIN:
        import msvcrt
        while msvcrt.kbhit():
            msvcrt.getwch()
        while True:
            ch = msvcrt.getwch()
            if ch in ("\r", "\n"):
                return "enter"
            if ch in ("\x1b", "q", "Q", "n", "N"):
                return "esc"
            if ch in ("o", "O", "y", "Y"):
                return "enter"
    try:
        line = sys.stdin.readline()
    except Exception:
        return "esc"
    return "esc" if line.strip().lower() in ("n", "q", "esc") else "enter"


def recap(state, color, interrupted=False):
    def c(rgb):
        return f"\x1b[38;2;{rgb[0]};{rgb[1]};{rgb[2]}m" if color else ""
    reset = "\x1b[0m" if color else ""
    print()
    title = WORDS["recap_ok"] if not state.critical else WORDS["recap_fail"]
    print(f"  {c(TEXT)}{title}{reset}  {c(DIM)}{duration(state.finished_at - state.started)}{reset}")
    print()
    for st in state.steps:
        print(f"  {c(STATUS_COLOR[st.status])}{G[st.status]}{reset} {c(MUTED)}{st.title:<28}{reset} {st.detail}")
    print()
    if interrupted:
        print(f"  {c(AMBER)}Installation interrompue. Relance install.bat pour reprendre là où elle s'est arrêtée")
        print(f"  (un téléchargement de modèle commencé reprend aussi, sans repartir de zéro).{reset}")
    elif state.critical:
        print(f"  {c(RED)}Corrige ce qui est en rouge puis relance install.bat : ce qui est fait ne sera pas refait.{reset}")
        print(f"  {c(DIM)}Journal détaillé : {LOG_PATH}{reset}")
    else:
        print(f"  {c(GREEN)}Pour lancer ton IA : double-clique sur l'icône « NoctysAI » du bureau.{reset}")
    print()


def main():
    LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(LOG_PATH, "w", encoding="utf-8") as f:
        f.write(f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] Installation dans {ROOT} (Python {sys.version.split()[0]})\n")
    os.chdir(ROOT)
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(errors="replace")
        except Exception:
            pass
    term = Terminal()
    interactive = term.ok and sys.stdin and sys.stdin.isatty() and not ({"--express", "--sans-question"} & ARGS)
    state = State(build_plan())
    ui = LiveUI(state, term) if term.ok else PlainUI(state)
    interrupted = False
    ui.start()
    if interactive:
        try:
            go = configure(state, True)
        except KeyboardInterrupt:
            go = False
        if not go:
            ui.close()
            print("\n  Installation annulée : rien n'a été modifié.\n")
            return 2
        with state.lock:
            state.steps = build_plan()   # le plan suit les choix (modèle, options)
            state.started = time.time()
    else:
        try:  # mode express : modèle recommandé pour cette machine
            sys.path.insert(0, str(ROOT / "backend"))
            from model_catalog import recommend
            mach = detect_machine()
            if mach["vram"]:
                best = recommend(mach["vram"], mach["ram"], uncensored=True)
                CHOICES.update({"model": best["name"], "model_title": best["title"], "model_size": best["size_gb"]})
            with state.lock:
                state.steps = build_plan()
        except Exception as exc:  # noqa: BLE001
            log(f"détection : {exc}")
    installer = Installer(state)
    try:
        installer.run_all()
    except KeyboardInterrupt:
        interrupted = True
        if CURRENT_PROC and CURRENT_PROC.poll() is None:
            CURRENT_PROC.kill()
        st = state.step
        if st and st.status == "run":
            state.end("fail", "interrompu")
        state.critical = True
    except Exception as exc:
        import traceback
        log(traceback.format_exc())
        st = state.step
        if st and st.status == "run":
            state.end("fail", f"erreur inattendue : {exc}")
        state.critical = True
    state.finished_at = time.time()
    log(f"Terminé en {duration(state.finished_at - state.started)}. Critique : {state.critical}")
    launch = False
    if not interrupted:
        ui.finish()
        if isinstance(ui, LiveUI):
            try:
                key = read_key()
            except KeyboardInterrupt:
                key = "esc"
            launch = key == "enter" and not state.critical
        elif not state.critical and "--sans-question" not in ARGS and sys.stdin and sys.stdin.isatty():
            launch = input("  Lancer l'IA maintenant ? (O/N) ").strip().lower().startswith(("o", "y"))
    ui.close()
    recap(state, term.ok, interrupted)
    if launch and IS_WIN:
        subprocess.Popen(["wscript.exe", str(ROOT / "NoctysAI.vbs")], creationflags=0x00000008)
        print("  Lancement de l'IA…\n")
    return 2 if interrupted else (1 if state.critical else 0)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except SystemExit:
        raise
    except KeyboardInterrupt:
        sys.stdout.write("\x1b[0m\x1b[?25h\x1b[?1049l\n  Installation interrompue.\n")
        sys.exit(2)
    except BaseException:
        # Plantage au démarrage : outils\installer.ps1 bascule alors sur l'installateur classique
        import traceback
        sys.stdout.write("\x1b[0m\x1b[?25h\x1b[?1049l")
        log(traceback.format_exc())
        traceback.print_exc()
        sys.exit(3)
