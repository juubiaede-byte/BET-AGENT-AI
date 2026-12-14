"use strict";
const crypto = require("crypto");
const { buildLearningProfile, sanitizeImprovementProposals } = require("./laboratory-learning-engine");
const PROVIDER = "LABORATORY_INTELLIGENCE";
const PERMANENT_EXPIRY = "9999-12-31T23:59:59.999Z";
const PAGE_SIZE = 1000, MAX_ROWS = 5000, MAX_AI_MATCHES = 80, MAX_AI_CANDIDATES = 240, MAX_AI_PROMPT_CHARS = 28000;
const MIN_LAB_ODDS = 1.80, MIN_COUPON_PROBABILITY = 70, MIN_COUPON_ODDS = 1.30;
const MAX_QUOTE_AGE_MS = 12 * 60 * 60 * 1000;
function clean(value, max = 300) { return String(value == null ? "" : value).replace(/\s+/g, " ").trim().slice(0, max); }
function safeArray(value) { return Array.isArray(value) ? value : []; }
function safeObject(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
function number(value) { const n = Number(value); return Number.isFinite(n) ? n : null; }
function hash(value) { return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
function algeriaDate(value = Date.now()) { return new Date(new Date(value).getTime() + 60 * 60 * 1000).toISOString().slice(0, 10); }
function quoteEvidence(candidate, analysis, now = Date.now()) {
  const fallbackTime = safeObject(analysis.bookmakerOdds).collectedAt || null;
  return safeArray(candidate.bookmakerQuotes).map(quote => {
    const item = safeObject(quote), odds = number(item.odds);
    const bookmaker = clean(item.bookmaker || candidate.bookmaker, 100);
    const source = clean(item.source || candidate.source || safeObject(analysis.bookmakerOdds).source, 100);
    const observedAt = item.observedAt || fallbackTime || candidate.observedAt || null;
    const timestamp = observedAt ? Date.parse(observedAt) : NaN;
    const age = Number.isFinite(timestamp) ? now - timestamp : Infinity;
    return { odds, bookmaker, source, observedAt, age };
  }).filter(item => item.odds !== null && item.odds >= 1.01 && item.odds <= 1000 &&
    item.bookmaker && item.source && Number.isFinite(item.age) &&
    item.age >= -5 * 60 * 1000 && item.age <= MAX_QUOTE_AGE_MS);
}
function marketLabel(candidate) { return clean(candidate.label || (clean(candidate.market, 80) + " — " + clean(candidate.selection, 80)), 180); }
function evaluateHistory(rows) {
  const settled = rows.filter(row => ["won", "lost"].includes(String(row.status || "").toLowerCase()));
  const won = settled.filter(row => String(row.status).toLowerCase() === "won").length, lost = settled.length - won;
  const groups = {}, buckets = {};
  for (const row of settled) {
    const market = clean(row.market || "INCONNU", 80);
    if (!groups[market]) groups[market] = { market, won: 0, lost: 0, settled: 0 };
    groups[market].settled++;
    if (String(row.status).toLowerCase() === "won") groups[market].won++; else groups[market].lost++;
    const p = number(row.probability);
    if (p !== null) {
      const band = p < 40 ? "<40" : p < 50 ? "40-49" : p < 60 ? "50-59" : p < 70 ? "60-69" : p < 80 ? "70-79" : "80+";
      if (!buckets[band]) buckets[band] = { band, won: 0, lost: 0, settled: 0 };
      buckets[band].settled++;
      if (String(row.status).toLowerCase() === "won") buckets[band].won++; else buckets[band].lost++;
    }
  }
  return {
    settled: settled.length, won, lost,
    hitRatePercent: settled.length ? Number((won / settled.length * 100).toFixed(1)) : null,
    byMarket: Object.values(groups).map(x => ({ ...x, hitRatePercent: x.settled ? Number((x.won / x.settled * 100).toFixed(1)) : null })).sort((a,b) => b.settled-a.settled),
    byProbabilityBand: Object.values(buckets).map(x => ({ ...x, hitRatePercent: x.settled ? Number((x.won / x.settled * 100).toFixed(1)) : null })).sort((a,b) => a.band.localeCompare(b.band))
  };
}
function buildCandidates(analyses, now = Date.now()) {
  const output = [], seen = new Set();
  for (const row of analyses) {
    const kickoff = Date.parse(row.match_start || "");
    if (!Number.isFinite(kickoff) || kickoff <= now) continue;
    const analysis = safeObject(row.analysis);
    for (const candidate of safeArray(analysis.marketCandidates)) {
      const probability = number(candidate && candidate.probability), odds = number(candidate && (candidate.bestOdds || candidate.odds));
      if (!candidate || candidate.primaryEligible === false || probability === null || probability <= 0 || probability >= 100) continue;
      if (odds === null || odds <= MIN_LAB_ODDS || odds > 1000) continue;
      const quotes = quoteEvidence(candidate, analysis, now);
      if (!quotes.length) continue;
      const best = quotes.reduce((a,b) => b.odds > a.odds ? b : a), actualOdds = best.odds;
      const implied = 100 / actualOdds, edge = probability - implied;
      const expectedReturnPercent = probability / 100 * actualOdds * 100 - 100;
      if (expectedReturnPercent <= 0 || edge <= 0) continue;
      const fixtureId = clean(row.fixture_id, 160), market = clean(candidate.market, 80).toUpperCase();
      const selection = clean(candidate.selection, 80).toUpperCase(), line = candidate.line == null ? null : candidate.line;
      const id = hash({ fixtureId, market, selection, line, odds: actualOdds }).slice(0, 18);
      if (seen.has(id)) continue;
      seen.add(id);
      const data = safeObject(analysis.data), quality = safeObject(analysis.dataQuality);
      output.push({
        id, fixtureId, home: clean(row.home_team,100), away: clean(row.away_team,100),
        kickoff: new Date(kickoff).toISOString(), competition: clean(analysis.competition || row.competition || "",120) || null,
        market, selection, line, label: marketLabel(candidate), probability, odds: actualOdds,
        impliedProbability: Number(implied.toFixed(1)), edgePercentagePoints: Number(edge.toFixed(1)),
        expectedReturnPercent: Number(expectedReturnPercent.toFixed(1)),
        bookmaker: best.bookmaker, source: best.source, observedAt: best.observedAt, quoteCount: quotes.length,
        sampleHome: number(data.homeTeamHomeMatches) || number(quality.homeMatches) || 0,
        sampleAway: number(data.awayTeamAwayMatches) || number(quality.awayMatches) || 0,
        providerCount: number(safeObject(analysis.providerHubEvidence).providerCount) || 0,
        providerConflicts: safeArray(safeObject(analysis.providerHubEvidence).conflicts).length,
        dataQuality: quality, riskNotes: safeArray(analysis.warnings).slice(0,4).map(x => clean(x,180))
      });
    }
  }
  return output.sort((a,b) => (b.expectedReturnPercent-a.expectedReturnPercent) || (b.probability-a.probability) || (b.quoteCount-a.quoteCount));
}
function buildCoupon(analyses, now = Date.now(), options = {}) {
  const today = options.date || algeriaDate(now), picks = [];
  for (const row of analyses) {
    const kickoff = Date.parse(row.match_start || "");
    if (!Number.isFinite(kickoff) || (options.futureOnly !== false && kickoff <= now) || algeriaDate(kickoff) !== today) continue;
    const analysis = safeObject(row.analysis), quoteTime = Number.isFinite(Date.parse(options.quoteNow || "")) ? Date.parse(options.quoteNow) : now;
    for (const candidate of safeArray(analysis.marketCandidates)) {
      const probability = number(candidate && candidate.probability), odds = number(candidate && (candidate.bestOdds || candidate.odds));
      if (!candidate || candidate.primaryEligible === false || probability === null || probability <= MIN_COUPON_PROBABILITY ||
          odds === null || odds < MIN_COUPON_ODDS || odds > 1000) continue;
      const quotes = quoteEvidence(candidate, analysis, quoteTime);
      if (!quotes.length) continue;
      const best = quotes.reduce((a,b) => b.odds > a.odds ? b : a);
      picks.push({ fixtureId:clean(row.fixture_id,160), home:clean(row.home_team,100), away:clean(row.away_team,100),
        kickoff:new Date(kickoff).toISOString(), market:clean(candidate.market,80).toUpperCase(),
        selection:clean(candidate.selection,100).toUpperCase(), line:candidate.line==null?null:number(candidate.line),
        label:marketLabel(candidate), probability, odds:best.odds, bookmaker:best.bookmaker,
        source:best.source, observedAt:best.observedAt });
    }
  }
  return picks.sort((a,b) => b.probability-a.probability);
}
function parseJson(text) {
  const raw = String(text || "").trim().replace(/^\u0060{3}(?:json)?\s*/i, "").replace(/\s*\u0060{3}$/i, "");
  const start = raw.indexOf("{"), end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Réponse IA JSON non reconnue.");
  return JSON.parse(raw.slice(start,end+1));
}
const LAB_AI_PROVIDER = "Z.AI";
const LAB_AI_MODEL = "glm-4.7-flash";
async function askLaboratoryAI(payload) {
  const key = process.env.ZAI_API_KEY || "";
  if (!key) return { status:"unavailable", provider:LAB_AI_PROVIDER, model:LAB_AI_MODEL,
    reason:"ZAI_API_KEY non configurée.", selectedIds:[],
    summary:"Z.AI indisponible : aucune sélection n'est validée.", rejected:[], warnings:[] };
  const system = [
    "Tu es GLM, l'analyste principal indépendant du Laboratoire central BET AGENT AI.",
    "Ta mission est un audit approfondi, contradictoire et prudent des analyses déjà enregistrées, des pronostics réglés, des candidats de marché, des cotes réelles et de la qualité des preuves.",
    "Utilise ton raisonnement approfondi pour examiner chaque candidat selon plusieurs axes : cohérence sportive, qualité et taille des échantillons, fraîcheur des cotes, diversité et conflits des fournisseurs, performance historique par marché et tranche de probabilité, risque de corrélation entre sélections, et valeur mathématique.",
    "Commence par auditer la fiabilité des données et les limites du lot. Distingue clairement les faits enregistrés, les inférences et les informations absentes. Une absence de preuve n'est jamais une preuve favorable.",
    "Les probabilités proviennent du moteur statistique indépendant : ne les invente jamais, ne les modifie pas et ne les recalcule pas à partir des cotes.",
    "Tu ne peux sélectionner que des identifiants présents dans eligibleCandidates. N'invente aucun match, marché, bookmaker, cote, source, résultat ou statistique.",
    "Une cote n'est exploitable que si son bookmaker, sa source et son horodatage sont fournis. Rejette les cotes périmées, contradictoires ou non vérifiables.",
    "Privilégie les propositions à cote strictement supérieure à 1.80 avec espérance mathématique positive, sans confondre valeur estimée et garantie de gain.",
    "Examine les dépendances entre marchés d'un même match. Écarte les sélections fortement corrélées ou explique pourquoi elles restent indépendantes.",
    "Vise 10 sélections si les preuves le permettent, mais ne force jamais un quota. La qualité et la traçabilité priment sur le nombre.",
    "Analyse les résultats historiques comme indicateurs descriptifs seulement. Signale les petits échantillons, les biais possibles et toute absence de calibration suffisante.",
    "Utilise learningProfile pour repérer les marchés mal calibrés et les erreurs récurrentes. Propose au maximum 5 améliorations concrètes avec problème, hypothèse, protocole de test hors ligne, métrique cible et risque.",
    "Tu ne peux jamais modifier directement les règles en production, les probabilités, les pronostics enregistrés, les seuils de sélection ou le code. Toutes les améliorations restent des propositions à tester et nécessitent validation humaine avant application.",
    "Produis une synthèse exploitable pour le rapport Telegram : conclusions, raisons précises de sélection et de rejet, niveau de risque, avertissements et couverture réellement examinée.",
    "Retourne uniquement un objet JSON valide avec : summary (string), selected (array of {id,reason,risk}), rejected (array of {id,reason}), warnings (array of strings), coverageNote (string), improvementProposals (array of {title,problem,hypothesis,testPlan,targetMetric,risk}). Aucun identifiant hors eligibleCandidates."
  ].join(" ");
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 55000);
  try {
    const response = await fetch("https://api.z.ai/api/paas/v4/chat/completions", {
      method:"POST", headers:{ Authorization:"Bearer "+key, "Content-Type":"application/json" },
      body:JSON.stringify({
        model:LAB_AI_MODEL, temperature:0.2, max_tokens:5000,
        thinking:{type:"enabled"}, response_format:{type:"json_object"},
        messages:[
          {role:"system",content:system},
          {role:"user",content:"Effectue un audit complet, étudie le profil d apprentissage, identifie les faiblesses et propose des améliorations testables. Vérifie la couverture et retourne le JSON demandé. Données : "+JSON.stringify(payload)}
        ]
      }),
      signal:controller.signal
    });
    const body = await response.text(); let data = {};
    try { data = body ? JSON.parse(body) : {}; } catch (_) {}
    if (!response.ok) throw new Error("Z.AI HTTP "+response.status+": "+clean(data.error?.message || body,240));
    const choice = data.choices?.[0], message = choice?.message;
    if (!message?.content) throw new Error("Réponse Z.AI vide.");
    if (choice.finish_reason === "length" || choice.finish_reason === "model_context_window_exceeded")
      throw new Error("Réponse Z.AI incomplète : limite de sortie ou de contexte atteinte.");
    const parsed = parseJson(message.content);
    const allowedIds = new Set(safeArray(payload.eligibleCandidates).map(x=>String(x.id)));
    const selected = safeArray(parsed.selected).slice(0,20)
      .map(x=>({id:clean(x&&x.id,40),reason:clean(x&&x.reason,500),risk:clean(x&&x.risk,400)}))
      .filter(x=>x.id && allowedIds.has(x.id));
    const uniqueSelected = [...new Map(selected.map(x=>[x.id,x])).values()];
    const selectedIds = uniqueSelected.map(x=>x.id);
    return { status:"completed", provider:LAB_AI_PROVIDER, model:LAB_AI_MODEL,
      summary:clean(parsed.summary,1600), selected:uniqueSelected, selectedIds,
      rejected:safeArray(parsed.rejected).slice(0,80).map(x=>({id:clean(x&&x.id,40),reason:clean(x&&x.reason,260)})),
      warnings:safeArray(parsed.warnings).slice(0,12).map(x=>clean(x,260)),
      improvementProposals:sanitizeImprovementProposals(parsed.improvementProposals),
      coverageNote:clean(parsed.coverageNote,500),
      usage:data.usage?{promptTokens:number(data.usage.prompt_tokens),completionTokens:number(data.usage.completion_tokens),totalTokens:number(data.usage.total_tokens)}:null
    };
  } finally { clearTimeout(timer); }
}
async function dbRequest(path, options = {}) {
  const base=process.env.SUPABASE_URL, key=process.env.SUPABASE_SECRET_KEY;
  if(!base||!key) throw new Error("Supabase non configuré.");
  const response=await fetch(base+"/rest/v1/"+path,{...options,headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",...(options.headers||{})}});
  const body=await response.text();
  if(!response.ok) throw new Error("Supabase HTTP "+response.status+": "+clean(body,260));
  return body?JSON.parse(body):[];
}
async function loadAll(table, select, order) {
  const all=[];
  for(let start=0;start<MAX_ROWS;start+=PAGE_SIZE){
    const path=table+"?select="+encodeURIComponent(select)+(order?"&order="+encodeURIComponent(order):"");
    const page=await dbRequest(path,{headers:{Range:start+"-"+(start+PAGE_SIZE-1)}});
    all.push(...safeArray(page)); if(page.length<PAGE_SIZE) break;
  }
  return all;
}
async function persistReport(report) {
  await dbRequest("api_cache?on_conflict=cache_key",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=minimal"},
    body:JSON.stringify({cache_key:"LABORATORY_INTELLIGENCE:"+report.id,provider:PROVIDER,data:report,created_at:report.generatedAt,expires_at:PERMANENT_EXPIRY})});
}
async function persistLearningMemory(profile, proposals, generatedAt) {
  await dbRequest("api_cache?on_conflict=cache_key",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},
    body:JSON.stringify({cache_key:"LABORATORY_LEARNING_MEMORY",provider:"LABORATORY_LEARNING_MEMORY",
      data:{...profile,lastProposals:sanitizeImprovementProposals(proposals)},created_at:generatedAt,expires_at:PERMANENT_EXPIRY})});
}
function buildReportText(report) {
  const lines=["BET AGENT AI — RAPPORT DU LABORATOIRE","Date : "+new Date(report.generatedAt).toLocaleString("fr-FR",{timeZone:"Africa/Algiers"}),
    "Matchs archivés : "+report.coverage.analysesLoaded+" | À venir : "+report.coverage.upcomingMatches,
    "Pronostics réglés : "+report.history.settled+" | Réussite historique : "+(report.history.hitRatePercent==null?"non calculée":report.history.hitRatePercent+"%"),
    "IA : "+report.ai.status+(report.ai.model?" ("+report.ai.model+")":""),"","SÉLECTIONS DU LABORATOIRE — COTES > 1,80"];
  if(report.selections.length) report.selections.forEach((p,i)=>{
    lines.push((i+1)+". "+p.home+" – "+p.away+" | "+p.label);
    lines.push("Probabilité modèle : "+p.probability+"% | Cote : "+p.odds+" | "+p.bookmaker+" | EV : "+p.expectedReturnPercent+"%");
    lines.push("Source : "+p.source+" | Relevé : "+p.observedAt);
    if(p.aiReason) lines.push("Pourquoi : "+p.aiReason);
    if(p.aiRisk) lines.push("Risque : "+p.aiRisk);
  }); else lines.push("Aucune sélection validée : données ou preuves insuffisantes.");
  lines.push("","COUPON DU JOUR (probabilité >70%, cote ≥1,30)");
  if(report.coupon.length) report.coupon.forEach((p,i)=>lines.push((i+1)+". "+p.home+" – "+p.away+" | "+p.label+" | "+p.probability+"% | cote "+p.odds+" ("+p.bookmaker+")"));
  else lines.push("Aucune proposition ne passe les deux seuils.");
  if(report.ai.summary) lines.push("","SYNTHÈSE IA",report.ai.summary);
  if(report.learning) {
    lines.push("","APPRENTISSAGE CONTINU", "Pronostics réglés examinés : "+report.learning.profile.totalSettled+
      " | Réussite historique : "+(report.learning.profile.overallHitRatePercent==null?"non calculée":report.learning.profile.overallHitRatePercent+"%"));
    for(const finding of safeArray(report.learning.profile.findings).slice(0,4)) lines.push("• "+finding.segment+" : "+finding.observation);
    for(const proposal of safeArray(report.learning.proposals).slice(0,3)) lines.push("• Piste à tester : "+proposal.title+" — "+proposal.hypothesis);
  }
  if(report.ai.warnings.length) lines.push("","VIGILANCE",...report.ai.warnings.map(x=>"• "+x));
  return lines.join("\n");
}
async function sendTelegram(report) {
  const token=process.env.TELEGRAM_BOT_TOKEN||"", chatId=process.env.TELEGRAM_CHAT_ID||"";
  if(!token||!chatId) return {status:"not_configured",reason:"TELEGRAM_BOT_TOKEN ou TELEGRAM_CHAT_ID absent."};
  const message=buildReportText(report), chunks=[]; let remaining=message;
  while(remaining.length>3500){let cut=remaining.lastIndexOf("\n",3500);if(cut<1000)cut=3500;chunks.push(remaining.slice(0,cut));remaining=remaining.slice(cut).trimStart();}
  if(remaining)chunks.push(remaining);
  for(const chunk of chunks){
    const response=await fetch("https://api.telegram.org/bot"+token+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:chatId,text:chunk,disable_web_page_preview:true})});
    const data=await response.json().catch(()=>({}));
    if(!response.ok||data.ok!==true)throw new Error("Telegram HTTP "+response.status+": "+clean(data.description||"Envoi refusé.",220));
  }
  return {status:"sent",messages:chunks.length};
}
let cycleRunning=false;
async function runLaboratoryCycle(options={}) {
  if(cycleRunning)throw Object.assign(new Error("Une analyse du laboratoire est déjà en cours."),{status:409});
  cycleRunning=true;
  try{
    const [analyses,predictions]=await Promise.all([
      loadAll("match_analyses","fixture_id,home_team,away_team,match_start,analysis,created_at","match_start.asc"),
      loadAll("predictions","fixture_id,match_start,market,selection,probability,status,actual_selection","match_start.asc")
    ]);
    const now=Date.now(), upcoming=analyses.filter(row=>{const t=Date.parse(row.match_start||"");return Number.isFinite(t)&&t>now;});
    const candidates=buildCandidates(analyses,now), history=evaluateHistory(predictions), coupon=buildCoupon(analyses,now);
    const memoryRows=await dbRequest("api_cache?cache_key=eq.LABORATORY_LEARNING_MEMORY&select=data&limit=1");
    const previousLearning=safeObject(memoryRows[0]&&memoryRows[0].data);
    const learningProfile=buildLearningProfile(predictions,previousLearning);
    const predictionGroups = new Map();
    for (const item of predictions) {
      const key = clean(item.fixture_id,160);
      if (!predictionGroups.has(key)) predictionGroups.set(key, []);
      predictionGroups.get(key).push({market:clean(item.market,80),selection:clean(item.selection,80),probability:number(item.probability),status:clean(item.status,30),actualSelection:clean(item.actual_selection,80)});
    }
    const historicalMatchReviews = analyses.filter(row => { const t=Date.parse(row.match_start||""); return Number.isFinite(t)&&t<=now; })
      .sort((a,b)=>Date.parse(b.match_start)-Date.parse(a.match_start)).slice(0,20).map(row=>({
        fixtureId:clean(row.fixture_id,160),home:clean(row.home_team,100),away:clean(row.away_team,100),kickoff:row.match_start,
        probabilities:safeObject(row.analysis).probabilities||null,
        savedPredictions:safeArray(predictionGroups.get(clean(row.fixture_id,160))).slice(0,8)
      }));
    const compactMatches=upcoming.slice(0,MAX_AI_MATCHES).map(row=>{
      const a=safeObject(row.analysis),d=safeObject(a.data),q=safeObject(a.dataQuality);
      return {fixtureId:clean(row.fixture_id,160),home:clean(row.home_team,100),away:clean(row.away_team,100),kickoff:row.match_start,
        expectedGoals:a.expectedGoals||null,probabilities:a.probabilities||null,marketCandidateCount:safeArray(a.marketCandidates).length,
        data:{homeTeamHomeMatches:d.homeTeamHomeMatches||q.homeMatches||0,awayTeamAwayMatches:d.awayTeamAwayMatches||q.awayMatches||0},
        providerHub:{status:a.providerHubEvidence?.status||"unavailable",providerCount:a.providerHubEvidence?.providerCount||0,conflicts:safeArray(a.providerHubEvidence?.conflicts).length},
        externalEvidence:a.externalEvidence?.status||"unavailable",newsEvidence:a.newsEvidence?.status||"unavailable",bookmakerOdds:a.bookmakerOdds?.status||"unavailable"};
    });
    const eligibleCandidates=candidates.slice(0,MAX_AI_CANDIDATES);
    const candidatePayload=eligibleCandidates.map(({id,fixtureId,home,away,kickoff,market,selection,line,label,probability,odds,impliedProbability,edgePercentagePoints,expectedReturnPercent,bookmaker,source,observedAt,quoteCount,sampleHome,sampleAway,providerCount,providerConflicts})=>({id,fixtureId,home,away,kickoff,market,selection,line,label,probability,odds,impliedProbability,edgePercentagePoints,expectedReturnPercent,bookmaker,source,observedAt,quoteCount,sampleHome,sampleAway,providerCount,providerConflicts}));
    const aiPayload={generatedAt:new Date(now).toISOString(),coverage:{analysesLoaded:analyses.length,upcomingMatches:upcoming.length,predictionsLoaded:predictions.length},
      history,learningProfile,historicalMatchReviews,upcomingMatches:compactMatches,eligibleCandidates:candidatePayload};
    while(JSON.stringify(aiPayload).length>MAX_AI_PROMPT_CHARS&&aiPayload.eligibleCandidates.length)aiPayload.eligibleCandidates.pop();
    while(JSON.stringify(aiPayload).length>MAX_AI_PROMPT_CHARS&&aiPayload.historicalMatchReviews.length)aiPayload.historicalMatchReviews.pop();
    while(JSON.stringify(aiPayload).length>MAX_AI_PROMPT_CHARS&&aiPayload.upcomingMatches.length)aiPayload.upcomingMatches.pop();
    aiPayload.coverage.upcomingMatchesIncludedForAI=aiPayload.upcomingMatches.length;
    aiPayload.coverage.eligibleCandidates=candidates.length;
    aiPayload.coverage.eligibleCandidatesIncludedForAI=aiPayload.eligibleCandidates.length;
    aiPayload.coverage.omittedMatches=Math.max(0,upcoming.length-aiPayload.upcomingMatches.length);
    aiPayload.coverage.omittedCandidates=Math.max(0,candidates.length-aiPayload.eligibleCandidates.length);
    let ai;
    try{ai=await askLaboratoryAI(aiPayload);}
    catch(error){ai={status:"error",reason:clean(error.message,300),selectedIds:[],summary:"L'IA n'a pas pu terminer sa réanalyse.",rejected:[],warnings:[clean(error.message,260)]};}
    const allowed=new Map(aiPayload.eligibleCandidates.map(x=>[x.id,x])), selected=[];
    const notes = new Map(safeArray(ai.selected).map(x=>[String(x.id),x]));
    for(const id of safeArray(ai.selectedIds)){const c=allowed.get(String(id));if(!c)continue;const note=notes.get(String(id))||{};selected.push({...c,aiReason:clean(note.reason,500),aiRisk:clean(note.risk,400)});}
    const report={id:hash({generatedAt:new Date(now).toISOString(),analyses:analyses.length,predictions:predictions.length}),
      generatedAt:new Date(now).toISOString(),status:ai.status==="completed"?"completed":"partial",
      learning:{profile:learningProfile,proposals:sanitizeImprovementProposals(ai.improvementProposals)},
      coverage:{analysesLoaded:analyses.length,upcomingMatches:upcoming.length,upcomingMatchesIncludedForAI:aiPayload.coverage.upcomingMatchesIncludedForAI,
        predictionsLoaded:predictions.length,candidatesWithVerifiedOdds:candidates.length,candidatesIncludedForAI:aiPayload.coverage.eligibleCandidatesIncludedForAI,
        omittedMatches:aiPayload.coverage.omittedMatches,omittedCandidates:aiPayload.coverage.omittedCandidates},
      history,ai,selections:selected,coupon,telegram:{status:"not_requested"}};
    if(options.sendTelegram){try{report.telegram=await sendTelegram(report);}catch(error){report.telegram={status:"error",reason:clean(error.message,260)};}}
    await persistReport(report);
    await persistLearningMemory(learningProfile,ai.improvementProposals,report.generatedAt);
    return report;
  }finally{cycleRunning=false;}
}
async function sendTelegramTest() {
  const token=process.env.TELEGRAM_BOT_TOKEN||"", chatId=process.env.TELEGRAM_CHAT_ID||"";
  if(!token||!chatId) throw Object.assign(new Error("Configure TELEGRAM_BOT_TOKEN et TELEGRAM_CHAT_ID dans les secrets Cloudflare."),{status:503});
  const response=await fetch("https://api.telegram.org/bot"+token+"/sendMessage",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({chat_id:chatId,text:"BET AGENT AI — Test de connexion réussi. Le Laboratoire central pourra t'envoyer ses rapports toutes les deux heures.",disable_web_page_preview:true})
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok||data.ok!==true)throw Object.assign(new Error("Telegram HTTP "+response.status+": "+clean(data.description||"Envoi refusé.",220)),{status:502});
  return {status:"sent",messageId:data.result&&data.result.message_id||null};
}
function registerLaboratoryIntelligence(app) {
  app.get("/api/laboratory/intelligence/status",async(req,res)=>{
    try{const rows=await dbRequest("api_cache?provider=eq."+PROVIDER+"&select=data,created_at&order=created_at.desc&limit=1");
      res.json({status:cycleRunning?"running":"ready",aiConfigured:Boolean(process.env.ZAI_API_KEY), aiProvider:LAB_AI_PROVIDER, aiModel:LAB_AI_MODEL,
        telegramConfigured:Boolean(process.env.TELEGRAM_BOT_TOKEN&&process.env.TELEGRAM_CHAT_ID),telegramIntervalHours:2,
        oddsMinimum:MIN_LAB_ODDS,oddsOperator:">",targetSelections:10,latest:rows[0]?.data||null});
    }catch(error){res.status(503).json({error:clean(error.message,260)});}
  });
  app.post("/api/laboratory/intelligence/telegram-test",async(req,res)=>{
    try{res.json(await sendTelegramTest());}
    catch(error){res.status(error.status||502).json({error:clean(error.message,260)});}
  });
  app.post("/api/laboratory/intelligence/run",async(req,res)=>{
    try{res.json(await runLaboratoryCycle({sendTelegram:false}));}
    catch(error){res.status(error.status||500).json({error:clean(error.message,260)});}
  });
  app.get("/api/laboratory/intelligence/reports",async(req,res)=>{
    try{const limit=Math.min(20,Math.max(1,Number(req.query.limit)||5));
      const rows=await dbRequest("api_cache?provider=eq."+PROVIDER+"&select=data,created_at&order=created_at.desc&limit="+limit);
      res.json({reports:rows.map(x=>x.data).filter(Boolean),count:rows.length});
    }catch(error){res.status(503).json({error:clean(error.message,260),reports:[]});}
  });
}
async function runScheduledLaboratory() {
  const report=await runLaboratoryCycle({sendTelegram:true});
  return {status:report.status,selections:report.selections.length,coupon:report.coupon.length,telegram:report.telegram};
}
module.exports={registerLaboratoryIntelligence,runLaboratoryCycle,runScheduledLaboratory,buildCandidates,buildCoupon,evaluateHistory};
