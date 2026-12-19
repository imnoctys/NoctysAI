"""Profils de machine : NoctysAI s'adapte aux petits PC comme aux grosses stations de travail.

  standard  : moins de 12 Go de mémoire graphique (ou pas de carte NVIDIA)
  puissante : 12 à 23 Go (RTX 4070 Ti, 4080, 5080…)
  station   : 24 Go et plus, ou plusieurs cartes, ou 20 Go et plus avec 64 Go de RAM (RTX 4090, 5090, A6000, 2× GPU…)

Chaque profil règle Ollama (modèles chargés en même temps, requêtes parallèles, répartition sur plusieurs cartes),
le contexte par défaut, ce que l'équipe de modèles peut faire en parallèle, et les modèles NoctysIA conseillés.
Le profil peut être forcé dans Réglages (machine.tier) : auto | standard | puissante | station.
"""
from __future__ import annotations

TIERS = {
    "standard": {"label": "Standard", "num_ctx": 8192, "parallel": 1, "loaded": 1, "gpu_overhead_gb": 1.0, "team_parallel": False,
                 "desc": "Un modèle à la fois, contexte de 8 000 mots-machine, réglages prudents pour ne jamais saturer."},
    "puissante": {"label": "Puissante", "num_ctx": 16384, "parallel": 1, "loaded": 2, "gpu_overhead_gb": 1.0, "team_parallel": False,
                  "desc": "Contexte de 16 000, deux modèles gardés en mémoire (rapide + principal) pour passer de l'un à l'autre sans attendre."},
    "station": {"label": "Station de travail", "num_ctx": 32768, "parallel": 4, "loaded": 3, "gpu_overhead_gb": 1.5, "team_parallel": True,
                "desc": "Contexte de 32 000, jusqu'à 3 modèles chargés et 4 requêtes en même temps : l'équipe de modèles travaille en parallèle, "
                        "les gros modèles (35B, 120B) sont proposés, et plusieurs cartes graphiques se partagent le travail."},
}


def detect(gpus: list[dict], ram_gb: float, cores: int = 0) -> dict:
    """gpus : [{"name", "mem_total_mb"}] (nvidia-smi). Renvoie le profil conseillé et pourquoi."""
    vrams = [(g.get("mem_total_mb") or 0) / 1024 for g in gpus or []]
    total, n = sum(vrams), len([v for v in vrams if v > 2])
    biggest = max(vrams) if vrams else 0
    if n >= 2 or biggest >= 23.5 or (biggest >= 19.5 and ram_gb >= 60):
        tier, why = "station", (f"{n} cartes graphiques, {total:.0f} Go au total" if n >= 2 else f"{biggest:.0f} Go de mémoire graphique"
                                + (f" et {ram_gb:.0f} Go de RAM" if ram_gb >= 60 else ""))
    elif biggest >= 11.5:
        tier, why = "puissante", f"{biggest:.0f} Go de mémoire graphique"
    else:
        tier, why = "standard", (f"{biggest:.0f} Go de mémoire graphique" if biggest else "pas de carte NVIDIA détectée")
    return {"tier": tier, "why": why, "vram_total_gb": round(total, 1), "vram_max_gb": round(biggest, 1), "gpus": n, "ram_gb": round(ram_gb, 1),
            "cores": cores}


def resolve(detected: dict, forced: str | None) -> dict:
    tier = forced if forced in TIERS else detected["tier"]
    return {**detected, "tier": tier, "forced": forced in TIERS and forced != detected["tier"], **TIERS[tier],
            "env": ollama_env(tier, detected.get("gpus", 1))}


def ollama_env(tier: str, gpus: int = 1) -> dict:
    t = TIERS.get(tier, TIERS["standard"])
    env = {"OLLAMA_FLASH_ATTENTION": "1", "OLLAMA_KV_CACHE_TYPE": "q8_0", "OLLAMA_GPU_OVERHEAD": str(int(t["gpu_overhead_gb"] * 1024 ** 3)),
           "OLLAMA_NUM_PARALLEL": str(t["parallel"]), "OLLAMA_MAX_LOADED_MODELS": str(t["loaded"]), "OLLAMA_KEEP_ALIVE": "1h"}
    if gpus >= 2:
        env["OLLAMA_SCHED_SPREAD"] = "1"   # un gros modèle réparti sur toutes les cartes
    return env
