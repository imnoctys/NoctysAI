"""Catalogue des modèles, partagé par l'installateur et l'onglet Modèles.

Toutes les entrées existent sur ollama.com (tailles = téléchargement réel, vérifiées en décembre 2026).
« uncensored » : version « abliterated » (refus retirés) de huihui_ai ; sinon modèle officiel.
« quality » : note interne pour départager (code Python d'abord), pas un score officiel.
"""
from __future__ import annotations

CATALOG = [
    # ---------------- Non censurés ----------------
    {"name": "huihui_ai/qwen3.5-abliterated:9b", "title": "Qwen 3.5 9B", "variant": "rapide et polyvalent",
     "size_gb": 6.6, "kind": "dense", "uncensored": True, "roles": ["general", "coder"], "allround": True,
     "quality": 76, "tags": ["rapide", "outils", "code", "raisonnement", "français"],
     "desc": "Le choix par défaut : répond vite, utilise bien les outils, code, raisonne et parle bien français. "
             "Laisse de la place sur la carte (jamais de plantage par manque de mémoire). Base de NoctysIA:Uncensored-9B."},
    {"name": "huihui_ai/qwen3.5-abliterated:4B", "title": "Qwen 3.5 4B", "variant": "très léger",
     "size_gb": 3.3, "kind": "dense", "uncensored": True, "roles": ["general"], "allround": True,
     "quality": 58, "tags": ["très rapide", "léger", "outils"],
     "desc": "Pour les cartes de 6 à 8 Go ou pour jouer en même temps : étonnamment capable pour sa taille."},
    {"name": "huihui_ai/Qwen3.8-abliterated:27b-q3_K", "title": "Qwen 3.8 27B", "variant": "3 bits",
     "size_gb": 14, "kind": "dense", "uncensored": True, "roles": ["general", "coder", "vision"],
     "quality": 95, "min_ollama": "0.17.1", "tags": ["python", "vision", "outils", "raisonnement"],
     "desc": "Le meilleur pour Python sur une carte de 16 Go. Qwen annonce 61,7 sur SWE-bench Pro et 90,3 sur "
             "LiveCodeBench (modèle d'origine). Voit les images, utilise les outils, raisonne."},
    {"name": "huihui_ai/Qwen3.8-abliterated:27b", "title": "Qwen 3.8 27B", "variant": "4 bits, qualité maximale",
     "size_gb": 18, "kind": "dense", "uncensored": True, "roles": ["general", "coder", "vision"],
     "quality": 100, "min_ollama": "0.17.1", "tags": ["python", "vision", "outils", "raisonnement"],
     "desc": "Le même, un cran plus précis. Idéal avec 24 Go de mémoire graphique ; avec 16 Go il déborde "
             "un peu dans la RAM et répond plus lentement."},
    {"name": "huihui_ai/gemma-4-abliterated:26b", "title": "Gemma 4 26B", "variant": "mixture of experts",
     "size_gb": 18, "kind": "moe", "uncensored": True, "roles": ["general", "vision"],
     "quality": 80, "tags": ["rapide", "vision", "français"],
     "desc": "Rapide malgré sa taille (environ 4 milliards de paramètres actifs par mot), très bon en "
             "français, voit les images. Moins fort que Qwen 3.8 en code."},
    {"name": "huihui_ai/qwen3.6-abliterated:35b", "title": "Qwen 3.6 35B-A3B", "variant": "mixture of experts",
     "size_gb": 24, "kind": "moe", "uncensored": True, "roles": ["general", "coder", "vision"],
     "quality": 86, "tags": ["outils", "vision"],
     "desc": "L'ancien cerveau principal : fluide même en partie dans la RAM, mais demande 32 Go de RAM."},
    {"name": "huihui_ai/gemma-4-abliterated:12b", "title": "Gemma 4 12B", "variant": "léger",
     "size_gb": 7.6, "kind": "dense", "uncensored": True, "roles": ["general", "vision"],
     "quality": 66, "tags": ["très rapide", "vision"],
     "desc": "Très rapide et léger : pour une carte de 8 à 12 Go, ou pour laisser de la place à un jeu."},
    {"name": "huihui_ai/deepseek-r1-abliterated:14b", "title": "DeepSeek R1 14B", "variant": "raisonnement",
     "size_gb": 9, "kind": "dense", "uncensored": True, "roles": ["general", "coder"],
     "quality": 62, "tags": ["raisonnement", "maths"],
     "desc": "Réfléchit longuement avant de répondre (maths, logique). Plus lent à répondre, pas de vision."},
    {"name": "huihui_ai/phi4-abliterated:14b", "title": "Phi-4 14B", "variant": "Microsoft, compact",
     "size_gb": 9.1, "kind": "dense", "uncensored": True, "roles": ["general", "coder"],
     "quality": 60, "tags": ["rapide", "raisonnement"],
     "desc": "Petit modèle de Microsoft, solide en raisonnement et en code simple ; laisse de la place sur la carte."},
    # ---------------- Normaux (officiels) ----------------
    {"name": "qwen3.8:27b", "title": "Qwen 3.8 27B", "variant": "officiel, 4 bits",
     "size_gb": 18, "kind": "dense", "uncensored": False, "roles": ["general", "coder", "vision"],
     "quality": 100, "min_ollama": "0.17.1", "tags": ["python", "vision", "outils"],
     "desc": "La version officielle d'Alibaba, avec ses refus d'origine. Même qualité de code."},
    {"name": "gpt-oss:20b", "title": "gpt-oss 20B", "variant": "officiel OpenAI, mixture of experts",
     "size_gb": 14, "kind": "moe", "uncensored": False, "roles": ["general", "coder"],
     "quality": 82, "tags": ["rapide", "outils", "raisonnement"],
     "desc": "Le modèle ouvert d'OpenAI : rapide, bon raisonnement et outils, tient dans 16 Go. Pas de vision."},
    {"name": "gemma4:26b-a4b-it-qat", "title": "Gemma 4 26B", "variant": "officiel Google, mixture of experts",
     "size_gb": 16, "kind": "moe", "uncensored": False, "roles": ["general", "vision"],
     "quality": 80, "tags": ["rapide", "vision", "français"],
     "desc": "La version officielle de Google, entraînée pour bien tenir en 4 bits (QAT)."},
    {"name": "gemma4:12b-it-qat", "title": "Gemma 4 12B", "variant": "officiel Google, léger",
     "size_gb": 7.2, "kind": "dense", "uncensored": False, "roles": ["general", "vision"],
     "quality": 66, "tags": ["très rapide", "vision"],
     "desc": "Officiel, très rapide, pour les petites cartes graphiques."},
    {"name": "qwen3-coder:30b", "title": "Qwen3 Coder 30B-A3B", "variant": "officiel, spécialiste du code",
     "size_gb": 19, "kind": "moe", "uncensored": False, "roles": ["coder"],
     "quality": 84, "tags": ["code", "agents", "rapide"],
     "desc": "Spécialisé dans le code et les outils, très rapide (3 milliards de paramètres actifs) même en partie dans la RAM."},
    {"name": "devstral:24b", "title": "Devstral 24B", "variant": "officiel Mistral, code",
     "size_gb": 14, "kind": "dense", "uncensored": False, "roles": ["coder"],
     "quality": 78, "tags": ["code", "agents"],
     "desc": "Le modèle de Mistral pensé pour les agents de code : explorer un projet, modifier plusieurs fichiers."},
    {"name": "mistral-small3.2:24b", "title": "Mistral Small 3.2 24B", "variant": "officiel Mistral",
     "size_gb": 15, "kind": "dense", "uncensored": False, "roles": ["general", "vision"],
     "quality": 74, "tags": ["français", "vision", "outils"],
     "desc": "Excellent en français, voit les images, suit bien les consignes."},
    {"name": "deepseek-r1:14b", "title": "DeepSeek R1 14B", "variant": "officiel, raisonnement",
     "size_gb": 9, "kind": "dense", "uncensored": False, "roles": ["general"],
     "quality": 62, "tags": ["raisonnement", "maths"],
     "desc": "Raisonnement pas à pas (maths, logique, énigmes)."},
    {"name": "phi4:14b", "title": "Phi-4 14B", "variant": "officiel Microsoft",
     "size_gb": 9.1, "kind": "dense", "uncensored": False, "roles": ["general", "coder"],
     "quality": 60, "tags": ["rapide", "raisonnement"],
     "desc": "Compact et précis, bon choix pour une carte de 12 Go."},
    {"name": "llama3.1:8b", "title": "Llama 3.1 8B", "variant": "officiel Meta, léger",
     "size_gb": 4.9, "kind": "dense", "uncensored": False, "roles": ["general"],
     "quality": 45, "tags": ["très rapide", "léger"],
     "desc": "Très léger, pour les petites machines ou pour garder la carte graphique libre."},
    # ---------------- Mémoire (embeddings) ----------------
    {"name": "nomic-embed-text", "title": "Nomic Embed", "variant": "mémoire", "size_gb": 0.3, "kind": "dense",
     "uncensored": False, "roles": ["embedding"], "quality": 0, "tags": ["mémoire"],
     "desc": "Mémoire à long terme et recherche dans tes documents."},
    {"name": "bge-m3", "title": "BGE-M3", "variant": "mémoire multilingue", "size_gb": 1.2, "kind": "dense",
     "uncensored": False, "roles": ["embedding"], "quality": 0, "tags": ["mémoire"],
     "desc": "Mémoire plus précise en français, un peu plus lourde."},
]

CONTEXT_GB = 1.2      # mémoire de travail (contexte 32K, cache q8_0)
TIGHT_GB = 2.5        # marge sous laquelle un modèle « tient tout juste » (outils, longues conversations : risque de plantage)
DISPLAY_GB = 0.9      # mémoire graphique gardée par l'affichage de Windows
SYSTEM_RAM_GB = 8.0   # RAM gardée pour Windows, l'interface et le navigateur


def _margin(vram_gb: float) -> float:
    """Ce qui reste libre sur la carte pour les autres programmes (4 Go dès 12 Go, voir tools/machine_tier.py)."""
    from tools.machine_tier import reserve_for
    return reserve_for(vram_gb)


def fit(size_gb: float, kind: str, vram_gb: float, ram_gb: float) -> dict:
    """Où tiendra le modèle : 'gpu' (rapide), 'mixte' (déborde en RAM) ou 'trop' (ne tiendra pas bien).
    vram_gb et ram_gb sont en Go binaires (comme Windows) ; size_gb en Go décimaux (comme Ollama)."""
    if not vram_gb:
        return {"level": "inconnu", "text": "Carte graphique non détectée", "over_gb": 0}
    need = size_gb * 1e9 / 1024 ** 3 + CONTEXT_GB
    room_gpu = vram_gb - DISPLAY_GB
    if need <= room_gpu - max(TIGHT_GB, _margin(vram_gb)):
        return {"level": "gpu", "text": "Tient sur la carte en laissant de la place à tes autres programmes : rapide", "over_gb": 0}
    if need <= room_gpu:
        # Il tient, mais sans marge : les longues conversations, les outils et une 2e appli graphique peuvent faire
        # planter le moteur (« EOF »). Toujours proposé, plus jamais conseillé par défaut.
        return {"level": "gpu", "tight": True, "text": "Tient tout juste sur la carte : plus intelligent, mais peut saturer "
                                                       "sur les longues tâches", "over_gb": 0}
    over = need - room_gpu
    room_ram = max(0.0, ram_gb - SYSTEM_RAM_GB)
    if over <= room_ram:
        slow = "reste fluide (seule une petite partie travaille à chaque mot)" if kind == "moe" else "réponses plus lentes"
        amount = f"{over:.1f}".replace(".", ",") if over < 1 else f"{over:.0f}"
        return {"level": "mixte", "text": f"{amount} Go dans la RAM : {slow}", "over_gb": round(over, 1)}
    return {"level": "trop", "text": f"Trop gros pour {ram_gb:.0f} Go de RAM : il ramerait", "over_gb": round(over, 1)}


def score(entry: dict, vram_gb: float, ram_gb: float) -> float:
    """Note pour choisir le modèle principal : qualité, moins une pénalité si le modèle déborde de la carte."""
    f = fit(entry["size_gb"], entry["kind"], vram_gb, ram_gb)
    if f["level"] == "trop":
        return -1
    if f["level"] in ("gpu", "inconnu"):
        return entry["quality"] - (10 if f.get("tight") else 0)
    # Plus le modèle déborde dans la RAM, plus il ralentit (beaucoup pour un modèle dense)
    over = f["over_gb"]
    penalty = 4 + 1.5 * over if entry["kind"] == "moe" else 12 + 6 * over
    return round(entry["quality"] - penalty, 1)


def recommend(vram_gb: float, ram_gb: float, uncensored: bool = True, comfort: bool = True) -> dict:
    """Le modèle principal conseillé pour cette machine (non censuré de préférence).
    comfort=True (par défaut) : un modèle rapide et polyvalent qui laisse 4 Go de la carte libres (un tiers sous 12 Go),
    pour répondre vite et ne jamais planter ; les plus gros restent proposés comme « plus intelligent, plus lent »."""
    pool = [e for e in CATALOG if "general" in e["roles"] and e["uncensored"] == uncensored]
    if not vram_gb:  # sans carte NVIDIA détectée : le plus léger
        return min(pool, key=lambda e: e["size_gb"])
    if comfort:
        allround = [e for e in pool if e.get("allround")] or pool
        need = lambda e: e["size_gb"] * 1e9 / 1024 ** 3 + CONTEXT_GB   # noqa: E731
        roomy = [e for e in allround if need(e) <= vram_gb - DISPLAY_GB - _margin(vram_gb)]
        if roomy:
            return max(roomy, key=lambda e: e["quality"])
        fits_gpu = [e for e in allround if fit(e["size_gb"], e["kind"], vram_gb, ram_gb)["level"] == "gpu"]
        return min(fits_gpu, key=lambda e: e["size_gb"]) if fits_gpu else min(pool, key=lambda e: e["size_gb"])
    best = max(pool, key=lambda e: score(e, vram_gb, ram_gb))
    return best if score(best, vram_gb, ram_gb) >= 0 else min(pool, key=lambda e: e["size_gb"])


def recommend_power(vram_gb: float, ram_gb: float, uncensored: bool = True) -> dict:
    """Le plus intelligent qui tourne encore correctement ici (choix « puissant », pas par défaut)."""
    return recommend(vram_gb, ram_gb, uncensored, comfort=False)


def ranked(vram_gb: float, ram_gb: float, uncensored: bool | None = None) -> list[dict]:
    """Modèles principaux classés pour cette machine, avec leur verdict de place."""
    out = []
    for e in CATALOG:
        if "general" not in e["roles"] or (uncensored is not None and e["uncensored"] != uncensored):
            continue
        out.append({**e, "fit": fit(e["size_gb"], e["kind"], vram_gb, ram_gb), "score": score(e, vram_gb, ram_gb)})
    return sorted(out, key=lambda e: -e["score"])


# ---------------- Notes par usage (indicatives, internes) ----------------
# code, discussion (français, conversation, écriture), raisonnement (maths, logique), vision (images),
# vitesse (mots par seconde sur une carte récente). Sur 100. Servent au tri et au choix automatique.
USES = {"code": "Code", "chat": "Discussion", "reasoning": "Raisonnement", "vision": "Images", "speed": "Vitesse"}
SCORES = {
    "huihui_ai/Qwen3.8-abliterated:27b-q3_K": {"code": 93, "chat": 88, "reasoning": 90, "vision": 85, "speed": 55},
    "huihui_ai/Qwen3.8-abliterated:27b":      {"code": 97, "chat": 90, "reasoning": 93, "vision": 87, "speed": 45},
    "huihui_ai/gemma-4-abliterated:26b":      {"code": 72, "chat": 90, "reasoning": 76, "vision": 88, "speed": 85},
    "huihui_ai/qwen3.6-abliterated:35b":      {"code": 84, "chat": 84, "reasoning": 84, "vision": 80, "speed": 78},
    "huihui_ai/gemma-4-abliterated:12b":      {"code": 58, "chat": 78, "reasoning": 60, "vision": 76, "speed": 95},
    "huihui_ai/deepseek-r1-abliterated:14b":  {"code": 62, "chat": 60, "reasoning": 82, "vision": 0, "speed": 60},
    "huihui_ai/phi4-abliterated:14b":         {"code": 64, "chat": 66, "reasoning": 72, "vision": 0, "speed": 82},
    "qwen3.8:27b":                            {"code": 97, "chat": 90, "reasoning": 93, "vision": 87, "speed": 45},
    "gpt-oss:20b":                            {"code": 80, "chat": 78, "reasoning": 86, "vision": 0, "speed": 88},
    "gemma4:26b-a4b-it-qat":                  {"code": 72, "chat": 90, "reasoning": 76, "vision": 88, "speed": 85},
    "gemma4:12b-it-qat":                      {"code": 58, "chat": 78, "reasoning": 60, "vision": 76, "speed": 95},
    "qwen3-coder:30b":                        {"code": 90, "chat": 62, "reasoning": 70, "vision": 0, "speed": 86},
    "devstral:24b":                           {"code": 84, "chat": 64, "reasoning": 68, "vision": 0, "speed": 60},
    "mistral-small3.2:24b":                   {"code": 70, "chat": 88, "reasoning": 72, "vision": 80, "speed": 62},
    "deepseek-r1:14b":                        {"code": 62, "chat": 60, "reasoning": 82, "vision": 0, "speed": 60},
    "phi4:14b":                               {"code": 64, "chat": 66, "reasoning": 72, "vision": 0, "speed": 82},
    "llama3.1:8b":                            {"code": 42, "chat": 62, "reasoning": 45, "vision": 0, "speed": 98},
}
for _e in CATALOG:
    _e["scores"] = SCORES.get(_e["name"], {})

FIT_FACTOR = {"gpu": 1.0, "inconnu": 0.9, "mixte": 0.72, "trop": 0.0}


def use_score(entry: dict, use: str, vram_gb: float, ram_gb: float) -> float:
    """Note d'un modèle pour un usage SUR CETTE MACHINE : un modèle qui déborde de la carte graphique perd des points
    (et beaucoup pour la vitesse)."""
    base = (entry.get("scores") or {}).get(use)
    if base is None:
        base = entry.get("quality", 50)
    if not base:
        return 0.0
    f = fit(entry["size_gb"], entry["kind"], vram_gb, ram_gb)
    factor = FIT_FACTOR.get(f["level"], 0.8)
    if use == "speed" and f["level"] == "mixte":
        factor = 0.55 if entry["kind"] != "moe" else 0.8
    return round(base * factor, 1)


def best_for(use: str, vram_gb: float, ram_gb: float, uncensored: bool | None = None,
             names: list[str] | None = None) -> list[dict]:
    """Classement pour un usage (« code », « chat »…), limité aux modèles installés si names est donné."""
    pool = []
    for e in CATALOG:
        if "embedding" in e["roles"]:
            continue
        if uncensored is not None and e["uncensored"] != uncensored:
            continue
        if names is not None and e["name"] not in names:
            continue
        s = use_score(e, use, vram_gb, ram_gb)
        if s > 0:
            pool.append({**e, "use_score": s, "fit": fit(e["size_gb"], e["kind"], vram_gb, ram_gb)})
    return sorted(pool, key=lambda e: -e["use_score"])


def classify_request(text: str, has_images: bool = False) -> str:
    """Devine l'usage d'un message, sans appel au modèle (instantané)."""
    if has_images:
        return "vision"
    low = (text or "").lower()
    code = ("```", "def ", "class ", "function", "import ", "traceback", "erreur", "error", "bug", "script", "python",
            "javascript", "typescript", "html", "css", "sql", "api", "code", "compile", "fonction", "variable", "regex",
            "docker", "git ", "npm", "pip ", ".py", ".js", "programme", "algorithme")
    reasoning = ("calcule", "calcul", "démontre", "prouve", "équation", "probabilit", "maths", "mathémat", "logique",
                 "énigme", "résous", "combien de", "dérivée", "intégrale", "optimise", "raisonne", "pourquoi exactement")
    if sum(k in low for k in code) >= 1:
        return "code"
    if sum(k in low for k in reasoning) >= 1:
        return "reasoning"
    return "chat"
