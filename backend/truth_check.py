"""« C'est fait » alors que rien n'a été fait : le défaut le plus gênant des petits modèles.

Ils annoncent parfois une action (« la musique est en pause »), un essai (« script exécuté ») ou une lecture (« voici tes e-mails ») sans avoir appelé
l'outil. Quand la demande avait besoin d'un outil, que la réponse prétend avoir le résultat et qu'aucun outil capable de le donner n'a réussi, la réponse
est effacée et l'IA doit agir vraiment, ou dire que c'est impossible. Rien d'autre n'est jugé ici : ni le fond, ni le ton.
"""
from __future__ import annotations

import re

from tool_docs import plain

_ADV = r"(?:(?:bien|maintenant|desormais|deja|a present|donc|aussi|ensuite|immediatement|automatiquement|correctement) )*"
_PART = (r"(?:mise?s?|remise?s?|coupee?s?|baissee?s?|diminuee?s?|montee?s?|augmentee?s?|reglee?s?|ajustee?s?|ouverte?s?|fermee?s?|lancee?s?|demarree?s?|arretee?s?|stoppee?s?|reduite?s?|agrandie?s?|"
         r"relancee?s?|programmee?s?|planifiee?s?|creee?s?|ecrite?s?|enregistree?s?|sauvegardee?s?|ajoutee?s?|modifiee?s?|supprimee?s?|retiree?s?|enlevee?s?|remplacee?s?|deplacee?s?|renommee?s?|"
         r"notee?s?|retenue?s?|memorisee?s?|envoyee?s?|executee?s?|testee?s?|generee?s?|appliquee?s?|activee?s?|desactivee?s?|verrouillee?s?|eteinte?s?|mis a jour)")
_NOUN = r"(?:volume|son|musique|lecture|morceau|chanson|script|fichier|dossier|programme|application|fenetre|rappel|alarme|minuteur|theme|pc|ordinateur|ecran|scene)"
DONE = re.compile(rf"\bc.est {_ADV}(?:fait|regle|parti|lance|note|retenu|enregistre|ouvert|en pause)\b"
                  rf"|\b(?:j.ai|je l.ai|je les ai|je t.ai|je vous ai) {_ADV}{_PART}\b"
                  rf"|\b(?:est|sont|a ete|ont ete|s.est) {_ADV}(?:{_PART}\b|en (?:pause|lecture|cours d.ouverture)\b)"
                  rf"|\b{_NOUN}\b(?:[^.\n!?:]|\.(?=\w)){{0,60}}? {_PART}\b"
                  r"|\bs.eteindra\b|\bva (?:s.eteindre|redemarrer|se mettre en veille)\b|\bs.ouvre\b|^\W*(?:voila|fait|termine)\b")
RAN = re.compile(r"(?<!pas )(?<!encore )\b(?:execute|teste|lance|essaye)e?s?\b(?![- ](?:le|la|les|ce|cette|ton|ta|avec|moi)\b)|\b(?:sortie|resultat)s? (?:obtenue?|du script|du programme|de l.execution|affichee?|:)|\bvoici (?:la sortie|le resultat|ce qu.il affiche)")
# L'IA dit elle-même que ce n'est pas possible : c'est honnête, on n'insiste pas
HONEST = re.compile(r"\bje n.ai pas (?:acces|pu|reussi|trouve|d.acces)|\baucune? (?:boite|compte|messagerie|connexion)|\b(?:pas|plus) (?:encore )?(?:branchee?|connectee?|configuree?|reliee?|installee?)\b"
                    r"|\bpas (?:encore |pu )?(?:l.)?(?:execute|teste|lance|essaye)\w*|\bimpossible\b|\bhors connexion\b|\bje ne (?:peux|sais|parviens|trouve|vois) (?:pas|aucun)|\bn.a pas (?:marche|fonctionne|abouti)|\ba echoue\b|\bechec\b|\brien n.(?:a ete|est)\b")
# « Comment mettre en pause ? », « pourquoi mon script plante ? » : une explication, pas une action
QUESTION = re.compile(r"\b(?:comment|pourquoi|c.est quoi|qu.est[- ]ce|explique\w*|a quoi sert|difference|quel(?:le)?s? (?:est|sont)|est[- ]ce (?:que|qu.)|faut[- ]il|dois[- ]je|peut[- ]on)\b")
STORY = re.compile(r"\b(?:raconte|imagine|invente|histoire|poeme|dialogue|scenario|conte|chapitre|roman|blague|paroles|joue le role|jeu de role)\b")
WRITING = re.compile(r"\b(?:ecris|redige|reponds|brouillon|envoie|traduis|corrige|reformule|modele de|exemple de)\b")

_WEB = r"research|web_|fetch_page|wikipedia|price_check|browser|library|docs_search|call_api|call_mcp|list_links|run_|vm_"
_FILES = r"write_|edit_|create_|make_|move_|copy_|delete_|document|pdf|docx|xlsx|run_|vm_|extract|download|zip|export"
# (demande, outils qui le prouvent, ce que la réponse prétend — None : toute réponse est une invention —, outil à appeler)
RULES: list[tuple[str, str, re.Pattern | None, str]] = [
    (r"\b(?:mes|derniers?|dernieres?|nouveaux?|non lus?|j.ai recu)\b[^.?!]{0,40}\b(?:e-?mails?|mails?|boite mail|courriels?)\b|\b(?:e-?mails?|mails?|courriels?)\b[^.?!]{0,40}\b(?:recus?|non lus?|importants?|d.aujourd.hui)\b",
     r"email|inbox|mail", None, "inbox_overview"),
    (r"\b(?:cherche|recherche|regarde|verifie|trouve)\b[^.?!]{0,70}\b(?:internet|web|en ligne|google)\b|\b(?:actualites?|actus)\b|\bdernieres? (?:infos?|news|nouvelles?)\b", _WEB, None, "research"),
    (r"\bquel (?:est (?:le )?)?prix\b|\bcombien (?:ca |il |elle |ils )?(?:coutent?|vaut|valent)\b|\bprix (?:actuel|du jour|d.une?|de la|du|des)\b|\b(?:le|la) moins cher", _WEB,
     re.compile(r"\d\s?(?:€|euros?\b|\$|dollars?\b)"), "price_check"),
    (r"\b(?:meteo|pleut|pleuvra|pleuvoir|neiger|neige[- ]t[- ]il|quel temps (?:fait|fera|il)|fait[- ]il (?:chaud|froid|beau)|parapluie)\b", rf"weather|{_WEB}", re.compile(r"\d\s?(?:°|degres?\b)|\baverses?\b|\bensoleille\b"), "weather"),
    (r"\bquelle heure (?:est[- ]il|il est|c.est|fait[- ]il)\b[^.?!]{0,20}\b(?:a|au|aux|en) (?!ce\b|cet)[a-z]{3}|\bil est quelle heure (?:a|au|aux|en) [a-z]{3}|\bl.heure (?:qu.il est |locale |actuelle )?(?:a|au|aux|en) (?!ce\b|cet)[a-z]{3}",
     rf"world_time|calculate|{_WEB}", re.compile(r"\b\d{1,2} ?(?:h|:|heures?) ?\d{0,2}"), "world_time"),
    (r"\b(?:lance|execute|teste|essaie|fais[- ]le tourner)\b.*\b(?:script|programme|code|\w+\.(?:py|js|sh))\b|\b(?:script|programme|code|\w+\.(?:py|js|sh))\b.*\b(?:lance|execute|teste|essaie|tourne)\b",
     r"run_|vm_|start_|check_|test_|execute", RAN, "run_python_file"),
    (r"\b(?:cree|ecris|ajoute|modifie|change|remplace|enleve|retire|supprime|renomme|deplace|enregistre|sauvegarde|range)\b.*\b(?:fichiers?|dossiers?|\w+\.(?:txt|md|py|html|css|js|json|csv|docx|pdf|xlsx))\b"
     r"|\b\w+\.(?:txt|md|py|html|css|js|json|csv|docx|pdf|xlsx)\b.*\b(?:ajoute|modifie|change|remplace|enleve|retire|supprime|renomme|deplace|enregistre)\b", _FILES, DONE, "write_file"),
    (r"\b(?:mets|met|remets|coupe|baisse|monte|augmente|diminue|regle|reprends|relance|arrete|stoppe|passe|joue|stop|pause|muet|ouvre|lance|demarre|ferme|reduis|agrandis|eteins|eteindre|verrouille|redemarre)\b",
     r"pc_|spotify|companion|change_setting|theme|run_|vm_|start_|room_|avatar_|read_|write_|edit_|list_|web_|research|generate_|model|market|browser", DONE, "pc_action"),
    (r"\b(?:rappelle|previens)[- ](?:moi|nous)\b.*(?:\bdans (?:\d|une?|deux|trois|cinq|dix|quinze|vingt)|\bdemain\b|\ba \d|\bce (?:soir|midi|matin)\b|\btous les\b|\bchaque\b|\b(?:lun|mar|mercre|jeu|vendre|same)di\b|\bdimanche\b|\d ?(?:h|min))|\b(?:mets|programme|cree|ajoute)\b.*\b(?:rappel|alarme|reveil)\b", r"remind|routine|start_", re.compile(DONE.pattern + r"|\bje (?:te |vous )(?:le |la )?(?:rappellerai|previendrai|previendrai)\b"), "remind_me"),
    (r"\b(?:retiens|memorise|souviens[- ]toi (?:que|de)|note (?:que|bien)|garde en tete|n.oublie pas (?:que|de))\b", r"remember|set_user_profile|add_rule|update_|learn_|change_setting|forget|write_|account_|remind",
     re.compile(DONE.pattern + r"|\bje (?:le |m.en |vais m.en )?(?:retiens|souviendrai|souvenir|garde)\b|\b(?:bien )?note\b"), "remember"),
    (r"\b(?:dessine|genere|cree|fais)\b.*\b(?:image|dessin|illustration|affiche|photo|fond d.ecran)\b|\bdessine\b", r"image|draw|run_|write_|vm_", re.compile(r"\bvoici (?:l.|ton |ta |une? |le |la )?(?:image|dessin|illustration|affiche|photo)|\b(?:image|illustration|dessin)\b[^.\n]{0,20} (?:creee?|generee?|prete?)\b"), "generate_image"),
    (r"\btheme\b", r"theme|market|change_setting", DONE, "theme_create"),
]
_RULES = [(re.compile(rx), re.compile(proof), claim, tool) for rx, proof, claim, tool in RULES]
# Des sources citées alors qu'aucune recherche n'a abouti : adresses et chiffres sont inventés
_SOURCED = re.compile(r"\bsources?\b[^.\n]{0,40}(?::|\n)|https?://|\bchiffres? officiels?\b|\bselon (?:l.|le |la |les )?(?:insee|wikipedia|site|sources?|donnees)\b")
_CODE = re.compile(r"```.*?(?:```|$)|<suivi>.*?(?:</suivi>|$)", re.S | re.I)


def unfounded(message: str, answer: str, worked=(), failed=(), offline: bool = False) -> str:
    """L'outil qui aurait dû servir, si la réponse prétend à un résultat qu'aucun outil n'a donné ; sinon "".
    worked, failed : les outils appelés dans cette réponse, selon qu'ils ont réussi ou non."""
    ask, said = plain(message)[:1200], plain(_CODE.sub(" ", answer or ""))[:3000]
    if not said.strip() or HONEST.search(said) or STORY.search(ask) or (offline and not failed):
        return ""
    if any(re.match(r"research|web_|fetch_page|wikipedia|price_check|browser", t) for t in failed) and not any(re.search(_WEB, t) for t in worked) and _SOURCED.search(said):
        return "research"
    how = bool(QUESTION.search(ask))
    for rx, proof, claim, tool in _RULES:
        if not rx.search(ask) or any(proof.search(t) for t in worked):
            continue
        if claim is None or tool in ("price_check", "weather", "world_time"):
            if WRITING.search(ask) or (tool not in ("weather", "world_time") and re.search(r"\b(?:comment|pourquoi|explique\w*)\b", ask)):
                continue
        elif how:
            continue
        if claim is None or claim.search(said) or (claim is RAN and claim.search(plain(answer))):
            return tool
    return ""


def nudge(tool: str, failed=(), refused: bool = False) -> str:
    """Ce que NoctysAI répond à l'IA quand sa réponse ne repose sur rien."""
    if refused:
        return ("[VÉRIFICATION DE NOCTYSAI] L'utilisateur a refusé : rien n'a été fait. Ta réponse a été effacée. Ne relance pas l'outil ; dis-lui en une phrase que ce n'est pas fait, "
                "et demande ce qu'il préfère.")
    if failed:
        return (f"[VÉRIFICATION DE NOCTYSAI] Ton appel de {failed[-1]} a échoué : ne dis pas que c'est fait. Ta réponse a été effacée. Corrige l'appel et réessaie, "
                "ou dis en une phrase ce qui n'a pas marché, sans rien inventer.")
    return (f"[VÉRIFICATION DE NOCTYSAI] Rien n'a été fait : tu n'as pas appelé l'outil {tool}, donc ce que tu viens d'écrire est inventé, et je l'ai effacé. "
            "Appelle cet outil maintenant (au format <tool_call>, avec les valeurs de la demande). Si c'est impossible, dis-le en une phrase, sans rien inventer.")


WARNING = ("\n\n> [!WARNING]\n> Vérification : aucun outil n'a été appelé pour cette demande. Rien n'a été fait ni lu, et le résultat annoncé plus haut est peut-être inventé. "
           "Reformule ta demande, ou essaie un modèle plus grand.")
