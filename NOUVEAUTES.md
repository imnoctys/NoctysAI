# Nouveautés, version par version

La version en cours est décrite dans le [README](README.md). Ici, toutes les précédentes, de la plus récente à la plus ancienne.

## Nouveautés de la version 2027.01.30

- **Contrôle depuis le téléphone** : nouvelle page Téléphone. Vois l'écran du PC en direct, touche pour cliquer, tape au clavier, lance une application, change la musique, envoie des fichiers et discute avec ton IA. Rien à installer sur le téléphone, tu vises un QR code.
- **Chiffré de bout en bout, sans serveur** : le téléphone et le PC se parlent directement sur ton Wi-Fi. Les fenêtres de banque et de mots de passe restent cachées, et un bandeau s'affiche sur le PC tant qu'un téléphone voit l'écran, avec un bouton pour tout couper.
- **Hors de chez toi** : avec Tailscale (gratuit) sur le PC et le téléphone, tout marche de partout. Trois réglages gardent le PC joignable : rester active fenêtre fermée, s'ouvrir avec Windows, ne pas s'endormir.
- **Personnage du bureau** : l'attraper, le caresser ou double-cliquer dessus marche enfin. Il te suit des yeux sur tout l'écran, dort quand tu t'absentes, montre tes rappels et parle un peu de lui-même.
- **Écoute** : dis « Hey Nyx » suivi de ta question, ou maintiens Ctrl+Alt+Espace et parle. Tout est transcrit sur ton PC, et elle peut ne répondre qu'à ta voix.
- **Page Compagnon** : une trentaine de réglages ne changeaient rien. Ils marchent tous, ou ont disparu. Les situations et les règles (musique, jeu, appel Discord) fonctionnent même sans le personnage sur le bureau.
- **Ctrl+Alt+Échap** bloque les actions sur le PC, où que tu sois dans Windows.
- **Ce qui devait démarrer tout seul démarre enfin** : la sauvegarde quotidienne, les bots Discord et Telegram et la libération de la carte graphique au repos ne se lançaient jamais d'eux-mêmes.
- **Petites fenêtres** : menu repliable, pages qui ne débordent plus, textes plus lisibles, et la liste des conversations garde toujours sa place.
- **Sécurité** : un site web ouvert dans ton navigateur ne peut plus envoyer de message à ton IA.
- **Conversations** : une réponse en cours reste dans sa conversation, même si tu en ouvres une autre pendant ce temps.
- **Réponse en ligne** : si le premier modèle gratuit rend une réponse vide, NoctysAI en essaie deux autres.
- Un téléphone relié avec une version d'avant la 1.9 est à relier de nouveau : la liaison est maintenant chiffrée.

## Nouveautés de la version 2027.01.29

- **Une vraie application Windows** : la fenêtre appartient à NoctysAI.exe, avec sa propre icône près de l'horloge. Un seul programme dans le Gestionnaire des tâches, et l'écran d'ouverture laisse la place à l'interface quand elle est prête. WebView2 (déjà dans Windows) dessine l'interface.
- **Personnage du bureau refait** : vraiment transparent, il marche sur la barre des tâches, s'assoit en haut de tes fenêtres, saute de l'une à l'autre, passe d'un écran à l'autre et se laisse attraper. Les danses sont supprimées partout.
- **Un personnage prêt dès le premier lancement**, avec ses gestes, ses expressions et ses lèvres, dans un décor. La voix s'installe seule et parle 35 langues : elle reconnaît la langue de chaque phrase.
- **Réponse en ligne automatique, sans clé** : si le moteur de ton PC ne peut pas répondre, un service gratuit prend le relais (OVHcloud en Europe, puis Kilo). NoctysAI te demande ton accord une seule fois avant d'envoyer quoi que ce soit.
- **Défis de l'IA refaits** : 45 défis, un classement par modèle, la réponse de l'IA et la raison de chaque échec. Une panne du moteur n'est plus comptée comme une erreur de l'IA.
- **« All connection attempts failed » réglé** : si Ollama est arrêté, NoctysAI le relance et attend qu'il soit prêt. Ollama tourne en arrière-plan, sans fenêtre ni icône.
- **Menus et messages** : fonds opaques partout, messages en haut au centre, regroupés, jamais cachés par le personnage.
- **Installation** : les installateurs .bat sont supprimés. Setup-NoctysAI.exe (ou NoctysAI.exe dans le zip) les remplace.
- **Mise à jour** : elle fonctionne aussi pendant que NoctysAI est ouverte.

## Nouveautés de la version 2027.01.28

- **NoctysAI s'ouvre à nouveau.** Dans la 1.6, une erreur dans `outils/app.py` arrêtait l'application avant le lancement du serveur, et le lanceur se refermait sans rien dire.
- **Une panne au démarrage s'affiche.** L'écran d'ouverture donne la cause et le bouton du journal ; une fonction secondaire en erreur (icône, raccourci clavier) n'empêche plus l'ouverture.
- **Setup fluide.** Le chat est redessiné à chaque rafraîchissement de l'écran, avec un tracé environ vingt fois plus léger.
- **NoctysAI se règle sur ton matériel.** Quatre profils (légère, standard, puissante, station) choisis tout seuls ; le contexte est calculé selon la mémoire de la carte et le modèle ; les cartes AMD et Intel sont reconnues ; l'interface s'allège si l'affichage passe sous 35 images par seconde. Un réglage choisi à la main n'est jamais touché.
- **4 Go toujours libres pour tes autres programmes.** Sur la carte graphique comme en RAM (un tiers sur un matériel de moins de 12 Go). Ollama respecte la réserve en chargeant un modèle ; si un jeu se lance ensuite, NoctysAI libère son modèle dès qu'elle a fini de répondre. Réglable de 0 à 8 Go.
- **Temps restant fiable et page d'installation plus stable.** Il descend avec l'horloge, la barre ne se fige ni ne recule, la liste des étapes glisse sans sauter.
- **Installation bien plus courte avec Docker.** La sandbox et le bureau virtuel se construisent en arrière-plan après l'ouverture ; les extensions de VS Code s'y installent enfin.
- Chaque envoi sur GitHub installe et ouvre maintenant l'application sur un vrai Windows (`outils/essai_windows.py`).

## Nouveautés de la version 2027.01.27

NoctysAI **1.6**.

- **Ta vidéo, ton image ou ton GIF en fond** dans la V2, derrière une interface transparente (menu ⋯ puis Apparence).
  - mp4, webm, mov, mkv, avi, jpg, png, gif, webp, avif, jusqu'à 4 Go. Un format illisible se convertit en un clic (FFmpeg).
  - « Sur ton PC » retrouve tes vidéos et images dans Téléchargements, Vidéos, Images et Bureau.
  - Rangés dans `~/.noctysai/fonds` : gardés après une mise à jour, les mêmes dans toutes les fenêtres.
- **Verre réglable** : opacité des panneaux, flou, saturation, cadrage, vitesse, son, boucle fondue. Chaque fond garde ses réglages.
- **Lisibilité automatique** : le fond est mesuré, puis assombri ou éclairci juste ce qu'il faut. La couleur d'accent vient de l'image.
- **Panneau Apparence** : toute l'application sert d'aperçu en direct. Couleur d'accent libre, diaporama, « Voir le fond seul ».
- **Douze fonds animés** de la V1 disponibles dans la V2.
- **Économe** : la vidéo s'arrête quand la fenêtre est cachée et, au choix, pendant que l'IA travaille.
- L'ancien fond d'écran de la V1, qui vivait dans le navigateur, est copié dans la bibliothèque.
- Code : `backend/tools/fonds.py`, `static/v2fonds.js`.

## Nouveautés de la version 2027.01.26

NoctysAI **1.5**.

- **Interface V2** : une interface entièrement redessinée, activée par défaut.
  - Barre noire à gauche avec le chat du logo : il suit la souris et montre ce que fait l'IA.
  - Discussion épurée : la question, la réponse, quelques idées. Les outils avancés sont rangés dans « + ».
  - Les 12 icônes du haut deviennent un seul menu ⋯, avec des mots.
  - Réglages avec un sommaire. Plus de dégradés, d'étoiles ni d'émojis décoratifs.
- **V1 ou V2 au choix** : l'ancienne interface reste disponible avec tes thèmes et fonds animés (Ctrl+Maj+U, Réglages, ou menu ⋯ puis Apparence).
- **Sombre, clair ou comme Windows**, et six couleurs d'accent, dans la V2.
- **Page « Tout »** (Ctrl+Espace) : cherche une page, ouvre-la, épingle-la dans la barre.
- **Moins gourmande** : les fonds animés sont arrêtés en V2, ce qui libère la carte graphique.
- Le panneau d'activité ne se rouvre plus tout seul à chaque démarrage.
- Code : `static/v2.css` et `static/v2.js`, sans changement de la V1.

## Nouveautés de la version 2027.01.25

NoctysAI **1.4**.

- **Un vrai Setup, comme une app** : une seule fenêtre, un seul bouton.
  - Programme natif (`NoctysAI.exe`, 0,6 Mo), sans fenêtre PowerShell ni navigateur. Le chat du logo suit la souris du regard et se remplit pendant l'installation.
  - Carte graphique, mémoire et place libre sont lues tout de suite : le modèle conseillé est déjà choisi.
  - Progression réelle (Go reçus, débit, temps restant), aussi dans la barre des tâches. Arrêter puis reprendre garde ce qui est téléchargé.
  - Suit le thème clair ou sombre de Windows, les écrans haute définition, le clavier (Tab, Entrée, Échap).
- **Installation plus légère** : Docker, Git et Node.js ne s'installent plus sans te demander.
- **Mise à jour et réparation** dans la même fenêtre, avec la liste des nouveautés avant de lancer.
- **Écran d'ouverture** : NoctysAI s'annonce dès le double-clic, puis laisse la place à l'interface.
- **Désinstallation propre** depuis Paramètres → Applications, avec le choix de garder tes données.
- **Python** : s'il manque, il est installé sans droits administrateur (uv, téléchargé depuis GitHub en HTTPS ; winget en secours).
- **Fenêtre « Nouveautés »** : seulement la version en cours, les précédentes à la demande (elle affichait 232 lignes, ouverte tout en bas).
- Relancer l'icône ne confond plus NoctysAI avec un dossier du même nom ouvert dans l'Explorateur.
- `Installer NoctysAI.bat` ouvre la même fenêtre. Si Windows bloque le programme non signé, l'ancien assistant et `NoctysAI.vbs` prennent le relais.
- Fabrication : `outils/setup_exe/` (C++), compilé avec Zig par `outils/fabriquer_setup.py`.

## Nouveautés de la version 2027.01.24

NoctysAI **1.3**.

- **Personnages 3D : moteur refait** avec three.js et three-vrm, embarqués (marche hors connexion) :
  - rendu MToon officiel, physique des cheveux et des vêtements, expressions et regard VRM 0.x et 1.0 ;
  - `.glb` de toute origine (Mixamo, Ready Player Me, Blender, Sketchfab), même compressés (Draco, Meshopt, KTX2) ;
  - animations `.fbx` de Mixamo sans conversion, `.bvh`, `.vrma` et `.glb`, sur tous les personnages ;
  - gestes, marche, danse et poses assises refaits.
- **Décors animés** : studio, nuit, aube, océan, forêt, ville néon, sakura, espace, neige, pluie, ou ton image. Chaque décor éclaire le personnage.
- **Il s'adapte** : cadrage selon la fenêtre, lumière selon le thème et l'heure, gestes selon l'activité de l'IA, la musique, ta présence. 24 gestes intégrés.
- **Bibliothèque de personnages et d'animations** dans `~/.noctysai/modeles3d` : la même dans toutes les fenêtres, conservée après une mise à jour. Ce que gardait ton navigateur est repris tout seul.
- **Personnage du bureau** : il montre enfin le personnage choisi, marche de profil, s'agenouille sur les fenêtres, se débat quand on l'attrape.
- **Chambre 3D** : ombres, lumière, ciel, tapis, rideaux. La fenêtre ne sort plus de l'écran, les meubles se chargent partout, et sans meuble le personnage ne flotte plus.
- **Telegram** (page désactivée par défaut : Réglages → Pages du menu). Parle à l'IA de ton PC depuis n'importe où :
  - texte, photos et messages vocaux ; `/modele`, `/etat`, `/rappel`, `/nouveau`, `/stop` ;
  - tes rappels et la fin des longues tâches arrivent sur ton téléphone ;
  - bot privé : seuls les téléphones reliés par un code à 6 chiffres ont une réponse. Conversation seulement, aucune action sur le PC ;
  - aucun port à ouvrir. NoctysAI doit rester ouvert, et les messages passent par les serveurs de Telegram.
- **Discord** : images, informations à connaître sur ton serveur, personnes ignorées, `!aide` et `!oublie`.
- **Vitesse mesurée** de chaque modèle dans le menu du chat, utilisée par le tri « Les plus rapides ».
- **Corrigé** :
  - le bot Discord se reconnectait en boucle quand son jeton était refusé ;
  - une erreur de lecture quand un programme Windows répond dans un autre encodage ;
  - le lancement pouvait attendre Docker longtemps ;
  - les voix ElevenLabs réservées aux abonnés échouaient sans explication claire ;
  - le journal d'installation était rempli de fausses erreurs.
- Moins de requêtes en continu, et aucune mise à jour de l'état quand la fenêtre est cachée.
- Les bots Discord et Telegram respectent le mode hors ligne.

## Nouveautés de la version 2027.01.23

NoctysAI **1.2**.

- **Discord** (page désactivée par défaut : Réglages → Pages du menu). Ton IA répond sur tes serveurs avec un **compte bot officiel** :
  - quand on la mentionne, dans les salons choisis ou partout ;
  - modèle au choix, personnalité et surnom libres, mémoire courte par salon ;
  - limite de réponses par minute, « est en train d'écrire… », démarrage automatique en option ;
  - journal d'activité ; jeton chiffré, jamais montré à l'IA ; aucune mention @everyone envoyée par l'IA.
  - Les comptes personnels ne sont pas pilotés (interdit par Discord, risque de bannissement).
- **Publication en un clic** depuis l'onglet Actions de GitHub (« Run workflow »), sans créer de tag à la main.
- Fermer NoctysAI arrête aussi le bot Discord.

## Nouveautés de la version 2027.01.22

NoctysAI **1.1** : première publication sur GitHub.

- **Installation** : Setup-NoctysAI.exe (assistant Windows classique), ou le zip et « Installer NoctysAI.bat ».
- **Modèle par défaut rapide et polyvalent** : Qwen 3.5 9B sans filtre. Les plus gros restent proposés.
- **Fini les plantages « EOF »** : mode compatibilité d'Ollama automatique. Les défis prennent un modèle qui tient sur la carte.
- **Contrôle du PC depuis le chat**. Échap arrête tout.
- **Menu des modèles** : tri par rapidité, intelligence ou taille, et filtres.
- **Personnage sur le bureau** : il est lancé pour de vrai.
- **Chambre 3D** : vues par la fenêtre, fond personnalisable, animations associées aux gestes.
- **Fermer la fenêtre ferme tout.**
- **Mises à jour depuis GitHub** : le numéro daté du zip est comparé (le tag peut s'appeler « v1.1 »), avec vérification SHA-256.
- **Créé avec Claude, prompté par imnoctys (Discord : imnoctys).**

## Nouveautés de la version 2027.01.21

- **Modèle par défaut**.
  - `model_catalog.recommend()` conseille par défaut un modèle rapide et polyvalent qui laisse 30 % de la carte libre : `huihui_ai/qwen3.5-abliterated:9b`, ou 4B sur les petites cartes. `recommend_power()` donne le plus intelligent.
  - Les modèles « qui tiennent tout juste » (marge sous 2,5 Go) sont signalés et pénalisés.
  - Le défaut de `config.yaml` passe à Qwen 3.5 9B. Les installations existantes sur une carte de 20 Go ou moins basculent une fois sur NoctysIA 9B s'il est installé.
- **Plantages « EOF »**.
  - Au premier plantage, Ollama est relancé en mode compatibilité (`OLLAMA_FLASH_ATTENTION=0`, `OLLAMA_KV_CACHE_TYPE=f16`, gardé dans `lancement.json` et lu par `lanceur.ps1`).
  - Un bouton « Mode compatibilité » est ajouté sur la carte d'aide.
  - Les défis prennent un modèle qui tient sur la carte (`challenges.model`, « auto ») et un plus léger après un plantage.
- **Contrôle du PC** (`/pc/control`, `static/pccontrol.js`). Les actions de la liste fixe se font sans confirmation pendant 30 min. Échap (global, seulement pendant ce mode) et Ctrl+Alt+Échap arrêtent tout. Les fenêtres de banque, de paiement ou de mots de passe restent exclues.
- **Refus inutiles**. Une réponse qui commence par un refus est redemandée une fois (`_looks_like_refusal`), et le brouillon est effacé (`stream_reset`). Les deux limites du prompt restent.
- **Menu des modèles**. Tri par rapidité, intelligence ou taille ; filtres Sans filtre, Tient sur la carte, Images, Code.
- **Personnage du bureau**. Lancé et fermé par le serveur (`desk_sync`, `/companion/desk`), une seule instance, dossier WebView2 inscriptible, journal `logs/compagnon.log`.
- **Chambre 3D**. Vues par la fenêtre, fond personnalisable, animations importées associées aux gestes, liens vers des animations gratuites (VRoid, Mixamo, BOOTH).
- **VM**. 1920×1080 par défaut, x11vnc plus réactif (`-wait 4 -defer 4 -threads`), noVNC en qualité maximale.
- **Navigateur de l'IA**. S'il manque, son installation démarre toute seule (`_need_browser`).
- **Installateur**.
  - L'assistant WPF est refait en style classique blanc. La page des composants est retirée.
  - pywebview et pystray font maintenant partie du cœur sous Windows (la vraie fenêtre de l'application).
- **Fermeture**. Fermer la fenêtre lance l'arrêt complet (`arret.ps1`), y compris le personnage du bureau et les défis.
- **Divers**. Fermer un programme lancé en administrateur ne fait plus planter `/system/close`.
- **Crédits**. « Créé avec Claude, prompté par imnoctys (Discord : imnoctys) ».

## Nouveautés de la version 2027.01.20

- **Assistant d'installation natif** (`outils/assistant_installation.ps1`, WPF, sans navigateur).
  - Les étapes : Bienvenue, Guide rapide, Conditions (5 documents à lire, 3 cases obligatoires), Dossier, Modèle (conseillé selon la carte graphique), Fonctions, Options, Résumé, Installation, Terminé.
  - Il pilote `setup_gui.py` par son API locale (127.0.0.1, jeton). Il installe Python lui-même s'il manque (uv, sinon winget).
  - Il détecte une installation existante et la met à jour avec `maj_manuelle.ps1 -Source`, qui garde tout.
- **Lancement**.
  - « Installer NoctysAI.bat » est gardé : il ouvre l'assistant. Si la fenêtre ne peut pas s'ouvrir (code 3), l'installation se fait en console.
  - `Setup-NoctysAI.exe` ouvre le même assistant.
  - La page blanche venait de l'ancienne page d'installation ouverte dans Edge, avec un profil dans un dossier non inscriptible.
- **Crédits**. `legal/CREDITS.md` (« Fait avec Claude ») apparaît dans l'assistant, la fenêtre légale de l'application et Réglages → À propos.
- **Sans Edge**. `lanceur.ps1`, `setup_gui.py` et `browser_agent_runner.py` n'utilisent plus Microsoft Edge.
- L'avertissement « on_event is deprecated » de FastAPI n'encombre plus `logs/serveur-erreurs.log`.

## Nouveautés de la version 2027.01.19

- **Fenêtre**.
  - `outils/app.py` choisit un dossier de préférences où l'écriture marche vraiment (test réel) : `%LOCALAPPDATA%\NoctysAI`, sinon `memory\fenetre`, sinon `%TEMP%\NoctysAI`. Avant, un dossier en lecture seule empêchait WebView2 de démarrer.
  - Fenêtre de secours : Chrome, Brave ou Chromium en mode app, sinon le navigateur par défaut. Plus jamais Microsoft Edge.
- **Marque « venant d'Internet »**. `NoctysAI.vbs` (une fois par version), `installer.ps1`, `setup_exe.ps1` et `maj_manuelle.ps1` passent `Unblock-File` sur le dossier. Windows ne demande plus « Voulez-vous exécuter ce fichier ? » pour `pythonw.exe`.

## Nouveautés de la version 2027.01.18

- **Setup-NoctysAI.exe**. Un petit lanceur Windows en C (`outils/setup_exe/`, compilé avec Zig depuis n'importe quel système) avec le zip collé à la fin.
  - Il extrait le zip, puis ouvre `outils/setup_exe.ps1` : choix du dossier, puis nouvelle installation (installation graphique) ou mise à jour (`maj_manuelle.ps1`, garde tout).
  - Fabrication : `python outils/fabriquer_setup.py`. GitHub Actions le joint à chaque version, avec son `.sha256`.
  - Il n'est pas signé : Windows SmartScreen peut demander « Informations complémentaires → Exécuter quand même ».
- **Chromium en arrière-plan**. `outils/chromium_fond.py` télécharge seulement `chromium-headless-shell` (`playwright install --only-shell chromium`, repli sur `chromium`), détaché, sans bloquer l'installation. Journal : `logs/chromium.log`. Tant qu'il n'est pas prêt, `browse_interact` renvoie un message clair.
- **Docker**.
  - `tools/docker_launch.py` ne lance Docker Desktop que s'il ne tourne pas déjà : plus d'erreur « launcher.lock: Access is denied ».
  - L'application lance Docker dans un fil à part, sans `docker info` sans limite de temps : NoctysAI s'ouvre même si Docker est bloqué.
- La mise à jour manuelle installe les nouvelles bibliothèques avec uv.

## Nouveautés de la version 2027.01.17

- **uv partout**. Moteurs de voix, Whisper, browser-use, FFmpeg et réparations du diagnostic passent par `py_components.fast_install` (uv, repli sur pip).
- **Python en quelques secondes sur un PC neuf**. `outils/installer.ps1` installe d'abord uv (winget `astral-sh.uv`) puis `uv python install 3.12`. L'installation classique de Python reste le repli.
- **Diagnostic**. Nouvelles vérifications : Composants, Installeur rapide (uv), Icône du bureau, Inscription Windows. Réparations `shortcut_fix`, `register_app`, `uv_install`.
- **Carte dans la conversation**. Quand un outil de l'IA échoue faute de composant, l'événement `component_missing` affiche une carte « Installer » dans le chat.

## Nouveautés de la version 2027.01.16

- **Composants Python optionnels, installés avec uv**.
  - `requirements.txt` ne contient plus que le cœur (FastAPI, recherche, PDF, coffre, téléphone). Le reste est dans `requirements-options.txt`.
  - Réglages → Composants : Fenêtre d'application, Documents Word, Voix, Navigateur de l'IA (Playwright + Chromium), Code et VM, Agent web avancé, Studio vidéo.
  - L'installation passe par uv (téléchargements en parallèle), avec repli automatique sur pip. Sur le cœur, mesuré ici : 1,2 s avec uv contre 5,5 s avec pip.
  - Une fonction qui manque d'un composant le dit clairement (erreur 424, ou message de l'IA « COMPOSANT MANQUANT ») et propose de l'installer.
- **Vrai setup Windows**.
  - L'installation graphique propose les composants, puis inscrit NoctysAI dans Paramètres → Applications (`outils/inscription_windows.ps1`).
  - Désinstallation propre (`outils/desinstaller.ps1`, « Desinstaller NoctysAI.bat ») : les données sont déplacées dans Documents par défaut, jamais effacées sans double confirmation.
  - GitHub Actions fabrique aussi `Setup-NoctysAI-<version>.exe` (Inno Setup, sans droits administrateur) et son `.sha256`.
- **Icône réparée**. Le raccourci est recréé à chaque mise à jour et au premier lancement d'une nouvelle version s'il manque. Son icône est copiée dans `%LOCALAPPDATA%\NoctysAI`. La fenêtre et la barre des tâches affichent l'icône NoctysAI.
- **Téléphone**.
  - Onglet PC : télécommande sur une liste fixe (musique, volume, afficher le bureau, verrouiller), arrêt d'urgence, vue de l'écran (réglages `mobile.remote` et `mobile.screen`, coupés par défaut).
  - Photos envoyées à l'IA, choix de la conversation, bouton d'arrêt, ajout à l'écran d'accueil (manifeste).

## Nouveautés de la version 2027.01.15

- **Photos d'avancement de la VM**.
  - Outil `vm_snapshot(caption)`. Photo automatique après `vm_run`, `vm_code` et `vm_open_app`, au plus une toutes les 4 s.
  - Les photos sont rangées dans `workspace/vm_photos/` et envoyées en direct (événement `vm_shot`) : bandeau au-dessus du message et panneau d'activité.
  - La réponse se termine par une galerie « Avancement dans la VM » de 8 photos au plus.
  - Désactivable avec le réglage `vm.photos`.
  - Projets de code : `workspace/vm_shared/<projet>`, page Machine virtuelle → Projets, récupération en `.zip` (`/codeproj/*`).
- **Bibliothèque** (`backend/tools/library.py`, page Bibliothèque).
  - Collections de PDF, Word, Excel, PowerPoint, texte, code et images (texte lu si Tesseract est installé), avec la page de chaque passage.
  - Recherche hybride embeddings + BM25. Outil `docs_search` avec citations « nom, p. N ».
  - Une collection peut être active pour être consultée à chaque message.
- **Mode Équipe** (`team: true` dans le message) : un planificateur (le modèle le plus rapide), l'exécutant habituel avec ses outils, puis un relecteur (le plus fort) qui fait corriger si besoin. Réglages `team.planner` et `team.reviewer`.
- **Téléphone** (`backend/tools/mobile.py`, page `/m`).
  - Accès depuis le Wi-Fi local uniquement, désactivé par défaut (`mobile.enabled`, redémarrage nécessaire).
  - Appairage par QR et code à 6 chiffres valable 5 minutes, 5 essais au plus. Jeton en cookie HttpOnly, téléphones révocables.
  - Seules quelques pages sont accessibles. Outils sensibles bloqués depuis le téléphone (`REMOTE_BLOCKED`).
- **Profils de machine** (`backend/tools/machine_tier.py`) : standard, puissante ou station.
  - Réglages Ollama : `NUM_PARALLEL`, `MAX_LOADED_MODELS`, `SCHED_SPREAD` si plusieurs cartes, et contexte par défaut.
  - Modèles NoctysIA conseillés selon le profil. Choix et application depuis Modèles.
- **Studio vidéo** (`backend/tools/video_studio.py`).
  - Images, texte et voix donnent un MP4 au format 16:9, 9:16 ou 1:1, avec zooms, fondus, sous-titres incrustés (ou en piste séparée) et musique de fond.
  - FFmpeg du système ou `imageio-ffmpeg`. Outil `make_video`, et texte écrit par l'IA (`/video/script`).
- **Modèles de conversation** (`/templates`) : rôle gardé pendant toute la conversation, mode conseillé et premier message. Modèles intégrés et modèles perso.
- **Recherche globale** dans Ctrl+K (`/search/all`) : conversations, mémoire, documents, fichiers.
- **Export** des conversations en Markdown, Word, HTML et PDF (par l'impression), avec ou sans les étapes de réflexion.
- **Packs `.noctys-pack`** (`/packs/*`) : thèmes, personnages, modèles de conversation et recettes.
  - Données uniquement, filtre anti-secrets, aperçu avant import, rien n'est écrasé.
- **Mises à jour GitHub**.
  - `config.yaml` → `update.github`. Vérification SHA-256 (`<zip>.sha256` publié avec la version).
  - Publication automatique par `.github/workflows/release.yml` sur un tag `v<VERSION>`, avec le paquet fait par `outils/paquet.py`.
- **Application** : icône dans la zone de notification (pystray), raccourci global Ctrl+Alt+N, option « laisser tourner en arrière-plan ».

## Nouveautés de la version 2027.01.14

- **Mises à jour rapides et fiables** (`backend/tools/fast_update.py`) : le serveur fait la mise à jour lui-même.
  - Il vérifie le zip et ne compare que ce qui change. pip ne tourne que si `requirements.txt` change, et avant d'écrire le code.
  - Seuls les fichiers modifiés sont sauvegardés, puis écrits de façon atomique.
  - Le serveur redémarre. Le gardien `outils/maj_garde.py` remet l'ancienne version si la nouvelle ne répond pas dans les 90 s.
  - Plus d'arrêt de Docker ni d'Ollama, plus de reconstruction d'images ni de fenêtre console. Avancement en direct : `/update/progress`.
  - Secours : `mettre_a_jour.bat` → `outils/maj_manuelle.ps1` (robocopy, quelques secondes).
- **Application native** (`outils/app.py`) : une fenêtre WebView2 via pywebview, ouverte par `NoctysAI.vbs`.
  - Une seule instance, géométrie retenue, réglages WebView2 allégés.
  - Démarre seulement ce qui manque. Docker est optionnel (`lancement.json` → `docker`).
  - La fermeture arrête l'IA, ou la laisse tourner en arrière-plan (`fermer`).
  - Sans pywebview, ouverture dans Edge en mode application, et pywebview s'installe pour la prochaine fois.
- **Installation graphique** : `Installer NoctysAI.bat` → `outils/setup_gui.py` et `outils/setup/index.html`.
  - Étapes : bienvenue, conditions (majorité et acceptation obligatoires), machine, modèle, famille NoctysIA, options, emplacement, résumé, installation avec octets, débit et temps restant.
- **Documents légaux** (`legal/`) : conditions d'utilisation, politique de confidentialité, licences des tiers, avec un numéro de version.
  - Acceptation demandée dans l'application au premier lancement et à chaque changement de version (`/legal/status`, `/legal/accept`).
  - Consultables depuis la palette de commandes.
- **Préférences de l'interface** copiées côté serveur (`memory/interface.json`) et restaurées dans une nouvelle fenêtre.

## Nouveautés de la version 2027.01.13

- **Famille NoctysIA sans filtre** (`backend/noctys_models.py`) : 18 modèles nommés `noctysia:<type>-<taille>`, tous sur des bases « abliterated » de huihui-ai, avec une base de secours pour chacun.
  - `uncensored-0.8b` / `-2b` / `-4b` / `-9b` (le phare, alias `noctysiafastuncensored`) / `-20b` / `-27b` / `-35b` / `-120b` ;
  - `vision-4b` / `-12b` / `-26b` ;
  - `code-9b` / `-24b` / `-30b` ;
  - `think-14b` / `-32b` ;
  - `roleplay-8b` / `-24b`.

  Les modèles conseillés sont choisis selon la carte graphique. Installation depuis Modèles → Famille NoctysIA ou `Modeles_sans_filtre.bat` (`--liste`, `--seulement`, `--banc`). Le banc d'essai mesure la vitesse, le français, l'appel d'outil et l'absence de refus.
- **Marketplace IA** (nouvelle page) : modèles GGUF de Hugging Face.
  - Rayons, tri (tendance, téléchargements, aimés, récents), créateurs et filtre « tient sur ma carte ».
  - Chaque modèle s'installe tel quel ou devient un NoctysIA (`noctysia:hf-…`, endpoint `/models/noctys/from-hf`).
- **Garde des conversations** :
  - écriture atomique ;
  - corbeille de 30 jours ;
  - archives ;
  - 30 versions gardées par conversation avant chaque régénération, modification ou restauration ;
  - export de tout en .zip (JSON et Markdown) et réimport sans écraser.
- **Thèmes** :
  - 52 thèmes sombres animés et 16 nouveaux fonds ;
  - aperçu en direct au survol dans la galerie ;
  - thèmes réactifs en option : émotion, musique, heure.
- **Fiabilité** :
  - garde-fou contre les pages vides ;
  - bandeau quand le serveur tourne encore avec l'ancienne version ;
  - test de démarrage réel (`main.py` exécuté comme sous Windows).
- **VRM 1.0** : couleurs converties de l'espace linéaire vers sRGB.

## Nouveautés de la version 2027.01.12

- **Correction majeure** : depuis la version 2027.01.06, tout ce qui avait été ajouté à `backend/main.py` se trouvait *après* la ligne qui démarre le serveur (`uvicorn.run`). Lancé normalement, le serveur ne chargeait donc jamais ces routes : Sûreté (« Vérification… » sans fin), Aujourd'hui, Compagnon, émotions, personnages, jeux, musique, actions sur le PC, écoute. Le démarrage est maintenant tout en bas, et un test vérifie que rien n'est défini après.
- **Mises à jour** : `/health` indique la version réellement chargée (`running`). Le programme de mise à jour s'en sert, pour qu'un ancien serveur resté allumé ne passe plus pour la nouvelle version.

## Nouveautés de la version 2027.01.11

- **Deuxième écran** :
  - le personnage remplit toute sa case ; avant, il était coupé à mi-hauteur parce que la toile et la case portaient le même nom de classe ;
  - un modèle qui n'arrive pas à s'afficher est réessayé 3 fois. En cas d'échec, la raison et un bouton « Réessayer » s'affichent, même là où les notifications sont coupées.
- **Voix** : quand le moteur choisi n'a pas de clé, NoctysAI passe durablement sur la voix neuronale gratuite (Edge) et le dit une seule fois.
- **Compagnon** : si les fichiers sont à jour mais que le serveur tourne encore avec l'ancienne version, la page le dit au lieu de rester vide.

## Nouveautés de la version 2027.01.10

- **Apprendre ma voix** (Compagnon → Écoute, ou depuis l'assistant) :
  - **Enregistrement** : 10 phrases guidées, dont 5 avec son nom. Jauge de niveau en direct, arrêt automatique à la fin de la phrase.
  - **Contrôle de qualité** : trop court, trop bas, saturé ou trop de bruit, avec le conseil adapté.
  - **Empreinte vocale** : précise si `resemblyzer` est installé, sinon empreinte MFCC intégrée, sans dépendance. Le seuil de reconnaissance est calibré sur tes propres enregistrements.
  - **Réveil** : si Whisper est installé, elle apprend aussi les variantes de son nom telles qu'il les entend quand c'est toi qui parles (par exemple « Nix » pour « Nyx »).
  - **Test et usage** : bouton « Tester ma voix », option « ne réagir qu'à ma voix ». L'apprentissage continu (désactivable) affine ton empreinte quand elle est sûre que c'est toi.
  - **Amis** : leur voix s'apprend de la même façon, uniquement avec leur accord. Tout reste sur ton PC et peut être supprimé.
- **Configurer mon compagnon** : un assistant en 6 étapes (personnage, caractère, voix, écoute, actions sur le PC, bureau). Il s'ouvre au premier passage sur la page Compagnon, puis reste accessible avec « ✨ Configurer en 2 minutes ».

## Nouveautés de la version 2027.01.09

Première partie de la V4 : le compagnon de bureau.

- **Page Compagnon** (🧍, dans « Pouvoirs ») :
  - plus de 80 réglages construits à partir d'une seule liste, avec recherche, remise à zéro par réglage, par section ou totale ;
  - trois niveaux : pour tous les personnages, pour un personnage, ou pour une situation (jeu, musique, Discord, nuit, travail) ;
  - ambiances toutes prêtes (Calme, Normal, Vivant, Économie) ;
  - export et import dans un fichier.
- **Images par seconde** : 30 par défaut, réglable de 10 à 144, avec une valeur séparée au repos (0 = image figée) et une baisse automatique si le PC rame. S'applique au personnage partout.
- **Règles « si… alors… »** : conditions (application au premier plan, plage horaire, musique, Discord, jeu, personnage) → n'importe quels réglages.
- **Émotions** : dix émotions avec intensité, qui retombent chacune à leur rythme, et traits de personnalité par personnage. Trois modes : elle-même (outil `set_emotion`), dans tes limites, ou fixées à la main. Historique de « pourquoi elle se sent comme ça ».
- **Actions sur ton PC** (outils `pc_action`, `pc_windows`, `pc_undo`) :
  - liste d'actions précises passées par Windows (médias, volume, fenêtres, onglets, applications de ta liste, dossiers, rangement des téléchargements, verrouillage, capture) ;
  - niveau par famille : libre, annonce avec délai pour annuler, confirmation, ou interdit ;
  - bouton et raccourci d'arrêt, journal, annulation quand c'est possible ;
  - jamais de saisie de texte, ni de gestionnaire de mots de passe, banque ou paiement.
- **Musique** : morceau en cours (contrôles multimédias de Windows, sinon titre des fenêtres), anecdotes vérifiées sur le web (rien plutôt qu'une invention), danse.
- **Écoute et Discord** (préparés, désactivés par défaut) :
  - mot de réveil à trois filtres (détecteur de voix, Vosk limité au nom, vérification Whisper) avec test dans la page ;
  - profils vocaux qui exigent l'accord de la personne ;
  - écoute du son de l'appel Discord par surnom ; seul le propriétaire peut déclencher des actions.
- **Caractères tout prêts** (20) : équilibrée, tsundere, kuudere, dandere, deredere, himedere, genki, jalouse (douce), sarcastique, bienveillante, mentor, coach, chuunibyou, gameuse, zen, dramatique, rêveuse, professionnelle, ronchon, espiègle. Chacun règle ses traits, ses émotions de base, ses réactions et sa façon de parler. Un caractère par personnage.
- **Marketplace du personnage**, en quatre rayons :
  - Modèles 3D : les sources existantes.
  - Animations : les tiennes avec les rôles couverts, les .vrma repérées automatiquement dans tes téléchargements, et les sites où en trouver (BOOTH, VRoid Hub, Mixamo).
  - Voix : tous les moteurs, avec accès direct au Studio voix.
  - Caractères.
  
  Uniquement de vrais contenus de créateurs avec leur licence. Au premier lancement, un vrai modèle VRoid sous licence CC0 (Sendagaya Shino) est installé à la place de la silhouette générée.
- **Modules** : chaque partie peut être coupée (réglages tout prêts : Complet, Léger, Compagnon seul, Économie). Les outils d'un module coupé sont refusés à l'IA et son onglet disparaît.
- **Profil matériel** : carte graphique, mémoire, fonctions désactivées avec la raison, possibilité de forcer.
- **Personnage sur le bureau** (prototype, à valider sur Windows) : `Compagnon.bat` ouvre `outils/compagnon_bureau.py`.
  - Le personnage marche sur la barre des tâches, s'assoit sur les fenêtres, saute, tombe, suit la fenêtre, change d'écran et se cache pendant les jeux.
  - On peut l'attraper, le caresser, lui parler par double-clic, et il a un menu au clic droit.
  - Trois modes d'affichage : `--mode transparent | colorkey | fenetre`.
  - Dépendances facultatives dans `requirements-compagnon.txt`.

## Nouveautés de la version 2027.01.08

Le personnage prend vie.

- **Plusieurs personnages** : 🎭 dans la fenêtre du personnage. Chacun a un nom, un emoji, une couleur, une personnalité (ce qu'il est et comment il parle), un modèle 3D et une voix. En choisir un change d'un coup le nom, le corps, la voix et le ton de l'IA.
- **Animations importées** : 💃 importe des fichiers `.vrma` (format officiel VRM) ou `.glb` avec un squelette Mixamo. Lecture une fois ou en boucle, sur n'importe quel modèle VRM. L'IA dispose de l'outil `avatar_animate` (« danse ! », « fais coucou »). Sans animation importée, elle utilise un geste de la chambre.
- **Humeur** : joie, énergie et attachement évoluent avec les messages, les 👍/👎 et les jeux, et redescendent doucement avec le temps. L'emoji dans la barre du personnage montre son état ; son ton s'y adapte un peu. Rien en mode invité.
- **Mains libres** : 👂 à côté du mode conversation active le réveil à la voix (« Hey Nyx », « Dis Nyx », avec le nom de ton personnage). Elle lit sa réponse phrase par phrase pendant qu'elle l'écrit, et si tu parles pendant qu'elle parle, elle se tait et t'écoute. Après trois silences, elle se remet en veille.
- **Jeux** : 🎲 morpion (facile, normal, imbattable), quiz écrit par l'IA sur ton thème (questions toutes prêtes si le modèle n'est pas lancé), devine le nombre.
- **Toujours au-dessus** : 📌 ouvre une petite fenêtre avec le personnage qui reste par-dessus les autres applications (Chrome et Edge récents).
- **Chambre** : la lampe s'allume quand elle s'en approche, lit ou travaille.

## Nouveautés de la version 2027.01.07

**Quotidien** — nouvelle page **Aujourd'hui** (tout en haut du menu).
- **Ta journée d'un coup d'œil** : bonjour avec ton prénom, date et heure, météo de ta ville (Open-Meteo, gratuit, sans clé ; rien hors connexion), « Au programme » (rappels et prochaines routines sur une frise), « Nouvelles de l'IA », « Pendant ton absence » (ce qu'elle a fait depuis ta dernière visite, tâches en cours), « Reprendre » (dernières conversations, projets, souvenirs).
- **Capture rapide** : « Rappelle-moi demain à 9 h d'appeler Léa » → rappel créé ; « Chaque matin à 8 h résume mes mails » → routine proposée ; le reste part dans le chat. Suggestions toutes prêtes.
- **Routines en français** : à heure fixe en plus de « toutes les N minutes » — chaque jour, en semaine, le week-end, tel ou tel jour, à telle heure, « matin / midi / soir ». Aperçu avant création, prochaine exécution affichée, pause, lancement immédiat. Une routine à heure fixe ne tourne qu'une fois par créneau.
- **Recettes** : demandes à refaire en un clic, avec des `{trous}` remplis au lancement (aperçu en direct), épinglables ; bouton ⚡ sous chacun de tes messages pour en créer une. Suggestions d'automatisation à partir de ce que tu demandes souvent.
- **Nouvelles de l'IA** : chaque tâche ou routine finie arrive dans Aujourd'hui (pastille sur le menu) et en notification Windows ; l'IA peut aussi te prévenir elle-même (`notify_user`).
- **Demander sur mon écran** : Ctrl+Maj+Espace ou 📸 — capture de l'écran (ou d'une fenêtre) jointe à ta question.
- **Ce que l'IA sait de toi** (Mémoire) : recherche, filtres par étiquette, « Corriger » (le souvenir est ré-indexé), ★ épingler (rappelé à l'IA à chaque réponse), « Oublier ».

## Nouveautés de la version 2027.01.06

**Solidité** — nouvelle page **Sûreté** (menu Machine), avec un indice de sûreté sur 100 et des actions rapides.
- **Sauvegardes `.noctys`** : mémoire, conversations, comptes, chambre, voix, thèmes et réglages (et le workspace si tu veux). Automatique chaque jour (7 gardées) dans le dossier `sauvegardes`. Une sauvegarde normale garde les secrets scellés par Windows (elle se restaure sur ce PC) ; « pour un autre PC » les rechiffre avec ta phrase secrète (PBKDF2 + AES-GCM, module `cryptography` installé par install.bat). Restauration par glisser-déposer ; l'état actuel est sauvegardé juste avant, et une mauvaise phrase ne touche à rien.
- **Coffre verrouillé par code PIN** (haché, 5 erreurs = 1 min d'attente) : il protège l'affichage des mots de passe et des codes 2FA, et l'utilisation des comptes par l'IA — elle te demande alors le code dans une fenêtre. Se reverrouille après N minutes. Windows Hello n'est pas proposé : les navigateurs refusent WebAuthn sur l'adresse 127.0.0.1 de l'app.
- **Modes** : invité (conversation à part, mémoire / comptes / e-mails / profil coupés, tout effacé en sortant, bandeau visible), hors ligne garanti, économie d'énergie (modèle déchargé de la carte graphique après 5 à 60 min sans usage).
- **Check-up qui répare** : « Réparer » ou « Tout réparer » pour Ollama, modèle principal ou de mémoire manquant, Docker, image de la VM, voix Edge, modules Python (ddgs, psutil, Playwright), vieux journaux.
- **Journal de l'IA** : chaque outil lancé (date, catégorie, arguments résumés sans secrets, réussite, durée), par jour, filtres par catégorie, recherche, échecs seulement, export CSV.
- **Rapport de test** : 12 points à cocher (marche / problème) et tes remarques ; un `.zip` anonymisé (diagnostic, versions, derniers journaux ; e-mails, chemins personnels, clés et IP publiques masqués ; aucune conversation ni mot de passe).

## Nouveautés de la version 2027.01.05

**NoctysAI 1.0 : première version officielle.** Un check-up complet a été fait : chaque onglet, chaque onglet des Extensions et les grandes fenêtres (Studio voix, Modèles 3D, chambre) s'ouvrent sans aucune erreur ; toute la batterie de tests passe.

- **Extensions depuis un lien** : colle dans la recherche du Marketplace un lien **GitHub** (dépôt, sous-dossier, fichier, `propriétaire/dépôt` tout court, lien raw), **npm** (`npmjs.com/package/…`, `npx …`) ou **PyPI** (`pypi.org/project/…`, `uvx …`). NoctysAI lit le dépôt et propose ce qui s'installe :
  - **skills** : chaque `SKILL.md` (avec ses fichiers annexes), ou « Installer les N skills » d'un coup ;
  - **serveur MCP Node.js** (`package.json` qui dépend du SDK MCP) : `npx` s'il est publié sur npm, sinon directement depuis GitHub (`npx github:…`) ;
  - **serveur MCP Python** (`pyproject.toml` qui dépend de `mcp`/`fastmcp`) : `uvx` s'il est publié sur PyPI, sinon `uvx --from git+https://github.com/…` (sous-dossier pris en compte) ;
  - **plugin** NoctysAI (`manifest.json`).
  Les variables de clé citées dans le README (`…_API_KEY`, `…_TOKEN`) sont proposées dans le formulaire d'installation (chiffrées, jamais montrées à l'IA). Rien d'installable tel quel : « Créer un outil avec l'IA » écrit un outil qui utilise le projet. Nouvel outil de l'IA : `market_from_link(url)`, puis `market_install(id)`.
- **Check-up** (Système → Diagnostic) : en plus d'Ollama, des modèles, de la carte graphique, de Docker et des images : Internet, moteurs de voix prêts, serveurs MCP (et ceux en erreur), sécurité des comptes, taille des journaux — avec la marche à suivre pour chaque point.

## Nouveautés de la version 2027.01.04

- **Comptes** : sélection multiple (« ☐ Sélectionner ») avec barre d'actions — autoriser / interdire l'IA, ajouter une étiquette, archiver, retirer — et **Historique** par compte (chaque utilisation par l'IA, dates d'ajout et de modification ; jamais le mot de passe).
- **L'IA dans le navigateur de la VM** : `web_do` sait choisir dans une liste déroulante (`select`), attendre une page lente (`wait`), garder des notes pour comparer plusieurs pages (`note`, rendues dans la réponse finale) ; s'il répète une action qui ne change rien, il est prévenu puis s'arrête proprement au lieu de tourner en rond. Vue en direct : bouton **« ■ Arrêter »** (le pilote s'arrête à l'étape suivante) et compteur d'étapes.
- **Extensions** : tri (pertinence, populaires, A → Z, installés d'abord), filtre « seulement sans clé », nombre de résultats ; les onglets passent à la ligne au lieu d'être coupés ; une source hors ligne affiche un message court (le détail au survol).
- **Interface** : bouton « ✎ Personnaliser le menu » visible en bas de la barre latérale ; la pastille « Connecter Spotify » ne recouvre plus les pages tant que Spotify n'est pas configuré (bouton ♫ en haut pour l'ouvrir).

## Nouveautés de la version 2027.01.03

- **Chambre en UHD** : Décor → Qualité **Standard / Haute / UHD 4K**. Haute et UHD : éclairage réaliste (ciel et sol, soleil, reflets doux, courbe de tons sans blancs brûlés), textures de sol et de murs en 2K ou 4K (Poly Haven), filtrage anisotrope maximal ; UHD calcule l'image jusqu'à 4K puis la réduit (très net). La lampe de la chambre éclaire vraiment la pièce le soir.
- **Chambre vraiment modifiable** : moment de la journée (selon l'heure, jour, coucher de soleil, nuit), lampe (le soir, allumée, éteinte), luminosité et teinte ; en mode « Disposer », **annuler / rétablir** (Ctrl+Z / Ctrl+Y et boutons, 60 étapes). Panneau rangé en **onglets** : Sa vie · Meubles · Décor.
- **Voix favorites** : ☆ sur n'importe quelle voix (tous moteurs) ; la barre « ★ Tes favorites » repasse au bon moteur et à la bonne voix en un clic. Option obsolète liée aux voix de Windows retirée.
- **Marketplace : coups de cœur** : ♡ sur chaque modèle ou objet, onglet « ♥ Coups de cœur » avec images, auteur et licence.
- **Comptes plus simples** : barre « Se connecter à » tout en haut, tri (récents, A → Z, alertes d'abord), bouton **« Se connecter »** sur chaque compte (l'IA ouvre le site dans sa VM et se connecte sans voir le mot de passe, elle te rend la main pour un code ou un captcha), profils du navigateur repliés en une ligne (« Gérer » pour les ouvrir).
- **install.bat plus propre** : message immédiat au lancement, plusieurs options à la fois (`/express /simple`), écran d'accueil avec barre de chargement en dégradé, message clair si l'installation est interrompue (relancer reprend où elle s'était arrêtée).

## Nouveautés de la version 2027.01.02

- **Chambre : place chaque objet où tu veux, comme dans Blender.** Bouton **« Disposer »** : clic sur un objet → boîte de sélection lumineuse ; glisser → il suit la souris sur le sol (aimanté tous les 5 cm, Alt pour du libre), même un objet posé sur un meuble. Panneau : rotation 0–360°, taille (×0,4 à ×2,3), hauteur, « Au sol », « Dupliquer », « Place auto », « Retirer ». Clavier : flèches (Maj : 1 cm), Q / E tourner (Maj : 1°), + / − taille, ⇞ / ⇟ hauteur, G au sol, Ctrl+D, Suppr, Échap. Tout est enregistré et suivi par le double écran ; le personnage contourne les meubles à leur nouvelle place.
- **Bibliothèque d'objets avec images** (bouton **« ＋ Objets »**) : **Poly Haven** (scans photoréalistes, CC0), **Khronos glTF** (nouveau : les modèles de démonstration officiels du format — canapés en velours, chaises, lanternes, échiquier, appareil photo ancien…, sans compte), **Poly Pizza** et **Sketchfab** (clé gratuite) et **Mes modèles** (tes .glb importés, gardés dans le navigateur). Recherche, photo de chaque objet, un clic pour le poser puis le placer. Jusqu'à 24 objets ajoutés. Khronos est aussi dans le marketplace 3D.
- **Trois nouveaux fournisseurs de voix** : **Cartesia Sonic** (voix ultra-réalistes à faible latence, bibliothèque et « Mes voix », extraits écoutables, modèle au choix, **émotion** fixée ou devinée phrase par phrase), **Inworld** (voix expressives pour personnages, avec le moment exact de chaque mot : les lèvres de l'avatar suivent au mot près) et **Kokoro** (voix neuronale open source qui tourne **sur ton PC sans Internet**, modèle de 340 Mo téléchargé une fois avec reprise). Clés chiffrées, jamais montrées à l'IA. Correction : la clé Fish Audio s'enregistre bien.
- **Voix sans coupure** : sans Internet, une voix installée sur le PC (Kokoro ou Piper) prend le relais automatiquement.
- **Installateur vivant** : écran d'accueil animé dès le double-clic (logo NOCTYS qui se dessine en vague de couleurs, ciel qui scintille, le chat qui cligne des yeux), puis l'installateur plein écran à 20 images/s : ciel étoilé en parallaxe, étoiles filantes, aurore sous le logo, mascotte qui travaille, cligne, remue la queue et saute de joie à la fin, éclair vert à chaque étape finie, astuces tapées lettre par lettre.
- **Installateur robuste** : téléchargement des modèles réessayé 5 fois après une coupure (Ollama reprend où il en était, attente qu'il redémarre), pip avec 8 réessais par fichier et 2 relances complètes si le réseau lâche, Python réinstallé une 2ᵉ fois si besoin, arrêt clair si on lance depuis le .zip ou depuis un dossier protégé, fichiers venus d'Internet débloqués, curseur et couleurs toujours rétablis. `install.bat /sans-animation` pour une version sobre.

## Nouveautés de la version 2027.01.01

- **Voix : de vraies voix IA, plus aucune voix de Windows.** Nouveau moteur **Fish Audio** : sa bibliothèque de milliers de voix de la communauté (photo, auteur, extrait audio, recherche directement sur le site) et **« Cloner ma voix »** (texte à lire, enregistrement au micro ou fichier audio, voix privée créée sur ton compte). **ElevenLabs** : « Bibliothèque » (voix publiques, recherche) avec « Ajouter » en un clic, en plus de « Mes voix ». Si une voix payante ou à clé est indisponible, une voix neuronale gratuite prend le relais (jamais Windows). Logos des moteurs.
- **Physique du corps** : les spring bones des VRM (0.x et 1.0) sont simulés — cheveux, jupes, rubans, oreilles suivent les mouvements avec inertie, gravité et collisions (tête, corps).
- **Lèvres plus naturelles** : phonèmes du français (ou, eau, ai, an/en, on, in, oi, ch…), lettres muettes en fin de mot, fermeture nette des lèvres sur m/b/p, anticipation du son suivant (coarticulation), ouverture rapide et fermeture douce.
- **Gestion des modèles 3D** : Mes modèles → **Fiche** (lèvres, clignements, regard, émotions, physique, corps : ✓ / ~ / ✗ avec explication, triangles, textures, auteur, licence), **Essayer** (voix, lèvres puis émotions en direct), renommer, favori ★, exporter le fichier, supprimer.
- **Vraie chambre** : sol et murs en vraies textures photo (Poly Haven, CC0 : stratifié, parquet à chevrons, carrelage, béton, plâtre, briques, lambris…), au choix dans « Sa chambre » ; la couleur des murs teinte la texture.
- **L'IA pilote le navigateur bien plus facilement** : nouvel outil `web_do(goal)` — un pilote dédié enchaîne « photo de la page → une action » avec un prompt court que même un petit modèle suit (cliquer, taper, défiler, ouvrir, secrets du gestionnaire sans les voir) ; CAPTCHA, code ou paiement → il rend la main. Commande **/web** dans le chat, **vue en direct** flottante (étapes + écran de la VM, « Prendre la main »), modèle dédié réglable dans Modèles → **Pilote du navigateur**.
- **Centre de contrôle** : vrais logos (Ollama, Docker, MCP, VM, modèle en mémoire) et une couleur par service ; l'état « allumage… / arrêt… » avec une fine barre qui glisse remplace la barre violette qui tournait autour de la tuile, et la tuile ne reste plus jamais bloquée.
- **Comptes** : barre « Se connecter à » (GitHub, Google, Groq, OpenRouter, Hugging Face, Discord, autre site) qui ouvre directement la connexion détectée ; vrais logos des services sur les fiches.

## Nouveautés de la version 2026.12.31

- **Chemins autour des meubles** : dans sa chambre, le personnage calcule son trajet (grille de 10 cm, A*) autour des vrais meubles au lieu de les traverser.
- **Clic dans la chambre** : sur un meuble, elle s'en sert (lit → sieste, bureau ou chaise → ordinateur, fauteuil ou table basse → lecture, étagère → rangement, plante → arrosage) ; sur le sol, elle y va.
- **Meubles choisis sur les vrais sites, avec leurs photos** : dans « Sa chambre », chaque meuble montre la photo de son modèle ; « Changer » affiche les choix en images, et « Plus de choix en ligne… » ouvre le marketplace déjà filtré (lit, bureau, chaise, lampe, plante…) sur Poly Haven (CC0, sans compte), Sketchfab ou Poly Pizza (clé gratuite) : « Mettre comme lit » l'installe à la bonne place. Les objets de Sketchfab et Poly Pizza peuvent aussi être ajoutés « Dans la chambre » (case Personnages décochée).
- **Tes objets dans sa chambre** : Marketplace 3D → Poly Haven → « Dans la chambre » ajoute n'importe quel objet (jusqu'à 10), avec boutons tourner / changer de place / retirer ; les objets démesurés sont ramenés à 2,4 m.
- **Décor** : couleur des murs (8 teintes) et du sol (6 matières) ; la lumière de la pièce et du personnage suit l'heure (jour, coucher de soleil, nuit).

## Nouveautés de la version 2026.12.30

- **Sa chambre 3D** : le personnage vit dans une pièce meublée avec de **vrais meubles 3D du marketplace** (Poly Haven, licence CC0 : lit, table de nuit, bureau, chaise, ordinateur portable, lampe, fauteuil ou pouf, table basse, étagère, plante, cadre au mur, meuble en plus) ; pour chaque place, plusieurs modèles au choix et un bouton pour les tourner ; téléchargés une fois puis gardés sur le PC. La pièce elle-même (sol, murs, fenêtre dont le ciel suit l'heure) est simple. La hauteur réelle du matelas, de l'assise et du bureau est mesurée dans chaque modèle pour qu'elle s'allonge et s'asseye au bon endroit. Quand tu ne lui parles pas, un **petit modèle léger** déjà installé (1 à 4 B, ex. qwen3:1.7b, gemma3:1b — le plus léger est choisi tout seul pour ne pas gêner ta carte graphique) décide de son activité, de son émotion et d'une courte pensée ; sans petit modèle, des règles simples (selon l'heure) prennent le relais. Elle marche, s'assoit au bureau ou sur le pouf, fait la sieste, danse, s'étire, salue, arrose la plante, range l'étagère. Quand tu écris, elle vient vers toi et t'écoute ; l'IA principale peut aussi agir dans sa chambre (« va faire une sieste », outil `room_do`). Bouton 🏠 dans la fenêtre du personnage, grande fenêtre (Ctrl+K « chambre »), module « Sa chambre » du double écran ; réglages : qui décide, pensées, rythme.
- **Ajouter un compte en te connectant** : Comptes → « Ajouter un compte » ouvre seulement le navigateur de l'IA (avec raccourcis Google, GitHub, Microsoft, Discord…). Tu te connectes toi-même ; dès que la connexion réussit, la fiche se remplit et s'enregistre toute seule (service, identifiant ou e-mail, mot de passe chiffré, adresse de connexion, domaines, profil du navigateur). Rien n'est contourné ; les codes SMS / 2FA ne sont pas gardés ; l'IA ne voit jamais le mot de passe. « Saisir à la main » reste disponible.
- **Vrais personnages VRoid** dans le marketplace : les personnages officiels de VRoid Studio (AvatarSample A/B/C, Sendagaya Shino, Vita, Vivi…), style manga, bouche a-i-u-e-o, clignements, regard, émotions — téléchargés en un clic, miniature lue directement dans le fichier.
- **Marketplace 3D beaucoup plus rapide** : miniatures téléchargées en parallèle dès la recherche, passerelles IPFS en course, réduites en WebP 320 px et gardées sur le PC ; les CDN rapides (Poly Haven, Sketchfab, Poly Pizza) sont chargés directement par le navigateur.
- **Bouche fermée au repos** : plus de bouche entrouverte en permanence (les sourires VRoid passent par l'expression « détendue », les formes de bouche sont à zéro hors parole).
- **Plus de voix surprise** : en mode 3D, les réponses ne sont plus lues automatiquement sans l'avoir demandé ; le double écran ne parle jamais en double.
- **Contrôle → Personnage, voix et écrans** : mode 3D, modèle 3D, chambre, lecture à voix haute, conversation vocale, double écran et studio images au même endroit.

## Nouveautés de la version 2026.12.29

- **Plus de mode clair** : l'app reste toujours sombre. Les thèmes clairs (de base, modèles complets, palettes), le choix « Clair », le thème selon l'heure et le thème jour/nuit sont retirés. Un thème clair enregistré redevient Noir. Le thème tiré d'un fond d'écran est toujours sombre, et l'IA ne peut plus créer ni importer de thème clair.

## Nouveautés de la version 2026.12.28

- **Le bon modèle pour chaque mode** : le mode Rapide choisit un modèle rapide *et* intelligent (vitesse réellement mesurée sur ton PC, intelligence, taille, nom « rapide/fast », déjà chargé ou non), jamais un modèle qui réfléchit longuement ; le mode Ultra prend le plus fort qui tient en mémoire. Modèles → **Modèle par mode** : vois quel modèle chaque mode utilise et pourquoi, ou choisis le modèle exact (local ou API) avec le sélecteur complet. Le chat affiche le modèle pris par le mode.
- **Retouche de photos** (Studio images) : importe des photos PNG, JPG, WebP, GIF, BMP, AVIF (bouton, glisser-déposer ou Ctrl+V). Éditeur complet : recadrage libre ou au format (carré, 4:3, 16:9, 9:16, ultra-large), rotation, miroir, luminosité, contraste, saturation, teinte, température, flou, vignette, grain, sépia, noir et blanc, 11 filtres prêts, texte (5 polices, position, couleur, ombre), bordure et coins arrondis, avant/après, Ctrl+Z, export PNG/JPG/WebP et taille max. Enregistrer dans la galerie, fond d'écran de l'app ou photo de profil en un clic. Galerie filtrable (créées / photos). Tout se fait sur le PC.
- **Transformer une photo avec l'IA** (img2img) avec Stable Diffusion local (Forge ou AUTOMATIC1111 lancé avec `--api`) : description du changement + force.
- **Caméra libre sur les personnages 3D** : glisser pour tourner, molette pour zoomer, clic droit (ou Maj) pour monter/descendre, double-clic pour recentrer ; retour doux de face après quelques secondes.
- **Profil du navigateur dans l'onglet Machine virtuelle** : choisis le profil (ou automatique) et ouvre une adresse ou une recherche directement dedans.

## Nouveautés de la version 2026.12.27

- **Mises à jour automatiques** (`backend/tools/updates.py`, `static/updates.js`) :
  - toutes les 2 minutes, l'app cherche un zip NoctysAI plus récent dans Téléchargements ou sur le Bureau, et sur GitHub toutes les 6 h si un dépôt est réglé ;
  - un bandeau présente les nouveautés depuis ta version ;
  - modes « demander », « auto » (installation quand l'IA ne fait rien, compte à rebours annulable) ou « jamais » (réglage `update.mode`) ;
  - l'installateur vérifie la syntaxe de tout le code Python avant d'installer ;
  - après la relance, il contrôle `/health`, puis remet automatiquement la version précédente si la nouvelle ne démarre pas ;
  - centre des mises à jour : nouveautés, installation d'un zip, retour à une version sauvegardée ;
  - correction : l'installateur ne trouvait pas les zips nommés « NoctysAI ».
- **Profils du navigateur** (`backend/tools/browser_profiles.py`, `static/bprofiles.js`) :
  - un dossier Chromium par profil dans la VM ;
  - un compte Google et des comptes du coffre par profil (un compte n'appartient qu'à un profil), plus des sites associés ;
  - choix automatique du profil selon le site ou le compte, y compris au moment de taper des identifiants ;
  - outils `web_profiles`, `web_profile` et `web_open(profile=…)` ;
  - création d'un profil par compte Google en un clic, et état « connecté à Google ».
- **API plus faciles** :
  - « Démarrage express » : 6 fournisseurs gratuits, avec détection de la clé copiée au retour sur l'app, puis passage au suivant ;
  - « Continuer avec Google » : l'IA crée les comptes et les clés avec le profil du navigateur connecté, sans mot de passe.
- **Mon profil** (`backend/tools/user_profile.py`, `static/userprofile.js`) :
  - nom, surnom, tu ou vous, accords, ton, à propos, centres d'intérêt, choses à éviter, ville ;
  - photo, émoji ou initiales à côté de tes messages ;
  - salut personnalisé sur l'écran d'accueil ;
  - l'IA lit ce profil à chaque réponse ; outil `set_user_profile`.
- **Menu personnalisable** (`static/menucustom.js`) : favoris, ordre, entrées masquées, noms, densité de l'affichage.
- **Personnages 3D** : balancement au repos et mouvements de tête en parlant.

## Nouveautés de la version 2026.12.26

- **Gestion complète du double écran** (`static/screen2host.js`, bouton « Double écran » dans la barre latérale, Ctrl+Maj+2) :
  - état en direct (ouvert ou fermé, taille, plein écran) grâce aux signaux envoyés par la deuxième fenêtre ;
  - commandes à distance : ouvrir, fermer, recharger, plein écran (un clic sur l'autre écran, car le navigateur l'exige), identifier ;
  - détection des écrans du PC (Window Management API) et placement de la fenêtre sur l'écran choisi ;
  - éditeur visuel : glisser-déposer des cadres (ou flèches du clavier), largeur et hauteur, ajout et retrait de modules, options par module ;
  - dispositions prêtes, dont « Salon » et « Galerie », et dispositions personnelles enregistrées ;
  - réglage de l'arrondi des coins, jusqu'à 6 colonnes, remplissage de la grille sans trous.
- **Nouveaux modules du deuxième écran** : Images (dernière image ou diaporama), Tâches de fond, Musique (Spotify), Message.
- **Dictée locale Whisper** (`backend/tools/stt.py`, `static/whisper.js`) :
  - faster-whisper s'installe à la demande ; le modèle Turbo tourne sur la carte graphique, et l'app passe automatiquement au processeur si CUDA manque ;
  - détection automatique de la fin de phrase ;
  - utilisée par le micro de la barre de saisie et par la conversation vocale ;
  - réglages et test dans Studio voix → Dictée.
- Les boutons du haut ont un style uniforme.

## Nouveautés de la version 2026.12.25

- **Studio images** (`backend/tools/imagegen.py`, `static/images.js`, bouton « Images » dans la barre latérale) :
  - les images se font en local avec Stable Diffusion (Forge ou AUTOMATIC1111 lancé avec `--api` sur le port 7860, ou ComfyUI sur 8188, détectés tout seuls), sinon avec FLUX en ligne via Pollinations, gratuit et sans compte ;
  - styles, formats, graine et éléments à éviter ; une galerie dans `workspace/images/` ; un bouton pour en faire le fond d'écran de l'app ;
  - en mode hors ligne, seul le moteur local est utilisé.
- **Outil `generate_image`** : l'IA crée l'image, et l'image est ajoutée à sa réponse. Elle reste donc dans l'historique.
- **Outil `voice_set`** : l'IA change sa propre voix à la demande (moteur, voix, façon de parler).

## Nouveautés de la version 2026.12.24

- **Vraies voix IA gratuites** (`backend/tools/tts.py`, Studio voix). Lecture en flux : la phrase suivante est préparée pendant la lecture, et les lèvres de l'avatar suivent chaque mot. Si un moteur en ligne ne répond pas, la voix de Windows prend le relais.
  - Voix neuronales **Edge** : gratuites, sans compte, minutage exact des mots ; le moteur par défaut, installé avec l'app.
  - **Piper** : hors ligne, voix téléchargées en un clic, réglages d'expressivité et de locuteur.
  - **ElevenLabs** : compte gratuit de 10 000 caractères par mois, avec stabilité, ressemblance, style et quota restant.
  - **Google Gemini** : 30 voix, et on peut écrire « comment parler ».
  - Clés chiffrées sur ce PC, jamais montrées à l'IA.
- **Double écran** : `static/screen2.html` est une deuxième fenêtre placée sur l'autre écran quand le navigateur le permet.
  - Modules : personnage 3D, réponse en direct, réflexion, activité, conversation, système, horloge et rappels, bloc-notes.
  - Dispositions prêtes, ou grille libre (colonnes, largeur et hauteur de chaque module).
  - Réglables aussi : fond, taille du texte, opacité. Tout est relayé en direct depuis la fenêtre principale (BroadcastChannel).
- **Personnages** : le personnage dessiné est retiré. Seuls les modèles VRM et GLB restent, avec VRoid Hub, Booth et VRoid Studio mis en avant dans le marketplace.
- **Marketplace 3D** : correction d'un conflit de routes qui affichait les extensions (Gmail…) à la place des modèles. Les routes des modèles 3D sont maintenant `/models3d/*`.
- **Modèles** : un sélecteur complet (modèles du PC et par API, logos, recherche) pour les rôles, les assistants et la barre de saisie.
- **Assistants** :
  - assistants personnalisés et mots déclencheurs ajoutés ;
  - actions en un clic ajoutées par l'utilisateur ;
  - « @nom » pour en choisir un, et un test « qui répondrait à… » ;
  - une étiquette dans le chat montre quel assistant a répondu.
- **Outils GitHub** :
  - installation par archive .zip, sans Git ;
  - un dépôt sans manifest passe à l'assistant de création d'outil ;
  - code corrigé automatiquement (ajout de `run`, seconde passe du modèle) ;
  - correction d'un faux « ajouté » quand la création échouait.
- **Personnalisation** : onglets, recherche dans tous les réglages, filtres des modèles complets, accès direct à la voix, au personnage, au double écran et au confort de lecture.
- **IA** :
  - consigne courte et exacte en mode Rapide pour les conversations simples ;
  - faits exacts sur l'identité et les capacités dans toutes les consignes ;
  - Windows 11 correctement détecté.

## Nouveautés de la version 2026.12.23

- **Rappels** : l'IA (outils `remind_me`, `list_reminders`, `cancel_reminder`) ou toi (cloche en haut de l'écran). Elle comprend « dans 20 min », « dans 1h30 », « 18h30 », « demain 9h », « lundi 14h », « 25/12 10h », « ce soir », et la répétition chaque jour ou chaque semaine. À l'heure dite, tu reçois une carte avec « Plus tard (10 min) », un petit son, une notification Windows si la fenêtre est cachée, et la voix de l'IA (désactivable). Un rappel arrivé pendant que l'app était fermée est livré à la réouverture. Les rappels sont stockés dans `memory/reminders.json` (`backend/tools/reminders.py`, routes `/reminders`).
- **Souvenirs des anciennes conversations** : outils `conversation_search` et `conversation_read`. L'IA retrouve « le script de la dernière fois » et relit le bon passage.
- **Pastille de contexte** : quand le début d'une longue conversation est résumé, une pastille le signale. Clique dessus pour voir le résumé.
- **Réécrire** la dernière réponse : plus court, plus détaillé, plus simple, en liste, plus pro, en anglais. Accessible aussi par Ctrl+K.
- **Sélection** d'un passage d'une réponse : Expliquer, Citer (le passage est ajouté en citation à ta question) ou Copier.
- **Sommaire** : dès 4 questions, un bouton liste les questions de la conversation pour y sauter.
- **Glisser un .vrm ou un .glb** sur le chat pour en faire l'avatar 3D.

## Nouveautés de la version 2026.12.22

- **Importer n'importe quel modèle** (marketplace, colonne « Importer », ou glisser-déposer sur l'avatar) : `.vrm`, `.glb`, `.gltf` avec ses fichiers (dossier entier), `.obj` + `.mtl` + texture, ou `.zip`. Dans une archive, l'app cherche d'abord un VRM, puis un GLB, puis un glTF, puis un OBJ, y compris dans un zip à l'intérieur du zip, avec les noms japonais Shift-JIS des archives Booth. La licence ou le « readme » de l'auteur est gardé et affiché. Pour les FBX, PMX, .blend et .unitypackage, un message explique comment exporter en .glb avec Blender. La conversion se fait sur ce PC (`backend/tools/gltf_pack.py`, endpoint `/models3d/convert`).
- **Téléchargements** : les `.zip` récents qui contiennent un modèle sont repérés, et le marketplace a une vue « Depuis mes téléchargements ».
- **Poly Haven** intégré : objets CC0, glTF assemblé en .glb par le serveur. Nouveaux liens : VRoid Hub (gratuits), Open Game Art, Smithsonian 3D, NASA 3D, itch.io.
- **IA** :
  - résumé automatique du début des longues conversations (au-delà d'environ 9 000 tokens d'historique), mis en cache, à la place de la troncature ;
  - nouveaux outils `avatar_find` et `avatar_use` : l'IA cherche un modèle 3D gratuit et l'enfile elle-même.

## Nouveautés de la version 2026.12.21

- **Images des personnages** : portraits générés pour les personnages prêts et gardés. Les modèles importés sont photographiés automatiquement au premier affichage. Les miniatures du marketplace passent par `/models3d/thumb`, avec un cache disque dans `cache/thumbs`.
- **Marketplace** : vitrine « ★ Recommandés pour l'IA » (VRM d'Open Source Avatars, plus les VRM publiés sur Sketchfab si un jeton est enregistré) et note de compatibilité sur chaque modèle.
- **Réglages par modèle** (onglet Modèles 3D → « Ajuster ce modèle ») : gain des lèvres, suivi, zoom, hauteur, retournement, test des lèvres. Un GLB qui tourne le dos est détecté et retourné tout seul.
- **Expressions** : l'humeur de l'avatar suit la réponse de l'IA, et l'IA peut afficher elle-même une expression avec l'outil `avatar_expression`.

## Nouveautés de la version 2026.12.20

- **Marketplace 3D** (bouton 🛒 sur l'avatar, onglet « Modèles 3D », Ctrl+K) : modèles 100 % gratuits, chacun avec sa licence. Filtres CC0, usage commercial, personnages et animés. Sources intégrées :
  - **Open Source Avatars** : plus de 300 avatars VRM en CC0 ou CC-BY, sans compte, avec lèvres, clignement et regard.
  - **Sketchfab** : modèles téléchargeables sous Creative Commons, catégorie Personnages et créatures. La recherche marche sans compte ; le téléchargement en .glb demande un jeton API gratuit (sketchfab.com → Paramètres → Mot de passe et API). Les modèles réservés aux adultes sont écartés.
  - **Poly Pizza** : modèles low-poly CC0 et CC-BY (Quaternius, Kenney, Google Poly), avec une clé gratuite.
  - **Jetons** : testés, puis chiffrés avec ta session Windows dans `memory/model_market.json`, jamais renvoyés à l'interface ni montrés à l'IA.
  - **Crédits** : auteur, licence et page d'origine sont gardés avec chaque modèle et affichés dans « Mes modèles ».
- **Sites sans téléchargement direct** (VRoid Hub, Booth filtré sur les VRM gratuits, Quaternius, KayKit, Kenney, Poly Haven, Mixamo) : ouverts depuis le marketplace. L'app surveille alors Téléchargements, Bureau et Documents, puis propose le nouveau modèle dès qu'il arrive.
- **Lecteur de modèles** :
  - animations glTF jouées en boucle (l'animation de repos choisie automatiquement), avec le suivi de la tête par-dessus ;
  - mâchoire, ou hochements de tête, quand le modèle n'a pas de formes de bouche ;
  - cadrage automatique d'après la taille réelle du modèle (centimètres ou mètres, objets sans tête) ;
  - miniature tirée du fichier VRM et gardée en local.
- **Avatar** : il regarde la zone de saisie pendant que tu écris.

## Nouveautés de la version 2026.12.19

- **Mode IA 3D** (bouton visage dans la barre du haut, clic droit ou Ctrl+K pour personnaliser) : avatar en WebGL dessiné par l'app elle-même (aucune bibliothèque externe, fonctionne hors connexion). Il suit la souris (tête et yeux), cligne, respire, prend un air pensif quand l'IA réfléchit, sourit quand elle a fini, et bouge les lèvres syllabe par syllabe pendant la lecture vocale (formes de bouche par voyelle et consonne, calées sur les mots lus). Fenêtre déplaçable, 4 tailles, sous-titres, lecture automatique des réponses. Catalogue : 15 personnages prêts, 8 types, 20 teintes + couleur libre, 8 formes de visage, 7 formes et 14 couleurs d'yeux, sourcils, 7 nez, lèvres, 16 coiffures, 18 couleurs de cheveux, 5 barbes, 12 tenues à deux couleurs, 22 accessoires combinables, 8 expressions, réglages de suivi, de clignement et d'énergie, 10 fonds, couleurs de lumière, rendu dessin animé, personnages gardés, export et import en JSON.
- **Vrais modèles 3D** (Avatar 3D → « Modèles 3D (VRM) ») : lecteur VRM 0.x, VRM 1.0 et glTF/GLB écrit dans l'app (`static/vrm.js` : squelette, morphs, textures, matériaux MToon approchés, transparence). Le modèle se branche tout seul sur l'IA : visèmes A I U E O calés sur la voix, clignement, joie, tristesse et surprise, tête, cou et yeux qui suivent la souris, respiration, bras baissés si le modèle est en T-pose, cadrage visage, buste ou corps entier. Sources : catalogue Open Source Avatars intégré (300+ VRM gratuits, téléchargement en un clic par le serveur), fichier glissé-déposé (aussi sur la fenêtre de l'avatar), lien direct ou Ready Player Me (formes de bouche ARKit et Oculus demandées automatiquement), dossiers Téléchargements, Bureau et Documents. Liens vers VRoid Hub, VRoid Studio, Booth et Sketchfab. Les modèles sont gardés dans l'IndexedDB de la fenêtre de l'app. Ni la physique des cheveux (spring bones), ni les animations de corps entier ne sont encore gérées.
- **Studio voix** (Ctrl+K « Studio voix », Réglages → Interface) : choix de la voix avec un bouton ▶ par voix, vitesse, hauteur, volume, pause entre les phrases, voix anglaise automatique, prononciations personnalisées, ce qui est lu (code, liens, émojis, listes), 8 préréglages. « Fais dire ceci à l'IA » avec exemples. La vague s'anime pendant la lecture.
- **E-mail complet** (Assistants → E-mail) : connexion avec un mot de passe d'application, chiffré dans `memory/email.json`. L'IA ne voit jamais ce mot de passe. Préréglages Gmail, Outlook, Yahoo, iCloud, Orange, Free et Proton Bridge. Outils de l'IA : `inbox_overview`, `list_emails`, `read_email`, `send_email`, `reply_email`, `forward_email`, `draft_email`, `mark_email`, `move_email`, `delete_email` (corbeille) et `list_email_folders`. L'onglet affiche les derniers messages avec « Résumer » et « Répondre ».
- **Assistants** (barre latérale, sous Comptes) : 10 domaines, chacun avec son modèle (ou Automatique), ses consignes permanentes, ses actions en un clic et un compteur d'utilisation. L'IA reconnaît le domaine d'un message et applique son modèle et ses consignes.
- **Fermeture** : 20 s après la fermeture de la dernière fenêtre (délai prévu pour un rechargement de page), tout s'arrête comme avec le bouton ⏻ : programmes, VM, modèle, Ollama et Docker. Réglable : `app.stop_on_close`, `app.close_stop_ollama` et `app.close_stop_docker`.
- **Statistiques** : section « Cette session » (durée, réponses, tokens, vitesse, outils, modèles, tes messages) et records.
- **Arène** : chronomètre et tokens en direct, badges, barres de vitesse, couronne, copier ou agrandir, vote au clavier.

## Nouveautés de la version 2026.12.18

- **Activité déplaçable** : à gauche, à droite ou en fenêtre flottante (glisse l'en-tête), largeur réglable à la souris, lignes dépliables d'un clic, bouton « ↓ Nouveau » au lieu de te ramener en bas pendant que tu lis. Elle s'affiche aussi sur les petits écrans (avant : cachée sous 900 px de large, et limitée à 360 px).
- **Réflexion toujours visible** : le texte entre `<think>…</think>` (modèles abliterated, distillations R1) part dans l'Activité au lieu de la réponse. En mode Ultra, la réflexion est aussi affichée. Un modèle sans réflexion native est invité à écrire la sienne entre balises.
- **Molette** : la réflexion n'empêche plus la molette de faire défiler l'Activité, et l'onglet Machine virtuelle défile sur les petits écrans.
- **Spotify** : l'identifiant de l'appli et la connexion (chiffrée) sont aussi gardés dans `%USERPROFILE%\.noctysai`, ce qui leur permet de survivre à une réinstallation. Le renouvellement du jeton est protégé contre les doubles demandes et les coupures réseau. Si Spotify révoque l'accès, une fenêtre de reconnexion s'ouvre au premier clic (`localStorage.spAutoReconnect = "0"` pour désactiver).
- **Arène** : cartes de modèles (logo, taille, place en mémoire, score), sélecteur avec recherche, podium et dernier duel.
- **Statistiques** : menu de sections, courbes, carte des heures, anneaux de réussite, tableau des modèles avec logos.
- **Défis** : direct pendant la résolution, résultats détaillés, vérification d'Ollama avant de lancer, 10 min par essai. Si la réponse ne contient pas de bloc ```python, le dernier code testé avec run_python est vérifié.
- **Canvas** : « Modifier » demande la modification à l'IA et rouvre la nouvelle version ; « ★ Garder » / « Mes canvas ».
- **Mode hors connexion** (bouton avion, réglage `app.offline`) : outils internet coupés, modèles en ligne remplacés par le modèle local, logos uniquement depuis le cache.
- **Navigateur et VM** : guide automatique pour les demandes sur un site (recherche, browser-use ou navigateur de la VM avec le coffre de comptes). Le bureau de l'IA s'ouvre tout seul quand elle utilise un outil `vm_` ou `web_`.
- **Comptes** : raccourcis pour un premier compte (GitHub, Google, Groq, OpenRouter, Hugging Face, Discord).
- **Personnalisation** : taille du texte, largeur de la conversation, coins, côté de tes messages, police.

## Nouveautés de la version 2026.12.17

- **Clés API ultra simples.** Dans la fiche d'un fournisseur (onglet Modèles → API) :
  - **Coller et tester** : copie ta clé sur le site du fournisseur, reviens, clique (ou colle n'importe où dans l'onglet). La clé et le fournisseur sont reconnus, la clé est chiffrée, testée, et n'est jamais affichée.
  - **L'IA crée le compte et la clé** : choisis un compte du gestionnaire ou donne un e-mail et un mot de passe (vide = mot de passe fort généré). L'IA ouvre le site dans sa machine virtuelle, s'inscrit, crée la clé et l'enregistre avec `web_save_api_key` : elle ne voit ni le mot de passe ni la clé. Les CAPTCHA, codes e-mail/SMS et vérifications d'identité te sont toujours confiés.
- **Arène des modèles 2.0** : 2 à 4 modèles, mode aveugle, logos, vote avec classement Elo, **juge IA** (note chaque réponse sur 10 et explique son choix), historique des duels avec « Rejouer ».
- **Créer un outil depuis GitHub** (Extensions → Plugins) : colle l'adresse d'un dépôt, d'un dossier ou d'un fichier, ou cherche par mots-clés. L'IA lit le README et les fichiers, écrit l'outil, tu le relis, puis « Ajouter et tester » l'enregistre et le lance dans la sandbox. Un dépôt qui est déjà un plugin NoctysAI (manifest.json) est repris tel quel.
- **Bureau de l'IA à côté du chat** : bouton écran dans la barre du haut (ou Ctrl+K). La VM s'affiche en direct dans un panneau redimensionnable, avec démarrer/arrêter, navigateur, terminal, fichiers, VS Code, une barre d'adresse qui ouvre un site dans son navigateur, et le plein écran.
- **Logos des modèles** : plus de familles reconnues, couleur par famille quand l'image n'est pas encore en cache, logos dans les listes de modèles API.
- **Thèmes** : 4 nouveaux fonds (Lucioles, Anneau 3D, Dunes, Cristaux) et 5 thèmes assortis.

## Nouveautés de la version 2026.12.16

**L'IA communique mieux avec ses outils**
- Elle comprend tous les formats d'appel des modèles locaux : format maison, format Qwen/Hermes `{"name","arguments"}`, format OpenAI `{"function":…}`. Elle tolère aussi le JSON entouré de ```, les guillemets simples, les True/False de Python, les virgules en trop et les arguments donnés à plat.
- Jusqu'à **4 outils indépendants dans une même réponse**, exécutés dans l'ordre, avec tous les résultats renvoyés d'un coup.
- Chaque résultat est encadré : `[RÉSULTAT] outil(…) → OK|ÉCHEC en X s`. Sur un échec, elle reçoit une consigne claire pour rebondir.
- Les résultats trop longs gardent le **début et la fin**, là où se trouvent souvent l'erreur ou le total.
- Un nom d'argument inventé (q → query, file → path, expr → expression…) est corrigé tout seul.

**« Fais … sur la VM »**
- La demande est détectée (« sur la vm », « dans ta machine virtuelle »…). L'IA reçoit l'état de la VM en direct et une méthode pas à pas : shell pour les commandes, apps visibles quand il faut voir, `vm_look` pour vérifier, une preuve à la fin.
- Les outils `vm_` démarrent la VM tout seuls au lieu de renvoyer une erreur. Nouvel outil `vm_status`.
- Un bouton **Regarder en direct** apparaît dans la conversation.

**Sélection des modèles parfaite**
- Nouveau `/models/smart` : chaque modèle installé est jugé selon la mémoire libre en ce moment (carte graphique et RAM). La mémoire du modèle déjà chargé compte comme libre. Les modèles hors catalogue sont reconnus d'après leur nom et leur taille (code, raisonnement, images, mixture of experts).
- Le **choix automatique** à chaque message utilise cette mesure en direct.
- **Menu du modèle** dans la barre de saisie :
  - logos, et un badge par modèle : sur la carte, en partie en RAM ou trop gros maintenant ;
  - étiquettes Non censuré, Images et ★ meilleur pour… ;
  - le meilleur modèle par usage en un clic, et la mémoire libre affichée ;
  - recherche, flèches du clavier ;
  - une suggestion « À installer » si un modèle fait nettement mieux et tient sur ta carte ;
  - les modèles API, et l'interrupteur « Choisir tout seul ».

**Modèles API : tri « non censuré »**
- Chaque modèle est étiqueté : **Non censuré** (abliterated, Dolphin, Venice…), **Peu filtré** (Hermes, Grok…) ou standard.
- Tri : non censurés d'abord, gratuits d'abord, plus grand contexte, nom, fournisseur. Filtres « Non censurés seulement » et « Gratuits seulement ».
- La taille du contexte s'affiche quand le fournisseur la donne.
- Nouvelle vue **Tous les modèles de tes fournisseurs connectés**, triable, avec un compteur.

**Statistiques complètes** (Labo → Statistiques)
- Temps de réponse médian.
- Outils les plus utilisés, avec leur taux de réussite et leur durée.
- Satisfaction 👍/👎.
- Apprentissage : leçons, niveau aux défis.
- Part local / en ligne, et vitesse et durée par modèle.
- **Export CSV** pour Excel.

## Nouveautés de la version 2026.12.15

**Barre de saisie repensée** : une seule ligne, en trois zones, avec des boutons de même hauteur, sans bordure ni halo.
- **Gauche** : un bouton **+** qui ouvre un menu : joindre des fichiers, modèles de messages, commandes `/`, palette Ctrl+K.
- **Milieu** : le mode (Rapide/Auto/Ultra) dans une piste compacte, le modèle, Réflexion et Plan.
- **Droite** : la jauge de mémoire, la dictée, la conversation vocale et le bouton d'envoi.
- La couleur n'apparaît que sur ce qui est activé.
- Quand la place manque, les libellés se replient en icônes, au lieu de passer sur deux lignes.
- L'aide clavier sous la barre n'apparaît plus que quand tu écris.

## Nouveautés de la version 2026.12.14

**Thèmes**
- **✨ Créer avec l'IA** (galerie des thèmes) : décris une ambiance, par exemple « forêt la nuit, apaisant, vert et or ». Le modèle conçoit le thème complet : couleurs, fond animé, matière. Un garde-fou corrige les contrastes illisibles, et le thème arrive dans « Mes thèmes », modifiable.
- **Fond d'écran perso** : image ou **vidéo** en boucle, gardée en pleine qualité dans le navigateur (plus de limite de taille), avec flou et assombrissement.
- **Adapter les couleurs au fond** : un thème complet calculé à partir des couleurs dominantes de ton image. Le bouton **🖼 Depuis une image** fait les deux d'un coup.
- 3 nouveaux thèmes clairs animés : Aquarelle, Matin de neige, Plage.

**IA**
- **Plan en direct** (outil `update_plan`) : pour une tâche en plusieurs étapes, l'IA affiche son plan dans la conversation et coche chaque étape, avec une barre de progression.
- **Entraînement automatique** (Réglages → Intelligence de l'IA, désactivé par défaut) : après 30 minutes sans message, elle passe jusqu'à 6 défis ratés ou nouveaux, une fois par jour, et apprend de ses erreurs. Elle s'arrête dès que tu lui écris.

**Chat**
- **Jauge de mémoire de travail** : un anneau dans la barre de saisie indique la part du contexte du modèle utilisée. Il devient orange puis rouge quand elle se remplit.
- **Conversation vocale mains libres** (bouton « Vocal ») : tu parles, ta phrase part toute seule, la réponse est lue, puis elle t'écoute à nouveau. Échap arrête.

## Nouveautés de la version 2026.12.13

**L'IA apprend vraiment**
- **Leçons apprises** : quand tu la corriges (« non, c'est faux… »), elle en tire une règle courte et générale. Elle fait pareil quand tu notes une réponse 👎, avec ou sans commentaire, ou quand elle rate un défi.
- Les leçons utiles au message en cours sont ajoutées à ses instructions à chaque réponse. Elles survivent aux redémarrages, sans réentraîner le modèle.
- Elle peut aussi en retenir elle-même (outil `learn_lesson`).
- Onglet Mémoire → Leçons apprises : ajouter, modifier, désactiver, supprimer. Une leçon répétée est renforcée au lieu d'être recopiée.
- 👍 / 👎 sous chaque réponse.

**Défis** (Labo → Défis) : 30 exercices dont la réponse est vérifiée automatiquement.
- Code Python testé par des tests cachés dans la sandbox.
- Maths exactes, logique et pièges, dates, conversions, contraintes d'écriture comptées (12 mots exactement, haïku, lipogramme…).
- Après un échec, elle tire une leçon puis retente : on voit la progression d'un essai à l'autre.
- Niveau et XP (Apprentie → Légende), taux de réussite récent, historique des 40 derniers essais.
- Tu peux écrire tes propres défis : réponse attendue, ou tests Python.
- Tu peux aussi lui dire « entraîne-toi » : elle lance les défis elle-même.

**Projets (espaces de travail)** : des puces au-dessus des conversations.
- Chaque projet a ses consignes pour l'IA, envoyées à chaque message, et son dossier `workspace/projets/<nom>/`.
- Une nouvelle conversation naît dans le projet actif.
- ▣ sur une conversation la range dans un projet.

**Chat** : 2 ou 3 **propositions de suite** cliquables sous chaque réponse (réglable dans Réglages → Intelligence de l'IA).

## Nouveautés de la version 2026.12.12

**Une IA plus intelligente et plus fiable**
- 7 nouveaux outils exacts, que l'IA utilise au lieu de deviner :
  - `calculate` : calcul exact, avec les pourcentages façon calculatrice (« 1299 − 15 % ») ;
  - `convert_units` : unités, y compris Go/Gio et °C/°F ;
  - `currency` : taux de change du jour (BCE) ;
  - `weather` : météo et prévisions (Open-Meteo) ;
  - `world_time` et `date_calc` : heure dans le monde, jours entre deux dates, jours ouvrés ;
  - `wikipedia` : résumé d'un article avec son lien.
- Elle ne tourne plus en boucle : un appel identique répété est bloqué. Elle est prévenue quand il lui reste peu d'étapes et, à la limite, elle rédige quand même la meilleure réponse avec ce qu'elle a trouvé, plus ce qui reste à faire.
- Quand elle se trompe d'outil ou d'arguments, elle reçoit la bonne signature pour se corriger seule.
- **Réglages → Intelligence de l'IA** :
  - personnalité (concise, détaillée, pédagogue, experte, créative, amicale, directe) ;
  - langue des réponses et émojis ;
  - « Demander avant d'agir » : confirmation avant de supprimer, envoyer, publier ou payer ;
  - « Se souvenir de moi » et « Citer ses sources » ;
  - persévérance (nombre d'étapes ×0,5 à ×3) ;
  - réglages fins top-p, top-k, min-p, pénalité de répétition et graine. Vides = valeurs conseillées du modèle.

**Canvas** : le code HTML/SVG d'une réponse s'exécute en direct (bouton « ▶ Aperçu »).
- Le code reste modifiable et l'aperçu suit ce que tu tapes.
- Tailles bureau, tablette ou mobile, avec une console des erreurs.
- Recharger, ouvrir dans une fenêtre, télécharger en .html ou passer en plein écran.
- L'aperçu tourne isolé, sans accès à l'app ni à tes fichiers. Labo → Canvas ouvre un bac à sable vide.

**Arène des modèles** (Labo) : la même question à deux modèles, côte à côte.
- Un mode à l'aveugle cache les noms jusqu'au vote.
- La vitesse réelle s'affiche : premier mot, temps total, tokens par seconde.
- Tes votes construisent un classement Elo.
- Deux modèles locaux passent l'un après l'autre, car il n'y a qu'une carte graphique. Avec un modèle par API, les deux répondent en même temps.

**Messages**
- Modifier un message déjà envoyé : la conversation repart de là. Copier en un clic.
- Lecture à voix haute avec les voix françaises de Windows. Choix de la voix et de la vitesse, et lecture automatique possible.
- Heure sous chaque message, et un bouton « tout en bas ».
- La recherche de la barre latérale fouille aussi le **texte** de toutes les conversations et surligne le passage trouvé.

**Statistiques** (Labo) : réponses par jour, heures d'activité, modèles préférés et leur vitesse, jours d'affilée. Tout est calculé sur ton PC.

**Réglages → Interface**
- Envoi avec Entrée ou Ctrl+Entrée.
- Sons doux, halo qui suit la souris.
- Apparition des messages et densité.
- Thème de jour et thème de nuit automatiques.
- Mode zen (Ctrl+Maj+Z).
- Une fenêtre « Nouveautés » s'ouvre à chaque nouvelle version.

**Thèmes**
- 6 nouveaux fonds : Lampe à lave, Neige, Circuit, Orbites 3D, Feux d'artifice, Vortex.
- 12 **palettes célèbres** : Dracula, Nord, Catppuccin Mocha et Latte, Tokyo Night, Gruvbox, Solarized sombre et clair, One Dark, Rosé Pine, Everforest, GitHub clair.
- 5 ambiances : Nuit de Noël, Système solaire, Trou noir, Nouvel an, Circuit imprimé.
- Un bouton **✦ Surprends-moi** applique un thème au hasard.

## Nouveautés de la version 2026.12.11

**Modèles par API (onglet Modèles → Par API)**
- 21 fournisseurs prêts : **Z.ai (GLM)** avec ses modèles Flash gratuits, le **GLM Coding Plan**, OpenRouter, Groq, Google Gemini,
  Mistral, Cerebras, NVIDIA NIM, GitHub Models, OpenCode Zen, Hugging Face, SambaNova, DeepSeek, OpenAI, Anthropic, xAI, Together,
  Moonshot (Kimi), Qwen, Perplexity et LM Studio, plus n'importe quelle API compatible OpenAI.
- Pour chacun : 3 étapes simples, un bouton « Créer un compte » et un bouton « Page des clés ». Tu crées le compte toi-même,
  tu colles la clé : elle est testée tout de suite, chiffrée sur ton PC (DPAPI) et jamais montrée à l'IA.
- La liste des modèles du fournisseur s'affiche (les gratuits d'abord) ; « Utiliser » le met dans le sélecteur du chat,
  « Pour le code » en fait le modèle de code. Tes modèles locaux restent là pour le privé.

**Navigateur IA (browser-use)**
- Nouvel outil `browser_agent` : l'IA mène seule une tâche sur de vrais sites (filtres, plusieurs pages, recherche interne d'un site,
  comparaison de fiches) avec ton modèle local ou un modèle par API. Basé sur browser-use 1.0.8 (installé par l'installateur,
  ou en un clic dans Extensions → Navigateur IA).
- Une fenêtre en direct montre l'adresse, la capture de la page, le but de chaque étape et un bouton **Arrêter**. L'onglet
  Extensions → Navigateur IA permet aussi de lancer une tâche soi-même et garde le dernier résultat avec ses liens.
- Il s'arrête de lui-même devant une connexion, un CAPTCHA, une vérification ou un paiement et te passe la main.

**Une IA qui répond beaucoup mieux**
- Nouvelles règles de qualité : comprendre le vrai besoin, la réponse d'abord, rien d'inventé, calculs et code vérifiés, la bonne longueur,
  une relecture avant d'envoyer.
- **Relecture automatique** (Réglages → Relecture avant envoi) : pour les demandes complexes, l'IA relit sa réponse (exactitude, clarté,
  oublis) et la remplace sur place si elle l'a améliorée. « Toujours » ou « Jamais » au choix.
- Réflexion rapide / basique / longue plus guidée : la longue compare au moins deux approches et cherche les contre-exemples.

**Skills poussés plus loin**
- 20 nouveaux skills détaillés (47 au total) : navigateur IA, comparateur de prix du jour, intégration d'API, application web,
  JavaScript/TypeScript, prompts, analyse de documents, Excel, sécurité du PC, Linux, SEO, réseaux sociaux, négociation,
  explications simples, maths vérifiées, jeux et mods, automatisation Windows, IA locale, audit de site, projets longs.
- Le skill adapté est **chargé d'office** quand ta demande lui correspond clairement (sans coût ni ralentissement).
- Bouton « Installer tous les skills intégrés » dans Extensions → Skills.

**Thèmes**
- 8 nouveaux fonds : Cubes 3D, Sphère 3D, Relief 3D, Hélice 3D (ADN), Pluie numérique, Courants, Bokeh, Étoiles calmes.
- Une famille **Noirs** : Noir total (OLED), Nuances de noir, Noir mat, Noir et blanc, Noir étoilé, Fumée.
- 7 nouveaux modèles complets assortis aux fonds 3D, et des filtres « Noirs » et « 3D » dans la galerie.

## Nouveautés de la version 2026.12.10

**WSL (« Wsl/CommandTimedOut »).** L'installateur détecte maintenant WSL bloqué et lance la réparation tout
seul (une autorisation Windows). La réparation exige que WSL réponde **vite** (Docker abandonne au bout de
quelques secondes) et, en dernier recours, réinstalle le paquet WSL sans toucher aux distributions (celle de
Docker comprise), avant la réinitialisation réseau. Sur les PC à 16 Go de RAM, Docker/WSL est limité à 4 Go
(sinon il pouvait en prendre 8 et faire planter le modèle).

**Le modèle qui plante.** Nouvel essai « petits lots de calcul » (beaucoup moins de mémoire sur la carte, même
qualité) ; la partie « sur le processeur » n'est plus tentée quand la RAM est pleine (ça plantait pareil). Si rien
ne marche, une **carte d'aide** s'affiche dans la conversation : RAM et carte graphique réelles, ce qui les
occupe (Docker, navigateur, Spotify…), la cause lue dans le journal d'Ollama, et les solutions en un clic :
installer un modèle de secours, libérer la RAM de Docker, mettre à jour Ollama, voir le diagnostic complet
(`logs/diagnostic_modele.txt`).

**Emplacement des données.** Sur le même disque, le déplacement est un simple renommage (aucune place
nécessaire). S'il manque de la place pour tout, ce qui tient est déplacé (les données) et le reste ne bouge pas,
au lieu de tout annuler.

## Nouveautés de la version 2026.12.9

**Réflexion en étapes numérotées.** La réflexion de l'IA s'affiche comme une liste 1, 2, 3… (dans la
conversation et dans le panneau Activité), avec l'étape en cours qui s'écrit en direct. Les outils utilisés
(recherche web, relevé de prix, fichier écrit, code lancé) s'intercalent comme des étapes, pour suivre tout le
cheminement. L'IA est invitée à réfléchir ainsi : ce que tu veux vraiment, ce qu'elle sait ou ce qui manque, les
pistes, les pièges, le plan de sa réponse. Si un modèle écrit sa réflexion d'un bloc, elle est découpée toute
seule en étapes.

## Nouveautés de la version 2026.12.8

**WSL bloqué (« DockerDesktop/Wsl/CommandTimedOut »).** Nouveau `reparer_wsl.bat` (aussi : Réparer Docker →
« Réparer WSL », et l'option 4 de `reparer_docker.bat`). Avec une seule autorisation Windows, il ferme Docker
Desktop, arrête WSL de force, relance WSLService, LxssManager, vmcompute et hns, réactive les fonctionnalités
Windows et l'hyperviseur si besoin, met WSL à jour, puis réinitialise le réseau (winsock) si WSL reste bloqué.
Chaque commande est limitée dans le temps. Au démarrage, NoctysAI prévient tout de suite si WSL est bloqué.

**Le modèle qui plante (« EOF »).**
- Ollama est réglé pour ne plus déborder de la carte graphique : 1 Go réservé à Windows (`OLLAMA_GPU_OVERHEAD`),
  une seule réponse à la fois (`OLLAMA_NUM_PARALLEL=1`), mémoire de travail compressée (q8_0).
- En cas de plantage : moins d'essais mais mieux choisis, puis une partie du modèle sur le processeur, puis Ollama
  relancé une fois avec ces réglages sûrs, puis un **modèle plus léger installé prend le relais** pour la réponse
  (pendant 20 min, ou jusqu'à ce que tu choisisses un modèle).
- Le message d'erreur donne la **vraie cause**, lue dans le journal d'Ollama (mémoire pleine, Ollama trop ancien
  pour ce modèle, fichier abîmé, pilote NVIDIA…).

**Raisonnement lisible en entier.** Dans la conversation : « Tout afficher » montre toute la réflexion ; dans le
panneau Activité : « Tout voir ». Le défilement automatique s'arrête quand tu remontes pour lire. L'IA réfléchit
en français quand la réflexion est affichée.

## Nouveautés de la version 2026.12.7

**Nouveau nom : NoctysAI.** Icône du bureau, fenêtre, installateur et lecteur Spotify (« NoctysAI » dans tes
appareils). Les anciens raccourcis « Agent IA » sont remplacés tout seuls au premier lancement.

**Réflexion et Plan, dans la barre de saisie.** Le bouton **Réflexion** fait réfléchir l'IA avant de répondre ; sa
flèche choisit **rapide**, **basique** ou **longue**. Ce qu'elle pense s'affiche en direct au-dessus de la réponse
(repliable), avec les **sites consultés** (logo, en cours de lecture / lu). Rien de plus n'est calculé : c'est
l'affichage de ce que le modèle produit déjà. Le bouton **Plan** lui fait d'abord proposer un plan, sans rien
exécuter ; sous ce plan, « Lancer ce plan » ou « Modifier le plan ».

**Mes consignes.** Réglages → Réponses : ton prompt système personnel, ajouté à celui de base (« mets plus
d'émojis », « sois plus clair », « tutoie-moi »…), avec des idées en un clic.

**Prix du jour.** Nouvel outil `price_check` : le prix est lu sur la page du marchand à l'instant (LDLC,
Materiel.net, Amazon, Fnac…), avec lien, stock et heure de lecture ; les pages qui bloquent sont signalées pour
être ouvertes dans le navigateur de la VM. L'IA n'a plus le droit de donner un prix tiré de sa mémoire ou d'un
extrait de recherche.

**Modèles.** Tri « Meilleur pour » : code, discussion, raisonnement, images, vitesse (notes par usage, ajustées à
ta machine). « Choisir pour moi » donne le meilleur modèle pour un usage, avec la raison. Réglage « Choisir le
modèle tout seul » : à chaque demande, le meilleur de tes modèles installés pour ce type de demande.

**Moins de plantages du modèle.** « EOF » : l'IA réessaie avec une mémoire de travail plus petite, puis en laissant
une partie du modèle au processeur (plus lent, mais ça répond) — le réglage qui marche est retenu. « Prompt is
longer than the context length » : les plus vieux messages sont raccourcis/retirés automatiquement, et la mémoire
de travail ne descend plus jamais sous ce que le prompt demande. L'IA connaît aussi sa vraie installation (Windows,
Ollama, config.yaml) : fini les chemins inventés comme « /etc/agent/model_config.json ».

**Sous chaque réponse :** début de la réponse, tout en bas, copier, télécharger (.md), télécharger le code,
continuer, régénérer. Chaque bloc de code a aussi « Télécharger » et « Copier ».

**Thèmes.** Nouvelle galerie : recherche, filtres (mes thèmes, modèles complets, sombres, clairs, animés), aperçus
réalistes, coche sur le thème actif, « Personnaliser » au survol. Plus d'effet 3D sur « Programmes ouverts ».

**Installation et Docker.** « Fichier utilisé par un autre processus » (WinError 32) : l'installation arrête
d'abord l'ancien serveur resté ouvert et réessaie. « DockerDesktop/Wsl/CommandTimedOut » : le diagnostic repère
WSL bloqué, et « Réparer » arrête ses processus, relance ses services (autorisation Windows) puis le met à jour.

## Nouveautés de la version 2026.12.6

**L'app répond enfin partout.** La cause des pages vides (« Failed to fetch », Système, Contrôle, Skills, Modèles) :
des appels à Docker sans limite de temps (un Docker Desktop bloqué gelait les fils du serveur un par un) et des
logos téléchargés pendant les requêtes de la page. Corrigé à la racine :
- chaque appel à Docker est borné dans le temps, les logos ne font plus jamais attendre (téléchargés en fond,
  avec un disjoncteur hors ligne), le marketplace interroge toutes ses sources en parallèle avec une limite de 14 s ;
- 100+ pages du serveur tournent hors de la boucle principale, avec une réserve de 64 fils ;
- un **superviseur** (`outils/superviseur.py`) relance le serveur s'il plante ou s'il se redémarre lui-même
  (auto-modification) — l'ancien redémarrage ne marchait pas sous Windows ;
- si le serveur ne répond plus, un bandeau « reconnexion automatique » s'affiche, les lectures sont réessayées
  et la page se recharge toute seule au retour ; les plantages « durs » sont notés dans `logs/plantage.log`.

**Modèles.** Le catalogue s'affiche toujours (même sans Ollama ni internet), et la recherche montre d'abord les
modèles du catalogue qui correspondent, puis les résultats Hugging Face.

**Bibliothèque des langages.** 40 langages pour la sandbox (C, C++, Java, Go, Rust, JavaScript, TypeScript, PHP,
Ruby, Lua, R, Haskell, OCaml, Elixir, C#, Kotlin, Zig, Julia, COBOL, Fortran, assembleur…). Choix dans
l'installateur (nouvel écran « Langages ») puis à tout moment dans **Extensions → Langages** (installation et
vérification des versions). L'IA les utilise avec `run_code(language, code)`. Un langage indisponible n'empêche
jamais la sandbox de se construire.

**Spotify.** Le lecteur intégré (« Ce PC ») apparaît en tête de l'onglet Appareils avec son état (prêt, Premium,
reconnexion, module de lecture protégée Widevine…) et un bouton Réessayer : plus besoin de l'application Spotify.
Les paroles sont cherchées de plusieurs façons (titre nettoyé de « Remastered », « feat. »…), avec un message clair
quand il n'y en a pas, même en mode compact.

**Personnalisation.** 14 **modèles complets** (Minuit studio, Néon Tokyo, Forêt boréale, Papier crème, Terminal,
Coucher de soleil, Glacier, Galaxie profonde, Café, Océan, Coulée de lave, Sakura, Hyperespace, Brutaliste) :
couleurs, fond animé, matière, police, bulles et texture en un clic, puis tout reste réglable.

**Machine virtuelle.** Au premier « Démarrer », le bureau virtuel se construit tout seul (journal en direct) puis
démarre ; l'écran ne s'affiche qu'une fois prêt, et la capture d'écran de l'IA marche sous Windows.

## Nouveautés de la version 2026.12.5

**Corrigé**
- **Mode « app »** : l'IA s'ouvre maintenant dans une vraie fenêtre à part (Edge, Chrome ou Brave trouvés par le
  registre de Windows, profil séparé, sans l'écran d'accueil du navigateur). Dans un onglet, le bouton
  « Installer l'app » de la barre du haut l'installe comme une application avec sa propre icône.
- **« Erreur Ollama : EOF »** (le moteur du modèle s'arrête, presque toujours par manque de mémoire) : l'IA
  recommence toute seule avec moins de mémoire de travail (32K → 16K → 8K → 4K tokens), garde la taille qui
  marche, et l'onglet Modèles l'affiche avec un bouton « Remettre par défaut ».

**Discord retiré** : Kallen ne fait plus partie de l'IA. La mise à jour retire son dossier et garde son `.env`
dans `_mises_a_jour\kallen.env.sauvegarde` (sa base dans `%LOCALAPPDATA%\KallenBot` n'est pas touchée).

**Marketplace ultra complet** (Extensions → Marketplace), avec les logos :
- **67 intégrations** : Gmail, Google Agenda, Drive, Docs, Sheets, Slides, Tasks, Forms, Microsoft 365 (Outlook,
  OneDrive, Teams), Slack, GitHub, GitLab, Vercel, Netlify, Cloudflare, Supabase, Neon, PostgreSQL, SQLite,
  MongoDB, Sentry, Linear, Jira et Confluence, Context7, DeepWiki, Microsoft Learn, AWS, Azure, Hugging Face,
  Stripe, PayPal, Square, Shopify, Notion, Asana, monday.com, Todoist, Airtable, Obsidian, HubSpot, Zapier,
  Figma, Canva, Webflow, Wix, Brave Search, Tavily, Exa, Firecrawl, Apify, YouTube, Google Maps, ElevenLabs,
  Home Assistant, Playwright… Les services officiels se connectent par ton navigateur (bouton « Se connecter »),
  sans clé à copier ; les autres demandent leur clé dans la fiche (jamais montrée à l'IA).
- **APIs publiques** : la liste github.com/public-apis (environ 1 400 APIs gratuites) : recherche, documentation,
  et « Ajouter » crée un connecteur pré-rempli. L'IA la consulte aussi (`market_search(kind="api")`).
- **27 skills intégrés** (déboguer du Python, revue de code, pytest, FastAPI, PowerShell, Docker, SQL, Git,
  pandas, graphiques, e-mails pros, CV, recherche approfondie, veille, dépannage Windows…), plus le dépôt
  d'Anthropic et des collections GitHub (Superpowers…).
- **25 plugins** prêts à l'emploi sans clé (météo, qualité de l'air, soleil, séismes, livres, PyPI, npm, NASA…).
- **Modèles Hugging Face** (onglet Modèles) : recherche de milliers de modèles GGUF, taille de chaque
  quantification, où il tiendra (carte graphique / RAM) et téléchargement par Ollama en un clic.

**Logos partout** : modèles (Qwen, Gemma, OpenAI, Llama, Mistral, DeepSeek, Phi…), intégrations, connecteurs,
serveurs MCP, skills, plugins, barre du haut. Ils se téléchargent une fois puis restent en cache sur ton PC
(dossier memory\logos) ; hors ligne, une initiale colorée les remplace.

**Personnalisation** (ancien « Code et thèmes ») : un studio en direct pour tout régler : 16 couleurs, palette
générée depuis une seule couleur ou au hasard, fond animé (intensité, vitesse, texture), **image de fond perso**
(assombrie, floutée), arrondis, verre, flou, ombres, lueur, police, taille, interligne, densité, largeur du chat
et du menu, style des bulles, **effet 3D** des cartes. Aperçu en direct, enregistrer, exporter, importer.
6 nouveaux thèmes (Vampire, Holographique, Lave, Nuit polaire, Sable doré, Menthe givrée).

**3D** : cartes qui s'inclinent vers la souris avec un reflet doux, pages qui arrivent en profondeur, logos du
marketplace en orbite. Réglable (ou coupé) dans Personnalisation.

**L'IA s'auto-modifie en sécurité** : `edit_own_code` remplace un passage précis ; tout code est vérifié avant
d'être écrit (Python, JavaScript, JSON, YAML) ; au redémarrage, le nouveau serveur est d'abord chargé à part et,
s'il plante, ses modifications sont annulées toutes seules. Onglet Personnalisation → « Code de l'IA » :
historique, différences avant/après, « Revenir à avant », « Appliquer (redémarrage sûr) ». Interrupteur
« Auto-modification du code » dans le Centre de contrôle.

**Docker** : diagnostic plus complet (service, machine Linux de Docker, contexte, place libre) et **« Réinstaller
Docker de zéro »** (désinstalle, efface sa machine Linux et ses réglages, réinstalle, reconstruit les images) ou
**« Désinstaller »**, dans la fenêtre Réparer et dans `reparer_docker.bat` (choix 2 et 3).

**Spotify sans l'application** : ton lecteur ♫ (inchangé) joue la musique lui-même grâce au lecteur web
officiel intégré à l'interface : l'application Spotify du PC n'est jamais lancée (ni par toi, ni par l'IA), donc
Spicetify reste fermé et ne consomme rien. Spotify Premium requis ; reconnecte Spotify une fois pour l'activer.

**Tâches longues** : plan d'étapes visible en direct avec barre d'avancement, **consignes envoyées pendant
qu'elle travaille**, vérification finale avant de conclure, bilan automatique si elle n'avance plus, alerte
après trois erreurs de suite.

**Apprentissage** : axes à privilégier, journal de ce qu'elle a appris (sujets, résumés), révisions espacées
des anciens sujets, et les méthodes apprises deviennent des skills.

**Barre du haut** : modèle utilisé avec son logo, mémoire graphique et RAM en direct, tâches en cours,
« Installer l'app ». **API locale** : applications compatibles avec leur logo et leur réglage.

## Nouveautés de la version 2026.12

**Installation et mises à jour**
- **Installateur configurable** : détection des composants (carte graphique, VRAM, RAM, disque), choix du
  modèle parmi plusieurs (non censurés ou officiels, classés pour ta machine), choix du dossier de données,
  mode **navigateur** ou **application**, et des options (Docker, serveurs MCP, Chromium). `install.bat /express`
  prend les choix recommandés sans poser de question.
- **Mise à jour sans tout retélécharger** : `mettre_a_jour.bat` (ou Réglages → Mises à jour, depuis un .zip
  ou GitHub). Sauvegarde automatique avant (3 gardées, retour arrière en un clic), tes données et ton `.env`
  ne sont jamais touchés, et seul ce qui a changé est réinstallé (bibliothèques, Chromium, images Docker).
- **Choisir où tout est stocké** (Réglages → Stockage) : modèles, conversations, mémoire, tâches, skills...
  Le déplacement copie, vérifie, puis bascule ; l'ancien dossier n'est supprimé que si tu le demandes.

**Réparation de Docker** — l'erreur « failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine »
veut dire que Docker Desktop n'est pas démarré (ou que WSL est cassé). Bouton **Réparer** (onglet Machine
virtuelle, palette de commandes, ou `reparer_docker.bat`) : diagnostic complet (installation, virtualisation,
WSL, moteur, images), puis démarrage ou relance de Docker Desktop, mise à jour de WSL et construction des
images, avec le détail en direct. L'IA a les mêmes outils (`docker_diagnose`, `docker_repair`).

**Marketplace** (Extensions → Marketplace)
- **Serveurs MCP** : le registre officiel (des milliers de serveurs) + une sélection vérifiée (Fetch, Git,
  Mémoire, Playwright, Context7, GitHub, Notion, Brave Search...). Installation en un clic : `npx`, `uvx`
  (installé tout seul), Docker ou serveurs distants via `mcp-remote`. Les clés d'API se saisissent dans la
  fiche : l'IA ne les voit jamais.
- **Skills** : le dépôt officiel d'Anthropic (PDF, Word, Excel, PowerPoint, design, MCP builder...) avec
  leurs fichiers annexes, et les collections GitHub.
- **Plugins** : 15 plugins prêts à l'emploi sans clé (météo, devises, cryptos, Wikipédia, arXiv, RSS,
  Hacker News, stats GitHub, jours fériés, pays, heure mondiale, unités, mots de passe, dates, statistiques
  de texte), plus les dépôts GitHub marqués `agent-ia-plugin`.
- L'IA cherche et installe elle-même (`market_search`, `market_install`) quand une capacité lui manque.

**Comptes** : bilan de sécurité (mots de passe faibles ou réutilisés, sans 2FA, sans site, inutilisés) avec
un score, **import CSV** depuis Chrome, Edge, Firefox, Bitwarden, 1Password ou Proton Pass, **changement de
mot de passe par l'IA** (elle en génère un nouveau, le tape sur le site sans le voir, puis confirme ; l'ancien
reste dans l'historique), archivage. Les secrets ne sortent que vers la page de l'interface.

**Tâches** : composeur avec modèles d'objectifs, lancement **maintenant, plus tard ou régulièrement**,
filtres, journal en direct de chaque tâche, relancer, modifier, supprimer, effacer les terminées ; routines
avec « Lancer maintenant ».

**Interface**
- Thèmes **100 % personnalisables** : tous les anciens thèmes plus de nouveaux thèmes premium, éditeur
  complet (couleurs, fond animé, flou, arrondis, police...), import de thèmes VS Code, et l'IA peut en créer
  ou en installer depuis GitHub (`theme_create`, `theme_install_github`, `theme_apply`).
- **Barre de chat** repensée : sélecteur de mode animé, commandes `/` (corrige, recherche, tâche, thème, outil,
  sécurité, marketplace, nouveau...), pièces jointes et dictée.
- **Barre latérale** en sections repliables, pastilles en direct (tâches en cours, alertes
  de sécurité), conversations **épinglées** et **renommables** (double-clic).
- La **molette** fait défiler toutes les pages.
- **Spotify sans l'application** : un lecteur intégré à la page (Web Playback SDK, le plus léger possible),
  qui ne touche pas à Spicetify. Il faut un compte Premium et reconnecter Spotify une fois pour l'activer.
- Espace **Modèles** : carte de ta mémoire (VRAM/RAM), recommandation pour ta machine, filtre
  non censuré / officiel, alertes.
