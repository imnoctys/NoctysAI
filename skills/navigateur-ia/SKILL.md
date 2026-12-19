---
name: navigateur-ia
description: Faire une tâche sur de vrais sites (filtres, plusieurs pages, formulaires de recherche, comparaison de fiches) avec browser_agent, proprement et vite.
enabled: true
---

# Piloter le navigateur IA (browser_agent)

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
