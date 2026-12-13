"use strict";

/*
 * HISTORICAL EVALUATION LAB
 * Uses only settled predictions already stored by BET AGENT AI.
 * No future information, no synthetic labels, no ROI claims.
 */
function clampProbability(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(1, n / 100));
}
function wilson(successes, total, z = 1.96) {
  if (!total) return null;
  const p = successes / total;
  const d = 1 + z * z / total;
  const center = (p + z * z / (2 * total)) / d;
  const margin = z * Math.sqrt((p * (1 - p) + z * z / (4 * total)) / total) / d;
  return { lower: round(Math.max(0, center - margin) * 100, 2), upper: round(Math.min(1, center + margin) * 100, 2), level: 0.95 };
}
function round(n, digits = 4) {
  const p = Math.pow(10, digits);
  return Math.round(n * p) / p;
}
function parseScore(value) {
  const match = String(value || "").match(/^(\d{1,2})\s*[-:]\s*(\d{1,2})$/);
  return match ? { home: Number(match[1]), away: Number(match[2]) } : null;
}
function scoreRows(rows) {
  const groups = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (row.market !== "1X2" || !["1", "X", "2"].includes(String(row.selection))) continue;
    const key = String(row.fixture_id || "") + "|" + String(row.match_start || "");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const observations = [];
  for (const group of groups.values()) {
    const bySelection = new Map(group.map(row => [String(row.selection), row]));
    if (!["1", "X", "2"].every(key => bySelection.has(key))) continue;
    const rows3 = ["1", "X", "2"].map(key => bySelection.get(key));
    if (!rows3.every(row => ["won", "lost"].includes(row.status))) continue;
    const score = parseScore(rows3.find(row => row.actual_selection)?.actual_selection);
    if (!score) continue;
    const actual = score.home > score.away ? 0 : score.home === score.away ? 1 : 2;
    const probs = rows3.map(row => clampProbability(row.probability));
    if (probs.some(value => value === null)) continue;
    const sum = probs.reduce((a, b) => a + b, 0);
    if (sum <= 0) continue;
    const normalized = probs.map(value => value / sum);
    const target = [0, 1, 2].map(index => index === actual ? 1 : 0);
    const brier = normalized.reduce((sumValue, value, index) => sumValue + Math.pow(value - target[index], 2), 0) / 3;
    const logLoss = -Math.log(Math.max(1e-15, normalized[actual]));
    const cumulativeForecast1 = normalized[0];
    const cumulativeForecast2 = normalized[0] + normalized[1];
    const cumulativeActual1 = actual <= 0 ? 1 : 0;
    const cumulativeActual2 = actual <= 1 ? 1 : 0;
    const rps = (Math.pow(cumulativeForecast1 - cumulativeActual1, 2) + Math.pow(cumulativeForecast2 - cumulativeActual2, 2)) / 2;
    observations.push({ fixtureId: rows3[0].fixture_id, matchStart: rows3[0].match_start, actual, probabilities: normalized, brier, logLoss, rps, correct: normalized.indexOf(Math.max(...normalized)) === actual });
  }
  return observations;
}
function calibration(observations, bins = 10) {
  const output = [];
  for (let outcome = 0; outcome < 3; outcome++) {
    const groups = Array.from({ length: bins }, (_, index) => ({ from: index / bins, to: (index + 1) / bins, count: 0, predicted: 0, observed: 0 }));
    for (const item of observations) {
      const p = item.probabilities[outcome];
      const index = Math.min(bins - 1, Math.floor(p * bins));
      const bucket = groups[index];
      bucket.count++;
      bucket.predicted += p;
      bucket.observed += item.actual === outcome ? 1 : 0;
    }
    output.push({ outcome: ["home", "draw", "away"][outcome], bins: groups.map(bucket => ({
      from: round(bucket.from, 2), to: round(bucket.to, 2), count: bucket.count,
      meanPredicted: bucket.count ? round(bucket.predicted / bucket.count, 4) : null,
      observedRate: bucket.count ? round(bucket.observed / bucket.count, 4) : null
    })) });
  }
  return output;
}
function evaluateHistoricalPredictions(rows) {
  const observations = scoreRows(rows);
  const n = observations.length;
  if (!n) return {
    status: "insufficient_data", sampleSize: 0,
    message: "Aucun ensemble complet de trois probabilités 1X2 réglées et vérifiables n'a été trouvé.",
    metrics: { brier: null, logLoss: null, rankedProbabilityScore: null, accuracy: null },
    calibration: [], limitations: ["Les prédictions incomplètes ou non réglées sont exclues.", "Aucune performance n'est déduite des seules sélections gagnantes."]
  };
  const correct = observations.filter(item => item.correct).length;
  return {
    status: n < 100 ? "small_sample" : "measured_sample",
    sampleSize: n,
    metrics: {
      brier: round(observations.reduce((s, x) => s + x.brier, 0) / n),
      logLoss: round(observations.reduce((s, x) => s + x.logLoss, 0) / n),
      rankedProbabilityScore: round(observations.reduce((s, x) => s + x.rps, 0) / n),
      accuracy: round(correct / n * 100, 2),
      accuracyWilson95: wilson(correct, n)
    },
    calibration: calibration(observations),
    period: {
      firstMatch: observations.map(x => x.matchStart).filter(Boolean).sort()[0] || null,
      lastMatch: observations.map(x => x.matchStart).filter(Boolean).sort().slice(-1)[0] || null
    },
    limitations: [
      "Évaluation limitée aux triplets 1X2 complets et réglés présents dans la table predictions.",
      "Les cotes de marché et les probabilités de clôture ne sont pas disponibles dans cette source.",
      "Un échantillon réduit ne permet pas de conclure à une supériorité prédictive."
    ]
  };
}
module.exports = { evaluateHistoricalPredictions, scoreRows };
