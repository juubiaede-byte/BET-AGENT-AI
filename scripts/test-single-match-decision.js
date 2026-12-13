"use strict";
const assert = require("node:assert/strict");
const { buildDecisionModel } = require("../single-match-decision-engine");

const valid = buildDecisionModel({
  expectedGoals: { home: 1.8, away: 0.9 },
  dataQuality: { homeMatches: 8, awayMatches: 8, homeVenueConfirmed: true, awayVenueConfirmed: true }
});
assert.equal(valid.status, "calculated");
const p = valid.probabilities;
assert.ok(Math.abs(p.homeWin + p.draw + p.awayWin - 100) < 0.2, "1X2 must total 100%");
assert.ok(valid.candidates.length >= 50, "The market catalogue must contain a broad set of calculated markets.");

const has = (market, selection) =>
  valid.candidates.some(item => item.market === market && item.selection === selection);
assert.ok(has("TOTAL_GOALS", "OVER_1.5"));
assert.ok(has("TOTAL_GOALS", "UNDER_1.5"));
assert.ok(has("TOTAL_GOALS", "OVER_2.5"));
assert.ok(has("DOUBLE_CHANCE", "1X"));
assert.ok(has("DNB", "HOME"));
assert.ok(valid.candidates.some(item => item.market.startsWith("ASIAN_HANDICAP_HOME_") && item.selection === "HOME"));
assert.ok(has("TEAM_GOALS_HOME", "OVER_1.5"));
assert.ok(has("TEAM_GOALS_HOME", "UNDER_1.5"));
assert.ok(has("TEAM_GOALS_AWAY", "OVER_1.5"));
assert.ok(has("TEAM_GOALS_AWAY", "UNDER_1.5"));
assert.ok(has("BTTS", "YES"));
assert.ok(has("BTTS", "NO"));
assert.ok(valid.unavailableMarkets.some(item => item.market === "CORNERS_TOTAL"));
assert.ok(valid.unavailableMarkets.some(item => item.market === "CORNERS_FIRST_HALF"));
assert.ok(valid.unavailableMarkets.some(item => item.market === "PLAYER_CARD"));
assert.ok(valid.unavailableMarkets.some(item => item.market === "HALF_TIME_RESULT"));

for (const candidate of valid.candidates) {
  assert.ok(Number.isFinite(candidate.probability), "Candidate probability must be numeric.");
  assert.ok(candidate.probability >= 0 && candidate.probability <= 100);
}

if (valid.decision.status === "recommended") {
  const pick = valid.decision.recommendation;
  assert.ok(pick.probability >= 65 && pick.probability <= 90);
  assert.notEqual(pick.primaryEligible, false, "A forbidden market must never be selected as the primary prediction.");
  assert.notEqual(pick.selection, "OVER_0.5");
  assert.notEqual(pick.selection, "UNDER_0.5");
  assert.ok(valid.candidates.some(item =>
    item.market === pick.market && item.selection === pick.selection && item.probability === pick.probability
  ));
} else {
  assert.equal(valid.decision.recommendation, null);
}

const insufficient = buildDecisionModel({
  expectedGoals: { home: 2.1, away: 1.0 },
  dataQuality: { homeMatches: 3, awayMatches: 5 }
});
assert.equal(insufficient.decision.status, "no_reliable_pick");
assert.equal(insufficient.decision.recommendation, null);

const invalid = buildDecisionModel({ expectedGoals: { home: -1, away: 1 } });
assert.equal(invalid.status, "insufficient_data");
assert.equal(invalid.decision.recommendation, null);

console.log("single-match decision engine: expanded catalogue tests passed");
