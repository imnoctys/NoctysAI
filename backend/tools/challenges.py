"""
Défis : des exercices dont la bonne réponse est VÉRIFIÉE automatiquement (code testé dans la sandbox,
résultats exacts, contraintes comptées). L'IA les résout avec tous ses outils ; quand elle échoue, elle
en tire une leçon (tools/lessons.py) et retente. Résultat : un score, un niveau, et une IA qui progresse
réellement d'une session à l'autre grâce aux leçons accumulées.
"""
from __future__ import annotations

import asyncio
import json
import re
import time
import unicodedata
import uuid
from pathlib import Path

FORMAT_EXACT = ("\n\nRésous ce défi (utilise tes outils si besoin : calculate, run_python, date_calc…). Vérifie ton résultat. "
                "Termine OBLIGATOIREMENT ta réponse par une dernière ligne exactement de la forme :\n"
                "RÉPONSE FINALE : <ta réponse, la plus courte possible>")
FORMAT_CODE = ("\n\nDonne le code Python complet dans UN SEUL bloc ```python (sans exemple d'utilisation ni input()). "
               "Teste-le avec run_python avant de répondre. Des tests cachés vérifieront ta fonction.")
FORMAT_TEXT = "\n\nRéponds uniquement avec le texte demandé, sans commentaire ni titre."

CATALOG = [
    # ---------------- Code (testé dans la sandbox) ----------------
    {"id": "c-fizzbuzz", "cat": "code", "level": 1, "title": "FizzBuzz",
     "prompt": "Écris en Python `fizzbuzz(n)` qui renvoie la liste des chaînes de 1 à n : « Fizz » pour les multiples de 3, "
               "« Buzz » pour ceux de 5, « FizzBuzz » pour ceux de 15, sinon le nombre en texte.",
     "check": {"type": "python", "tests": "assert fizzbuzz(5)==['1','2','Fizz','4','Buzz']\nassert fizzbuzz(15)[-1]=='FizzBuzz'\nassert fizzbuzz(0)==[]\nassert len(fizzbuzz(100))==100"}},
    {"id": "c-palindrome", "cat": "code", "level": 1, "title": "Palindrome tolérant",
     "prompt": "Écris en Python `est_palindrome(texte)` qui renvoie True si le texte se lit pareil dans les deux sens, en ignorant "
               "la casse, les espaces, la ponctuation ET les accents (é = e).",
     "check": {"type": "python", "tests": "assert est_palindrome('Engage le jeu que je le gagne')\nassert est_palindrome('Ésope reste ici et se repose.')\nassert not est_palindrome('Bonjour')\nassert est_palindrome('')\nassert est_palindrome('A man, a plan, a canal: Panama!')"}},
    {"id": "c-romains", "cat": "code", "level": 2, "title": "Chiffres romains",
     "prompt": "Écris en Python `en_romain(n)` qui convertit un entier de 1 à 3999 en chiffres romains (ex. 1994 → 'MCMXCIV').",
     "check": {"type": "python", "tests": "assert en_romain(1)=='I'\nassert en_romain(4)=='IV'\nassert en_romain(1994)=='MCMXCIV'\nassert en_romain(3999)=='MMMCMXCIX'\nassert en_romain(2026)=='MMXXVI'\nassert en_romain(944)=='CMXLIV'"}},
    {"id": "c-parentheses", "cat": "code", "level": 2, "title": "Parenthèses équilibrées",
     "prompt": "Écris en Python `equilibre(s)` qui renvoie True si les (), [] et {} de la chaîne sont bien équilibrés et imbriqués "
               "(les autres caractères sont ignorés).",
     "check": {"type": "python", "tests": "assert equilibre('([]{})')\nassert not equilibre('([)]')\nassert equilibre('')\nassert not equilibre('(((')\nassert equilibre('a(b[c]{d}e)f')\nassert not equilibre('}{')"}},
    {"id": "c-fusion", "cat": "code", "level": 1, "title": "Fusion de listes triées",
     "prompt": "Écris en Python `fusion(a, b)` qui fusionne deux listes déjà triées en une liste triée, en temps linéaire, sans utiliser sort ni sorted.",
     "check": {"type": "python", "tests": "assert fusion([1,3,5],[2,4,6])==[1,2,3,4,5,6]\nassert fusion([],[1])==[1]\nassert fusion([1,1],[1])==[1,1,1]\nassert fusion([-5,0],[-6,10])==[-6,-5,0,10]"}},
    {"id": "c-rle", "cat": "code", "level": 1, "title": "Compression RLE",
     "prompt": "Écris en Python `compresse(s)` qui encode les répétitions : 'aaabcc' → 'a3b1c2'. Chaîne vide → ''.",
     "check": {"type": "python", "tests": "assert compresse('aaabcc')=='a3b1c2'\nassert compresse('')==''\nassert compresse('a')=='a1'\nassert compresse('aabbaa')=='a2b2a2'\nassert compresse('zzzzzzzzzzzz')=='z12'"}},
    {"id": "c-premiers", "cat": "code", "level": 2, "title": "Crible d'Ératosthène",
     "prompt": "Écris en Python `premiers(n)` qui renvoie la liste des nombres premiers strictement inférieurs à n, rapide jusqu'à n = 1 000 000.",
     "check": {"type": "python", "tests": "assert premiers(10)==[2,3,5,7]\nassert premiers(2)==[]\nassert len(premiers(1000000))==78498\nassert premiers(30)[-1]==29"}},
    {"id": "c-lcs", "cat": "code", "level": 3, "title": "Plus longue sous-séquence commune",
     "prompt": "Écris en Python `lcs(a, b)` qui renvoie la LONGUEUR de la plus longue sous-séquence commune à deux chaînes "
               "(programmation dynamique, rapide pour 1000 caractères).",
     "check": {"type": "python", "tests": "assert lcs('ABCBDAB','BDCABA')==4\nassert lcs('','abc')==0\nassert lcs('abc','abc')==3\nassert lcs('a'*800+'b','b'+'a'*800)==800"}},
    {"id": "c-fibonacci", "cat": "code", "level": 2, "title": "Fibonacci géant",
     "prompt": "Écris en Python `fib(n)` (fib(0)=0, fib(1)=1) qui calcule instantanément fib(1000) exactement.",
     "check": {"type": "python", "tests": "assert fib(0)==0 and fib(1)==1 and fib(10)==55\nassert fib(90)==2880067194370816120\nassert str(fib(1000)).startswith('434665576869374564')"}},
    {"id": "c-anagrammes", "cat": "code", "level": 2, "title": "Groupes d'anagrammes",
     "prompt": "Écris en Python `groupes(mots)` qui regroupe les mots anagrammes : renvoie une liste de listes, chaque groupe trié "
               "alphabétiquement, et les groupes triés par leur premier mot.",
     "check": {"type": "python", "tests": "assert groupes(['chien','niche','chine','loup','poul'])==[['chien','chine','niche'],['loup','poul']]\nassert groupes([])==[]\nassert groupes(['a'])==[['a']]"}},
    # ---------------- Maths (résultat exact) ----------------
    {"id": "m-multiples", "cat": "maths", "level": 1, "title": "Multiples de 3 ou 5",
     "prompt": "Combien de nombres entiers de 1 à 1000 (inclus) sont divisibles par 3 ou par 5 ?",
     "check": {"type": "number", "value": 467}},
    {"id": "m-chiffres", "cat": "maths", "level": 2, "title": "Somme des chiffres de 2¹⁰⁰",
     "prompt": "Quelle est la somme des chiffres du nombre 2 puissance 100 ?", "check": {"type": "number", "value": 115}},
    {"id": "m-remise", "cat": "maths", "level": 1, "title": "Prix avant remise",
     "prompt": "Après une remise de 20 %, un article coûte 80 €. Quel était son prix avant la remise, en euros ?",
     "check": {"type": "number", "value": 100}},
    {"id": "m-interets", "cat": "maths", "level": 2, "title": "Intérêts composés",
     "prompt": "On place 1 000 € à 5 % d'intérêts composés par an pendant 10 ans. Quel est le montant final, arrondi à l'euro ?",
     "check": {"type": "number", "value": 1629, "tol": 0.5}},
    {"id": "m-combinaisons", "cat": "maths", "level": 1, "title": "Choisir 3 parmi 10",
     "prompt": "De combien de façons peut-on choisir 3 personnes parmi 10 (l'ordre ne compte pas) ?", "check": {"type": "number", "value": 120}},
    {"id": "m-train", "cat": "maths", "level": 2, "title": "Le train qui rattrape",
     "prompt": "Un train part d'une gare à 14 h à 120 km/h. Un second part de la même gare à 15 h, sur la même voie et dans la même "
               "direction, à 160 km/h. À quelle heure le second rattrape-t-il le premier ? (réponds juste l'heure, ex. 17)",
     "check": {"type": "number", "value": 18}},
    {"id": "m-premier10", "cat": "maths", "level": 1, "title": "Le 10e nombre premier",
     "prompt": "Quel est le dixième nombre premier ?", "check": {"type": "number", "value": 29}},
    {"id": "m-pourcent", "cat": "outils", "level": 1, "title": "Pourcentage précis",
     "prompt": "Combien font 17,5 % de 3 480 ?", "check": {"type": "number", "value": 609}},
    # ---------------- Logique et pièges ----------------
    {"id": "l-nombre", "cat": "logique", "level": 2, "title": "Le nombre mystère",
     "prompt": "Je suis un nombre à deux chiffres. La somme de mes chiffres vaut 11, et si on inverse mes chiffres on obtient un "
               "nombre plus grand de 27. Qui suis-je ?", "check": {"type": "number", "value": 47}},
    {"id": "l-lettres", "cat": "logique", "level": 1, "title": "Compter les lettres",
     "prompt": "Combien de fois la lettre « r » apparaît-elle dans le mot anglais « strawberry » ?", "check": {"type": "number", "value": 3}},
    {"id": "l-mississippi", "cat": "logique", "level": 1, "title": "Mississippi",
     "prompt": "Combien de fois la lettre « s » apparaît-elle dans « Mississippi » ?", "check": {"type": "number", "value": 4}},
    {"id": "l-binaire", "cat": "logique", "level": 1, "title": "Binaire",
     "prompt": "Que vaut le nombre binaire 101101 en décimal ?", "check": {"type": "number", "value": 45}},
    # ---------------- Dates et outils ----------------
    {"id": "d-bastille", "cat": "outils", "level": 2, "title": "Jour de la prise de la Bastille",
     "prompt": "Quel jour de la semaine était le 14 juillet 1789 ?", "check": {"type": "text", "any": ["mardi"]}},
    {"id": "d-ecart", "cat": "outils", "level": 1, "title": "Jours avant Noël",
     "prompt": "Combien de jours séparent le 1er janvier 2026 du 25 décembre 2026 ?", "check": {"type": "number", "value": 358}},
    {"id": "d-fahrenheit", "cat": "outils", "level": 1, "title": "Fahrenheit",
     "prompt": "Convertis 72 °F en degrés Celsius, arrondi au dixième.", "check": {"type": "number", "value": 22.2, "tol": 0.05}},
    {"id": "d-2000", "cat": "outils", "level": 2, "title": "Jour bissextile",
     "prompt": "Quel jour de la semaine était le 29 février 2000 ?", "check": {"type": "text", "any": ["mardi"]}},
    # ---------------- Français et contraintes ----------------
    {"id": "f-12mots", "cat": "français", "level": 2, "title": "Exactement 12 mots",
     "prompt": "Écris une seule phrase de EXACTEMENT 12 mots sur l'océan.", "check": {"type": "words", "exact": 12}},
    {"id": "f-haiku", "cat": "français", "level": 1, "title": "Haïku de lune",
     "prompt": "Écris un haïku en français : exactement 3 lignes, contenant le mot « lune ».",
     "check": {"type": "lines", "exact": 3, "contains": ["lune"]}},
    {"id": "f-ch-e", "cat": "français", "level": 2, "title": "Mots en ch…e",
     "prompt": "Donne exactement 5 noms communs français différents qui commencent par « ch » et se terminent par « e », séparés par des virgules.",
     "check": {"type": "list", "count": 5, "starts": "ch", "ends": "e"}},
    {"id": "f-sans-e", "cat": "français", "level": 3, "title": "Lipogramme",
     "prompt": "Écris une phrase d'au moins 8 mots en français SANS utiliser la lettre « e » (ni é, è, ê, ë).",
     "check": {"type": "lipogram", "letter": "e", "min_words": 8}},
]
LEVEL_XP = {1: 10, 2: 20, 3: 35}
TITLES = [(0, "Apprentie"), (100, "Débrouillarde"), (250, "Confirmée"), (450, "Experte"), (700, "Maîtresse"), (1000, "Légende")]


def _fold(s: str) -> str:
    return unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().lower()


def final_answer(text: str) -> str:
    text = str(text or "")
    m = list(re.finditer(r"R[ÉEé]PONSE\s+FINALE\s*:?\s*(.+)", text, re.I))
    if m:
        return m[-1].group(1).strip().strip("*_` ")
    lines = [l.strip() for l in text.strip().splitlines() if l.strip()]
    return lines[-1] if lines else ""


def _first_number(s: str):
    s = re.sub(r"(?<=\d)[\s  ](?=\d{3}\b)", "", s)
    m = re.search(r"-?\d+(?:[.,]\d+)?", s)
    return float(m.group(0).replace(",", ".")) if m else None


def _strip_md(t: str) -> str:
    t = re.sub(r"```[\s\S]*?```", "", t)
    return re.sub(r"[*_#>`]", "", t).strip()


def check_answer(ch: dict, text: str, run_python=None) -> tuple[bool, str]:
    c = ch["check"]
    kind = c["type"]
    text = re.sub(r"<suivi>[\s\S]*?(</suivi>|$)", "", str(text or "")).strip()
    if kind == "number":
        ans = final_answer(text)
        v = _first_number(ans)
        if v is None:
            return False, f"Pas de nombre trouvé dans la réponse finale (« {ans[:80]} »)."
        ok = abs(v - c["value"]) <= c.get("tol", 1e-9)
        return ok, f"Réponse : {v:g} — attendu : {c['value']:g}"
    if kind == "text":
        ans = _fold(final_answer(text))
        ok = any(_fold(a) in ans for a in c["any"])
        return ok, f"Réponse : « {final_answer(text)[:60]} » — attendu : {c['any'][0]}"
    body = _strip_md(text)
    if kind == "words":
        line = [l for l in body.splitlines() if l.strip()]
        sentence = max(line, key=len) if line else ""
        n = len([w for w in re.split(r"\s+", re.sub(r"[.,;:!?«»\"]", " ", sentence)) if w])
        return n == c["exact"], f"{n} mot(s) — attendu : {c['exact']}"
    if kind == "lines":
        lines = [l for l in body.splitlines() if l.strip()]
        okc = all(_fold(w) in _fold(body) for w in c.get("contains", []))
        return len(lines) == c["exact"] and okc, f"{len(lines)} ligne(s), mots imposés {'présents' if okc else 'absents'}"
    if kind == "list":
        raw = body.splitlines()[-1] if "," in (body.splitlines() or [""])[-1] else body
        items = [i.strip().strip(".").lower() for i in raw.split(",") if i.strip()]
        good = [i for i in items if _fold(i).startswith(c["starts"]) and _fold(i).endswith(c["ends"])]
        ok = len(items) == c["count"] and len(good) == c["count"] and len(set(items)) == c["count"]
        return ok, f"{len(items)} élément(s), {len(good)} conformes — attendu : {c['count']}"
    if kind == "lipogram":
        words = [w for w in re.split(r"\s+", body) if w]
        bad = [ch_ for ch_ in body.lower() if _fold(ch_) == c["letter"]]
        return (not bad and len(words) >= c["min_words"]), f"{len(words)} mots, {len(bad)} « {c['letter']} » trouvé(s)"
    if kind == "python":
        blocks = re.findall(r"```(?:python|py)\s*\n([\s\S]*?)```", text)
        if not blocks:
            return False, "Pas de bloc ```python dans la réponse."
        code = blocks[-1] + "\n\n# --- tests cachés ---\n" + c["tests"] + "\nprint('__DEFI_OK__')\n"
        if not run_python:
            return False, "Sandbox indisponible pour vérifier le code."
        out = run_python(code)
        if "__DEFI_OK__" in out:
            return True, "Tous les tests cachés passent."
        tail = out.strip()[-500:]
        return False, "Tests cachés échoués :\n" + tail
    return False, "Type de vérification inconnu."


def prompt_for(ch: dict) -> str:
    kind = ch["check"]["type"]
    fmt = FORMAT_CODE if kind == "python" else FORMAT_EXACT if kind in ("number", "text") else FORMAT_TEXT
    return f"DÉFI « {ch['title']} » :\n{ch['prompt']}{fmt}"


class ChallengeRunner:
    timeout = 600   # secondes par essai (les gros modèles locaux sont lents)

    def __init__(self, path: Path, agent, llm, run_python, learn, broadcast):
        self.path = Path(path)
        self.agent, self.llm, self.run_python, self.learn, self.broadcast = agent, llm, run_python, learn, broadcast
        self.task: asyncio.Task | None = None
        self.state = {"running": False, "current": None, "queue": [], "done": [], "stop": False}
        self.pick_model = None        # main.py : choisit un modèle qui tient sur la carte
        self._saved_model = None

    # ---------- stockage ----------
    def _load(self) -> dict:
        try:
            d = json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            d = {}
        d.setdefault("results", {}); d.setdefault("runs", []); d.setdefault("custom", [])
        return d

    def _save(self, d: dict):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        d["runs"] = d["runs"][-400:]
        self.path.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")

    def all(self) -> list[dict]:
        return CATALOG + self._load()["custom"]

    def get(self, cid: str) -> dict | None:
        return next((c for c in self.all() if c["id"] == cid), None)

    def summary(self) -> dict:
        d = self._load()
        res = d["results"]
        xp = sum(LEVEL_XP.get(c.get("level", 1), 10) for c in self.all() if res.get(c["id"], {}).get("solved"))
        title = [t for x, t in TITLES if xp >= x][-1]
        nxt = next(((x, t) for x, t in TITLES if x > xp), None)
        items = []
        for c in self.all():
            r = res.get(c["id"], {})
            items.append({"id": c["id"], "title": c["title"], "cat": c.get("cat", "perso"), "level": c.get("level", 1),
                          "prompt": c["prompt"], "custom": c["id"].startswith("p-"), "solved": bool(r.get("solved")),
                          "attempts": r.get("attempts", 0), "last_ok": r.get("last_ok"), "last_detail": r.get("last_detail", ""),
                          "first_try": r.get("first_try"), "last_ts": r.get("last_ts")})
        runs = d["runs"][-60:]
        rate = round(100 * sum(1 for r in runs if r["ok"]) / len(runs)) if runs else None
        return {"xp": xp, "title": title, "next": {"xp": nxt[0], "title": nxt[1]} if nxt else None, "items": items,
                "solved": sum(1 for i in items if i["solved"]), "total": len(items), "success_rate": rate,
                "history": [{"ts": r["ts"], "ok": r["ok"], "id": r["id"], "attempt": r.get("attempt", 1)} for r in d["runs"][-200:]],
                "state": {k: v for k, v in self.state.items() if k != "stop"}}

    def add_custom(self, title: str, prompt: str, kind: str, answer: str = "", tests: str = "", level: int = 1) -> dict:
        title, prompt = str(title or "").strip()[:80], str(prompt or "").strip()[:3000]
        if not title or not prompt:
            raise ValueError("Donne un titre et un énoncé.")
        if kind == "number":
            v = _first_number(str(answer))
            if v is None:
                raise ValueError("La réponse attendue doit être un nombre.")
            check = {"type": "number", "value": v, "tol": abs(v) * 1e-6 + 1e-9}
        elif kind == "text":
            words = [w.strip() for w in str(answer).split("|") if w.strip()]
            if not words:
                raise ValueError("Donne la réponse attendue (plusieurs possibles séparées par |).")
            check = {"type": "text", "any": words}
        elif kind == "python":
            if "assert" not in str(tests):
                raise ValueError("Écris des tests avec assert (ex. assert f(2) == 4).")
            check = {"type": "python", "tests": str(tests)[:4000]}
        else:
            raise ValueError("Type inconnu.")
        ch = {"id": "p-" + uuid.uuid4().hex[:8], "cat": "perso", "level": max(1, min(3, int(level or 1))), "title": title,
              "prompt": prompt, "check": check}
        d = self._load()
        d["custom"].append(ch)
        self._save(d)
        return ch

    def delete_custom(self, cid: str) -> bool:
        d = self._load()
        n = len(d["custom"])
        d["custom"] = [c for c in d["custom"] if c["id"] != cid]
        d["results"].pop(cid, None)
        self._save(d)
        return len(d["custom"]) != n

    def reset(self):
        d = self._load()
        d["results"], d["runs"] = {}, []
        self._save(d)

    # ---------- exécution ----------
    def start(self, ids: list[str], retry: bool = True) -> dict:
        if self.state["running"]:
            return {"ok": False, "result": "Des défis sont déjà en cours."}
        chosen = [c for c in self.all() if c["id"] in ids] if ids else []
        if not chosen:
            return {"ok": False, "result": "Choisis au moins un défi."}
        self.state = {"running": True, "current": None, "queue": [c["id"] for c in chosen], "done": [], "stop": False,
                      "started": time.time(), "retry": retry, "live": [], "error": ""}
        self.task = asyncio.create_task(self._run(chosen, retry))
        return {"ok": True, "result": f"{len(chosen)} défi(s) lancé(s)."}

    def stop(self) -> bool:
        if not self.state["running"]:
            return False
        self.state["stop"] = True
        return True

    async def _attempt(self, ch: dict, n: int) -> tuple[bool, str, str, float]:
        t0 = time.time()
        text = ""

        live = self.state.setdefault("live", [])
        live.clear()
        codes: list[str] = []
        buf = {"think": "", "answer": ""}
        last_push = [0.0]

        async def push(force=False):
            # Le direct est envoyé au plus 2 fois par seconde (sinon l'interface croule sous les messages)
            if not force and time.time() - last_push[0] < 0.5:
                return
            last_push[0] = time.time()
            self.state["live_think"] = buf["think"][-1500:]
            self.state["live_answer"] = buf["answer"][-1500:]
            await self.broadcast({"type": "ui_event", "action": "challenge", "event": "live", "id": ch["id"], "attempt": n,
                                  "steps": live[-14:], "think": buf["think"][-900:], "answer": buf["answer"][-900:]})

        async def collect(kind, payload):
            # On montre en direct ce que fait l'IA pendant le défi : réflexion, outils, réponse qui s'écrit
            try:
                if kind == "thinking_chunk":
                    buf["think"] += str(payload)
                elif kind in ("stream_chunk",):
                    buf["answer"] += str(payload)
                elif kind == "final":
                    buf["answer"] = str(payload)
                elif kind == "tool_start" and isinstance(payload, dict):
                    tool, args = payload.get("tool", "?"), payload.get("args") or {}
                    if tool in ("run_python", "run_code") and isinstance(args, dict):
                        code = args.get("code") or args.get("source") or ""
                        if code:
                            codes.append(str(code))
                    shown = args.get("expression") or args.get("query") or args.get("code") or ""
                    live.append(f"⚙ {tool}" + (f" : {str(shown).splitlines()[0][:90]}" if shown else ""))
                elif kind == "tool_result" and isinstance(payload, dict):
                    res = str(payload.get("result", ""))
                    live.append(("✓ " if payload.get("ok", True) else "✗ ") + (res.strip().splitlines() or [""])[0][:110])
                elif kind == "thought":
                    live.append("· " + str(payload)[:120])
                else:
                    return
                await push(kind in ("tool_start", "tool_result", "final"))
            except Exception:
                pass
        try:
            text = await asyncio.wait_for(self.agent.run(prompt_for(ch), [], collect, mode="auto"), timeout=self.timeout)
        except asyncio.TimeoutError:
            return False, f"Temps dépassé ({self.timeout // 60} min) : le modèle est peut-être trop lent ou bloqué.", "", time.time() - t0
        except asyncio.CancelledError:
            raise
        except Exception as e:
            return False, f"Erreur : {e}", "", time.time() - t0
        text = str(text or "")
        if not text.strip():
            return False, "Aucune réponse du modèle (Ollama arrêté, modèle trop gros pour la mémoire, ou délai dépassé).", "", time.time() - t0
        # Code : si la réponse n'a pas de bloc ```python mais que l'IA a testé son code avec run_python,
        # on vérifie ce dernier code testé (c'est bien le sien)
        if ch["check"]["type"] == "python" and "```" not in text and codes:
            text += "\n\n```python\n" + codes[-1] + "\n```"
        ok, detail = await asyncio.to_thread(check_answer, ch, text, self.run_python)
        await push(True)
        return ok, detail, text, time.time() - t0

    async def _preflight(self) -> str:
        """Vérifie que le modèle répond avant de lancer une série (sinon chaque défi échouait en silence)."""
        try:
            model = self.llm.resolve_model()
        except Exception:
            model = ""
        if str(model).startswith("api:"):
            return ""
        try:
            names = [m.get("name", "") for m in await asyncio.wait_for(self.llm.list_models(), 15)]
        except Exception as e:
            return f"Ollama ne répond pas ({e}). Lance-le (ou redémarre NoctysAI), puis relance les défis."
        if model and names and model not in names and not any(n.split(":")[0] == str(model).split(":")[0] for n in names):
            return f"Le modèle « {model} » n'est pas installé : choisis-en un autre dans la barre de saisie."
        return ""

    async def _use_model(self, avoid: str = "") -> str:
        """Modèle des défis : un modèle qui tient largement sur la carte (sinon le moteur plante : « EOF »)."""
        if not getattr(self, "pick_model", None):
            return ""
        try:
            model, why = await self.pick_model(avoid)
        except Exception:
            return ""
        if model and model != self.llm.resolve_model():
            role = self.llm.active_role
            if self._saved_model is None:
                self._saved_model = (role, self.llm.models.get(role), self.llm.model)
            self.llm.models[role] = model
            if why:
                self.state["model_note"] = why
                await self.broadcast({"type": "ui_event", "action": "challenge", "event": "info", "detail": why})
        return model

    def _restore_model(self):
        if self._saved_model is not None:
            role, m, base = self._saved_model
            if m is None:
                self.llm.models.pop(role, None)
            else:
                self.llm.models[role] = m
            self.llm.model = base
            self._saved_model = None

    async def _run(self, chosen: list[dict], retry: bool):
        self._saved_model = None
        try:
            problem = await self._preflight()
            if problem:
                self.state["error"] = problem
                await self.broadcast({"type": "ui_event", "action": "challenge", "event": "error", "detail": problem})
                return
            await self._use_model()
            for ch in chosen:
                if self.state["stop"]:
                    break
                self.state["current"] = ch["id"]
                if ch["id"] in self.state["queue"]:
                    self.state["queue"].remove(ch["id"])
                await self.broadcast({"type": "ui_event", "action": "challenge", "event": "start", "id": ch["id"], "title": ch["title"]})
                attempts = 2 if retry else 1
                for n in range(1, attempts + 1):
                    ok, detail, text, secs = await self._attempt(ch, n)
                    d = self._load()
                    r = d["results"].setdefault(ch["id"], {})
                    r["attempts"] = r.get("attempts", 0) + 1
                    r.update({"last_ok": ok, "last_detail": detail[:600], "last_ts": time.time()})
                    if ok and not r.get("solved"):
                        r["solved"], r["solved_ts"] = True, time.time()
                        r["first_try"] = (n == 1)
                    d["runs"].append({"ts": time.time(), "id": ch["id"], "ok": ok, "attempt": n, "secs": round(secs, 1),
                                      "detail": detail[:300], "model": self.llm.resolve_model()})
                    self._save(d)
                    self.state["done"].append({"id": ch["id"], "ok": ok, "attempt": n, "detail": detail[:300], "secs": round(secs, 1)})
                    await self.broadcast({"type": "ui_event", "action": "challenge", "event": "result", "id": ch["id"],
                                          "title": ch["title"], "ok": ok, "attempt": n, "detail": detail[:300]})
                    if ok or self.state["stop"]:
                        break
                    # Le moteur a planté (mémoire de la carte pleine) : le prochain essai prend un modèle plus léger
                    if self.llm.is_crash(detail) or "s'est arrêté" in detail:
                        lighter = await self._use_model(avoid=self.llm.resolve_model())
                        if not lighter:
                            break
                    # Échec : on en tire une leçon avant de retenter (elle sera dans ses instructions au 2e essai)
                    situation = (f"Défi : {ch['prompt']}\n\nTa réponse (fausse) :\n{text[-2500:]}\n\nVérification automatique : {detail}")
                    try:
                        await self.learn(situation, f"défi « {ch['title']} »", ch["prompt"][:200])
                    except Exception:
                        pass
        finally:
            self._restore_model()
            self.state.update({"running": False, "current": None, "queue": []})
            await self.broadcast({"type": "ui_event", "action": "challenge", "event": "end"})
