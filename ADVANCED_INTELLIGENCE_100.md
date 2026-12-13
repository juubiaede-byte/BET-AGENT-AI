# Laboratoire avancé — 100 indicateurs locaux

## Portée
Le laboratoire ajoute 100 indicateurs calculés côté navigateur, répartis en dix familles de dix indicateurs :
1. Marché et cotes
2. Buts et rythme
3. Forme des équipes
4. Équilibre et match nul
5. Scénarios de score
6. Risque et prudence
7. Contexte du match
8. Comparaison et tendances
9. Décision et sélection
10. Qualité et traçabilité

## Fonctionnement
- Saisie manuelle des cotes, moyennes de buts, forme récente, repos, absences déclarées et niveau de vérification du contexte.
- Calcul local de probabilités implicites normalisées, marge du marché, distributions de Poisson simplifiées, scénarios de score et indicateurs de cohérence.
- Recherche, filtrage par famille et favoris.
- Sauvegarde locale des analyses et export JSON.
- Aucune nouvelle API, aucun secret, aucun accès Supabase et aucun appel réseau dans ce module.

## Limites
- Les valeurs préremplies sont des exemples et ne représentent pas un match réel.
- Les repères de statut sont exploratoires et ne sont pas des seuils calibrés sur des résultats historiques.
- Les absences, blessures, compositions, repos et autres entrées contextuelles sont déclarés manuellement et ne sont pas vérifiés.
- Les probabilités sont des estimations simplifiées, non des garanties et non des conseils de pari.
- L'historique et les favoris sont conservés dans le stockage local du navigateur et ne sont pas synchronisés entre appareils.

## État
Ajout de code effectué sur une branche dédiée. Conformément à la demande, aucun test et aucun déploiement ne sont lancés dans cette phase.
