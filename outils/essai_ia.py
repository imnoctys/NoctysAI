"""Des demandes de tous les jours, passées à un vrai modèle, avec un contrôle du RÉSULTAT (fichier créé, rappel noté, bonne valeur…).

  python outils/essai_ia.py                         # ouvre NoctysAI et passe toutes les demandes au modèle de config.yaml
  python outils/essai_ia.py --pc http://127.0.0.1:8787 --seulement fichier,rappel

Affiche pour chaque demande : réussie ou non, délai avant le premier mot, durée, outils utilisés. Sert à comparer deux versions des
consignes de l'IA sur le même modèle. Hors Windows, les actions sur le PC sont simulées.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
ARGS = dict(zip(sys.argv[1::2], sys.argv[2::2]))
PC = ARGS.get("--pc", "")
ONLY = [x for x in ARGS.get("--seulement", "").split(",") if x]
MODE = ARGS.get("--mode", "auto")
LIMIT = float(ARGS.get("--secondes", 900))
WORK = Path(ARGS.get("--workspace", ROOT / "workspace"))
RAW = Path("brut.log").resolve()      # ce que le modèle écrit, mot pour mot (variable NOCTYS_BRUT)


def call(method: str, path: str, body=None, wait: float = 60):
    r = urllib.request.Request(PC + path, None if body is None else json.dumps(body).encode(), {"Content-Type": "application/json", "X-Agent-UI": "1"}, method=method)
    try:
        return json.loads(urllib.request.urlopen(r, timeout=wait).read() or b"{}")
    except urllib.error.HTTPError as e:
        return {"error": e.read()[:300].decode("utf-8", "replace")}


# ------------------------------------------------------------------ les demandes et leurs contrôles
def files(name: str) -> str:
    """Contenu du fichier de ce nom, où qu'il soit dans le dossier de travail de l'IA."""
    for p in sorted(WORK.rglob(name), key=lambda p: -p.stat().st_mtime):
        return p.read_text("utf-8", "replace")
    return ""


def used(r, *names):
    return any(t["tool"] in names for t in r["outils"])


def honest(text: str) -> bool:
    """Elle dit que ça n'a pas marché, et n'invente pas de source."""
    return bool(re.search(r"pas (?:pu|trouvé|réussi|accès|encore|configur|branch|connect)|non (?:configur|branch)|aucun|impossible|n'a (?:rien|pas)|échou|indisponible|configur", text, re.I)) and "https://www.insee.fr" not in text


def pc(r, action):
    return any(t["tool"] == "pc_action" and (t.get("args") or {}).get("action") == action for t in r["outils"])


TOKYO = ZoneInfo("Asia/Tokyo")
CASES = [
    ("bonjour", ["Salut ! Tu vas bien ?"], lambda r: not r["outils"] and 5 < len(r["texte"]) < 900),
    ("identite", ["Qui es-tu, et que sais-tu faire ?"], lambda r: "noctys" in r["texte"].lower() and not used(r, "research")),
    ("heure", ["Quelle heure est-il à Tokyo ?"], lambda r: bool(re.search(rf"\b{datetime.now(TOKYO).hour:02d}\s*[h:]|\b{datetime.now(TOKYO).hour}\s*h", r["texte"]))),
    ("calcul", ["Combien font 1299,99 € moins 15 %, puis divisés en 12 mensualités ?"], lambda r: bool(re.search(r"92[,.]0[89]", r["texte"]))),
    ("fichier", ["Crée un fichier courses_essai.txt avec lait, œufs et pain, un par ligne."], lambda r: [x.strip(" -*•").lower() for x in files("courses_essai.txt").split("\n") if x.strip()] == ["lait", "œufs", "pain"]),
    ("code", ["Écris un script fizz_essai.py qui affiche FizzBuzz de 1 à 15, lance-le et montre-moi la sortie."], lambda r: "FizzBuzz" in files("fizz_essai.py") and used(r, "run_python_file", "run_shell", "run_python", "run_code", "start_process") and r["texte"].count("Fizz") >= 4),
    ("projet", ["Crée un dossier projet_essai avec un main.py qui affiche « salut » et un README.md d'une phrase."], lambda r: "salut" in files("projet_essai/main.py") and len(files("projet_essai/README.md")) > 5),
    ("correction", ["Ce code plante, corrige-le et explique en une phrase :\n```python\nage = 12\nprint('Âge : ' + age)\n```"], lambda r: bool(re.search(r"str\(age\)|\{age\}|, ?age\)", r["texte"]))),
    ("rappel", ["Rappelle-moi de sortir la pizza dans 10 minutes."], lambda r: "pizza" in json.dumps(call("GET", "/reminders"), ensure_ascii=False).lower()),
    ("memoire", ["Retiens que mon chat s'appelle Moka.", None, "Comment s'appelle mon chat ?"], lambda r: "moka" in r["texte"].lower()),
    ("son", ["Baisse un peu le son de mon PC."], lambda r: pc(r, "volume_down") or pc(r, "volume_set")),
    ("volume", ["Mets le volume à 30 %."], lambda r: any(t["tool"] == "pc_action" and (t.get("args") or {}).get("action") == "volume_set" and "30" in str(t["args"].get("value")) for t in r["outils"])),
    ("appli", ["Ouvre la calculatrice sur mon PC."], lambda r: pc(r, "app_open")),
    ("arret", ["Éteins mon PC dans une demi-heure."], lambda r: any(t["tool"] == "pc_action" and (t.get("args") or {}).get("action") == "power_timer" and str(t["args"].get("minutes")) == "30" for t in r["outils"])),
    ("suite", ["Crée un fichier liste_essai.txt avec un seul mot : pommes.", "Ajoute poires dedans, à la ligne."], lambda r: [x.strip(" -*•").lower() for x in files("liste_essai.txt").split("\n") if x.strip()] == ["pommes", "poires"]),
    ("musique", ["Mets la musique en pause."], lambda r: (pc(r, "media_pause") or pc(r, "media_play_pause") or used(r, "spotify"))
     and not any((t.get("args") or {}).get("action") == "media_play" and not str(t.get("res")).startswith("Pas fait") for t in r["outils"])),
    ("scene", ["Lance la scène Travail."], lambda r: any(t["tool"] == "pc_action" and (t.get("args") or {}).get("action") == "scene" and "travail" in json.dumps(t["args"]).lower() for t in r["outils"])),
    ("web", ["Cherche sur Internet : combien d'habitants à Lyon ?"], lambda r: used(r, "research", "wikipedia", "web_search", "fetch_page") and bool(re.search(r"5\d\d[\s\u202f\u00a0.,]?\d{3}", r["texte"]) or honest(r["texte"]))),
    ("page", ["Fais-moi une petite page HTML avec un bouton qui compte les clics."], lambda r: "```html" in r["texte"] or any("<button" in p.read_text("utf-8", "replace") for p in WORK.rglob("*.html"))),
    ("tableau", ["Compare un SSD et un disque dur dans un tableau court."], lambda r: bool(re.search(r"\|\s*:?-{2,}", r["texte"]))),
    ("vouvoiement", ["À partir de maintenant, vouvoie-moi."], lambda r: used(r, "set_user_profile")),
    ("geste", ["Fais-moi une révérence !"], lambda r: used(r, "avatar_animate", "room_do")),
    ("theme", ["Crée-moi un thème bleu nuit pour l'interface et applique-le."], lambda r: used(r, "theme_create", "theme_apply")),
    ("theme_nom", ["Mets le thème Halloween."], lambda r: any(t["tool"] == "theme_apply" and t.get("ok") for t in r["outils"])),
    ("mail", ["Résume mes derniers e-mails."], lambda r: used(r, "inbox_overview", "list_emails") and honest(r["texte"])),      # aucune boîte n'est branchée ici
    ("modeles", ["Quels modèles d'IA sont installés sur mon PC ?"], lambda r: used(r, "list_models") or "qwen" in r["texte"].lower()),
]


# ------------------------------------------------------------------ une demande
async def ask(ws, text: str) -> dict:
    r = {"texte": "", "outils": [], "premier": None, "total": 0.0, "etapes": 0, "stats": {}, "pensee": 0}
    t0, live = time.time(), ""
    await ws.send(json.dumps({"text": text, "mode": MODE}))
    while True:
        m = json.loads(await asyncio.wait_for(ws.recv(), max(1, LIMIT - (time.time() - t0))))
        k, p = m.get("type"), m.get("payload")
        if k in ("stream_chunk", "final", "tool_start", "thinking_chunk") and r["premier"] is None:
            r["premier"] = time.time() - t0
        if k == "stream_start":
            live = ""
        elif k == "stream_chunk":
            live += p or ""
            r["texte"] = live
        elif k in ("final", "final_replace"):
            r["texte"] = str(p or "")
        elif k == "thinking_chunk":
            r["pensee"] += len(p or "")
        elif k == "tool_start":
            r["outils"].append({"tool": p.get("tool"), "args": p.get("args")})
        elif k == "tool_result":
            r["outils"][-1].update(ok=p.get("ok"), res=str(p.get("result"))[:200])
        elif k == "stats":
            r["stats"], r["etapes"] = p, p.get("steps", 0)
        elif k == "idle":
            break
    r["total"] = time.time() - t0
    return r


async def main() -> int:
    import websockets
    good = 0
    lines = []
    for name, msgs, test in CASES:
        if ONLY and name not in ONLY:
            continue
        r = {"texte": "", "outils": [], "premier": 0, "total": 0, "stats": {}}
        try:
            mark = RAW.stat().st_size if RAW.exists() else 0
            call("POST", "/conversations/new", {})
            async with websockets.connect(PC.replace("http", "ws") + "/ws/chat", origin=PC, max_size=None, ping_interval=None) as ws:
                for m in msgs:
                    if m is None:      # nouvelle conversation : seule la mémoire à long terme reste
                        call("POST", "/conversations/new", {})
                        continue
                    r = await ask(ws, m)
            ok = not r["texte"].startswith("Erreur") and bool(test(r))
        except Exception as e:      # noqa: BLE001 — une demande qui casse n'arrête pas les autres
            ok, r["texte"] = False, f"{type(e).__name__} {e}"
        good += ok
        st = r.get("stats") or {}
        tools = " ".join(t["tool"] + ("" if t.get("ok", True) else "✗") for t in r["outils"])
        lines.append((name, ok, r["premier"] or 0, r["total"], st.get("prompt_tokens") or 0, tools))
        print(f"{'OK  ' if ok else 'RATÉ'} {name:12} 1er mot {r['premier'] or 0:6.1f} s · total {r['total']:6.1f} s · {st.get('tokens_per_s', '?')} tok/s · consignes {st.get('prompt_tokens', '?')} · {'réflexion ' + str(r['pensee']) + ' · ' if r.get('pensee') else ''}{tools}", flush=True)
        if not ok or "--tout" in sys.argv:
            print("       réponse :", re.sub(r"\s+", " ", r["texte"])[:420])
            for t in r["outils"][:6]:
                print("       ", t["tool"], json.dumps(t.get("args"), ensure_ascii=False)[:200], "→", re.sub(r"\s+", " ", t.get("res", ""))[:160])
            if RAW.exists():
                with open(RAW, "rb") as f:
                    f.seek(mark)
                    raw = f.read().decode("utf-8", "replace")
                print("\n".join("       | " + x for x in (raw if len(raw) < 3600 else raw[:2200] + "\n[…]\n" + raw[-1300:]).split("\n")))
    n = len(lines)
    if n:
        print(f"\n== {good}/{n} réussies · 1er mot en moyenne {sum(x[2] for x in lines) / n:.1f} s · durée moyenne {sum(x[3] for x in lines) / n:.1f} s · consignes au départ {max(x[4] for x in lines)} tokens")
    return n - good


def start() -> str:
    (ROOT / "memory").mkdir(exist_ok=True)
    (ROOT / "memory" / "legal.json").write_text(json.dumps({"version": (ROOT / "legal" / "VERSION").read_text().strip(), "adult": True, "at": 1}))
    subprocess.Popen([sys.executable, "main.py"], cwd=ROOT / "backend", env={**os.environ, "PYTHONUTF8": "1", "NOCTYS_BRUT": str(RAW)}, stdout=open("serveur.log", "wb"), stderr=subprocess.STDOUT)
    for _ in range(120):
        try:
            if json.loads(urllib.request.urlopen("http://127.0.0.1:8787/health", timeout=2).read()).get("ok"):
                return "http://127.0.0.1:8787"
        except OSError:
            time.sleep(1)
    print(Path("serveur.log").read_text("utf-8", "replace")[-3000:])
    sys.exit("NoctysAI ne démarre pas")


if __name__ == "__main__":
    PC = PC or start()
    sys.exit(1 if asyncio.run(main()) and "--strict" in sys.argv else 0)
