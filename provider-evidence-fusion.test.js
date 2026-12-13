"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { buildProviderFusion } = require("./provider-evidence-fusion");
const { cleanName } = require("./football-provider-normalizer");

const fixture = {
  homeTeam: { name: "FC Porto" },
  awayTeam: { name: "Estrela da Amadora" },
  utcDate: "2026-12-14T20:00:00.000Z"
};

function makeCollection(overrides = {}) {
  return {
    date: "2026-12-14",
    cached: false,
    providers: [
      { provider: "BSD", configured: true, status: "available", data: {} },
      { provider: "PitchAPI", configured: true, status: "available", data: {} },
      { provider: "Bet Better", configured: true, status: "available", data: {} },
      { provider: "PlayerElo", configured: true, status: "available", data: {} },
      { provider: "Highlightly", configured: false, status: "empty", data: null }
    ],
    normalizedMatches: {
      matches: [{
        home: "FC Porto",
        away: "Estrela da Amadora",
        homeKey: cleanName("FC Porto"),
        awayKey: cleanName("Estrela da Amadora"),
        kickoff: "2026-12-14T20:00:00.000Z",
        providers: ["BSD", "PitchAPI"],
        sourceObservations: [
          { provider: "BSD", sourceId: "1", kickoff: "2026-12-14T20:00:00.000Z", competition: "Primeira Liga", status: "SCHEDULED", evidence: { markets: ["1X2"] } },
          { provider: "PitchAPI", sourceId: "2", kickoff: "2026-12-14T20:10:00.000Z", competition: "Primeira Liga", status: "scheduled", evidence: { xg: { home: 1.4, away: 0.8 } } }
        ]
      }]
    },
    ...overrides
  };
}

test("fusionne une rencontre corroborée et classe les rôles des fournisseurs", () => {
  const result = buildProviderFusion({ fixture, collection: makeCollection(), normalizeName: cleanName });
  assert.equal(result.status, "multi_provider_match");
  assert.equal(result.providerCount, 2);
  assert.equal(result.collectionSummary.availableCollectorCount, 2);
  assert.equal(result.providerStatuses.find(x => x.provider === "PlayerElo").role, "player_data");
  assert.equal(result.observations.length, 2);
  assert.equal(result.conflicts.length, 0);
});

test("signale les écarts de coup d'envoi et de score sans les masquer", () => {
  const collection = makeCollection();
  const observations = collection.normalizedMatches.matches[0].sourceObservations;
  observations[1].kickoff = "2026-12-14T20:50:00.000Z";
  observations[1].score = { home: 1, away: 0 };
  observations[0].score = { home: 0, away: 0 };
  const result = buildProviderFusion({ fixture, collection, normalizeName: cleanName });
  assert.equal(result.status, "matched_with_conflicts");
  assert.deepEqual(result.conflicts.map(x => x.type).sort(), ["kickoff_time", "score"]);
});

test("refuse d'attribuer un flux dont le coup d'envoi est trop éloigné", () => {
  const collection = makeCollection();
  collection.normalizedMatches.matches[0].kickoff = "2026-12-15T02:00:00.000Z";
  const result = buildProviderFusion({ fixture, collection, normalizeName: cleanName });
  assert.equal(result.status, "no_matching_provider_fixture");
  assert.equal(result.providerCount, 0);
});

test("borne les observations envoyées au moteur de contrôle", () => {
  const collection = makeCollection();
  collection.normalizedMatches.matches[0].sourceObservations = Array.from({ length: 12 }, (_, index) => ({
    provider: "BSD", sourceId: String(index), kickoff: fixture.utcDate, evidence: { payload: "x".repeat(2000) }
  }));
  const result = buildProviderFusion({ fixture, collection, normalizeName: cleanName });
  assert.equal(result.observations.length, 8);
  assert.ok(result.observations[0].evidencePreview.length <= 800);
});
