"use strict";

/*
 * Research priority is a queue for further examination, never a betting tip.
 * Missing evidence is excluded from the denominator instead of being guessed.
 */
function clamp(n,min,max){return Math.max(min,Math.min(max,n));}
function buildResearchPriority({ homeForm=[], awayForm=[], forecastResearch, atlas, disagreement, dataQuality }={}) {
  const components=[];
  const add=(name,weight,score,reason)=>{
    if(Number.isFinite(score)) components.push({name,weight,score:clamp(score,0,100),reason});
  };
  const sample=Math.min(Array.isArray(homeForm)?homeForm.length:0,Array.isArray(awayForm)?awayForm.length:0);
  add("sample_sufficiency",30,clamp(sample/8*100,0,100),"Taille du plus petit échantillon de forme disponible.");
  const stability=Number(forecastResearch?.sensitivity?.dominantOutcomeStabilityPercent);
  if(Number.isFinite(stability)) add("scenario_stability",20,stability,"Stabilité du résultat dominant dans les scénarios du moteur de robustesse.");
  const basin=Number(atlas?.basin?.centerOutcomeSharePercent);
  if(Number.isFinite(basin)) add("atlas_basin",20,basin,"Part des scénarios où l'issue centrale reste dominante.");
  const divergence=Number(disagreement?.maxTotalVariation);
  if(Number.isFinite(divergence)) add("model_agreement",20,100*(1-clamp(divergence,0,1)),"Accord descriptif entre les distributions disponibles ; modèles non indépendants.");
  const missing=Number(dataQuality?.missingRequiredFields);
  if(Number.isFinite(missing)) add("data_integrity",10,100/(1+Math.max(0,missing)),"Pénalité basée sur les champs obligatoires manquants.");
  const weight=components.reduce((sum,x)=>sum+x.weight,0);
  const score=weight?Math.round(components.reduce((sum,x)=>sum+x.score*x.weight,0)/weight*10)/10:null;
  return {
    engine:"RESEARCH PRIORITY 1.0",
    status:components.length>=3?"scored":"insufficient_evidence",
    priorityScore:score,
    priorityBand:score===null?"not_ranked":score>=75?"review_first":score>=50?"review_next":"low_information",
    components,
    excludedWeights:100-weight,
    purpose:"Prioriser les matchs à examiner ou à auditer, pas recommander un pari ni estimer une rentabilité.",
    warnings:[
      "Le score est un indice de priorité de recherche, pas une probabilité de victoire.",
      "Les composantes peuvent partager les mêmes données et ne sont pas indépendantes.",
      "Aucune cote de bookmaker ni aucun rendement n'est supposé."
    ]
  };
}
module.exports={buildResearchPriority};
