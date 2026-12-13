# ATLAS — Laboratoire de cartographie des bascules

## Ce que le moteur fait

ATLAS (Atlas des transitions et limites des avantages statistiques) complète le Poisson existant. Il ne cherche pas seulement à donner une probabilité au centre : il dessine comment le résultat dominant change lorsque les deux taux de buts attendus sont modifiés.

Le moteur est déterministe et local. Il n'ajoute aucun fournisseur, aucune API, aucun secret et aucune table de base de données.

## Calcul

1. Il part des deux taux de buts attendus déjà calculés par `analyzeMatch()`.
2. Il construit une grille de 31 × 31 valeurs. Chaque taux est indépendamment déplacé entre −35 % et +35 % par pas réguliers. Cela représente 961 scénarios.
3. Pour chaque cellule, il calcule une distribution de scores Poisson indépendante sur les scores de 0 à 12 buts, puis renormalise la masse capturée avant de classer les trois issues 1X2.
4. Il regroupe les cellules selon l'issue dominante et calcule leur part dans la grille. Cette part décrit la géométrie de la zone testée ; elle n'est pas une probabilité que cette issue se produise dans le vrai match.
5. Il repère la cellule la plus proche du centre qui change l'issue dominante. La distance combine les deux variations par une norme euclidienne.
6. Il examine aussi les bascules quand un seul taux varie, le déplacement des probabilités sous un choc isolé de 5 %, la densité des frontières entre cellules voisines et une mesure de non-additivité lorsque les deux taux augmentent ensemble de 10 %.

## Lecture du résultat

- **Carte 31 × 31** : vert = victoire domicile dominante, or = nul dominant, bleu = victoire extérieure dominante. Le contour blanc représente les paramètres initiaux.
- **Part du bassin central** : proportion des 961 cellules qui conservent l'issue dominante du centre.
- **Frontière la plus proche** : plus petite perturbation combinée repérée qui fait changer cette issue.
- **Bascule sur un seul axe** : variation minimale du seul taux domicile ou extérieur qui change le résultat dominant.
- **Sensibilité locale** : variation maximale de la distribution 1X2 observée sous un choc isolé de ±5 %.
- **Couplage non linéaire** : différence entre le choc combiné et la somme des chocs séparés.

## Limites non négociables

- Le moteur conserve l'hypothèse Poisson indépendante ; il ne modélise pas explicitement les dépendances de score, les cartons, les compositions, les blessures, la météo ou les changements tactiques.
- Les ±35 %, ±5 % et ±10 % sont des amplitudes de stress choisies pour explorer la stabilité. Elles ne sont pas ajustées sur les résultats historiques.
- La part du bassin n'est ni une confiance statistique, ni une probabilité calibrée, ni un taux de réussite.
- Les scénarios ne doivent pas être interprétés comme des conseils de pari.
- Aucun gain, aucune précision supérieure et aucune supériorité sur les marchés ne sont revendiqués.
- Pour passer au statut validé, il faudra une validation chronologique hors échantillon, des scores de Brier/log-loss/RPS, des courbes de calibration et une comparaison au marché lorsque des cotes fiables sont disponibles.

## Intégration

- Module : `outcome-basin-atlas.js`
- Point de calcul : fonction `analyzeMatch()` existante dans `server.js`
- Sortie : `analysis.outcomeBasinAtlas`
- Interface : espace Laboratoire+ et résumé dans la page Analyse

Aucun fichier historique n'est supprimé. Aucun test et aucun déploiement ne sont inclus dans cette livraison. Le moteur est marqué `experimental_unvalidated` en attendant des validations réelles.
