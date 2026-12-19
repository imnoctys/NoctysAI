---
name: debogage
description: Quand un programme plante, renvoie une erreur ou donne un mauvais résultat, et qu'il faut trouver et corriger la cause.
enabled: true
---

# Méthode de débogage

1. Reproduis le problème toi-même (run_python_file / run_tests) et lis la trace d'erreur en entier, en partant du bas.
2. Localise : `search_files` sur le nom de la fonction ou le message, puis `read_lines` autour de la ligne en cause.
3. Formule UNE hypothèse précise sur la cause (pas sur le symptôme).
4. Vérifie-la avant de corriger : petit `run_python` qui isole le cas, ou un print temporaire.
5. Écris un test qui échoue à cause du bug, PUIS corrige avec `edit_file`, puis relance tous les tests.
6. Retire les prints temporaires. Explique en 2-3 phrases la cause réelle et la correction.
