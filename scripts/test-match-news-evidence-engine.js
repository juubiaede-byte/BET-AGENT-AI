"use strict";
const assert = require("node:assert/strict");
const { buildMatchNewsEvidence, containsTeam } = require("../match-news-evidence-engine");
const kickoff = "2026-12-13T16:00:00.000Z";
const now = Date.parse("2026-12-13T12:00:00.000Z");
assert.equal(containsTeam("Arsenal confirm injury concern before Bournemouth match", "Arsenal FC"), true);
const articles = [
  {title:"Arsenal injury update: midfielder ruled out",description:"Arsenal prepare for the weekend.",source:"Example",publishedAt:"2026-12-12T10:00:00Z",link:"https://example.test/a"},
  {title:"AFC Bournemouth probable lineup and 4-3-3 formation",description:"Bournemouth expected to press high.",source:"Example2",publishedAt:"2026-12-12T11:00:00Z",link:"https://example.test/b"},
  {title:"Arsenal sign new sponsor",description:"Commercial update",source:"Example",publishedAt:"2026-12-12T10:00:00Z",link:"https://example.test/c"},
  {title:"Arsenal injury update",description:"Arsenal",source:"Old",publishedAt:"2026-11-01T10:00:00Z",link:"https://example.test/old"},
  {title:"Arsenal injury update",description:"Arsenal",source:"Future",publishedAt:"2026-12-13T17:00:00Z",link:"https://example.test/future"},
  {title:"Chelsea injury update",description:"Chelsea",source:"Other",publishedAt:"2026-12-12T10:00:00Z",link:"https://example.test/other"}
];
const result = buildMatchNewsEvidence({articles,home:"Arsenal FC",away:"AFC Bournemouth",kickoff,now});
assert.equal(result.status,"observations_found");
assert.equal(result.observations.length,2);
assert.deepEqual(result.observations.map(x=>x.category).sort(),["injury","lineup"]);
assert.ok(result.observations.every(x=>x.verification==="unverified"));
assert.equal(result.coverage.injury,1);
const empty = buildMatchNewsEvidence({articles:[],home:"Arsenal",away:"Bournemouth",kickoff,now});
assert.equal(empty.status,"no_verified_news_signal");
console.log("match news evidence engine: tests passed");
