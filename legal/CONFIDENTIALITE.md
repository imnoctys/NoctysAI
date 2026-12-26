# Politique de confidentialité de NoctysAI

Version 2027-01 — en vigueur au 1er janvier 2027.

**En bref : tout reste sur ton ordinateur.** Les auteurs de NoctysAI ne reçoivent, ne voient et ne vendent aucune de tes données. Il n'y a ni compte, ni publicité, ni télémétrie, ni statistiques d'usage.

## 1. Ce qui est enregistré, et où

Tout est stocké dans le dossier de NoctysAI, ou dans le dossier de données que tu as choisi à l'installation (Réglages → Stockage).

| Données | Emplacement | Pourquoi |
| --- | --- | --- |
| Conversations, corbeille (30 jours), versions | `conversations/` | historique et retour en arrière |
| Mémoire de l'IA, réglages, préférences de l'interface | `memory/` | se souvenir de toi et de tes choix |
| Fichiers créés par l'IA | `workspace/` | ton espace de travail |
| Clés d'API, mots de passe du coffre | `memory/`, **chiffrés** (DPAPI de Windows) | jamais montrés à l'IA ni à l'interface |
| Téléphones reliés : nom, droits, clé **chiffrée** (DPAPI de Windows) | `memory/` | reconnaître ton téléphone |
| Profils de voix (si tu les crées) | `memory/` | reconnaître ta voix, avec ton consentement |
| Journaux techniques | `logs/` | comprendre une panne |
| Sauvegardes | `sauvegardes/`, `_mises_a_jour/` | revenir en arrière |

Les modèles d'IA sont rangés par Ollama, dans son dossier ou celui que tu as choisi.

## 2. Ce qui sort de ton PC, et seulement quand c'est utile

NoctysAI se connecte à Internet seulement dans ces cas :

- **Recherche web** demandée par toi ou par l'IA : la requête part vers le moteur de recherche (par exemple DuckDuckGo) et les pages consultées.
- **Téléchargement de modèles** : Ollama, Hugging Face. **Marketplace** : Hugging Face, VRoid Hub, Sketchfab, catalogues d'extensions.
- **Vérification des mises à jour** : tes Téléchargements, et GitHub si tu as réglé un dépôt.
- **Services que tu connectes toi-même** : API de modèles en ligne, Spotify, Discord, Telegram, messagerie, comptes. Ils reçoivent ce qui est nécessaire au service demandé, selon leurs propres conditions.
- **Voix neuronales Edge**, si tu les utilises : le texte à prononcer est envoyé au service de synthèse de Microsoft. Les voix locales (Piper, Kokoro) ne sortent pas.
- **Mode hors ligne** (Réglages) : coupe tout ce qui n'est pas nécessaire.

## 3. Données sensibles

- **Voix** : les profils de voix sont des données biométriques. Ils ne sont créés qu'avec un consentement explicite, restent sur ton PC et se suppriment d'un clic (Compagnon → Écoute). L'écoute est **désactivée par défaut** ; ce que ton micro entend est transcrit sur ton PC, et une phrase sans le nom du personnage est jetée aussitôt.
- **Ce qui se passe sur ton PC** : pour ses règles (« pendant un jeu », « pendant un appel »), NoctysAI regarde le titre de la fenêtre active et si Discord utilise le micro. Rien n'est enregistré ni envoyé, et le titre se désactive (Compagnon → Contexte).
- **Titre de la fenêtre active et musique en cours** : lus localement pour le compagnon, non enregistrés dans un historique, désactivables.
- **« Regarde mon écran »** : l'IA ne prend une image de ton écran que si tu le lui demandes, et avec ton accord (réglable dans Compagnon, Actions PC). Les fenêtres de banque et de mots de passe y sont noircies. L'image est analysée par ton modèle, sur ton PC, et rangée dans `workspace/captures`. Si tu as choisi un modèle **en ligne** pour les images, elle lui est envoyée : la demande d'accord le dit.
- **Téléphone relié** (désactivé par défaut) : l'écran, le son, la souris, les fichiers et les messages passent directement du PC au téléphone sur ton réseau, chiffrés de bout en bout. Rien ne passe par un serveur. Un bandeau s'affiche sur le PC tant qu'un téléphone voit l'écran. Les fenêtres de banque et de mots de passe ne sont jamais envoyées.
- **Mode invité** : bloque l'accès à la mémoire, aux comptes, aux e-mails et aux actions sur le PC quand quelqu'un d'autre utilise NoctysAI.

## 4. Tes droits (RGPD)

Comme tout reste chez toi, **tu es le seul à détenir tes données** et tu les contrôles entièrement :

- tu peux les consulter, les exporter (Sûreté → sauvegarde, Conversations → Tout exporter) et les supprimer (corbeille, Mémoire, Sûreté) ;
- désinstaller NoctysAI et supprimer son dossier efface tout ;
- les auteurs de NoctysAI ne traitent aucune de tes données. Ils ne peuvent donc ni y accéder, ni les rectifier, ni les effacer à ta place.

Si tu utilises NoctysAI pour traiter les données d'autres personnes (clients, collègues, membres d'un serveur Discord), c'est **toi** qui en es responsable au sens du RGPD.

## 5. Mineurs

NoctysAI est réservé aux personnes majeures (voir les Conditions d'utilisation).

## 6. Modifications

Toute modification de cette politique est affichée dans l'application, avec la nouvelle version à accepter.

## 7. Contact

Ouvre une demande (issue) sur le dépôt GitHub du projet.
