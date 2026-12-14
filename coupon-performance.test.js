"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {normalizePick,evaluatePick,summarizeLedger}=require("./coupon-performance");

const base={
  fixtureId:"football-data:123",home:"Home FC",away:"Away FC",
  kickoff:"2026-12-14T18:00:00.000Z",market:"TOTAL_GOALS",selection:"OVER_2.5",line:2.5,
  label:"Plus de 2,5 buts",probability:75,odds:1.5,bookmaker:"Book A",source:"TheRundown",
  observedAt:"2026-12-14T10:00:00.000Z"
};

test("le suivi n'enregistre que les sélections validées avant le coup d'envoi avec cote sourcée",()=>{
  const valid=normalizePick(base,"coupon_du_jour","2026-12-14T11:00:00.000Z");
  assert.ok(valid);
  assert.equal(valid.status,"pending");
  assert.equal(normalizePick({...base,probability:70},"coupon_du_jour","2026-12-14T11:00:00.000Z"),null);
  assert.equal(normalizePick({...base,odds:1.29},"coupon_du_jour","2026-12-14T11:00:00.000Z"),null);
  assert.equal(normalizePick({...base,odds:1.8},"laboratoire","2026-12-14T11:00:00.000Z"),null);
  assert.equal(normalizePick({...base,observedAt:null},"coupon_du_jour","2026-12-14T11:00:00.000Z"),null);
  assert.equal(normalizePick({...base,kickoff:"2026-12-14T10:30:00.000Z"},"coupon_du_jour","2026-12-14T11:00:00.000Z"),null);
});

test("le règlement calcule les marchés football principaux à partir du score final",()=>{
  assert.equal(evaluatePick({market:"1X2",selection:"1"},2,0),"won");
  assert.equal(evaluatePick({market:"1X2",selection:"X"},2,0),"lost");
  assert.equal(evaluatePick({market:"DOUBLE_CHANCE",selection:"X2"},1,1),"won");
  assert.equal(evaluatePick({market:"DNB",selection:"DOMICILE"},1,1),"void");
  assert.equal(evaluatePick({market:"BTTS",selection:"YES"},2,1),"won");
  assert.equal(evaluatePick({market:"TOTAL_GOALS",selection:"OVER_2.5",line:2.5},2,1),"won");
  assert.equal(evaluatePick({market:"TEAM_GOALS_HOME",selection:"PLUS_2"},2,0),"won");
  assert.equal(evaluatePick({market:"EXACT_SCORE",selection:"1-0"},1,0),"won");
});

test("le bilan distingue gagnés, perdus, attente et calcule le multiplicateur par coupon",()=>{
  const entries=[
    {id:"1",source:"coupon_du_jour",couponDate:"2026-12-14",fixtureId:"football-data:1",odds:1.5,status:"won",kickoff:"2026-12-14T18:00:00Z"},
    {id:"2",source:"coupon_du_jour",couponDate:"2026-12-14",fixtureId:"football-data:2",odds:2,status:"lost",kickoff:"2026-12-14T19:00:00Z"},
    {id:"3",source:"coupon_du_jour",couponDate:"2026-12-14",fixtureId:"football-data:3",odds:1.4,status:"pending",kickoff:"2026-12-14T20:00:00Z"},
    {id:"4",source:"laboratoire",couponDate:"2026-12-14",fixtureId:"football-data:4",odds:1.9,status:"won",kickoff:"2026-12-14T21:00:00Z"}
  ];
  const result=summarizeLedger(entries);
  assert.equal(result.summary.total,4);
  assert.equal(result.summary.won,2);
  assert.equal(result.summary.lost,1);
  assert.equal(result.summary.pending,1);
  assert.equal(result.summary.successPercent,66.7);
  const coupon=result.coupons.find(x=>x.source==="coupon_du_jour");
  assert.equal(coupon.oddsMultiplier,4.2);
  assert.equal(coupon.status,"lost");
  assert.equal(coupon.uniqueMatches,3);
});


test("le message Telegram contient les détails de chaque pronostic enregistré",()=>{
  const {buildTelegramPickText}=require("./coupon-performance");
  const pick=normalizePick(base,"coupon_du_jour","2026-12-14T11:00:00.000Z");
  const message=buildTelegramPickText(pick);
  assert.match(message,/NOUVEAU PRONOSTIC VALIDÉ/);
  assert.match(message,/Home FC — Away FC/);
  assert.match(message,/Plus de 2,5 buts/);
  assert.match(message,/Cote enregistrée : 1\.50/);
  assert.match(message,/Probabilité estimée : 75\.0%/);
  assert.match(message,/Enregistré dans Performances des coupons/);
  assert.match(message,/Résultat : EN ATTENTE/);
});
