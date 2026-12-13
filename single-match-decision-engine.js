"use strict";

/*
 * SINGLE MATCH DECISION ENGINE
 * Complete Poisson score distribution + one evidence-gated primary selection.
 * This is deliberately conservative: no pick is emitted when the sample or
 * probability threshold is insufficient. It does not claim tactical/injury
 * coverage that the current data providers have not supplied.
 */
function round(value, digits = 4) {
  const scale = Math.pow(10, digits);
  return Math.round(value * scale) / scale;
}
function poissonDistribution(lambda, maxGoals = 40) {
  const values = Array(maxGoals + 1).fill(0);
  values[0] = Math.exp(-lambda);
  for (let goals = 1; goals <= maxGoals; goals++) {
    values[goals] = values[goals - 1] * lambda / goals;
  }
  const mass = values.reduce((sum, value) => sum + value, 0);
  if (!(mass > 0) || !Number.isFinite(mass)) {
    throw new Error("Distribution de buts invalide.");
  }
  return values.map(value => value / mass);
}
function buildDecisionModel({ expectedGoals, dataQuality = {} } = {}) {
  const homeLambda = Number(expectedGoals && expectedGoals.home);
  const awayLambda = Number(expectedGoals && expectedGoals.away);
  if (!Number.isFinite(homeLambda) || !Number.isFinite(awayLambda) ||
      homeLambda < 0.05 || awayLambda < 0.05 || homeLambda > 6 || awayLambda > 6) {
    return { status: "insufficient_data", probabilities: null, decision: {
      status: "no_reliable_pick", reason: "Buts attendus invalides ou indisponibles.",
      recommendation: null, confidence: "non évaluée"
    }};
  }
  const home = poissonDistribution(homeLambda);
  const away = poissonDistribution(awayLambda);
  let homeWin = 0, draw = 0, awayWin = 0, bttsYes = 0;
  const totals = { over15: 0, over25: 0, over35: 0 };
  for (let h = 0; h < home.length; h++) {
    for (let a = 0; a < away.length; a++) {
      const p = home[h] * away[a];
      if (h > a) homeWin += p;
      else if (h === a) draw += p;
      else awayWin += p;
      if (h > 0 && a > 0) bttsYes += p;
      if (h + a >= 2) totals.over15 += p;
      if (h + a >= 3) totals.over25 += p;
      if (h + a >= 4) totals.over35 += p;
    }
  }
  const pct = value => round(value * 100, 1);
  const probabilities = {
    homeWin: pct(homeWin), draw: pct(draw), awayWin: pct(awayWin),
    over15: pct(totals.over15), under15: pct(1 - totals.over15),
    over25: pct(totals.over25), under25: pct(1 - totals.over25),
    over35: pct(totals.over35), under35: pct(1 - totals.over35),
    bttsYes: pct(bttsYes), bttsNo: pct(1 - bttsYes)
  };
  const candidates = [
    { market: "1X2", selection: "1", probability: probabilities.homeWin, label: "Victoire domicile" },
    { market: "1X2", selection: "X", probability: probabilities.draw, label: "Match nul" },
    { market: "1X2", selection: "2", probability: probabilities.awayWin, label: "Victoire extérieur" },
    { market: "TOTAL_GOALS", selection: "OVER_1.5", line: 1.5, probability: probabilities.over15, label: "Plus de 1,5 but" },
    { market: "TOTAL_GOALS", selection: "UNDER_1.5", line: 1.5, probability: probabilities.under15, label: "Moins de 1,5 but" },
    { market: "TOTAL_GOALS", selection: "OVER_2.5", line: 2.5, probability: probabilities.over25, label: "Plus de 2,5 buts" },
    { market: "TOTAL_GOALS", selection: "UNDER_2.5", line: 2.5, probability: probabilities.under25, label: "Moins de 2,5 buts" },
    { market: "TOTAL_GOALS", selection: "OVER_3.5", line: 3.5, probability: probabilities.over35, label: "Plus de 3,5 buts" },
    { market: "TOTAL_GOALS", selection: "UNDER_3.5", line: 3.5, probability: probabilities.under35, label: "Moins de 3,5 buts" },
    { market: "BTTS", selection: "YES", probability: probabilities.bttsYes, label: "Les deux équipes marquent : oui" },
    { market: "BTTS", selection: "NO", probability: probabilities.bttsNo, label: "Les deux équipes marquent : non" }
  ];
  candidates.sort((a, b) => b.probability - a.probability);
  const best = candidates[0];
  const homeMatches = Number(dataQuality.homeMatches || 0);
  const awayMatches = Number(dataQuality.awayMatches || 0);
  const sampleAdequate = homeMatches >= 5 && awayMatches >= 5;
  const minimumProbability = 65;
  const eligible = sampleAdequate && best.probability >= minimumProbability;
  const recommendation = eligible ? {
    market: best.market, selection: best.selection, line: best.line ?? null,
    probability: best.probability, label: best.label
  } : null;
  const limitations = [
    "Modèle statistique Poisson fondé sur les buts récents.",
    "Classement, confrontations directes, absences, compositions, tactiques, fatigue, cotes et pronostics externes ne sont pas encore intégrés à ce calcul."
  ];
  if (!sampleAdequate) limitations.push("Échantillon inférieur à cinq matchs par équipe.");
  const venueConfirmed = dataQuality.homeVenueConfirmed === true && dataQuality.awayVenueConfirmed === true;
  if (!venueConfirmed) limitations.push("Séparation domicile/extérieur incomplète ou non confirmée.");
  return {
    status: "calculated",
    probabilities,
    candidates,
    decision: {
      status: eligible ? "recommended" : "no_reliable_pick",
      recommendation,
      strongestScenario: { market: best.market, selection: best.selection, line: best.line ?? null, probability: best.probability, label: best.label },
      minimumProbability,
      sample: { homeMatches, awayMatches, adequate: sampleAdequate },
      confidence: eligible && venueConfirmed ? "limitée à modérée" : "faible",
      limitations,
      rule: "Une seule sélection principale au maximum. Aucun pronostic enregistré si l'échantillon ou le seuil minimal n'est pas atteint."
    }
  };
}
module.exports = { buildDecisionModel, poissonDistribution };
