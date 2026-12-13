"use strict";

/* Exploratory discovery tools. Every result states its evidence limits. */
function mean(values) { return values.length ? values.reduce((a,b)=>a+b,0)/values.length : null; }
function median(values) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a,b)=>a-b), mid = Math.floor(sorted.length/2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2;
}
function round(n,d=3) { const p=Math.pow(10,d); return Math.round(n*p)/p; }
function describe(values) {
  if (!values.length) return null;
  const center=median(values), deviations=values.map(v=>Math.abs(v-center)), mad=median(deviations);
  return { count: values.length, mean: round(mean(values)), median: round(center), mad: round(mad), min: Math.min(...values), max: Math.max(...values) };
}
function buildDiscoveryResearch({ homeForm=[], awayForm=[], expectedGoals }={}) {
  const clean = list => (Array.isArray(list)?list:[]).filter(x=>x && Number.isFinite(Number(x.gf)) && Number.isFinite(Number(x.ga))).map(x=>({gf:Number(x.gf),ga:Number(x.ga)}));
  const home=clean(homeForm), away=clean(awayForm);
  const homeFor=home.map(x=>x.gf), homeAgainst=home.map(x=>x.ga);
  const awayFor=away.map(x=>x.gf), awayAgainst=away.map(x=>x.ga);
  const distributions={
    homeAttack: describe(homeFor), homeConceded: describe(homeAgainst),
    awayAttack: describe(awayFor), awayConceded: describe(awayAgainst)
  };
  const atypical=[];
  for (const [team,items] of [["home",home],["away",away]]) {
    const totals=items.map(x=>x.gf+x.ga), center=median(totals), mad=median(totals.map(x=>Math.abs(x-center)));
    if (center !== null) items.forEach((item,index)=>{
      const total=item.gf+item.ga;
      if (mad > 0 && Math.abs(total-center)/(1.4826*mad) >= 2.5) atypical.push({team, sampleIndex:index, goalsFor:item.gf, goalsAgainst:item.ga, totalGoals:total, robustDeviation:round(Math.abs(total-center)/(1.4826*mad),2)});
    });
  }
  const counterfactuals=[];
  const h=Number(expectedGoals && expectedGoals.home), a=Number(expectedGoals && expectedGoals.away);
  if (Number.isFinite(h) && Number.isFinite(a) && h>0 && a>0) {
    for (const shock of [-20,-10,10,20]) counterfactuals.push({
      shockPercent:shock,
      homeExpectedGoals:round(h*(1+shock/100),3),
      awayExpectedGoals:round(a*(1+shock/100),3),
      interpretation:"Choc simultané hypothétique, pas une prévision de changement réel."
    });
  }
  const hypotheses=[];
  if (home.length>=5 && away.length>=5) {
    if (distributions.homeAttack.mad > distributions.awayAttack.mad*1.5) hypotheses.push({id:"H_ATTACK_VARIANCE_HOME",statement:"La série domicile présente une dispersion offensive supérieure à la série extérieure.",status:"hypothesis_to_validate",evidence:"Comparaison des MAD des buts marqués.",sampleSize:{home:home.length,away:away.length}});
    if (Math.abs(distributions.homeConceded.median-distributions.awayConceded.median)>=1) hypotheses.push({id:"H_DEFENCE_PROFILE_GAP",statement:"Les médianes de buts encaissés diffèrent d'au moins un but entre les deux séries.",status:"hypothesis_to_validate",evidence:"Écart descriptif entre médianes.",sampleSize:{home:home.length,away:away.length}});
  }
  return {
    engine:"DISCOVERY RESEARCH 1.0",
    status:home.length>=5 && away.length>=5 ? "exploratory" : "limited_sample",
    samples:{home:home.length,away:away.length},
    distributions,
    atypicalObservations:atypical,
    counterfactualScenarios:counterfactuals,
    hypotheses,
    temporalBreakDetection:{status:"unavailable",reason:"Les séries transmises à ce moteur ne contiennent pas de dates fiables par observation ; aucune rupture temporelle n'est affirmée."},
    interactionDiscovery:{status:"limited",reason:"Les entrées gf/ga ne couvrent pas les compositions, la force des adversaires, les xG ou les événements de match ; aucune causalité n'est déduite."},
    guardrails:{automaticallyLearned:false,causalClaims:false,bettingRecommendation:false,requiresChronologicalValidation:true}
  };
}
module.exports = { buildDiscoveryResearch };
