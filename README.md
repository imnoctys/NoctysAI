# NoctysAI 2.0 — ton IA 100 % locale, sans filtre, avec outils

**[English version](README.en.md)** · [Guide complet](GUIDE.md) · [Toutes les nouveautés](NOUVEAUTES.md) · Licence MIT

NoctysAI est une application Windows qui fait tourner une IA **entièrement sur ton PC**, avec [Ollama](https://ollama.com). Elle discute, code, cherche sur le web, se souvient, voit les images, parle, agit sur ton PC et peut vivre sur ton bureau sous la forme d'un personnage 3D. Rien ne sort de ta machine, sauf ce que tu demandes : une recherche web, une voix ou un modèle en ligne.

![Une demande dans NoctysAI : le script est écrit, essayé, et chaque étape s'affiche à droite](docs/conversation.webp)

> **Créé avec Claude, prompté par imnoctys (Discord : imnoctys).** NoctysAI a été entièrement écrit par Claude, l'IA d'Anthropic, à partir des demandes d'imnoctys, qui a imaginé le projet, décidé de chaque fonction et testé l'application. Projet indépendant, non affilié à Anthropic. Voir [legal/CREDITS.md](legal/CREDITS.md).

## Installer

1. Télécharge **Setup-NoctysAI-….exe** dans les [Releases](https://github.com/imnoctys/NoctysAI/releases/latest).
2. Double-clique dessus. Windows peut afficher « Windows a protégé votre ordinateur » (le fichier n'est pas signé) : **Informations complémentaires → Exécuter quand même**.
3. Coche les deux cases et clique sur **Installer**. Le modèle conseillé pour ta carte graphique est déjà choisi ; modèle, dossier et options se changent en un clic.

NoctysAI est déjà là ? Le même Setup la met à jour (ou la répare) en gardant tout. Avec le zip : extrais-le, puis double-clique sur **NoctysAI.exe**, qui ouvre la même installation. Les mises à jour suivantes arrivent toutes seules depuis ce dépôt, avec leur empreinte SHA-256 vérifiée.

Il faut Windows 10 ou 11 et 16 Go de RAM. Une carte NVIDIA de 8 Go ou plus est conseillée (16 Go idéal) ; sans carte graphique, un petit modèle tourne sur le processeur, plus lentement.

## Ce qu'elle sait faire

- **Agir, pas seulement répondre** : 185 outils. Elle écrit et essaie du code dans une sandbox, crée et modifie des fichiers (chaque changement s'annule d'un clic), cherche sur le web avec ses sources, lit tes documents, crée des images, programme des rappels et travaille en arrière-plan.
- **Ton PC à la voix ou au clavier** : ouvrir une application, régler le son, ranger les fenêtres, mettre la musique en pause, éteindre plus tard. Une liste fixe d'actions, annoncées ou confirmées, et Ctrl+Alt+Échap arrête tout.
- **Ton PC depuis ton téléphone** : écran en direct, son, souris, clavier, applications, fichiers et ton IA, chiffrés de bout en bout, sans serveur.
- **Un personnage 3D** qui marche sur ton bureau, s'assoit sur tes fenêtres, réagit à ta musique et te parle (modèles VRM, émotions, 20 caractères).
- **Des modèles sans filtre**, adaptés à ta carte : la famille NoctysIA (0,8 à 120 milliards de paramètres), des milliers de modèles de Hugging Face, ou un modèle en ligne avec ta clé.
- **Tes comptes et tes services** : e-mails, Spotify, bots Discord et Telegram, connecteurs API, serveurs MCP, extensions. Les clés sont chiffrées par Windows et l'IA ne les voit jamais.
- **Ta façon à toi** : deux interfaces, une centaine de thèmes, une quarantaine de fonds animés, ta vidéo en fond, des scènes, un mode invité.

![Le centre de contrôle, avec les scènes](docs/controle.webp)

## Depuis ton téléphone

![La page du téléphone : commandes, écran du PC, discussion](docs/telephone.webp)

1. Sur le PC, ouvre la page **Téléphone** et choisis ce que le téléphone pourra faire : **Tout contrôler** ou **Discuter seulement**. La première fois, Windows demande s'il peut laisser entrer le téléphone : clique sur Oui.
2. Sur le téléphone (même Wi-Fi), ouvre l'appareil photo, vise le QR code et touche le lien. Sans appareil photo, tape l'adresse et les 6 chiffres affichés.
3. Ajoute la page à l'écran d'accueil : elle s'ouvre ensuite comme une application.

Pour que le téléphone trouve toujours le PC, regarde **Toujours joignable** sur la même page : garder NoctysAI active quand tu fermes sa fenêtre, l'ouvrir avec Windows, empêcher la mise en veille.

Hors de chez toi, installe [Tailscale](https://tailscale.com/download) sur le PC et sur le téléphone, avec le même compte. NoctysAI n'ouvre jamais ton PC sur Internet.

Limites : le PC doit être allumé, un écran verrouillé ou une demande d'autorisation administrateur ne se pilotent que sur place, et certains jeux en plein écran exclusif peuvent apparaître noirs.

## Ce que « sans filtre » veut dire

Les modèles proposés ont eu leurs refus retirés, et la consigne leur demande de répondre directement, sans morale. Deux limites restent, volontairement : aucune aide pour des armes capables de tuer en masse, aucun contenu sexuel impliquant des mineurs. NoctysAI ne résout pas non plus les CAPTCHA et ne tape jamais un mot de passe ou une carte à ta place : elle te passe la main.

C'est ta machine : tu es responsable de ce que tu en fais. Un modèle local reste en dessous des plus gros modèles en ligne, et peut se tromper avec assurance. Vérifie ce qui compte.

## Nouveautés de la version 2027.01.31

- **Des réponses plus rapides et plus justes** : la consigne envoyée au modèle à chaque message passe d'environ 12 000 à 3 000 tokens. La réponse commence plus tôt et la conversation a bien plus de place. Le modèle se charge dès l'ouverture de la fenêtre.
- **« C'est fait » veut dire que c'est fait** : pour les demandes courantes (son, applications, fichiers, e-mails, rappels, météo, prix, programmes), NoctysAI vérifie qu'un outil a vraiment servi quand l'IA annonce un résultat. Sinon la réponse est effacée, et l'IA agit pour de bon ou dit que c'est impossible.
- **Fermer NoctysAI ferme vraiment tout** : Ollama et Docker Desktop restaient ouverts, car le script de fermeture ne démarrait jamais. Il ne touche qu'aux programmes de NoctysAI, et laisse Docker Desktop ouvert s'il fait tourner autre chose. Les réglages « … y compris Ollama » et « … y compris Docker Desktop » marchent enfin.
- **« Regarde mon écran »** : avec ton accord, l'IA regarde ton écran et t'aide sur ce qui s'y trouve. Une seule image, analysée sur ton PC. Banques et mots de passe y sont noircis.
- **Le son du PC sur ton téléphone** : « Écouter le PC », dans Commandes ou Écran. Chiffré comme le reste, il marche même haut-parleurs coupés.
- **Scènes et minuteur d'arrêt** : Film, Jeu, Travail, Bonne nuit ou les tiennes, d'une seule touche sur le PC, sur le téléphone, ou en le disant à l'IA. Éteindre, mettre en veille ou redémarrer plus tard, avec un bouton pour annuler.
- **Elle agit mieux sur ton PC** : elle ouvre n'importe quelle application du menu Démarrer par son nom, règle le volume exact, met un thème par son nom, et « mets en pause » ne relance plus une musique arrêtée.
- **Sécurité** :
  - un e-mail ne part plus sans toi : le destinataire et le texte s'affichent, et tu cliques sur Envoyer. Pareil quand l'IA veut publier, modifier ou supprimer dans un service branché (connecteur API, serveur MCP). Avant, seule sa consigne le lui demandait ;
  - la connexion à ta boîte vérifie maintenant le certificat du serveur, et ton mot de passe ne part jamais sur une connexion non chiffrée ;
  - en mode invité, l'IA pouvait encore lire les e-mails, les anciennes conversations et les documents. Ce mode fonctionne maintenant avec une liste d'outils permis, comme un téléphone qui peut seulement discuter ;
  - aucun téléphone n'atteint tes e-mails ni tes comptes ;
  - les clés des connecteurs API, des serveurs MCP et de la recherche web sont maintenant chiffrées par Windows, comme les autres.
- **Conversations longues** : quand la mémoire de travail du modèle est pleine, ta demande n'est plus jamais retirée. Une réflexion ou une réponse qui tourne en rond est arrêtée, un même calcul ou une même action n'est pas refait plusieurs fois, et une réponse vide est redemandée une fois.
- **Un outil qui échoue le dit** : plus de vingt échecs (« boîte e-mail non configurée », « fiche introuvable »…) étaient lus par l'IA comme des succès.
- **Fermer puis rouvrir aussitôt** : NoctysAI attend que l'ancienne session ait fini de se fermer, puis s'ouvre. Avant, rien ne s'ouvrait.
- **Lire pendant qu'elle écrit** : la page ne te ramène plus en bas quand tu remontes. Les boutons de la barre de saisie ne se chevauchent plus dans une fenêtre étroite, et une conversation prend son titre dès le premier message.
- **Journal en français** : « Fichier écrit : courses.txt » au lieu de noms techniques, dans Aujourd'hui, dans Sûreté et pendant que l'IA travaille.
- **Ouvrir une application** est maintenant annoncé (3 secondes pour annuler) au lieu de demander une confirmation. Ça se règle dans Compagnon, Actions PC.
- **Éteindre depuis le téléphone** ne force plus la fermeture des programmes.
- **Personnage du bureau** : quand tu changes la taille de la fenêtre où il est assis, il y reste. Avant, il pouvait se retrouver assis dans le vide.
- **Mises à jour** : la recherche automatique sur GitHub ne voyait jamais les nouvelles versions, elle les trouve maintenant à l'ouverture puis toutes les 6 heures. « Revenir en arrière » (Réglages → Mises à jour) remet exactement l'ancien code, dans l'application.
- **Outlook et Hotmail** : Microsoft refuse désormais les mots de passe d'application pour ces adresses. NoctysAI le dit clairement au lieu d'accuser ton mot de passe.

## Pour aller plus loin

- [GUIDE.md](GUIDE.md) : chaque page, les raccourcis, les extensions, les réglages, le dépannage, la structure du code.
- [NOUVEAUTES.md](NOUVEAUTES.md) : ce que chaque version a apporté.
- [CONTRIBUTING.md](CONTRIBUTING.md) et [SECURITY.md](SECURITY.md) : proposer une correction, signaler une faille.
- [legal/](legal) : conditions, confidentialité, licences, crédits.
