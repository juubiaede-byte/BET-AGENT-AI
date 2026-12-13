"use strict";

/* Seeded Monte Carlo cross-check of the independent Poisson score model. */
function hashSeed(value) {
  let hash = 2166136261;
  for (const char of String(value)) { hash ^= char.charCodeAt(0); hash = Math.imul(hash, 16777619); }
  return hash >>> 0;
}
function seededRandom(seed) {
  let state = seed >>> 0;
  return function() {
    state += 0x6D2B79F5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function samplePoisson(lambda, random) {
  const limit = Math.exp(-lambda);
  let product = 1, count = 0;
  do { count++; product *= random(); } while (product > limit && count < 100);
  return count - 1;
}
function runMonteCarlo({ expectedGoals, simulations = 10000 } = {}) {
  const home = Number(expectedGoals && expectedGoals.home);
  const away = Number(expectedGoals && expectedGoals.away);
  const count = Math.max(1000, Math.min(50000, Math.floor(Number(simulations) || 10000)));
  if (!Number.isFinite(home) || !Number.isFinite(away) || home <= 0 || away <= 0 || home > 8 || away > 8) {
    return { status: "input_unavailable", simulations: 0, probabilities: null, reason: "Taux de buts attendus invalides." };
  }
  const random = seededRandom(hashSeed(home.toFixed(5) + "|" + away.toFixed(5) + "|" + count));
  let hWins = 0, draws = 0, aWins = 0, over25 = 0, btts = 0;
  const scores = new Map();
  for (let i = 0; i < count; i++) {
    const h = samplePoisson(home, random), a = samplePoisson(away, random);
    if (h > a) hWins++; else if (h === a) draws++; else aWins++;
    if (h + a >= 3) over25++;
    if (h > 0 && a > 0) btts++;
    const key = h + "-" + a;
    scores.set(key, (scores.get(key) || 0) + 1);
  }
  const pct = value => Math.round(value / count * 10000) / 100;
  return {
    status: "simulated",
    method: "Échantillonnage de Poisson indépendant avec générateur pseudo-aléatoire à graine reproductible.",
    simulations: count,
    probabilities: { homeWin: pct(hWins), draw: pct(draws), awayWin: pct(aWins), over25: pct(over25), btts: pct(btts) },
    topScores: [...scores.entries()].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([score,n])=>({ score, probability: pct(n) })),
    reproducible: true,
    warning: "Une simulation vérifie la cohérence numérique du modèle supposé ; elle ne corrige pas les hypothèses ni les données d'entrée."
  };
}
module.exports = { runMonteCarlo };
