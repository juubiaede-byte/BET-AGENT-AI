"use strict";

/*
 * OUTCOME BASIN ATLAS (ATLAS)
 * A deterministic parameter-space mapper for the existing Poisson model.
 * It measures where the leading 1X2 outcome changes under bounded rate shocks.
 * This is an experimental diagnostic, not a fitted probabilistic model.
 */

function round(value, digits = 1) {
  const scale = Math.pow(10, digits);
  return Math.round(value * scale) / scale;
}

function poissonDistribution(lambda) {
  const probabilities = Array(13).fill(0);
  probabilities[0] = Math.exp(-lambda);
  for (let goals = 1; goals <= 12; goals++) {
    probabilities[goals] = probabilities[goals - 1] * lambda / goals;
  }
  return probabilities;
}

function evaluate(homeRate, awayRate) {
  const homeDistribution = poissonDistribution(homeRate);
  const awayDistribution = poissonDistribution(awayRate);
  const homeMass = homeDistribution.reduce((sum, value) => sum + value, 0);
  const awayMass = awayDistribution.reduce((sum, value) => sum + value, 0);
  const capturedMass = homeMass * awayMass;
  let homeWin = 0;
  let draw = 0;
  let awayGoalsBelowHome = 0;

  // P(Home > Away) is computed from the cumulative away distribution.
  for (let homeGoals = 0; homeGoals <= 12; homeGoals++) {
    homeWin += homeDistribution[homeGoals] * awayGoalsBelowHome;
    draw += homeDistribution[homeGoals] * awayDistribution[homeGoals];
    awayGoalsBelowHome += awayDistribution[homeGoals];
  }

  // The remaining captured mass is P(Away > Home).
  const awayWin = Math.max(0, capturedMass - homeWin - draw);
  const probabilities = { home: 0, draw: 0, away: 0 };

  // Renormalize the finite score grid so the three outcomes sum to 100%.
  if (capturedMass > 0) {
    probabilities.home = homeWin / capturedMass;
    probabilities.draw = draw / capturedMass;
    probabilities.away = awayWin / capturedMass;
  }

  return { probabilities, capturedMass };
}

function leader(probabilities) {
  const entries = [
    ["home", probabilities.home],
    ["draw", probabilities.draw],
    ["away", probabilities.away]
  ];
  entries.sort((a, b) => b[1] - a[1]);
  return entries[0][0];
}

function totalVariation(a, b) {
  return 0.5 * (
    Math.abs(a.home - b.home) +
    Math.abs(a.draw - b.draw) +
    Math.abs(a.away - b.away)
  );
}

function nearestAxisFlip(values, centerIndex, centerOutcome, axisName, radiusPct) {
  let closest = null;
  values.forEach((outcome, index) => {
    if (outcome === centerOutcome || index === centerIndex) return;
    const shift = ((index / (values.length - 1)) * 2 - 1) * radiusPct;
    if (!closest || Math.abs(shift) < Math.abs(closest.shiftPercent)) {
      closest = { parameter: axisName, shiftPercent: round(shift, 2), outcomeAfterShift: outcome };
    }
  });
  return closest;
}

function buildOutcomeBasinAtlas({ expectedGoals, radiusPercent = 35, gridSteps = 31 } = {}) {
  const rawHome = Number(expectedGoals && expectedGoals.home);
  const rawAway = Number(expectedGoals && expectedGoals.away);

  if (!Number.isFinite(rawHome) || !Number.isFinite(rawAway) || rawHome <= 0 || rawAway <= 0) {
    return {
      engine: "ATLAS 1.0",
      status: "input_unavailable",
      reason: "Les deux taux de buts attendus ne sont pas disponibles.",
      guardrails: { calibrated: false, bettingRecommendation: false }
    };
  }

  const homeBase = Math.max(0.05, Math.min(8, rawHome));
  const awayBase = Math.max(0.05, Math.min(8, rawAway));
  const steps = Math.max(11, Math.min(51, Math.floor(gridSteps) || 31));
  const radius = Math.max(10, Math.min(60, Number(radiusPercent) || 35));
  const factors = Array.from({ length: steps }, (_, index) =>
    1 - radius / 100 + (2 * radius / 100) * index / (steps - 1)
  );
  const centerIndex = Math.floor(steps / 2);
  const matrix = [];
  const outcomeCounts = { home: 0, draw: 0, away: 0 };
  let nearestBoundary = null;
  let transitionEdges = 0;
  let totalEdges = 0;

  for (let h = 0; h < steps; h++) {
    const row = [];
    for (let a = 0; a < steps; a++) {
      const result = evaluate(homeBase * factors[h], awayBase * factors[a]);
      const outcome = leader(result.probabilities);
      row.push({ outcome, probabilities: result.probabilities });
      outcomeCounts[outcome]++;

      if (h > 0) {
        totalEdges++;
        if (row[a].outcome !== matrix[h - 1][a].outcome) transitionEdges++;
      }
      if (a > 0) {
        totalEdges++;
        if (row[a].outcome !== row[a - 1].outcome) transitionEdges++;
      }
    }
    matrix.push(row);
  }

  const center = matrix[centerIndex][centerIndex];
  const centerOutcome = center.outcome;

  for (let h = 0; h < steps; h++) {
    for (let a = 0; a < steps; a++) {
      const cell = matrix[h][a];
      if (cell.outcome === centerOutcome) continue;

      const homeShift = (factors[h] - 1) * 100;
      const awayShift = (factors[a] - 1) * 100;
      const distance = Math.sqrt(homeShift * homeShift + awayShift * awayShift);

      if (!nearestBoundary || distance < nearestBoundary.distancePercent) {
        nearestBoundary = {
          distancePercent: distance,
          homeRateShiftPercent: homeShift,
          awayRateShiftPercent: awayShift,
          outcomeAfterShift: cell.outcome,
          probabilityAfterShift: cell.probabilities
        };
      }
    }
  }

  const homeAxis = matrix.map(row => row[centerIndex].outcome);
  const awayAxis = matrix[centerIndex].map(cell => cell.outcome);
  const homeAxisFlip = nearestAxisFlip(homeAxis, centerIndex, centerOutcome, "taux de buts domicile", radius);
  const awayAxisFlip = nearestAxisFlip(awayAxis, centerIndex, centerOutcome, "taux de buts extérieur", radius);

  const plusFiveHome = evaluate(homeBase * 1.05, awayBase).probabilities;
  const minusFiveHome = evaluate(homeBase * 0.95, awayBase).probabilities;
  const plusFiveAway = evaluate(homeBase, awayBase * 1.05).probabilities;
  const minusFiveAway = evaluate(homeBase, awayBase * 0.95).probabilities;
  const localSensitivity = Math.max(
    totalVariation(center.probabilities, plusFiveHome),
    totalVariation(center.probabilities, minusFiveHome),
    totalVariation(center.probabilities, plusFiveAway),
    totalVariation(center.probabilities, minusFiveAway)
  );

  const plusTenBoth = evaluate(homeBase * 1.10, awayBase * 1.10).probabilities;
  const plusTenHome = evaluate(homeBase * 1.10, awayBase).probabilities;
  const plusTenAway = evaluate(homeBase, awayBase * 1.10).probabilities;
  const interaction = {
    nonAdditivityPp: round(100 * 0.5 * (
      Math.abs(plusTenBoth.home - plusTenHome.home - plusTenAway.home + center.probabilities.home) +
      Math.abs(plusTenBoth.draw - plusTenHome.draw - plusTenAway.draw + center.probabilities.draw) +
      Math.abs(plusTenBoth.away - plusTenHome.away - plusTenAway.away + center.probabilities.away)
    ), 2),
    interpretation: "Écart entre le choc combiné et la somme des deux chocs isolés ; diagnostic descriptif."
  };

  const totalCells = steps * steps;
  const basinShare = {
    home: round(100 * outcomeCounts.home / totalCells, 1),
    draw: round(100 * outcomeCounts.draw / totalCells, 1),
    away: round(100 * outcomeCounts.away / totalCells, 1)
  };

  const sortedProbabilities = Object.entries(center.probabilities).sort((a, b) => b[1] - a[1]);
  const marginPp = 100 * (sortedProbabilities[0][1] - sortedProbabilities[1][1]);
  const transitionDensity = totalEdges ? 100 * transitionEdges / totalEdges : 0;
  const mapRows = matrix.slice().reverse().map((row, displayRowIndex) => {
    const originalRow = steps - 1 - displayRowIndex;
    return row.map((cell, columnIndex) => {
      if (originalRow === centerIndex && columnIndex === centerIndex) return "C";
      return cell.outcome === "home" ? "H" : cell.outcome === "draw" ? "N" : "A";
    }).join("");
  });
  const warnings = [
    "La surface est une carte géométrique de scénarios, pas une distribution de probabilité des futurs paramètres.",
    "Les chocs appliqués aux buts attendus sont des hypothèses de stress ; ils ne sont pas appris sur un historique.",
    "La grille de scores est limitée à 0–12 buts et renormalisée avant comparaison."
  ];

  if (!nearestBoundary) {
    warnings.push("Aucune bascule du résultat dominant n'a été observée dans la zone testée.");
  }
  if (marginPp < 5) {
    warnings.push("Les deux issues dominantes au centre sont très proches : le classement central est serré.");
  }

  let basinVerdict = "BASSIN FRAGILE";
  if (basinShare[centerOutcome] >= 85 && (!nearestBoundary || nearestBoundary.distancePercent >= 20)) {
    basinVerdict = nearestBoundary ? "BASSIN ÉTENDU" : "BASSIN ÉTENDU DANS LA ZONE TESTÉE";
  } else if (basinShare[centerOutcome] >= 65) {
    basinVerdict = "BASSIN INTERMÉDIAIRE";
  } else if (basinShare[centerOutcome] >= 50) {
    basinVerdict = "BASSIN ÉTROIT";
  }

  return {
    engine: "ATLAS 1.0",
    fullName: "Atlas des transitions et limites des avantages statistiques",
    status: "experimental_unvalidated",
    method: "Cartographie 2D du résultat dominant sur une surface de perturbation des deux taux de buts attendus.",
    inputs: {
      homeExpectedGoals: round(homeBase, 3),
      awayExpectedGoals: round(awayBase, 3),
      shockRadiusPercent: radius,
      grid: steps + " × " + steps,
      scenarios: totalCells
    },
    center: {
      dominantOutcome: centerOutcome,
      probabilities: {
        home: round(center.probabilities.home * 100, 1),
        draw: round(center.probabilities.draw * 100, 1),
        away: round(center.probabilities.away * 100, 1)
      },
      leaderMarginPp: round(marginPp, 1),
      capturedScoreMass: round(evaluate(homeBase, awayBase).capturedMass, 5)
    },
    mapRows,
    mapLegend: { H: "Victoire domicile", N: "Match nul", A: "Victoire extérieur", C: "Paramètres initiaux" },
    basin: {
      homeSharePercent: basinShare.home,
      drawSharePercent: basinShare.draw,
      awaySharePercent: basinShare.away,
      centerOutcomeSharePercent: basinShare[centerOutcome],
      verdict: basinVerdict
    },
    boundary: nearestBoundary ? {
      minimumCombinedShockPercent: round(nearestBoundary.distancePercent, 2),
      homeRateShiftPercent: round(nearestBoundary.homeRateShiftPercent, 2),
      awayRateShiftPercent: round(nearestBoundary.awayRateShiftPercent, 2),
      outcomeAfterShift: nearestBoundary.outcomeAfterShift,
      probabilitiesAfterShift: {
        home: round(nearestBoundary.probabilityAfterShift.home * 100, 1),
        draw: round(nearestBoundary.probabilityAfterShift.draw * 100, 1),
        away: round(nearestBoundary.probabilityAfterShift.away * 100, 1)
      }
    } : null,
    oneAxisTransitions: {
      homeRate: homeAxisFlip,
      awayRate: awayAxisFlip
    },
    nonlinearCoupling: interaction,
    localSensitivity: {
      maximumProbabilityMovementForFivePercentSingleRateShockPp: round(localSensitivity * 100, 2),
      transitionEdgeDensityPercent: round(transitionDensity, 2)
    },
    warnings,
    guardrails: {
      calibrated: false,
      profitabilityProven: false,
      usesExternalData: false,
      bettingRecommendation: false,
      requiresChronologicalHistoricalValidation: true
    }
  };
}

module.exports = buildOutcomeBasinAtlas;
