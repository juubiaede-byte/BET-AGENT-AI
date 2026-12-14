"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { toDecimalOdds, findExactEvent, normalizeEventOdds, sportForCompetition } = require("./therundown-odds-provider");

test("convertit correctement les cotes américaines en décimales", () => {
  assert.equal(toDecimalOdds(150), 2.5);
  assert.equal(toDecimalOdds(-200), 1.5);
  assert.equal(toDecimalOdds(0), null);
});
test("reconnaît les compétitions documentées sans inventer d'identifiant", () => {
  assert.equal(sportForCompetition("Premier League").id, 11);
  assert.equal(sportForCompetition("Ligue 1").id, 12);
  assert.equal(sportForCompetition("Competition inconnue"), null);
});
test("ne rapproche un événement que si les équipes et l'horaire concordent", () => {
  const kickoff = "2026-12-14T20:00:00.000Z";
  const events = [{ event_id: "e1", event_date: kickoff, teams: [{ name: "Paris Saint-Germain" }, { name: "Olympique Lyonnais" }] }];
  assert.equal(findExactEvent(events, "Paris Saint-Germain", "Olympique Lyonnais", kickoff).event_id, "e1");
  assert.equal(findExactEvent(events, "Paris Saint-Germain", "Marseille", kickoff), null);
});
test("normalise les lignes 1X2 et totaux, et exclut les prix sous 1,20", () => {
  const event = { event_id: "e1", markets: [
    { market_id: 1, participants: [
      { name: "Paris Saint-Germain", lines: [{ value: "0", prices: { "19": { price: -150 } } }] },
      { name: "Draw", lines: [{ value: "0", prices: { "19": { price: 250 } } }] },
      { name: "Olympique Lyonnais", lines: [{ value: "0", prices: { "19": { price: 400 } } }] }
    ]},
    { market_id: 3, participants: [
      { name: "Over", lines: [{ value: "2.5", prices: { "19": { price: -500 } } }] },
      { name: "Under", lines: [{ value: "2.5", prices: { "19": { price: 110 } } }] }
    ]}
  ]};
  const rows = normalizeEventOdds(event, "Paris Saint-Germain", "Olympique Lyonnais");
  assert.equal(rows.length, 5);
  assert.ok(rows.every(row => row.odds >= 1.2));
  assert.ok(rows.some(row => row.market === "TOTAL_GOALS" && row.selection === "OVER_2.5"));
});
