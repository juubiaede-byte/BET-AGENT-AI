"use strict";

/*
 * Forecast Research Engine
 * Transparent, local-only research diagnostics layered over the existing
 * home/away Poisson estimate. It does not claim calibration or profitability.
 */

function mean(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function poisson(lambda, goals) {
  let factorial = 1;
  for (let i = 2; i <= goals; i++) factorial *= i;
  return Math.exp(-lambda) * Math.pow(lambda, goals) / factorial;
}

function evaluate(homeLambda, awayLambda) {
  let home = 0, draw = 0, away = 0, over25 = 0, btts = 0;
  const scores = [];
  let mass = 0;
  for (let h = 0; h <= 12; h++) {
    for (let a = 0; a <= 12; a++) {
      const p = poisson(homeLambda, h) * poisson(awayLambda, a);
      mass += p;
      scores.push({ home: h, away: a, probability: p });
      if (h > a) home += p;
      else if (h === a) draw += p;
      else away += p;
      if (h + a >= 3) over25 += p;
      if (h > 0 && a > 0) btts += p;
    }
  }
  scores.sort((a, b) => b.probability - a.probability);
  return {
    probabilities: { home, draw, away, over25, btts },
    topScores: scores.slice(0, 5).map(x => ({
      score: x.home + "-" + x.away,
      probability: round(x.probability * 100, 2)
    })),
    massCaptured: mass
  };
}

function round(value, digits = 2) {
  const scale = Math.pow(10, digits);
  return Math.round(value * scale) / scale;
}

function probabilityRange(values) {
  if (!values.length) return { min: null, max: null, spreadPp: null };
  const min = Math.min(...values), max = Math.max(...values);
  return { min: round(min * 100, 1), max: round(max * 100, 1), spreadPp: round((max - min) * 100, 1) };
}

function summarizeScenarios(scenarios, key) {
  return probabilityRange(scenarios.map(item => item[key]));
}

function buildForecastResearch({ homeForm, awayForm, expectedGoals }) {
  const home = Array.isArray(homeForm) ? homeForm : [];
  const away = Array.isArray(awayForm) ? awayForm : [];
  const homeGF = home.map(x => Number(x.gf)).filter(Number.isFinite);
  const homeGA = home.map(x => Number(x.ga)).filter(Number.isFinite);
  const awayGF = away.map(x => Number(x.gf)).filter(Number.isFinite);
  const awayGA = away.map(x => Number(x.ga)).filter(Number.isFinite);

  const rawHome = Number(expectedGoals?.home);
  const rawAway = Number(expectedGoals?.away);
  const pooled = [...homeGF, ...homeGA, ...awayGF, ...awayGA];
  const priorMean = pooled.length ? mean(pooled) : 1.25;
  const priorStrength = 4;

  const posteriorMean = (values) =>
    (values.reduce((sum, value) => sum + value, 0) + priorMean * priorStrength) /
    (values.length + priorStrength);

  const shrunkHome = Math.max(0.05, (posteriorMean(homeGF) + posteriorMean(awayGA)) / 2);
  const shrunkAway = Math.max(0.05, (posteriorMean(awayGF) + posteriorMean(homeGA)) / 2);
  const base = evaluate(shrunkHome, shrunkAway);

  // 25 plausible rate perturbations expose forecasts that depend on a narrow estimate.
  const shocks = [0.8, 0.9, 1, 1.1, 1.2];
  const scenarios = [];
  for (const homeFactor of shocks) {
    for (const awayFactor of shocks) {
      const result = evaluate(
        Math.max(0.05, shrunkHome * homeFactor),
        Math.max(0.05, shrunkAway * awayFactor)
      );
      scenarios.push({
        homeFactor,
        awayFactor,
        home: result.probabilities.home,
        draw: result.probabilities.draw,
        away: result.probabilities.away,
        over25: result.probabilities.over25,
        btts: result.probabilities.btts
      });
    }
  }

  const outcomes = ["home", "draw", "away"];
  const baseLeader = outcomes.reduce((best, key) =>
    base.probabilities[key] > base.probabilities[best] ? key : best, "home");
  const leaderStability = scenarios.filter(s =>
    outcomes.reduce((best, key) => s[key] > s[best] ? key : best, "home") === baseLeader
  ).length / scenarios.length;

  // Leave-one-out influence: identify whether one recent result drives the estimate.
  const influence = [];
  const allSamples = [
    { side: "home", metric: "buts marqués domicile", values: homeGF, counterpart: awayGA },
    { side: "home", metric: "buts encaissés domicile", values: homeGA, counterpart: awayGF },
    { side: "away", metric: "buts marqués extérieur", values: awayGF, counterpart: homeGA },
    { side: "away", metric: "buts encaissés extérieur", values: awayGA, counterpart: homeGF }
  ];
  for (const sample of allSamples) {
    if (sample.values.length < 3) continue;
    for (let index = 0; index < sample.values.length; index++) {
      const reduced = sample.values.filter((_, i) => i !== index);
      const oldMean = mean(sample.values);
      const newMean = mean(reduced);
      influence.push({
        side: sample.side,
        metric: sample.metric,
        removedObservation: sample.values[index],
        rateShift: round(Math.abs(newMean - oldMean), 3)
      });
    }
  }
  influence.sort((a, b) => b.rateShift - a.rateShift);

  const rates = scenarios.map(s => s.home + s.draw + s.away);
  const entropy = -outcomes.reduce((sum, key) => {
    const p = base.probabilities[key];
    return sum + (p > 0 ? p * Math.log(p) : 0);
  }, 0) / Math.log(3);

  const warnings = [];
  if (home.length < 5 || away.length < 5) warnings.push("Échantillon court : moins de cinq matchs sur au moins un côté.");
  if (leaderStability < 0.7) warnings.push("Le résultat dominant change fréquemment dans les scénarios de sensibilité.");
  if (influence[0]?.rateShift > 1.25) warnings.push("Un résultat récent exerce une influence élevée sur une moyenne.");
  if (base.massCaptured < 0.999) warnings.push("La grille de scores ne capture pas toute la masse de probabilité.");
  warnings.push("Aucune calibration historique n'est appliquée : les intervalles sont des stress tests, pas des intervalles de confiance.");

  const fragility = round((1 - leaderStability) * 100, 1);
  let verdict = "SIGNAL FRAGILE";
  if (leaderStability >= 0.9 && fragility <= 10) verdict = "SIGNAL RÉSISTANT AUX SCÉNARIOS";
  else if (leaderStability >= 0.7) verdict = "SIGNAL À CONFIRMER";

  return {
    engine: "Forecast Research Engine 1.0",
    status: "experimental_unvalidated",
    method: "Lissage bayésien empirique à prior partagé + stress tests multi-scénarios + influence leave-one-out",
    prior: {
      pooledGoalMean: round(priorMean, 3),
      priorStrengthMatches: priorStrength,
      note: "Le prior est estimé à partir des buts des deux formes fournies ; il réduit les extrêmes des petits échantillons."
    },
    rates: {
      original: { home: round(rawHome, 3), away: round(rawAway, 3) },
      shrunk: { home: round(shrunkHome, 3), away: round(shrunkAway, 3) },
      adjustment: { home: round(shrunkHome - rawHome, 3), away: round(shrunkAway - rawAway, 3) }
    },
    probabilities: {
      homeWin: round(base.probabilities.home * 100, 1),
      draw: round(base.probabilities.draw * 100, 1),
      awayWin: round(base.probabilities.away * 100, 1),
      over25: round(base.probabilities.over25 * 100, 1),
      btts: round(base.probabilities.btts * 100, 1)
    },
    sensitivity: {
      scenarios: scenarios.length,
      shocksPercent: [-20, -10, 0, 10, 20],
      homeWin: summarizeScenarios(scenarios, "home"),
      draw: summarizeScenarios(scenarios, "draw"),
      awayWin: summarizeScenarios(scenarios, "away"),
      over25: summarizeScenarios(scenarios, "over25"),
      btts: summarizeScenarios(scenarios, "btts"),
      dominantOutcome: baseLeader,
      dominantOutcomeStabilityPercent: round(leaderStability * 100, 1),
      fragilityPercent: fragility,
      entropyNormalized: round(entropy, 3)
    },
    scoreScenarios: base.topScores,
    sampleInfluence: {
      observationsChecked: influence.length,
      mostInfluential: influence.slice(0, 3)
    },
    warnings,
    researchVerdict: verdict,
    guardrails: {
      calibrated: false,
      profitabilityProven: false,
      usesExternalData: false,
      bettingRecommendation: false,
      requiresWalkForwardValidation: true
    }
  };
}

module.exports = buildForecastResearch;
