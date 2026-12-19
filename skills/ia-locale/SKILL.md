---
name: ia-locale
description: Choisir, installer et régler des modèles IA locaux (Ollama) selon la VRAM/RAM : quantification, contexte, vitesse, erreurs mémoire.
enabled: true
---

# Modèles IA locaux (Ollama)

1. **Budget mémoire** : poids ≈ paramètres × bits/8 (un 14B en Q4_K_M ≈ 9 Go) + cache de contexte (KV, ~0,5-2 Go pour 8k-32k tokens
   selon le modèle ; KV q8_0 le divise par 2). Vise ≤ 90 % de la VRAM pour rester 100 % GPU.
2. **Quantification** : Q4_K_M = bon compromis ; Q5/Q6 si la VRAM le permet ; Q3 seulement si nécessaire (perte de qualité visible).
3. **Choix par usage** : code → modèles « coder » ; discussion → instruct récents ; vision → modèles VL ; raisonnement → modèles « thinking ».
4. **Erreurs** : « EOF » / « llama runner process has terminated » = souvent mémoire insuffisante → contexte plus petit, modèle plus petit
   ou quantification plus forte ; fermer les apps gourmandes en VRAM ; pilote NVIDIA à jour ; Ollama à jour.
5. **Vitesse** : 100 % GPU (`ollama ps`), FLASH_ATTENTION=1, contexte pas plus grand que nécessaire, un seul modèle chargé.
6. Dans NoctysAI : onglet Modèles → « Choisir pour moi » fait ce calcul automatiquement ; la carte d'aide en cas de plantage montre
   ce qui occupe la mémoire.
