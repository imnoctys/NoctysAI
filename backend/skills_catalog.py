"""Skills intégrés au marketplace : méthodes de travail prêtes à installer (sans internet).
Chaque skill est un SKILL.md : quand l'utiliser (description) et la méthode pas à pas (corps)."""

SKILLS = [
    # ---------------- Code ----------------
    {"name": "debug-python", "logo": "si:python", "title": "Déboguer du Python", "category": "Code",
     "description": "Trouver la vraie cause d'un bug Python (trace, comportement faux, plantage) et la corriger avec une preuve.",
     "body": """# Déboguer du Python

1. **Reproduire** : écris le plus petit script qui déclenche le problème et lance-le. Sans reproduction, pas de correction.
2. **Lire la trace de bas en haut** : la dernière ligne donne le type d'erreur, la dernière frame dans *ton* code donne l'endroit.
3. **Formuler une hypothèse** précise (« `data` est None car l'API renvoie 204 »), puis la vérifier avec un `print(repr(x), type(x))`
   ou un `assert` juste avant la ligne fautive. Une hypothèse à la fois.
4. **Causes fréquentes** : None inattendu, index/clé absente, types mélangés (str/int, bytes/str), encodage (utilise `encoding="utf-8"`),
   chemins Windows (utilise `pathlib.Path`), variable mutable par défaut, import circulaire, version de bibliothèque.
5. **Corriger la cause**, pas le symptôme : pas de `try/except: pass` pour faire taire l'erreur.
6. **Prouver** : relance la reproduction, puis ajoute un test (pytest) qui échouait avant et passe maintenant.
7. Résume : cause, correction, preuve.
"""},
    {"name": "revue-de-code", "title": "Revue de code", "category": "Code",
     "description": "Relire un code ou un diff : bugs, sécurité, performances, lisibilité, avec des corrections concrètes classées par gravité.",
     "body": """# Revue de code

Lis tout le code concerné avant de commenter. Classe chaque remarque : **Bloquant**, **Important**, **Suggestion**.

Vérifie dans cet ordre :
1. **Exactitude** : cas limites (vide, None, très grand, Unicode, fuseaux horaires), erreurs mal gérées, conditions inversées,
   off-by-one, concurrence (données partagées, verrous).
2. **Sécurité** : injection (SQL, commande shell, chemin `..`), secrets dans le code ou les journaux, entrées non validées,
   désérialisation risquée (`pickle`, `yaml.load`), requêtes vers des adresses fournies par l'utilisateur.
3. **Performances** : boucles imbriquées sur de gros volumes, requêtes en boucle (N+1), lectures de fichiers répétées.
4. **Lisibilité** : noms clairs, fonctions courtes, pas de code mort, commentaires qui disent *pourquoi*.
5. **Tests** : ce qui manque pour couvrir le changement.

Pour chaque remarque : l'endroit (fichier:ligne), le problème, un scénario concret qui casse, et le code corrigé.
Termine par un verdict en une phrase.
"""},
    {"name": "tests-pytest", "logo": "si:pytest", "title": "Écrire des tests pytest", "category": "Code",
     "description": "Écrire des tests utiles avec pytest (cas normaux, limites, erreurs), fixtures et mocks, puis les faire passer.",
     "body": """# Tests avec pytest

1. Liste les comportements à garantir : cas normal, cas limites (vide, zéro, énorme, caractères spéciaux), erreurs attendues.
2. Un test = un comportement. Nom explicite : `test_division_par_zero_leve_valueerror`.
3. Structure **Préparer / Agir / Vérifier**.
4. `@pytest.mark.parametrize` pour les variantes d'un même cas.
5. Fixtures (`tmp_path`, `monkeypatch`, fixtures maison) au lieu de fichiers ou variables globales.
6. Réseau, horloge, hasard : remplace-les (`monkeypatch.setattr`, `unittest.mock.patch`) pour des tests rapides et stables.
7. `pytest.raises(TypeErreur, match="...")` pour les erreurs.
8. Lance `python -m pytest -q` ; si un test échoue, corrige le code (ou le test s'il était faux) et relance jusqu'au vert.
9. Donne la commande et le résultat final.
"""},
    {"name": "refactoring", "title": "Refactoriser sans casser", "category": "Code",
     "description": "Restructurer un code (lisibilité, découpage, duplication) en gardant exactement le même comportement.",
     "body": """# Refactoriser sans casser

1. **Filet de sécurité d'abord** : s'il n'y a pas de tests, écris des tests de caractérisation qui figent le comportement actuel.
2. Petits pas, un seul type de changement à la fois : renommer, extraire une fonction, supprimer une duplication,
   remplacer des conditions imbriquées par des retours anticipés, introduire une dataclass.
3. Relance les tests après chaque pas.
4. Ne change pas le comportement en même temps (les corrections de bugs se font dans un pas séparé, annoncé).
5. Préfère le code simple et explicite au code « malin ».
6. À la fin : résumé des changements et preuve que les tests passent.
"""},
    {"name": "api-fastapi", "logo": "si:fastapi", "title": "Créer une API FastAPI", "category": "Code",
     "description": "Construire une API web Python propre avec FastAPI : routes, validation Pydantic, erreurs, tests et lancement.",
     "body": """# API avec FastAPI

1. Structure : `app/main.py` (application), `app/models.py` (schémas Pydantic), `app/routes/`, `tests/`.
2. Schémas Pydantic pour chaque entrée et sortie (`BaseModel`, `Field(..., min_length=1)`).
3. Routes typées : `@app.get("/items/{item_id}", response_model=Item)` ; codes HTTP corrects (201 création, 404 absent,
   422 validation géré par FastAPI) via `HTTPException`.
4. Dépendances (`Depends`) pour la base de données et l'authentification.
5. Persistance simple : SQLite + SQLModel ou SQLAlchemy ; jamais de SQL construit par concaténation.
6. Tests avec `fastapi.testclient.TestClient` (ou `httpx.AsyncClient`).
7. Lancement : `uvicorn app.main:app --reload` ; documentation automatique sur /docs.
8. Fournis `requirements.txt` et un README avec les commandes.
"""},
    {"name": "powershell", "logo": "fav:learn.microsoft.com", "title": "Scripts PowerShell sûrs", "category": "Code",
     "description": "Écrire des scripts PowerShell fiables pour Windows : paramètres, erreurs, chemins, encodage, journal.",
     "body": """# Scripts PowerShell

- En tête : `param(...)` typés, `Set-StrictMode -Version Latest`, `$ErrorActionPreference = 'Stop'`.
- Chemins : `Join-Path`, `Test-Path`, guillemets autour des chemins (espaces, accents).
- Encodage : enregistre le .ps1 en UTF-8 avec BOM s'il contient des accents ; `-Encoding utf8` pour les écritures.
- Erreurs : `try { } catch { Write-Error $_; exit 1 }` ; codes de sortie explicites.
- Actions risquées (suppression, registre) : `-WhatIf` d'abord, puis confirmation.
- Sortie lisible : `Write-Host` pour l'utilisateur, objets pour le pipeline.
- Tester dans la sandbox quand c'est possible ; donner la commande de lancement :
  `powershell -NoProfile -ExecutionPolicy Bypass -File script.ps1`.
"""},
    {"name": "docker", "logo": "si:docker", "title": "Dockeriser un projet", "category": "Code",
     "description": "Écrire un Dockerfile et un docker-compose légers et sûrs pour un projet, puis vérifier qu'ils démarrent.",
     "body": """# Dockeriser un projet

1. Image de base minimale et versionnée (`python:3.12-slim`, `node:22-alpine`).
2. Copier d'abord les fichiers de dépendances, installer, **puis** copier le code (cache efficace).
3. `pip install --no-cache-dir` ; `npm ci --omit=dev`.
4. Utilisateur non-root (`USER app`), `WORKDIR /app`, `EXPOSE` du port, `CMD` en forme tableau.
5. `.dockerignore` : .git, venv, node_modules, .env, __pycache__.
6. Secrets par variables d'environnement au lancement, jamais dans l'image.
7. docker-compose pour plusieurs services (base de données, cache), avec volumes nommés et `healthcheck`.
8. Vérifie : `docker build`, `docker run`, appel du service ; corrige jusqu'à ce que ça démarre.
"""},
    {"name": "sql", "logo": "si:postgresql", "title": "Requêtes SQL justes", "category": "Code",
     "description": "Écrire, expliquer et optimiser des requêtes SQL (jointures, agrégats, fenêtres, index) en vérifiant les résultats.",
     "body": """# SQL

1. Regarde le schéma (tables, clés, types) avant d'écrire.
2. Construis la requête par étapes (CTE `WITH`) et vérifie chaque étape sur un échantillon (`LIMIT 10`).
3. Jointures : vérifie le nombre de lignes avant/après (doublons dus à une jointure 1-N ?).
4. `GROUP BY` : chaque colonne non agrégée y figure ; `HAVING` pour filtrer les agrégats.
5. Fonctions de fenêtre (`ROW_NUMBER() OVER (PARTITION BY ... ORDER BY ...)`) pour les classements et cumuls.
6. NULL : `COALESCE`, `IS NULL` (jamais `= NULL`).
7. Lenteur : `EXPLAIN`, index sur les colonnes de filtre et de jointure, éviter `SELECT *` et les fonctions sur colonnes indexées.
8. Toujours des requêtes paramétrées dans le code.
"""},
    {"name": "regex", "title": "Expressions régulières", "category": "Code",
     "description": "Écrire et tester une expression régulière (Python) avec des exemples qui doivent et ne doivent pas correspondre.",
     "body": """# Expressions régulières

1. Écris d'abord 5 exemples qui doivent correspondre et 5 qui ne doivent pas.
2. Construis la regex pas à pas ; ancre-la (`^...$` ou `\\b`) ; préfère les classes précises (`[0-9]`, `[^\"]*`) à `.*`.
3. Groupes nommés `(?P<annee>\\d{4})` pour la lisibilité ; `re.VERBOSE` pour les longues regex commentées.
4. Teste en Python sur tous les exemples et affiche le tableau des résultats.
5. Attention aux quantificateurs imbriqués (`(a+)+`) : risque de lenteur catastrophique.
6. Si la structure est complexe (HTML, JSON, CSV), utilise un vrai analyseur plutôt qu'une regex.
"""},
    {"name": "git", "logo": "si:git", "title": "Git sans douleur", "category": "Code",
     "description": "Utiliser Git proprement : branches, commits clairs, résolution de conflits, annuler une erreur sans perdre de travail.",
     "body": """# Git

- Avant tout : `git status` et `git log --oneline -10` pour savoir où on en est.
- Une branche par sujet : `git switch -c fonction/nom`.
- Commits petits et clairs : verbe à l'impératif, quoi et pourquoi.
- Conflits : `git status` liste les fichiers ; garde les deux intentions, supprime les marqueurs, teste, puis `git add` et continue.
- Annuler sans perdre : `git restore fichier` (modifs non commitées), `git revert <commit>` (commit déjà partagé),
  `git reset --soft HEAD~1` (défaire le dernier commit local en gardant les changements). `git reflog` retrouve presque tout.
- Jamais de `push --force` sur une branche partagée sans accord ; jamais de secrets dans un commit (.gitignore, .env).
"""},
    {"name": "perf-python", "logo": "si:python", "title": "Accélérer un code Python", "category": "Code",
     "description": "Mesurer puis accélérer un programme Python lent (profilage, structures de données, vectorisation, parallélisme).",
     "body": """# Accélérer du Python

1. **Mesurer** avant de toucher : `python -m cProfile -s cumtime script.py` ou `time.perf_counter()` autour des blocs.
2. Optimise uniquement le point chaud (souvent < 10 % du code).
3. Structures : `set`/`dict` pour les recherches (O(1)), `collections.deque`, `bisect`, éviter les concaténations de chaînes en boucle.
4. Calcul numérique : NumPy / pandas vectorisés au lieu de boucles Python.
5. E/S réseau : `asyncio` + `httpx` ou un pool de threads ; calcul CPU : `multiprocessing` / `concurrent.futures.ProcessPoolExecutor`.
6. Mise en cache : `functools.lru_cache` pour les fonctions pures.
7. Re-mesure et donne le gain (avant/après) ; vérifie que le résultat est identique.
"""},
    {"name": "securite-code", "title": "Audit de sécurité d'un code", "category": "Code",
     "description": "Chercher les failles d'un code ou d'une appli (injections, secrets, authentification, dépendances) et proposer les correctifs.",
     "body": """# Audit de sécurité

Pour chaque point : constat, gravité, scénario d'exploitation en une phrase, correctif.

1. **Entrées** : tout ce qui vient de l'utilisateur, d'un fichier ou du réseau est validé (type, taille, format).
2. **Injections** : SQL paramétré, pas de `shell=True` avec des données externes, chemins normalisés et confinés, échappement HTML.
3. **Secrets** : aucun mot de passe ou clé dans le code ou les journaux ; `.env` dans `.gitignore`.
4. **Authentification et sessions** : mots de passe hachés (argon2/bcrypt), cookies `HttpOnly`/`Secure`/`SameSite`, CSRF.
5. **Autorisations** : chaque action vérifie que l'utilisateur a le droit (pas seulement l'interface).
6. **Dépendances** : versions à jour (`pip-audit`, `npm audit`).
7. **Réseau** : HTTPS, pas de requête vers une adresse fournie par l'utilisateur sans liste blanche (SSRF).
"""},
    # ---------------- Données ----------------
    {"name": "analyse-donnees", "logo": "si:pandas", "title": "Analyser des données (pandas)", "category": "Données",
     "description": "Explorer et analyser un fichier CSV/Excel avec pandas : qualité, statistiques, tendances, conclusions chiffrées.",
     "body": """# Analyse de données avec pandas

1. Charger : `pd.read_csv(..., encoding="utf-8")` ou `pd.read_excel` ; afficher `shape`, `dtypes`, `head()`.
2. Qualité : valeurs manquantes (`isna().sum()`), doublons, types à corriger (dates avec `pd.to_datetime`, nombres avec virgule).
3. Statistiques : `describe()`, répartitions (`value_counts()`), corrélations utiles.
4. Questions précises → `groupby`, `pivot_table`, `resample` pour le temps.
5. Graphiques (matplotlib) enregistrés en PNG dans le workspace, avec titres et unités.
6. Conclusions : 3 à 5 constats chiffrés, les limites des données, et les prochaines analyses possibles.
7. Toujours calculer avec du code ; ne jamais estimer un chiffre de tête.
"""},
    {"name": "graphiques", "logo": "fav:matplotlib.org", "title": "Graphiques clairs", "category": "Données",
     "description": "Choisir et produire le bon graphique (matplotlib) : type adapté, axes lisibles, couleurs sobres, titre qui dit la conclusion.",
     "body": """# Graphiques clairs

- Évolution dans le temps → courbes ; comparaison de catégories → barres horizontales triées ; répartition → histogramme ;
  relation entre deux mesures → nuage de points. Pas de camembert au-delà de 3 parts.
- Titre = la conclusion (« Les ventes doublent en mars »), axes avec unités, source en bas.
- Une couleur d'accent pour ce qui compte, gris pour le reste ; pas de 3D, pas d'ombres.
- Barres qui commencent à zéro ; nombres lisibles (séparateurs de milliers).
- Enregistre en PNG 150 dpi (`plt.savefig(..., dpi=150, bbox_inches="tight")`) et montre le fichier.
"""},
    {"name": "scraping", "logo": "fav:crummy.com", "title": "Extraire des données d'un site", "category": "Données",
     "description": "Récupérer des données d'un site web proprement : API d'abord, sinon HTML, en respectant le site, puis les nettoyer.",
     "body": """# Extraire des données d'un site

1. Cherche d'abord une API officielle, un flux RSS ou un export : plus fiable que le HTML.
2. Respecte le site : lis robots.txt et les conditions, une requête par seconde maximum, un User-Agent honnête, cache local.
3. Page statique : `httpx` + `BeautifulSoup` (sélecteurs CSS stables). Page dynamique : le navigateur (Playwright).
4. Pagination : suis le lien « suivant » ou le paramètre de page jusqu'à la fin ; arrête-toi sur une limite raisonnable.
5. Nettoie : espaces, prix en nombres, dates en ISO ; enlève les doublons.
6. Enregistre en CSV/JSON dans le workspace et indique le nombre de lignes.
7. Jamais de contournement de connexion, de CAPTCHA ou de paywall : demande à l'utilisateur.
"""},
    # ---------------- Écriture ----------------
    {"name": "email-pro", "title": "E-mails professionnels", "category": "Écriture",
     "description": "Rédiger un e-mail professionnel clair et efficace (demande, relance, refus, excuse, négociation), avec un objet précis.",
     "body": """# E-mails professionnels

1. Identifie le but (ce que le destinataire doit faire ou savoir) et le ton (relation, enjeu).
2. Objet précis : action + sujet + échéance (« Validation du devis Dupont avant vendredi »).
3. Première phrase = l'essentiel. Contexte ensuite, en 2-3 phrases maximum.
4. Une demande claire, avec une date. Faciliter la réponse (options, oui/non).
5. Ton : poli, direct, sans formules creuses ; vouvoiement par défaut.
6. Relance : rappelle le message précédent en une ligne et propose une nouvelle échéance.
7. Propose 2 versions si l'enjeu est délicat (ferme / conciliante).
"""},
    {"name": "resume", "title": "Résumer un document", "category": "Écriture",
     "description": "Résumer fidèlement un long texte, PDF ou réunion : l'essentiel d'abord, chiffres exacts, décisions et actions.",
     "body": """# Résumer un document

1. Lis tout le document avant d'écrire.
2. Commence par une phrase qui dit de quoi il s'agit et la conclusion principale.
3. Puis 5 à 10 points clés, dans l'ordre d'importance, avec les chiffres exacts du texte.
4. Décisions, actions à faire (qui, quoi, quand), questions ouvertes.
5. Ne rien inventer ; signaler ce qui est ambigu. Citer la page ou la section pour les points importants.
6. Adapter la longueur : demande de « en bref » = 5 lignes maximum.
"""},
    {"name": "traduction", "logo": "si:deepl", "title": "Traduire avec justesse", "category": "Écriture",
     "description": "Traduire un texte en gardant le sens, le ton et le registre, avec les termes techniques justes.",
     "body": """# Traduction

1. Identifie le registre (familier, professionnel, juridique, technique) et le public.
2. Traduis le sens, pas mot à mot ; garde la longueur et le rythme proches de l'original.
3. Termes techniques : utilise l'équivalent consacré dans la langue cible ; garde l'original entre parenthèses au premier usage si utile.
4. Expressions idiomatiques : un équivalent naturel, pas une traduction littérale.
5. Ne traduis pas les noms propres, les marques, le code, les commandes.
6. Relis à voix « haute » dans la langue cible ; signale les passages ambigus et le choix fait.
"""},
    {"name": "redaction-web", "logo": "si:wordpress", "title": "Rédaction web et SEO", "category": "Écriture",
     "description": "Écrire un article ou une page web lisible et bien référencé : intention de recherche, plan, titres, méta-description.",
     "body": """# Rédaction web

1. Intention : que cherche le lecteur ? Une réponse, un comparatif, un tutoriel ?
2. Titre (≤ 60 caractères) avec le mot-clé principal ; méta-description (≤ 155 caractères) qui donne envie de cliquer.
3. Réponse directe dans le premier paragraphe.
4. Plan en H2/H3 clairs, paragraphes courts, listes quand on énumère, exemples concrets.
5. Mots-clés naturels, jamais de bourrage ; liens vers des sources fiables.
6. Conclusion avec la prochaine action pour le lecteur.
"""},
    {"name": "cv-lettre", "title": "CV et lettre de motivation", "category": "Écriture",
     "description": "Rédiger ou améliorer un CV et une lettre de motivation ciblés sur une offre, avec des réalisations chiffrées.",
     "body": """# CV et lettre de motivation

CV :
1. Relis l'offre : extrais les 5 compétences et mots-clés attendus.
2. Titre du CV = le poste visé. Résumé de 3 lignes orienté valeur.
3. Expériences : verbe d'action + réalisation chiffrée (« Réduit le temps de traitement de 40 % »).
4. Une page (deux pour plus de 10 ans d'expérience), mise en page sobre, pas de photo sauf usage du pays.

Lettre :
1. Accroche liée à l'entreprise (un projet, une valeur, une actualité).
2. Ce que tu apportes : 2-3 preuves concrètes en lien avec l'offre.
3. Pourquoi cette entreprise. 4. Demande d'entretien. Moins d'une page.
"""},
    # ---------------- Recherche ----------------
    {"name": "recherche-approfondie", "title": "Recherche approfondie", "category": "Recherche",
     "description": "Mener une recherche complète et recoupée sur un sujet : plusieurs sources fiables, contradictions signalées, synthèse sourcée.",
     "body": """# Recherche approfondie

1. Découpe la question en 3 à 6 sous-questions.
2. Pour chacune, cherche plusieurs sources de types différents (officielles, presse sérieuse, études, documentation).
3. Lis les pages, pas seulement les extraits. Note la date de chaque source.
4. Recoupe : un fait important doit venir de deux sources indépendantes. Signale les contradictions et ce qui est incertain.
5. Synthèse : réponse directe d'abord, puis le détail par sous-question, chaque affirmation avec sa source (lien).
6. Termine par les limites (données manquantes, sources anciennes) et ce qu'il faudrait vérifier ensuite.
"""},
    {"name": "veille", "title": "Veille sur un sujet", "category": "Recherche",
     "description": "Faire une veille régulière : nouveautés importantes d'une période, triées, résumées et sourcées, sans doublons.",
     "body": """# Veille

1. Définis la période (ex. 7 derniers jours) et les sources (sites spécialisés, blogs officiels, GitHub, arXiv, flux RSS).
2. Collecte large, puis garde seulement ce qui est nouveau et important ; supprime les doublons (même info, plusieurs sites).
3. Pour chaque élément : titre, date, 2 lignes « ce que ça change », lien.
4. Classe par importance ; mets en tête les 3 points à retenir.
5. Enregistre le résultat (workspace/veille-AAAA-MM-JJ.md) et mémorise les sujets déjà traités pour la prochaine fois.
"""},
    {"name": "verification-faits", "title": "Vérifier une information", "category": "Recherche",
     "description": "Vérifier si une affirmation, un chiffre ou une image est vrai : origine, sources primaires, contexte, verdict nuancé.",
     "body": """# Vérifier une information

1. Reformule l'affirmation exacte à vérifier.
2. Remonte à la source primaire (étude, communiqué, texte de loi, données officielles), pas aux reprises.
3. Vérifie la date et le contexte (citation tronquée, chiffre d'une autre année, autre pays).
4. Cherche les démentis et les vérifications existantes (sites de fact-checking).
5. Verdict : vrai, faux, trompeur ou invérifiable, avec les preuves et le degré de certitude.
"""},
    # ---------------- Productivité ----------------
    {"name": "plan-projet", "title": "Planifier un projet", "category": "Productivité",
     "description": "Transformer un objectif flou en plan concret : livrables, étapes, durées, risques, première action dès aujourd'hui.",
     "body": """# Planifier un projet

1. Objectif en une phrase et critère de réussite mesurable.
2. Livrables (ce qui existera à la fin).
3. Étapes découpées en tâches de moins d'une journée, dans l'ordre des dépendances.
4. Estimation de durée par tâche (fourchette), et marge de 20 %.
5. Risques principaux et parade pour chacun.
6. Jalons datés ; première action faisable aujourd'hui en moins de 30 minutes.
7. Propose de créer les tâches de fond ou les routines nécessaires dans l'onglet Tâches.
"""},
    {"name": "compte-rendu", "title": "Compte rendu de réunion", "category": "Productivité",
     "description": "Transformer des notes ou une transcription de réunion en compte rendu : décisions, actions (qui/quoi/quand), points ouverts.",
     "body": """# Compte rendu de réunion

En-tête : date, participants, objet.
1. **Décisions** prises (une ligne chacune).
2. **Actions** : tableau Qui / Quoi / Pour quand.
3. **Points ouverts** et désaccords, avec qui doit trancher.
4. Résumé des échanges importants (court, neutre, sans attribuer de propos incertains).
5. Prochaine réunion si prévue.
Ne rien inventer : ce qui manque dans les notes est signalé « à confirmer ».
"""},
    {"name": "apprendre-un-sujet", "title": "Apprendre un sujet vite", "category": "Productivité",
     "description": "Construire un parcours pour apprendre un sujet : notions clés dans l'ordre, exemples, exercices corrigés, révisions espacées.",
     "body": """# Apprendre un sujet

1. Demande le niveau actuel et l'objectif (comprendre, réussir un examen, pratiquer).
2. Liste les 10 à 20 notions clés, dans l'ordre où elles s'appuient les unes sur les autres.
3. Pour chaque notion : explication simple, exemple concret, erreur fréquente, mini-exercice.
4. Corrige les réponses en expliquant le raisonnement.
5. Planifie des révisions espacées (J+1, J+3, J+7, J+21) — propose une routine dans l'onglet Tâches.
6. Mémorise ce que l'utilisateur maîtrise déjà pour ne pas le répéter.
"""},
    # ---------------- Windows ----------------
    {"name": "depannage-windows", "logo": "fav:support.microsoft.com", "title": "Dépanner Windows", "category": "Système",
     "description": "Diagnostiquer et résoudre un problème Windows (lenteur, plantage, réseau, pilote, disque) étape par étape, sans risque.",
     "body": """# Dépanner Windows

1. Décris le symptôme exact, depuis quand, ce qui a changé (mise à jour, nouveau logiciel, pilote).
2. Commence par le moins risqué : redémarrage, espace disque, Gestionnaire des tâches (processus gourmand), mises à jour.
3. Journaux : Observateur d'événements (Système, Application), message d'erreur exact.
4. Fichiers système : `sfc /scannow`, puis `DISM /Online /Cleanup-Image /RestoreHealth` (invite administrateur).
5. Réseau : `ipconfig /all`, `ping`, `nslookup`, `netsh winsock reset` si besoin.
6. Pilotes : version du fabricant (carte graphique : site NVIDIA), retour à la version précédente si le problème est récent.
7. Avant tout changement important : point de restauration. Explique chaque commande avant de la proposer.
"""},
    # ---------------- Nouveaux skills (2026.12.11) ----------------
    {"name": "navigateur-ia", "title": "Piloter le navigateur IA", "category": "Recherche",
     "description": "Faire une tâche sur de vrais sites (filtres, plusieurs pages, formulaires de recherche, comparaison de fiches) avec browser_agent, proprement et vite.",
     "body": """# Piloter le navigateur IA (browser_agent)

**Quand** : la réponse demande de *naviguer* (cliquer des filtres, ouvrir plusieurs fiches, paginer, utiliser la recherche interne d'un site).
Pour une simple lecture de page, `fetch_page` est 10× plus rapide : garde browser_agent pour ce qui l'exige.

1. **Écris une tâche autonome et mesurable**, comme pour un stagiaire qui ne te voit pas :
   - le ou les sites précis (« sur ldlc.com puis materiel.net ») ;
   - ce qu'il faut relever, champ par champ (« nom exact, prix TTC, disponibilité, lien ») ;
   - le critère d'arrêt (« dès que tu as 5 offres en stock ») ;
   - le format du rendu (« une ligne par offre : nom | prix | dispo | lien »).
2. **max_steps** : 10 à 15 pour un site, 25 pour 2-3 sites, 40 au-delà. Trop haut = lent et coûteux.
3. **Découpe** les grosses missions : un appel par site, puis compare toi-même. C'est plus fiable qu'un appel géant.
4. **Lis le résultat avec esprit critique** : vérifie qu'il cite des URLs ; un prix sans lien ne compte pas.
   Si un chiffre est crucial, contrôle-le avec `fetch_page` sur l'URL rapportée.
5. **Blocages** : connexion, CAPTCHA, paiement, vérification d'âge ou d'identité → l'agent s'arrête. Ne relance pas en boucle :
   passe la main à l'utilisateur avec ask_user en expliquant précisément quoi faire.
6. **Restitue** : tableau récapitulatif, la meilleure option en premier, chaque ligne avec son lien et la date/heure du relevé.
"""},
    {"name": "comparateur-prix", "title": "Comparer des prix du jour", "category": "Recherche",
     "description": "Trouver le meilleur prix RÉEL du jour d'un produit (prix affiché sur la fiche, stock, livraison), sans se fier aux prix en cache des moteurs.",
     "body": """# Comparer des prix du jour

1. **Identifie le produit exactement** : modèle, variante, capacité, référence constructeur. Note les variantes à ne pas confondre
   (ex. RTX 5080 vs 5080 Super, modèle OC vs standard).
2. **Commence par `price_check(product=...)`** : il ouvre les vraies fiches et relève le prix affiché aujourd'hui.
3. **Complète** sur 3 à 6 marchands sérieux du pays de l'utilisateur (pour la France : LDLC, Materiel.net, TopAchat, Amazon.fr,
   Fnac/Darty, Cdiscount, Rue du Commerce, Boulanger) : `fetch_page` sur la fiche, ou `browser_agent` si la recherche du site est nécessaire.
4. **Rejette** : prix des extraits de moteurs de recherche (souvent périmés), annonces sponsorisées sans fiche, vendeurs marketplace douteux
   (note < 90 %, expédié de l'étranger sans le dire), produits « reconditionnés » mélangés aux neufs (sépare-les).
5. **Compare le coût total** : prix + livraison, disponibilité réelle (en stock / sur commande / date), garantie, retour.
6. **Restitue** : tableau trié par coût total, colonnes Marchand | Prix | Livraison | Dispo | Lien | Relevé à HH:MM.
   Meilleure offre en premier avec une phrase de verdict. Rappelle que les prix bougent vite et donne l'heure du relevé.
"""},
    {"name": "api-integration", "title": "Intégrer une API", "category": "Code",
     "description": "Brancher une API REST externe proprement : auth, pagination, erreurs, quotas, retries, tests, secrets hors du code.",
     "body": """# Intégrer une API

1. **Lis la doc officielle** (research ou fetch_page) : URL de base, authentification, limites de débit, pagination, formats d'erreur.
   Note la version de l'API.
2. **Secrets** : jamais en dur. Variables d'environnement ou coffre (le gestionnaire de comptes) ; ne les affiche jamais.
3. **Client minimal** : une fonction par endpoint utilisé, `timeout` explicite (10-30 s), en-têtes communs centralisés.
4. **Erreurs** : distingue 4xx (ta faute : ne pas réessayer sauf 429) et 5xx/réseau (réessayer avec backoff exponentiel + jitter,
   3-5 tentatives). Respecte `Retry-After`. Message d'erreur clair avec le code HTTP et le corps utile.
5. **Pagination** : boucle jusqu'à la fin (curseur/`next`), avec une limite de sécurité.
6. **Teste réellement** un appel dans la sandbox (avec une clé de test si possible), puis écris des tests avec réponses simulées
   (`respx`, `responses`, ou un faux serveur).
7. Donne à l'utilisateur : le code, comment fournir la clé, un exemple d'appel, les limites connues (quotas, coûts).
"""},
    {"name": "web-app", "title": "Créer une application web", "category": "Code",
     "description": "Construire une petite application web complète (frontend + backend) qui marche du premier coup, testée dans la sandbox.",
     "body": """# Créer une application web

1. **Cadre** en 3 lignes : ce que fait l'app, pour qui, les 3 écrans ou actions indispensables. Pas de fonctionnalités en trop.
2. **Pile simple par défaut** : un seul fichier HTML (HTML/CSS/JS sans build) si possible ; sinon FastAPI + HTML statique,
   ou Vite + React si l'utilisateur le veut. SQLite pour stocker.
3. **Structure** : `app/main.py` (API), `app/static/` (interface), `requirements.txt`, `README.md` (lancer en 2 commandes).
4. **Interface** : responsive, accessible (labels, contraste, focus visible), états vides et messages d'erreur utiles, pas de lorem ipsum.
5. **Lance-la vraiment** dans la sandbox (`start_process`), appelle chaque route avec curl/httpx, ouvre la page dans le navigateur
   de la VM et fais une capture pour vérifier le rendu.
6. **Corrige** tout ce qui casse, puis relance.
7. Livre : arborescence, commandes pour lancer sur Windows (PowerShell), capture d'écran, idées d'amélioration (une ou deux).
"""},
    {"name": "javascript-ts", "logo": "si:typescript", "title": "JavaScript / TypeScript", "category": "Code",
     "description": "Écrire, déboguer ou moderniser du JavaScript/TypeScript (Node, navigateur) avec des types sûrs et du code testé.",
     "body": """# JavaScript / TypeScript

1. **Contexte** : Node ou navigateur ? Version de Node ? ESM (`import`) ou CommonJS ? Framework ? Vérifie `package.json`.
2. **Style moderne** : `const`/`let`, async/await (pas de callbacks imbriqués), optional chaining `?.`, `??`, modules ES.
3. **TypeScript** : `strict: true`, types aux frontières (entrées/sorties d'API), `unknown` plutôt que `any`, unions discriminées
   pour les états, `zod` pour valider les données externes.
4. **Pièges** : `this` perdu dans les callbacks, comparaison `==`, promesses non attendues (oubli de `await`), mutation d'objets partagés,
   fuites d'écouteurs, `forEach` avec async.
5. **Teste** : `node --check`, `tsc --noEmit`, et des tests `vitest`/`node:test` pour la logique. Exécute dans la sandbox.
6. Livre du code complet, avec les commandes d'installation (`npm i ...`) et de lancement.
"""},
    {"name": "optimiser-prompt", "title": "Écrire un excellent prompt", "category": "Productivité",
     "description": "Rédiger ou améliorer un prompt (pour toi-même, un autre modèle, une tâche de fond, un agent) afin d'obtenir des résultats fiables.",
     "body": """# Écrire un excellent prompt

1. **Le but et le contexte** d'abord : qui est le lecteur final, à quoi sert le résultat, ce qui compte le plus (exactitude, ton, brièveté).
2. **La tâche, précise et mesurable** : verbes d'action, quantités (« 5 idées », « 200 mots max »), critères de réussite.
3. **Les entrées** clairement délimitées (balises XML ou blocs ```), séparées des instructions.
4. **Le format de sortie** exact : structure, langue, markdown ou JSON (avec un exemple de schéma).
5. **Des exemples** (1 à 3) variés quand le style compte ; un contre-exemple si une erreur est fréquente.
6. **Les contraintes** formulées positivement (« écris en phrases courtes » plutôt que « n'écris pas de longues phrases »).
7. **Pour un agent** : outils disponibles, ordre conseillé, quand s'arrêter, quoi faire en cas de blocage.
8. **Teste** le prompt sur 2-3 cas, observe les échecs, corrige le prompt (pas les sorties à la main). Garde une version finale propre.
"""},
    {"name": "analyse-fichier", "title": "Analyser un document", "category": "Données",
     "description": "Lire un PDF, Word, Excel, CSV ou une image et en extraire l'essentiel, les chiffres et les points d'attention, sans rien inventer.",
     "body": """# Analyser un document

1. **Ouvre le fichier réellement** (read_file, run_python avec pypdf / python-docx / pandas / openpyxl, ou la vision pour une image).
   Ne résume jamais un document que tu n'as pas lu.
2. **Inventaire** : type, nombre de pages/feuilles/lignes, structure (sections, colonnes), date, auteur si présent.
3. **Contenu** : thèse ou objet du document, chiffres clés (avec leur page/cellule), décisions, échéances, obligations.
4. **Points d'attention** : incohérences, clauses inhabituelles, données manquantes, totaux qui ne tombent pas juste (recalcule-les).
5. **Réponse** : résumé en 5 lignes d'abord, puis le détail organisé, chaque affirmation avec sa référence (« p. 4 », « feuille Ventes, C12 »).
6. Propose une action concrète (répondre, corriger, comparer avec une autre version).
"""},
    {"name": "excel-formules", "logo": "si:microsoftexcel", "title": "Excel et formules", "category": "Données",
     "description": "Créer ou réparer des classeurs Excel : formules (RECHERCHEX, SOMME.SI.ENS, tableaux dynamiques), mise en forme, graphiques, macros simples.",
     "body": """# Excel et formules

1. **Comprends la structure** : feuilles, en-têtes, plages, version d'Excel (365 a RECHERCHEX, FILTRE, UNIQUE, LET, LAMBDA).
2. **Formules en français** si l'Excel de l'utilisateur est en français (RECHERCHEX, SOMME.SI.ENS, SIERREUR, INDEX/EQUIV),
   séparateur `;`. Donne aussi l'équivalent anglais si utile.
3. **Bonnes pratiques** : tableaux structurés (Ctrl+L) et références `Tableau[Colonne]`, pas de valeurs en dur dans les formules,
   une hypothèse par cellule nommée, `SIERREUR` seulement là où une erreur est normale.
4. **Générer un fichier** : `openpyxl` dans la sandbox, avec les formules (pas seulement les valeurs), formats nombre/date,
   largeur de colonnes, figer la ligne d'en-tête, filtre automatique. Vérifie en le relisant.
5. **Réparer** : trouve #N/A, #REF!, #VALEUR! et explique la cause de chacune avant de corriger.
6. Livre le fichier dans le workspace et explique comment s'en servir en 3 lignes.
"""},
    {"name": "securite-pc", "title": "Sécuriser son PC", "category": "Système",
     "description": "Faire un bilan de sécurité d'un PC Windows (mises à jour, antivirus, comptes, mots de passe, sauvegardes) et donner un plan clair.",
     "body": """# Sécuriser son PC (Windows)

1. **État des lieux** avec des commandes en lecture seule, expliquées avant d'être proposées :
   `Get-ComputerInfo | Select OsName,OsVersion`, `Get-MpComputerStatus` (Defender), `Get-HotFix | Sort InstalledOn -Desc | Select -First 5`,
   `Get-LocalUser`, `Get-NetFirewallProfile`, `manage-bde -status` (BitLocker).
2. **Priorités** dans cet ordre : mises à jour Windows et pilotes, antivirus actif, pare-feu actif, compte utilisateur non-admin au quotidien,
   gestionnaire de mots de passe + 2FA sur l'e-mail et les comptes importants, sauvegarde 3-2-1, chiffrement du disque.
3. **Programmes** : désinstaller ce qui n'est plus utilisé, se méfier des « optimiseurs » et cracks, navigateurs à jour, extensions minimales.
4. **Signes d'infection** : processus inconnus gourmands, nouvelles tâches planifiées, extensions ajoutées seules ; scan hors-ligne Defender.
5. **Plan** : liste numérotée, de la plus importante à la moins importante, chaque étape avec la commande ou le chemin exact dans les Paramètres.
6. Ne désactive jamais une protection sans le dire clairement et sans dire comment la réactiver.
"""},
    {"name": "linux-serveur", "logo": "si:linux", "title": "Linux et serveurs", "category": "Système",
     "description": "Administrer un serveur Linux : installation de services, systemd, nginx, pare-feu, certificats, logs, diagnostic.",
     "body": """# Linux et serveurs

1. **Identifie le système** : `cat /etc/os-release`, `uname -a`, ressources (`free -h`, `df -h`, `nproc`).
2. **Services** avec systemd : unité dans `/etc/systemd/system/x.service` (User dédié, `Restart=on-failure`, `WorkingDirectory`,
   `EnvironmentFile`), puis `systemctl daemon-reload && systemctl enable --now x`, logs `journalctl -u x -f`.
3. **Web** : nginx en reverse proxy, HTTPS avec certbot, en-têtes de sécurité, limite de taille de requête.
4. **Sécurité** : clés SSH (pas de mot de passe), `PermitRootLogin no`, pare-feu `ufw` (ports nécessaires seulement), mises à jour auto,
   fail2ban.
5. **Diagnostic** : `ss -tlnp` (ports), `top`/`htop`, `journalctl -p err -b`, `dmesg -T | tail`, espace disque, permissions.
6. Teste chaque commande dans la VM avant de la donner ; signale celles qui sont destructrices. Fournis un script idempotent si c'est répétable.
"""},
    {"name": "seo", "title": "SEO et contenu web", "category": "Écriture",
     "description": "Optimiser une page ou un site pour les moteurs de recherche : intention de recherche, structure, balises, performance, contenu utile.",
     "body": """# SEO et contenu web

1. **Intention de recherche** : quelle question l'internaute se pose, quels résultats Google montre déjà (fais la recherche), ce qui manque.
2. **Contenu** : répondre mieux que les pages en tête — complet, à jour, exemples concrets, expertise visible. Pas de bourrage de mots-clés.
3. **Structure** : un seul H1 clair, H2/H3 logiques, paragraphes courts, liste et tableau quand ça aide, FAQ si pertinent.
4. **Balises** : `<title>` ≤ 60 caractères avec le mot-clé principal, meta description ≤ 155 caractères incitative, URL courte,
   `alt` descriptifs, données structurées (JSON-LD) adaptées.
5. **Technique** : vitesse (images compressées, lazy-loading), mobile, HTTPS, sitemap, liens internes vers les pages importantes, pas de 404.
6. Livre : une liste de corrections triées par impact, puis le texte ou le code corrigé prêt à coller.
"""},
    {"name": "reseaux-sociaux", "title": "Posts réseaux sociaux", "category": "Écriture",
     "description": "Écrire des posts efficaces pour LinkedIn, X, Instagram, TikTok ou Reddit, adaptés à la plateforme et au public.",
     "body": """# Posts réseaux sociaux

1. **Objectif et public** : faire connaître, vendre, recruter, discuter ? Qui doit s'arrêter de scroller ?
2. **Accroche** (1re ligne) : un fait surprenant, une question précise, un résultat chiffré, une opinion tranchée. Pas de « Je suis ravi de… ».
3. **Adapter à la plateforme** :
   - LinkedIn : histoire courte + leçon, lignes aérées, 800-1300 caractères, 3 hashtags max.
   - X : une idée par post, < 280 caractères, ou un fil numéroté.
   - Instagram/TikTok : texte pour la vidéo (accroche en 2 s), légende courte, CTA.
   - Reddit : ton de la communauté, valeur d'abord, aucune promo déguisée.
4. **Un appel à l'action** clair et unique.
5. Propose 2-3 variantes (ton différent) et dis laquelle tu choisirais et pourquoi.
"""},
    {"name": "negociation", "title": "Préparer une négociation", "category": "Productivité",
     "description": "Préparer une négociation (salaire, prix, contrat, litige) : objectifs, arguments, concessions, phrases prêtes à dire.",
     "body": """# Préparer une négociation

1. **Objectifs** : idéal, acceptable, seuil de rupture. Et ta meilleure alternative si ça échoue (MESORE / BATNA).
2. **L'autre partie** : ses intérêts réels, ses contraintes, ce qui lui coûte peu mais compte pour toi.
3. **Faits et références** : chiffres du marché (recherche à jour : grilles de salaires, prix concurrents), preuves de ta valeur.
4. **Stratégie** : première offre ambitieuse mais justifiable, concessions préparées à l'avance et toujours échangées (« si… alors… »).
5. **Script** : phrases d'ouverture, réponses aux objections probables, questions ouvertes, silence assumé, conclusion écrite.
6. **Après** : récapitulatif par e-mail de ce qui a été convenu.
Livre une fiche d'une page : objectifs, arguments, concessions, phrases clés.
"""},
    {"name": "explication-claire", "title": "Expliquer simplement", "category": "Productivité",
     "description": "Expliquer un sujet difficile de façon limpide, adaptée au niveau de la personne, avec analogies et exemples.",
     "body": """# Expliquer simplement

1. **Niveau** : devine-le d'après la question (ou demande-le en une phrase si c'est vraiment ambigu).
2. **L'idée centrale en une phrase**, sans jargon. Puis seulement les détails.
3. **Une analogie** tirée du quotidien, et dis où elle s'arrête.
4. **Un exemple concret** avec des vrais chiffres ; un schéma (```chart ou liste) si ça aide.
5. **Progressif** : du simple au précis, chaque terme technique défini à sa première apparition.
6. **Les erreurs courantes** (ce que les gens croient à tort).
7. Termine par une question de vérification ou un mini-exercice, si la personne veut apprendre.
"""},
    {"name": "maths-calcul", "title": "Maths et calculs exacts", "category": "Données",
     "description": "Résoudre un problème de maths, de physique, de finance ou de statistiques avec un calcul vérifié par du code.",
     "body": """# Maths et calculs exacts

1. **Pose le problème** : données, inconnues, unités, hypothèses. Reformule-le en une ligne.
2. **Méthode** : explique l'approche avant de calculer.
3. **Calcule avec run_python** (sympy pour le symbolique, numpy/scipy pour le numérique, `decimal` pour l'argent). Jamais de calcul
   non trivial de tête.
4. **Vérifie** : ordre de grandeur, unités, cas limites, deuxième méthode si possible (simulation, substitution).
5. **Présente** : résultat d'abord (avec unité et arrondi raisonnable), puis les étapes clés en LaTeX lisible ou en texte simple.
6. Finance : précise taux nominal vs effectif, période, frais ; donne un tableau d'amortissement si pertinent.
"""},
    {"name": "jeu-video-mod", "title": "Jeux vidéo et mods", "category": "Système",
     "description": "Optimiser un jeu (FPS, réglages, pilotes), installer des mods proprement ou écrire un petit jeu / un script de jeu.",
     "body": """# Jeux vidéo et mods

1. **Performance** : identifie le goulot (GPU à 99 % = limité GPU ; CPU = limité processeur). Pilote NVIDIA à jour, mode Jeu Windows,
   plan d'alimentation performances, DLSS/FSR, Reflex, limiter les FPS un peu sous la fréquence de l'écran avec G-Sync/FreeSync.
2. **Réglages** : commence par les options les plus coûteuses (ombres, volumétrie, ray tracing, distance d'affichage) ; garde textures
   selon la VRAM disponible.
3. **Mods** : gestionnaire de mods (Vortex, Mod Organizer 2, r2modman…) plutôt qu'à la main, sauvegarde des fichiers et des sauvegardes de jeu,
   ordre de chargement, compatibilité de version. Uniquement des sources reconnues (Nexus, Thunderstore, Steam Workshop).
4. **Créer un jeu** : Pygame ou Godot pour débuter ; boucle de jeu claire, états, assets libres de droits ; teste dans la sandbox.
5. Pas de triche en ligne ni de contournement d'anti-cheat : ça fait bannir le compte de l'utilisateur.
"""},
    {"name": "automatisation-windows", "logo": "si:windows", "title": "Automatiser Windows", "category": "Système",
     "description": "Automatiser des tâches répétitives sur Windows : scripts PowerShell, tâches planifiées, renommage de fichiers, sauvegardes.",
     "body": """# Automatiser Windows

1. **Décris la tâche** en entrée → sortie, et sa fréquence.
2. **PowerShell 5.1 compatible** (celui livré avec Windows) sauf si PowerShell 7 est installé. Encodage UTF-8 avec BOM pour les accents.
3. **Sécurité d'abord** : mode simulation (`-WhatIf`) ou affichage de ce qui serait fait, puis exécution réelle. Journal dans un fichier.
4. **Robustesse** : chemins avec `Join-Path`, gestion des espaces, `-LiteralPath`, `try/catch` avec message clair, `$ErrorActionPreference = 'Stop'`.
5. **Planifier** : `Register-ScheduledTask` (déclencheur, compte, « exécuter même si l'utilisateur n'est pas connecté » si besoin).
6. Ou propose une routine NoctysAI si la tâche a besoin de l'IA (résumer, trier, rédiger).
7. Livre : le script complet, comment le lancer (clic droit → Exécuter avec PowerShell, ou commande), comment l'annuler.
"""},
    {"name": "ia-locale", "logo": "si:ollama", "title": "Modèles IA locaux", "category": "Système",
     "description": "Choisir, installer et régler des modèles IA locaux (Ollama) selon la VRAM/RAM : quantification, contexte, vitesse, erreurs mémoire.",
     "body": """# Modèles IA locaux (Ollama)

1. **Budget mémoire** : poids ≈ paramètres × bits/8 (un 14B en Q4_K_M ≈ 9 Go) + cache de contexte (KV, ~0,5-2 Go pour 8k-32k tokens
   selon le modèle ; KV q8_0 le divise par 2). Vise ≤ 90 % de la VRAM pour rester 100 % GPU.
2. **Quantification** : Q4_K_M = bon compromis ; Q5/Q6 si la VRAM le permet ; Q3 seulement si nécessaire (perte de qualité visible).
3. **Choix par usage** : code → modèles « coder » ; discussion → instruct récents ; vision → modèles VL ; raisonnement → modèles « thinking ».
4. **Erreurs** : « EOF » / « llama runner process has terminated » = souvent mémoire insuffisante → contexte plus petit, modèle plus petit
   ou quantification plus forte ; fermer les apps gourmandes en VRAM ; pilote NVIDIA à jour ; Ollama à jour.
5. **Vitesse** : 100 % GPU (`ollama ps`), FLASH_ATTENTION=1, contexte pas plus grand que nécessaire, un seul modèle chargé.
6. Dans NoctysAI : onglet Modèles → « Choisir pour moi » fait ce calcul automatiquement ; la carte d'aide en cas de plantage montre
   ce qui occupe la mémoire.
"""},
    {"name": "audit-site", "title": "Audit d'un site web", "category": "Code",
     "description": "Auditer un site (performance, accessibilité, SEO, sécurité de base, bugs visibles) et livrer un rapport priorisé avec captures.",
     "body": """# Audit d'un site web

1. **Ouvre le site** dans le navigateur de la VM : capture d'écran desktop et mobile, liste des pages principales.
2. **Performance** : poids de la page, images non compressées, scripts bloquants, temps de chargement (Lighthouse si disponible :
   `npx lighthouse URL --output json --quiet`).
3. **Accessibilité** : contrastes, textes alternatifs, titres hiérarchisés, navigation au clavier, labels de formulaires.
4. **SEO** : title/description, H1 unique, liens cassés (vérifie les codes HTTP), sitemap/robots.txt.
5. **Sécurité de base (lecture seule)** : HTTPS, en-têtes (CSP, HSTS, X-Content-Type-Options), versions exposées, formulaires sans HTTPS.
   Aucun test intrusif sur un site qui n'appartient pas à l'utilisateur.
6. **Rapport** : tableau Problème | Impact | Correction | Effort, trié par impact, avec captures ; puis le top 3 à faire cette semaine.
"""},
    {"name": "projet-long", "title": "Mener un projet long", "category": "Productivité",
     "description": "Faire avancer seule une grosse tâche sur plusieurs heures (code, recherche, création) sans se perdre : plan, jalons, preuves, reprise.",
     "body": """# Mener un projet long

1. **Plan écrit** dans le workspace (`projets/<nom>/PLAN.md`) : objectif, critères de réussite, jalons numérotés, risques.
2. **Une tâche de fond** (`start_background_task`) par objectif long, avec le chemin du PLAN.md dans l'objectif.
3. **Avance par jalons** : à chaque jalon, preuve concrète (test qui passe, fichier produit, capture) et mise à jour du PLAN.md
   (fait / en cours / bloqué).
4. **Journal** court (`JOURNAL.md`) : décisions prises et pourquoi — pour pouvoir reprendre après un redémarrage.
5. **Bloqué ?** Essaie 2 approches différentes, puis demande à l'utilisateur avec une question précise et des options.
6. **Fin** : récapitulatif, où sont les fichiers, comment lancer/utiliser, limites restantes.
"""},
]
