"use strict";

/* Transparent model disagreement diagnostics; missing models stay missing. */
function finite(value) { const n = Number(value); return Number.isFinite(n) ? n : null; }
function normalize(values) {
  const clean = values.map(finite);
  if (clean.some(v => v === null || v < 0)) return null;
  const sum = clean.reduce((a, b) => a + b, 0);
  return sum > 0 ? clean.map(v => v / sum) : null;
}
function jsDivergence(a, b) {
  const middle = a.map((v, i) => (v + b[i]) / 2);
  const kl = (p, q) => p.reduce((sum, value, i) => value > 0 ? sum + value * Math.log(value / Math.max(q[i], 1e-15)) : sum, 0);
  return (kl(a, middle) + kl(b, middle)) / 2;
}
function buildModelDisagreement(analysis) {
  const models = [];
  const base = analysis && analysis.probabilities;
  if (base) {
    const vector = normalize([base.homeWin, base.draw, base.awayWin]);
    if (vector) models.push({ name: "poisson_baseline", probabilities: vector, source: "analysis.probabilities" });
  }
  const research = analysis && analysis.forecastResearch && analysis.forecastResearch.probabilities;
  if (research) {
    const vector = normalize([research.homeWin, research.draw, research.awayWin]);
    if (vector) models.push({ name: "forecast_research", probabilities: vector, source: "analysis.forecastResearch" });
  }
  const atlas = analysis && analysis.outcomeBasinAtlas && analysis.outcomeBasinAtlas.center && analysis.outcomeBasinAtlas.center.probabilities;
  const monte = analysis && analysis.monteCarlo && analysis.monteCarlo.probabilities;
  if (monte) {
    const vector = normalize([monte.homeWin, monte.draw, monte.awayWin]);
    if (vector) models.push({ name: "monte_carlo", probabilities: vector, source: "analysis.monteCarlo" });
  }
  if (atlas) {
    const vector = normalize([atlas.home, atlas.draw, atlas.away]);
    if (vector) models.push({ name: "atlas_center", probabilities: vector, source: "analysis.outcomeBasinAtlas.center" });
  }
  const pairs = [];
  for (let i = 0; i < models.length; i++) for (let j = i + 1; j < models.length; j++) {
    const a = models[i].probabilities, b = models[j].probabilities;
    pairs.push({
      models: [models[i].name, models[j].name],
      totalVariation: Math.round(0.5 * a.reduce((sum, value, k) => sum + Math.abs(value - b[k]), 0) * 10000) / 10000,
      jensenShannon: Math.round(jsDivergence(a, b) * 10000) / 10000
    });
  }
  const maxDivergence = pairs.length ? Math.max(...pairs.map(pair => pair.totalVariation)) : null;
  // Les quatre sorties sont calculées à partir du même socle de forme/buts attendus.
  // Poisson, Monte-Carlo et Atlas ne constituent donc pas trois confirmations indépendantes.
  const sharedInputModels = models.map(model => model.name);
  const independenceAssessment = {
    status: models.length ? "shared_inputs" : "not_available",
    effectiveIndependentFamilies: models.length ? 1 : 0,
    sharedInputModels,
    independentExternalBenchmarks: 0,
    note: "Les moteurs partagent les mêmes historiques et/ou les mêmes buts attendus. Leur proximité mesure la stabilité numérique, pas un consensus de sources indépendantes."
  };
  return {
    status: models.length < 2 ? "insufficient_models" : "compared",
    models,
    pairs,
    disagreement: maxDivergence === null ? "not_available" : maxDivergence >= 0.20 ? "high" : maxDivergence >= 0.10 ? "moderate" : "low",
    maxTotalVariation: maxDivergence,
    independenceAssessment,
    marketBenchmark: "unavailable",
    warning: "Accord entre moteurs non indépendants : aucune cote de marché ni confirmation externe indépendante n'est disponible dans cette comparaison."
  };
}
module.exports = { buildModelDisagreement };
