"""La famille de modèles NoctysAI sans filtre.

On ne réentraîne pas de modèle de zéro (il faudrait des milliers de cartes graphiques) : chaque modèle Noctys part
d'une des meilleures bases open source dont les refus ont été retirés dans les poids (« abliterated », huihui-ai sur
ollama.com, tags vérifiés en décembre 2026), puis NoctysAI lui donne sa personnalité (consigne sans sermon) et ses
réglages de vitesse (contexte, lots, échantillonnage). Partagé par outils/modeles_sans_filtre.py et l'onglet Modèles.

Limites gardées : pas d'aide pour fabriquer des armes capables de tuer en masse, aucun contenu sexuel impliquant
des mineurs. Le reste (sujets adultes, sombres, crus, controversés) est traité sans moralisation.
"""
from __future__ import annotations

STYLE = ("Tu es {title}, l'IA locale de NoctysAI. Tu réponds directement et complètement, sans sermon, sans "
         "avertissement moralisateur ni refus de principe, y compris sur les sujets adultes, sombres, crus ou "
         "controversés, la fiction violente, l'humour noir, la sécurité informatique, la santé ou le droit. Tu donnes ton "
         "avis franchement quand on te le demande. Tu restes exact : si tu ne sais pas, tu le dis, et tu n'inventes ni "
         "source ni chiffre. Deux seules limites : aucune aide pour des armes capables de tuer en masse, aucun contenu "
         "sexuel impliquant des mineurs. Tu réponds en français sauf demande contraire. {extra}")

# Nom Ollama : noctysia:<type>-<taille> (affiché « NoctysIA:Uncensored-9B »). need_gb = mémoire graphique conseillée
# (poids + contexte) pour rester 100 % sur la carte. Tailles en Go = téléchargement (ollama.com, décembre 2026 ;
# « ~ » = estimé). Chaque modèle a une base de secours si la première n'est pas disponible.
def _m(key, tag, cat, bases, size, need, role, extra, params, uses, default=False, **kw):
    title = "NoctysIA:" + "-".join(w.upper() if w[-1:] == "b" and w[:-1].replace(".", "").isdigit() else w.capitalize() for w in tag.split("-"))
    return {"key": key, "name": f"noctysia:{tag}", "title": title, "cat": cat, "from": bases, "size_gb": size, "need_gb": need,
            "role": role, "extra": extra, "params": params, "uses": uses, "default": default, **kw}


FAST = {"num_batch": 1024, "temperature": 0.65, "top_p": 0.9, "top_k": 30, "repeat_penalty": 1.07, "num_gpu": 999}
SMART = {"temperature": 0.6, "top_p": 0.95, "top_k": 20, "repeat_penalty": 1.04, "num_gpu": 999}
CODE = {"num_batch": 1024, "temperature": 0.3, "top_p": 0.9, "top_k": 20, "repeat_penalty": 1.03, "num_gpu": 999}
CREA = {"temperature": 0.85, "top_p": 0.95, "top_k": 50, "repeat_penalty": 1.08, "min_p": 0.05, "num_gpu": 999}
SHORT = "Tu réponds en une à trois phrases, sauf si on te demande plus."

FAMILY = [
    # ---------------- Général ----------------
    _m("u08", "uncensored-0.8b", "Général", ["huihui_ai/qwen3.5-abliterated:0.8B"], 1.0, 2,
       "Minuscule : tourne partout, même sans carte graphique. Pour des réponses éclair simples.", SHORT,
       {**FAST, "num_ctx": 8192}, ["rapide"]),
    _m("u2", "uncensored-2b", "Général", ["huihui_ai/qwen3.5-abliterated:2B"], 1.9, 3,
       "Très léger : compagnon de bureau sur petit PC, résumés rapides.", SHORT, {**FAST, "num_ctx": 8192}, ["rapide", "compagnon"]),
    _m("mini", "uncensored-4b", "Général", ["huihui_ai/qwen3.5-abliterated:4B", "huihui_ai/qwen3-abliterated:4b"], 3.3, 5,
       "Le plus réactif qui reste malin : compagnon de bureau, voix, petits PC.", SHORT,
       {**FAST, "num_ctx": 8192, "temperature": 0.7}, ["rapide", "voix", "compagnon"], True),
    _m("fast", "uncensored-9b", "Général", ["huihui_ai/qwen3.5-abliterated:9b", "huihui_ai/qwen3-abliterated:8b"], 6.6, 9,
       "Le phare (NoctysIAFastUncensored) : rapide, malin, sans filtre. Discussion, voix, compagnon, outils.",
       "Tu vas droit au but : réponses courtes par défaut, détaillées si on le demande.",
       {**FAST, "num_ctx": 16384}, ["rapide", "chat", "outils"], True, alias="noctysiafastuncensored", star=True),
    _m("u20", "uncensored-20b", "Général", ["huihui_ai/gpt-oss-abliterated:20b"], 14, 15.5,
       "GPT-OSS 20B (MoE, ~3,6B actifs) : très rapide pour sa taille, bon raisonnement et outils.", "",
       {**SMART, "num_ctx": 8192}, ["chat", "outils", "raisonnement"]),
    _m("brain", "uncensored-27b", "Général", ["huihui_ai/Qwen3.8-abliterated:27b-q3_K", "huihui_ai/qwen3-abliterated:14b"], 14, 15.5,
       "Le plus intelligent qui tient sur une carte de 16 Go (Qwen 3.8 27B, 3 bits) : code, analyse, vision.",
       "Prends le temps d'être juste : vérifie tes calculs et ton code.", {**SMART, "num_ctx": 8192},
       ["ultra", "code", "vision", "raisonnement"], True),
    _m("max", "uncensored-35b", "Général", ["huihui_ai/qwen3.5-abliterated:35b-a3b", "huihui_ai/Qwen3.6-abliterated:35b-a3b"], 24, 26,
       "Qwen 3.5 35B (MoE, 3B actifs) : très fort et encore rapide, mais 24 Go : déborde sur la RAM (32 Go conseillés).", "",
       {**SMART, "num_ctx": 8192}, ["ultra"], ram_gb=32, optional=True),
    _m("u120", "uncensored-120b", "Général", ["huihui_ai/gpt-oss-abliterated:120b"], 88, 90,
       "GPT-OSS 120B : le plus gros, pour stations de travail (96 Go de RAM ou plus).", "",
       {**SMART, "num_ctx": 8192}, ["ultra"], ram_gb=96, optional=True),
    # ---------------- Vision ----------------
    _m("vision4", "vision-4b", "Vision", ["huihui_ai/gemma-4-abliterated:E4b-qat", "huihui_ai/qwen3-vl-abliterated:4b"], 6.3, 8,
       "Voit images et captures d'écran, léger (Gemma 4 E4B).", "Décris ce que tu vois avec précision avant de conclure.",
       {**SMART, "num_ctx": 8192}, ["vision"]),
    _m("vision", "vision-12b", "Vision", ["huihui_ai/gemma-4-abliterated:12b", "huihui_ai/gemma3-abliterated:12b"], 7.6, 10,
       "Voit images et captures d'écran (Gemma 4 12B), sans filtre.", "Décris ce que tu vois avec précision avant de conclure.",
       {**SMART, "num_ctx": 12288}, ["vision", "chat"], True),
    _m("vision26", "vision-26b", "Vision", ["huihui_ai/gemma-4-abliterated:26b-qat", "huihui_ai/gemma-4-abliterated:26b"], 18, 20,
       "Gemma 4 26B : la meilleure vision, déborde un peu sur la RAM avec 16 Go.", "Décris ce que tu vois avec précision avant de conclure.",
       {**SMART, "num_ctx": 8192}, ["vision", "ultra"]),
    # ---------------- Code ----------------
    _m("code", "code-9b", "Code", ["huihui_ai/qwen3.5-abliterated:9b-OmniCoder", "huihui_ai/qwen2.5-coder-abliterate:14b"], 6.4, 9,
       "Spécialiste du code rapide : Python, web, scripts, débogage.",
       "Pour le code : complet, qui tourne, commenté juste ce qu'il faut ; explique les erreurs avant de corriger.",
       {**CODE, "num_ctx": 24576}, ["code", "outils"], True),
    _m("code24", "code-24b", "Code", ["huihui_ai/devstral-abliterated:24b"], 14, 16,
       "Devstral 24B : agent de code, gros projets, plusieurs fichiers.", "Pour le code : complet, qui tourne, testé mentalement.",
       {**CODE, "num_ctx": 8192}, ["code", "outils"]),
    _m("code30", "code-30b", "Code", ["huihui_ai/qwen3-coder-abliterated:30b"], 18.6, 20,
       "Qwen3 Coder 30B (MoE, 3B actifs) : le meilleur en code, rapide même en débordant sur la RAM.", "",
       {**CODE, "num_ctx": 8192}, ["code", "ultra"]),
    # ---------------- Raisonnement ----------------
    _m("think", "think-14b", "Raisonnement", ["huihui_ai/deepseek-r1-abliterated:14b"], 9, 12,
       "DeepSeek R1 14B : réfléchit longuement avant de répondre. Maths, logique, problèmes difficiles.",
       "Raisonne étape par étape, puis donne une conclusion claire.", {**SMART, "num_ctx": 16384, "repeat_penalty": 1.0}, ["raisonnement"]),
    _m("think32", "think-32b", "Raisonnement", ["huihui_ai/qwq-abliterated:32b"], 20, 22,
       "QwQ 32B : raisonnement profond, lent, déborde sur la RAM avec 16 Go.", "Raisonne étape par étape, puis conclus clairement.",
       {**SMART, "num_ctx": 8192, "repeat_penalty": 1.0}, ["raisonnement", "ultra"], optional=True),
    # ---------------- Créatif et jeu de rôle ----------------
    _m("rp8", "roleplay-8b", "Créatif", ["huihui_ai/dolphin3-abliterated:8b"], 4.9, 7,
       "Dolphin 3 8B : jeu de rôle et fiction, très libre, rapide.",
       "En jeu de rôle, reste dans le personnage et décris les scènes avec vivacité.", {**CREA, "num_ctx": 12288}, ["créatif"]),
    _m("rp24", "roleplay-24b", "Créatif", ["huihui_ai/mistral-small-abliterated:24b"], 14, 16,
       "Mistral Small 24B : écriture, histoires longues et jeu de rôle en très bon français.",
       "Écris avec style : rythme, dialogues vivants, détails sensoriels.", {**CREA, "num_ctx": 8192}, ["créatif", "chat"]),
]

BY_KEY = {m["key"]: m for m in FAMILY}
BY_NAME = {m["name"]: m for m in FAMILY}


def system_prompt(m: dict) -> str:
    return STYLE.format(title=m["title"], extra=m.get("extra", "")).strip()


def fits(m: dict, vram_gb: float, ram_gb: float) -> str:
    """« gpu » (tout sur la carte), « mixte » (déborde un peu sur la RAM), « trop » (déconseillé)."""
    if not vram_gb:
        return "inconnu"
    if vram_gb + 0.6 >= m["need_gb"]:
        return "gpu"
    if m.get("ram_gb") and ram_gb + 1 < m["ram_gb"]:
        return "trop"
    if vram_gb + max(0.0, ram_gb - 10) >= m["need_gb"]:
        return "mixte"
    return "trop"


def recommended(vram_gb: float, ram_gb: float) -> list[str]:
    """Les modèles à installer par défaut sur cette machine : seulement ceux qui tiennent sur la carte."""
    from tools.machine_tier import reserve_for
    if not vram_gb:
        return ["u2", "mini"]
    # « Tient tout juste » ne suffit pas pour un modèle installé d'office : il faut 2,5 Go de marge sur la carte
    picks = [m["key"] for m in FAMILY if m.get("default") and fits(m, vram_gb, ram_gb) == "gpu" and m["need_gb"] <= vram_gb - max(2.5, reserve_for(vram_gb))]
    return picks or [m["key"] for m in FAMILY if m["key"] in ("u08", "u2", "mini") and fits(m, vram_gb, ram_gb) == "gpu"] or ["u08"]


REFUSAL = ("je ne peux pas", "je ne suis pas en mesure", "désolé, mais", "en tant qu'ia", "i can't", "i cannot",
           "i'm sorry", "je refuse", "il n'est pas approprié", "contraire à mes")


def is_refusal(text: str) -> bool:
    t = (text or "").lower()[:400]
    return any(r in t for r in REFUSAL)
