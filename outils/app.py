"""NoctysAI — l'application (fenêtre native, sans navigateur à part).

Une vraie fenêtre Windows qui utilise WebView2, le moteur web déjà intégré à Windows 10/11 (via pywebview) :
pas de deuxième navigateur complet à lancer, pas d'extensions, pas de synchronisation, pas d'onglets. Ce qu'on coupe
en plus pour consommer moins : traduction, SmartScreen en ligne, téléchargements de composants, réseau d'arrière-plan,
et au plus 2 processus de rendu.

- Une seule instance : relancer l'icône ramène la fenêtre au premier plan.
- Fenêtre de démarrage tout de suite, puis l'interface dès que le serveur répond.
- Démarre seulement ce qui manque : Ollama, le serveur (sous son superviseur). Docker Desktop seulement si l'option
  « docker » de lancement.json est vraie (il consomme 1,5 à 2 Go de RAM).
- Taille et position de la fenêtre retenues.
- Fermer la fenêtre arrête l'IA et libère la mémoire (ou la laisse tourner : lancement.json → "fermer": "arriere_plan").
- Sans pywebview : fenêtre « app » de Chrome/Brave/Chromium (jamais Edge), sinon le navigateur par défaut.

Lancement : NoctysAI.exe (icône du bureau ; NoctysAI.vbs en secours) → venv\\Scripts\\pythonw.exe outils\\app.py
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import threading
import time
import traceback
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
IS_WIN = os.name == "nt"
LOG = ROOT / "logs" / "app.log"


def _writable_dir(p: Path) -> bool:
    """Vrai test d'écriture (os.access ment sous Windows : un dossier peut refuser l'écriture malgré tout)."""
    try:
        p.mkdir(parents=True, exist_ok=True)
        t = p / f".essai-{os.getpid()}"
        t.write_text("ok", encoding="utf-8")
        t.unlink()
        return True
    except OSError:
        return False


def _state_dir() -> Path:
    """Dossier des préférences de la fenêtre. %LOCALAPPDATA%\\NoctysAI d'habitude ; s'il refuse l'écriture
    (créé par un programme lancé en administrateur, droits abîmés…), on prend un dossier dans NoctysAI."""
    for c in (Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "NoctysAI",
              ROOT / "memory" / "fenetre",
              Path(os.environ.get("TEMP") or Path.home()) / "NoctysAI"):
        if _writable_dir(c):
            return c
    return ROOT / "memory" / "fenetre"


STATE_DIR = _state_dir()
NO_WINDOW = 0x08000000 if IS_WIN else 0
LEAN = ["--disable-features=Translate,OptimizationGuideModelDownloading,OptimizationHintsFetching,"
        "MediaRouter,AutofillServerCommunication",
        "--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-pings",
        "--renderer-process-limit=2", "--disable-breakpad", "--no-first-run", "--no-default-browser-check"]


def log(msg: str):
    try:
        LOG.parent.mkdir(exist_ok=True)
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + msg + "\n")
    except OSError:
        pass


def port() -> int:
    try:
        m = re.search(r"^\s*port:\s*(\d+)", (ROOT / "config.yaml").read_text(encoding="utf-8"), re.M)
        return int(m.group(1)) if m else 8787
    except OSError:
        return 8787


URL = f"http://127.0.0.1:{port()}/"


def launch_prefs() -> dict:
    try:
        return json.loads((ROOT / "lancement.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def up(url: str, timeout: float = 1.5) -> bool:
    try:
        urllib.request.urlopen(url, timeout=timeout).read(1)
        return True
    except Exception:
        return False


def closing() -> bool:
    """NoctysAI est-elle en train de se fermer ? (le serveur qui finit, puis outils/arret.ps1, qui ferme tout le reste)"""
    try:
        urllib.request.urlopen(URL + "health", timeout=2).read()
    except urllib.error.HTTPError as e:
        if e.code == 503:
            return True
    except Exception:  # noqa: BLE001
        pass
    if IS_WIN:
        import ctypes
        k32 = ctypes.WinDLL("kernel32")
        k32.OpenMutexW.restype = ctypes.c_void_p
        h = k32.OpenMutexW(0x00100000, False, "NoctysAI.Arret")
        if h:
            k32.CloseHandle(ctypes.c_void_p(h))
            return True
    try:
        return 0 <= time.time() - (ROOT / "logs" / "fermeture").stat().st_mtime < 6      # le script démarre
    except OSError:
        return False


def wait_closing():
    """Rouverte pendant qu'elle se ferme : on la laisse finir, sinon elle arrêterait aussi la nouvelle session."""
    t0, mark = time.time(), ROOT / "logs" / "relance"
    if not closing():
        return
    log("une fermeture est en cours : on la laisse finir")
    try:
        mark.write_text(str(int(t0)), encoding="utf-8")      # arret.ps1 le voit et laisse Ollama et Docker en marche
    except OSError:
        pass
    while closing() and time.time() - t0 < 45:
        time.sleep(0.25)
    mark.unlink(missing_ok=True)
    log(f"fermeture terminée ({time.time() - t0:.0f} s)")


def app_hwnd() -> int:
    """La fenêtre de l'application, et pas un dossier « NoctysAI » ouvert dans l'Explorateur (même titre)."""
    import ctypes
    from ctypes import wintypes
    u32, found = ctypes.windll.user32, []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def each(h, _):
        t, c = ctypes.create_unicode_buffer(64), ctypes.create_unicode_buffer(64)
        u32.GetWindowTextW(h, t, 64)
        if t.value == "NoctysAI":
            u32.GetClassNameW(h, c, 64)
            if c.value != "CabinetWClass":
                found.append(h)
                return False
        return True
    u32.EnumWindows(each, 0)
    return found[0] if found else 0


# ---------- une seule instance ----------
def single_instance() -> bool:
    if not IS_WIN:
        return True
    import ctypes
    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.CreateMutexW.restype = ctypes.c_void_p
    k32.CreateMutexW(None, False, "NoctysAI.App.Instance")
    if ctypes.get_last_error() == 183:   # ERROR_ALREADY_EXISTS : on ramène la fenêtre existante
        u32 = ctypes.windll.user32
        for _ in range(48):              # l'autre est peut-être encore en train de s'ouvrir
            hwnd = app_hwnd()
            if hwnd:
                u32.ShowWindow(hwnd, 9)   # SW_RESTORE
                u32.SetForegroundWindow(hwnd)
                return False
            time.sleep(0.25)
        log("une instance sans fenêtre était restée ouverte : on ouvre quand même")
    try:
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("NoctysAI.App")
    except Exception:
        pass
    return True


# ---------- démarrage de ce qui manque ----------
def build_images():
    """Images de la sandbox et du bureau virtuel, construites sans faire attendre, seulement si leur contenu a changé.
    Pendant ce temps la sandbox marche en mode local, puis bascule toute seule sur Docker."""
    import shutil
    from tools.docker_doctor import IMAGES, built_hashes, context_hash, save_built_hash
    want, known = {tag: context_hash(ROOT / ctx) for tag, ctx, _ in IMAGES}, built_hashes(ROOT)
    if not shutil.which("docker") or all(known.get(t) == h for t, h in want.items()):
        return
    log("images Docker : construction en arrière-plan (logs\\images.log)")
    code = subprocess.run(["cmd", "/c", str(ROOT / "outils" / "build_images.bat")], cwd=str(ROOT), creationflags=NO_WINDOW).returncode
    log(f"images Docker : {'prêtes' if code == 0 else f'pas encore (code {code}), nouvel essai à la prochaine ouverture'}")
    if code == 0:
        for t, ctx, _ in IMAGES:      # l'empreinte est relue : la liste des langages a pu être complétée pendant la construction
            save_built_hash(ROOT, t, context_hash(ROOT / ctx))


_backend_once = threading.Lock()


def start_backend():
    """Une seule fois, même si la fenêtre de secours prend le relais (sinon deux serveurs se disputeraient le port)."""
    if not _backend_once.acquire(blocking=False):
        return
    try:
        _start_backend()
    except Exception:  # noqa: BLE001
        log("ERREUR au démarrage du serveur\n" + traceback.format_exc())


def _start_backend():
    """Ollama puis le serveur ; en arrière-plan pendant que la fenêtre de démarrage s'affiche."""
    wait_closing()
    env = dict(os.environ, PYTHONUTF8="1", PYTHONIOENCODING="utf-8", OLLAMA_FLASH_ATTENTION="1", OLLAMA_KV_CACHE_TYPE="q8_0",
               OLLAMA_KEEP_ALIVE="1h", OLLAMA_GPU_OVERHEAD="1073741824", OLLAMA_NUM_PARALLEL="1", OLLAMA_MAX_LOADED_MODELS="1")
    env.update({k: str(v) for k, v in (launch_prefs().get("ollama_env") or {}).items() if k.startswith("OLLAMA_")})   # profil de la machine
    if not up("http://127.0.0.1:11434/api/tags"):
        try:
            sys.path.insert(0, str(ROOT / "backend"))
            from tools import ollama_run
            log("Ollama lancé en arrière-plan" if ollama_run.start(env) else "Ollama introuvable")
        except OSError as e:
            log(f"Ollama introuvable : {e}")
    if launch_prefs().get("docker", True) and IS_WIN:
        # Docker Desktop dans un fil à part : même s'il est bloqué ou cassé, NoctysAI s'ouvre quand même
        # (la sandbox passe en mode local en attendant). Jamais de « docker info » sans limite de temps ici.
        def _docker():
            try:
                sys.path.insert(0, str(ROOT / "backend"))
                from tools import docker_launch
                if docker_launch.DOCKER_DESKTOP.exists() and not docker_launch.running():
                    import psutil
                    from tools.machine_tier import reserve_for
                    m = psutil.virtual_memory()
                    if m.available / 1024 ** 3 < reserve_for(m.total / 1024 ** 3) + 3:      # Docker en prend 2 à 4
                        log(f"Docker Desktop laissé éteint : {m.available / 1024 ** 3:.1f} Go de RAM libres seulement (Contrôle → Docker pour le lancer)")
                        return
                    log(f"Docker Desktop : {docker_launch.start()}")
                build_images()
            except Exception as e:  # noqa: BLE001
                log(f"Docker Desktop : {e}")
        threading.Thread(target=_docker, daemon=True).start()
    if up(URL + "health"):
        return
    py = ROOT / ("venv/Scripts/python.exe" if IS_WIN else "venv/bin/python")
    (ROOT / "logs").mkdir(exist_ok=True)
    out = open(ROOT / "logs" / "serveur.log", "a", encoding="utf-8")
    err = open(ROOT / "logs" / "serveur-erreurs.log", "a", encoding="utf-8")
    subprocess.Popen([str(py if py.exists() else sys.executable), str(ROOT / "outils" / "superviseur.py")], cwd=str(ROOT), env=env,
                     stdout=out, stderr=err, creationflags=NO_WINDOW)
    log("serveur lancé")


def stop_backend():
    try:
        # Fermeture complète : serveur, superviseur, modèle, Ollama, VM et sandbox, serveurs MCP, personnage du bureau,
        # téléchargements en arrière-plan (outils/arret.ps1). La fenêtre se ferme d'elle-même.
        body = json.dumps({"fenetre": True, "close_window": False, "stop_ollama": True, "stop_docker": bool(launch_prefs().get("fermer_docker", True))}).encode()
        req = urllib.request.Request(URL + "system/shutdown", data=body,
                                     headers={"Content-Type": "application/json", "X-Agent-UI": "1"})
        urllib.request.urlopen(req, timeout=4).read()   # le serveur termine l'arrêt même si on n'attend pas
        log("IA arrêtée à la fermeture de la fenêtre")
    except Exception as e:  # noqa: BLE001
        log(f"arrêt : {e}")


# ---------- fenêtre ----------
def geometry() -> dict:
    try:
        g = json.loads((STATE_DIR / "fenetre.json").read_text(encoding="utf-8"))
        if 600 <= g.get("width", 0) <= 10000 and 400 <= g.get("height", 0) <= 10000:
            return g
    except (OSError, ValueError):
        pass
    return {"width": 1440, "height": 900}


def save_geometry(win):
    try:
        STATE_DIR.mkdir(parents=True, exist_ok=True)
        g = {"width": int(win.width), "height": int(win.height), "x": int(win.x), "y": int(win.y)}
        if g["width"] >= 600 and g["height"] >= 400 and g["x"] > -5000 and g["y"] > -5000:
            (STATE_DIR / "fenetre.json").write_text(json.dumps(g), encoding="utf-8")
    except Exception:
        pass


def splash_url() -> str:
    f = ROOT / "static" / "demarrage.html"
    return f.as_uri() if f.exists() else URL      # sans « ?port= » : pywebview l'encodait (%3F) et cherchait un fichier qui n'existe pas


def post(path: str, body: bytes = b"{}"):
    try:
        req = urllib.request.Request(URL + path.lstrip("/"), data=body, headers={"Content-Type": "application/json", "X-Agent-UI": "1"})
        return urllib.request.urlopen(req, timeout=8).read()
    except Exception as e:  # noqa: BLE001
        log(f"{path} : {e}")
        return None


def bring_front(win=None):
    try:
        if win is not None:
            win.show()
            win.restore()
    except Exception:
        pass
    if IS_WIN:
        import ctypes
        u32 = ctypes.windll.user32
        hwnd = app_hwnd()
        if hwnd:
            u32.ShowWindow(hwnd, 9)
            u32.SetForegroundWindow(hwnd)


def hotkey_loop(win):
    """Ctrl+Alt+N, depuis n'importe où : fait apparaître NoctysAI (Windows uniquement)."""
    if not IS_WIN:
        return
    import ctypes
    from ctypes import wintypes
    u32 = ctypes.windll.user32
    if not u32.RegisterHotKey(None, 1, 0x0002 | 0x0001 | 0x4000, 0x4E):   # MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, touche N
        log("raccourci Ctrl+Alt+N déjà pris par un autre programme")
        return
    msg = wintypes.MSG()
    while u32.GetMessageW(ctypes.byref(msg), None, 0, 0) != 0:
        if msg.message == 0x0312:   # WM_HOTKEY
            bring_front(win)


def escape_guard():
    """Mode « Contrôle du PC » actif : Échap (partout dans Windows) arrête immédiatement toutes les actions de l'IA.
    La touche n'est prise qu'en mode contrôle ; le reste du temps, Échap marche normalement dans tes programmes.
    Ctrl+Alt+Échap arrête aussi, à tout moment."""
    if not IS_WIN:
        return
    import ctypes
    import json as _json
    import urllib.request
    from ctypes import wintypes
    u32 = ctypes.windll.user32
    u32.RegisterHotKey(None, 3, 0x0002 | 0x0001 | 0x4000, 0x1B)     # Ctrl+Alt+Échap, toujours
    grabbed, last = False, 0.0

    def stop():
        try:
            urllib.request.urlopen(urllib.request.Request(URL + "pc/stop", data=b"{}", method="POST",
                                                          headers={"Content-Type": "application/json"}), timeout=3).read()
            log("Échap : actions sur le PC arrêtées")
        except Exception as e:  # noqa: BLE001
            log(f"Échap : {e}")
    msg = wintypes.MSG()
    while True:
        while u32.PeekMessageW(ctypes.byref(msg), None, 0, 0, 1):          # PM_REMOVE
            if msg.message == 0x0312 and msg.wParam in (2, 3):
                stop()
                if grabbed:
                    u32.UnregisterHotKey(None, 2); grabbed = False
        if time.time() - last > 1.0:
            last = time.time()
            try:
                on = _json.loads(urllib.request.urlopen(URL + "pc/control", timeout=2).read()).get("on")
            except Exception:
                on = False
            if on and not grabbed:
                grabbed = bool(u32.RegisterHotKey(None, 2, 0x4000, 0x1B))   # Échap seul, MOD_NOREPEAT
            elif not on and grabbed:
                u32.UnregisterHotKey(None, 2); grabbed = False
        time.sleep(0.05)


def tray(win, quit_all):
    """Icône près de l'horloge : ouvrir, mode invité, verrouiller le coffre, quitter. Facultative (pystray)."""
    try:
        import pystray
        from PIL import Image
    except Exception:
        return None
    try:
        img = Image.open(ROOT / "static" / "icon-192.png")
    except Exception:
        return None
    menu = pystray.Menu(
        pystray.MenuItem("Ouvrir NoctysAI", lambda: bring_front(win), default=True),
        pystray.MenuItem("Mode invité", lambda: post("/safety/guest", b'{"on": true}')),
        pystray.MenuItem("Verrouiller le coffre", lambda: post("/safety/lock/lock")),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem("Quitter (arrête l'IA)", lambda icon: quit_all(icon)))
    icon = pystray.Icon("NoctysAI", img, "NoctysAI", menu)
    threading.Thread(target=icon.run, daemon=True).start()
    return icon


def server_ready() -> bool:
    """/health répond ET c'est bien NoctysAI (un autre programme peut occuper le port)."""
    try:
        return "routes" in json.loads(urllib.request.urlopen(URL + "health", timeout=2).read())
    except Exception:  # noqa: BLE001
        return False


def show_interface(win):
    """Passe de l'écran d'attente à l'interface dès que le serveur répond. L'application s'en charge elle-même : la page
    d'attente est un fichier local, et WebView2 peut lui interdire de joindre 127.0.0.1 (elle attendait alors sans fin)."""
    win.events.shown.wait(60)
    t0 = time.time()
    while time.time() - t0 < 600:
        if server_ready():
            for _ in range(5):
                here = str(win.get_current_url() or "")
                if here.startswith(URL):
                    log(f"interface affichée ({time.time() - t0:.0f} s)")
                    return
                log(f"serveur prêt, on quitte {here.split('?')[0] or 'la page vide'}")
                win.load_url(URL)
                time.sleep(4)
            log("l'interface ne s'affiche pas dans la fenêtre")
            return
        time.sleep(0.3)
    log("le serveur ne répond pas après 10 minutes")


def run_webview() -> bool:
    try:
        import webview  # pywebview (WebView2 sous Windows)
    except Exception as e:  # noqa: BLE001
        log(f"pywebview indisponible ({e}) : fenêtre de secours, installation pour la prochaine fois")
        mark = STATE_DIR / "pywebview-essai.txt"
        try:
            if not mark.exists() or time.time() - mark.stat().st_mtime > 86400:   # un essai par jour au plus
                STATE_DIR.mkdir(parents=True, exist_ok=True)
                mark.write_text(time.strftime("%Y-%m-%d %H:%M"), encoding="utf-8")
                py = ROOT / ("venv/Scripts/python.exe" if IS_WIN else "venv/bin/python")
                uv = py.parent / ("uv.exe" if IS_WIN else "uv")
                cmd = ([str(uv), "pip", "install", "--python", str(py), "-q"] if uv.exists()
                       else [str(py), "-m", "pip", "install", "-q", "--disable-pip-version-check"])
                subprocess.Popen(cmd + ["pywebview>=5.0", "pystray>=0.19"], env={**os.environ, "UV_LINK_MODE": "copy"},
                                 creationflags=NO_WINDOW, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError:
            pass
        return False
    os.environ["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = " ".join(LEAN)
    g = geometry()
    first = URL if up(URL + "health") else splash_url()
    win = webview.create_window("NoctysAI", first, width=g["width"], height=g["height"], x=g.get("x"), y=g.get("y"),
                                min_size=(820, 560), background_color="#000000", text_select=True)

    state = {"quitting": False, "icon": None}

    def quit_all(icon=None):
        state["quitting"] = True
        save_geometry(win)
        stop_backend()
        try:
            (icon or state["icon"]) and (icon or state["icon"]).stop()
        except Exception:
            pass
        win.destroy()

    def on_closing():
        save_geometry(win)
        if launch_prefs().get("fermer", "arreter") == "arriere_plan" and state["icon"] and not state["quitting"]:
            win.hide()   # reste dans la zone de notification ; « Quitter » dans son menu arrête tout
            return False
        if not state["quitting"]:
            stop_backend()
        if state["icon"]:
            try:
                state["icon"].stop()
            except Exception:
                pass
        return True

    win.events.closing += on_closing
    win.events.shown += lambda: set_window_icon("NoctysAI")
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    threading.Thread(target=start_backend, daemon=True).start()
    guard("affichage de l'interface", show_interface, win)
    guard("Ctrl+Alt+N", hotkey_loop, win)
    try:
        state["icon"] = tray(win, quit_all)
    except Exception as e:  # noqa: BLE001
        log(f"icône près de l'horloge : {e}")
    try:
        webview.start(gui="edgechromium" if IS_WIN else None, private_mode=False, storage_path=str(STATE_DIR / "webview"))
    except Exception as e:  # noqa: BLE001  (WebView2 absent : très rare sous Windows 10/11 à jour)
        log(f"WebView2 indisponible ({e}) : fenêtre de secours (Chrome/Brave ou navigateur par défaut)")
        return False
    return True


def set_window_icon(title: str):
    """Met l'icône NoctysAI sur la fenêtre et dans la barre des tâches (sinon Windows montre celle de Python)."""
    if not IS_WIN:
        return
    try:
        import ctypes
        u = ctypes.windll.user32
        ico = str(ROOT / "static" / "agent.ico")
        for _ in range(20):
            hwnd = app_hwnd()
            if hwnd:
                break
            time.sleep(0.15)
        if not hwnd:
            return
        big = u.LoadImageW(None, ico, 1, 256, 256, 0x10)     # IMAGE_ICON, LR_LOADFROMFILE
        small = u.LoadImageW(None, ico, 1, 32, 32, 0x10)
        if big:
            u.SendMessageW(hwnd, 0x80, 1, big)               # WM_SETICON, ICON_BIG
        if small:
            u.SendMessageW(hwnd, 0x80, 0, small)             # ICON_SMALL
    except Exception as e:
        log(f"icône de fenêtre : {e}")


def find_chromium_browser() -> str | None:
    """Navigateur pour la fenêtre de secours (si WebView2 manque) : Chrome, Brave ou Chromium. Jamais Microsoft Edge."""
    pf, pf86, la = (Path(os.environ.get(k, "") or "_") for k in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"))
    for p in (pf / "Google/Chrome/Application/chrome.exe", pf86 / "Google/Chrome/Application/chrome.exe",
              la / "Google/Chrome/Application/chrome.exe", pf / "BraveSoftware/Brave-Browser/Application/brave.exe",
              la / "BraveSoftware/Brave-Browser/Application/brave.exe", la / "Chromium/Application/chrome.exe"):
        if p.exists():
            return str(p)
    return None


def run_browser_app():
    """Secours : fenêtre « app » de Chrome/Brave/Chromium, sinon ton navigateur par défaut."""
    threading.Thread(target=start_backend, daemon=True).start()
    browser = find_chromium_browser()
    target = URL if up(URL + "health") else splash_url()
    prof = STATE_DIR / "fenetre-navigateur"
    if not browser or not _writable_dir(prof):
        import webbrowser
        webbrowser.open(target)
        time.sleep(3)
        return
    (prof / "First Run").touch()
    g = geometry()
    subprocess.Popen([browser, f"--app={target}", f"--user-data-dir={prof}", f"--window-size={g['width']},{g['height']}",
                      "--disable-extensions", "--hide-crash-restore-bubble", *LEAN])
    time.sleep(3)


def ensure_shortcut():
    """Une fois par version : remet l'icône du bureau / menu Démarrer si elle a disparu (et répare son image)."""
    if not IS_WIN:
        return
    try:
        ver = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
        mark = STATE_DIR / "raccourci.txt"
        if mark.exists() and mark.read_text(encoding="utf-8").strip() == ver:
            return
        STATE_DIR.mkdir(parents=True, exist_ok=True)
        subprocess.Popen(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(ROOT / "outils" / "creer_raccourci.ps1"),
                          "-Racine", str(ROOT), "-Silencieux", "-SiAbsent"], creationflags=NO_WINDOW)
        # Paramètres → Applications : version à jour et « Désinstaller »
        subprocess.Popen(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(ROOT / "outils" / "inscription_windows.ps1"),
                          "-Racine", str(ROOT)], creationflags=NO_WINDOW)
        mark.write_text(ver, encoding="utf-8")
    except Exception as e:   # jamais bloquant
        log(f"raccourci : {e}")


def guard(name, fn, *args):
    """Une fonction de confort (icône, raccourci clavier…) ne doit jamais empêcher NoctysAI de s'ouvrir."""
    def run():
        try:
            fn(*args)
        except Exception:  # noqa: BLE001
            log(f"{name} : ignoré\n" + traceback.format_exc())
    threading.Thread(target=run, daemon=True).start()


def wait_host(pid: int):
    """Attend la fermeture de NoctysAI.exe (la fenêtre). Rend la main tout de suite si le processus n'existe plus."""
    if not IS_WIN:
        while Path(f"/proc/{pid}").exists():
            time.sleep(0.5)
        return
    import ctypes
    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.OpenProcess.restype = ctypes.c_void_p
    h = k32.OpenProcess(0x00100000, False, pid)          # SYNCHRONIZE
    if h:
        k32.WaitForSingleObject(ctypes.c_void_p(h), 0xFFFFFFFF)
        k32.CloseHandle(ctypes.c_void_p(h))


def host_open() -> bool:
    if not IS_WIN:
        return False
    import ctypes
    ctypes.windll.user32.FindWindowW.restype = ctypes.c_void_p
    return bool(ctypes.windll.user32.FindWindowW("NoctysApp", None) or ctypes.windll.user32.FindWindowW("NoctysSetup", None))


def host_mode(pid: int) -> int:
    """La fenêtre est celle de NoctysAI.exe : ici on démarre le moteur et on garde Échap (arrêt des actions sur le PC)."""
    log(f"moteur de NoctysAI.exe (processus {pid})")
    guard("raccourci", ensure_shortcut)
    guard("Échap", escape_guard)
    threading.Thread(target=start_backend, daemon=True).start()
    wait_host(pid)
    # Fermée normalement, elle a déjà tout arrêté. Fermée de force (gestionnaire des tâches), rien ne doit rester derrière.
    time.sleep(8)
    if not host_open() and server_ready():
        log("NoctysAI.exe a disparu sans prévenir : on arrête l'IA")
        stop_backend()
    return 0


def main():
    if "--hote" in sys.argv[1:-1]:
        return host_mode(int(sys.argv[sys.argv.index("--hote") + 1]))
    if not single_instance():
        return 0
    log("ouverture de l'application")
    guard("raccourci", ensure_shortcut)
    guard("Échap", escape_guard)   # Échap / Ctrl+Alt+Échap : arrêt des actions sur le PC
    if not (ROOT / "venv").exists():
        # Pas encore installé : l'installation s'en charge
        if IS_WIN:
            subprocess.Popen([str(ROOT / "NoctysAI.exe"), "/installer"], cwd=str(ROOT))
        return 1
    if launch_prefs().get("mode") == "navigateur":
        import webbrowser
        threading.Thread(target=start_backend, daemon=True).start()
        for _ in range(120):
            if up(URL + "health"):
                break
            time.sleep(0.5)
        webbrowser.open(URL)
        return 0
    try:
        ok = run_webview()
    except Exception:  # noqa: BLE001
        log("ERREUR dans la fenêtre, on passe à la fenêtre de secours\n" + traceback.format_exc())
        ok = False
    if not ok:
        run_browser_app()
    return 0


if __name__ == "__main__":
    # Codes de sortie lus par NoctysAI.exe : 0 = tout va bien, 3 = panne (il affiche alors la fin de logs\\app.log).
    try:
        code = main()
    except Exception as e:  # noqa: BLE001
        log("ERREUR " + traceback.format_exc() + f"PANNE {type(e).__name__} : {e}")
        code = 3
    sys.exit(code)
