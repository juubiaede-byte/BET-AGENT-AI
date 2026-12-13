# BET AGENT AI — mise en ligne Cloudflare

## État technique

- Frontend : GitHub Pages.
- Backend : Cloudflare Worker `bet-agent-ai`.
- Base : Supabase.
- Branche de travail : `feature/community-intelligence`.
- Compilation Wrangler : validée.
- Démarrage local Worker + Express : testé et validé.
- Déploiement public : pas encore effectué.

## Secrets à ajouter dans Cloudflare

Dans le Worker `bet-agent-ai`, ouvre **Settings → Variables and Secrets** et ajoute les éléments suivants en choisissant le type **Secret** pour les clés. Les cinq premières variables sont nécessaires au fonctionnement principal complet ; les autres activent des fournisseurs ou options supplémentaires :

| Nom | Utilité |
|---|---|
| `SUPABASE_URL` | URL du projet Supabase |
| `SUPABASE_SECRET_KEY` | Clé serveur Supabase (jamais dans le frontend) |
| `FOOTBALL_DATA_TOKEN` | Fournisseur Football-Data.org |
| `FOOTBALL_CHARTS_KEY` | Fournisseur Football Charts |
| `THESPORTSDB_KEY` | Clé TheSportsDB |
| `GROQ_API_KEY` | Analyses et rapports Groq |
| `CRON_SECRET` | Protection des opérations planifiées |
| `INTELLIGENCE_INGEST_SECRET` | Secret dédié aux imports externes (facultatif ; sinon `CRON_SECRET` est utilisé) |\n\nPour déployer depuis GitHub Actions plutôt que depuis un terminal Cloudflare déjà connecté, il faudra aussi configurer dans les **secrets GitHub** `CLOUDFLARE_API_TOKEN` et `CLOUDFLARE_ACCOUNT_ID`. Ces deux valeurs servent au déploiement et ne sont pas des variables de l’application.

Ne place aucune de ces valeurs dans GitHub, dans `index.html`, ni dans un message public.

## Connexion du frontend

Après le déploiement, Cloudflare affichera l'adresse publique du Worker. Dans l'application GitHub Pages :

1. Ouvre **Paramètres**.
2. Dans **Connexion au serveur Cloudflare**, colle l'adresse HTTPS du Worker.
3. Enregistre.

L'adresse est mémorisée localement sur l'appareil. Elle n'est pas une clé secrète.

## Base Supabase

La migration `supabase/intelligence_migration.sql` a déjà été exécutée dans le projet Supabase selon la confirmation donnée pendant la configuration. Ne la relance pas sans vérifier l'état des tables.

## Limites fonctionnelles à terminer

- Les quatre sources (AccuratePredict, ProTipster, Betiper et Prebetone) sont créées automatiquement à la première consultation de `/api/intelligence/sources`, avec le statut `pending_review`.
- Les endpoints `/api/intelligence/ingest` (pronostics) et `/api/intelligence/ingest-community` (coupons publics et sondages) acceptent les données fournies par des flux/API autorisés. Aucun connecteur automatique propre à ces quatre sites n'est encore actif.
- Les sources doivent être intégrées via des flux/API autorisés ; aucune collecte de tickets privés ni contournement d'accès. Les quatre fiches de source ne signifient pas qu'une collecte automatique est déjà connectée.
- Les taux de réussite ne seront fiables qu'après collecte et vérification d'un historique suffisant.

La validation CI et le smoke test local ne remplacent pas le déploiement réel ni le test des secrets, des fournisseurs et de la connexion Supabase en production. Le test local vérifie la réponse HTTP de base du Worker, pas l'accès réel à chaque API.
