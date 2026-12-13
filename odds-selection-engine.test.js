"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { chooseOddsAwareDecision, normalizeOddsRows } = require("./odds-selection-engine");

test("collecte les cotes à partir de 1.25 mais ne sélectionne jamais sous 1.40", () => {
  const rows = normalizeOddsRows([
    { market: "1X2", selection: "1", odds: 2.8, bookmaker: "Book A" },
    { market: "TOTAL_GOALS", selection: "OVER_4.5", odds: 1.6 },
    { market: "CORNERS_TOTAL", selection: "OVER_4.5", odds: 1.25 }
  ]);
  assert.equal(rows.length, 2);
});

test("choisit un marché cohérent avec cote supérieure à 1.40 et avantage positif", () => {
  const candidates = [
    { market: "1X2", selection: "1", probability: 68, primaryEligible: true, label: "V1" },
    { market: "TOTAL_GOALS", selection: "OVER_4.5", probability: 54, primaryEligible: true, label: "Plus de buts" },
    { market: "CORNERS_TOTAL", selection: "OVER_4.5", probability: 82, primaryEligible: true, label: "Corners" }
  ];
  const result = chooseOddsAwareDecision(candidates, { odds: [
    { market: "1X2", selection: "1", odds: 2.8, bookmaker: "Book A" },
    { market: "TOTAL_GOALS", selection: "OVER_4.5", odds: 1.6, bookmaker: "Book A" },
    { market: "CORNERS_TOTAL", selection: "OVER_4.5", odds: 1.2, bookmaker: "Book A" }
  ]});
  assert.equal(result.recommendation.label, "V1");
  assert.equal(result.recommendation.odds, 2.8);
  assert.equal(result.candidates.find(x => x.market === "CORNERS_TOTAL").oddsStatus, "comparison_only");
});

test("aucune sélection si aucune cote correspondante ou avantage positif", () => {
  const result = chooseOddsAwareDecision([
    { market: "1X2", selection: "1", probability: 68, primaryEligible: true }
  ], { odds: [] });
  assert.equal(result.recommendation, null);
});
