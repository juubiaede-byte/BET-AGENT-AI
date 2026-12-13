"use strict";
const assert = require("node:assert/strict");
const { buildDecisionModel } = require("../single-match-decision-engine");

const valid = buildDecisionModel({
  expectedGoals: { home: 1.8, away: 0.9 },
  dataQuality: { homeMatches: 5, awayMatches: 5, homeVenueConfirmed: true, awayVenueConfirmed: true }
});
assert.equal(valid.status, "calculated");
const p = valid.probabilities;
assert.ok(Math.abs(p.homeWin + p.draw + p.awayWin - 100) < 0.2, "1X2 must total 100%");
assert.ok(valid.candidates.length >= 30);
assert.ok(valid.candidates.some(item => item.market === "TOTAL_GOALS" && item.selection === "UNDER_4.5"));
assert.ok(valid.candidates.some(item => item.market === "TOTAL_GOALS" && item.selection === "OVER_0.5"));
assert.ok(valid.candidates.some(item => item.market === "DOUBLE_CHANCE" && item.selection === "1X"));
assert.ok(valid.candidates.some(item => item.market === "TEAM_GOALS_HOME" && item.selection === "OVER_0.5"));
assert.equal(valid.candidates[0].probability, Math.max(...valid.candidates.map(item => item.probability)));
if (valid.decision.status === "recommended") {
  assert.ok(valid.decision.recommendation.probability >= 65);
  assert.equal(valid.decision.recommendation.market, valid.candidates[0].market);
  assert.equal(valid.decision.recommendation.selection, valid.candidates[0].selection);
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
console.log("single-match decision engine: tests passed");
