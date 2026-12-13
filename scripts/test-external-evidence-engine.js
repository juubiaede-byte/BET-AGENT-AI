"use strict";
const assert = require("node:assert/strict");
const { buildExternalEvidence, eventMatchesFixture, normalizeTeamName } = require("../external-evidence-engine");
const kickoff = "2026-12-13T15:00:00.000Z";
const now = Date.parse("2026-12-13T12:00:00.000Z");
const rows = [
  { source_name:"AccuratePredict",source_item_id:"a1",event_name:"Arsenal FC vs AFC Bournemouth",event_start:kickoff,market:"1X2",selection:"1",probability:61,odds:1.7,published_at:"2026-12-13T08:00:00Z",status:"pending" },
  { source_name:"IndependentFeed",source_item_id:"b1",event_name:"Arsenal vs Bournemouth",event_start:kickoff,market:"1X2",selection:"1",probability:64,odds:1.6,published_at:"2026-12-13T09:00:00Z",status:"pending" },
  { source_name:"AccuratePredict",source_item_id:"a2",event_name:"Arsenal vs Bournemouth",event_start:kickoff,market:"1X2",selection:"2",probability:19,published_at:"2026-12-13T08:00:00Z",status:"pending" },
  { source_name:"OldSource",source_item_id:"old",event_name:"Arsenal vs Bournemouth",event_start:kickoff,market:"1X2",selection:"1",probability:90,published_at:"2026-12-10T08:00:00Z",status:"pending" },
  { source_name:"WrongFixture",source_item_id:"wrong",event_name:"Bournemouth vs Arsenal",event_start:kickoff,market:"1X2",selection:"1",probability:99,published_at:"2026-12-13T08:00:00Z",status:"pending" }
];
assert.equal(normalizeTeamName("Arsenal FC"),"arsenal");
assert.equal(eventMatchesFixture("Arsenal FC vs AFC Bournemouth","Arsenal","Bournemouth"),true);
const result=buildExternalEvidence({predictions:rows,home:"Arsenal",away:"Bournemouth",kickoff,now});
assert.equal(result.status,"observations_found");
assert.equal(result.observations.length,3);
assert.equal(result.independentSourceCount,2);
assert.equal(result.consensus.length,1);
assert.equal(result.consensus[0].selection,"1");
assert.equal(result.consensus[0].independentSources,2);
assert.equal(result.consensus[0].probabilityMean,62.5);
const single=buildExternalEvidence({predictions:[rows[0]],home:"Arsenal",away:"Bournemouth",kickoff,now});
assert.equal(single.consensus.length,0,"one source must not be presented as independent consensus");
const poll=buildExternalEvidence({polls:[{event_name:"Arsenal vs Bournemouth",question:"Who wins?",observed_at:"2026-12-13T10:00:00Z",total_votes:100,options:[{label:"Arsenal",votes:60,percentage:60}]}],home:"Arsenal",away:"Bournemouth",kickoff,now});
assert.equal(poll.polls.length,1);
assert.equal(poll.polls[0].totalVotes,100);
console.log("external evidence engine: tests passed");
