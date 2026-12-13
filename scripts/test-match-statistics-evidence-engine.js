"use strict";

const assert = require("node:assert/strict");
const {
  parseCsv,
  teamMatches,
  seasonCode,
  buildMatchStatisticsEvidence
} = require("../match-statistics-evidence-engine");

const header = "date,home,away,home_shots,away_shots,home_target,away_target,home_fouls,away_fouls,home_corners,away_corners,home_yellow,away_yellow,home_red,away_red";
const rows = [header];
for (let i = 1; i <= 5; i++) {
  const day = String(i).padStart(2, "0");
  rows.push(`2026-10-${day},Arsenal,Everton,10,8,4,3,8,9,${i + 3},${i + 1},1,2,0,0`);
  rows.push(`2026-10-${day},Chelsea,Brighton,12,9,5,4,7,10,6,${i + 2},2,1,0,0`);
}
rows.push("2026-10-10,Arsenal,Everton,99,99,99,99,99,99,99,99,9,9,9,9");
const csv = rows.join("\n");

const parsed = parseCsv(csv);
assert.equal(parsed.length, 11, "CSV parser must preserve all records");
assert.equal(parsed[0].home, "Arsenal");
assert.equal(teamMatches("Arsenal FC", "Arsenal"), true);
assert.equal(teamMatches("Brighton & Hove Albion FC", "Brighton"), true);
assert.equal(teamMatches("FC Internazionale Milano", "Inter"), true);
assert.equal(teamMatches("Stade Rennais FC 1901", "Rennes"), true);
assert.equal(teamMatches("1. FSV Mainz 05", "Mainz"), true);
assert.equal(seasonCode("2026-12-13T17:30:00Z"), "2627");
assert.equal(seasonCode("2027-03-01T12:00:00Z"), "2627");

const evidence = buildMatchStatisticsEvidence({
  fixture: {
    utcDate: "2026-10-10T17:00:00Z",
    competition: { code: "PL" },
    homeTeam: { name: "Arsenal FC" },
    awayTeam: { name: "Brighton & Hove Albion FC" }
  },
  csvText: csv,
  minimumSample: 5
});
assert.equal(evidence.status, "available");
assert.equal(evidence.metrics.corners.homeSample, 5);
assert.equal(evidence.metrics.corners.awaySample, 5);
assert.equal(evidence.metrics.corners.homeAverage, 6);
assert.equal(evidence.metrics.corners.awayAverage, 5);
assert.equal(evidence.metrics.corners.expectedTotal, 11);
assert.equal(evidence.metrics.corners.homeLatestDate, "2026-10-05");
assert.equal(evidence.metrics.corners.homeVenueSpecific, true);

const unsupported = buildMatchStatisticsEvidence({
  fixture: {
    utcDate: "2026-10-10T17:00:00Z",
    competition: { code: "UNKNOWN" },
    homeTeam: { name: "A" },
    awayTeam: { name: "B" }
  },
  csvText: csv
});
assert.equal(unsupported.status, "unsupported_competition");

const insufficient = buildMatchStatisticsEvidence({
  fixture: {
    utcDate: "2026-10-10T17:00:00Z",
    competition: { code: "PL" },
    homeTeam: { name: "Arsenal FC" },
    awayTeam: { name: "Unknown FC" }
  },
  csvText: csv
});
assert.equal(insufficient.status, "insufficient_history");
assert.equal(insufficient.metrics.corners.expectedTotal, null);

console.log("Match statistics evidence tests passed.");
