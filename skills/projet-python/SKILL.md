---
name: projet-python
description: Quand l'utilisateur demande un programme Python complet (plusieurs fichiers, outil, script réutilisable, application).
enabled: true
---

# Projet Python propre

1. Crée un dossier dédié dans le workspace (nom court, en minuscules).
2. Structure minimale :
   - `main.py` : point d'entrée, avec `if __name__ == "__main__":` et des arguments via argparse si utile.
   - modules séparés par responsabilité (ex. `donnees.py`, `calculs.py`), fonctions courtes et nommées clairement.
   - `test_<module>.py` avec pytest : au moins un cas normal ET un cas limite par fonction importante.
   - `README.md` : à quoi ça sert, comment le lancer, exemple.
   - `requirements.txt` seulement si des bibliothèques externes sont nécessaires.
3. Écris d'abord les fonctions cœur, puis les tests, puis `main.py`.
4. Vérifie dans cet ordre : `run_tests`, `lint_python`, puis `run_python_file` sur un exemple réel.
5. Corrige jusqu'à ce que tout passe. Montre à l'utilisateur la commande pour lancer le programme et un exemple de sortie réelle.
