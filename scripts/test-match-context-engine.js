"use strict";
const assert = require("node:assert/strict");
const { buildContextualAdjustment, h2hSignal, pointsPerGame } = require("../match-context-engine");

assert.equal(pointsPerGame({ points: 30, playedGames: 10 }), 3);
assert.equal(pointsPerGame({ points: 30, playedGames: 0 }), null);

const now = Date.parse("2026-12-13T12:00:00Z");
const matches = [
  { status:"FINISHED", utcDate:"2026-11-01T12:00:00Z", homeTeam:{id:1}, awayTeam:{id:2}, score:{fullTime:{home:2,away:0}} },
  { status:"FINISHED", utcDate:"2026-09-01T12:00:00Z", homeTeam:{id:2}, awayTeam:{id:1}, score:{fullTime:{home:1,away:1}} },
  { status:"FINISHED", utcDate:"2026-05-01T12:00:00Z", homeTeam:{id:1}, awayTeam:{id:2}, score:{fullTime:{home:0,away:1}} }
];
const h2h = h2hSignal(matches, 1, 2, now);
assert.equal(h2h.used, true);
assert.equal(h2h.sample, 3);
assert.ok(h2h.signal > 0, "home side should have a positive H2H points signal");

const drawOnly = h2hSignal([
  { status:"FINISHED", utcDate:"2026-11-01T12:00:00Z", homeTeam:{id:1}, awayTeam:{id:2}, score:{fullTime:{home:1,away:1}} },
  { status:"FINISHED", utcDate:"2026-10-01T12:00:00Z", homeTeam:{id:2}, awayTeam:{id:1}, score:{fullTime:{home:0,away:0}} },
  { status:"FINISHED", utcDate:"2026-09-01T12:00:00Z", homeTeam:{id:1}, awayTeam:{id:2}, score:{fullTime:{home:2,away:2}} }
], 1, 2, now);
assert.equal(drawOnly.signal, 0, "draws must award one point to each side");

const result = buildContextualAdjustment({
  expectedGoals:{home:1.6,away:1.1},
  standings:{home:{position:2,points:30,playedGames:10},away:{position:10,points:15,playedGames:10}},
  headToHead:{matches},
  rest:{homeDays:6,awayDays:3},
  homeTeamId:1,awayTeamId:2,now
});
assert.equal(result.applied,true);
assert.ok(result.adjustedExpectedGoals.home > result.baseExpectedGoals.home);
assert.ok(result.adjustedExpectedGoals.away < result.baseExpectedGoals.away);
assert.ok(result.adjustedExpectedGoals.home <= 6 && result.adjustedExpectedGoals.away <= 6);

const noContext = buildContextualAdjustment({expectedGoals:{home:1.5,away:1.2}});
assert.equal(noContext.applied,false);
assert.deepEqual(noContext.adjustedExpectedGoals,{home:1.5,away:1.2});
console.log("match context engine: tests passed");
