/* BET AGENT AI — 100 indicateurs locaux d'intelligence
 * Fonctionne sans API, sans secret et sans écriture serveur.
 * Les résultats sont des signaux exploratoires, jamais des garanties.
 */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const STORE = "bet_agent_advanced_lab_v1";
  const FAVS = "bet_agent_advanced_favs_v1";
  const groups = [
    ["Marché & cotes", [
      ["Marge du marché","margin","Le niveau de marge implicite des trois cotes."],
      ["Probabilité domicile","pHome","La part normalisée attribuée au domicile."],
      ["Probabilité du nul","pDraw","La part normalisée attribuée au nul."],
      ["Probabilité extérieur","pAway","La part normalisée attribuée à l'extérieur."],
      ["Écart domicile/extérieur","edge","La différence entre probabilités domicile et extérieur."],
      ["Équilibre du marché","balance","La proximité des probabilités domicile et extérieur."],
      ["Cote domicile","oddsHome","La cote saisie pour l'équipe à domicile."],
      ["Cote du nul","oddsDraw","La cote saisie pour le match nul."],
      ["Cote extérieur","oddsAway","La cote saisie pour l'équipe extérieure."],
      ["Qualité des cotes","oddsQuality","La complétude et la cohérence des trois cotes."]
    ]],
    ["Buts & rythme", [
      ["Buts attendus domicile","lambdaHome","Estimation indicative issue des moyennes saisies."],
      ["Buts attendus extérieur","lambdaAway","Estimation indicative issue des moyennes saisies."],
      ["Total de buts attendu","totalGoals","Somme des buts attendus des deux équipes."],
      ["Écart de buts attendu","goalDiff","Différence des buts attendus."],
      ["Probabilité BTTS","btts","Probabilité indicative que les deux équipes marquent."],
      ["Plus de 1,5 but","over15","Probabilité indicative d'au moins deux buts."],
      ["Plus de 2,5 buts","over25","Probabilité indicative d'au moins trois buts."],
      ["Plus de 3,5 buts","over35","Probabilité indicative d'au moins quatre buts."],
      ["Moins de 2,5 buts","under25","Complément de la probabilité over 2,5."],
      ["Dispersion offensive","goalSpread","Écart absolu entre les productions attendues."]
    ]],
    ["Forme des équipes", [
      ["Forme domicile","homeForm","Points récents du domicile sur 15."],
      ["Forme extérieur","awayForm","Points récents de l'extérieur sur 15."],
      ["Avantage de forme","formEdge","Écart de forme entre les deux équipes."],
      ["Régularité domicile","homeConsistency","Indicateur de stabilité déclaré pour le domicile."],
      ["Régularité extérieur","awayConsistency","Indicateur de stabilité déclaré pour l'extérieur."],
      ["Attaque domicile","homeAttack","Moyenne de buts marqués par le domicile."],
      ["Défense domicile","homeDefense","Moyenne de buts encaissés par le domicile."],
      ["Attaque extérieur","awayAttack","Moyenne de buts marqués par l'extérieur."],
      ["Défense extérieur","awayDefense","Moyenne de buts encaissés par l'extérieur."],
      ["Contraste des formes","formContrast","Écart absolu entre les deux formes récentes."]
    ]],
    ["Équilibre & nul", [
      ["Indice de parité","parity","Proximité des forces estimées."],
      ["Risque de match nul","drawRisk","Signal de risque de nul calculé localement."],
      ["Écart offensif","attackGap","Différence entre les attaques déclarées."],
      ["Écart défensif","defenseGap","Différence entre les défenses déclarées."],
      ["Convergence des buts","goalConvergence","Proximité des buts attendus."],
      ["Équilibre des cotes","oddsBalance","Proximité des cotes domicile et extérieur."],
      ["Indice de match serré","tightMatch","Combinaison de parité et faible écart de buts."],
      ["Indice de déséquilibre","mismatch","Combinaison d'écart de forme et de buts."],
      ["Dépendance au domicile","homeBias","Écart entre avantage domicile et forme."],
      ["Incertitude 1X2","uncertainty","Entropie simplifiée de la distribution 1X2."]
    ]],
    ["Scénarios de score", [
      ["Score modal domicile","modeHome","Score domicile le plus probable selon Poisson."],
      ["Score modal extérieur","modeAway","Score extérieur le plus probable selon Poisson."],
      ["Probabilité 1-0","score10","Probabilité indicative du score 1-0."],
      ["Probabilité 0-0","score00","Probabilité indicative du score 0-0."],
      ["Probabilité 1-1","score11","Probabilité indicative du score 1-1."],
      ["Probabilité 2-1","score21","Probabilité indicative du score 2-1."],
      ["Probabilité 0-1","score01","Probabilité indicative du score 0-1."],
      ["Probabilité 2-0","score20","Probabilité indicative du score 2-0."],
      ["Probabilité 1-2","score12","Probabilité indicative du score 1-2."],
      ["Concentration des scores","scoreConcentration","Part de probabilité portée par les cinq scores dominants."]
    ]],
    ["Risque & prudence", [
      ["Risque de données manquantes","missingRisk","Part des champs analytiques non renseignés."],
      ["Risque de marge élevée","marginRisk","Pénalise les marchés aux marges élevées."],
      ["Risque de faible échantillon","sampleRisk","Signal de prudence lié à la forme déclarée."],
      ["Risque de volatilité","volatility","Combinaison d'incertitude et de dispersion."],
      ["Risque de score exact","exactScoreRisk","Risque structurel d'un marché de score exact."],
      ["Risque de surinterprétation","overconfidenceRisk","Pénalise les conclusions tirées d'un signal isolé."],
      ["Risque d'informations absentes","contextRisk","Blessures, suspensions et contexte non vérifiés."],
      ["Risque global","globalRisk","Indice de prudence agrégé."],
      ["Niveau de prudence","caution","Indice inversé du risque global."],
      ["Fiabilité des entrées","inputReliability","Complétude et cohérence des saisies."]
    ]],
    ["Contexte du match", [
      ["Avantage de repos","restEdge","Différence de jours de repos déclarés."],
      ["Repos domicile","restHome","Jours de repos déclarés pour le domicile."],
      ["Repos extérieur","restAway","Jours de repos déclarés pour l'extérieur."],
      ["Absences domicile","absencesHome","Nombre d'absences déclarées au domicile."],
      ["Absences extérieur","absencesAway","Nombre d'absences déclarées à l'extérieur."],
      ["Impact absences domicile","absenceImpactHome","Indice indicatif des absences domicile."],
      ["Impact absences extérieur","absenceImpactAway","Indice indicatif des absences extérieur."],
      ["Avantage contextuel","contextEdge","Écart entre les facteurs contextuels saisis."],
      ["Complétude contexte","contextCompleteness","Part des champs contextuels renseignés."],
      ["Neutralité du contexte","contextNeutrality","Proximité des facteurs contextuels."]
    ]],
    ["Comparaison & tendances", [
      ["Tendance offensive","attackTrend","Écart entre les attaques déclarées."],
      ["Tendance défensive","defenseTrend","Écart entre les défenses déclarées."],
      ["Tendance de forme","formTrend","Écart de forme récente."],
      ["Tendance de marché","marketTrend","Écart des probabilités implicites."],
      ["Cohérence buts-forme","goalsFormCoherence","Concordance de la forme et des buts attendus."],
      ["Cohérence marché-forme","marketFormCoherence","Concordance du marché et de la forme."],
      ["Contradiction des signaux","signalConflict","Divergence entre marché, forme et buts."],
      ["Indice de consensus interne","internalConsensus","Convergence des trois familles de signaux."],
      ["Écart des modèles","modelGap","Différence entre estimation marché et estimation buts."],
      ["Stabilité du verdict","verdictStability","Stabilité indicative des signaux disponibles."]
    ]],
    ["Décision & sélection", [
      ["Signal 1","signalHome","Signal domicile issu du faisceau de données."],
      ["Signal X","signalDraw","Signal nul issu du faisceau de données."],
      ["Signal 2","signalAway","Signal extérieur issu du faisceau de données."],
      ["Signal double chance 1X","signal1X","Combinaison des signaux domicile et nul."],
      ["Signal double chance X2","signalX2","Combinaison des signaux nul et extérieur."],
      ["Signal double chance 12","signal12","Combinaison des signaux domicile et extérieur."],
      ["Signal BTTS","signalBtts","Signal basé sur la probabilité des deux équipes buteuses."],
      ["Signal over 2,5","signalOver","Signal basé sur le total de buts attendu."],
      ["Signal under 2,5","signalUnder","Signal basé sur le total de buts attendu."],
      ["Signal de non-sélection","noBet","Indicateur de prudence lorsque les signaux sont faibles."]
    ]],
    ["Qualité & traçabilité", [
      ["Complétude globale","completeness","Part des champs de saisie complétés."],
      ["Validité des cotes","oddsValidity","Contrôle de cohérence des cotes saisies."],
      ["Validité des moyennes","averagesValidity","Contrôle des moyennes de buts."],
      ["Validité de la forme","formValidity","Contrôle des points de forme."],
      ["Validité du contexte","contextValidity","Contrôle des champs contextuels."],
      ["Transparence du calcul","transparency","Les hypothèses du calcul sont documentées."],
      ["Sensibilité aux entrées","sensitivity","Mesure indicative de dépendance aux entrées."],
      ["Niveau de preuve","evidenceLevel","Distingue données saisies et informations vérifiées."],
      ["Alerte données incohérentes","inconsistency","Détecte les combinaisons de saisie atypiques."],
      ["Indice de préparation","readiness","Évalue si les entrées suffisent à une lecture prudente."]
    ]]
  ];

  const inputs = [
    ["oddsHome","Cote domicile","2.10","number"],["oddsDraw","Cote nul","3.20","number"],["oddsAway","Cote extérieur","3.40","number"],
    ["homeScored","Buts marqués domicile / match","1.50","number"],["homeConceded","Buts encaissés domicile / match","1.00","number"],
    ["awayScored","Buts marqués extérieur / match","1.10","number"],["awayConceded","Buts encaissés extérieur / match","1.30","number"],
    ["homeForm","Forme domicile (points sur 15)","9","number"],["awayForm","Forme extérieur (points sur 15)","7","number"],
    ["homeConsistency","Régularité domicile (0–10)","6","number"],["awayConsistency","Régularité extérieur (0–10)","6","number"],
    ["restHome","Repos domicile (jours)","6","number"],["restAway","Repos extérieur (jours)","5","number"],
    ["absencesHome","Absences domicile","0","number"],["absencesAway","Absences extérieur","0","number"],
    ["contextVerified","Contexte vérifié (0–10)","0","number"]
  ];

  const poisson = (lambda, k) => {
    let fact = 1;
    for (let i=2;i<=k;i++) fact*=i;
    return Math.exp(-lambda)*Math.pow(lambda,k)/fact;
  };
  const clamp = (v,min=0,max=100) => Math.max(min,Math.min(max,v));
  const pct = v => Math.round(v*1000)/10;
  const safe = v => Number.isFinite(v) ? v : 0;
  const normalizeOdds = (h,d,a) => {
    const raw=[1/h,1/d,1/a],sum=raw.reduce((x,y)=>x+y,0);
    return {pHome:raw[0]/sum,pDraw:raw[1]/sum,pAway:raw[2]/sum,margin:sum-1};
  };
  function calculate(v) {
    const market=normalizeOdds(v.oddsHome,v.oddsDraw,v.oddsAway);
    const lambdaHome=Math.max(.05,(v.homeScored+v.awayConceded)/2);
    const lambdaAway=Math.max(.05,(v.awayScored+v.homeConceded)/2);
    const totalGoals=lambdaHome+lambdaAway, goalDiff=lambdaHome-lambdaAway;
    let pHome=0,pDraw=0,pAway=0,btts=0,over15=0,over25=0,over35=0,scoreConcentration=0;
    const scores=[];
    for(let h=0;h<=8;h++) for(let a=0;a<=8;a++){
      const p=poisson(lambdaHome,h)*poisson(lambdaAway,a);
      scores.push({h,a,p});
      if(h>a)pHome+=p; else if(h===a)pDraw+=p; else pAway+=p;
      if(h>0&&a>0)btts+=p;
      if(h+a>=2)over15+=p;if(h+a>=3)over25+=p;if(h+a>=4)over35+=p;
    }
    scores.sort((a,b)=>b.p-a.p);
    scoreConcentration=scores.slice(0,5).reduce((s,x)=>s+x.p,0);
    const modeHome=scores[0]?.h||0, modeAway=scores[0]?.a||0;
    const formEdge=(v.homeForm-v.awayForm)/15;
    const homeConsistency=v.homeConsistency/10,awayConsistency=v.awayConsistency/10;
    const restEdge=v.restHome-v.restAway;
    const absenceImpactHome=v.absencesHome*7,absenceImpactAway=v.absencesAway*7;
    const missing=inputs.filter(([k])=>!Number.isFinite(v[k])).length;
    const completeness=100*(1-missing/inputs.length);
    const uncertainty=-(market.pHome*Math.log(market.pHome||1)+market.pDraw*Math.log(market.pDraw||1)+market.pAway*Math.log(market.pAway||1))/Math.log(3);
    const edge=market.pHome-market.pAway;
    const balance=1-Math.abs(market.pHome-market.pAway);
    const parity=1-Math.min(1,Math.abs(goalDiff)/2);
    const drawRisk=clamp(50*parity+50*(1-Math.abs(market.pDraw-.33)*3));
    const homeAttack=v.homeScored,homeDefense=v.homeConceded,awayAttack=v.awayScored,awayDefense=v.awayConceded;
    const attackGap=homeAttack-awayAttack,defenseGap=awayDefense-homeDefense;
    const goalConvergence=1-Math.min(1,Math.abs(goalDiff)/3);
    const oddsBalance=1-Math.min(1,Math.abs(v.oddsHome-v.oddsAway)/8);
    const tightMatch=clamp((parity+goalConvergence)/2*100);
    const mismatch=clamp((Math.abs(formEdge)+Math.min(1,Math.abs(goalDiff)/2))/2*100);
    const homeBias=clamp((edge+formEdge+restEdge/10+1)/4*100);
    const volatility=clamp((uncertainty+Math.abs(goalDiff)/4+market.margin)*45);
    const marginRisk=clamp(market.margin*250);
    const sampleRisk=clamp((1-Math.min(v.homeForm,v.awayForm)/15)*35);
    const exactScoreRisk=90;
    const contextRisk=clamp(100-v.contextVerified*10);
    const overconfidenceRisk=clamp((100-completeness)*.6+volatility*.4);
    const globalRisk=clamp((marginRisk+sampleRisk+volatility+contextRisk)/4);
    const caution=100-globalRisk;
    const inputReliability=clamp(completeness-(market.margin>.18?15:0));
    const contextCompleteness=clamp(v.contextVerified*10);
    const contextEdge=clamp(50+restEdge*4+(v.absencesAway-v.absencesHome)*3,0,100);
    const contextNeutrality=100-Math.abs(contextEdge-50)*2;
    const attackTrend=clamp(50+attackGap*15);
    const defenseTrend=clamp(50+defenseGap*15);
    const formTrend=clamp(50+formEdge*50);
    const marketTrend=clamp(50+edge*50);
    const goalsFormCoherence=clamp(100-Math.abs((goalDiff/2)-formEdge)*35);
    const marketFormCoherence=clamp(100-Math.abs(edge-formEdge)*50);
    const signalConflict=clamp((100-marketFormCoherence+100-goalsFormCoherence)/2);
    const internalConsensus=100-signalConflict;
    const modelGap=clamp(Math.abs((pHome-pAway)-edge)*100);
    const verdictStability=clamp((internalConsensus+inputReliability)/2);
    const signalHome=clamp(pct(pHome)*.5+formTrend*.3+attackTrend*.2);
    const signalDraw=clamp(pct(pDraw)*.55+drawRisk*.45);
    const signalAway=clamp(pct(pAway)*.5+(100-formTrend)*.3+(100-attackTrend)*.2);
    const signal1X=clamp(signalHome*.55+signalDraw*.45);
    const signalX2=clamp(signalAway*.55+signalDraw*.45);
    const signal12=clamp(signalHome*.5+signalAway*.5);
    const signalBtts=clamp(pct(btts));
    const signalOver=clamp(pct(over25));
    const signalUnder=100-signalOver;
    const noBet=clamp((globalRisk+signalConflict+Math.max(0,45-verdictStability))/3);
    const oddsQuality=clamp(100-(market.margin*200));
    const oddsValidity=[v.oddsHome,v.oddsDraw,v.oddsAway].every(x=>x>1&&x<100)?100:0;
    const averagesValidity=[v.homeScored,v.homeConceded,v.awayScored,v.awayConceded].every(x=>x>=0&&x<=6)?100:0;
    const formValidity=[v.homeForm,v.awayForm].every(x=>x>=0&&x<=15)?100:0;
    const contextValidity=[v.restHome,v.restAway,v.absencesHome,v.absencesAway,v.contextVerified].every(x=>x>=0&&x<=30)?100:0;
    const inconsistency=(oddsValidity+averagesValidity+formValidity+contextValidity)/4;
    const sensitivity=clamp(volatility+Math.abs(goalDiff)*8);
    const evidenceLevel=clamp(contextCompleteness*.7+completeness*.3);
    const transparency=100;
    const readiness=clamp((completeness+oddsValidity+averagesValidity+formValidity)/4);
    const score=(h,a)=>poisson(lambdaHome,h)*poisson(lambdaAway,a);
    return {
      ...market,lambdaHome,lambdaAway,totalGoals,goalDiff,edge,balance,oddsQuality,
      pHome,pDraw,pAway,btts,over15,over25,over35,under25:1-over25,goalSpread:Math.abs(goalDiff),
      homeForm:v.homeForm,awayForm:v.awayForm,formEdge,homeConsistency,awayConsistency,
      homeAttack,homeDefense,awayAttack,awayDefense,formContrast:Math.abs(v.homeForm-v.awayForm),
      parity,drawRisk,attackGap,defenseGap,goalConvergence,oddsBalance,tightMatch,mismatch,homeBias,uncertainty,
      modeHome,modeAway,score10:score(1,0),score00:score(0,0),score11:score(1,1),score21:score(2,1),score01:score(0,1),score20:score(2,0),score12:score(1,2),scoreConcentration,
      missingRisk:100-completeness,marginRisk,sampleRisk,volatility,exactScoreRisk,overconfidenceRisk,contextRisk,globalRisk,caution,inputReliability,
      restEdge,restHome:v.restHome,restAway:v.restAway,absencesHome:v.absencesHome,absencesAway:v.absencesAway,
      absenceImpactHome,absenceImpactAway,contextEdge,contextCompleteness,contextNeutrality,
      attackTrend,defenseTrend,formTrend,marketTrend,goalsFormCoherence,marketFormCoherence,signalConflict,internalConsensus,modelGap,verdictStability,
      signalHome,signalDraw,signalAway,signal1X,signalX2,signal12,signalBtts,signalOver,signalUnder,noBet,
      completeness,oddsValidity,averagesValidity,formValidity,contextValidity,inconsistency,sensitivity,evidenceLevel,transparency,readiness
    };
  }
  const definitions = [];
  const levels = [
    ["Très bas",0,20],["Bas",20,35],["Modéré",35,50],["Élevé",50,65],["Très élevé",65,80],
    ["Critique",80,101],["Sous seuil",0,40],["Au-dessus du seuil",60,101],["Zone médiane",40,60],["Zone extrême",75,101]
  ];
  groups.forEach(([category,items]) => items.forEach(([title,key,description],i) => {
    const [band,min,max]=levels[i];
    definitions.push({id:definitions.length+1,category,title,key,description,min,max,band});
  }));
  function readValues(){
    const values={};
    inputs.forEach(([key])=>{const raw=$(key)?.value;values[key]=raw===""||raw==null?NaN:Number(raw);});
    return values;
  }
  function formatValue(key,value){
    if(!Number.isFinite(value))return "—";
    if(["pHome","pDraw","pAway","btts","over15","over25","over35","under25","score10","score00","score11","score21","score01","score20","score12"].includes(key))return pct(value)+" %";
    if(["margin","lambdaHome","lambdaAway","totalGoals","goalDiff","edge","formEdge","goalSpread","restEdge","attackGap","defenseGap"].includes(key))return value.toFixed(2);
    return value.toFixed(1)+ (value<=1&&value>=0?" %":"");
  }
  function statusFor(value,min,max){
    if(!Number.isFinite(value))return "Donnée manquante";
    return value>=min&&value<max?"Dans la plage du repère":"Hors plage du repère";
  }
  let currentResults=[];
  function render(){
    const values=readValues(),calc=calculate(values);
    currentResults=definitions.map(def=>({...def,value:calc[def.key],display:formatValue(def.key,calc[def.key]),status:statusFor(calc[def.key],def.min,def.max)}));
    const query=($("advanced-search")?.value||"").toLowerCase();
    const category=$("advanced-category")?.value||"Toutes";
    const favorites=JSON.parse(localStorage.getItem(FAVS)||"[]");
    const onlyFav=$("advanced-favorites")?.checked;
    const list=$("advanced-results");list.replaceChildren();
    const filtered=currentResults.filter(item=>(category==="Toutes"||item.category===category)&&(!onlyFav||favorites.includes(item.id))&&(item.title+" "+item.description+" "+item.category).toLowerCase().includes(query));
    $("advanced-count").textContent=filtered.length+" / 100 indicateurs affichés";
    filtered.forEach(item=>{
      const card=document.createElement("article");card.className="card";
      const row=document.createElement("div");row.className="advanced-row";
      const left=document.createElement("div");left.className="advanced-grow";
      const h=document.createElement("strong");h.textContent=item.id+". "+item.title;left.appendChild(h);
      const p=document.createElement("p");p.className="notice";p.textContent=item.description;left.appendChild(p);
      const meta=document.createElement("p");meta.className="small";meta.textContent=item.category+" • "+item.band+" • "+item.status;left.appendChild(meta);
      const value=document.createElement("strong");value.className="advanced-value";value.textContent=item.display;row.append(left,value);card.appendChild(row);
      const fav=document.createElement("button");fav.className="secondary";fav.textContent=favorites.includes(item.id)?"★ Favori":"☆ Ajouter";fav.addEventListener("click",()=>{const next=JSON.parse(localStorage.getItem(FAVS)||"[]");const idx=next.indexOf(item.id);if(idx>=0)next.splice(idx,1);else next.push(item.id);localStorage.setItem(FAVS,JSON.stringify(next));render();});card.appendChild(fav);
      list.appendChild(card);
    });
    $("advanced-summary").textContent="Forme locale indicative : " + (calc.globalRisk<35?"risque estimé faible":calc.globalRisk<65?"risque estimé modéré":"risque estimé élevé") + ". Complétude des entrées : "+calc.completeness.toFixed(0)+" %. Aucun résultat n'est validé par une source externe.";
  }
  function mount(){
    const root=$("advanced-lab");
    if(!root||root.dataset.ready)return;
    root.dataset.ready="1";
    const form=$("advanced-inputs");
    inputs.forEach(([key,label,value])=>{
      const wrap=document.createElement("label");wrap.className="advanced-field";
      const span=document.createElement("span");span.textContent=label;
      const input=document.createElement("input");input.id=key;input.type="number";input.step="0.1";input.value=value;
      input.addEventListener("input",render);wrap.append(span,input);form.appendChild(wrap);
    });
    const category=$("advanced-category");
    ["Toutes",...groups.map(x=>x[0])].forEach(name=>{const option=document.createElement("option");option.value=name;option.textContent=name;category.appendChild(option);});
    $("advanced-run").addEventListener("click",render);
    $("advanced-search").addEventListener("input",render);
    $("advanced-category").addEventListener("change",render);
    $("advanced-favorites").addEventListener("change",render);
    $("advanced-save").addEventListener("click",()=>{
      const history=JSON.parse(localStorage.getItem(STORE)||"[]");
      history.unshift({savedAt:new Date().toISOString(),values:readValues(),results:currentResults});
      localStorage.setItem(STORE,JSON.stringify(history.slice(0,20)));
      $("advanced-history").textContent="Analyse locale enregistrée sur cet appareil. Historique : "+Math.min(history.length,20)+" sauvegarde(s).";
    });
    $("advanced-export").addEventListener("click",()=>{
      const blob=new Blob([JSON.stringify({createdAt:new Date().toISOString(),inputs:readValues(),indicators:currentResults},null,2)],{type:"application/json"});
      const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="bet-agent-analyse-locale.json";a.click();URL.revokeObjectURL(url);
    });
    $("advanced-history-load").addEventListener("click",()=>{
      const history=JSON.parse(localStorage.getItem(STORE)||"[]");
      $("advanced-history").textContent=history.length?history.map((x,i)=>(i+1)+". "+new Date(x.savedAt).toLocaleString("fr-FR")+" — "+(x.results||[]).length+" indicateurs").join("\n"):"Aucune analyse sauvegardée sur cet appareil.";
    });
    render();
  }
  document.addEventListener("DOMContentLoaded",mount);
  window.BET_AGENT_ADVANCED_LAB={render,featureCount:definitions.length};
})();
