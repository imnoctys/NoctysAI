"""Profils de machine : NoctysAI s'adapte aux petits PC comme aux grosses stations de travail.

  legere    : moins de 5 Go de mémoire graphique, ou 8 Go de RAM ou moins : l'interface s'allège aussi
  standard  : moins de 12 Go de mémoire graphique (ou pas de carte NVIDIA)
  puissante : 12 à 23 Go (RTX 4070 Ti, 4080, 5080…)
  station   : 24 Go et plus, ou plusieurs cartes, ou 20 Go et plus avec 64 Go de RAM (RTX 4090, 5090, A6000, 2× GPU…)

Chaque profil règle Ollama (modèles chargés en même temps, requêtes parallèles, répartition sur plusieurs cartes),
le contexte par défaut, ce que l'équipe de modèles peut faire en parallèle, et les modèles NoctysIA conseillés.
Le profil peut être forcé dans Réglages (machine.tier) : auto | legere | standard | puissante | station.
"""
from __future__ import annotations

import sys

TIERS = {
    "legere": {"label": "Légère", "num_ctx": 8192, "parallel": 1, "loaded": 1, "gpu_overhead_gb": 0.5, "team_parallel": False,
               "desc": "Petit PC ou sans carte graphique dédiée : un petit modèle à la fois, et une interface sans flou, aux fonds animés ralentis."},
    "standard": {"label": "Standard", "num_ctx": 8192, "parallel": 1, "loaded": 1, "gpu_overhead_gb": 1.0, "team_parallel": False,
                 "desc": "Un modèle à la fois, contexte jusqu'à 32 000 selon le modèle, réglages prudents pour ne jamais saturer."},
    "puissante": {"label": "Puissante", "num_ctx": 16384, "parallel": 1, "loaded": 2, "gpu_overhead_gb": 1.0, "team_parallel": False,
                  "desc": "Contexte jusqu'à 32 000, deux modèles gardés en mémoire (rapide + principal) pour passer de l'un à l'autre sans attendre."},
    "station": {"label": "Station de travail", "num_ctx": 32768, "parallel": 4, "loaded": 3, "gpu_overhead_gb": 1.5, "team_parallel": True,
                "desc": "Contexte jusqu'à 64 000, jusqu'à 3 modèles chargés et 4 requêtes en même temps : l'équipe de modèles travaille en parallèle, "
                        "les gros modèles (35B, 120B) sont proposés, et plusieurs cartes graphiques se partagent le travail."},
}


def reserve_for(total_gb: float, choice="auto") -> float:
    """Mémoire (graphique ou vive) que NoctysAI laisse toujours aux autres programmes. Automatique : 4 Go, ou un tiers
    sur une carte ou un PC de moins de 12 Go (4 Go y interdiraient tout modèle correct). Jamais plus des trois quarts."""
    if total_gb <= 0:
        return 0.0
    try:
        want = float(str(choice).replace(",", "."))
    except ValueError:
        want = 4.0 if total_gb >= 11.5 else total_gb / 3
    return round(max(0.0, min(want, total_gb * 0.75)), 1)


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
    elif biggest >= 4.5 and (not ram_gb or ram_gb > 9):
        tier, why = "standard", f"{biggest:.0f} Go de mémoire graphique"
    else:
        tier, why = "legere", (f"{biggest:.0f} Go de mémoire graphique, {ram_gb:.0f} Go de RAM" if biggest else "pas de carte graphique dédiée")
    return {"tier": tier, "why": why, "vram_total_gb": round(total, 1), "vram_max_gb": round(biggest, 1), "gpus": n, "ram_gb": round(ram_gb, 1),
            "cores": cores}


def resolve(detected: dict, forced: str | None, reserve="auto") -> dict:
    tier = forced if forced in TIERS else detected["tier"]
    keep_v, keep_r = reserve_for(detected["vram_max_gb"], reserve), reserve_for(detected["ram_gb"], reserve)
    return {**detected, "reserve_vram_gb": keep_v, "reserve_ram_gb": keep_r, "tier": tier, "forced": forced in TIERS and forced != detected["tier"], **TIERS[tier],
            "env": ollama_env(tier, detected.get("gpus", 1), keep_v)}


def ollama_env(tier: str, gpus: int = 1, reserve_gb: float | None = None) -> dict:
    t = TIERS.get(tier, TIERS["standard"])
    env = {"OLLAMA_FLASH_ATTENTION": "1", "OLLAMA_KV_CACHE_TYPE": "q8_0", "OLLAMA_GPU_OVERHEAD": str(int((t["gpu_overhead_gb"] if reserve_gb is None else reserve_gb) * 1024 ** 3)),
           "OLLAMA_NUM_PARALLEL": str(t["parallel"]), "OLLAMA_MAX_LOADED_MODELS": str(t["loaded"]), "OLLAMA_KEEP_ALIVE": "1h"}
    if gpus >= 2:
        env["OLLAMA_SCHED_SPREAD"] = "1"   # un gros modèle réparti sur toutes les cartes
    return env


def context_for(vram_gb: float, model_gb: float, tier: str, overhead_gb: float = 1.0, f16: bool = False) -> int:
    """Le plus grand contexte qui laisse le modèle entier sur la carte. Le cache (q8) pèse à peu près 1,3 % du modèle
    par millier de tokens ; au-delà de la mémoire libre, une partie du modèle passe au processeur et tout ralentit."""
    base = TIERS.get(tier, TIERS["standard"])["num_ctx"]
    floor, top = 8192, (32768 if tier != "station" else 65536)
    if not vram_gb or not model_gb:
        return base
    room = (vram_gb - overhead_gb - 0.6 - model_gb * 1.05) / ((0.026 if f16 else 0.013) * model_gb) * 1000
    best = floor
    for c in (8192, 12288, 16384, 24576, 32768, 65536):
        if floor <= c <= top and c <= room:
            best = c
    return best


def other_gpus() -> list[dict]:
    """Cartes AMD et Intel (nvidia-smi ne connaît que NVIDIA) : mémoire dédiée lue dans le registre de Windows."""
    if sys.platform != "win32":
        return []
    import winreg
    out, base = [], r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}"
    for i in range(16):
        try:
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, f"{base}\\{i:04d}") as k:
                name = str(winreg.QueryValueEx(k, "DriverDesc")[0])
                mem = winreg.QueryValueEx(k, "HardwareInformation.qwMemorySize")[0]
                mb = (int.from_bytes(mem, "little") if isinstance(mem, bytes) else int(mem)) / 1024 ** 2
        except (OSError, ValueError, TypeError):
            continue
        if mb >= 3000 and name not in [g["name"] for g in out]:      # en dessous : puce intégrée au processeur
            out.append({"name": name, "mem_total_mb": round(mb), "util": None, "mem_used_mb": None, "temp": None, "power": None,
                        "power_limit": None, "fan": None, "clock": None})
    return sorted(out, key=lambda g: -g["mem_total_mb"])
