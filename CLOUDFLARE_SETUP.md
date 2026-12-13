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

Dans le Worker `bet-agent-ai`, ouvre **Settings → Variables and Secrets** et ajoute les éléments suivants en choisissant le type **Secret** pour les clés :

| Nom | Utilité |
|---|---|
| `SUPABASE_URL` | URL du projet Supabase |
| `SUPABASE_SECRET_KEY` | Clé serveur Supabase (jamais dans le frontend) |
| `FOOTBALL_DATA_TOKEN` | Fournisseur Football-Data.org |
| `FOOTBALL_CHARTS_KEY` | Fournisseur Football Charts |
| `THESPORTSDB_KEY` | Clé TheSportsDB |
| `GROQ_API_KEY` | Analyses et rapports Groq |
| `CRON_SECRET` | Protection des opérations planifiées |
| `INTELLIGENCE_INGEST_SECRET` | Secret dédié aux imports externes (facultatif ; sinon `CRON_SECRET` est utilisé) |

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

- Le registre des sources et l'affichage des sites sont prêts, mais aucune source n'est pré-enregistrée dans la base.
- L'endpoint d'import actuel accepte les pronostics externes. Les adaptateurs d'import automatique des coupons publics et des sondages communautaires restent à développer.
- Les sources doivent être intégrées via des flux/API autorisés ; aucune collecte de tickets privés ni contournement d'accès.
- Les taux de réussite ne seront fiables qu'après collecte et vérification d'un historique suffisant.

La validation locale ne remplace pas le déploiement réel ni le test des secrets et de la connexion Supabase en production.
