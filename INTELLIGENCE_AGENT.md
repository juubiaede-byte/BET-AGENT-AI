# Agent autonome de veille — BET AGENT AI

## Fonctionnement

L'agent surveille les prochains matchs disponibles via /api/fixtures, puis recherche des références publiques avec le flux RSS de Google Actualités. Il effectue au maximum deux recherches par match :
- pronostics, cotes et analyses publiques ;
- votes, consensus et actualités d'effectif.

Le lanceur planifié scripts/run-intelligence-agent.mjs est exécuté par GitHub Actions toutes les six heures (.github/workflows/intelligence-agent.yml). Il transmet au Worker les cinq matchs programmés les plus proches.

## Endpoints
- GET /api/intelligence/agent/status — état, limites et capacités.
- GET /api/intelligence/agent/recent — observations conservées.
- POST /api/intelligence/agent/run — lance une collecte. Corps JSON : { events: [{ home, away, competition, kickoff }] }.

## Limites et qualité des données
- Cinq matchs maximum par collecte, deux recherches par match, temporisation locale de quinze minutes.
- Les observations sont conservées six heures dans la table existante api_cache sous le fournisseur INTELLIGENCE_AGENT.
- Les doublons d'articles d'un même match sont supprimés.
- Les liens affichés sont des références Google Actualités. Les extraits peuvent être incomplets ou indirects.
- Un article mentionnant un pronostic, une cote ou un vote n'est pas une preuve que le pronostic ou le vote existe encore, ni qu'il est exact.
- L'agent ne transforme jamais automatiquement ces résultats en pronostics validés et ne modifie pas les performances historiques.
- Aucun scraping de sites qui interdisent l'accès automatisé, aucun contournement de connexion, paywall, captcha ou restriction technique.

## Conditions de fonctionnement
Le Worker doit être déployé avec SUPABASE_URL, SUPABASE_SECRET_KEY et FOOTBALL_DATA_TOKEN configurés. Le flux RSS public est utilisé sans clé dédiée. Si Football-Data.org ou Supabase n'est pas disponible, la collecte échoue avec un message explicite.

## Planification
Le workflow GitHub Actions est programmé à 17 */6 * * * (UTC). GitHub exécute les tâches planifiées depuis la branche par défaut : le workflow ne sera donc actif qu'après intégration de cette branche dans main. Il peut aussi être lancé manuellement depuis l'onglet Actions.