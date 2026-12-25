"""Essai sur un vrai Windows (GitHub Actions, voir .github/workflows/ci.yml) : ce qu'aucun autre contrôle ne remplace.

  python outils/essai_windows.py <dossier NoctysAI installé> <Setup.exe> <dossier des captures>

1. Double-clic sur NoctysAI.exe : la fenêtre doit s'ouvrir, le serveur répondre, et l'interface s'afficher.
   La fenêtre appartient à NoctysAI.exe (pas à Python ni à un navigateur).
2. Deuxième double-clic : la fenêtre existante revient, rien ne s'ouvre en double. Personnage du bureau : transparent et visible.
   Fermée de force : le serveur s'arrête quand même.
3. Application volontairement cassée : le lanceur doit le dire, jamais se fermer en silence.
4. Mise à jour par le Setup d'une 1.6 en panne, puis « Ouvrir NoctysAI » : le parcours exact de quelqu'un qui répare la sienne.
5. Setup : la fenêtre s'ouvre ; on lit la fluidité mesurée dans son journal.
"""
from __future__ import annotations

import ctypes
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

root, setup, shots = (Path(a).resolve() for a in sys.argv[1:4])
shots.mkdir(parents=True, exist_ok=True)
u32 = ctypes.windll.user32
URL = "http://127.0.0.1:8787/"


def windows() -> list:
    found = []

    @ctypes.WINFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p)
    def each(h, _):
        t = ctypes.create_unicode_buffer(128)
        u32.GetWindowTextW(ctypes.c_void_p(h), t, 128)
        if t.value and u32.IsWindowVisible(ctypes.c_void_p(h)):
            found.append((h, t.value))
        return 1
    u32.EnumWindows(each, 0)
    return found


def has(title: str) -> list:
    return [h for h, t in windows() if t == title]


def wait(cond, secs: float):
    t0 = time.time()
    while time.time() - t0 < secs:
        if cond():
            return time.time() - t0
        time.sleep(0.2)
    return None


def up() -> bool:
    try:
        return urllib.request.urlopen(URL + "health", timeout=2).status == 200
    except Exception:  # noqa: BLE001
        return False


def ui() -> bool:
    """L'interface a chargé ses scripts dans la fenêtre et reste reliée au serveur (compté par /health)."""
    try:
        return json.loads(urllib.request.urlopen(URL + "health", timeout=2).read()).get("interfaces", 0) > 0
    except Exception:  # noqa: BLE001
        return False


def info(h) -> tuple:
    """(classe de la fenêtre, numéro de son processus)"""
    c, pid = ctypes.create_unicode_buffer(64), ctypes.c_ulong()
    u32.GetClassNameW(ctypes.c_void_p(h), c, 64)
    u32.GetWindowThreadProcessId(ctypes.c_void_p(h), ctypes.byref(pid))
    return c.value, pid.value


def find(cls: str) -> int:
    u32.FindWindowW.restype = ctypes.c_void_p
    h = u32.FindWindowW(cls, None)
    return h if h and u32.IsWindowVisible(ctypes.c_void_p(h)) else 0


def api(path: str, body: dict | None = None, secs: float = 60) -> dict:
    r = urllib.request.Request(URL + path, None if body is None else json.dumps(body).encode(), {"Content-Type": "application/json", "X-Agent-UI": "1"})
    try:
        return json.loads(urllib.request.urlopen(r, timeout=secs).read())
    except urllib.error.HTTPError as e:
        return {"error": e.read().decode("utf-8", "replace")[:300]}
    except OSError as e:
        return {"error": str(e)}


def companion():
    """Le personnage du bureau : fenêtre à part, coins transparents, corps visible, clics qui traversent autour de lui."""
    from PIL import ImageChops, ImageGrab
    app = has("NoctysAI")[0]
    u32.ShowWindow(ctypes.c_void_p(app), 6)
    for k, v in (("move.walk", False), ("move.jump_windows", False)):
        api("companion/settings", {"key": k, "value": v})
    time.sleep(3)
    before = ImageGrab.grab(include_layered_windows=True)
    print("réglage :", str(api("companion/settings", {"key": "general.enabled", "value": True}))[:120])
    t = wait(lambda: find("NoctysCompagnon"), 60)
    print("état :", api("companion/desk"))
    check(t is not None, f"personnage du bureau ouvert en {t or 0:.1f} s")
    h, part, r = find("NoctysCompagnon"), 0, (ctypes.c_long * 4)()
    for _ in range(40):
        time.sleep(1.5)
        u32.GetWindowRect(ctypes.c_void_p(h), r)
        L, T, R, B = r
        after = ImageGrab.grab(include_layered_windows=True)
        d = ImageChops.difference(before.convert("RGB"), after.convert("RGB")).convert("L").point(lambda x: 255 if x > 24 else 0)
        share = lambda a, b, c, e: sum(d.crop((int(L + (R - L) * a), int(T + (B - T) * b), int(L + (R - L) * c), int(T + (B - T) * e))).histogram()[255:]) / max(1, int((R - L) * (c - a)) * int((B - T) * (e - b)))  # noqa: E731,B023
        part, corners = share(.35, .1, .65, .9), max(share(0, 0, .12, .5), share(.88, 0, 1, .5))
        if part > .15:
            break
    shot("2b-personnage")
    mini = d.crop((L, T, R, B)).resize((44, 28))
    print("silhouette :\n" + "\n".join("".join(" .o#"[min(3, mini.getpixel((x, y)) // 64)] for x in range(44)).rstrip() for y in range(28)))
    print(f"fenêtre {list(r)}, processus {info(h)}, corps dessiné {part:.0%}, coins modifiés {corners:.1%}")
    check(part > .15, "personnage visible")
    check(corners < .05, "fond du personnage transparent")
    u32.SetCursorPos(L + 6, T + 6)
    time.sleep(.6)
    u32.WindowFromPoint.restype = ctypes.c_void_p
    under = u32.WindowFromPoint(ctypes.c_longlong((T + 6) << 32 | (L + 6) & 0xFFFFFFFF))
    check(under != h, "les clics traversent autour de lui")
    api("companion/settings", {"key": "general.enabled", "value": False})
    check(wait(lambda: not find("NoctysCompagnon"), 30) is not None, "personnage rangé")
    u32.ShowWindow(ctypes.c_void_p(app), 9)


def online():
    """Voix et mode en ligne : informatif (services extérieurs), sauf l'installation automatique de la voix."""
    sys.path.insert(0, str(root / "backend"))
    from tools.langue_voix import VOICES
    v = api("tts/voices?engine=edge", secs=240)
    names = {x["id"] for x in v.get("voices", [])}
    print("voix :", len(names), v.get("error", ""), "| inconnues :", sorted({n for p in VOICES.values() for n in p} - names) if names else "liste vide")
    print("catalogue :", sorted(n for n in names if n[:2] in ("fr", "de", "it", "pt")))
    miss = sorted({n for p in VOICES.values() for n in p} - names)
    print("hors catalogue, à l'essai :", {n: bool(api("tts/speak", {"engine": "edge", "text": "Hallo ciao olá bonjour", "voice": n, "opts": {"auto_lang": False}}).get("audio")) for n in miss})
    for text in ("Bonjour, je suis prête.", "こんにちは、元気ですか？", "مرحبا، كيف حالك؟"):
        s = api("tts/speak", {"engine": "edge", "text": text, "voice": "fr-FR-VivienneMultilingualNeural"})
        print("lecture :", text, "→", f"{len(s['audio']) * 3 // 4096} Ko, {len(s.get('words', []))} mots" if s.get("audio") else s)
    print("accord :", api("enligne", {"mode": "tout"}), "| réponse :", api("apimodels/test", {"provider": "auto"}, 120))
    api("enligne", {"mode": ""})


def shot(name: str):
    try:
        from PIL import ImageGrab
        ImageGrab.grab().save(shots / f"{name}.png")
    except Exception as e:  # noqa: BLE001
        print("capture impossible :", e)


def close(h):
    u32.PostMessageW(ctypes.c_void_p(h), 0x10, 0, 0)


def logs():
    for f in ("app.log", "serveur-erreurs.log", "plantage.log"):
        p = root / "logs" / f
        if p.exists():
            print(f"--- {f}\n" + p.read_text(encoding="utf-8", errors="replace")[-3000:])


def check(ok, text):
    print(("OK   " if ok else "RATÉ ") + text, flush=True)
    if not ok:
        shot("echec")
        print("fenêtres :", [t for _, t in windows()])
        logs()
        sys.exit(1)


exe = str(root / "NoctysAI.exe")
p = subprocess.Popen([exe])
time.sleep(1.2)
shot("1-ouverture")
t = wait(lambda: has("NoctysAI"), 90)
check(t is not None, f"fenêtre NoctysAI ouverte en {t or 0:.1f} s")
t = wait(up, 90)
check(t is not None, f"serveur prêt {t or 0:.1f} s plus tard")
time.sleep(12)
shot("2-interface")
check(wait(ui, 60) is not None, "interface affichée et connectée au serveur")
print("profil :", urllib.request.urlopen(URL + "machine/tier", timeout=10).read().decode()[:400])
cls, pid = info(has("NoctysAI")[0])
check(cls == "NoctysApp" and pid == p.pid and p.poll() is None, f"la fenêtre est celle de NoctysAI.exe (classe {cls}, processus {pid} / {p.pid})")
check(not has("Ouverture de NoctysAI"), "écran d'ouverture refermé")
code = subprocess.run([exe], timeout=30).returncode
check(code == 0 and len(has("NoctysAI")) == 1, "deuxième double-clic : une seule fenêtre")
online()
companion()
close(has("NoctysAI")[0])
check(wait(lambda: not has("NoctysAI") and not up(), 40) is not None, "fermeture : fenêtre et serveur arrêtés")
check(wait(lambda: p.poll() is not None, 15) is not None, "NoctysAI.exe terminée")
time.sleep(10)
p = subprocess.Popen([exe])
check(wait(lambda: has("NoctysAI") and up(), 90) is not None, "réouverture")
time.sleep(5)
p.kill()
check(wait(lambda: not up(), 60) is not None, "fermée de force : le serveur s'arrête quand même")
time.sleep(8)

app = root / "outils" / "app.py"
src = app.read_text(encoding="utf-8")
app.write_text(src.replace("def main():\n", "def main():\n    raise RuntimeError('panne volontaire')\n", 1), encoding="utf-8")
p = subprocess.Popen([exe])
time.sleep(12)
shot("3-panne")
check(p.poll() is None and has("Ouverture de NoctysAI"), "panne au démarrage : le lanceur reste ouvert et l'explique")
close(has("Ouverture de NoctysAI")[0])
app.write_text(src, encoding="utf-8")



def key(h, vk):
    u32.PostMessageW(ctypes.c_void_p(h), 0x100, vk, 0)


ver = (root / "VERSION").read_text(encoding="utf-8").strip()
(root / "VERSION").write_text("2027.01.27\n", encoding="utf-8")
(root / "RELEASE").write_text("1.6\n", encoding="utf-8")
app.write_text(src.replace("def main():\n", "def main():\n    raise RuntimeError('ancienne panne')\n", 1), encoding="utf-8")
p = subprocess.Popen([str(setup)])
check(wait(lambda: has("Installation de NoctysAI"), 30) is not None, "Setup ouvert")
h = has("Installation de NoctysAI")[0]
time.sleep(2)
shot("4-mise-a-jour")
key(h, 0x0D)      # Entrée = « Mettre à jour »
t = wait(lambda: (root / "VERSION").read_text(encoding="utf-8").strip() == ver and "ancienne panne" not in app.read_text(encoding="utf-8"), 240)
check(t is not None, f"fichiers mis à jour en {t or 0:.0f} s")
time.sleep(25)     # bibliothèques, icône, inscription
shot("5-a-jour")
t0 = time.time()
while not has("NoctysAI") and time.time() - t0 < 240:      # Entrée = « Ouvrir NoctysAI », sans effet tant que la mise à jour travaille
    key(h, 0x0D)
    wait(lambda: has("NoctysAI"), 8)
t = time.time() - t0 if has("NoctysAI") else None
if t is None:
    log = Path(tempfile.gettempdir()) / "NoctysAI-assistant" / "assistant.log"
    print(log.read_text(encoding="utf-8", errors="replace")[-3000:])
check(t is not None, f"NoctysAI ouverte depuis le Setup en {t or 0:.1f} s")
check(wait(ui, 120) is not None, "interface affichée après la mise à jour")
time.sleep(6)
shot("6-apres")
for w in has("Installation de NoctysAI"):
    close(w)
time.sleep(4)

old = has("NoctysAI")[0]      # mise à jour pendant que NoctysAI est ouverte
(root / "VERSION").write_text("2027.01.27\n", encoding="utf-8")
p = subprocess.Popen([str(setup)])
check(wait(lambda: has("Installation de NoctysAI"), 30) is not None, "Setup ouvert, NoctysAI toujours là")
time.sleep(2)
key(has("Installation de NoctysAI")[0], 0x0D)
t = wait(lambda: (root / "VERSION").read_text(encoding="utf-8").strip() == ver, 240)
check(t is not None, f"mise à jour avec NoctysAI ouverte en {t or 0:.0f} s")
check(old not in has("NoctysAI"), "l'ancienne fenêtre s'est fermée")
time.sleep(25)
for w in has("NoctysAI") + has("Installation de NoctysAI"):
    close(w)
time.sleep(12)

p = subprocess.Popen([str(setup)])
check(wait(lambda: has("Installation de NoctysAI"), 30) is not None, "Setup ouvert")
for i in range(240):      # la souris bouge : le chat la suit, donc chaque image est vraiment redessinée
    u32.SetCursorPos(200 + i * 3, 200 + i)
    time.sleep(0.02)
shot("7-setup")
close(has("Installation de NoctysAI")[0])
check(wait(lambda: p.poll() is not None, 15) is not None, "Setup refermé")
log = Path(os.environ.get("TEMP") or tempfile.gettempdir()) / "NoctysAI-assistant" / "assistant.log"
print([x for x in log.read_text(encoding="utf-8", errors="replace").splitlines() if "Animation" in x])
logs()
