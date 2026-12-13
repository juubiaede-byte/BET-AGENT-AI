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
  const totals = { over05: 0, over15: 0, over25: 0, over35: 0, over45: 0 };
  for (let h = 0; h < home.length; h++) {
    for (let a = 0; a < away.length; a++) {
      const p = home[h] * away[a];
      if (h > a) homeWin += p;
      else if (h === a) draw += p;
      else awayWin += p;
      if (h > 0 && a > 0) bttsYes += p;
      const totalGoals = h + a;
      if (totalGoals >= 1) totals.over05 += p;
      if (totalGoals >= 2) totals.over15 += p;
      if (totalGoals >= 3) totals.over25 += p;
      if (totalGoals >= 4) totals.over35 += p;
      if (totalGoals >= 5) totals.over45 += p;
    }
  }
  const pct = value => round(value * 100, 1);
  const homeOver05 = 1 - home[0], homeOver15 = 1 - home[0] - home[1], homeOver25 = 1 - home[0] - home[1] - home[2];
  const awayOver05 = 1 - away[0], awayOver15 = 1 - away[0] - away[1], awayOver25 = 1 - away[0] - away[1] - away[2];
  const probabilities = {
    homeWin: pct(homeWin), draw: pct(draw), awayWin: pct(awayWin),
    doubleChance1X: pct(homeWin + draw), doubleChanceX2: pct(draw + awayWin), doubleChance12: pct(homeWin + awayWin),
    over05: pct(totals.over05), under05: pct(1 - totals.over05),
    over15: pct(totals.over15), under15: pct(1 - totals.over15),
    over25: pct(totals.over25), under25: pct(1 - totals.over25),
    over35: pct(totals.over35), under35: pct(1 - totals.over35),
    over45: pct(totals.over45), under45: pct(1 - totals.over45),
    homeOver05: pct(homeOver05), homeOver15: pct(homeOver15), homeOver25: pct(homeOver25),
    awayOver05: pct(awayOver05), awayOver15: pct(awayOver15), awayOver25: pct(awayOver25),
    bttsYes: pct(bttsYes), bttsNo: pct(1 - bttsYes)
  };
  const candidates = [
    { market: "1X2", selection: "1", probability: probabilities.homeWin, label: "Victoire domicile" },
    { market: "1X2", selection: "X", probability: probabilities.draw, label: "Match nul" },
    { market: "1X2", selection: "2", probability: probabilities.awayWin, label: "Victoire extérieur" },
    { market: "DOUBLE_CHANCE", selection: "1X", probability: probabilities.doubleChance1X, label: "Domicile ou nul" },
    { market: "DOUBLE_CHANCE", selection: "X2", probability: probabilities.doubleChanceX2, label: "Nul ou extérieur" },
    { market: "DOUBLE_CHANCE", selection: "12", probability: probabilities.doubleChance12, label: "Une des deux équipes gagne" },
    ...[0.5, 1.5, 2.5, 3.5, 4.5].flatMap(line => {
      const key = String(line).replace(".", "");
      return [
        { market: "TOTAL_GOALS", selection: "OVER_" + line, line, probability: probabilities["over" + key], label: "Plus de " + line + " but(s)" },
        { market: "TOTAL_GOALS", selection: "UNDER_" + line, line, probability: probabilities["under" + key], label: "Moins de " + line + " but(s)" }
      ];
    }),
    ...[
      ["home", "Équipe domicile", probabilities.homeOver05, probabilities.homeOver15, probabilities.homeOver25],
      ["away", "Équipe extérieure", probabilities.awayOver05, probabilities.awayOver15, probabilities.awayOver25]
    ].flatMap(([side, label, p05, p15, p25]) => [
      { market: side === "home" ? "TEAM_GOALS_HOME" : "TEAM_GOALS_AWAY", selection: "OVER_0.5", line: 0.5, probability: p05, label: label + " : plus de 0,5 but" },
      { market: side === "home" ? "TEAM_GOALS_HOME" : "TEAM_GOALS_AWAY", selection: "OVER_1.5", line: 1.5, probability: p15, label: label + " : plus de 1,5 but" },
      { market: side === "home" ? "TEAM_GOALS_HOME" : "TEAM_GOALS_AWAY", selection: "OVER_2.5", line: 2.5, probability: p25, label: label + " : plus de 2,5 buts" }
    ]),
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
    "Modèle statistique Poisson fondé sur les buts récents et les buts attendus ajustés en amont lorsque classement, confrontations directes et repos sont disponibles.",
    "Les articles d actualité, absences non confirmées, compositions probables, tactiques, cotes, votes, corners et cartons ne sont pas des variables quantitatives de ce moteur."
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
