---
name: comparateur-prix
description: Trouver le meilleur prix RÉEL du jour d'un produit (prix affiché sur la fiche, stock, livraison), sans se fier aux prix en cache des moteurs.
enabled: true
---

# Comparer des prix du jour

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
