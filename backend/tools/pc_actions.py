"""Actions sur le PC de l'utilisateur, encadrées.

L'IA ne pilote PAS librement la souris et le clavier : elle choisit dans une liste d'actions précises,
exécutées par les fonctions de Windows (fermer une fenêtre, pause, onglet suivant…). Plus fiable et plus sûr.

- Chaque famille a un niveau réglable : libre / annonce (X s pour annuler) / demande (confirmation) / interdit.
- Jamais dans un gestionnaire de mots de passe, une banque, un paiement ; jamais de saisie de texte.
- Bouton d'arrêt immédiat (raccourci global) : bloque tout jusqu'à réactivation.
- Tout est noté dans le journal d'activité ; « annuler » quand c'est possible (rouvrir l'onglet, restaurer la fenêtre…).
- Hors Windows (tests), un simulateur remplace Windows : rien n'est touché.
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid
import webbrowser
from pathlib import Path

from tool_docs import plain

SENSITIVE = re.compile(r"bitwarden|1password|keepass|dashlane|lastpass|proton pass|enpass|mot de passe|password|"
                       r"banque|bank|boursorama|bnp|soci[ée]t[ée] g[ée]n[ée]rale|cr[ée]dit (agricole|mutuel)|caisse d.[ée]pargne|lcl|"
                       r"la banque postale|revolut|n26|paypal|lydia|stripe|paiement|checkout|payment|carte bancaire", re.I)
PHONE = "téléphone"
BROWSERS = re.compile(r"chrome|msedge|edge|firefox|brave|opera|vivaldi|arc", re.I)

# nom : (famille, description, paramètres, annulable)
ACTIONS = {
    "media_play_pause": ("media", "Lecture / pause", [], False),
    "media_pause": ("media", "Mettre en pause", [], False),
    "media_play": ("media", "Reprendre la lecture", [], False),
    "media_next": ("media", "Morceau suivant", [], False),
    "media_prev": ("media", "Morceau précédent", [], False),
    "volume_set": ("media", "Régler le volume", ["value"], True),
    "volume_up": ("media", "Monter le volume", ["steps"], True),
    "volume_down": ("media", "Baisser le volume", ["steps"], True),
    "volume_mute": ("media", "Couper / remettre le son", [], True),
    "window_close": ("windows", "Fermer une fenêtre", ["target"], False),
    "window_minimize": ("windows", "Réduire une fenêtre", ["target"], True),
    "window_maximize": ("windows", "Agrandir une fenêtre", ["target"], True),
    "window_restore": ("windows", "Restaurer une fenêtre", ["target"], False),
    "window_focus": ("windows", "Passer à une fenêtre", ["target"], False),
    "windows_side_by_side": ("windows", "Mettre deux fenêtres côte à côte", ["target", "target2"], False),
    "show_desktop": ("windows", "Afficher le bureau", [], True),
    "tab_close": ("browser", "Fermer l'onglet", ["target"], True),
    "tab_next": ("browser", "Onglet suivant", ["target"], False),
    "tab_prev": ("browser", "Onglet précédent", ["target"], False),
    "tab_reopen": ("browser", "Rouvrir le dernier onglet fermé", ["target"], False),
    "tab_new": ("browser", "Nouvel onglet", ["target"], False),
    "open_url": ("browser", "Ouvrir un lien dans ton navigateur", ["url"], False),
    "app_open": ("apps", "Ouvrir une application", ["target"], False),
    "app_close": ("apps", "Fermer une application", ["target"], False),
    "folder_open": ("files", "Ouvrir un dossier", ["path"], False),
    "downloads_tidy": ("files", "Ranger le dossier Téléchargements par type", [], True),
    "lock_pc": ("system", "Verrouiller le PC", [], False),
    "screenshot": ("system", "Capture d'écran", [], False),
    "power_timer": ("system", "Minuteur d'arrêt", ["what", "minutes"], False),
    "scene": ("scenes", "Lancer une scène", ["target"], False),
}
FAMILIES = {"media": "Musique et volume", "windows": "Fenêtres", "browser": "Onglets du navigateur", "apps": "Applications",
            "files": "Dossiers et fichiers", "system": "Système", "scenes": "Scènes"}
# Dossiers de l'utilisateur, tels qu'il les appelle → leur nom dans le registre de Windows (OneDrive a pu les déplacer)
FOLDERS = {"telechargements": ("{374DE290-123F-4565-9164-39C4925E467B}", "Downloads"), "downloads": ("{374DE290-123F-4565-9164-39C4925E467B}", "Downloads"),
           "documents": ("Personal", "Documents"), "mes documents": ("Personal", "Documents"), "images": ("My Pictures", "Pictures"), "photos": ("My Pictures", "Pictures"),
           "videos": ("My Video", "Videos"), "musique": ("My Music", "Music"), "bureau": ("Desktop", "Desktop"), "desktop": ("Desktop", "Desktop")}
APP_WORDS = {"calculette": "calculatrice", "calculator": "calculatrice", "notepad": "bloc-notes", "bloc note": "bloc-notes", "bloc notes": "bloc-notes", "explorateur": "explorateur de fichiers",
             "vscode": "visual studio code", "vs code": "visual studio code", "google chrome": "chrome", "reglages windows": "parametres", "gestionnaire de taches": "gestionnaire des taches"}


def known_folder(name: str) -> Path | None:
    f = FOLDERS.get(re.sub(r"^(le |la |les |mon |ma |mes |dossier )+", "", plain(name).strip()))
    if not f:
        return None
    if sys.platform == "win32":
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders") as k:
                return Path(os.path.expandvars(winreg.QueryValueEx(k, f[0])[0]))
        except OSError:
            pass
    return Path.home() / f[1]


def percent(v) -> int:
    """« 30 », « 30 % », 0.3 → 30."""
    m = re.search(r"\d+(?:[.,]\d+)?", str(v if v is not None else ""))
    if not m:
        raise ValueError("Donne un volume entre 0 et 100.")
    n = float(m[0].replace(",", "."))
    return max(0, min(100, round(n * 100 if isinstance(v, float) and 0 < n < 1 else n)))

VK = {"ctrl": 0x11, "shift": 0x10, "alt": 0x12, "win": 0x5B, "tab": 0x09, "w": 0x57, "t": 0x54, "d": 0x44,
      "play": 0xB3, "next": 0xB0, "prev": 0xB1, "mute": 0xAD, "vdown": 0xAE, "vup": 0xAF}
DOC_KINDS = {"Images": {".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".heic", ".svg"}, "Vidéos": {".mp4", ".mkv", ".mov", ".avi", ".webm"},
             "Musique": {".mp3", ".wav", ".flac", ".ogg", ".m4a"}, "Documents": {".pdf", ".doc", ".docx", ".txt", ".odt", ".xls", ".xlsx", ".ppt", ".pptx", ".csv", ".md"},
             "Archives": {".zip", ".rar", ".7z", ".tar", ".gz"}, "Programmes": {".exe", ".msi"}}


# =========================================================================== Windows
class WinBackend:
    name = "windows"

    def __init__(self):
        import ctypes
        from ctypes import wintypes
        self.ct, self.wt = ctypes, wintypes
        self.u32 = ctypes.windll.user32
        self.k32 = ctypes.windll.kernel32

    def _title(self, h) -> str:
        n = self.u32.GetWindowTextLengthW(h)
        buf = self.ct.create_unicode_buffer(n + 1)
        self.u32.GetWindowTextW(h, buf, n + 1)
        return buf.value

    def _proc(self, h) -> str:
        pid = self.wt.DWORD()
        self.u32.GetWindowThreadProcessId(h, self.ct.byref(pid))
        hp = self.k32.OpenProcess(0x1000, False, pid.value)   # PROCESS_QUERY_LIMITED_INFORMATION
        if not hp:
            return ""
        try:
            buf = self.ct.create_unicode_buffer(520)
            size = self.wt.DWORD(520)
            if self.k32.QueryFullProcessImageNameW(hp, 0, buf, self.ct.byref(size)):
                return os.path.basename(buf.value)
        finally:
            self.k32.CloseHandle(hp)
        return ""

    def windows(self) -> list:
        out = []
        cb_t = self.ct.WINFUNCTYPE(self.ct.c_bool, self.wt.HWND, self.wt.LPARAM)

        def cb(h, _):
            if self.u32.IsWindowVisible(h) and self.u32.GetWindowTextLengthW(h) > 0 and not self.u32.GetWindow(h, 4):  # GW_OWNER
                t = self._title(h)
                if t and t not in ("Program Manager",):
                    out.append({"id": int(h), "title": t, "app": self._proc(h), "minimized": bool(self.u32.IsIconic(h))})
            return True
        self.u32.EnumWindows(cb_t(cb), 0)
        fg = int(self.u32.GetForegroundWindow() or 0)
        for w in out:
            w["active"] = w["id"] == fg
        return out

    def foreground(self) -> dict:
        h = self.u32.GetForegroundWindow()
        return {"id": int(h or 0), "title": self._title(h) if h else "", "app": self._proc(h) if h else ""}

    def keys(self, *names):
        codes = [VK[n] for n in names]
        for c in codes:
            self.u32.keybd_event(c, 0, 0, 0)
        for c in reversed(codes):
            self.u32.keybd_event(c, 0, 2, 0)

    def focus(self, wid: int):
        h = self.wt.HWND(wid)
        if self.u32.IsIconic(h):
            self.u32.ShowWindow(h, 9)
        self.u32.keybd_event(VK["alt"], 0, 0, 0)      # Windows n'autorise le premier plan qu'après une touche
        self.u32.SetForegroundWindow(h)
        self.u32.keybd_event(VK["alt"], 0, 2, 0)
        time.sleep(0.12)

    def show(self, wid: int, cmd: int):
        self.u32.ShowWindow(self.wt.HWND(wid), cmd)

    def close(self, wid: int):
        self.u32.PostMessageW(self.wt.HWND(wid), 0x0010, 0, 0)   # WM_CLOSE : l'appli peut demander d'enregistrer

    def side_by_side(self, a: int, b: int):
        sw, sh = self.u32.GetSystemMetrics(16), self.u32.GetSystemMetrics(17)   # zone utile de l'écran principal
        for i, wid in enumerate((a, b)):
            self.show(wid, 9)
            self.u32.MoveWindow(self.wt.HWND(wid), i * sw // 2, 0, sw // 2, sh, True)

    def lock(self):
        self.u32.LockWorkStation()

    def open_app(self, path: str):
        os.startfile(path)   # noqa

    def open_path(self, path: str):
        os.startfile(path)   # noqa

    def screenshot(self, dest: Path) -> str:
        from PIL import ImageGrab
        dest.parent.mkdir(parents=True, exist_ok=True)
        ImageGrab.grab(all_screens=True).save(dest)
        return str(dest)


# =========================================================================== simulateur (tests, Linux)
class DryBackend:
    name = "simulation"

    def __init__(self):
        self.log = []
        self.wins = [{"id": 101, "title": "YouTube — Lofi girl - Google Chrome", "app": "chrome.exe", "minimized": False, "active": True},
                     {"id": 102, "title": "main.py - NoctysAI - Visual Studio Code", "app": "Code.exe", "minimized": False, "active": False},
                     {"id": 103, "title": "Discord", "app": "Discord.exe", "minimized": False, "active": False},
                     {"id": 104, "title": "Bitwarden", "app": "Bitwarden.exe", "minimized": False, "active": False}]

    def windows(self):
        return [dict(w) for w in self.wins]

    def foreground(self):
        w = next((w for w in self.wins if w["active"]), {"id": 0, "title": "", "app": ""})
        return {"id": w["id"], "title": w["title"], "app": w["app"]}

    def keys(self, *names):
        self.log.append(("keys",) + names)

    def focus(self, wid):
        for w in self.wins:
            w["active"] = w["id"] == wid
        self.log.append(("focus", wid))

    def show(self, wid, cmd):
        for w in self.wins:
            if w["id"] == wid:
                w["minimized"] = cmd == 6
        self.log.append(("show", wid, cmd))

    def close(self, wid):
        self.wins = [w for w in self.wins if w["id"] != wid]
        self.log.append(("close", wid))

    def side_by_side(self, a, b):
        self.log.append(("side", a, b))

    def lock(self):
        self.log.append(("lock",))

    def open_app(self, path):
        self.log.append(("app", path))

    def open_path(self, path):
        self.log.append(("open", path))

    def screenshot(self, dest):
        self.log.append(("shot", str(dest)))
        return str(dest)


def default_backend():
    if sys.platform == "win32":
        try:
            return WinBackend()
        except Exception:
            pass
    return DryBackend()


# =========================================================================== le pilote
class PCActions:
    def __init__(self, settings_get, data_dir: Path, audit=None, notify=None, backend=None, browser_open=None):
        """settings_get() -> dict des réglages effectifs (actions.*) ; notify(event) prévient l'interface."""
        self.settings_get = settings_get
        self.dir = Path(data_dir)
        self.audit = audit
        self.notify = notify or (lambda e: None)
        self.backend = backend or default_backend()
        self.browser_open = browser_open or webbrowser.open
        self.pc = None            # PCRemote (tools/pc_remote.py) : volume exact, son en cours, menu Démarrer ; branché par main.py
        self.timer = None         # minuteur d'arrêt et scènes (tools/scenes.py), branchés par main.py
        self.run_scene = None
        self.stopped = False
        self.pending = {}
        self.undo_stack = []
        self._lock = threading.Lock()

    # ---------------------------------------------------------------- applications de l'utilisateur
    def _apps_file(self) -> Path:
        return self.dir / "applications.json"

    def apps(self) -> list:
        import json
        try:
            return json.loads(self._apps_file().read_text(encoding="utf-8"))
        except Exception:
            return []

    def save_apps(self, items: list) -> list:
        import json
        clean = []
        for a in items or []:
            n, p = str(a.get("name", "")).strip()[:60], str(a.get("path", "")).strip()[:400]
            if n and p:
                clean.append({"name": n, "path": p})
        self.dir.mkdir(parents=True, exist_ok=True)
        self._apps_file().write_text(json.dumps(clean, ensure_ascii=False, indent=1), encoding="utf-8")
        return clean

    def find_app(self, name: str) -> dict:
        """L'application demandée : d'abord dans ta liste, sinon dans le menu Démarrer. « ouvre la calculette » → Calculatrice."""
        import difflib
        w = re.sub(r"^(l'|le |la |les |mon |ma |l.application |application )+", "", plain(name).strip())
        w = APP_WORDS.get(w, w)
        mine = [{"name": a["name"], "open": lambda a=a: self.backend.open_app(a["path"])} for a in self.apps()]
        menu = []
        try:
            menu = [{"name": a["name"], "open": lambda a=a: self.pc.open_app(a["id"])} for a in (self.pc.apps() if self.pc else [])]
        except Exception:      # menu Démarrer illisible : il reste la liste de l'utilisateur
            pass
        if not w:
            raise ValueError("Quelle application ?")
        for items in (mine, menu):
            names = [(plain(a["name"]), a) for a in items]
            hit = next((a for n, a in names if n == w), None) or next((a for n, a in sorted(names, key=lambda x: len(x[0])) if n.startswith(w)), None) \
                or next((a for n, a in sorted(names, key=lambda x: len(x[0])) if re.search(rf"\b{re.escape(w)}\b", n)), None) \
                or next((a for n, a in sorted(names, key=lambda x: -len(x[0])) if len(n) > 3 and re.search(rf"\b{re.escape(n)}\b", w)), None)
            if not hit:
                close = difflib.get_close_matches(w, [n for n, _ in names], n=1, cutoff=0.78)
                hit = next((a for n, a in names if close and n == close[0]), None)
            if hit:
                return hit
        near = difflib.get_close_matches(w, [plain(a["name"]) for a in menu + mine], n=4, cutoff=0.4)
        raise ValueError(f"Je ne trouve pas « {name} » dans le menu Démarrer." + (" Le plus proche : " + ", ".join(a["name"] for a in menu + mine if plain(a["name"]) in near)[:200] + "." if near else ""))

    # ---------------------------------------------------------------- outils
    def catalog(self) -> dict:
        st = self.settings_get()
        return {"backend": self.backend.name, "stopped": self.stopped, "enabled": st.get("actions.enabled", True),
                "families": [{"key": k, "name": n, "level": st.get("actions." + k, "demande")} for k, n in FAMILIES.items()],
                "actions": [{"name": a, "family": f, "label": l, "params": p, "undo": u} for a, (f, l, p, u) in ACTIONS.items()],
                "pending": [self._public(r) for r in self.pending.values()], "apps": self.apps()}

    def windows(self) -> list:
        return [w for w in self.backend.windows()]

    def find(self, target: str, browser_only: bool = False) -> dict | None:
        ws = self.windows()
        if browser_only:
            ws = [w for w in ws if BROWSERS.search(w["app"]) or BROWSERS.search(w["title"])]
        if not target or target in ("cette", "active", "actuelle", "ceci", "this"):
            fg = self.backend.foreground()
            if browser_only and not (BROWSERS.search(fg.get("app", "")) or BROWSERS.search(fg.get("title", ""))):
                return ws[0] if ws else None
            return next((w for w in ws if w["id"] == fg["id"]), None) or (fg if fg.get("id") else None)
        t = target.lower()
        scored = []
        for w in ws:
            hay = (w["title"] + " " + w["app"]).lower()
            if t in hay:
                scored.append((0 if hay.startswith(t) else 1, len(hay), w))
            elif all(part in hay for part in t.split()):
                scored.append((2, len(hay), w))
        scored.sort(key=lambda x: (x[0], x[1]))
        return scored[0][2] if scored else None

    # ---------------------------------------------------------------- mode contrôle (depuis le chat)
    # Pendant le mode contrôle, les actions de la liste fixe s'exécutent sans confirmation (les « interdites » restent
    # interdites, jamais de banque / paiement / mots de passe). Il s'arrête tout seul après 30 min, ou avec Échap.
    control_until: float = 0.0

    def control_active(self) -> bool:
        return (not self.stopped) and time.time() < self.control_until

    def control(self, on: bool, minutes: int = 30) -> dict:
        if on:
            self.stopped = False
            self.control_until = time.time() + max(1, min(120, int(minutes))) * 60
        else:
            self.control_until = 0.0
        self.notify({"kind": "pc_control", "on": self.control_active(), "until": self.control_until})
        return {"ok": True, "on": self.control_active(), "until": self.control_until}

    def stop(self) -> dict:
        self.control_until = 0.0
        self.stopped = True
        n = len(self.pending)
        self.pending.clear()
        self.notify({"kind": "pc_stopped"})
        return {"ok": True, "cancelled": n, "message": "Actions sur le PC bloquées. Réactive-les dans la page Compagnon."}

    def resume(self) -> dict:
        self.stopped = False
        return {"ok": True}

    # ---------------------------------------------------------------- demande
    def request(self, action: str, args: dict | None = None, source: str = "ia", voice_owner: bool = True) -> dict:
        args = dict(args or {})
        if action not in ACTIONS:
            return {"ok": False, "error": f"Action inconnue. Actions possibles : {', '.join(ACTIONS)}"}
        st = self.settings_get()
        fam, label, _, _ = ACTIONS[action]
        if not st.get("actions.enabled", True):
            return {"ok": False, "error": "Les actions sur le PC sont désactivées dans la page Compagnon."}
        if self.stopped:
            return {"ok": False, "error": "Actions bloquées par le bouton d'arrêt. L'utilisateur doit les réactiver."}
        if not voice_owner:
            return {"ok": False, "error": "Seul l'utilisateur peut demander une action sur son PC."}
        level = st.get("actions." + fam, "demande")
        if level == "interdit":
            return {"ok": False, "error": f"« {FAMILIES[fam]} » est interdit dans les réglages."}
        if self.control_active() and source in ("ia", "toi"):
            level = "libre"          # mode contrôle : pas de confirmation (Échap arrête tout)
        # cible et sécurité
        target = None
        if fam in ("windows", "browser", "apps") and action not in ("open_url", "app_open", "show_desktop"):
            target = self.find(args.get("target", ""), browser_only=(fam == "browser"))
            if not target:
                return {"ok": False, "error": "Je ne trouve pas cette fenêtre." + (" Aucun navigateur ouvert." if fam == "browser" else "")}
            if SENSITIVE.search(target.get("title", "") + " " + target.get("app", "")):
                return {"ok": False, "error": "Je n'agis jamais sur un gestionnaire de mots de passe, une banque ou un paiement."}
        if action == "open_url":
            u = str(args.get("url", ""))
            if not re.match(r"^https?://", u):
                return {"ok": False, "error": "Lien invalide (http ou https seulement)."}
            if SENSITIVE.search(u):
                level = "demande"
        # Ce qui ne peut pas marcher échoue tout de suite, pas après ta confirmation
        try:
            if action == "app_open":
                args["_app"] = self.find_app(args.get("target") or args.get("name") or args.get("app") or "")
                if SENSITIVE.search(args["_app"]["name"]):
                    level = "demande"
                label = f"Ouvrir {args['_app']['name']}"
            elif action == "volume_set":
                args["value"] = percent(next((args[k] for k in ("value", "level", "volume", "percent", "steps") if args.get(k) is not None), None))
                label = f"Volume à {args['value']} %"
            elif action == "folder_open":
                p = known_folder(str(args.get("path") or args.get("target") or "")) or Path(os.path.expandvars(os.path.expanduser(str(args.get("path") or args.get("target") or "")))).resolve()
                if not p.is_dir():
                    raise ValueError(f"Le dossier « {args.get('path') or args.get('target')} » n'existe pas.")
                args["path"] = str(p)
                label = f"Ouvrir le dossier {p.name}"
            elif action == "power_timer":
                what = {"eteins": "eteindre", "arret": "eteindre", "arreter": "eteindre", "shutdown": "eteindre", "sleep": "veille", "restart": "redemarrer", "redemarrage": "redemarrer",
                        "cancel": "annuler", "stop": "annuler"}.get(plain(str(args.get("what") or "eteindre")), plain(str(args.get("what") or "eteindre")))
                if what not in ("eteindre", "veille", "redemarrer", "annuler"):
                    raise ValueError("what doit valoir eteindre, veille, redemarrer ou annuler.")
                mins = max(1, min(720, int(float(args.get("minutes") or args.get("value") or 1))))
                args.update(what=what, minutes=mins)
                label = {"eteindre": "Éteindre ce PC", "veille": "Mettre ce PC en veille", "redemarrer": "Redémarrer ce PC", "annuler": "Annuler le minuteur d'arrêt"}[what] + ("" if what == "annuler" else f" dans {mins} min")
                level = "libre" if what == "annuler" else level
            elif action == "scene":
                if not self.run_scene:
                    raise ValueError("Scènes indisponibles.")
                args["_scene"] = self.run_scene.find(str(args.get("target") or args.get("name") or ""))
                if not args["_scene"]:
                    raise ValueError("Scène inconnue. Scènes : " + ", ".join(x["name"] for x in self.run_scene.list()) + ".")
                label = f"Lancer la scène {args['_scene']['name']}"
        except ValueError as e:
            return {"ok": False, "error": str(e)}
        if action == "windows_side_by_side":
            t2 = self.find(args.get("target2", ""))
            if not t2 or t2["id"] == (target or {}).get("id"):
                return {"ok": False, "error": "Il me faut deux fenêtres différentes."}
            args["_t2"] = t2
        req = {"id": "a" + uuid.uuid4().hex[:8], "action": action, "label": label, "family": fam, "args": {k: v for k, v in args.items() if not k.startswith("_")},
               "target": target and {"id": target["id"], "title": target["title"][:90], "app": target.get("app", "")},
               "level": level, "t": time.time(), "source": source}
        req["_args"] = args
        if level == "libre":
            return self._run(req)
        req["due"] = time.time() + int(st.get("actions.announce_s", 3)) if level == "annonce" else None
        with self._lock:
            self.pending[req["id"]] = req
        if source != PHONE:
            self.notify({"kind": "pc_pending", "request": self._public(req)})
        what = f"{label}" + (f" « {req['target']['title'][:50]} »" if req.get("target") else "")
        return {"ok": True, "status": "annoncee" if level == "annonce" else "en_attente", "id": req["id"],
                "message": (f"J'annonce : {what} dans {st.get('actions.announce_s', 3)} s (l'utilisateur peut annuler)." if level == "annonce"
                            else f"J'attends la confirmation de l'utilisateur : {what}.")}

    @staticmethod
    def _public(r: dict) -> dict:
        return {k: v for k, v in r.items() if not k.startswith("_")}

    def confirm(self, rid: str) -> dict:
        with self._lock:
            req = self.pending.pop(rid, None)
        if not req:
            return {"ok": False, "error": "Demande expirée ou déjà traitée."}
        if self.stopped:
            return {"ok": False, "error": "Actions bloquées."}
        return self._run(req)

    def cancel(self, rid: str) -> dict:
        with self._lock:
            req = self.pending.pop(rid, None)
        if req:
            self.notify({"kind": "pc_cancelled", "id": rid})
            self._audit(req, False, "annulée par l'utilisateur")
        return {"ok": bool(req)}

    def tick(self) -> list:
        """À appeler régulièrement : exécute les actions annoncées dont le délai est passé."""
        now, done = time.time(), []
        for rid, req in list(self.pending.items()):
            if req.get("due") and now >= req["due"]:
                with self._lock:
                    if self.pending.pop(rid, None) is None:
                        continue
                done.append(self._run(req))
        return done

    # ---------------------------------------------------------------- téléphone : un geste sur l'écran vaut demande ET confirmation
    def from_phone(self, action: str, args: dict | None = None, wid: int = 0) -> dict:
        """Même liste d'actions, mêmes interdits (réglages, bouton d'arrêt, banque, mots de passe). wid : fenêtre choisie dans la liste."""
        if wid:
            w = next((x for x in self.windows() if x["id"] == wid), None)
            if not w:
                return {"ok": False, "error": "Cette fenêtre est déjà fermée."}
            if SENSITIVE.search(w["title"] + " " + w["app"]):
                return {"ok": False, "error": "Je n'agis jamais sur un gestionnaire de mots de passe, une banque ou un paiement."}
            st = self.settings_get()
            if self.stopped or not st.get("actions.enabled", True) or st.get("actions.windows") == "interdit" or action not in ACTIONS:
                return {"ok": False, "error": "Actions bloquées sur le PC."}
            return self._run({"id": "t" + uuid.uuid4().hex[:8], "action": action, "label": ACTIONS[action][1], "family": "windows", "args": {}, "_args": {},
                              "target": {"id": w["id"], "title": w["title"][:90], "app": w["app"]}, "source": PHONE})
        r = self.request(action, args, PHONE)
        return self.confirm(r["id"]) if r.get("ok") and r.get("status") in ("annoncee", "en_attente") else r

    # ---------------------------------------------------------------- exécution
    def _audit(self, req, ok, res):
        if self.audit and not (req.get("source") == PHONE and req.get("family") == "media" and ok):      # chaque cran de volume n'a rien à faire dans le journal
            try:
                self.audit.add("pc_" + req["action"], {**req["args"], **({"cible": req["target"]["title"]} if req.get("target") else {})}, ok, 0, res)
            except Exception:
                pass

    def _run(self, req: dict) -> dict:
        b, a, args = self.backend, req["action"], req.get("_args", {})
        tid = (req.get("target") or {}).get("id")
        undo = None
        try:
            if a == "media_play_pause":
                b.keys("play")
            elif a in ("media_pause", "media_play"):      # la touche « lecture/pause » bascule : on ne l'envoie que si elle va dans le bon sens
                on = self._sounding()
                if on is None or on == (a == "media_pause"):
                    b.keys("play")
                else:
                    req["label"] = "Rien ne jouait" if a == "media_pause" else "Ça joue déjà"
            elif a == "volume_set":
                n, was = args["value"], None
                try:
                    was = round(self.pc.volume()["level"] * 100)
                    self.pc.volume(level=n / 100, mute=False if n else None)
                except Exception:      # volume exact indisponible : on descend à zéro puis on remonte, 2 % par appui
                    for _ in range(50):
                        b.keys("vdown")
                    for _ in range(round(n / 2)):
                        b.keys("vup")
                undo = ("volume_set", {"value": was}) if was is not None else None
            elif a == "media_next":
                b.keys("next")
            elif a == "media_prev":
                b.keys("prev")
            elif a in ("volume_up", "volume_down"):
                n = max(1, min(25, int(args.get("steps", 5))))
                for _ in range(n):
                    b.keys("vup" if a == "volume_up" else "vdown")
                undo = ("volume_down" if a == "volume_up" else "volume_up", {"steps": n})
            elif a == "volume_mute":
                b.keys("mute")
                undo = ("volume_mute", {})
            elif a == "window_close":
                b.close(tid)
            elif a == "window_minimize":
                b.show(tid, 6)
                undo = ("window_restore", {"_id": tid})
            elif a == "window_maximize":
                b.show(tid, 3)
                undo = ("window_restore", {"_id": tid})
            elif a == "window_restore":
                b.show(tid, 9)
            elif a == "window_focus":
                b.focus(tid)
            elif a == "windows_side_by_side":
                b.side_by_side(tid, args["_t2"]["id"])
            elif a == "show_desktop":
                b.keys("win", "d")
                undo = ("show_desktop", {})
            elif a.startswith("tab_"):
                b.focus(tid)
                keys = {"tab_close": ("ctrl", "w"), "tab_next": ("ctrl", "tab"), "tab_prev": ("ctrl", "shift", "tab"),
                        "tab_reopen": ("ctrl", "shift", "t"), "tab_new": ("ctrl", "t")}[a]
                b.keys(*keys)
                if a == "tab_close":
                    undo = ("tab_reopen", {"_id": tid})
            elif a == "open_url":
                self.browser_open(args["url"])
            elif a == "app_open":
                args["_app"]["open"]()
            elif a == "app_close":
                b.close(tid)
            elif a == "folder_open":
                b.open_path(args["path"])
            elif a == "downloads_tidy":
                moved = self._tidy(Path(args.get("path") or Path.home() / "Downloads"))
                undo = ("_untidy", {"moved": moved})
            elif a == "lock_pc":
                b.lock()
            elif a == "screenshot":
                dest = self.dir / "captures" / time.strftime("capture-%Y%m%d-%H%M%S.png")
                req["file"] = b.screenshot(dest)
            elif a == "power_timer":
                if args["what"] == "annuler":
                    if not self.timer.cancel():
                        req["label"] = "Aucun minuteur en cours"
                else:
                    self.timer.set(args["what"], args["minutes"], "l'IA" if req.get("source") == "ia" else "")
            elif a == "scene":
                threading.Thread(target=self.run_scene.go, args=(args["_scene"], req.get("source", "")), daemon=True).start()
            res = {"ok": True, "status": "faite", "id": req["id"], "message": f"Fait : {req['label']}" + (f" « {req['target']['title'][:50]} »" if req.get("target") else "") + ".",
                   "undo": bool(undo)}
            if undo:
                self.undo_stack = (self.undo_stack + [{"id": req["id"], "label": req["label"], "undo": undo, "target": tid}])[-20:]
            self._audit(req, True, res["message"])
            if req.get("source") != PHONE:      # sur le téléphone, le bouton réagit déjà
                self.notify({"kind": "pc_done", "id": req["id"], "message": res["message"], "undo": bool(undo)})
            return res
        except Exception as e:
            self._audit(req, False, str(e))
            self.notify({"kind": "pc_failed", "id": req["id"], "message": str(e)})
            return {"ok": False, "id": req["id"], "error": str(e)}

    def _sounding(self):
        try:
            return bool(self.pc.sounding())
        except Exception:      # pas de sortie son : on ne sait pas
            return None

    def _tidy(self, folder: Path) -> list:
        if not folder.is_dir():
            raise ValueError("Dossier Téléchargements introuvable.")
        moved = []
        for f in folder.iterdir():
            if not f.is_file():
                continue
            kind = next((k for k, exts in DOC_KINDS.items() if f.suffix.lower() in exts), None)
            if not kind:
                continue
            dest_dir = folder / kind
            dest_dir.mkdir(exist_ok=True)
            dest = dest_dir / f.name
            i = 1
            while dest.exists():
                dest = dest_dir / f"{f.stem} ({i}){f.suffix}"
                i += 1
            shutil.move(str(f), str(dest))
            moved.append([str(dest), str(f)])
        return moved

    def undo(self, rid: str = "") -> dict:
        item = next((u for u in reversed(self.undo_stack) if not rid or u["id"] == rid), None)
        if not item:
            return {"ok": False, "error": "Rien à annuler."}
        self.undo_stack.remove(item)
        name, args = item["undo"]
        b = self.backend
        try:
            if name == "_untidy":
                for dest, src in args["moved"]:
                    if Path(dest).exists() and not Path(src).exists():
                        shutil.move(dest, src)
            elif name == "window_restore":
                b.show(args["_id"], 9)
            elif name == "tab_reopen":
                b.focus(args["_id"])
                b.keys("ctrl", "shift", "t")
            elif name == "volume_set":
                self.pc.volume(level=args["value"] / 100)
            elif name == "volume_mute":
                b.keys("mute")
            elif name == "show_desktop":
                b.keys("win", "d")
            elif name in ("volume_up", "volume_down"):
                for _ in range(args["steps"]):
                    b.keys("vup" if name == "volume_up" else "vdown")
            return {"ok": True, "message": f"Annulé : {item['label']}."}
        except Exception as e:
            return {"ok": False, "error": str(e)}
