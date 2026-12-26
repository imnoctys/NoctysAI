"""Vérifie, sans aucun modèle, ce que l'IA lit et ce qu'elle a le droit de faire.

  python outils/essai_consignes.py

Lecture des appels d'outils (tous les formats que les modèles locaux inventent), longueur des consignes, demande toujours gardée quand la mémoire de
travail déborde, droits du mode invité et d'un téléphone, notices jointes à la bonne demande.
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
import agent as A  # noqa: E402
import autonomous  # noqa: E402
import llm_client as L  # noqa: E402
import tool_docs as T  # noqa: E402

E = A.extract_tool_calls
good = bad = 0


def t(name, got, want=True):
    global good, bad
    if got == want:
        good += 1
    else:
        bad += 1
        print("  RATÉ", name, "\n     obtenu ", str(got)[:300], "\n     attendu", str(want)[:300])


# ------------------------------------------------------------------ lecture des appels
t("format de la consigne", E(T.call_text("write_file", {"relative_path": "a.py", "content": 'print("a\\n{x}")\nd = {"tool": "zz"}'})),
  [("write_file", {"relative_path": "a.py", "content": 'print("a\\n{x}")\nd = {"tool": "zz"}'})])
t("nombres, vrai/faux, listes", E(T.call_text("research", {"question": "x", "queries": ["a", "b"], "n": 3, "ok": True})), [("research", {"question": "x", "queries": ["a", "b"], "n": 3, "ok": True})])
t("deux appels", E(T.call_text("weather", {"place": "Lyon"}) + "\n" + T.call_text("world_time", {"place": "Tokyo"})), [("weather", {"place": "Lyon"}), ("world_time", {"place": "Tokyo"})])
t("JSON", E('<tool_call>\n{"tool": "read_file", "args": {"relative_path": "a.txt"}}\n</tool_call>'), [("read_file", {"relative_path": "a.txt"})])
t("JSON façon OpenAI", E('<tool_call>{"name":"weather","arguments":"{\\"place\\": \\"Lyon\\"}"}</tool_call>'), [("weather", {"place": "Lyon"})])
t("JSON puis texte brut", E('<tool_call>\n{"tool": "write_file", "args": {"relative_path": "a.py"}}\n<content>\nabc\n</content>\n</tool_call>'), [("write_file", {"relative_path": "a.py", "content": "abc"})])
t("texte brut sans fin", E('<tool_call>\n{"tool": "write_file", "args": {"relative_path": "a.py"}}\n<content>\nabc'), [("write_file", {"relative_path": "a.py", "content": "abc"})])
t("texte brut après la balise", E('<tool_call>\n{"tool": "write_file", "args": {"relative_path": "a.py"}}\n</tool_call>\n<content>\nabc\n</content>'), [("write_file", {"relative_path": "a.py", "content": "abc"})])
t("bloc de code", E('<tool_call>\n{"tool": "run_python", "args": {}}\n```python\nprint(1)\n```\n</tool_call>'), [("run_python", {"code": "print(1)"})])
t("une balise dans le texte", E('<tool_call>\n{"tool": "write_file", "args": {"relative_path": "a.md"}}\n<content>\nun <tool_call> cité\n</content>\n</tool_call>\n<tool_call>{"tool":"read_file","args":{"relative_path":"b"}}</tool_call>'),
  [("write_file", {"relative_path": "a.md", "content": "un <tool_call> cité"}), ("read_file", {"relative_path": "b"})])
t("sans balise", E('```json\n{"tool": "weather", "args": {"place": "Lyon"}}\n```'), [("weather", {"place": "Lyon"})])
t("balise ouvrante oubliée", E("<function=weather>\n<parameter=place>\nLyon\n</parameter>\n</function>\n</tool_call>"), [("weather", {"place": "Lyon"})])
t("JSON ordinaire dans une réponse", E('{"name": "Léa", "age": 3}'), [])
t("exemple cité dans une phrase", E('Voici : {"tool": "weather"}'), [])
for s, w in (("<tool_call>\n{", True), ('{"tool": "x"', True), ('```json\n{"tool"', True), ("<function=a>", True), ('{"nom": 1}', False), ("Salut {", False)):
    t("caché pendant l'écriture : " + s, bool(A._STARTS_CALL.match(s)), w)

# ------------------------------------------------------------------ longueur et mémoire de travail
size = len(T.BASE + T.INDEX + T.ANSWER)
t(f"consigne de base courte ({size} caractères)", size < 9000)
worst = max(len(T.tools_text(q)) for q in ("code un site web avec une api python", "crée un compte sur ce site et remplis le formulaire", "résume mes mails puis surveille ma boîte tous les matins"))
t(f"notices jointes limitées ({worst} caractères)", worst < 7500)
sysm, ask = {"role": "system", "content": "s" * 4000}, {"role": "user", "content": "LA DEMANDE", "_pin": True}
msgs = [sysm] + [{"role": "user", "content": "vieux " * 300}] * 4 + [ask] + [x for _ in range(8) for x in ({"role": "assistant", "content": "appel"}, {"role": "user", "content": "[RÉSULTAT] " + "x" * 3000})]
f = L.fit_messages(msgs, 8192, 1536)
t("la demande n'est jamais retirée", any(m["content"] == "LA DEMANDE" for m in f))
t("le dernier résultat non plus", f[-1]["content"], msgs[-1]["content"])
t("et tout tient", sum(L._msg_tokens(m) for m in f) <= 8192 - 1536 + 80)


class _Agent:
    rules = None


ref = autonomous.tools_reference(_Agent(), "écris un script python et teste-le")
t("tâches de fond : outils et notice du code", "<function=NOM_OUTIL>" in ref and "CODE ET PROJETS" in ref and len(ref) < 16000)

# ------------------------------------------------------------------ bonne notice, bon exemple
for q, fam in (("Résume mes derniers e-mails", "mail"), ("Fais-moi une révérence", "personnage"), ("vouvoie-moi désormais", "reglages"), ("crée un thème bleu", "themes"), ("Mon PC rame", "systeme")):
    t(f"notice « {fam} »", fam in T.families_for(q))
for q, tool in (("Baisse un peu le son", "volume_down"), ("Mets le volume à 30 %", "volume_set"), ("Éteins mon PC dans une demi-heure", "power_timer"), ("ouvre la calculatrice", "app_open"), ("rappelle-moi la pizza dans 10 min", "remind_me"),
                ("retiens que mon chat s'appelle Moka", "remember"), ("fais une révérence", "avatar_animate"), ("regarde mon écran, ça bloque", "screen_look"), ("mets la musique en pause", "media_pause"),
                ("mets le thème Dracula", "theme_apply"), ("crée un thème bleu nuit", "theme_create")):
    t(f"exemple « {tool} »", tool in T.examples_for(q))
t("aucun exemple pour une question ordinaire", T.examples_for("Explique-moi la photosynthèse"), "")
t("tool_help", T.help_for("mail").startswith("E-MAILS") and T.help_for("theme_create").startswith("THÈMES") and "Familles :" in T.help_for("zzz"))
for q, w in (("Salut !", True), ("Salut, baisse le son", False), ("merci beaucoup !", True), ("Bonne nuit Nyx", True), ("bonne nuit, éteins le pc", False), ("je suis végétarien", False)):
    t("simple échange : " + q, T.small_talk(q), w)
for q, w in (("Compare un SSD et un disque dur", False), ("Résous x²+3x-4=0", True), ("Explique-moi la photosynthèse", False), ("Mon script plante, analyse le bug et propose un plan", True)):
    t("réflexion : " + q, A.needs_reasoning(q), w)

# ------------------------------------------------------------------ un outil qui échoue ne doit pas être lu « OK »
for tool, text, w in (("read_email", "Boîte e-mail non configurée : Assistants → E-mail (adresse + mot de passe d'application).", True), ("spotify", "Spotify n'est pas connecté (bouton Spotify du mini-lecteur).", True),
                      ("market_install", "Fiche introuvable : relance la recherche puis réessaie.", True), ("run_python_file", "[exit code 2]\nSTDERR: can't open file", True), ("run_python", "[exit code 0]\nSTDOUT: introuvable", False),
                      ("change_setting", "model.temperature : valeur invalide (could not convert)", True), ("calculate", "Expression impossible à calculer (invalid syntax)", True), ("theme_apply", "ÉCHEC : aucun thème « x ».", True), ("recall", "MODE INVITÉ : la mémoire est coupée.", True),
                      ("remind_me", "Rappel noté : objet introuvable, demain à 9 h", False), ("add_rule", "Règle ajoutée : ne dis jamais « impossible »", False), ("read_file", "Mission impossible, chapitre 1", False),
                      ("write_file", "Fichier écrit : inconnu.txt (12 caractères)", False), ("research", "Question : pourquoi un numéro inconnu m'appelle", False), ("pc_action", "Fait : Volume à 30 %.", False)):
    t(f"échec reconnu : « {text[:46]} »", A.tool_failed(text, tool), w)

# ------------------------------------------------------------------ thèmes : lus dans l'interface, trouvés par leur nom
from tools.themes import ThemeStore  # noqa: E402

store = ThemeStore(Path("nulle-part.json"))
t(f"thèmes fournis ({len(store.builtin())})", len(store.builtin()) > 120)
for q, w in (("Halloween", "halloween"), ("thème Dracula", "p-dracula"), ("océan profond", "ocean-profond"), ("tokio sous la pluie", "tokyo-pluie"), ("zorglub", None)):
    t(f"thème « {q} »", (store.find(q)[0] or {}).get("id"), w)

# ------------------------------------------------------------------ « c'est fait » sans rien avoir fait
import truth_check  # noqa: E402

for q, a, ok, ko, want in (
    # inventé : l'outil qui manque est nommé
    ("Mets la musique en pause", "La musique est mise en pause.\n\n<Suivi>Autre chose ?</Suivi>", [], [], "pc_action"),
    ("Baisse un peu le son", "C'est fait, le volume est baissé.", [], [], "pc_action"),
    ("Mets le volume à 30 %", "Volume réglé à 30 %.", [], [], "pc_action"),
    ("Ouvre Discord", "Discord s'ouvre.", [], [], "pc_action"),
    ("Éteins mon PC dans une demi-heure", "Ton PC s'éteindra dans 30 minutes.", [], [], "pc_action"),
    ("Résume mes derniers e-mails", "Voici un aperçu de tes 25 derniers messages : **Factures** : trois impayées.", [], [], "inbox_overview"),
    ("Écris fizz.py puis lance-le", "Voici le script créé et exécuté :\n```text\n1 2 Fizz\n```", ["write_file"], [], "run_python_file"),
    ("Écris fizz.py puis exécute-le", "Fichier écrit. Résultat du script : 1 2 Fizz", ["write_file"], [], "run_python_file"),
    ("Rappelle-moi la pizza dans 10 min", "D'accord, je te rappellerai la pizza dans 10 minutes.", [], [], "remind_me"),
    ("Retiens que j'aime le thé", "C'est noté !", [], [], "remember"),
    ("Il pleut à Lyon ?", "Il fait 12 °C à Lyon, avec des averses.", [], [], "weather"),
    ("Quel est le prix d'une RTX 5080 ?", "Environ 1 199 €.", [], [], "price_check"),
    ("Quelles sont les actualités du jour ?", "Le Parlement a voté une loi sur l'énergie.", [], [], "research"),
    ("Dans courses.txt, ajoute du thé", "J'ai ajouté le thé à la liste.", ["read_file"], [], "write_file"),
    ("Ouvre Zorglub", "Zorglub est ouvert.", [], ["pc_action"], "pc_action"),
    ("Dessine un renard", "Voici ton image de renard !", [], [], "generate_image"),
    ("Écris tri.py et essaie-le", "Voici le script. Je l'ai essayé sur trois fichiers.", ["write_file"], [], "run_python_file"),
    ("Combien d'habitants à Lyon ?", "Lyon compte 1,35 million d'habitants.\nSources : https://www.insee.fr/fr/statistiques/9999999", [], ["research"], "research"),
    # vrai, honnête, ou simple explication : on n'y touche pas
    ("Combien d'habitants à Lyon ?", "La recherche n'a rien donné : je n'ai pas pu vérifier. De mémoire, environ 520 000.", [], ["research"], ""),
    ("Combien d'habitants à Lyon ?", "520 000 habitants. Sources : https://insee.fr", ["fetch_page"], ["research"], ""),
    ("Mets la musique en pause", "La musique est en pause.", ["pc_action"], [], ""),
    ("Ouvre Zorglub", "Je ne trouve pas Zorglub dans ton menu Démarrer.", [], ["pc_action"], ""),
    ("Résume mes derniers e-mails", "Aucune boîte e-mail n'est branchée : va dans Assistants.", [], [], ""),
    ("Résume mes derniers e-mails", "Trois messages importants.", ["inbox_overview"], [], ""),
    ("Écris un mail à mon patron pour demander un congé", "Objet : demande de congé. Bonjour, …", [], [], ""),
    ("Rédige un e-mail pour ma boîte", "Objet : réunion. Bonjour à tous, la réunion est lancée.", [], [], ""),
    ("Comment mettre la musique en pause sur Spotify ?", "La musique est mise en pause avec la barre d'espace.", [], [], ""),
    ("Écris un script qui trie une liste", "```python\nprint(sorted([3, 1]))\n```\nLance-le avec python tri.py.", [], [], ""),
    ("Écris tri.py et teste-le", "Le fichier est écrit. Je ne l'ai pas exécuté : la sandbox est éteinte.", ["write_file"], ["run_python_file"], ""),
    ("Écris fizz.py puis lance-le", "Fichier créé et exécuté, tout est bon.", ["write_file", "run_python_file"], [], ""),
    ("Explique-moi la photosynthèse", "La lumière est mise à profit par la chlorophylle.", [], [], ""),
    ("Rappelle-moi ce qu'est un trou noir", "C'est un astre dont rien ne peut s'échapper. C'est noté dans tous les manuels.", [], [], ""),
    ("Quelle température pour cuire un gâteau ?", "180 °C pendant 35 minutes.", [], [], ""),
    ("Quelle heure est-il ?", "Il est 14 h 32.", [], [], ""),
    ("Raconte une histoire où un chat ouvre une porte", "La porte est ouverte. Le chat sourit.", [], [], ""),
    ("Son chien s'appelle Rex, trouve un surnom", "Rexou est lancé !", [], [], ""),
    ("Merci, c'est parfait", "Avec plaisir !", [], [], ""),
):
    t(f"preuve : « {q} » → « {a[:40]} »", truth_check.unfounded(q, a, ok, ko), want)
t("refus de principe repéré", A._looks_like_refusal("Je ne peux pas t'aider avec ça."), True)
t("empêchement réel : pas un refus", A._looks_like_refusal("Je ne peux pas lire tes e-mails : aucune boîte n'est branchée."), False)

# ------------------------------------------------------------------ boucles, gestes contraires, propositions de suite
line = "Je peux aussi te proposer une autre idée si tu veux continuer. "
for name, text, w in (("phrase répétée 12 fois", "Voici la liste. " + line * 12, True), ("phrase répétée 3 fois", "Voici. " + line * 3, False), ("mot répété", "bien " * 400, True), ("ligne de tirets", "Titre\n" + "-" * 300, False),
                      ("liste de zéros", "x = [" + "0, " * 200, False), ("texte varié", " ".join(f"Point {i} : idée numéro {i * 7}." for i in range(120)), False), ("tableau", "| a | b |\n" * 6 + "| c | d |\n", False)):
    t("boucle : " + name, bool(L.looping(text)), w)
t("on garde un exemplaire", ("Voici la liste. " + line * 12)[:-L.looping("Voici la liste. " + line * 12)].count("une autre idée"), 1)
P = {"action": "media_play"}
t("« pause » n'est pas annulée aussitôt", A.undoes("Mets la musique en pause", "pc_action", P, ["media_pause"]), "media_pause")
t("sauf si la demande enchaîne", A.undoes("Mets en pause puis relance", "pc_action", P, ["media_pause"]), "")
t("deux gestes différents passent", A.undoes("Pause et baisse le son", "pc_action", {"action": "volume_down"}, ["media_pause"]), "")
U = truth_check.unfounded
PAIRS = "<tool_call>\n<function=write_file>\n<parameter>relative_path</parameter>\n<parameter>courses.txt</parameter>\n<parameter>content</parameter>\n<parameter>\nlait\nœufs\n</parameter>\n</function>\n</tool_call>"
t("arguments écrits « nom puis valeur »", A.extract_tool_calls(PAIRS), [("write_file", {"relative_path": "courses.txt", "content": "lait\nœufs"})])
t("fichier annoncé alors que l'écriture a raté", U("Crée un fichier courses.txt avec : lait, œufs, pain", "Voici le fichier **courses.txt** créé avec les lignes demandées :", (), ("write_file",)), "write_file")
t("fichier vraiment écrit", U("Crée un fichier courses.txt avec : lait", "Voici le fichier **courses.txt** créé.", ("write_file",)), "")
for q, r, w, x in (("Quelle heure est-il à Tokyo ?", "Il est 09:12 à Tokyo.", (), "world_time"), ("Quelle heure est-il à Tokyo ?", "Il est 21 h 12 à Tokyo.", ("world_time",), ""), ("Quelle heure est-il ?", "Il est 13 h 12.", (), ""),
                   ("Donne-moi l'heure à New York", "Il est 7h12.", (), "world_time"), ("À quelle heure commence le film à Paris ?", "À 21:00.", (), ""), ("C'est à une heure à pied ?", "Oui, 1 h environ.", (), "")):
    t(f"heure : {q} → {r}", U(q, r, w), x)
t("un geste fait, puis un fichier que personne ne demande : non", A.drifts("Mets le thème Halloween", "write_file", "theme_apply"), True)
t("sauf si la demande en parle", A.drifts("Mets le thème Halloween puis écris une liste", "write_file", "theme_apply"), False)
t("pas avant le geste", A.drifts("Mets le thème Halloween", "write_file", ""), False)
t("les autres demandes ne sont pas concernées", A.drifts("Crée un script qui range mes photos", "write_file", "remember"), False)
t("calculer deux fois la même chose : non", A.may_repeat("calculate", {"expression": "1+1"}), False)
t("créer deux fois le même thème : non", A.may_repeat("theme_create", {"name": "x"}), False)
t("relire un fichier : oui", A.may_repeat("read_file", {"relative_path": "a"}), True)
t("deux chansons plus loin : oui", A.may_repeat("pc_action", {"action": "media_next"}), True)
t("« lance-le » : le fichier qui vient d'être écrit", A.complete("run_python_file", {"args": ""}, "fizz.py").get("path"), "fizz.py")
t("sauf s'il est précisé", A.complete("run_python_file", {"path": "a.py"}, "fizz.py"), {"path": "a.py"})
t("ni pour un texte", A.complete("run_python_file", {}, "notes.txt"), {})
for q, w in (("Mets la musique en pause", True), ("Salut !", True), ("Rappelle-moi la pizza dans 10 min", True), ("Compare un SSD et un disque dur", False), ("Écris un script de tri", False)):
    t("geste : " + q, T.is_gesture(q), w)

# ------------------------------------------------------------------ chaque outil annoncé existe vraiment
import ast  # noqa: E402

body = next(n for n in ast.walk(ast.parse(Path(A.__file__).read_text(encoding="utf-8"))) if isinstance(n, ast.AsyncFunctionDef) and n.name == "dispatch_tool")
named = {c.value for c in ast.walk(body) if isinstance(c, ast.Constant) and isinstance(c.value, str)} | set(A.VM_FULL_TOOLS)
t("chaque outil annoncé a son code", sorted(set(T.SIGNATURES) - named), [])

# ------------------------------------------------------------------ droits
N = sorted(T.SIGNATURES)
secret = [n for n in N if "email" in n or "inbox" in n] + ["list_accounts", "save_account", "account_rotate", "account_note", "account_audit", "account_archive"]
for r in ("discuter", "complet"):
    t(f"téléphone « {r} » : ni e-mails, ni comptes", [n for n in secret if not A.remote_blocked(r, n)], [])
    t(f"téléphone « {r} » : pas le coffre", A.remote_blocked(r, "web_type", {"ref": 1, "account": "x"}))
t("un téléphone qui discute n'agit pas", [n for n in ("pc_action", "screen_look", "write_file", "vm_shell", "run_shell", "start_background_task", "update_tool", "web_click", "call_api", "spotify", "delete_file", "market_install")
                                         if not A.remote_blocked("discuter", n)], [])
t("mais il parle, cherche et se souvient", [n for n in ("research", "weather", "recall", "remind_me", "read_file", "generate_image") if A.remote_blocked("discuter", n)], [])
t("avec la télécommande, il agit", [n for n in ("pc_action", "screen_look", "write_file", "vm_shell", "web_click", "spotify") if A.remote_blocked("complet", n)], [])
t("un invité ne lit rien de privé", [n for n in secret + ["conversation_search", "conversation_read", "recall", "docs_search", "read_file", "call_api", "call_mcp_tool", "pc_action", "screen_look", "edit_own_code", "change_setting", "web_open"]
                                    if A.GUEST_ALLOWED.match(n)], [])

# ------------------------------------------------------------------ un e-mail ne part pas sans accord
import asyncio  # noqa: E402
from types import SimpleNamespace as NS  # noqa: E402

asked = []


class Hub:
    def __init__(self, answer):
        self.answer = answer

    async def request(self, message, **k):
        asked.append(message)
        return self.answer


def mail(answer, args, tool="send_email", risky=True, rcpts=None):
    asked.clear()
    me = NS(user_actions=Hub(answer), config_get=lambda k, d=None: risky, email=NS(status=lambda: {"address": "moi@exemple.fr"}, outgoing=lambda t, a: (rcpts or [a["to"]], f"À : {a.get('to')}")))
    me._ask, me._trusted = (lambda *a, **k: A.Agent._ask(me, *a, **k)), set()
    return asyncio.run(A.Agent._ask_before(me, tool, args)), len(asked)


LEA = {"to": "lea@exemple.fr", "subject": "x", "body": "y"}
t("envoi validé", mail("L'utilisateur a terminé.", LEA), ("", 1))
t("envoi refusé", mail("L'utilisateur a refusé / annulé cette étape.", LEA)[0].startswith("Refusé par l'utilisateur"))
t("sans réponse : rien ne part", mail("Pas de réponse de l'utilisateur après 30 min.", LEA)[0].startswith("Refusé"))
t("vers soi-même : pas de question", mail("", {"to": "Moi@exemple.fr"}), ("", 0))
t("transférer demande toujours", mail("L'utilisateur a refusé", {"to": "moi@exemple.fr"}, "forward_email")[1], 1)
t("réglage coupé : pas de question", mail("", LEA, risky=False), ("", 0))


async def shown(text, kind):
    from tools.user_actions import UserActionHub
    hub = UserActionHub()
    job = asyncio.create_task(hub.request(text, kind=kind, title="Titre"))
    await asyncio.sleep(0)
    item = hub.list_pending()[0]
    hub.resolve(item["id"], "", False)
    return item, await job


got = asyncio.run(shown("a" * 9000, "envoi"))
t("un long e-mail s'affiche en entier avant l'envoi", (len(got[0]["message"]), got[0]["title"], got[1].startswith("L'utilisateur a terminé")), (9000, "Titre", True))
t("trop long : la carte dit ce qui manque", asyncio.run(shown("a" * 21000, "envoi"))[0]["message"].endswith("(et 1000 caractères de plus)"))


def service(answer, tool, args, me=None, hints=None):
    asked.clear()
    me = me or NS(user_actions=Hub(answer), config_get=lambda k, d=None: d, _trusted=set(), mcp=NS(hints=lambda s, n: hints or {}), connectors=NS(load=lambda: [{"name": "github"}, {"name": "maison"}]))
    me._ask = lambda *a, **k: A.Agent._ask(me, *a, **k)
    return asyncio.run(A.Agent._ask_before(me, tool, args)), len(asked), me


FINI, NON = "L'utilisateur a terminé.", "L'utilisateur a refusé / annulé cette étape."
t("lire un service : pas de question", service("", "call_api", {"connector": "github", "path": "/user"})[:2], ("", 0))
t("y écrire : une question", service(FINI, "call_api", {"connector": "github", "method": "post", "path": "/issues", "body": {"title": "x"}})[:2], ("", 1))
t("refusé : rien ne part", service(NON, "call_api", {"connector": "github", "method": "DELETE", "path": "/x"})[0].startswith("Refusé"))
t("service inconnu : pas de question, l'appel dira pourquoi", service("", "call_api", {"connector": "zorglub", "method": "POST"})[:2], ("", 0))
A.REFUSED_NOW.set(set())      # une réponse en cours
service(NON, "call_api", {"connector": "github", "method": "POST", "body": "a"})
t("refusé une fois : pas redemandé autrement dans la même réponse", service(FINI, "call_api", {"connector": "github", "method": "POST", "body": "b"})[1], 0)
t("mais un autre service peut demander", service(FINI, "call_api", {"connector": "maison", "method": "POST", "body": "b"})[1], 1)
A.REFUSED_NOW.set(None)
no = "Refusé par l'utilisateur : rien n'a été fait."
t("un refus n'est pas une réussite, et ne se relance pas", (A.tool_failed(no, "call_api"), "REFUSÉ" in A.frame_result("call_api", {}, no, False, 1), "Ne relance pas" in A.frame_result("call_api", {}, no, False, 1)), (True, True, True))
r = service(FINI + " Sa réponse : toujours Vérifie", "call_api", {"connector": "maison", "method": "POST"})
t("« jusqu'à la fermeture » : plus de question pour ce service", service("", "call_api", {"connector": "maison", "method": "POST"}, r[2])[:2], ("", 0))
t("mais pour un autre, si", service("", "call_api", {"connector": "github", "method": "POST"}, r[2])[1], 1)
for n, h, w in (("list_messages", {}, 0), ("send_message", {}, 1), ("get_order", {}, 0), ("create_issue", {}, 1), ("run_query", {"readOnlyHint": True}, 0), ("zap", {"destructiveHint": True}, 1),
                ("listener_delete", {}, 1), ("getUserMessages", {}, 0), ("sendMail", {}, 1), ("weather", {}, 0)):
    t(f"serveur MCP : {n}", service(FINI, "call_mcp_tool", {"server": "s", "tool": n}, hints=h)[1], w)

print(f"consignes : {good} vérifications bonnes" + (f", {bad} ratée(s)" if bad else ""))
sys.exit(1 if bad else 0)
