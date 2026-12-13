"use strict";
const assert = require("node:assert/strict");
const { normalizeProviderMatches, cleanName } = require("../football-provider-normalizer");

assert.equal(cleanName("Paris Saint-Germain FC"), "paris saint germain");

const result = normalizeProviderMatches([
  {
    provider: "BSD", status: "available",
    data: { events: [{
      id: 101, homeTeam: { name: "Paris Saint-Germain" },
      awayTeam: { name: "Olympique Marseille" },
      utcDate: "2026-12-13T19:00:00Z", competition: { name: "Ligue 1" }
    }] }
  },
  {
    provider: "Skorbot", status: "available",
    data: { matches: [{
      id: "sk-55", home_team: { name: "Paris Saint-Germain FC" },
      away_team: { name: "Olympique Marseille" },
      start_time: "2026-12-13T20:00:00Z"
    }] }
  },
  {
    provider: "GOAL API", status: "available",
    data: { data: [{
      id: "goal-7", homeTeam: { name: "Paris Saint-Germain" },
      awayTeam: { name: "Olympique Marseille" },
      kickoffUtc: "2026-12-13T19:30:00Z"
    }] }
  },
  {
    provider: "PitchAPI", status: "available",
    data: { matches: [{
      id: "pitch-8", home_team: { name: "Paris Saint-Germain" },
      away_team: { name: "Olympique Marseille" },
      time_utc: "2026-12-13T20:45:00Z"
    }] }
  },
  {
    provider: "Highlightly", status: "available",
    data: { data: [{
      id: 9, homeTeam: { name: "Paris Saint-Germain" },
      awayTeam: { name: "Olympique Marseille" },
      date: "2026-12-13T21:00:00Z",
      league: { name: "Ligue 1" },
      state: { description: "Not started", score: { current: "0 - 0" } }
    }] }
  },
  {
    provider: "SportScore", status: "available",
    data: { matches: [{
      id: "other", homeTeam: { name: "Paris Saint-Germain" },
      awayTeam: { name: "Olympique Marseille" },
      utcDate: "2026-12-14T01:00:00Z"
    }] }
  },
  {
    provider: "PlayerElo", status: "available",
    data: { players: [{ id: 1, name: "Player" }] }
  }
], "2026-12-13");

assert.equal(result.count, 2);
assert.equal(result.matchedAcrossProviders, 1);
const matched = result.matches.find(match => match.providerCount === 2);
assert.ok(matched);
assert.deepEqual(matched.providers.sort(), ["BSD", "GOAL API", "Highlightly", "PitchAPI", "Skorbot"]);
assert.equal(matched.matchQuality, "strong_multi_provider_match");
assert.equal(matched.competition, "Ligue 1");
assert.equal(matched.sourceObservations.length, 5);
assert.ok(!result.matches.some(match => match.providers.includes("PlayerElo")));

const noTime = normalizeProviderMatches([
  { provider: "A", status: "available", data: [{ id: 1, home: "A", away: "B", date: "2026-12-13" }] },
  { provider: "B", status: "available", data: [{ id: 2, home: "A", away: "B", date: "2026-12-13" }] }
], "2026-12-13");
assert.equal(noTime.count, 2, "Date without kickoff must not create a cross-provider match.");
console.log("Football provider normalizer tests passed.");
