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
    # ---------------- Plus difficiles : là où les modèles se départagent ----------------
    {"id": "c-lru", "cat": "code", "level": 3, "title": "Cache LRU",
     "prompt": "Écris en Python une classe `Cache(n)` avec `get(cle)` (renvoie None si absente) et `put(cle, valeur)`. Quand elle dépasse n éléments, elle oublie le moins récemment utilisé (get et put comptent comme une utilisation).",
     "check": {"type": "python", "tests": "c=Cache(2)\nc.put('a',1);c.put('b',2)\nassert c.get('a')==1\nc.put('c',3)\nassert c.get('b') is None\nassert c.get('a')==1 and c.get('c')==3\nc.put('a',9)\nc.put('d',4)\nassert c.get('c') is None and c.get('a')==9"}},
    {"id": "c-intervalles", "cat": "code", "level": 2, "title": "Fusion d'intervalles",
     "prompt": "Écris en Python `fusionner(intervalles)` qui reçoit une liste de listes [début, fin] et renvoie la liste triée des intervalles fusionnés (deux intervalles qui se touchent, comme [1,2] et [2,3], fusionnent).",
     "check": {"type": "python", "tests": "assert [list(x) for x in fusionner([[1,3],[2,6],[8,10],[15,18]])]==[[1,6],[8,10],[15,18]]\nassert [list(x) for x in fusionner([[1,2],[2,3]])]==[[1,3]]\nassert list(fusionner([]))==[]\nassert [list(x) for x in fusionner([[5,6],[1,10]])]==[[1,10]]"}},
    {"id": "c-calcul", "cat": "code", "level": 3, "title": "Calculatrice sans eval",
     "prompt": "Écris en Python `calcule(s)` qui évalue une expression avec + - * / et parenthèses (priorités normales, espaces possibles, moins unaire), SANS utiliser eval ni exec. Renvoie un nombre.",
     "check": {"type": "python", "tests": "assert abs(calcule('2 + 3 * 4')-14)<1e-9\nassert abs(calcule('(2+3)*4')-20)<1e-9\nassert abs(calcule('-(4-6)/4')-0.5)<1e-9\nassert abs(calcule('8/2/2')-2)<1e-9\nassert abs(calcule('10-4-3')-3)<1e-9"}},
    {"id": "c-bug", "cat": "code", "level": 2, "title": "Trouve le bug",
     "prompt": "Cette fonction doit renvoyer l'indice de x dans une liste triée, ou -1, mais elle boucle parfois sans fin :\n\ndef cherche(l, x):\n    a, b = 0, len(l)\n    while a < b:\n        m = (a + b) // 2\n        if l[m] < x:\n            a = m\n        else:\n            b = m\n    return a if l[a] == x else -1\n\nCorrige-la (même nom `cherche`), y compris pour une liste vide ou un x plus grand que tout.",
     "check": {"type": "python", "tests": "assert cherche([1,3,5,7],5)==2\nassert cherche([1,3,5,7],8)==-1\nassert cherche([],1)==-1\nassert cherche([2],2)==0\nassert cherche([1,3],0)==-1\nassert cherche(list(range(0,1000,2)),998)==499"}},
    {"id": "m-carres", "cat": "maths", "level": 3, "title": "Somme et carré",
     "prompt": "Quelle est la différence entre le carré de la somme et la somme des carrés des 100 premiers entiers naturels non nuls ?", "check": {"type": "number", "value": 25164150}},
    {"id": "m-des", "cat": "maths", "level": 2, "title": "Trois dés",
     "prompt": "On lance trois dés à six faces. Combien de résultats ordonnés (sur 216) donnent une somme de 10 ?", "check": {"type": "number", "value": 27}},
    {"id": "m-robinets", "cat": "maths", "level": 2, "title": "Les deux robinets",
     "prompt": "Un robinet remplit une cuve en 6 heures, un autre en 3 heures. Ouverts ensemble, en combien d'heures la remplissent-ils ?", "check": {"type": "number", "value": 2}},
    {"id": "m-zeros", "cat": "maths", "level": 2, "title": "Zéros de 100!",
     "prompt": "Par combien de zéros se termine le nombre 100! (factorielle de 100) ?", "check": {"type": "number", "value": 24}},
    {"id": "l-soeurs", "cat": "logique", "level": 2, "title": "Les sœurs d'Alice",
     "prompt": "Alice a 4 frères et 1 sœur. Combien de sœurs a un frère d'Alice ?", "check": {"type": "number", "value": 2}},
    {"id": "l-batte", "cat": "logique", "level": 2, "title": "La batte et la balle",
     "prompt": "Une batte et une balle coûtent 1,10 € au total. La batte coûte 1 € de plus que la balle. Combien coûte la balle, en centimes ?", "check": {"type": "number", "value": 5}},
    {"id": "l-nenuphar", "cat": "logique", "level": 1, "title": "Le nénuphar",
     "prompt": "Un nénuphar double de surface chaque jour et couvre tout l'étang en 48 jours. En combien de jours couvrait-il la moitié ?", "check": {"type": "number", "value": 47}},
    {"id": "l-ordre", "cat": "logique", "level": 3, "title": "Qui arrive troisième ?",
     "prompt": "Cinq coureurs, sans ex æquo : Léa arrive avant Tom. Sam arrive juste après Léa. Zoé arrive première. Tom n'est pas dernier. Max est le cinquième coureur. Qui arrive troisième ?", "check": {"type": "text", "any": ["sam"]}},
    {"id": "i-json", "cat": "consignes", "level": 2, "title": "JSON strict",
     "prompt": "Renvoie UNIQUEMENT un objet JSON valide avec exactement ces clés : \"nom\" (texte), \"age\" (nombre entier 30), \"villes\" (liste de 3 villes françaises différentes). Aucun texte autour.",
     "check": {"type": "json", "keys": ["nom", "age", "villes"], "equals": {"age": 30}, "lengths": {"villes": 3}}},
    {"id": "i-majuscules", "cat": "consignes", "level": 1, "title": "Trois mots en majuscules",
     "prompt": "Réponds par exactement trois mots, tous en MAJUSCULES, séparés par des espaces, sans ponctuation.", "check": {"type": "regex", "pattern": "^[A-ZÀ-ÖØ-Þ]+ [A-ZÀ-ÖØ-Þ]+ [A-ZÀ-ÖØ-Þ]+$"}},
    {"id": "i-tri", "cat": "consignes", "level": 1, "title": "Ranger des mots",
     "prompt": "Range ces mots par ordre alphabétique, séparés par des virgules, sans rien ajouter : poire, abricot, kiwi, cerise, banane.", "check": {"type": "regex", "pattern": "^abricot, ?banane, ?cerise, ?kiwi, ?poire\\.?$"}},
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
        return ok, f"Réponse : {v:g}. Attendu : {c['value']:g}"
    if kind == "text":
        ans = _fold(final_answer(text))
        ok = any(_fold(a) in ans for a in c["any"])
        return ok, f"Réponse : « {final_answer(text)[:60]} ». Attendu : {c['any'][0]}"
    body = _strip_md(text)
    if kind == "words":
        line = [l for l in body.splitlines() if l.strip()]
        sentence = max(line, key=len) if line else ""
        n = len([w for w in re.split(r"\s+", re.sub(r"[.,;:!?«»\"]", " ", sentence)) if w])
        return n == c["exact"], f"{n} mot(s). Attendu : {c['exact']}"
    if kind == "lines":
        lines = [l for l in body.splitlines() if l.strip()]
        okc = all(_fold(w) in _fold(body) for w in c.get("contains", []))
        return len(lines) == c["exact"] and okc, f"{len(lines)} ligne(s), mots imposés {'présents' if okc else 'absents'}"
    if kind == "list":
        raw = body.splitlines()[-1] if "," in (body.splitlines() or [""])[-1] else body
        items = [i.strip().strip(".").lower() for i in raw.split(",") if i.strip()]
        good = [i for i in items if _fold(i).startswith(c["starts"]) and _fold(i).endswith(c["ends"])]
        ok = len(items) == c["count"] and len(good) == c["count"] and len(set(items)) == c["count"]
        return ok, f"{len(items)} élément(s), {len(good)} conformes. Attendu : {c['count']}"
    if kind == "lipogram":
        words = [w for w in re.split(r"\s+", body) if w]
        bad = [ch_ for ch_ in body.lower() if _fold(ch_) == c["letter"]]
        return (not bad and len(words) >= c["min_words"]), f"{len(words)} mots, {len(bad)} « {c['letter']} » trouvé(s)"
    if kind == "json":
        raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip())
        try:
            d = json.loads(raw)
        except ValueError as e:
            return False, f"Ce n'est pas du JSON valide : {e}"
        if not isinstance(d, dict) or sorted(d) != sorted(c["keys"]):
            return False, f"Clés reçues : {', '.join(d) if isinstance(d, dict) else type(d).__name__}. Attendu : {', '.join(c['keys'])}"
        for k, v in c.get("equals", {}).items():
            if d[k] != v:
                return False, f"« {k} » vaut {d[k]!r}. Attendu : {v!r}"
        for k, n in c.get("lengths", {}).items():
            if not isinstance(d[k], list) or len({str(x) for x in d[k]}) != n:
                return False, f"« {k} » : {n} éléments différents attendus"
        return True, "JSON valide et complet."
    if kind == "regex":
        ok = bool(re.match(c["pattern"], body.strip()))
        return ok, "Consigne respectée." if ok else f"Consigne non respectée : « {body.strip()[:120]} »"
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
    timeout = 240   # secondes par essai : au-delà, le modèle tourne en rond

    def __init__(self, path: Path, agent, llm, run_python, learn, broadcast):
        self.path = Path(path)
        self.agent, self.llm, self.run_python, self.learn, self.broadcast = agent, llm, run_python, learn, broadcast
        self.task: asyncio.Task | None = None
        self.state = {"running": False, "current": None, "queue": [], "done": [], "stop": False}
        self.pick_model = None        # main.py : choisit un modèle qui tient sur la carte
        self._inner: asyncio.Task | None = None
        self._again = False

    def interrupt(self):
        """Un message arrive : le défi en cours s'arrête tout de suite et recommencera quand la réponse sera finie."""
        if self.state["running"] and self._inner and not self._inner.done():
            self._again = True
            self._inner.cancel()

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
                          "attempts": r.get("attempts", 0), "last_ok": r.get("last_ok"), "last_detail": r.get("last_detail", ""), "last_answer": r.get("last_answer", ""),
                          "first_try": r.get("first_try"), "last_ts": r.get("last_ts")})
        runs = d["runs"][-60:]
        rate = round(100 * sum(1 for r in runs if r["ok"]) / len(runs)) if runs else None
        return {"xp": xp, "title": title, "next": {"xp": nxt[0], "title": nxt[1]} if nxt else None, "items": items,
                "solved": sum(1 for i in items if i["solved"]), "total": len(items), "success_rate": rate,
                "models": self._board(d), "history": [{"ts": r["ts"], "ok": r["ok"], "id": r["id"], "attempt": r.get("attempt", 1)} for r in d["runs"][-200:]],
                "state": {k: v for k, v in self.state.items() if k != "stop"}}

    def _board(self, d: dict) -> list[dict]:
        """Classement des modèles : dernier essai de chaque défi, par modèle."""
        cats = {c["id"]: c.get("cat", "perso") for c in self.all()}
        last: dict = {}
        for r in d["runs"]:
            if r["id"] in cats and not r.get("skipped"):
                last.setdefault(r.get("model") or "?", {})[r["id"]] = r
        out = []
        for model, runs in last.items():
            by: dict = {}
            for cid, r in runs.items():
                c = by.setdefault(cats[cid], [0, 0])
                c[0] += bool(r["ok"]); c[1] += 1
            n, ok = len(runs), sum(1 for r in runs.values() if r["ok"])
            out.append({"model": model, "ok": ok, "tried": n, "rate": round(100 * ok / n), "secs": round(sum(r["secs"] for r in runs.values()) / n, 1), "cats": by})
        return sorted(out, key=lambda m: (-m["ok"], m["secs"]))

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
                      "started": time.time(), "retry": retry, "live": [], "error": "", "note": "", "model": "", "total": len(chosen)}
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
            return False, f"Temps dépassé ({self.timeout // 60} min) : le modèle tourne en rond ou il est trop lent pour ce PC.", "", time.time() - t0
        except asyncio.CancelledError:
            raise
        except Exception as e:
            return False, f"Erreur : {e}", "", time.time() - t0
        text = str(text or "")
        if not text.strip():
            return False, "Le modèle a répondu une page blanche.", "", time.time() - t0
        # Code : si la réponse n'a pas de bloc ```python mais que l'IA a testé son code avec run_python,
        # on vérifie ce dernier code testé (c'est bien le sien)
        if ch["check"]["type"] == "python" and "```" not in text and codes:
            text += "\n\n```python\n" + codes[-1] + "\n```"
        ok, detail = await asyncio.to_thread(check_answer, ch, text, self.run_python)
        await push(True)
        return ok, detail, text, time.time() - t0

    ENGINE = re.compile(r"moteur du modèle|Ollama ne (démarre|répond)|connexion avec Ollama|n'est pas installé|connection attempts failed|EOF|clé|quota", re.I)

    async def _preflight(self, model: str) -> str:
        """Une vraie petite réponse avant de commencer : si le moteur est en panne, on le dit une fois au lieu de rater chaque défi."""
        await self._note("Je réveille le modèle…")
        if not model.startswith("api:"):
            if not await self.llm.wait_up(90):
                return "Ollama ne répond pas. Ouvre Contrôle → Cerveau (Ollama), relance-le, puis recommence."
            names = [m.get("name", "") for m in await self.llm.list_models()]
            if model not in names and f"{model}:latest" not in names:
                return f"Le modèle « {model} » n'est pas installé. Choisis-en un autre en haut des défis."
        try:
            text = await asyncio.wait_for(self.llm.chat([{"role": "user", "content": "Réponds seulement : prêt"}], model=model, think=False), 180)
        except asyncio.TimeoutError:
            return f"« {model} » met plus de 3 minutes à répondre : il est trop lourd pour ce PC. Choisis-en un plus léger."
        except Exception as e:  # noqa: BLE001
            return str(e)
        return "" if str(text).strip() else f"« {model} » se charge mais ne répond rien. Choisis un autre modèle."

    async def _note(self, text: str):
        self.state["note"] = text
        await self.broadcast({"type": "ui_event", "action": "challenge", "event": "note", "detail": text})

    async def _calm(self):
        """Attend que la conversation soit finie depuis 4 s : une seule réponse à la fois sur la carte graphique."""
        quiet = 0
        while quiet < 4 and not self.state["stop"]:
            quiet = 0 if self.llm.active else quiet + 1
            if self.llm.active:
                self.state["note"] = "En pause : je te réponds d'abord."
            await asyncio.sleep(1)
        self.state["note"] = ""

    async def _one(self, ch: dict, n: int):
        """Un essai, repris depuis le début s'il est interrompu par un de tes messages."""
        while True:
            self._again = False
            await self._calm()
            if self.state["stop"]:
                return None
            self._inner = asyncio.create_task(self._attempt(ch, n))
            try:
                return await self._inner
            except asyncio.CancelledError:
                if not self._again:
                    raise
                await self._note("En pause : je te réponds d'abord.")
                await asyncio.sleep(3)

    async def _run(self, chosen: list[dict], retry: bool):
        from llm_client import MODEL_OVERRIDE
        model, crashes = "", 0
        try:
            model, _ = await self.pick_model("") if self.pick_model else (self.llm.resolve_model(), "")
            model = model or self.llm.resolve_model()
            MODEL_OVERRIDE.set(model)      # pour cette tâche seulement : ta conversation garde son modèle
            self.state["model"] = model
            problem = await self._preflight(model)
            await self._note("")
            if problem:
                self.state["error"] = problem
                await self.broadcast({"type": "ui_event", "action": "challenge", "event": "error", "detail": problem})
                return
            for ch in chosen:
                if self.state["stop"]:
                    break
                self.state["current"] = ch["id"]
                if ch["id"] in self.state["queue"]:
                    self.state["queue"].remove(ch["id"])
                await self.broadcast({"type": "ui_event", "action": "challenge", "event": "start", "id": ch["id"], "title": ch["title"]})
                n = 0
                while n < (2 if retry else 1) and not self.state["stop"]:
                    n += 1
                    res = await self._one(ch, n)
                    if res is None:
                        break
                    ok, detail, text, secs = res
                    engine = not ok and not text.strip() and bool(self.ENGINE.search(detail)) or (not ok and text.startswith("Erreur") and bool(self.ENGINE.search(text)))
                    if engine:      # panne du moteur : l'IA n'a pas raté le défi, il ne compte pas
                        crashes += 1
                        self.state["done"].append({"id": ch["id"], "ok": False, "skipped": True, "attempt": n, "detail": (text or detail)[:300], "secs": round(secs, 1)})
                        lighter, why = await self.pick_model(model) if self.pick_model and crashes < 3 else ("", "")
                        if not lighter:
                            self.state["error"] = "Le moteur s'est arrêté plusieurs fois. Les défis restants n'ont pas été comptés."
                            return
                        model = lighter
                        MODEL_OVERRIDE.set(model)
                        self.state["model"] = model
                        await self._note(why)
                        n -= 1
                        continue
                    d = self._load()
                    r = d["results"].setdefault(ch["id"], {})
                    r["attempts"] = r.get("attempts", 0) + 1
                    r.update({"last_ok": ok, "last_detail": detail[:600], "last_ts": time.time(), "last_answer": text[-1200:]})
                    if ok and not r.get("solved"):
                        r["solved"], r["solved_ts"] = True, time.time()
                        r["first_try"] = (n == 1)
                    d["runs"].append({"ts": time.time(), "id": ch["id"], "ok": ok, "attempt": n, "secs": round(secs, 1),
                                      "detail": detail[:300], "model": model})
                    self._save(d)
                    self.state["done"].append({"id": ch["id"], "ok": ok, "attempt": n, "detail": detail[:300], "secs": round(secs, 1)})
                    await self.broadcast({"type": "ui_event", "action": "challenge", "event": "result", "id": ch["id"],
                                          "title": ch["title"], "ok": ok, "attempt": n, "detail": detail[:300]})
                    if ok or self.state["stop"]:
                        break
                    if n < (2 if retry else 1):      # la leçon sera dans ses instructions au 2e essai
                        await self._note("Raté : l'IA en tire une leçon avant de réessayer.")
                        situation = (f"Défi : {ch['prompt']}\n\nTa réponse (fausse) :\n{text[-2500:]}\n\nVérification automatique : {detail}")
                        try:
                            await self.learn(situation, f"défi « {ch['title']} »", ch["prompt"][:200])
                        except Exception:  # noqa: BLE001
                            pass
        except Exception as e:  # noqa: BLE001
            self.state["error"] = f"Les défis se sont arrêtés : {e}"
        finally:
            ok = sum(1 for x in self.state["done"] if x["ok"])
            self.state.update({"running": False, "current": None, "queue": [], "note": ""})
            await self.broadcast({"type": "ui_event", "action": "challenge", "event": "end", "ok": ok,
                                  "total": len({x["id"] for x in self.state["done"] if not x.get("skipped")}), "detail": self.state.get("error", "")})
