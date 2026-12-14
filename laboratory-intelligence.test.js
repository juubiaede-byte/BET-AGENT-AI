"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { buildCandidates, buildCoupon, evaluateHistory } = require("./laboratory-intelligence");

const NOW = Date.UTC(2026, 11, 14, 10, 0, 0);
function fixture(candidate, kickoffOffsetHours = 2) {
  return {
    fixture_id: "football-data:100",
    home_team: "Home FC",
    away_team: "Away FC",
    match_start: new Date(NOW + kickoffOffsetHours * 3600000).toISOString(),
    analysis: {
      bookmakerOdds: { source: "TheRundown", collectedAt: new Date(NOW - 60000).toISOString() },
      data: { homeTeamHomeMatches: 6, awayTeamAwayMatches: 5 },
      dataQuality: {},
      providerHubEvidence: { providerCount: 2, conflicts: [] },
      marketCandidates: [candidate]
    }
  };
}
function candidate(probability, odds, extra = {}) {
  return {
    market: "TOTAL_GOALS", selection: "OVER_2.5", line: 2.5,
    label: "Plus de 2,5 buts", probability, odds, bestOdds: odds,
    primaryEligible: true,
    bookmakerQuotes: [{ odds, bookmaker: "Bookmaker A", source: "TheRundown", observedAt: new Date(NOW - 60000).toISOString() }],
    ...extra
  };
}

test("le laboratoire ne retient que les cotes strictement >1,80 avec espérance positive et preuve fraîche", () => {
  const rows = [
    fixture(candidate(60, 1.81)),
    { ...fixture(candidate(90, 1.80)), fixture_id: "football-data:100-exact" },
    { ...fixture(candidate(55, 1.81)), fixture_id: "football-data:101" },
    { ...fixture(candidate(65, 1.7)), fixture_id: "football-data:102" },
    { ...fixture(candidate(70, 2.0, { bookmakerQuotes: [{ odds: 2, bookmaker: "A", source: "TheRundown", observedAt: new Date(NOW - 20 * 3600000).toISOString() }] })), fixture_id: "football-data:103" }
  ];
  const result = buildCandidates(rows, NOW);
  assert.equal(result.length, 1);
  assert.equal(result[0].odds, 1.81);
  assert.equal(result[0].fixtureId, "football-data:100");
});

test("le Coupon du jour applique strictement probabilité >70% et cote >=1,30", () => {
  const rows = [
    fixture(candidate(70, 1.5)),
    { ...fixture(candidate(70.1, 1.3)), fixture_id: "football-data:201" },
    { ...fixture(candidate(85, 1.29)), fixture_id: "football-data:202" }
  ];
  const result = buildCoupon(rows, NOW);
  assert.equal(result.length, 1);
  assert.equal(result[0].fixtureId, "football-data:201");
});

test("l'audit historique calcule les résultats réglés sans compter les pending", () => {
  const result = evaluateHistory([
    { status: "won", market: "1X2", probability: 60 },
    { status: "lost", market: "1X2", probability: 55 },
    { status: "pending", market: "BTTS", probability: 70 }
  ]);
  assert.equal(result.settled, 2);
  assert.equal(result.won, 1);
  assert.equal(result.lost, 1);
  assert.equal(result.hitRatePercent, 50);
});
