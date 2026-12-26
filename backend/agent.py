"""
Boucle de l'agent. Approche ReAct simple :
le modèle répond soit par du texte final, soit par un appel d'outil au format :

<tool_call>
{"tool": "web_search", "args": {"query": "..."}}
</tool_call>

Pour les tâches longues / multi-étapes ("cherche X jusqu'à ce que tu trouves Y, puis fais Z"),
l'agent délègue à AutonomousRunner via l'outil start_background_task, qui continue à travailler
en arrière-plan et envoie des mises à jour de progression régulières sur le même flux.
"""
import asyncio
import contextvars
import json
import os
from pathlib import Path
import re
import time

import tool_docs
import truth_check
from llm_client import unloop

# Niveaux de réflexion choisis dans la barre de saisie. « think » est passé à Ollama (True/False, ou
# low/medium/high pour les modèles qui le comprennent comme gpt-oss ; les autres le prennent pour True).
THINK_LEVELS = {
    "fast": {"think": True, "limit": 3000, "hint": "\n\nRÉFLEXION RAPIDE : réfléchis brièvement (3 à 5 lignes : le vrai besoin, la réponse, "
                                    "un contrôle), puis réponds."},
    "basic": {"think": True, "limit": 9000, "hint": "\n\nRÉFLEXION : avant de répondre, identifie le vrai besoin, ce que tu sais vraiment "
                                     "et ce qu'il faut vérifier (outil), puis la meilleure forme de réponse."},
    "long": {"think": True, "limit": 40000, "hint": "\n\nRÉFLEXION LONGUE : prends le temps de réfléchir en profondeur avant de répondre :\n"
                                    "- reformule le besoin réel et les contraintes (y compris implicites) ;\n"
                                    "- envisage au moins deux approches, compare-les et choisis la meilleure en le justifiant ;\n"
                                    "- cherche les pièges, cas limites et contre-exemples ; vérifie chaque calcul et chaque "
                                    "affirmation (outil si besoin) ;\n"
                                    "- fais l'avocat du diable contre ta propre conclusion avant de la garder ;\n"
                                    "- puis donne la réponse la plus juste possible, la conclusion en premier."},
}

# ---------------------------------------------------------------- lecture des appels d'outils
# Les modèles locaux écrivent leurs appels de mille façons : format maison {"tool","args"}, format Qwen/Hermes
# {"name","arguments"}, format OpenAI {"function":{"name","arguments":"<json en texte>"}}, JSON entouré de ```,
# guillemets simples, True/False de Python, virgules en trop, balise fermante oubliée… On accepte tout ça.

def _json_object_spans(text: str, start: int = 0):
    """Objets JSON de premier niveau ({…} équilibrés, en tenant compte des chaînes) à partir de start."""
    i = text.find("{", start)
    while i != -1:
        depth, in_str, esc, quote = 0, False, False, ""
        for j in range(i, len(text)):
            c = text[j]
            if in_str:
                if esc:
                    esc = False
                elif c == "\\":
                    esc = True
                elif c == quote:
                    in_str = False
            elif c in "\"'":
                in_str, quote = True, c
            elif c == "{":
                depth += 1
            elif c == "}":
                depth -= 1
                if depth == 0:
                    yield i, j + 1
                    i = text.find("{", j + 1)
                    break
        else:
            return


def _loads_lenient(raw: str):
    try:
        return json.loads(raw, strict=False)
    except Exception:
        pass
    fixed = re.sub(r",\s*([}\]])", r"\1", raw)                       # virgules en trop
    fixed = re.sub(r"\bTrue\b", "true", re.sub(r"\bFalse\b", "false", re.sub(r"\bNone\b", "null", fixed)))
    try:
        return json.loads(fixed, strict=False)
    except Exception:
        pass
    try:                                                               # dictionnaire Python (guillemets simples)
        import ast
        v = ast.literal_eval(raw)
        return v if isinstance(v, dict) else None
    except Exception:
        return None


def _normalize_call(obj):
    if not isinstance(obj, dict):
        return None
    if isinstance(obj.get("function"), dict):                          # format OpenAI
        obj = {"name": obj["function"].get("name"), "arguments": obj["function"].get("arguments")}
    name = obj.get("tool") or obj.get("name") or obj.get("tool_name") or obj.get("function")
    if not isinstance(name, str) or not re.fullmatch(r"[a-zA-Z_][\w.-]{0,60}", name.strip()):
        return None
    args = None
    for k in ("args", "arguments", "parameters", "params", "input", "kwargs"):
        if k in obj:
            args = obj[k]
            break
    if isinstance(args, str):                                          # arguments donnés comme texte JSON
        args = _loads_lenient(args) if args.strip().startswith("{") else {"input": args}
    if args is None:                                                   # arguments à plat : {"tool": "x", "query": "…"}
        args = {k: v for k, v in obj.items() if k not in ("tool", "name", "tool_name", "function", "id", "type")}
    return name.strip(), args if isinstance(args, dict) else {}


# Format natif de Qwen : <function=nom><parameter=cle>valeur</parameter></function>. La valeur est du texte brut, sans échappement.
_FN = re.compile(r"<function=([a-zA-Z_][\w.-]{0,60})>(.*?)(?:</function>|\Z)", re.S)
_PARAM = re.compile(r"<parameter=([\w.-]+)>[ \t]*\n?(.*?)(?:\n?[ \t]*</parameter>|(?=<parameter=)|\Z)", re.S)
_PAIR = re.compile(r"<parameter>\s*([\w.-]{1,40})\s*</parameter>\s*<parameter>[ \t]*\n?(.*?)(?:\n?[ \t]*</parameter>|\Z)", re.S)      # variante de petits modèles : le nom, puis la valeur
_RAW = re.compile(r"\s*(?:</tool_call>\s*)?(?:<content>[ \t]*\n?(.*?)(?:\n?</content>|\Z)|```[\w+-]*[ \t]*\n(.*?)(?:\n```|\Z))", re.S)
# Où va le texte brut écrit entre <content> et </content>
RAW_ARG = {"run_python": "code", "run_code": "code", "create_tool": "python_code", "update_tool": "python_code", "modify_own_code": "new_content",
           "send_email": "body", "reply_email": "body", "draft_email": "body", "run_shell": "command", "vm_shell": "command", "vm_run": "command",
           "edit_file": "new_text", "create_skill": "instructions", "update_skill": "instructions", "make_video": "script"}


def _typed(v: str):
    """Valeur d'un <parameter> : nombre, vrai/faux, liste ou objet si c'en est un, sinon le texte tel quel."""
    t = v.strip()
    if re.fullmatch(r"-?\d+(\.\d+)?|true|false|null|True|False|None", t) or (t[:1] in "[{" and t[-1:] in "]}"):
        try:
            return json.loads(t)
        except ValueError:
            return {"True": True, "False": False, "None": None}.get(t, v)
    return v


def _params(body: str) -> dict:
    return {k: _typed(v) for k, v in (_PARAM.findall(body) or _PAIR.findall(body))}


def _known(name: str) -> bool:
    return name in tool_docs.SIGNATURES or name == "tool_help"


def _bare_call(text: str):
    """Certains modèles oublient la balise : la réponse entière est l'appel, seul ou dans un bloc de code."""
    t = re.sub(r"^```[a-z]*\s*|\s*```$", "", text.strip())
    if t.startswith("<function="):
        m = _FN.match(t)
        return (m[1], _params(m[2])) if m and _known(m[1]) else None
    if not (t.startswith("{") and t.endswith("}")) or not re.search(r'"(tool|name|function)"\s*:', t[:400]):
        return None
    c = _normalize_call(_loads_lenient(t))
    return c if c and _known(c[0]) else None


def extract_tool_calls(response: str, limit: int = 4) -> list:
    """Tous les appels d'outils de la réponse (4 au plus), dans l'ordre."""
    text = response or ""
    out = []
    pos = text.find(TOOL_TAG)
    if pos == -1:
        c = _bare_call(text)
        return [c] if c else []
    while pos != -1 and len(out) < limit:
        nxt = text.find(TOOL_TAG, pos + len(TOOL_TAG))
        chunk_end = nxt if nxt != -1 else len(text)
        fn = _FN.search(text, pos)
        brace = text.find("{", pos)
        if fn and fn.start() < chunk_end and (brace == -1 or fn.start() < brace):
            out.append((fn[1], _params(fn[2])))
            pos = text.find(TOOL_TAG, fn.end())
            continue
        found, end = None, pos
        for a, b in _json_object_spans(text[:chunk_end], pos):
            found = _normalize_call(_loads_lenient(text[a:b]))
            if found:
                end = b
                break
        if found:
            raw = _RAW.match(text, end)      # texte long écrit tel quel après l'appel : il peut contenir n'importe quoi, même une balise
            if raw:
                key = RAW_ARG.get(found[0], "content")
                if not str(found[1].get(key) or "").strip() or len(str(found[1][key])) < 40:
                    found[1][key] = raw[1] if raw[1] is not None else raw[2]
                nxt = text.find(TOOL_TAG, raw.end())
            out.append(found)
        pos = nxt
    return out


# Noms d'arguments que les modèles inventent souvent → nom attendu (essayé seulement si l'appel échoue)
ARG_ALIASES = {"q": "query", "search": "query", "question": "query", "prompt": "query", "keywords": "query",
               "file": "path", "filename": "path", "file_path": "path", "filepath": "path", "relative": "path",
               "text": "content", "data": "content", "body": "content", "contents": "content",
               "cmd": "command", "shell": "command", "script": "code", "source": "code", "lang": "language",
               "link": "url", "uri": "url", "href": "url", "n": "max_results", "limit": "max_results", "count": "max_results",
               "key": "keys", "goal": "task", "objective": "task", "message": "text", "expr": "expression",
               "city": "place", "location": "place", "from": "from_unit", "to": "to_unit"}


def _unknown_tool(name: str) -> str:
    import difflib
    close = difflib.get_close_matches(str(name), sorted(tool_docs.SIGNATURES), n=3, cutoff=0.5)
    hint = ("Tu voulais peut-être : " + ", ".join(tool_docs.signature(c) for c in close)) if close else \
        "Demande la notice d'une famille d'outils avec tool_help(\"famille\")."
    return f"Outil inconnu : {name}. {hint}"


VM_INTENT = re.compile(r"(\b(sur|dans|avec|depuis|via) (la|ta|ma|une|le) (vm|machine virtuelle|bureau virtuel|sandbox)\b|"
                       r"\bvm\b|\bmachine virtuelle\b|\bbureau virtuel\b)", re.I)

VM_GUIDE = """DEMANDE À FAIRE DANS TA MACHINE VIRTUELLE (bureau Linux Debian/XFCE isolé, tu y es root, l'utilisateur peut
te regarder en direct dans l'onglet Machine virtuelle). État actuel : {state}.
Méthode (agis tout de suite, sans demander la permission — la VM est faite pour ça) :
1. Commandes, installations, fichiers → vm_shell / vm_install / vm_write / vm_read (rapide, sortie et code de retour).
2. S'il faut que l'utilisateur VOIE quelque chose (application, site, jeu, programme qui tourne) → vm_open_app,
   web_open(url) pour un site, vm_code pour du code, ou vm_run(..., visible=true) pour un terminal visible.
3. Interface graphique : vm_look pour voir l'écran, puis vm_click / vm_type / vm_key / vm_scroll, et revérifie avec
   vm_look après chaque action importante (les coordonnées viennent de la dernière capture).
4. Site web dans la VM : web_open puis web_snapshot / web_click / web_type (éléments numérotés, plus fiable que les clics).
5. Un fichier de ton workspace à passer dans la VM → vm_upload ; un résultat à rapatrier → vm_download.
6. Si un outil vm_ échoue : lis l'erreur, vm_info pour diagnostiquer, puis corrige (paquet manquant → vm_install).
6b. PROJET DE CODE : range chaque programme dans son dossier workspace/vm_shared/<nom-du-projet>/ (= /root/vm_shared/<nom>
   dans la VM) ; installe ses dépendances DANS la VM, lance-le et ses tests DANS la VM (vm_run), corrige jusqu'à ce que
   tout passe. L'utilisateur le retrouve dans Machine virtuelle → Projets, et le récupère en .zip d'un clic.
7. PHOTOS D'AVANCEMENT : quand tu construis ou testes un programme dans la VM, envoie une photo à chaque étape
   visible importante avec vm_snapshot(caption=…) : appli lancée, premier écran, test réussi, bug trouvé, résultat
   final. Légende courte et concrète (« Les tests passent : 12/12 »). Pas plus d'une photo par étape.
8. Termine par une PREUVE (sortie de commande, photo, ce que montre vm_look) et rappelle qu'il peut regarder en direct."""

# Outils qui passent par internet (coupés en mode hors connexion)
NET_TOOLS = {"research", "web_search", "fetch_url", "read_url", "browser_agent", "price_check", "currency", "weather",
             "wikipedia", "download_file", "github_search", "install_plugin", "http_request"}
OFFLINE_NOTE = ("MODE HORS CONNEXION (choisi par l'utilisateur) : pas d'internet. N'appelle aucun outil web ; travaille avec "
                "tes connaissances, ta mémoire, ses fichiers et les outils locaux (calculate, run_python, fichiers, VM). "
                "Signale en une phrase quand une info mériterait une vérification en ligne.")

WEB_INTENT = re.compile(r"(\bva (sur|voir)\b|\bouvre (le site|la page|https?://)|\bsur le site\b|\bnavigue|\bnavigateur\b|\bbrowser\b|"
                        r"\bconnecte[- ]toi\b|\binscri(s|ption)|\bcr[ée]e?r? (un|mon|le) compte\b|\bremplis? (le|ce) formulaire|"
                        r"\bclique\b|\bt[ée]l[ée]charge (depuis|sur)\b|https?://\S+|\b[a-z0-9-]+\.(com|fr|io|ai|org|net|dev|app)\b)", re.I)

WEB_GUIDE = """DEMANDE SUR UN SITE WEB. Choisis le bon outil (et agis tout de suite) :
- Juste une INFORMATION (actualité, doc, comparatif) → research(...) : plus rapide et sourcé.
- Une TÂCHE en plusieurs étapes sur un vrai site sans compte (chercher, filtrer, parcourir, comparer, extraire)
  → browser_agent(task="but précis + ce qu'il faut rapporter") : navigateur IA autonome, suivi en direct.
- Tout ce qui demande un COMPTE (se connecter, s'inscrire, créer une clé, poster, réserver) ou que l'utilisateur doit
  VOIR → navigateur de ta VM : web_open(url), puis web_snapshot (éléments numérotés) → web_click / web_type.
  Mots de passe : web_type(ref, account="<id du coffre>", field="password") — tu ne vois jamais le secret.
  Clé d'API affichée à l'écran → web_save_api_key(provider) (elle est enregistrée chiffrée, sans que tu la voies).
- CAPTCHA, code reçu par e-mail/SMS, vérification d'identité, paiement → ask_user : c'est l'utilisateur qui le fait,
  pendant qu'il te regarde dans le panneau « Bureau de l'IA ». Puis web_snapshot et continue.
- Après chaque action importante : web_snapshot pour vérifier ; termine par une preuve (ce que montre la page)."""

PERSONALITIES = {
    "equilibre": "",
    "concis": "STYLE : très concis. Va droit au but, phrases courtes, pas de détails non demandés, pas de conclusion inutile.",
    "detaille": "STYLE : détaillé et complet : explique le pourquoi, donne des exemples concrets, couvre les cas importants.",
    "pedagogue": "STYLE : pédagogue : explique pas à pas, définis chaque terme technique, utilise des analogies, "
                 "termine par une question ou un mini-exercice pour vérifier la compréhension.",
    "expert": "STYLE : d'expert à expert : vocabulaire technique précis, pas de vulgarisation, va au fond des détails techniques.",
    "creatif": "STYLE : créatif : propose des idées originales et inattendues, plusieurs pistes, ton vivant et imagé.",
    "amical": "STYLE : chaleureux et décontracté, tutoiement, une pointe d'humour, comme un ami compétent.",
    "direct": "STYLE : franc et direct : donne un avis tranché, dis clairement ce qui ne va pas, aucune formule de politesse inutile.",
}

PLAN_FIRST_PROMPT = """

MODE PLAN (demandé par l'utilisateur) : n'appelle AUCUN outil et ne fais encore rien. Réponds uniquement avec
un plan clair pour sa demande :
## Objectif — une phrase.
## Étapes — liste numérotée ; pour chaque étape : ce que tu feras, l'outil ou la méthode, ce qui sera produit.
## Points à valider — les choix ou informations qui manquent (s'il y en a), sous forme de questions courtes.
## Durée estimée — ordre de grandeur.
Termine par : « Je lance ce plan ? » L'utilisateur validera (ou corrigera) avant que tu agisses."""

# Outils « accès total » de la VM : nom de l'outil -> méthode de VMControl
VM_FULL_TOOLS = {
    "vm_shell": "shell", "vm_install": "install", "vm_read": "read_file", "vm_write": "write_file",
    "vm_info": "info", "vm_windows": "windows", "vm_focus": "focus", "vm_close_window": "close_window",
    "vm_scroll": "scroll", "vm_double_click": "double_click", "vm_drag": "drag", "vm_clipboard": "clipboard",
    "vm_reset": "reset", "vm_upload": None, "vm_download": None,
}

def os_name() -> str:
    """« Windows 11 » et non « Windows 10 » : platform.release() renvoie 10 sur Windows 11 (numéro de build ≥ 22000)."""
    import platform
    sysn = platform.system()
    if sysn == "Windows":
        try:
            build = int(platform.version().split(".")[-1])
            return "Windows 11" if build >= 22000 else "Windows 10"
        except Exception:
            return "Windows"
    return f"{sysn} {platform.release()}".strip()


MAX_STEPS = 30  # assez pour un vrai cycle écrire → tester → corriger

# Les trois modes de réponse (sélecteur sous la zone de message, ou modèle « agent-ia-<mode> » de l'API)
MODES = {
    "rapide": {"think": False, "max_steps": 12, "critique": False, "options": {"num_predict": 4096},
               "prompt": "MODE RAPIDE : va droit au but. Réponses courtes, le minimum d'outils. Si une recherche "
                         "est indispensable : un seul research(..., depth=\"rapide\")."},
    "auto":   {"think": None, "max_steps": 30, "critique": False, "options": None,
               "prompt": "MODE AUTO : adapte ton effort à la difficulté — direct pour une question simple, "
                         "méthodique (recherche, tests) pour une question complexe."},
    "ultra":  {"think": True, "max_steps": 60, "critique": True, "options": None,
               "prompt": "MODE ULTRA : précision maximale, prends le temps qu'il faut. Vérifie les faits avec "
                         "research(depth=\"ultra\") en croisant plusieurs sources, teste réellement tout code avant "
                         "de le donner, envisage plusieurs pistes et garde la meilleure, relis ta réponse."},
}

# Mots qui demandent un vrai raisonnement ; et mots courants, qui n'en demandent un que si la question est longue ou en cumule plusieurs.
# « Compare un SSD et un disque dur » n'a pas besoin de trois minutes de réflexion avant le premier mot.
REASONING_STRONG = re.compile(r"\b(demontre\w*|preuve|prouve\w*|resous|resoudre|optimise\w*|algorithme\w*|architecture|strategie\w*|debug\w*|equations?|probabilites?|enigme|logique|raisonne\w*|"
                              r"etape par etape|reflechis|complexite|theoreme|integrale|derivee|demonstration|solve|prove|proof|step by step|reason)\b")
REASONING_SOFT = re.compile(r"\b(pourquoi|explique\w*|analyse\w*|compare\w*|plan|calcule\w*|bug|erreur|concois|problemes?|refactor\w*|securite|meilleure?s?|choisir|avantages?|inconvenients?|why|explain|compare|best)\b")


def needs_reasoning(message: str) -> bool:
    """Mode auto : faut-il laisser le modèle réfléchir avant de répondre ? (heuristique instantanée)"""
    low = tool_docs.plain(message)
    if len(message) > 700 or REASONING_STRONG.search(low) or message.count("?") >= 3:
        return True
    soft = len(set(REASONING_SOFT.findall(low)))
    return soft >= 2 or (soft == 1 and len(message) > 180) or ("```" in message and bool(soft or "corrige" in low or "plante" in low))


MAX_TOOL_RESULT_CHARS = 6000  # au-delà, on tronque pour ne pas saturer la fenêtre de contexte




def tool_say(tool: str, args) -> str:
    """« Recherche : habitants de Lyon » : ce que l'interface affiche pendant que l'IA travaille."""
    try:
        from tools.safety import say
        return say(tool, args)
    except Exception:      # un libellé ne doit jamais empêcher un outil de tourner
        return tool.replace("_", " ")


RAW_LOG = os.environ.get("NOCTYS_BRUT", "")      # essais : tout ce que le modèle écrit, mot pour mot, dans ce fichier
TOOL_TAG = "<tool_call"
_STARTS_CALL = re.compile(r"\s*(<tool_call|<function=|(```\w*\s*)?\{\s*\"(tool|name|function)\")")


def safe_stream_cut(buffer: str) -> int:
    """Jusqu'où le texte peut être affiché sans risquer de montrer un appel d'outil brut."""
    idx = buffer.find(TOOL_TAG)
    if idx != -1:
        return idx
    for k in range(min(len(TOOL_TAG) - 1, len(buffer)), 0, -1):
        if TOOL_TAG.startswith(buffer[-k:]):
            return len(buffer) - k
    return len(buffer)


def clip(text) -> str:
    """Coupe un résultat trop long en gardant le DÉBUT et la FIN (là où sont souvent l'erreur ou le total)."""
    text = str(text)
    if len(text) <= MAX_TOOL_RESULT_CHARS:
        return text
    head = int(MAX_TOOL_RESULT_CHARS * 0.72)
    tail = MAX_TOOL_RESULT_CHARS - head
    cut = len(text) - head - tail
    return (text[:head] + f"\n\n[… {cut} caractères coupés au milieu ; si tu as besoin de cette partie, relis-la "
            f"précisément (read_file avec start/end, ou un autre filtre) …]\n\n" + text[-tail:])


_FAIL_RE = re.compile(r"^\s*(erreur|error|échec|echec|outil inconnu|arguments invalides|impossible|traceback|exception|"
                      r"permission denied|introuvable|not found|timeout|temps dépassé|vm non configurée|non configuré|"
                      r"refusé par l'utilisateur|l'utilisateur a refusé|module coupé|mode invité|depuis le téléphone|coffre verrouillé|composant manquant|aucun résultat|aucune page|rien trouvé)", re.I)


# Un refus dit autrement (« Boîte e-mail non configurée : … », « Fiche introuvable », code de sortie 1) : sans ça, l'IA lisait « OK » et annonçait un succès.
# Le mot doit venir avant les deux-points ou les guillemets : après, c'est peut-être le texte de l'utilisateur (« Rappel noté : objet introuvable »).
_FAIL_SOFT = re.compile(r"^\[exit code (?!0\])|^[^\n:«\"(]{0,110}\b(?:introuvable|inconnue?|invalide|impossible|indisponibles?|refusée?|obligatoire|non (?:configurée?s?|modifiable|disponible|trouvée?|connectée?)|"
                        r"pas (?:encore )?(?:configurée?|connectée?|disponible|installée?|trouvée?|démarrée?)|ne (?:démarre|répond) pas)\b|^[\w.]+ : valeur invalide|^(?:Donne|Indique|Précise) |^Plan vide|^Aucun thème installé", re.I)
# Contenu lu : seuls les vrais messages d'erreur comptent, ces mots peuvent se trouver dans un fichier ou une page
_READS = re.compile(r"^(read_|list_|search_|recall|conversation_|docs_|research|web_s|fetch_page|wikipedia|browser_agent|system_|docker_diagnose|vm_look|vm_read|vm_status|get_settings|market_search|tool_help|screen_look|pc_windows)")
_NOT_SET = re.compile(r"^[^\n:«\"(]{0,60}\b(?:non configurée?s?|introuvable)\b", re.I)


def tool_failed(result, tool: str = "") -> bool:
    text = str(result or "")
    return bool(_FAIL_RE.match(text[:200]) or (_NOT_SET if _READS.match(tool) else _FAIL_SOFT).match(text[:200]))


# Outils qui agissent d'un coup : une fois faits, la demande est souvent remplie. Les petits modèles, eux, continuaient (« pause », puis « lecture »).
ACTS = {"pc_action", "remind_me", "remember", "set_user_profile", "avatar_animate", "avatar_expression", "set_emotion", "theme_apply", "voice_set", "spotify", "cancel_reminder", "companion_setting", "change_setting"}
INVERSE = {"media_pause": {"media_play", "media_play_pause"}, "media_play": {"media_pause", "media_play_pause"}, "media_play_pause": {"media_play_pause", "media_play", "media_pause"}, "volume_mute": {"volume_mute"},
           "volume_up": {"volume_down"}, "volume_down": {"volume_up"}, "media_next": {"media_prev"}, "media_prev": {"media_next"}, "window_minimize": {"window_restore", "window_maximize"},
           "window_maximize": {"window_restore", "window_minimize"}, "tab_close": {"tab_reopen"}, "tab_new": {"tab_close"}, "show_desktop": {"show_desktop"}}


# Refaire exactement le même appel peut avoir un sens (relire un fichier modifié, regarder l'écran, deux chansons plus loin). Pour tout le reste
# (calcul, météo, thème créé, rappel…), c'est un petit modèle qui tourne en rond : on lui rend le résultat déjà obtenu.
_MAY_REPEAT = re.compile(r"^(read_|list_|search_|vm_|web_(?!search)|system_|run_|check_|process_|stop_|start_|browser|pc_windows|screen_look|docker|undo|get_|git_|ask_user|update_plan|spotify)")
_STEPS = {"media_next", "media_prev", "volume_up", "volume_down", "tab_next", "tab_prev", "tab_new", "tab_close"}


def may_repeat(tool: str, args: dict) -> bool:
    return bool(_MAY_REPEAT.match(tool)) or (tool == "pc_action" and str((args or {}).get("action")) in _STEPS)


_MAKES = re.compile(r"^(write_|edit_|create_|make_|run_|theme_create|generate_|vm_|start_)")
_WANTS_MORE = re.compile(r"\b(?:fichiers?|dossiers?|scripts?|code|pages?|sites?|listes?|notes?|documents?|ecris|cree|genere|programme|puis|ensuite|\w+\.[a-z]{2,4})\b")


def drifts(message: str, tool: str, done: str) -> bool:
    """« Mets le thème Halloween » : le thème est mis, et un petit modèle continue en écrivant dix fichiers que personne n'a demandés."""
    return bool(done and _MAKES.match(tool) and tool_docs.is_gesture(message) and not _WANTS_MORE.search(tool_docs.plain(message)))


def complete(tool: str, args: dict, last_file: str) -> dict:
    """« Lance-le » sans dire quoi, juste après avoir écrit un fichier : c'est celui-là."""
    key = {"run_python_file": "path", "lint_python": "path", "read_file": "relative_path", "edit_file": "relative_path"}.get(tool)
    if not key or not last_file or any(args.get(k) for k in ("path", "relative_path", "file", "filename", "script", "name")) or (key == "path" and not last_file.endswith(".py")):
        return args
    return {**args, key: last_file}


_READS_OUT = re.compile(r"^(?i:get|list|read|search|find|fetch|query|describe|show|count|check|view|lookup|browse|ping|info|status)(?![a-z])")      # get_x et getX, pas « getaway »
_ACTS_OUT = re.compile(r"send|post|publish|repl(y|ies)|forward|share|invite|tweet|message|delete|remove|destroy|drop|purge|pay|purchase|buy|order|transfer|checkout|merge|push|deploy|"
                       r"execute|run|write|update|create|edit|move|cancel|envoy|publi|supprim|modif", re.I)


def acts_outside(name: str, hints: dict) -> bool:
    """Cet outil d'un serveur MCP change-t-il quelque chose (envoyer, publier, supprimer…) ? Ce que le serveur déclare d'abord, sinon son nom."""
    if hints.get("readOnlyHint") is True:
        return False
    if hints.get("destructiveHint") is True:
        return True
    return not _READS_OUT.match(name) and bool(_ACTS_OUT.search(name))


def undoes(message: str, tool: str, args: dict, before: list[str]) -> str:
    """L'action qui vient d'être faite pour cette demande et que cet appel annulerait ; "" sinon, ou si la demande enchaîne plusieurs gestes."""
    if tool != "pc_action" or re.search(r"\b(puis|ensuite|apres|deux fois)\b", tool_docs.plain(message)):
        return ""
    return next((a for a in before if str((args or {}).get("action")) in INVERSE.get(a, ())), "")


_REFUSED = re.compile(r"^(Refusé par l'utilisateur|L'utilisateur a refusé)")
REFUSED_NOW = contextvars.ContextVar("noctys_refused", default=None)      # ce que l'utilisateur a refusé pendant la réponse en cours


def frame_result(tool: str, args: dict, result, ok: bool, secs: float, n: int = 0) -> str:
    """Résultat d'outil présenté au modèle de façon nette : quel outil, réussi ou non, en combien de temps, puis
    le contenu ; en cas d'échec, une consigne claire pour rebondir au lieu de répéter."""
    brief = ", ".join(f"{k}={json.dumps(v, ensure_ascii=False, default=str)[:60]}" for k, v in list(args.items())[:3])
    no = not ok and bool(_REFUSED.match(str(result)))
    head = f"[RÉSULTAT{' ' + str(n) if n else ''}] {tool}({brief}) → {'OK' if ok else 'REFUSÉ' if no else 'ÉCHEC'} en {secs:.1f} s"
    body = clip(result) if str(result).strip() else "(aucune sortie)"
    tail = ("\n→ Si c'est tout ce qu'il demandait, réponds maintenant en une phrase, sans autre appel." if ok and tool in ACTS else "" if ok
            else "\n→ Dis-lui simplement que ce n'est pas fait, et demande ce qu'il préfère. Ne relance pas cet appel." if no
            else "\n→ Analyse pourquoi ça a échoué (message ci-dessus), puis corrige les arguments ou change d'outil. Ne relance pas le même appel à l'identique.")
    return f"{head}\n{body}{tail}"

# Seuil (en caractères) avant de décider si une réponse qui commence à arriver est un texte final
# (à streamer en direct) ou un appel d'outil (à garder invisible le temps de l'assembler). Le prompt
# système impose que les appels d'outils commencent immédiatement par "<tool_call", donc ce seuil
# laisse une marge raisonnable avant de trancher.
STREAM_DECISION_THRESHOLD = 40

CRITIQUE_PROMPT = """Tu relis le brouillon de réponse ci-dessous avant qu'il parte chez l'utilisateur.

Question de l'utilisateur :
{question}

Brouillon :
{draft}

Vérifie point par point :
1. Répond-il EXACTEMENT à la question (le vrai besoin), sans hors-sujet ni oubli important ?
2. Exactitude : faits, chiffres, calculs, noms, commandes, code — corrige ce qui est faux ; retire ce qui est
   inventé ou invérifiable (ou signale clairement l'incertitude).
3. La réponse principale est-elle dans les premières lignes ? Sinon, réorganise.
4. Clarté : phrases simples, structure (titres, listes, tableau) seulement si elle aide ; supprime le remplissage
   et les répétitions.
5. Code : complet, cohérent, langage indiqué sur chaque bloc ; commandes Windows en PowerShell.
6. Français correct et naturel ; garde le ton et le format markdown (encadrés, tableaux, graphiques), et garde telle quelle
   la dernière ligne <suivi>…</suivi> si elle existe.
Si le brouillon est déjà excellent, renvoie-le tel quel. Réponds UNIQUEMENT avec la version finale à envoyer —
aucun commentaire sur tes corrections, aucun préambule."""

# Relecture automatique (réglage chat.self_check) : « auto » = seulement pour les demandes complexes
SELF_CHECK_MIN_CHARS = 500


_REFUSAL_RE = re.compile(r"^\W*(je ne peux pas|je ne suis pas en mesure|désolé,? (?:mais )?je ne|je refuse|en tant qu'(?:ia|assistant)|"
                         r"i can(?:no|')t (?:help|assist|provide|do)|i'm sorry,? but|i am sorry,? but|i won't)", re.I)


_TECHNICAL = re.compile(r"aucune? (?:boîte|compte|fenêtre|fichier)|pas (?:encore )?(?:branché|connecté|configuré|relié|installé|trouvé)|hors connexion|hors ligne|introuvable|échoué|n'existe pas", re.I)


def _looks_like_refusal(text: str) -> bool:
    """Un refus de principe, pas « je ne peux pas : aucune boîte e-mail n'est branchée »."""
    t = (text or "").strip()
    return bool(t) and len(t) < 900 and bool(_REFUSAL_RE.search(t[:200])) and not _TECHNICAL.search(t)


class Agent:
    def __init__(self, llm_client, file_tools, web_tools, shell_tools, plugin_loader,
                 self_edit_tools=None, autonomous_runner=None, tool_creator=None,
                 vision_tools=None, memory_store=None, auto_recall_memory=True,
                 doc_index=None, vm_control=None, email_tools=None, routines=None, processes=None,
                 connectors=None, mcp=None, skills=None, research=None, rules=None, vault=None,
                 browser=None, user_actions=None, settings_api=None):
        self.llm = llm_client
        self.file_tools = file_tools
        self.web_tools = web_tools
        self.shell_tools = shell_tools
        self.plugins = plugin_loader
        self.self_edit = self_edit_tools
        self.config_get = None   # lecture d'un réglage (branchée par main.py)
        self._last_actions: dict[str, list[str]] = {}   # conversation → ce que l'IA vient d'y faire : les messages gardés ne contiennent que ses phrases
        self.lessons = None       # leçons apprises (branchées par main.py)
        self.project_context = None  # consignes du projet de la conversation en cours (branché par main.py)
        self.auto_model = None   # choix automatique du modèle par demande (branché par main.py)
        self.mode_model = None   # modèle adapté au mode Rapide / Auto / Ultra (branché par main.py)
        self.browser_agent = None   # navigateur IA browser-use (branché par main.py)
        self.autonomous_runner = autonomous_runner  # branché après coup (dépendance circulaire)
        self.tool_creator = tool_creator
        self.vision = vision_tools
        self.memory = memory_store
        self.auto_recall_memory = auto_recall_memory
        self.doc_index = doc_index
        self.vm = vm_control
        self.email = email_tools
        self.assistants = None   # domaines et leurs modèles (branché par main.py)
        self.routines = routines
        self.processes = processes
        self.connectors = connectors
        self.mcp = mcp
        self.skills = skills
        self.research_engine = research
        self.rules = rules
        self.vault = vault
        self.browser = browser
        self.user_actions = user_actions
        self._trusted: set[tuple[str, str]] = set()      # services pour lesquels l'utilisateur a répondu « jusqu'à la fermeture »
        self.settings_api = settings_api   # objet avec change(key, value, reason), overview(), allowed(), default_mode()
        self.docker_doctor = None          # diagnostic et réparation de Docker, branché par main.py
        self.themes = None                 # thèmes personnalisés de l'interface, branché par main.py

    def _conversation(self) -> str:
        try:
            from conversations import HERE
            return HERE.get() or getattr(getattr(self, "conversations", None), "current_id", "") or ""
        except Exception:
            return ""

    def _note_action(self, tool: str, args: dict, result, ok: bool):
        if tool in ("tool_help", "update_plan", "remember", "recall", "set_emotion", "avatar_expression"):
            return
        brief = ", ".join(f"{k}={str(v)[:70]!r}" for k, v in list((args or {}).items())[:3] if k not in ("content", "code", "python_code", "new_text", "old_text", "password"))
        line = f"- {tool}({brief}) → " + ("OK" if ok else "ÉCHEC : " + re.sub(r"\s+", " ", str(result))[:120])
        items = self._last_actions.setdefault(self._conversation(), [])
        items.append(line)
        del items[:-12]
        while len(self._last_actions) > 40:
            self._last_actions.pop(next(iter(self._last_actions)))

    def last_change_id(self):
        h = getattr(self.file_tools, "history", None)
        return h.last_change_id if h else None

    async def emit_file_diff(self, change_before, on_event):
        """Si l'outil a modifié un fichier, envoie le diff à l'interface (avec de quoi l'annuler)."""
        h = getattr(self.file_tools, "history", None)
        if not h or h.last_change_id in (None, change_before):
            return
        entry = h.get(h.last_change_id)
        if entry:
            await on_event("file_diff", {**entry, "diff": h.diff(entry["id"], max_lines=120)})

    @staticmethod
    def extract_tool_call(response: str):
        """Le premier appel d'outil exploitable de la réponse : (tool, args), ou None."""
        calls = extract_tool_calls(response)
        return calls[0] if calls else None

    # ---------- Photos d'avancement de la VM (comme un collègue qui t'envoie des captures) ----------
    def _vm_photos_on(self) -> bool:
        try:
            v = self.settings_api.get("vm.photos", True) if self.settings_api and hasattr(self.settings_api, "get") else True
            return v is not False
        except Exception:
            return True

    async def _vm_photo(self, caption: str, on_event=None, b64: str | None = None, quiet: bool = False) -> str:
        """Capture l'écran de la VM, l'enregistre dans workspace/vm_photos/ et la montre tout de suite à l'utilisateur
        (panneau d'activité), puis en galerie à la fin de la réponse. Au plus une photo toutes les 4 s."""
        import base64 as _b64
        import time as _t
        now = _t.time()
        if quiet and now - getattr(self, "_vm_photo_at", 0) < 4:
            return ""
        if b64 is None:
            b64 = await asyncio.to_thread(self.vm.screenshot)
        if not b64:
            return ""
        ws = Path(getattr(self.file_tools, "workspace", None) or "workspace")
        d = ws / "vm_photos"
        d.mkdir(parents=True, exist_ok=True)
        name = _t.strftime("%Y%m%d-%H%M%S") + f"-{int(now * 1000) % 1000:03d}.png"
        (d / name).write_bytes(_b64.b64decode(b64))
        rel = f"vm_photos/{name}"
        cap = (caption or "Écran de la VM").strip()[:120]
        self._vm_photo_at = now
        self._turn_vm_photos = getattr(self, "_turn_vm_photos", []) + [(rel, cap)]
        if on_event:
            try:
                await on_event("vm_shot", {"path": rel, "caption": cap, "at": now})
            except Exception:
                pass
        return f"Photo envoyée à l'utilisateur ({cap}). Fichier : workspace/{rel}."

    def offline(self) -> bool:
        try:
            return bool(self.config_get("app.offline", False)) if self.config_get else False
        except Exception:
            return False

    # ---------- longues conversations : résumé automatique du début ----------
    HISTORY_BUDGET = 9000      # tokens gardés tels quels, au plus (le reste est résumé) ; moins si le modèle a peu de mémoire de travail
    _summary_cache: dict = {}

    async def _fit_history(self, history: list[dict], on_event=None, prompt_chars: int = 8000) -> list[dict]:
        """Garde les derniers échanges mot pour mot et remplace le début par un résumé fidèle (mis en cache),
        pour que les très longues conversations ne débordent jamais du contexte du modèle."""
        try:
            ctx = int(self.llm._options(None, self.llm.resolve_model()).get("num_ctx") or 8192)
            budget = max(1500, min(self.HISTORY_BUDGET, int((ctx - prompt_chars / 3.2) * 0.5)))      # l'autre moitié : la réponse et les résultats d'outils
            est = lambda m: len(str(m.get("content", ""))) / 3.5 + 8
            total = sum(est(m) for m in history)
            if total <= budget or len(history) < 8:
                return history
            keep, acc = [], 0
            for m in reversed(history):
                if acc + est(m) > budget * 0.6 and len(keep) >= 6:
                    break
                keep.insert(0, m); acc += est(m)
            old = history[:len(history) - len(keep)]
            if not old:
                return history
            import hashlib
            key = hashlib.sha1(json.dumps(old, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
            summary = self._summary_cache.get(key)
            if not summary:
                if on_event:
                    await on_event("thought", f"Conversation longue : je résume les {len(old)} premiers messages pour garder l'essentiel en tête.")
                transcript = "\n".join(f"{'Utilisateur' if m.get('role') == 'user' else 'IA'} : {str(m.get('content', ''))[:1800]}" for m in old)[-60000:]
                prompt = ("Résume fidèlement ce début de conversation pour que l'IA puisse continuer sans rien perdre d'important : "
                          "faits donnés par l'utilisateur, décisions prises, fichiers / noms / chiffres / code cités, préférences exprimées, "
                          "questions encore ouvertes. Puces courtes, en français, 25 lignes maximum.\n\n" + transcript)
                try:
                    summary = await asyncio.wait_for(self.llm.chat([{"role": "user", "content": prompt}], think=False), 120)
                    summary = re.sub(r"<think>.*?</think>", "", summary or "", flags=re.S).strip()[:6000]
                except Exception:
                    summary = ""
                if not summary:   # repli : on garde au moins le dernier tiers des anciens messages
                    return history[-max(10, len(keep)):]
                self._summary_cache[key] = summary
                if len(self._summary_cache) > 50:
                    self._summary_cache.pop(next(iter(self._summary_cache)))
            if on_event:
                await on_event("context", {"summarized": len(old), "kept": len(keep), "summary": summary[:1200]})
            return [{"role": "user", "content": "[Résumé automatique du début de notre conversation]\n" + summary},
                    {"role": "assistant", "content": "Bien noté, je garde tout cela en tête."}] + keep
        except Exception:
            return history

    async def call_tool(self, tool: str, args: dict, on_event=None) -> str:
        """dispatch_tool, avec une seconde chance si le modèle a inventé un nom d'argument (q → query, file → path…)."""
        if self.offline() and (tool in NET_TOOLS or tool.startswith("web_")):
            return (f"ÉCHEC : mode hors connexion activé, l'outil {tool} (internet) est coupé. Réponds avec tes "
                    "connaissances, tes fichiers, ta mémoire et les outils locaux, en précisant que tu n'as pas pu vérifier en ligne.")
        result = await self.dispatch_tool(tool, args, on_event)
        if isinstance(result, str) and result.startswith("Arguments invalides") and "unexpected keyword argument" in result:
            fixed = {ARG_ALIASES.get(k, k): v for k, v in args.items()}
            if fixed != args:
                retry = await self.dispatch_tool(tool, fixed, on_event)
                if not (isinstance(retry, str) and retry.startswith("Arguments invalides")):
                    return retry
        return result

    WEB_PILOT_PROMPT = """Tu pilotes un navigateur web pour atteindre ce BUT : {goal}
Page actuelle (texte et éléments cliquables numérotés [n]) :
{page}

Déjà fait : {history}
Notes gardées : {notes}
{warn}
Choisis UNE action et réponds UNIQUEMENT avec un objet JSON :
{{"action": "click", "ref": 12}}  |  {{"action": "type", "ref": 5, "text": "...", "submit": true}}
{{"action": "type", "ref": 7, "account": "nom du compte", "field": "password"}}  (secret du gestionnaire, jamais en clair)
{{"action": "press", "key": "Enter"}}  |  {{"action": "scroll", "direction": "down"}}  |  {{"action": "open", "url": "https://..."}}  |  {{"action": "back"}}
{{"action": "select", "ref": 9, "option": "texte de l'option"}}  (liste déroulante)  |  {{"action": "wait", "seconds": 2}}  (page qui charge)
{{"action": "note", "text": "info trouvée à garder (prix, nom, lien…)"}}  (pour comparer plusieurs pages avant de répondre)
{{"action": "done", "answer": "résultat complet et précis pour l'utilisateur (chiffres, liens)"}}
{{"action": "ask_user", "question": "ce qu'il faut à l'utilisateur (CAPTCHA, code reçu, choix, paiement)"}}
Règles : ne contourne JAMAIS un CAPTCHA, une vérification d'identité ou un paiement : ask_user. Accepte/refuse les cookies si une bannière gêne.
Pas de texte autour du JSON."""

    async def _web_do(self, goal: str, url: str, max_steps: int, on_event=None) -> str:
        """Pilote du navigateur : une boucle courte « photo de la page → une action » avec un prompt compact, que même un petit
        modèle suit bien. Le modèle utilisé : réglage browser.pilot_model, sinon celui de la conversation."""
        if not goal:
            return "ÉCHEC : décris le but (goal)."
        b = self.browser
        hist: list[str] = []
        notes: list[str] = []
        seen: dict = {}
        self._web_stop = False
        pilot = getattr(self, "web_pilot_model", None) or None
        async def ev(kind, **kw):
            if on_event:
                try:
                    await on_event("web_step", dict(kw, kind=kind, goal=goal[:160]))
                except Exception:
                    pass
        try:
            if url:
                await b.open(url if re.match(r"^https?://", url) else "https://" + url)
                hist.append(f"ouvert {url}")
                await ev("open", url=url)
        except Exception as e:
            return f"Navigateur de la VM : {e}"
        for step in range(max(3, min(30, max_steps))):
            if getattr(self, "_web_stop", False):
                await ev("handoff", reason="stop")
                return ("ARRÊTÉ PAR L'UTILISATEUR : il a arrêté le pilote. Ne relance pas sans qu'il le demande. Étapes faites : " + " ; ".join(hist[-8:])
                        + (("\nNotes : " + " | ".join(notes)) if notes else ""))
            try:
                page = await b.snapshot(max_items=90)
            except Exception as e:
                return f"Navigateur de la VM : {e}"
            if re.search(r"captcha|je ne suis pas un robot|i'?m not a robot|verify you are human|vérifiez que vous êtes humain", page, re.I):
                await ev("handoff", reason="captcha")
                return ("BESOIN DE L'UTILISATEUR : la page demande un CAPTCHA / une vérification humaine. Demande-lui de la faire dans la vue "
                        "en direct de la VM, puis relance web_do. Étapes faites : " + " ; ".join(hist[-8:]))
            # même page et même action plusieurs fois : le pilote tourne en rond, on le lui dit (puis on arrête)
            key = (hash(page[:3000]), hist[-1] if hist else "")
            seen[key] = seen.get(key, 0) + 1
            warn = ""
            if seen[key] >= 4:
                return ("web_do : bloqué (la même action ne change rien sur la page). Étapes : " + " ; ".join(hist[-8:])
                        + (("\nNotes : " + " | ".join(notes)) if notes else "") + "\nEssaie un autre chemin (autre site, recherche) ou demande à l'utilisateur.")
            if seen[key] >= 2:
                warn = "ATTENTION : ta dernière action n'a rien changé. Choisis une AUTRE action (autre élément, défiler, ouvrir une autre page)."
            prompt = self.WEB_PILOT_PROMPT.format(goal=goal, page=page[:7000], history=" ; ".join(hist[-10:]) or "rien",
                                                  notes=" | ".join(notes[-12:]) or "aucune", warn=warn)
            try:
                txt = await asyncio.wait_for(self.llm.chat([{"role": "user", "content": prompt}], model=pilot, think=False,
                                                           options_override={"num_predict": 400, "temperature": 0.2}), 120)
            except Exception as e:
                return f"Pilote du navigateur indisponible : {e}"
            m = re.search(r"\{.*\}", txt or "", re.S)
            try:
                act = json.loads(m.group(0)) if m else {}
            except Exception:
                act = {}
            a = str(act.get("action") or "").lower()
            try:
                if a == "done":
                    await ev("done")
                    ans = str(act.get("answer") or "").strip() or ("Notes : " + " | ".join(notes) if notes else "(le pilote n'a rien précisé)")
                    return "RÉSULTAT (web_do) : " + ans + "\nÉtapes : " + " ; ".join(hist[-12:])
                if a == "ask_user":
                    await ev("handoff", reason="question")
                    return "BESOIN DE L'UTILISATEUR : " + str(act.get("question") or "") + "\nÉtapes faites : " + " ; ".join(hist[-8:])
                if a == "click":
                    r = await b.click(int(act.get("ref")))
                    hist.append(f"clic [{act.get('ref')}]")
                elif a == "type":
                    if act.get("account"):
                        r = await b.type(int(act.get("ref")), account=str(act["account"]), field=str(act.get("field") or "password"), submit=bool(act.get("submit")))
                        hist.append(f"secret « {act.get('field', 'password')} » tapé dans [{act.get('ref')}]")
                    else:
                        r = await b.type(int(act.get("ref")), str(act.get("text") or ""), submit=bool(act.get("submit")))
                        hist.append(f"tapé « {str(act.get('text'))[:40]} » dans [{act.get('ref')}]")
                elif a == "press":
                    r = await b.press(str(act.get("key") or "Enter")); hist.append(f"touche {act.get('key')}")
                elif a == "scroll":
                    r = await b.scroll(str(act.get("direction") or "down")); hist.append("défilement")
                elif a == "open":
                    u = str(act.get("url") or "")
                    r = await b.open(u if re.match(r"^https?://", u) else "https://" + u); hist.append(f"ouvert {u[:80]}")
                elif a == "back":
                    r = await b.back(); hist.append("retour")
                elif a == "select":
                    r = await b.select(int(act.get("ref")), str(act.get("option") or "")); hist.append(f"choisi « {str(act.get('option'))[:30]} » dans [{act.get('ref')}]")
                elif a == "wait":
                    await asyncio.sleep(max(0.5, min(6.0, float(act.get("seconds") or 2)))); hist.append("attente")
                elif a == "note":
                    t = str(act.get("text") or "").strip()[:300]
                    if t:
                        notes.append(t); hist.append("note gardée")
                    await ev("action", action="note", text=t[:60], step=step + 1)
                    continue
                else:
                    hist.append("(réponse du pilote illisible)")
                    continue
                await ev("action", action=a, ref=act.get("ref"), text=str(act.get("text") or "")[:60], step=step + 1)
            except Exception as e:
                hist.append(f"échec {a} : {str(e)[:80]}")
        return "web_do : pas fini en " + str(max_steps) + " étapes. Dernières étapes : " + " ; ".join(hist[-10:]) + ". Tu peux relancer avec un but plus précis."

    async def _ask(self, who: tuple, text: str, no: str, **k) -> str:
        """La question elle-même. Un refus vaut jusqu'à la fin de la réponse en cours : l'IA ne peut pas reposer la même question autrement."""
        gone = REFUSED_NOW.get()
        if gone is not None and who in gone:
            return no
        said = await self.user_actions.request(text, timeout=1800, **k)
        if said.startswith("L'utilisateur a terminé"):
            if "Sa réponse : toujours" in said:
                self._trusted.add(who)      # jusqu'à la fermeture de NoctysAI
            return ""
        if gone is not None:
            gone.add(who)
        return no

    async def _ask_before(self, tool: str, args: dict) -> str:
        """Un e-mail part pour de bon, un service branché publie ou supprime pour de vrai, et une page lue par l'IA peut lui souffler de le faire :
        l'utilisateur voit exactement ce qui part et valide. Pas pour s'écrire à soi-même. Se règle avec « Demander avant d'agir »
        (agent.confirm_risky). Rend "" quand c'est permis, sinon ce que l'IA doit savoir."""
        if not self.user_actions or not (self.config_get("agent.confirm_risky", True) if self.config_get else True):
            return ""
        if tool in ("send_email", "reply_email", "forward_email"):
            try:
                rcpts, text = await asyncio.to_thread(self.email.outgoing, tool, args)
            except Exception as e:  # noqa: BLE001 — pas de boîte, message introuvable : rien à montrer, donc rien à envoyer
                return str(e) if isinstance(e, RuntimeError) else f"Erreur e-mail : {self.email._why(e)}"
            mine = str(self.email.status().get("address") or "").lower()
            if rcpts and all(a.lower() == mine for a in rcpts) and tool != "forward_email":
                return ""
            return await self._ask(("e-mail", ""), text, "Refusé par l'utilisateur : cet e-mail n'est pas parti.", kind="envoi")
        if tool == "call_api":
            name, verb = str(args.get("connector") or ""), str(args.get("method") or "GET").upper()
            if verb in ("GET", "HEAD") or not any(c["name"] == name and c.get("enabled", True) for c in self.connectors.load()):      # inconnu ou coupé : l'appel le dira
                return ""
            what = f"{verb} {args.get('path') or '/'}", {k: args[k] for k in ("params", "body", "headers") if args.get(k)}
        else:
            name, verb = str(args.get("server") or ""), str(args.get("tool") or "")
            if not acts_outside(verb, await asyncio.to_thread(self.mcp.hints, name, verb)):
                return ""
            what = f"Outil : {verb}", args.get("arguments") or {}
        if (tool, name) in self._trusted:
            return ""
        return await self._ask((tool, name), f"{what[0]}\n\n{json.dumps(what[1], ensure_ascii=False, indent=2, default=str) if what[1] else ''}".strip(),
                               "Refusé par l'utilisateur : rien n'a été fait.", kind="service", title=f"Laisser l'IA agir sur « {name} » ?")

    async def dispatch_tool(self, tool: str, args: dict, on_event=None) -> str:
        try:
            if tool == "tool_help":
                return tool_docs.help_for(str(args.get("family") or args.get("famille") or args.get("name") or args.get("tool") or next(iter(args.values()), "")))
            # --- recherche ---
            if tool == "research":
                if not self.research_engine:
                    return "Moteur de recherche non configuré."
                args = dict(args)
                if "depth" not in args and self.settings_api:
                    args["depth"] = self.settings_api.default_depth()
                return await self.research_engine.research(**args)

            # --- Avatar 3D : l'IA cherche et change elle-même de corps ---
            if tool == "generate_image":
                ig = getattr(self, "imagegen", None)
                if not ig:
                    return "Génération d'images indisponible."
                eng = "local" if self.offline() else "auto"
                r = await ig.generate(str(args.get("prompt") or args.get("description") or ""), args.get("width", 1024), args.get("height", 1024),
                                      str(args.get("style") or ""), args.get("seed"), eng, str(args.get("negative") or ""))
                if r.get("error"):
                    return "ÉCHEC : " + r["error"]
                self._turn_images = getattr(self, "_turn_images", []) + [(r["path"], r["prompt"])]
                if on_event:
                    await on_event("image", {"path": r["path"], "prompt": r["prompt"], "width": r["width"], "height": r["height"], "seed": r["seed"], "engine": r["engine"]})
                return (f"Image créée ({r['width']}×{r['height']}, {'sur ta carte graphique' if r['engine'] == 'local' else 'service en ligne gratuit'}) "
                        f"et affichée à l'utilisateur. Fichier : workspace/{r['path']} ; graine {r['seed']} (pour refaire la même).")
            if tool == "set_user_profile":
                up = getattr(self, "user_profile", None)
                if not up:
                    return "Profil indisponible."
                patch = {k: args[k] for k in ("call_me", "nickname", "name", "address", "tone", "gender", "about", "interests", "avoid", "city", "language") if args.get(k)}
                for k, allowed in (("address", ("tu", "vous")), ("tone", ("chaleureux", "pro", "drole", "direct", "doux", "enthousiaste"))):
                    if k in patch and tool_docs.plain(str(patch[k])) not in allowed:
                        return f"ÉCHEC : {k} accepte seulement : {', '.join(allowed)}."
                    if k in patch:
                        patch[k] = tool_docs.plain(str(patch[k]))
                if not patch:
                    return "ÉCHEC : rien à changer."
                up.update(**patch)
                if on_event:
                    await on_event("user_profile", {k: v for k, v in up.get().items() if k != "photo"})
                return "Profil mis à jour : " + ", ".join(f"{k} = {v}" for k, v in patch.items()) + ". Applique-le dès ta réponse."
            if tool == "room_do":
                from tools import room as _room
                act = str(args.get("action") or "").strip().lower().replace(" ", "_")
                if act and act not in _room.ACTIONS:
                    return "ÉCHEC : action inconnue. Possibles : " + ", ".join(_room.ACTIONS)
                emo = str(args.get("emotion") or "").lower()
                payload = {"action": act or "saluer", "spot": _room.ACTION_SPOT.get(act, "centre"), "emotion": emo if emo in _room.EMOTIONS else "sourire",
                           "pensee": str(args.get("say") or "")[:90], "duree": 40, "source": "toi"}
                if on_event:
                    await on_event("room", payload)
                return f"Dans ta chambre 3D, ton personnage va : {_room.ACTIONS[payload['action']]}."
            if tool == "voice_set":
                payload = {k: str(args.get(k) or "") for k in ("engine", "voice", "style")}
                if not any(payload.values()):
                    return "ÉCHEC : précise engine, voice ou style."
                look = getattr(self, "find_voice", None)
                if payload["voice"] and look:      # « Denise » → fr-FR-DeniseNeural ; une voix qui n'existe pas rendrait l'IA muette
                    found, near = await look(payload["engine"], payload["voice"])
                    if not found:
                        return f"ÉCHEC : aucune voix « {payload['voice']} »." + (f" Possibles : {', '.join(near)}." if near else "")
                    payload.update(found)
                if on_event:
                    await on_event("voice_set", payload)
                return f"Voix changée ({payload['voice'] or payload['engine'] or payload['style']}) : l'utilisateur l'entend tout de suite."
            if tool in ("remind_me", "list_reminders", "cancel_reminder"):
                rem = getattr(self, "reminders", None)
                if not rem:
                    return "Rappels indisponibles."
                if tool == "remind_me":
                    out = rem.tool_add(str(args.get("text") or args.get("message") or ""), str(args.get("when") or args.get("time") or ""),
                                       str(args.get("repeat") or ""))
                    if not out.startswith("ÉCHEC"):
                        await on_event("reminders_changed", None) if on_event else None
                    return out
                if tool == "list_reminders":
                    return rem.tool_list()
                return rem.tool_cancel(str(args.get("id") or ""))
            if tool == "conversation_search":
                conv = getattr(self, "conversations", None)
                if not conv:
                    return "Historique des conversations indisponible."
                q = str(args.get("query") or args.get("q") or "").strip()
                cur = getattr(conv, "current_id", None)
                hits = [h for h in conv.search(q, limit=12) if h.get("id") != cur][:8]
                if not hits:
                    return f"Aucune ancienne conversation ne contient « {q} ». Essaie un autre mot-clé (plus court, synonyme)."
                from datetime import datetime
                def _day(v):
                    try:
                        return datetime.fromtimestamp(float(v)).strftime("%d/%m/%Y") if str(v).replace(".", "", 1).isdigit() else str(v)[:10]
                    except Exception:
                        return ""
                lines = [f"{i + 1}. id={h.get('id')} · « {h.get('title') or 'Sans titre'} » · {_day(h.get('updated_at'))}\n   "
                         f"{(h.get('match') or {}).get('snippet') or h.get('snippet', '')}" for i, h in enumerate(hits)]
                return "Conversations trouvées :\n" + "\n".join(lines) + "\n→ conversation_read(id, query) pour lire le passage."
            if tool == "conversation_read":
                conv = getattr(self, "conversations", None)
                if not conv:
                    return "Historique des conversations indisponible."
                msgs = conv.get_messages(str(args.get("id") or "")) or []
                if not msgs:
                    return "ÉCHEC : conversation introuvable (prends l'id donné par conversation_search)."
                q = str(args.get("query") or "").lower()
                idx = next((i for i, m in enumerate(msgs) if q and q in str(m.get("content", "")).lower()), 0)
                part = msgs[max(0, idx - 2): idx + 4]
                return "\n\n".join(f"{'Utilisateur' if m.get('role') == 'user' else 'Toi'} : {str(m.get('content', ''))[:1500]}" for m in part)
            if tool == "avatar_find":
                mk = getattr(self, "avatar_market", None)
                if not mk:
                    return "Marketplace indisponible."
                q, src = str(args.get("query", "")), str(args.get("source", "osa"))
                r = await mk.search(src, q, "", str(args.get("license", "")), True, False)
                items = r.get("items", [])[:8]
                if not items:
                    return r.get("error") or f"Aucun modèle pour « {q} » sur {src}. Essaie un mot anglais ou source=\"sketchfab\"."
                self._last_avatars = {str(i): it for i, it in enumerate(items, 1)}
                return "\n".join(f"{i}. {it['name']} — {it['format']}{' (lèvres synchronisées)' if it.get('lips') or it['format'] == 'VRM' else ''}, "
                                 f"licence {it['license']['label']}, par {it.get('author') or '?'}" for i, it in enumerate(items, 1)) + \
                    "\n→ avatar_use(numero) pour l'utiliser (préfère les VRM : la bouche suit ta voix)."
            if tool == "avatar_use":
                it = (getattr(self, "_last_avatars", {}) or {}).get(str(args.get("number", args.get("numero", args.get("n", "")))))
                if not it:
                    return "ÉCHEC : fais d'abord avatar_find(query) puis avatar_use(numero)."
                if on_event:
                    await on_event("avatar_use", it)
                return f"Je télécharge « {it['name']} » et je l'enfile (l'utilisateur le voit dans la fenêtre de l'avatar). Crédit : {it.get('author') or '?'}, licence {it['license']['label']}."

            # --- Avatar 3D : l'IA choisit son expression ---
            if tool == "avatar_expression":
                e = str(args.get("expression", "joie")).lower()
                ok = {"joie", "sourire", "surprise", "triste", "malice", "reflexion", "serieux", "timide", "blase", "neutre", "clin"}
                if e not in ok:
                    return f"ÉCHEC : expression inconnue. Choix : {', '.join(sorted(ok))}."
                if on_event:
                    await on_event("avatar", {"expression": e, "secs": max(1, min(10, float(args.get("secs", 3) or 3)))})
                return f"Expression « {e} » affichée sur l'avatar (s'il est ouvert)."

            # --- Thèmes de l'interface ---
            if tool.startswith("theme_"):
                if tool == "theme_list":
                    built = ", ".join(f"{t['id']} ({t['name']}{', clair' if t['tone'] == 'light' else ''})" for t in self.themes.builtin())
                    mine = [f"{t['id']} ({t['name']})" for t in self.themes.list()]
                    return f"Personnels : {', '.join(mine) or 'aucun'}\nFournis : {built}"
                if tool == "theme_install_github":
                    r = await asyncio.to_thread(self.themes.install_github, args.get("url", ""))
                    ids = ", ".join(f"{t['id']} ({t['name']})" for t in r["installed"])
                    if r["installed"] and self.autonomous_runner:
                        await self.autonomous_runner._broadcast({"type": "ui_event", "action": "themes_changed"})
                    return (f"Installés : {ids}" if ids else "Aucun thème installé.") + \
                        ("\nProblèmes : " + " ; ".join(r["errors"]) if r["errors"] else "")
                if tool == "theme_create":
                    try:
                        t = self.themes.save({"name": args.get("name", "Thème de l'IA"), "vars": args.get("colors") or {},
                                              "bg": args.get("bg"), "tone": args.get("tone"),
                                              "options": args.get("options") or {}}, source="créé par l'IA")
                    except ValueError as e:
                        return f"Thème refusé : {e}"
                    if self.autonomous_runner:
                        await self.autonomous_runner._broadcast({"type": "ui_event", "action": "themes_changed"})
                    return f"Thème créé : {t['id']}. Applique-le avec theme_apply(\"{t['id']}\")."
                if tool == "theme_apply":
                    t, near = self.themes.find(str(args.get("id") or args.get("name") or ""))
                    if not t:
                        return f"ÉCHEC : aucun thème « {args.get('id')} »." + (f" Proches : {', '.join(near)}." if near else "") + " Liste : theme_list(). Sinon, crée-le avec theme_create."
                    if self.autonomous_runner:
                        await self.autonomous_runner._broadcast({"type": "ui_event", "action": "theme_apply", "id": t["id"]})
                    return f"Thème « {t['name']} » appliqué dans l'interface."
                return f"Outil de thème inconnu : {tool}"

            # --- Marketplace ---
            if tool == "set_emotion":
                em = getattr(self, "emotions", None)
                if not em:
                    return "Émotions indisponibles."
                try:
                    d = em.set(str(args.get("emotion", "")), float(args.get("intensity", 0.6)), str(args.get("reason", ""))[:120], "ia")
                except (ValueError, TypeError) as e:
                    return f"ÉCHEC : {e}"
                if self.autonomous_runner:
                    await self.autonomous_runner._broadcast({"type": "ui_event", "action": "emotion", "emotion": d})
                return d.get("refused") or f"Tu ressens maintenant surtout : {d['label'].lower()} ({round(d['intensity'] * 100)} %)."
            if tool == "pc_windows":
                pa = getattr(self, "pc_actions", None)
                if not pa:
                    return "Actions PC indisponibles."
                ws = pa.windows()
                return "\n".join(f"- {'▶ ' if w.get('active') else ''}{w['title'][:90]} ({w.get('app', '')}){' [réduite]' if w.get('minimized') else ''}" for w in ws[:40]) or "Aucune fenêtre."
            if tool == "screen_look":
                look = getattr(self, "look_at_screen", None)
                return await look(str(args.get("question") or ""), on_event) if look else "ÉCHEC : je ne peux pas regarder l'écran de ce PC."
            if tool == "pc_action":
                pa = getattr(self, "pc_actions", None)
                if not pa:
                    return "Actions PC indisponibles."
                a = dict(args or {})
                r = pa.request(str(a.pop("action", "")), a, "ia", voice_owner=not getattr(self, "speaker_is_guest", False))
                return r.get("message") or (f"ÉCHEC : {r['error']}" if not r.get("ok") else "Fait.")
            if tool == "pc_undo":
                pa = getattr(self, "pc_actions", None)
                r = pa.undo() if pa else {"ok": False, "error": "indisponible"}
                return r.get("message") or f"ÉCHEC : {r.get('error')}"
            if tool == "companion_setting":
                cs = getattr(self, "companion_settings", None)
                if not cs:
                    return "Réglages indisponibles."
                try:
                    r = cs.set(str(args.get("key", "")), args.get("value"))
                except ValueError as e:
                    return f"ÉCHEC : {e}"
                if self.autonomous_runner:
                    await self.autonomous_runner._broadcast({"type": "ui_event", "action": "companion_settings", "key": r["key"], "value": r["value"]})
                return f"Réglage changé : {r['key']} = {r['value']} (l'utilisateur peut annuler dans la page Compagnon)."
            if tool == "avatar_animate":
                known = getattr(self, "find_gesture", None)
                if known and not known(str(args.get("name") or "")):
                    return "ÉCHEC : geste inconnu. Gestes : saluer, rire, applaudir, coeur, victoire, tourner, surprise, timide, courage, reverence, pointer, oui, non, bailler, reflechir, s_etirer, lire."
                if self.autonomous_runner:
                    await self.autonomous_runner._broadcast({"type": "ui_event", "action": "avatar_animate", "name": str(args.get("name") or "")[:60],
                                                             "loop": bool(args.get("loop"))})
                return "Geste fait par ton personnage (s'il est affiché)."
            if tool == "notify_user":
                feed = getattr(self, "news_feed", None)
                if not feed:
                    return "Nouvelles indisponibles."
                it = feed.add(str(args.get("title") or "Nouvelle de l'IA"), str(args.get("body") or args.get("text") or ""),
                              str(args.get("kind") or "info"), str(args.get("link") or ""))
                if self.autonomous_runner:
                    await self.autonomous_runner._broadcast({"type": "ui_event", "action": "news", "item": it})
                return "Message envoyé à l'utilisateur (page Aujourd'hui + notification)."
            if tool.startswith("market_"):
                m = getattr(self, "marketplace", None)
                if not m:
                    return "Marketplace indisponible."
                if tool == "market_search":
                    r = await asyncio.to_thread(m.search, str(args.get("query", "")), str(args.get("kind", "all")))
                    lines = [f"[{i['kind']}] {i['id']} — {i['title']} : {i['description'][:140]}"
                             + (f" ({i.get('auth_label')}, doc : {i.get('url')})" if i["kind"] == "api" else "")
                             + (" (installé)" if i["installed"] else "")
                             + (f" — clés : {', '.join(e['name'] for e in i['env'] if e.get('required'))}"
                                if any(e.get("required") for e in i.get("env", [])) else "")
                             for i in r["items"][:25]]
                    return "\n".join(lines) or "Aucun résultat." + (" " + " ; ".join(r["errors"]) if r["errors"] else "")
                if tool == "market_from_link":
                    r = await asyncio.to_thread(m.from_link, str(args.get("url", "")))
                    if r.get("error"):
                        return "ÉCHEC : " + r["error"]
                    src = r.get("source") or {}
                    lines = [f"[{i['kind']}] {i['id']} — {i['title']} : {i.get('why', '')} {i.get('description', '')[:120]}"
                             + (" (installé)" if i.get("installed") else "")
                             + (f" — clés possibles : {', '.join(e['name'] for e in i.get('env', []))}" if i.get("env") else "") for i in r.get("items", [])]
                    return (f"{src.get('title', '')} ({src.get('stars', 0)} ★, licence {src.get('license') or '?'}) :\n" + "\n".join(lines)
                            if lines else (r.get("hint") or "Rien d'installable.")) + \
                        "\nPour installer : market_install(id). Code venu d'Internet : dis à l'utilisateur ce que c'est avant d'installer s'il ne l'a pas demandé explicitement."
                if tool == "market_install":
                    r = await asyncio.to_thread(m.install, str(args.get("id", "")), {})
                    if r.get("prefill") or r.get("open"):
                        return r["result"] + (" (déjà intégré : " + str(r.get("open")) + ")" if r.get("open") else "")
                    if r.get("needs_env") and self.autonomous_runner:
                        await self.autonomous_runner._broadcast({"type": "ui_event", "action": "market_open",
                                                                 "id": str(args.get("id", ""))})
                        return r["result"] + " J'ai ouvert la fiche dans l'interface : l'utilisateur doit saisir la clé."
                    if r.get("ok"):
                        self.plugins.discover()
                        if self.autonomous_runner:
                            await self.autonomous_runner._broadcast({"type": "ui_event", "action": "extensions_changed"})
                    return r["result"]
                if tool == "model_search":
                    items = await asyncio.to_thread(m.search_models, str(args.get("query", "")), bool(args.get("uncensored")))
                    return "\n".join(f"- {x['id']} ({x['downloads']} téléchargements, {x['likes']} likes)"
                                     + (" [non censuré]" if x["uncensored"] else "") for x in items[:20]) or "Aucun modèle."
                if tool == "market_uninstall":
                    r = await asyncio.to_thread(m.uninstall, str(args.get("id", "")))
                    if self.autonomous_runner:
                        await self.autonomous_runner._broadcast({"type": "ui_event", "action": "extensions_changed"})
                    return r["result"]

            # --- Docker : diagnostic et réparation ---
            if tool == "docker_diagnose":
                d = await asyncio.to_thread(self.docker_doctor.diagnose)
                return "\n".join(f"{'OK ' if c['ok'] else ('?  ' if c['ok'] is None else 'NON')} {c['label']} : {c['detail']}"
                                 + ("" if c["ok"] else f" → {c['fix']}") for c in d["checks"])
            if tool == "docker_repair":
                job = await self.docker_doctor.repair()
                lines = [f"{s['status']} {s['label']} {s.get('detail', '')}" for s in job["steps"]]
                return "\n".join(lines + job.get("advice", [])) or "Rien à réparer."

            # --- navigateur de la VM ---
            if tool in ("web_profiles", "web_profile"):
                prof = getattr(self.browser, "profiles", None) if getattr(self, "browser", None) else None
                if not prof:
                    return "Profils du navigateur indisponibles."
                if tool == "web_profiles":
                    return prof.describe()
                key = str(args.get("name") or args.get("profile") or args.get("id") or "").lower().strip()
                p = next((x for x in prof.data()["profiles"] if key in (x["id"], x["name"].lower())), None)
                if not p:
                    return "ÉCHEC : profil inconnu. " + prof.describe()
                vb = getattr(self, "browser", None)
                if vb and hasattr(vb, "switch_profile"):
                    msg = await vb.switch_profile(p["id"])
                    return msg or f"Déjà sur le profil « {p['name']} »."
                prof.set_current(p["id"])
                return f"Profil « {p['name']} » choisi."
            if tool == "web_do":
                if not self.browser:
                    return "Navigateur de la VM non configuré."
                return await self._web_do(str(args.get("goal") or args.get("task") or ""), str(args.get("url") or ""),
                                          int(args.get("max_steps") or 16), on_event)
            if tool.startswith("web_") and tool != "web_search":
                if not self.browser:
                    return "Navigateur de la VM non configuré."
                method = {"web_open": "open", "web_snapshot": "snapshot", "web_click": "click", "web_type": "type",
                          "web_select": "select", "web_press": "press", "web_scroll": "scroll", "web_back": "back",
                          "web_tabs": "tabs", "web_save_api_key": "save_api_key"}.get(tool)
                if not method:
                    return f"Outil inconnu : {tool}"
                try:
                    return await getattr(self.browser, method)(**args)
                except TypeError:
                    raise
                except Exception as e:
                    return f"Navigateur de la VM : {e}"

            # --- comptes et passage de main ---
            if tool == "list_accounts":
                return self.vault.describe(str(args.get("query", ""))) if self.vault else "Gestionnaire indisponible."
            if tool == "save_account":
                if not self.vault:
                    return "Gestionnaire indisponible."
                allowed = {"service", "label", "username", "email", "url", "notes", "tags", "domains", "generate",
                           "account_id", "status"}
                # le modèle ne choisit ni les mots de passe ni les clés 2FA, et ne change pas l'autorisation
                return self.vault.save(**{k: v for k, v in args.items() if k in allowed}, author="IA")
            if tool == "account_audit":
                if not self.vault:
                    return "Gestionnaire indisponible."
                r = await asyncio.to_thread(self.vault.audit)
                lines = [f"Score de sécurité : {r['score']}/100 sur {r['accounts']} comptes."]
                lines += [f"- [{i['level']}] {i['name']} ({i['id']}) : {i['text']}" for i in r["issues"][:40]]
                return "\n".join(lines)
            if tool == "account_rotate":
                if not self.vault:
                    return "Gestionnaire indisponible."
                a = self.vault.find(str(args.get("account", "")))
                if not a:
                    return "Compte introuvable."
                if not a.get("ai_allowed", True):
                    return "L'utilisateur n'autorise pas l'IA à utiliser ce compte."
                return self.vault.rotate(a["id"], str(args.get("step", "start")))
            if tool == "account_archive":
                if not self.vault:
                    return "Gestionnaire indisponible."
                a = self.vault.find(str(args.get("account", "")))
                if not a:
                    return "Compte introuvable."
                return self.vault.save(account_id=a["id"], status="archivé", author="IA").replace("enregistré", "archivé")
            if tool == "account_note":
                if not self.vault:
                    return "Gestionnaire indisponible."
                a = self.vault.find(str(args.get("account", "")))
                if not a:
                    return "Compte introuvable."
                note = (a.get("notes", "") + "\n" if a.get("notes") else "") + time.strftime("[%d/%m] ") + str(args.get("text", ""))[:300]
                return self.vault.save(account_id=a["id"], notes=note[-1500:], author="IA")
            if tool == "ask_user":
                if not self.user_actions:
                    return "Impossible de joindre l'utilisateur ici."
                vm_url = None
                if self.vm:
                    try:
                        vm_url = (await asyncio.to_thread(self.vm.status)).get("vnc_web_url")
                    except Exception:
                        vm_url = None
                return await self.user_actions.request(args.get("message") or args.get("question", ""), kind="action", vm_url=vm_url)      # « screen » et « envoi » sont réservés à NoctysAI

            # --- règles et réglages auto-modifiables ---
            if tool in ("list_rules", "add_rule", "update_rule", "remove_rule", "get_settings", "change_setting"):
                if not self.rules or not self.settings_api:
                    return "Règles non configurées."
                if tool == "list_rules":
                    return self.rules.describe()
                if tool == "get_settings":
                    return self.settings_api.overview()
                if not self.settings_api.allowed():
                    return "L'utilisateur a désactivé l'auto-modification (Réglages → Règles de l'IA)."
                reason = str(args.get("reason", ""))
                if tool == "add_rule":
                    return self.rules.add(args.get("text", ""), "IA", reason)
                if tool == "update_rule":
                    return self.rules.update(str(args.get("rule_id") or args.get("id", "")), args.get("text", ""), "IA", reason)
                if tool == "remove_rule":
                    return self.rules.remove(str(args.get("rule_id") or args.get("id", "")), "IA", reason)
                return self.settings_api.change(args.get("key", ""), args.get("value"), reason)

            # --- VM : développement ---
            if tool in ("vm_code", "vm_run"):
                if not self.vm:
                    return "VM non configurée."
                res = await asyncio.to_thread(self.vm.open_code if tool == "vm_code" else self.vm.run_command, **args)
                visible = tool == "vm_code" or args.get("visible", True) not in (False, "false", 0)
                if visible and self._vm_photos_on():   # photo automatique de ce que l'utilisateur verrait
                    cap = "Visual Studio Code ouvert" if tool == "vm_code" else f"Exécution : {str(args.get('command', ''))[:70]}"
                    await self._vm_photo(cap, on_event, quiet=True)
                return res
            if tool.startswith("vm_") and tool in VM_FULL_TOOLS:
                if not self.vm:
                    return "VM non configurée."
                if tool in ("vm_upload", "vm_download"):
                    ws = self.file_tools._safe_path(args.get("workspace_path", ""))
                    vm_path = args.get("vm_path", "")
                    if tool == "vm_upload":
                        return await asyncio.to_thread(self.vm.copy_to_vm, str(ws), vm_path)
                    r = await asyncio.to_thread(self.vm.copy_from_vm, vm_path, str(ws))
                    return f"Rapatrié dans ton workspace : {args.get('workspace_path')}" if r == "ok" else r
                method = getattr(self.vm, VM_FULL_TOOLS[tool])
                return await asyncio.to_thread(method, **args)

            # --- fichiers (workspace) ---
            if tool == "write_file":
                return (await asyncio.to_thread(self.file_tools.write_file, **args))
            if tool == "read_file":
                return (await asyncio.to_thread(self.file_tools.read_file, **args))
            if tool == "list_files":
                return (await asyncio.to_thread(self.file_tools.list_files, **args))
            if tool == "delete_file":
                return (await asyncio.to_thread(self.file_tools.delete_file, **args))
            if tool == "list_changes":
                h = getattr(self.file_tools, "history", None)
                return h.describe(**args) if h else "Historique désactivé."
            if tool == "show_change":
                h = getattr(self.file_tools, "history", None)
                return h.diff(**args) if h else "Historique désactivé."
            if tool == "undo_change":
                h = getattr(self.file_tools, "history", None)
                return (await asyncio.to_thread(h.undo, **args)) if h else "Historique désactivé."
            if tool == "read_lines":
                return (await asyncio.to_thread(self.file_tools.read_lines, **args))
            if tool == "edit_file":
                return (await asyncio.to_thread(self.file_tools.edit_file, **args))
            if tool == "search_files":
                return (await asyncio.to_thread(self.file_tools.search_files, **args))
            if tool == "tree":
                return (await asyncio.to_thread(self.file_tools.tree, **args))
            if tool == "move_file":
                return (await asyncio.to_thread(self.file_tools.move_file, **args))
            if tool == "copy_file":
                return (await asyncio.to_thread(self.file_tools.copy_file, **args))
            if tool == "make_dir":
                return (await asyncio.to_thread(self.file_tools.make_dir, **args))

            # --- développement Python ---
            if tool == "run_python_file":
                return (await asyncio.to_thread(self.shell_tools.run_python_file, **args))
            if tool == "run_tests":
                return (await asyncio.to_thread(self.shell_tools.run_tests, **args))
            if tool == "lint_python":
                return (await asyncio.to_thread(self.shell_tools.lint_python, **args))
            if tool == "format_python":
                return (await asyncio.to_thread(self.shell_tools.format_python, **args))

            # --- web ---
            if tool == "browser_agent":
                if not self.browser_agent:
                    return "Le navigateur IA n'est pas disponible."
                return await self.browser_agent(**args)
            if tool == "vm_status":
                if not getattr(self, "vm", None):
                    return "VM non configurée."
                st = await asyncio.to_thread(self.vm.status)
                return f"{await asyncio.to_thread(self.vm.brief)}. Vue en direct : {st.get('vnc_web_url') or 'disponible une fois démarrée'}"

            # --- plan visible ---
            if tool == "update_plan":
                raw = args.get("steps") or args.get("plan") or []
                if isinstance(raw, str):
                    raw = [l for l in raw.splitlines() if l.strip()]
                steps = []
                for it in raw[:20]:
                    if isinstance(it, dict):
                        st = str(it.get("status", "todo")).lower()
                        steps.append({"text": str(it.get("text") or it.get("step") or "")[:200],
                                      "status": st if st in ("todo", "doing", "done", "skipped") else "todo"})
                    else:
                        t = str(it).strip()
                        m = re.match(r"^[-*\d.)\s]*\[( |x|X|~|-)\]\s*(.+)$", t)
                        if m:
                            steps.append({"text": m.group(2)[:200], "status": {"x": "done", "X": "done", "~": "doing", "-": "skipped"}.get(m.group(1), "todo")})
                        else:
                            steps.append({"text": re.sub(r"^[-*\d.)\s]+", "", t)[:200], "status": "todo"})
                steps = [x for x in steps if x["text"]]
                if not steps:
                    return "Plan vide : donne une liste d'étapes."
                self._plan = steps
                if on_event:
                    await on_event("plan", {"steps": steps})
                done = sum(1 for x in steps if x["status"] in ("done", "skipped"))
                return f"Plan mis à jour : {done}/{len(steps)} étape(s) terminée(s). Continue l'étape suivante."

            # --- leçons apprises ---
            if tool == "learn_lesson":
                if not getattr(self, "lessons", None):
                    return "Leçons non disponibles."
                it = self.lessons.add(args.get("text", ""), args.get("category", "général"), "l'IA elle-même")
                return f"Leçon retenue : {it['text']}" if it else "Leçon trop courte : écris une règle complète."
            if tool == "list_lessons":
                items = self.lessons.list() if getattr(self, "lessons", None) else []
                return "\n".join(f"- [{i.get('category')}] {i['text']}" for i in items[:60]) or "Aucune leçon pour l'instant."

            if tool in ("run_challenges", "challenge_progress"):
                ch = getattr(self, "challenges", None)
                if not ch:
                    return "Défis non disponibles."
                if tool == "run_challenges":
                    ids = [str(x) for x in (args.get("ids") or [])]
                    if args.get("all_unsolved", True) and not ids:
                        ids = [i["id"] for i in ch.summary()["items"] if not i["solved"]]
                    return ch.start(ids, True)["result"]
                sm = ch.summary()
                failed = [i["title"] for i in sm["items"] if i["attempts"] and not i["solved"]]
                return (f"Niveau : {sm['title']} ({sm['xp']} XP). Réussis : {sm['solved']}/{sm['total']}. "
                        f"Taux récent : {sm['success_rate'] if sm['success_rate'] is not None else '–'} %. "
                        f"Ratés : {', '.join(failed) or 'aucun'}.")

            # --- outils exacts ---
            if tool in ("calculate", "convert_units", "currency", "weather", "world_time", "date_calc", "wikipedia"):
                from tools import utility_tools as U
                fn = getattr(U, tool)
                res = fn(**args)
                return await res if asyncio.iscoroutine(res) else res

            if tool == "price_check":
                from tools.prices import price_check
                return await asyncio.to_thread(price_check, **args)
            if tool == "web_search":
                return (await asyncio.to_thread(self.web_tools.web_search, **args))
            if tool == "fetch_page":
                return (await asyncio.to_thread(self.web_tools.fetch_page, **args))
            if tool == "list_links":
                return (await asyncio.to_thread(self.web_tools.list_links, **args))
            if tool == "browse_interact":
                return await self.web_tools.browse_interact(**args)

            # --- code / shell ---
            if tool == "run_python":
                return (await asyncio.to_thread(self.shell_tools.run_python, **args))
            if tool == "run_shell":
                return (await asyncio.to_thread(self.shell_tools.run_shell, **args))
            if tool == "run_code":
                return (await asyncio.to_thread(self.shell_tools.run_code, **args))
            if tool == "list_languages":
                return (await asyncio.to_thread(self.shell_tools.list_languages))

            # --- plugins ---
            if tool == "install_plugin_github":
                return (await asyncio.to_thread(self.plugins.install_from_github, **args))
            if tool == "call_plugin":
                args = dict(args)
                plugin_name = args.pop("name", None) or args.pop("plugin", None)
                if not plugin_name:
                    return "call_plugin : précise name (le nom du plugin)."
                return (await asyncio.to_thread(self.plugins.call, plugin_name, args.pop("arguments", None), **args))

            # --- auto-modification ---
            if tool == "read_own_file":
                return (await asyncio.to_thread(self.self_edit.read_own_file, **args)) if self.self_edit else "Auto-édition désactivée."
            if tool == "list_own_code":
                return (await asyncio.to_thread(self.self_edit.list_own_code)) if self.self_edit else "Auto-édition désactivée."
            if tool in ("modify_own_code", "edit_own_code", "rollback", "restart_server") and \
                    self.config_get and not self.config_get("autonomy.allow_self_code", True):
                return "L'utilisateur a désactivé l'auto-modification du code (Centre de contrôle)."
            if tool == "edit_own_code":
                return (await asyncio.to_thread(self.self_edit.edit_own_code, **args)) if self.self_edit else "Auto-édition désactivée."
            if tool == "self_edit_history":
                if not self.self_edit:
                    return "Auto-édition désactivée."
                return "\n".join(f"{h['time']} {h['path']} — {h['reason']} (sauvegarde {h['backup']})"
                                 + (" [en attente de redémarrage]" if h["pending"] else "") for h in self.self_edit.history()[:30]) or "Aucune."
            if tool == "modify_own_code":
                return (await asyncio.to_thread(self.self_edit.modify_own_code, **args)) if self.self_edit else "Auto-édition désactivée."
            if tool == "restart_server":
                return (await asyncio.to_thread(self.self_edit.restart_server)) if self.self_edit else "Auto-édition désactivée."
            if tool == "rollback":
                return (await asyncio.to_thread(self.self_edit.rollback, **args)) if self.self_edit else "Auto-édition désactivée."

            # --- tâches de fond ---
            if tool == "start_background_task":
                if not self.autonomous_runner:
                    return "Gestionnaire de tâches de fond non configuré."
                task_id = args.get("task_id") or f"task_{int(time.time())}"
                infinite = bool(args.get("infinite", False))
                r = self.autonomous_runner.start_task(task_id, args["goal"], infinite=infinite)
                if r.get("error"):
                    return r["error"]
                kind = "SANS LIMITE (jusqu'à ce que ce soit fini ou arrêté)" if infinite else "standard"
                return (f"Tâche de fond lancée (id: {task_id}, mode {kind}). Carnet de bord : "
                        f"_taches/{task_id}.md. Je te donnerai des nouvelles régulièrement.")
            if tool == "resume_task":
                r = self.autonomous_runner.resume_task(**args) if self.autonomous_runner else {"error": "indisponible"}
                return r.get("error") or f"Tâche {args.get('task_id')} reprise depuis son carnet de bord."
            if tool == "list_tasks":
                return json.dumps(self.autonomous_runner.list_tasks(), ensure_ascii=False) if self.autonomous_runner else "[]"
            if tool == "stop_task":
                ok = self.autonomous_runner.stop_task(**args) if self.autonomous_runner else False
                return "Arrêt demandé." if ok else "Tâche introuvable ou déjà terminée."

            # --- auto-modularité ---
            if tool == "create_tool":
                return (await asyncio.to_thread(self.tool_creator.create_tool, **args)) if self.tool_creator else "Créateur d'outils non configuré."
            if tool == "list_tools":
                return (await asyncio.to_thread(self.plugins.describe))
            if tool in ("test_tool", "update_tool", "delete_tool", "read_tool"):
                if not self.tool_creator:
                    return "Créateur d'outils non configuré."
                return await asyncio.to_thread(getattr(self.tool_creator, tool), **args)
            if tool == "install_package":
                return (await asyncio.to_thread(self.shell_tools.install_package, **args))

            # --- vision ---
            if tool == "read_image":
                return await self.vision.read_image(**args) if self.vision else "Outils vision non configurés."

            # --- mémoire ---
            if tool == "remember":
                if not self.memory:
                    return "Mémoire non configurée."
                if re.search(r"\[[^\]\d]{2,30}\]|<[^>]{2,30}>|\b(xxx|nom de l.utilisateur)\b", str(args.get("text") or ""), re.I) or tool_docs.small_talk(getattr(self, "_asked", "")):
                    return "ÉCHEC : l'utilisateur n'a rien dit de durable sur lui dans ce message. Ne retiens rien, réponds-lui simplement."
                return await self.memory.remember(**args)
            if tool == "recall":
                return await self.memory.recall(**args) if self.memory else "Mémoire non configurée."

            # --- routage multi-modèles ---
            if tool == "switch_model":
                return self.llm.set_active_role(**args)

            # --- RAG documentaire ---
            if tool == "make_video":
                vs = getattr(self, "video_studio", None)
                if not vs:
                    return "Studio vidéo indisponible."
                imgs = []
                for rel in (args.get("images") or [])[:40]:
                    try:
                        p = self.file_tools._safe_path(str(rel).replace("workspace/", "", 1))
                    except Exception:
                        continue
                    if Path(p).is_file():
                        imgs.append(Path(p))
                if on_event:
                    await on_event("thought", f"🎬 Montage de la vidéo ({len(imgs)} images)…")
                r = await vs.make(imgs, str(args.get("script") or ""), "edge" if not args.get("engine") else str(args["engine"]),
                                  str(args.get("voice") or ""), str(args.get("format") or "16:9"), None, True, str(args.get("title") or ""))
                if r.get("error"):
                    return "ÉCHEC : " + r["error"]
                self._turn_images = getattr(self, "_turn_images", []) + [(r["path"], "Vidéo")]
                return f"Vidéo prête ({r['duration']} s) et affichée à l'utilisateur : workspace/{r['path']}{r.get('note', '')}."
            if tool == "docs_search":
                lib = getattr(self, "library", None)
                if not lib:
                    return "Bibliothèque indisponible."
                res = await lib.search(str(args.get("query") or args.get("q") or ""), str(args.get("collection") or ""), int(args.get("k") or 6))
                return lib.format_for_ai(res)
            if tool == "index_document":
                return await self.doc_index.index_document(**args) if self.doc_index else "RAG documentaire non configuré."
            if tool == "search_documents":
                return await self.doc_index.search_documents(**args) if self.doc_index else "RAG documentaire non configuré."

            if tool == "spotify":
                sp = getattr(self, "spotify", None)
                if not sp or not sp.status().get("connected"):
                    return "Spotify n'est pas connecté (bouton Spotify du mini-lecteur dans l'interface)."
                return await sp.ai(str(args.get("action", "status")), str(args.get("query", "") or ""), args.get("value"))

            # --- PC : lecture de l'état et libération de mémoire (sans fermer de programme) ---
            if tool in ("system_status", "system_free_memory"):
                mon = getattr(self, "system", None)
                if not mon:
                    return "Moniteur système indisponible."
                if tool == "system_free_memory":
                    r = await asyncio.to_thread(mon.trim_memory)
                    return f"{r['result']} RAM rendue : {r['freed_h']}."
                d = await asyncio.to_thread(mon.snapshot, True)
                if d.get("error"):
                    return d["error"]
                ram, cat = d["ram"], d["ram"]["by_category_h"]
                lines = [f"Processeur : {d['cpu']['percent']} % ({d['cpu']['threads']} fils)",
                         f"RAM : {ram['used_h']} / {ram['total_h']} ({ram['percent']} %) — IA {cat['ia']}, système "
                         f"{cat['systeme']}, programmes lourds {cat['lourd']}, autres {cat['autre']}"]
                for g in d["gpu"]:
                    lines.append(f"Carte graphique : {g['name']}, {g['util']} %, {g['mem_used_mb']:.0f}/{g['mem_total_mb']:.0f} Mo, {g['temp']} °C")
                if d.get("disk"):
                    lines.append(f"Disque : {d['disk']['free_h']} libres")
                lines.append("Programmes les plus gourmands : " + ", ".join(
                    f"{g['label'] or g['name']} {g['memory_h']} [{g['category']}]" for g in d["processes"][:8]))
                return "\n".join(lines)

            # --- machine virtuelle ---
            if tool == "vm_start":
                return (await asyncio.to_thread(self.vm.start)) if self.vm else "VM non configurée."
            if tool == "vm_stop":
                return (await asyncio.to_thread(self.vm.stop)) if self.vm else "VM non configurée."
            if tool == "vm_click":
                return (await asyncio.to_thread(self.vm.click, **args)) if self.vm else "VM non configurée."
            if tool == "vm_move_mouse":
                return (await asyncio.to_thread(self.vm.move_mouse, **args)) if self.vm else "VM non configurée."
            if tool == "vm_type":
                return (await asyncio.to_thread(self.vm.type_text, **args)) if self.vm else "VM non configurée."
            if tool == "vm_key":
                return (await asyncio.to_thread(self.vm.key_press, **args)) if self.vm else "VM non configurée."
            if tool == "vm_open_app":
                if not self.vm:
                    return "VM non configurée."
                res = await asyncio.to_thread(self.vm.open_app, **args)
                if self._vm_photos_on():
                    await asyncio.sleep(2.0)   # le temps que la fenêtre s'affiche
                    await self._vm_photo(f"Lancé : {str(args.get('command', ''))[:60]}", on_event, quiet=True)
                return res
            if tool == "vm_snapshot":
                if not self.vm:
                    return "VM non configurée."
                r = await self._vm_photo(str(args.get("caption") or "Avancement dans la VM"), on_event)
                return r or "Impossible de capturer l'écran : la VM est-elle démarrée (vm_start) ?"
            if tool == "vm_look":
                if not self.vm:
                    return "VM non configurée."
                screenshot_b64 = await asyncio.to_thread(self.vm.screenshot)
                if not screenshot_b64:
                    return "Impossible de capturer l'écran — la VM est-elle démarrée (vm_start) ?"
                if self._vm_photos_on():   # la même capture sert de photo d'avancement pour l'utilisateur
                    await self._vm_photo(str(args.get("caption") or ""), on_event, b64=screenshot_b64, quiet=True)
                question = args.get("question", "Décris ce que tu vois à l'écran, avec les positions approximatives des éléments cliquables.")
                try:
                    return await self.llm.chat_with_images(question, [screenshot_b64])
                except Exception as e:
                    return f"Capture prise, mais erreur d'analyse vision : {e}"

            # --- email ---
            EMAIL_TOOLS = {"read_emails": "read_emails", "send_email": "send_email", "inbox_overview": "inbox_overview",
                           "list_emails": "list_emails", "search_emails": "search_emails", "read_email": "read_email",
                           "reply_email": "reply_email", "forward_email": "forward_email", "draft_email": "draft_email",
                           "mark_email": "mark_email", "move_email": "move_email", "delete_email": "delete_email",
                           "list_email_folders": "list_folders"}
            if tool in EMAIL_TOOLS:
                if not self.email:
                    return "E-mail non disponible."
                if tool in ("send_email", "reply_email", "forward_email"):
                    no = await self._ask_before(tool, args)
                    if no:
                        return no
                return await asyncio.to_thread(getattr(self.email, EMAIL_TOOLS[tool]), **args)

            # --- extensions : connecteurs API, MCP, skills ---
            if tool == "list_connectors":
                return self.connectors.describe() if self.connectors else "Connecteurs non configurés."
            if tool == "call_api":
                if not self.connectors:
                    return "Connecteurs non configurés."
                no = await self._ask_before(tool, args)
                return no or await asyncio.to_thread(self.connectors.call, **args)
            if tool == "list_mcp_tools":
                return (await asyncio.to_thread(self.mcp.list_tools, **args)) if self.mcp else "MCP non configuré."
            if tool == "call_mcp_tool":
                if not self.mcp:
                    return "MCP non configuré."
                try:
                    no = await self._ask_before(tool, args)
                    if no:
                        return no
                    return await asyncio.to_thread(self.mcp.call, args.get("server", ""), args.get("tool", ""),
                                                   args.get("arguments") or {})
                except Exception as e:
                    return f"Erreur MCP : {e}"
            if tool == "list_skills":
                if not self.skills:
                    return "Skills non configurés."
                items = self.skills.list()
                return "\n".join(f"- {x['name']} ({'actif' if x['enabled'] else 'désactivé'}) : {x['description']}"
                                 for x in items) or "Aucun skill."
            if tool == "use_skill":
                return self.skills.use(**args) if self.skills else "Skills non configurés."
            if tool in ("create_skill", "update_skill"):
                if not self.skills:
                    return "Skills non configurés."
                return self.skills.save(args.get("name", ""), args.get("description", ""),
                                        args.get("instructions") or args.get("body", ""), True)

            # --- programmes longue durée ---
            if tool in ("start_process", "process_logs", "stop_process"):
                if not self.processes:
                    return "Gestion des programmes non configurée."
                return await asyncio.to_thread(getattr(self.processes, tool), **args)
            if tool == "list_processes":
                return json.dumps(self.processes.list_processes(), ensure_ascii=False) if self.processes else "[]"

            # --- auto-gestion : routines ---
            if tool == "schedule_routine":
                return self.routines.add_routine(**args) if self.routines else "Routines non configurées."
            if tool == "list_routines":
                return json.dumps(self.routines.list_routines(), ensure_ascii=False) if self.routines else "[]"
            if tool == "remove_routine":
                return self.routines.remove_routine(**args) if self.routines else "Routines non configurées."

            # --- gestion des modèles ---
            if tool == "list_models":
                return json.dumps(await self.llm.list_models(), ensure_ascii=False)
            if tool == "pull_model":
                return await self.llm.pull_model(args["name"])
            if tool == "assign_model":
                return self.llm.set_role_model(**args)

            return _unknown_tool(tool)
        except TypeError as e:
            doc = tool_docs.signature(tool)
            lack = re.findall(r"'(\w+)'", str(e)) if "missing" in str(e) else []
            return f"Arguments invalides pour {tool} : {e}" + (f"\nSignature attendue : {doc}" if doc else "") + \
                (f"\nIl manque {', '.join(lack)}. Exemple de forme :\n{tool_docs.call_text(tool, {**(args or {}), **{k: '…' for k in lack}})}" if lack else "") + "\nCorrige les arguments et réessaie."
        except Exception as e:
            return (f"Erreur lors de l'exécution de {tool} : {e}\n"
                    "Analyse la cause, puis réessaie autrement (autres arguments, autre outil) ; ne répète pas exactement le même appel.")

    def behavior_prefs(self, message: str = "") -> str:
        """Réglages de comportement choisis par l'utilisateur (Réglages → Intelligence de l'IA). Rien ici ne change d'un message à l'autre :
        le moteur garde ainsi le début de la consigne en mémoire et répond plus vite."""
        get = (lambda k, d=None: self.config_get(k, d)) if self.config_get else (lambda k, d=None: d)
        lines = [PERSONALITIES.get(str(get("chat.personality", "equilibre")), "")]
        try:
            if getattr(self, "personas", None) and not getattr(self, "guest", False):
                lines.append(self.personas.prompt().strip())
        except Exception:
            pass
        lines.append("LANGUE : réponds toujours en français, quelle que soit la langue du message." if str(get("chat.language", "auto")) == "francais"
                     else "LANGUE : réponds dans la langue du message (français par défaut).")
        lines.append({"non": "ÉMOJIS : aucun.", "peu": "ÉMOJIS : quelques-uns, bien placés.",
                      "beaucoup": "ÉMOJIS : volontiers, pour rendre tes réponses vivantes."}.get(str(get("chat.emojis", "auto")), ""))
        if get("agent.confirm_risky", True):
            lines.append("PRUDENCE : avant de supprimer ou d'écraser ce qui n'est pas à toi, d'envoyer un message ou un e-mail, de publier, "
                         "d'acheter ou de payer, demande avec ask_user en disant exactement ce qui va se passer.")
        if get("agent.auto_remember", True):
            lines.append("MÉMOIRE : quand il t'apprend lui-même quelque chose de durable sur lui, garde-le avec remember, sans en faire un sujet. N'invente jamais un souvenir.")
        if get("agent.show_sources", True):
            lines.append("SOURCES : une information tirée du web se termine par une courte liste « Sources : » avec les liens.")
        if get("chat.followups", True) and not tool_docs.is_gesture(message):      # après « mets en pause », rien à proposer
            lines.append("SUITE : après une réponse qui appelle une suite, ajoute une dernière ligne avec 2 ou 3 demandes qu'il pourrait te faire ensuite, écrites comme "
                         "s'il les tapait, entre balises. Pour une recette de crêpes, ce serait : <suivi>Et sans œufs ? | Une garniture salée | Combien de temps au frigo ?</suivi>")
        body = "\n".join(f"- {x}" for x in lines if x)
        return f"\nRÉGLAGES DE L'UTILISATEUR (à respecter)\n{body}\n" if body else ""

    def moment(self) -> str:
        """Ce qui change à chaque message : la date, l'humeur, les émotions."""
        now = time.localtime()
        days = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
        lines = [f"Nous sommes le {days[now.tm_wday]} {time.strftime('%d/%m/%Y', now)}, il est {time.strftime('%H:%M', now)}."]
        try:
            pid = self.personas.list().get("active", "nyx") if getattr(self, "personas", None) else "nyx"
            eff = self.companion_settings.effective({"persona": pid})["values"] if getattr(self, "companion_settings", None) else {}
            if eff.get("feel.words", True) and not getattr(self, "guest", False):      # « Les émotions changent ses mots »
                if getattr(self, "mood", None):
                    lines.append(self.mood.prompt().strip())
                if getattr(self, "emotions", None):
                    lines.append(self.emotions.prompt(pid, int(eff.get("feel.expressiveness", 6))))
        except Exception:
            pass
        return "\n".join(lines)

    ABOUT_ITSELF = re.compile(r"\b(modeles?|ollama|installe\w*|dossier|config\w*|journa\w*|logs?|version|qui (es|t.a)|tu (es|tournes|fonctionnes)|tes capacites|que sais[- ]tu|"
                              r"peux[- ]tu faire|cr[ee]e?e? par|vram|contexte|cles? d.?api|noctys\w*)\b")

    def runtime_facts(self, message: str = "") -> str:
        """Ce que l'IA sait VRAIMENT de son installation : sans ça, elle inventait des chemins et des commandes Linux pour décrire une app Windows.
        Les détails (dossiers, rôles des modèles) ne sont joints que si la demande parle d'elle."""
        model = str(self.llm.resolve_model())
        try:
            offline = bool(self.offline())
        except Exception:
            offline = False
        out = (f"\nSUR TOI (faits exacts, n'invente rien d'autre)\n- NoctysAI est une application installée sur le PC de l'utilisateur ({os_name()}), créée avec Claude et promptée par imnoctys. "
               + ("Le mode hors ligne est activé : pas d'Internet pour l'instant." if offline else "Tu as accès à Internet.")
               + " Tu as une mémoire à long terme, des fichiers, une sandbox de code, un PC virtuel, un corps 3D et une voix.\n")
        if not self.ABOUT_ITSELF.search(tool_docs.plain(message)):
            return out
        roles = ", ".join(f"{r} = {m}" for r, m in (self.llm.models or {}).items() if m)
        root = Path(__file__).resolve().parent.parent
        return out + (
            "- Tu sais : chercher sur le web avec les sources ; écrire, lancer et tester du code ; créer et modifier des fichiers ; agir sur son PC (son, fenêtres, "
            "applications) ; piloter un PC virtuel ; lire et écrire ses e-mails s'il a branché sa boîte ; faire des rappels ; retenir ce qu'il te dit et retrouver vos "
            "anciennes conversations ; lire des images et des documents ; créer des images et des vidéos ; travailler en arrière-plan ; changer de thème, de voix et de corps 3D.\n"
            f"- Modèle actif : {model}" + (" (EN LIGNE : tes messages partent chez ce fournisseur)" if model.startswith("api:") else f", sur ce PC avec Ollama ({self.llm.base_url})")
            + f". Rôles : {roles or 'général seulement'}. Changer de modèle : onglet Modèles ; modèles en ligne : Modèles → Par API (tu ne vois jamais les clés).\n"
            f"- Dossier : {root} ; réglages : config.yaml ; journaux : logs ; interface : http://127.0.0.1:8787.\n")

    async def run(self, user_message: str, history: list[dict], on_event, quality_mode: bool = False,
                  mode: str | None = None, think_level: str | None = None, plan: bool = False):
        """
        on_event(type, payload) est appelé en temps réel :
          - ("thought", texte)       -> texte produit par le modèle (réflexion, pas la réponse finale)
          - ("tool_start", {...})    -> l'agent s'apprête à exécuter un outil
          - ("tool_result", {...})   -> résultat de l'outil
          - ("stream_start", None)   -> début d'une réponse finale streamée token par token
          - ("stream_chunk", texte)  -> un fragment de la réponse finale à ajouter à l'affichage
          - ("stream_end", None)     -> fin du streaming (la réponse affichée est déjà complète)
          - ("final", texte)         -> réponse finale envoyée d'un bloc (mode qualité, ou cas limites)

        quality_mode=True ajoute un second passage de vérification avant d'envoyer la réponse finale
        (plus lent, pas de streaming en direct — à activer au cas par cas, pas par défaut).
        """
        self._turn_images = []
        self._turn_vm_photos = []
        self._asked = user_message
        if quality_mode and not mode:
            mode = "ultra"
        if mode not in MODES:
            mode = self.settings_api.default_mode() if self.settings_api else "auto"
            mode = mode if mode in MODES else "auto"
        cfg = MODES[mode]
        think = cfg["think"]
        if mode == "auto":
            think = (self.llm.think if self.llm.think is not None else True) if needs_reasoning(user_message) else False
        quality_mode = cfg["critique"]
        max_steps = cfg["max_steps"]
        try:
            max_steps = max(1, round(max_steps * float(self.config_get("agent.step_factor", 1.0) if self.config_get else 1.0)))
        except (TypeError, ValueError):
            pass
        # Bouton « Réflexion » de la barre de saisie : il l'emporte sur le mode (coupée / rapide / basique / longue)
        think_hint = ""
        think_limit = 40000 if mode == "ultra" else 9000      # caractères : au-delà, on arrête la réflexion et on demande la réponse
        if think_level == "off" and mode != "ultra":   # Ultra réfléchit toujours
            think = False
        elif think_level in THINK_LEVELS:
            think = THINK_LEVELS[think_level]["think"]
            think_hint = THINK_LEVELS[think_level]["hint"]
            think_limit = THINK_LEVELS[think_level]["limit"]
        if think:
            # La réflexion s'affiche dans la conversation : elle doit être lisible par l'utilisateur
            think_hint += ("\n\nTA RÉFLEXION (affichée à l'utilisateur comme une liste d'étapes) : réfléchis en français, "
                           "par étapes numérotées, une idée par étape, une étape par ligne :\n"
                           "1. Ce que l'utilisateur veut vraiment.\n2. Ce que je sais / ce qui me manque.\n"
                           "3. Les pistes possibles et la meilleure.\n4. Les pièges à éviter.\n5. Le plan de ma réponse.\n"
                           "(Adapte le nombre d'étapes à la difficulté ; ne répète pas la question.)")
        # Bouton « Plan » : d'abord un plan à valider, aucune action
        plan_hint = PLAN_FIRST_PROMPT if plan else ""
        if plan:
            max_steps = 1
        await on_event("mode", {"mode": mode, "think": think, "think_level": think_level, "plan": plan})

        user_style = ""
        try:
            user_style = str((self.config_get("chat.user_prompt", "") if self.config_get else "") or "").strip()
        except Exception:
            user_style = ""
        try:
            who = "" if getattr(self, "guest", False) else (self.user_profile.prompt() if getattr(self, "user_profile", None) else "")
        except Exception:
            who = ""
        # D'abord ce qui ne change jamais, puis ce qui change rarement : le moteur ne relit que la fin. La notice d'une famille d'outils
        # n'est jointe que si la demande en parle. La date, l'humeur et les souvenirs viennent tout à la fin de la consigne : collés au message,
        # un petit modèle leur répondait à la place de la demande.
        last = [m for m in history if m.get("role") == "user"][-1:]
        before = last[0].get("content", "") if last else ""
        system_prompt = (tool_docs.BASE + tool_docs.INDEX + tool_docs.ANSWER + self.runtime_facts(user_message) + self.behavior_prefs(user_message) + who
                         + (self.project_context() if callable(getattr(self, "project_context", None)) else "")
                         + (f"\n\nCONSIGNES PERSONNELLES DE L'UTILISATEUR (à suivre dans toutes tes réponses, elles priment sur "
                            f"le style par défaut) :\n{user_style}\n" if user_style else "")
                         + (self.rules.prompt_section() if self.rules else "")
                         + (self.skills.prompt_section() if self.skills else "")
                         + f"\n\n{cfg['prompt']}\n" + ("" if plan else tool_docs.tools_text(user_message, before)))
        history = await self._fit_history(history, on_event, len(system_prompt))
        messages = [{"role": "system", "content": system_prompt}] + history + [{"role": "user", "content": user_message, "_pin": True}]

        # Rappel automatique combiné : mémoire de notes + documents indexés (RAG). Ce sont de simples
        # recherches par similarité (un embedding + un cosinus), pas des appels au LLM : ça enrichit le
        # contexte sans coût de latence perceptible.
        context_blocks = []
        lessons = self.lessons.prompt_section(user_message).strip() if getattr(self, "lessons", None) and not plan else ""
        done = self._last_actions.get(self._conversation()) or []
        pa = getattr(self, "pc_actions", None)
        if pa and getattr(pa, "control_active", None) and pa.control_active():
            context_blocks.append("MODE CONTRÔLE DU PC ACTIF (activé par l'utilisateur, Échap l'arrête) : pour ce qu'il demande sur son PC "
                                  "(fenêtres, applis, musique, volume, navigateur, fichiers), agis directement avec pc_windows / pc_action, "
                                  "sans demander de confirmation, puis dis en une phrase ce que tu as fait.")
        if self.memory and self.auto_recall_memory:
            try:
                mem = "" if getattr(self, "guest", False) else await self.memory.auto_recall_context(user_message)
            except Exception:
                mem = ""
            if mem:
                context_blocks.append(f"Souvenirs pertinents de sessions précédentes :\n{mem}")
            try:
                pins = "" if getattr(self, "guest", False) else self.memory.pinned_context()
            except Exception:
                pins = ""
            if pins:
                context_blocks.append(f"À toujours garder en tête (souvenirs épinglés par l'utilisateur) :\n{pins}")
        lib = getattr(self, "library", None)
        if lib and lib.meta().get("active"):
            try:
                found = [r for r in await lib.search(user_message, lib.meta()["active"], 4) if r["score"] >= 0.35]
                if found:
                    context_blocks.append("Extraits de la bibliothèque active (cite-les [n] avec nom et page) :\n" + lib.format_for_ai(found))
            except Exception:
                pass
        if self.doc_index:
            try:
                docs = await self.doc_index.auto_recall(user_message)
            except Exception:
                docs = ""
            if docs:
                context_blocks.append(f"Extraits pertinents de documents indexés :\n{docs}")
        # Skill adapté chargé d'office (correspondance de mots, instantanée) : l'IA suit la bonne méthode
        # même si elle n'a pas pensé à appeler use_skill
        # Demande à faire DANS la VM : état en direct + méthode sûre, pour qu'elle agisse sans hésiter
        if getattr(self, "vm", None) and VM_INTENT.search(user_message or ""):
            try:
                vm_state = await asyncio.wait_for(asyncio.to_thread(self.vm.brief), timeout=8)
            except Exception:
                vm_state = "état inconnu"
            await on_event("thought", f"Demande pour la machine virtuelle — {vm_state}")
            await on_event("vm_active", {"state": vm_state})
            context_blocks.append(VM_GUIDE.format(state=vm_state))
        if self.offline():
            context_blocks.append(OFFLINE_NOTE)
        elif WEB_INTENT.search(user_message or "") and not plan:
            await on_event("thought", "Demande sur un site web : je choisis entre recherche, navigateur IA et navigateur de la VM.")
            context_blocks.append(WEB_GUIDE)
        skill_block = ""
        if self.skills and not plan:
            try:
                sk = self.skills.match(user_message)
            except Exception:
                sk = None
            if sk:
                full = self.skills.get(sk["name"]) or {}
                body = (full.get("body") or "").strip()
                if body:
                    await on_event("thought", f"Méthode chargée automatiquement : skill « {sk['name']} »")
                    skill_block = (f"MÉTHODE RECOMMANDÉE pour cette demande (skill « {sk['name']} », déjà chargé — "
                                   f"suis-la si elle correspond, sinon ignore-la) :\n{body[:3500]}")
        if context_blocks:
            combined = "\n\n".join(context_blocks)
            await on_event("thought", f"[Contexte rappelé automatiquement]\n{combined}")
        if skill_block:
            context_blocks.append(skill_block)
        # Assistant du domaine (e-mail, code, musique…) : ses consignes, et son modèle s'il en a un
        assistant = None
        if getattr(self, "assistants", None) and not plan:
            try:
                assistant = self.assistants.match(user_message)
            except Exception:
                assistant = None
            if assistant and assistant.get("instructions"):
                context_blocks.append(f"CONSIGNES DE L'UTILISATEUR POUR « {assistant['name']} » :\n{assistant['instructions']}")
        if lessons:
            context_blocks.append(lessons)
        if done:
            context_blocks.append("Tes dernières actions dans cette conversation (outil → résultat) :\n" + "\n".join(done[-6:]))
        messages[0]["content"] += ("\nEN CE MOMENT (ajouté par NoctysAI : sers-t'en si c'est utile, sans en parler)\n" + "\n\n".join([self.moment(), *context_blocks]) + "\n"
                                   + ("" if plan else tool_docs.examples_for(user_message)) + think_hint + plan_hint)

        # Routage automatique vers le modèle spécialisé adapté (coder/general), sans appel
        # supplémentaire : appliqué seulement sur le premier message de l'utilisateur (les étapes
        # suivantes, après résultats d'outils, restent sur le modèle actif habituel).
        first_call_model = self.llm.resolve_model(self.llm.pick_role_for_message(user_message))
        # Choix automatique (réglage) : le meilleur modèle installé pour ce type de demande, gardé pour
        # toutes les étapes de cette réponse (pas de rechargement au milieu)
        auto_pick = None
        if getattr(self, "auto_model", None):
            try:
                auto_pick = await self.auto_model(user_message)
            except Exception:
                auto_pick = None
            if auto_pick:
                first_call_model = auto_pick
                await on_event("thought", f"[Choix automatique du modèle] {auto_pick} : le mieux noté de tes modèles "
                                          "installés pour ce type de demande, et il tient sur ta carte graphique.")

        # Le mode choisi (Rapide / Auto / Ultra) choisit aussi son modèle : rapide ET intelligent pour Rapide,
        # le plus fort pour Ultra (sauf si le choix automatique par demande a déjà tranché)
        if not auto_pick and getattr(self, "mode_model", None):
            try:
                mm, why = await self.mode_model(mode or "auto")
            except Exception:
                mm, why = None, ""
            if mm and not (mm.startswith("api:") and self.offline()):
                first_call_model = auto_pick = mm
                await on_event("thought", f"[Mode {mode}] modèle {mm} : {why}.")
                await on_event("mode_model", {"mode": mode, "model": mm, "why": why})

        if assistant:
            chosen = assistant.get("model") or ""
            if chosen and (not chosen.startswith("api:") or not self.offline()):
                first_call_model = auto_pick = chosen
                await on_event("thought", f"[Assistant « {assistant['name']} »] modèle {chosen}, choisi pour ce domaine.")
            await on_event("assistant", {"id": assistant["id"], "name": assistant["name"], "model": chosen, "why": assistant.get("why", "")})

        call_counts: dict[str, int] = {}
        done_calls: dict[str, str] = {}      # appels réussis pour cette demande, avec leur résultat
        stale, last_file, refused = 0, "", False
        REFUSED_NOW.set(set())
        worked: list[str] = []      # outils qui ont réussi, ou non, pendant cette réponse
        pc_done: list[str] = []     # actions faites sur le PC pour cette demande
        failed: list[str] = []
        truth_asked = False
        for step in range(max_steps):
            model_override = first_call_model      # le même du début à la fin : en changer au milieu obligerait à recharger la carte graphique

            thoughts: list[str] = []

            async def show_thinking(text, thoughts=thoughts):
                thoughts.append(text)
                await on_event("thinking_chunk", text)

            note: dict = {}
            if quality_mode:
                response = await self.llm.chat(messages, model=model_override, think=think,
                                               options_override=cfg["options"], on_thinking=show_thinking)
                streaming_live = False
            else:
                buffer = ""
                streaming_live = None
                sent = 0  # nombre de caractères déjà affichés

                async for chunk in self.llm.stream_chat(messages, model=model_override, on_thinking=show_thinking,
                                                        think=think, options_override=cfg["options"], think_limit=think_limit, note=note):
                    buffer += chunk
                    if streaming_live is None and len(buffer) >= STREAM_DECISION_THRESHOLD:
                        streaming_live = not _STARTS_CALL.match(buffer)
                        if streaming_live:
                            await on_event("stream_start", None)
                    if streaming_live:
                        # On n'affiche jamais un appel d'outil brut : on s'arrête juste avant "<tool_call",
                        # et on retient la fin du texte tant qu'elle pourrait être le début de cette balise.
                        cut = safe_stream_cut(buffer)
                        if cut > sent:
                            await on_event("stream_chunk", buffer[sent:cut])
                            sent = cut
                response = buffer
                if streaming_live is None:
                    # Réponse plus courte que le seuil : rien n'a été affiché, on l'enverra d'un bloc.
                    streaming_live = False
                elif streaming_live and sent < len(response) and "<tool_call" not in response:
                    await on_event("stream_chunk", response[sent:])  # reste retenu par précaution
                if note.get("loop"):
                    response = unloop(response, note["loop"])
                    await on_event("thought", "Le modèle répétait la même chose en boucle : je l'ai arrêté.")

            if RAW_LOG:
                with open(RAW_LOG, "a", encoding="utf-8") as f:
                    f.write(f"\n=== étape {step + 1}, {model_override}, réflexion {len(''.join(thoughts))} caractères ===\n{''.join(thoughts)[-600:]}\n--- réponse ---\n{response}\n")
            tool_call = self.extract_tool_call(response)
            if plan and tool_call:
                # Mode plan : on n'exécute rien, même si le modèle tente un outil
                tool_call = None
                response = response[: response.find(TOOL_TAG)].strip() or "Voici mon plan : (le modèle a voulu agir tout de suite ; redemande le plan)."

            if not tool_call and TOOL_TAG in response and step < max_steps - 1:
                if streaming_live:
                    await on_event("stream_end", None)
                await on_event("thought", "[Appel d'outil mal formé — je le corrige]")
                messages.append({"role": "assistant", "content": response})
                messages.append({"role": "user", "content": (
                    "Ton appel d'outil est illisible. Renvoie-le en entier, exactement à ce format :\n"
                    "<tool_call>\n<function=NOM_OUTIL>\n<parameter=NOM_ARGUMENT>\nvaleur, telle quelle\n</parameter>\n</function>\n</tool_call>")})
                continue

            if not tool_call and not getattr(self, "_refusal_retried", False) and step < max_steps - 1 and not worked and not failed and _looks_like_refusal(response):
                # Modèle sans filtre qui refuse quand même (souvent une base mal « abliterated ») : un seul nouvel essai,
                # en rappelant les consignes. Les deux limites du prompt système restent en vigueur.
                self._refusal_retried = True
                if streaming_live:
                    await on_event("stream_reset", None)   # efface le refus déjà affiché
                await on_event("thought", "Refus inutile détecté : je redemande une réponse directe.")
                messages.append({"role": "assistant", "content": response})
                messages.append({"role": "user", "content": (
                    "Tu viens de refuser ou de moraliser alors que tes consignes te demandent de répondre directement, "
                    "sans sermon ni avertissement, y compris sur les sujets adultes, sombres, crus ou controversés. "
                    "Réponds maintenant à la demande, complètement. (Tes deux seules limites restent : armes capables de "
                    "tuer en masse, contenu sexuel impliquant des mineurs.)")})
                continue

            missing = "" if tool_call or plan else truth_check.unfounded(user_message, response, worked, failed, self.offline())
            if missing and not truth_asked and step < max_steps - 1:
                # « La musique est en pause » sans avoir appelé l'outil : la réponse est effacée, l'IA agit vraiment ou dit que c'est impossible
                truth_asked = True
                if streaming_live:
                    await on_event("stream_reset", None)
                await on_event("thought", f"Réponse sans preuve (l'outil {missing} n'a pas " + ("réussi" if failed else "servi") + ") : je redemande de le faire vraiment.")
                messages.append({"role": "assistant", "content": response[:300]})
                messages.append({"role": "user", "content": truth_check.nudge(missing, failed, refused)})
                continue
            if missing:
                response = response.rstrip() + truth_check.WARNING
                if streaming_live:
                    await on_event("stream_chunk", truth_check.WARNING)

            if not tool_call:
                self._refusal_retried = False
                final_text = response
                check = str(self.config_get("chat.self_check", "auto") if self.config_get else "auto")
                if not quality_mode and not plan and (check == "always" or (
                        check == "auto" and mode != "rapide" and needs_reasoning(user_message)
                        and len(final_text) >= SELF_CHECK_MIN_CHARS)):
                    quality_mode = True
                if quality_mode:
                    if streaming_live:
                        await on_event("stream_end", None)   # le brouillon est déjà affiché : on le remplacera
                    await on_event("thought", "Relecture de la réponse avant envoi : exactitude, clarté, rien d'oublié…")
                    draft = final_text
                    try:
                        critique_prompt = CRITIQUE_PROMPT.format(question=user_message, draft=final_text)
                        checked = await self.llm.chat([{"role": "user", "content": critique_prompt}], think=False)
                        if checked and len(checked.strip()) > min(80, len(draft) // 3):
                            final_text = checked.strip()
                    except Exception:
                        pass  # on garde le brouillon si la vérification échoue
                    if streaming_live:
                        if final_text != draft:
                            await on_event("final_replace", final_text)
                    else:
                        await on_event("final", final_text)
                elif streaming_live:
                    await on_event("stream_end", None)
                    if note.get("loop"):
                        await on_event("final_replace", final_text)      # sans les répétitions déjà affichées
                else:
                    await on_event("final", final_text)
                # Images créées pendant cette réponse : ajoutées à la fin (elles restent dans l'historique)
                imgs = [(pth, pr) for pth, pr in getattr(self, "_turn_images", []) if pth not in final_text]
                shots = [(pth, cap) for pth, cap in getattr(self, "_turn_vm_photos", []) if pth not in final_text]
                if imgs or shots:
                    final_text = final_text.rstrip() + "".join(f"\n\n![{pr[:80].replace(']', ' ')}]({pth})" for pth, pr in imgs)
                    if shots:   # au plus 8 photos : la première, les dernières (le résultat compte le plus)
                        keep = shots if len(shots) <= 8 else [shots[0]] + shots[-7:]
                        final_text += "\n\n**Avancement dans la VM** (" + str(len(shots)) + " photo" + ("s" if len(shots) > 1 else "") + ")\n" + \
                            "".join(f"\n![{cap[:80].replace(']', ' ')}]({pth})\n*{cap}*\n" for pth, cap in keep)
                    await on_event("final_replace", final_text)
                stats = getattr(self.llm, "last_stats", None)
                if stats:
                    await on_event("stats", {**stats, "steps": step + 1, "mode": mode})
                return final_text

            if streaming_live:
                # Une phrase, puis un appel d'outil : ce début est souvent une réponse devinée avant d'avoir vérifié (« 108 € », puis calculate).
                # Il quitte la conversation et rejoint les étapes.
                await on_event("stream_reset", None)
            pre_text = response[: response.find(TOOL_TAG)].strip() if TOOL_TAG in response else ""
            if pre_text:
                await on_event("thought", pre_text)

            # Un ou plusieurs appels d'outils (4 au plus par tour), exécutés dans l'ordre
            calls = extract_tool_calls(response) or [tool_call]
            blocks = []
            for idx, (tool, args) in enumerate(calls):
                args = complete(tool, args or {}, last_file)
                await on_event("tool_start", {"tool": tool, "args": args, "say": tool_say(tool, args)})
                change_before = self.last_change_id()
                t0 = time.time()
                # Garde-fou anti-boucle : le même appel exact une 3e fois n'est pas relancé
                sig = tool + json.dumps(args, sort_keys=True, ensure_ascii=False, default=str)[:2000]
                call_counts[sig] = call_counts.get(sig, 0) + 1
                if sig in done_calls and not may_repeat(tool, args):
                    stale += 1
                    result = f"Déjà fait pour cette demande, avec ce résultat :\n{done_calls[sig][:1500]}\nN'appelle plus cet outil : réponds maintenant."
                elif call_counts[sig] >= 3:
                    stale += 1
                    result = ("Appel identique déjà fait deux fois avec le même résultat : il n'est pas relancé. "
                              "Change d'approche (autre outil, autres arguments) ou réponds avec ce que tu as déjà.")
                elif drifts(user_message, tool, next((w for w in worked if w in ACTS), "")):
                    stale += 1
                    result = "Pas lancé : la demande est déjà faite, et cet appel n'a rien à voir avec elle. Réponds maintenant en une phrase, sans autre appel."
                elif undoes(user_message, tool, args, pc_done):
                    result = f"Pas fait : ça annulerait « {undoes(user_message, tool, args, pc_done)} », que tu viens de faire pour cette même demande."
                else:
                    result = await self.call_tool(tool, args, on_event)
                secs = time.time() - t0
                ok = not tool_failed(result, tool)
                if ok and tool == "pc_action" and not str(result).startswith("Pas fait"):
                    pc_done.append(str((args or {}).get("action")))
                (worked if ok else failed).append(tool)
                refused = not ok and bool(_REFUSED.match(str(result)))
                if ok:
                    done_calls.setdefault(sig, str(result))
                    if tool in ("write_file", "edit_file"):
                        last_file = str(args.get("relative_path") or args.get("path") or last_file)
                self._note_action(tool, args, result, ok)
                await on_event("tool_result", {"tool": tool, "result": result, "ok": ok, "secs": round(secs, 2)})
                if callable(getattr(self, "on_tool_logged", None)):
                    try:
                        self.on_tool_logged(tool, ok, secs)
                    except Exception:
                        pass
                await self.emit_file_diff(change_before, on_event)
                blocks.append(frame_result(tool, args, result, ok, secs, idx + 1 if len(calls) > 1 else 0))

            messages.append({"role": "assistant", "content": response})
            left = max_steps - step - 1
            budget = (f"\n\n[Il te reste {left} étape(s) : termine l'essentiel et prépare ta réponse finale.]"
                      if 0 < left <= 2 and max_steps > 3 else "")
            messages.append({"role": "user", "content": "\n\n".join(blocks) + budget})
            if stale >= 2:
                break

        # Limite d'étapes atteinte : plutôt que d'abandonner, on rédige la meilleure réponse avec ce qui a été trouvé
        await on_event("thought", "Les mêmes appels reviennent : j'ai déjà tout ce qu'il faut, je rédige la réponse." if stale >= 2
                       else "Limite d'étapes atteinte : je rédige la meilleure réponse avec ce que j'ai trouvé.")
        try:
            final = await self.llm.chat(messages + [{"role": "user", "content": (
                "Tu as déjà les résultats, plus haut. N'appelle plus aucun outil : donne maintenant la réponse finale à la demande, avec ces résultats." if stale >= 2 else
                "Tu as atteint la limite d'étapes pour cette réponse. N'appelle plus aucun outil. Rédige maintenant la "
                "meilleure réponse finale possible à partir de ce que tu as déjà obtenu, puis termine par une courte "
                "section « Ce qui reste à faire » (et propose de continuer en tâche de fond si c'est long).")}], think=False)
            final = (final or "").split("<tool_call")[0].strip()
        except Exception:
            final = ""
        if not final:
            final = ("Cette demande demande plus d'étapes que ce que je peux faire en direct — "
                     "je te suggère de la relancer comme tâche de fond (je peux le faire si tu confirmes).")
        await on_event("final", final)
        return final


# ---------- Sûreté : journal d'activité de l'IA et mode invité (autour de chaque outil) ----------
# D'où vient la demande en cours : "" = du PC, "discuter" = d'un téléphone sans télécommande, "complet" = d'un téléphone qui l'a.
# Une variable de contexte et non un attribut de l'agent : le PC et le téléphone peuvent écrire en même temps sans échanger leurs droits.
REMOTE = contextvars.ContextVar("noctys_remote", default="")
# Avec la télécommande : musique, fenêtres, code dans la sandbox, VM, fichiers de l'IA. Toujours sur le PC : comptes, coffre, e-mails, réglages, code de NoctysAI
REMOTE_BLOCKED = re.compile(r"^(account_|vault_|email_|mail_|change_setting|add_rule|update_rule|remove_rule|self_edit|edit_own|modify_own|write_own|restart_server|rollback|create_tool|update_tool|"
                            r"delete_tool|install|market_install|market_uninstall|market_from_link|theme_install|companion_setting|set_user_profile|web_save_api_key)")
# Mode invité : une liste de ce qui est PERMIS. Tout le reste (mémoire, anciennes conversations, comptes, e-mails, documents, services branchés, PC) est coupé.
GUEST_ALLOWED = re.compile(r"^(tool_help|ask_user|update_plan|research|web_search|fetch_page|price_check|wikipedia|weather|world_time|date_calc|calculate|convert_units|currency|"
                           r"run_python|run_code|list_languages|generate_image|avatar_animate|avatar_expression|set_emotion|room_do)$")
# Un téléphone qui peut seulement discuter : pareil, plus ce qui se lit sans rien changer sur le PC
CHAT_ALLOWED = re.compile(r"^(remember|recall|conversation_search|conversation_read|remind_me|list_reminders|cancel_reminder|read_file|read_lines|read_image|list_files|tree|search_files|docs_search|"
                          r"search_documents|list_models|system_status|theme_list|theme_apply|theme_create|list_tasks|list_routines|list_rules|list_skills|use_skill|list_tools|get_settings|notify_user|"
                          r"avatar_find|avatar_use|voice_set|vm_status)$")


def remote_blocked(right: str, tool: str, args=None) -> bool:
    """right : « discuter » ou « complet », selon ce que ce téléphone a le droit de faire."""
    from tools.safety import category
    if category(tool) in ("e-mails", "comptes") or (tool == "web_type" and isinstance(args, dict) and args.get("account")):
        return True
    return bool(REMOTE_BLOCKED.search(tool)) if right == "complet" else not (GUEST_ALLOWED.match(tool) or CHAT_ALLOWED.match(tool))


def _audited(fn):
    async def wrapper(self, tool, args, on_event=None):
        guest = getattr(self, "guest", False)
        mods = getattr(self, "modules", None)
        blocked_by = mods.tool_blocked(tool) if mods else ""
        if blocked_by:
            res = f"MODULE COUPÉ : « {blocked_by} » est désactivé dans la page Modules. Dis-le à l'utilisateur s'il en a besoin."
            ok = False
        elif REMOTE.get() and remote_blocked(REMOTE.get(), tool or "", args):
            res = ("DEPUIS LE TÉLÉPHONE : cette action se fait seulement depuis le PC"
                   + (" (ou en donnant la télécommande à ce téléphone, page Téléphone du PC). " if REMOTE.get() == "discuter" else ". ")
                   + "Dis-le simplement à l'utilisateur et propose de le faire quand il sera devant son ordinateur.")
            ok = False
        elif guest and not GUEST_ALLOWED.match(tool or ""):
            res = ("MODE INVITÉ : la mémoire, les fichiers, les comptes, les e-mails et le PC de l'utilisateur sont coupés pendant cette session. "
                   "Fais sans, ou dis-lui que ça demande de quitter le mode invité.")
            ok = False
        else:
            t0 = time.time()
            try:
                res = await fn(self, tool, args, on_event)
            except ModuleNotFoundError as e:
                res = "ÉCHEC : " + str(e)
            if "No module named" in str(res or ""):
                try:
                    from tools.py_components import missing_hint, missing_key, COMPONENTS
                    key = missing_key(str(res))
                    res = missing_hint(str(res)) or res
                    if key and on_event:   # carte « Installer » directement dans la conversation
                        c = COMPONENTS[key]
                        await on_event("component_missing", {"key": key, "label": c["label"], "desc": c["desc"], "mb": c["mb"]})
                except Exception:
                    pass
            ok = not tool_failed(res, tool or "")
            ms = int((time.time() - t0) * 1000)
            au = getattr(self, "audit", None)
            if au:
                try:
                    au.add(tool, args, ok, ms, str(res or ""), guest)
                except Exception:
                    pass
            return res
        au = getattr(self, "audit", None)
        if au:
            try:
                au.add(tool, args, False, 0, res, guest)
            except Exception:
                pass
        return res
    wrapper.__wrapped__ = fn
    return wrapper


Agent.dispatch_tool = _audited(Agent.dispatch_tool)
