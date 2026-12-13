"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { chooseOddsAwareDecision, normalizeOddsRows, MIN_COLLECTED_ODDS, MIN_PRIMARY_ODDS } = require("./odds-selection-engine");

test("collecte les cotes à partir de 1.20 inclus", () => {
  const rows = normalizeOddsRows([
    { market: "1X2", selection: "1", odds: 2.8, bookmaker: "Book A" },
    { market: "TOTAL_GOALS", selection: "OVER_2.5", odds: 1.6 },
    { market: "CORNERS_TOTAL", selection: "OVER_4.5", odds: 1.2 },
    { market: "BTTS", selection: "YES", odds: 1.19 }
  ]);
  assert.equal(MIN_COLLECTED_ODDS, 1.2);
  assert.equal(MIN_PRIMARY_ODDS, 1.2);
  assert.equal(rows.length, 3);
  assert.ok(rows.every(row => row.odds >= 1.2));
});

test("les cotes chiffrent les marchés sans créer leur probabilité", () => {
  const candidates = [
    { market: "1X2", selection: "1", probability: 68, primaryEligible: true, label: "V1" },
    { market: "TOTAL_GOALS", selection: "OVER_2.5", probability: 54, primaryEligible: true, label: "Plus de 2,5 buts" },
    { market: "BTTS", selection: "YES", probability: 59, primaryEligible: true, label: "Les deux marquent" }
  ];
  const result = chooseOddsAwareDecision(candidates, { odds: [
    { market: "1X2", selection: "1", odds: 2.8, bookmaker: "Book A" },
    { market: "TOTAL_GOALS", selection: "OVER_2.5", odds: 1.6, bookmaker: "Book A" },
    { market: "BTTS", selection: "YES", odds: 1.19, bookmaker: "Book A" }
  ]});
  assert.equal(result.candidates.filter(x => Number(x.odds) >= 1.2).length, 2);
  assert.equal(result.candidates.find(x => x.label === "Plus de 2,5 buts").probability, 54);
  assert.equal(result.candidates.find(x => x.label === "Les deux marquent").odds, null);
  assert.equal(result.recommendation.label, "V1");
});

test("une cote de 1.20 peut être sélectionnée si l'analyse indique un avantage positif", () => {
  const result = chooseOddsAwareDecision([
    { market: "1X2", selection: "1", probability: 90, primaryEligible: true, label: "V1" }
  ], { odds: [{ market: "1X2", selection: "1", odds: 1.2, bookmaker: "Book A" }] });
  assert.equal(result.recommendation.odds, 1.2);
});

test("le classement principal ne dépend pas de la cote ou de la value", () => {
  const result = chooseOddsAwareDecision([
    { market: "1X2", selection: "1", probability: 68, primaryEligible: true, label: "V1" },
    { market: "TOTAL_GOALS", selection: "UNDER_2.5", probability: 75, primaryEligible: true, label: "Moins de 2,5 buts" }
  ], { odds: [
    { market: "1X2", selection: "1", odds: 2.8, bookmaker: "Book A" },
    { market: "TOTAL_GOALS", selection: "UNDER_2.5", odds: 1.2, bookmaker: "Book A" }
  ]});
  assert.equal(result.recommendation.label, "Moins de 2,5 buts");
  assert.equal(result.recommendation.odds, 1.2);
});

test("aucune sélection si aucune cote correspondante ou avantage positif", () => {
  const result = chooseOddsAwareDecision([
    { market: "1X2", selection: "1", probability: 68, primaryEligible: true }
  ], { odds: [] });
  assert.equal(result.recommendation, null);
});
