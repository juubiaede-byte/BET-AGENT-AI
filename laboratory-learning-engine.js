"use strict";

const MIN_RELIABLE_SAMPLE = 20;
function arr(value) { return Array.isArray(value) ? value : []; }
function num(value) { const n = Number(value); return Number.isFinite(n) ? n : null; }
function pct(value) { return value === null ? null : Number(value.toFixed(1)); }
function probabilityBand(value) {
  if (value < 40) return "<40";
  if (value < 50) return "40-49";
  if (value < 60) return "50-59";
  if (value < 70) return "60-69";
  if (value < 80) return "70-79";
  return "80+";
}
function summarize(rows, keyName) {
  const groups = new Map();
  for (const row of rows) {
    const key = String(row[keyName] || "INCONNU").trim().slice(0, 80) || "INCONNU";
    if (!groups.has(key)) groups.set(key, { key, settled: 0, won: 0, lost: 0, probabilityTotal: 0, probabilityCount: 0 });
    const g = groups.get(key);
    g.settled++;
    if (String(row.status).toLowerCase() === "won") g.won++; else g.lost++;
    const p = num(row.probability);
    if (p !== null && p >= 0 && p <= 100) { g.probabilityTotal += p; g.probabilityCount++; }
  }
  return [...groups.values()].map(g => {
    const hitRate = g.settled ? g.won / g.settled * 100 : null;
    const meanProbability = g.probabilityCount ? g.probabilityTotal / g.probabilityCount : null;
    return {
      [keyName === "market" ? "market" : "probabilityBand"]: g.key,
      settled: g.settled, won: g.won, lost: g.lost,
      hitRatePercent: pct(hitRate),
      meanModelProbability: pct(meanProbability),
      calibrationGap: hitRate === null || meanProbability === null ? null : pct(hitRate - meanProbability),
      evidence: g.settled >= MIN_RELIABLE_SAMPLE ? "sample_suffisant_pour_examen" : "echantillon_insuffisant"
    };
  }).sort((a,b) => b.settled - a.settled);
}
function buildLearningProfile(predictions, previous = null) {
  const settled = arr(predictions).filter(row => ["won", "lost"].includes(String(row.status || "").toLowerCase()));
  const won = settled.filter(row => String(row.status).toLowerCase() === "won").length;
  const lost = settled.length - won;
  const overallHitRate = settled.length ? won / settled.length * 100 : null;
  const byMarket = summarize(settled, "market");
  const byProbabilityBand = summarize(settled.map(row => {
    const p = num(row.probability);
    return {...row, probabilityBand: p === null ? "non_renseigne" : probabilityBand(p)};
  }), "probabilityBand");
  const findings = [];
  for (const segment of byMarket) {
    if (segment.settled < MIN_RELIABLE_SAMPLE) continue;
    if (segment.calibrationGap !== null && segment.calibrationGap <= -8) {
      findings.push({ type: "calibration_review", segment: segment.market, sample: segment.settled,
        observation: "Le taux observé est inférieur d'au moins 8 points à la probabilité moyenne annoncée.",
        status: "a_examiner", automaticChange: false });
    }
    if (overallHitRate !== null && segment.hitRatePercent !== null && segment.hitRatePercent <= overallHitRate - 10) {
      findings.push({ type: "market_review", segment: segment.market, sample: segment.settled,
        observation: "Ce marché est inférieur d'au moins 10 points au taux global historique.",
        status: "a_examiner", automaticChange: false });
    }
  }
  const priorSettled = num(previous && previous.totalSettled);
  return {
    generatedAt: new Date().toISOString(),
    minimumReliableSample: MIN_RELIABLE_SAMPLE,
    totalSettled: settled.length, won, lost,
    overallHitRatePercent: pct(overallHitRate),
    previousSnapshotSettled: priorSettled,
    newSettledSincePreviousSnapshot: priorSettled === null ? null : Math.max(0, settled.length - priorSettled),
    byMarket, byProbabilityBand,
    findings: findings.slice(0, 12),
    safeguards: {
      historicalPredictionsImmutable: true,
      liveStrategyAutoModification: false,
      minimumSampleRequired: MIN_RELIABLE_SAMPLE,
      proposalsRequireOfflineBacktest: true
    }
  };
}
function sanitizeImprovementProposals(value) {
  return arr(value).slice(0, 8).map((item, index) => {
    const p = item && typeof item === "object" ? item : {};
    const clean = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
    return {
      id: "glm-proposal-" + (index + 1),
      title: clean(p.title, 120),
      problem: clean(p.problem, 300),
      hypothesis: clean(p.hypothesis, 350),
      testPlan: clean(p.testPlan, 500),
      targetMetric: clean(p.targetMetric, 120),
      risk: clean(p.risk, 250),
      status: "proposee",
      requiresOfflineBacktest: true,
      autoApplied: false
    };
  }).filter(p => p.title && p.hypothesis && p.testPlan);
}
module.exports = { MIN_RELIABLE_SAMPLE, buildLearningProfile, sanitizeImprovementProposals };
