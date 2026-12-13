# BET AGENT AI — Laboratoires scientifiques (phase 4–30)

## Livraison de cette branche

Cette branche est empilée sur `feature/outcome-basin-atlas-laboratory` (PR #6). Elle ne remplace ni ne supprime les PR #4, #5 ou #6.

### Nouveaux moteurs

- `historical-evaluation-engine.js` : évalue uniquement les triplets 1X2 complets et réglés. Calcule Brier multiclasses, log-loss, Ranked Probability Score, précision et intervalle de Wilson à 95 %, plus des groupes de calibration.
- `model-disagreement-engine.js` : compare les probabilités disponibles de Poisson, Forecast Research, ATLAS et Monte-Carlo avec distance de variation totale et divergence de Jensen-Shannon. N'invente jamais de référence bookmaker.
- `data-quality-audit.js` : audit en lecture seule des identifiants, dates, probabilités, statuts, scores et clés de prédiction.
- `monte-carlo-engine.js` : simulation de scores par Poisson indépendant, 10 000 tirages par défaut, générateur pseudo-aléatoire à graine reproductible.
- `discovery-research-engine.js` : statistiques robustes descriptives (médiane/MAD), observations atypiques, scénarios contrefactuels et hypothèses explicitement à valider.
- `research-priority-engine.js` : indice de priorité d'examen fondé sur la taille d'échantillon, la stabilité et l'accord descriptif ; il ne recommande aucun pari.

### Routes ajoutées

- `GET /api/laboratory/evaluation`
- `GET /api/laboratory/data-quality`
- `GET /api/laboratory/model-disagreement`

Les trois routes sont en lecture seule et utilisent les tables déjà présentes. Un panneau est ajouté à la page Pronostics pour consulter les diagnostics.

## Limites connues — pas de fausse validation

1. Le stockage actuel conserve les pronostics avec une expiration de 30 jours. Un registre immuable multi-saison nécessite une migration SQL append-only et une politique de rétention distincte. Cette branche ne désactive pas la suppression existante.
2. L'Elo dynamique n'est pas branché : les formes actuellement transmises ne fournissent pas systématiquement les dates, l'adversaire et sa cote Elo avant chaque match.
3. Aucun benchmark de marché n'est calculé si les trois cotes 1X2 datées sont absentes.
4. Les modèles partagent des données d'entrée ; leur désaccord ne signifie pas qu'ils sont indépendants.
5. Les séries gf/ga ne permettent pas de détecter honnêtement une rupture temporelle ou des interactions causales. Le moteur le signale comme indisponible/limité.
6. Le classement automatique d'opportunités et l'apprentissage adaptatif des poids restent désactivés tant qu'un historique chronologique suffisant n'est pas disponible.
7. Le moteur Monte-Carlo échantillonne les hypothèses Poisson ; il ne constitue pas un modèle indépendant et ne prouve aucun avantage.
8. Aucun test, aucune exécution de production et aucun déploiement ne sont déclarés dans cette livraison.

## Statuts de la feuille de route

| Étape | État après cette branche |
|---|---|
| 4–5 Vérification et confiance | Partiel : audit de qualité ajouté ; validation externe des informations à compléter |
| 6 Modèle Poisson | Existant |
| 7 Elo dynamique | Bloqué par les données d'adversaire/chronologie |
| 8 Buts attendus | Existant |
| 9 Monte-Carlo | Code ajouté, non testé |
| 10 ATLAS | PR #6, non fusionnée / non testée |
| 11 Comparateur de modèles | Partiel : diagnostics de désaccord ajoutés |
| 12 Détecteur de désaccord | Code ajouté |
| 13 Référence de marché | Bloqué en l'absence de cotes horodatées |
| 14 Consensus pondéré | Non activé ; nécessite validation hors-échantillon |
| 15 Signaux fragiles | Forecast Research existant dans PR #5 |
| 16 Registre immuable | Bloqué par migration et rétention |
| 17 Évaluation des résultats | Partiel : moteur d'évaluation 1X2 ajouté |
| 18 Analyse des erreurs | Partiel via métriques et calibration |
| 19 Apprentissage chronologique | Non activé ; pas de fuite temporelle tolérée |
| 20 Spécialisation des modèles | Non activée faute d'échantillons suffisants par segment |
| 21 Matchs atypiques | Analyse descriptive ajoutée |
| 22 Ruptures temporelles | Indisponible sans dates par observation |
| 23 Interactions | Diagnostic limité aux champs disponibles |
| 24 Scénarios alternatifs | Chocs contrefactuels descriptifs ajoutés |
| 25 Hypothèses | Génération exploratoire ajoutée |
| 26 Classement d'opportunités | Priorité de recherche descriptive ajoutée ; aucun classement de rentabilité ni conseil de pari |
| 27 Surveillance live | Fonction existante, recalcul live à distinguer des prévisions pré-match |
| 28 Pronostics publics | Ingestion existante à vérifier source par source et légalement |
| 29 Tableau scientifique | API d'évaluation ajoutée, autres marchés à compléter |
| 30 Intelligence centrale | Partiel : plusieurs laboratoires exposés, orchestration globale à construire |

## Ordre de fusion

1. PR #4 — indicateurs locaux
2. PR #5 — robustesse
3. PR #6 — ATLAS
4. PR #7 — laboratoires scientifiques phase 4–30

Après fusion, retargeter chaque PR empilée sur `main` dans l'ordre. Exécuter ensuite les contrôles techniques et tests avant déploiement.
