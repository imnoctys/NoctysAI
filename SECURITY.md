# Sécurité / Security

**Signaler une faille** : ouvre un *Security advisory* privé sur GitHub (onglet Security → Report a vulnerability). N'ouvre pas d'issue publique. Réponse sous 7 jours.

**Report a vulnerability** privately through GitHub (Security tab → Report a vulnerability), not in a public issue.

Principes de NoctysAI :
- les clés et mots de passe sont scellés (DPAPI sous Windows) et ne sont jamais montrés à l'IA ni renvoyés à l'interface ;
- les actions sur le PC passent par une liste fixe, avec annonce ou confirmation, journal et bouton d'arrêt. Jamais de saisie de texte, de mots de passe, ni d'action dans une banque, un gestionnaire de mots de passe ou une page de paiement ;
- aucun contournement de CAPTCHA, d'authentification ou de paiement : l'IA te passe la main ;
- les routes réservées à l'interface exigent l'en-tête `X-Agent-UI` ; le serveur n'écoute que sur 127.0.0.1 par défaut.
