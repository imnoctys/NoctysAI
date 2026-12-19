# Contribuer

1. Forke le dépôt et crée une branche.
2. Le serveur se lance avec `run.bat` (Windows) ou `python backend/main.py`.
3. Avant d'ouvrir une *pull request* : `python outils/verifier_depot.py` doit afficher « tout est bon ».
4. Règle d'or de `backend/main.py` : le bloc `if __name__ == "__main__":` reste **tout en bas**. Ce qui est écrit après n'est jamais chargé.
5. Interface : JavaScript et CSS sans étape de compilation, dans `static/`. Garde le style existant (thèmes sombres, textes en français simple).
6. Pas de clé d'API, de modèle 3D, de voix ni de donnée personnelle dans le dépôt.
