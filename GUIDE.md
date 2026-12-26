# Guide de NoctysAI

Tout ce que l'application sait faire, page par page. Pour installer, va au [README](README.md) ; pour ce qui a changé, à [NOUVEAUTES.md](NOUVEAUTES.md). Dans l'application, le bouton « ? » explique aussi chaque page.

- [Ouvrir, fermer](#ouvrir-fermer)
- [Discuter](#discuter)
- [Agir sur ton PC](#agir-sur-ton-pc)
- [Fichiers et code](#fichiers-et-code)
- [Recherche sur le web](#recherche-sur-le-web)
- [Tâches, rappels et routines](#tâches-rappels-et-routines)
- [Mémoire et bibliothèque](#mémoire-et-bibliothèque)
- [Machine virtuelle et comptes](#machine-virtuelle-et-comptes)
- [E-mails](#e-mails)
- [Extensions](#extensions)
- [Compagnon, voix et écoute](#compagnon-voix-et-écoute)
- [Discord et Telegram](#discord-et-telegram)
- [Spotify](#spotify)
- [Modèles](#modèles)
- [Apparence](#apparence)
- [Système et sûreté](#système-et-sûreté)
- [Raccourcis](#raccourcis)
- [Dépannage](#dépannage)
- [Pour les développeurs](#pour-les-développeurs)

## Ouvrir, fermer

**Ouvrir** : l'icône **NoctysAI** du bureau ou du menu Démarrer. Le modèle se charge dès que la fenêtre s'affiche (sauf pendant un jeu), pour que la première réponse parte tout de suite.

**Fermer** la fenêtre arrête tout : le serveur, le modèle, les programmes lancés par l'IA, la machine virtuelle, Ollama et Docker Desktop. Pour garder NoctysAI active en arrière-plan, choisis-le dans les Réglages, ou dans la page Téléphone (**Toujours joignable**). Le bouton ⏻ et `stop_all.bat` font la même chose ; `stop_all.bat /garder-ollama /garder-docker` laisse Ollama et Docker ouverts.

**Tout** (le Centre de contrôle) réunit chaque service avec son interrupteur, les scènes et le minuteur d'arrêt.

## Discuter

Sous la zone de message, trois modes (Alt+1, Alt+2, Alt+3) :

- **⚡ Rapide** : réponse immédiate, sans réflexion préalable.
- **◐ Auto** (par défaut) : l'IA réfléchit seulement quand la question le demande.
- **✦ Ultra** : réflexion complète, recherches recoupées, code essayé, relecture avant envoi. Plus lent, plus fiable.

Autour :

- **Réflexion** : coupée, rapide, basique ou longue. Elle s'affiche en direct au-dessus de la réponse.
- **Plan** : l'IA propose d'abord un plan et attend ton accord.
- **Équipe** : un modèle planifie, un autre exécute, un troisième relit.
- **＋** : joindre un fichier ou une image (ou glisser-déposer, ou Ctrl+V), réutiliser un message, ouvrir la palette de commandes.

Le panneau **Activité** montre chaque étape. Sous une réponse : copier, écouter, réécrire, régénérer (l'ancienne version est gardée). Les conversations supprimées restent 30 jours dans la corbeille ; elles s'archivent, se rangent en projets et s'exportent.

Quand la réponse annonce une action ou une lecture courante (son, application, fichier, e-mails, rappel, météo, prix, programme), NoctysAI vérifie qu'un outil a vraiment servi. Sinon elle efface la réponse et redemande. Si l'IA insiste, un avertissement s'affiche.

## Agir sur ton PC

Demande-le normalement : « ouvre la calculatrice », « mets le son à 30 % », « mets Chrome et Discord côte à côte », « éteins le PC dans une heure », « regarde mon écran, c'est quoi cette erreur ? ».

L'IA dispose d'une **liste fixe d'actions** : musique, volume, fenêtres, onglets, applications, sites, dossiers, capture, verrouillage, minuteur d'arrêt, scènes. Dans **Compagnon → Actions PC**, chaque famille est libre, annoncée (3 secondes pour annuler), à confirmer ou interdite.

- Elle ne prend jamais la souris ni le clavier librement, ne tape aucun mot de passe, et ne touche pas aux fenêtres de banque, de paiement et de mots de passe.
- **Ctrl+Alt+Échap** bloque toutes les actions, où que tu sois.
- **Contrôle du PC** (sous la zone de message) la laisse agir sans demander pendant 30 minutes ; Échap l'arrête.
- **Regarde mon écran** demande ton accord, prend une seule image et la noircit là où il le faut.

**Scènes** : plusieurs gestes d'une seule touche. Film, Jeu, Travail et Bonne nuit sont prêtes ; modifie-les ou crée les tiennes dans le Centre de contrôle.

## Fichiers et code

- Ce que l'IA crée va dans `workspace/`. La page **Fichiers** l'affiche, le modifie et le télécharge.
- Chaque fichier créé, modifié ou supprimé est sauvegardé juste avant. Le changement s'affiche en couleurs, avec un bouton **Annuler**, et tout est dans **Fichiers → Historique**. Seuls les effets d'un script ou d'une commande ne sont pas suivis.
- Le code tourne dans une **sandbox** : Docker s'il est installé, sinon un mode restreint. Elle contient Python et ses outils (pytest, ruff, numpy, pandas, matplotlib…), et l'IA y ajoute les bibliothèques qui lui manquent.
- `start_process` lance un bot, un serveur web ou un entraînement qui dure ; tu le retrouves dans **Tâches**.
- Une page web, un jeu ou une animation s'affiche en direct à côté du chat.

## Recherche sur le web

L'outil `research` lance plusieurs requêtes en même temps, lit les meilleures pages (PDF compris), garde les passages qui répondent à la question et cite ses sources. L'IA cherche d'elle-même quand la réponse a pu changer.

DuckDuckGo marche sans rien configurer. Pour de meilleurs résultats, colle une clé gratuite Brave Search ou Tavily dans **Réglages → Réponses et recherche**, ou l'adresse de ton propre SearXNG. **Hors connexion** (menu du haut) coupe tout accès à Internet.

## Tâches, rappels et routines

- **Tâche de fond** : un travail long, avec son plan et son journal. Coche **Sans limite** pour qu'il continue jusqu'au bout : l'IA tient un carnet de bord, reprend après un redémarrage et change d'approche quand elle tourne en rond.
- **Rappel** : « rappelle-moi la pizza dans 10 minutes ». Il arrive en notification, et sur ton téléphone si Telegram est branché.
- **Routine** : « chaque matin à 8 h, résume mes mails ».
- **Apprentissage libre** : l'IA explore seule des sujets et note ce qu'elle apprend, jusqu'à ce que tu l'arrêtes.

## Mémoire et bibliothèque

- **Mémoire** : ce que l'IA retient de toi, visible, modifiable et effaçable. Elle s'en sert toute seule, et ne note rien en mode invité.
- **Bibliothèque** : tes documents (PDF, Word, textes, code), rangés par sujet. L'IA y cherche par le sens et cite la page.
- **Conversations** : « on en avait parlé la semaine dernière » suffit, elle retrouve l'échange.

## Machine virtuelle et comptes

Avec Docker Desktop, l'IA a **son propre bureau Linux** : navigateur, VS Code, terminal. Tu la regardes travailler dans la page **Machine virtuelle** et tu peux reprendre la main. Le bureau est isolé du tien, et ce qu'elle y installe reste d'une fois sur l'autre.

Le **coffre des comptes** range les comptes qu'elle crée pour toi. Les mots de passe sont générés par le programme, chiffrés par Windows (et par un code PIN si tu veux) ; l'IA ne les voit jamais. Pour un CAPTCHA, un code reçu, un paiement ou des conditions à accepter, elle s'arrête et te passe la main.

## E-mails

Dans **Assistants → E-mail**, donne ton adresse et un **mot de passe d'application** (jamais le vrai ; il se crée dans les réglages de sécurité de ta boîte, après avoir activé la validation en deux étapes). L'IA peut alors trier, résumer, chercher, rédiger et répondre. Avant un envoi, elle t'affiche le destinataire et le texte, et rien ne part sans ton clic sur **Envoyer** (réglage « Demander avant d'agir »). Les e-mails restent hors de portée du mode invité et des téléphones.

Les adresses Outlook, Hotmail et Live personnelles ne peuvent pas être reliées : Microsoft y refuse les mots de passe d'application.

## Extensions

Page **Extensions** ; chaque élément a un interrupteur, un bouton **Tester** et sa fenêtre de réglage.

- **Marketplace** : intégrations, serveurs MCP, méthodes, plugins et API publiques, à installer en un clic. Tu peux aussi coller un lien GitHub, npm ou PyPI.
- **Connecteurs API** : une adresse, une façon de s'authentifier, une clé. L'IA appelle ensuite `call_api("github", "GET", "/user/repos")` sans jamais voir la clé.
- **Serveurs MCP** : le standard ouvert des outils pour IA. **Importer un JSON** accepte la configuration donnée par leur documentation. La plupart demandent Node.js ou `uv`.
- L'IA peut lire dans ces services quand tu le lui demandes. Avant de publier, modifier ou supprimer quelque chose, elle t'affiche ce qui va partir et attend ton accord, une fois ou jusqu'à la fermeture.
- **Skills** : des méthodes de travail en Markdown (`skills/<nom>/SKILL.md`), chargées quand la demande y correspond.
- **Plugins** : des outils Python exécutés dans la sandbox. L'IA peut en écrire un quand il lui manque quelque chose.
- **API locale** : `http://127.0.0.1:8787/v1`, compatible avec les applications qui parlent « OpenAI ». Modèles `agent-ia`, `agent-ia-rapide` et `agent-ia-ultra` ; elle n'écoute que sur ton PC.

## Compagnon, voix et écoute

- **Personnage** : au format VRM (VRoid Hub, BOOTH…), dans le chat, dans sa chambre 3D ou sur ton bureau. Il marche, s'assoit sur tes fenêtres, suit la souris, réagit à la musique et à tes messages. Clique dessus, attrape-le, ou parle-lui.
- **Caractère et émotions** : 20 archétypes, des règles (« pendant un jeu, il se tait ») et des réglages par personnage ou par application.
- **Voix** : Edge (en ligne, sans compte), Piper et Kokoro (sur ton PC), ou ElevenLabs, Fish Audio, Gemini… avec ta clé.
- **Écoute** (coupée par défaut) : « Dis Nyx, quelle heure est-il ? », ou Ctrl+Alt+Espace maintenu. La transcription se fait sur ton PC avec Whisper, et ce qui ne contient pas son nom est jeté. Elle peut ne répondre qu'à ta voix.

## Discord et Telegram

Deux bots à toi, avec le jeton que tu donnes. Ils répondent aux personnes que tu autorises, sans accès à tes fichiers ni à tes comptes. Telegram sert aussi à recevoir tes rappels et, si tu l'actives, à quelques commandes à distance sur ton PC.

## Spotify

Un mini-lecteur flottant : pochette, paroles synchronisées, file d'attente, minuteur de sommeil. Il faut un compte Premium et une application gratuite créée sur developer.spotify.com ; NoctysAI t'explique chaque étape au premier lancement. Raccourcis : Ctrl+Alt+Espace (lecture), Ctrl+Alt+flèches (morceau, volume), Ctrl+Alt+L (paroles).

## Modèles

La page **Modèles** montre ceux qui sont installés, ce qui tient sur ta carte (vert), ce qui déborde (orange) et ce qui ramerait (rouge). Un modèle qui déborde dans la RAM répond bien plus lentement : préfère celui qui tient en entier.

- **Rôles** : général, code, images, mémoire. Chaque mode (Rapide, Auto, Ultra) peut avoir le sien.
- **Famille NoctysIA** : des modèles sans filtre réglés pour ta carte. `Modeles_sans_filtre.bat` les installe aussi.
- **Marketplace IA** : les modèles GGUF de Hugging Face, filtrés selon ta machine.
- **Par API** : un modèle en ligne avec ta clé. Tes messages partent alors chez ce fournisseur.
- **Sans clé** : si aucun modèle local ne répond, NoctysAI propose un service gratuit en ligne, une seule fois et avec ton accord. Certains peuvent garder les messages ; la question le dit.
- **Mémoire de travail** : calculée pour ta machine, en laissant au moins 4 Go libres. Elle se change dans les Réglages.

## Apparence

Deux interfaces (**Réglages → Interface** ou **Apparence**), une centaine de thèmes, des fonds animés, tes propres images ou vidéos en fond. L'éditeur de la page **Personnalisation** règle couleurs, police, verre, bulles et texture, et exporte un thème. Dis aussi « mets le thème Halloween » ou « fais-moi un thème vert forêt ».

## Système et sûreté

- **Système** : processeur, mémoire, carte graphique, programmes gourmands. Le **Mode IA** ferme les programmes que tu as cochés et passe le PC en performances maximales.
- **Sûreté** : le journal de tout ce que l'IA a fait, les sauvegardes automatiques (une par jour, 7 gardées), la sauvegarde portable chiffrée par une phrase secrète, le code du coffre et le **mode invité**, qui coupe mémoire, fichiers, comptes, e-mails et PC.
- **Mises à jour** : téléchargées depuis GitHub, vérifiées par leur empreinte. Si la nouvelle version ne démarre pas, l'ancienne revient toute seule.
- **Auto-modification** : l'IA peut changer ses règles, ses réglages et son propre code. Chaque changement est inscrit, sauvegardé et s'annule ; un interrupteur coupe cette autorisation.

Tes données restent dans le dossier de NoctysAI : `memory/`, `conversations/`, `workspace/`, `tasks/`. [legal/CONFIDENTIALITE.md](legal/CONFIDENTIALITE.md) dit ce qui peut sortir de ton PC, et quand.

## Raccourcis

| Touches | Effet |
|---|---|
| Entrée, Maj+Entrée | envoyer, aller à la ligne |
| Échap | arrêter la réponse en cours |
| Ctrl+Alt+Échap | bloquer les actions sur le PC, partout dans Windows |
| Alt+1, 2, 3 | Rapide, Auto, Ultra |
| Alt+N | nouvelle conversation |
| Ctrl+K | palette : commandes, conversations, fichiers, mémoire |
| Ctrl+B, Ctrl+J | menu de gauche, panneau d'activité |
| Ctrl+Maj+Z | mode zen |
| / | écrire, ou voir les commandes |

## Dépannage

| Problème | Solution |
|---|---|
| NoctysAI ne s'ouvre pas | Relance le Setup : il répare sans rien effacer. Le détail est dans `logs\app.log`. |
| « Ollama ne démarre pas » | Centre de contrôle → Cerveau (Ollama). Réinstalle-le depuis [ollama.com](https://ollama.com) s'il manque. |
| Réponses très lentes | Page Modèles : si le modèle déborde de ta carte, prends-en un plus petit. |
| Docker est bloqué | `reparer_docker.bat`, puis `reparer_wsl.bat`. NoctysAI marche sans Docker, avec une sandbox restreinte. |
| L'icône a disparu | `creer_raccourci.bat`. |
| Une mise à jour te gêne | Réglages → Mises à jour → **Revenir en arrière**. Tes données restent. Avant la 2.0, les clés des connecteurs n'étaient pas chiffrées : en revenant plus loin, il faut les ressaisir. |
| Le téléphone ne trouve pas le PC | Même Wi-Fi, VPN coupé, et « Autoriser dans Windows » si la page Téléphone le demande. |
| Signaler un problème | Sûreté → **Rapport de test** : e-mails, chemins personnels et clés y sont masqués. |

Journaux : `logs\app.log` (ouverture), `logs\serveur-erreurs.log`, `logs\plantage.log`, `logs\arret.log` (fermeture), `logs\images.log` (Docker).

## Pour les développeurs

Backend FastAPI, interface en JavaScript sans étape de compilation, programme Windows en C++.

```
NoctysAI/
├── backend/
│   ├── main.py           serveur : routes, WebSocket, démarrage
│   ├── agent.py          boucle de l'IA : outils, droits, reprise sur échec
│   ├── tool_docs.py      ce que l'IA lit : consigne, notices des outils, exemples
│   ├── truth_check.py    vérifie qu'une action annoncée a eu lieu
│   ├── llm_client.py     dialogue avec Ollama et les API
│   ├── autonomous.py     tâches de fond
│   └── tools/            un fichier par domaine (fichiers, recherche, PC, téléphone, voix…)
├── static/               interface ; m.html et m.js pour le téléphone
├── outils/               Setup (setup_exe, C++), mises à jour, réparation, essais
├── sandbox/ vm_sandbox/  images Docker
├── legal/                conditions, confidentialité, licences
└── config.yaml           réglages par défaut (les tiens vont dans memory/settings.json)
```

Lancer depuis les sources :

```powershell
python -m venv venv
venv\Scripts\pip install -r requirements.txt
venv\Scripts\python backend\main.py      # puis http://127.0.0.1:8787
```

Essais, lancés aussi à chaque envoi sur GitHub :

| Commande | Ce qu'elle vérifie |
|---|---|
| `python outils/verifier_depot.py` | démarrage réel, noms introuvables, aucun secret dans le dépôt |
| `python outils/essai_consignes.py` | consignes de l'IA, lecture des appels d'outils, droits |
| `python outils/essai_ia.py` | demandes de tous les jours, avec un vrai modèle (Ollama requis) |
| `python outils/essai_windows.py …` | installation, ouverture, fermeture, téléphone et personnage, sur un vrai Windows |
| `python outils/fabriquer_setup.py` | fabrique le Setup et le zip dans `dist/` |
