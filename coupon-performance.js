"use strict";

const crypto = require("crypto");
const { buildCoupon } = require("./laboratory-intelligence");

const PROVIDER = "COUPON_PERFORMANCE_LEDGER";
const PERMANENT_EXPIRY = "9999-12-31T23:59:59.999Z";
const MAX_LEDGER_ROWS = 10000;
const MAX_FIXTURES_PER_CYCLE = 2;

function arr(value) { return Array.isArray(value) ? value : []; }
function obj(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
function clean(value, max = 200) { return String(value == null ? "" : value).replace(/\s+/g, " ").trim().slice(0, max); }
function num(value) { const n = Number(value); return Number.isFinite(n) ? n : null; }
function algeriaDate(value = Date.now()) {
  return new Intl.DateTimeFormat("en-CA", {timeZone:"Africa/Algiers",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(value));
}
function hash(value) { return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex"); }

async function dbRequest(path, options = {}) {
  const base = process.env.SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY;
  if (!base || !key) throw new Error("Supabase non configuré.");
  const response = await fetch(base + "/rest/v1/" + path, {
    ...options,
    headers: {apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",...(options.headers||{})}
  });
  const body = await response.text();
  if (!response.ok) throw new Error("Supabase HTTP " + response.status + ": " + clean(body,240));
  return body ? JSON.parse(body) : [];
}

function normalizePick(pick, source, createdAt) {
  const kickoff = Date.parse(pick && pick.kickoff || "");
  const odds = num(pick && pick.odds), probability = num(pick && pick.probability);
  const fixtureId = clean(pick && pick.fixtureId,160);
  const market = clean(pick && pick.market,80).toUpperCase();
  const selection = clean(pick && pick.selection,100).toUpperCase();
  if (!fixtureId || !Number.isFinite(kickoff) || !market || !selection || odds === null || odds < 1.01 || odds > 1000) return null;
  if (!String(fixtureId).startsWith("football-data:")) return null;
  if (source === "laboratoire" && !(odds > 1.80)) return null;
  if (source === "coupon_du_jour" && !(probability > 70 && odds >= 1.30)) return null;
  const bookmaker = clean(pick.bookmaker,100), quoteSource = clean(pick.source,100), observedAt = pick.observedAt || null;
  if (!bookmaker || !quoteSource || !observedAt || !Number.isFinite(Date.parse(observedAt))) return null;
  if (kickoff <= Date.parse(createdAt || new Date().toISOString())) return null;
  const couponDate = algeriaDate(kickoff);
  const line = pick.line == null ? null : num(pick.line);
  const identity = {source,couponDate,fixtureId,market,selection,line};
  const cacheKey = "COUPON_TRACKING:" + hash(identity);
  return {
    id: hash(identity).slice(0,20), source, couponDate, fixtureId,
    home:clean(pick.home,100), away:clean(pick.away,100),
    kickoff:new Date(kickoff).toISOString(), market, selection, line,
    label:clean(pick.label || (market+" — "+selection),180),
    probability, odds, bookmaker, quoteSource, observedAt,
    status:"pending", score:null, resultSource:null, resolvedAt:null,
    createdAt:createdAt || new Date().toISOString(), cacheKey
  };
}

function buildTelegramPickText(pick) {
  const source = pick.source === "laboratoire" ? "LABORATOIRE" : "COUPON DU JOUR";
  const kickoff = new Date(pick.kickoff).toLocaleString("fr-FR", {
    timeZone:"Africa/Algiers", dateStyle:"short", timeStyle:"short"
  });
  const probability = pick.probability != null && Number.isFinite(Number(pick.probability))
    ? Number(pick.probability).toFixed(1) + "%" : "Non communiquée";
  return [
    "⚽ BET AGENT AI — NOUVEAU PRONOSTIC VALIDÉ",
    "",
    "Origine : " + source,
    "Match : " + clean(pick.home,100) + " — " + clean(pick.away,100),
    "Pronostic : " + clean(pick.label || (pick.market + " — " + pick.selection),180),
    "Cote enregistrée : " + Number(pick.odds).toFixed(2),
    "Probabilité estimée : " + probability,
    "Début du match : " + kickoff + " (Algérie)",
    "Bookmaker : " + clean(pick.bookmaker,100),
    "Source de la cote : " + clean(pick.quoteSource,100),
    "",
    "Enregistré dans Performances des coupons.",
    "Résultat : EN ATTENTE"
  ].join("\n");
}

async function sendTelegramPick(pick) {
  const token = process.env.TELEGRAM_BOT_TOKEN || "";
  const chatId = process.env.TELEGRAM_CHAT_ID || "";
  if (!token || !chatId) {
    return {status:"not_configured", sentAt:null, reason:"Telegram non configuré."};
  }
  try {
    const response = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({chat_id:chatId,text:buildTelegramPickText(pick),disable_web_page_preview:true})
    });
    const data = await response.json().catch(()=>({}));
    if (!response.ok || data.ok !== true) {
      throw new Error("Telegram HTTP " + response.status + ": " + clean(data.description || "Envoi refusé.",180));
    }
    return {status:"sent",sentAt:new Date().toISOString(),messageId:data.result && data.result.message_id || null};
  } catch (error) {
    return {status:"error",sentAt:null,reason:clean(error.message,220)};
  }
}

async function insertMissingPicks(picks, existingKeys) {
  const missing = picks.filter(pick => !existingKeys.has(pick.cacheKey));
  const insertResults = [];
  for (let start=0; start<missing.length; start+=100) {
    const batch = missing.slice(start,start+100).map(pick=>({
      cache_key:pick.cacheKey,provider:PROVIDER,data:{...pick,telegram:{status:"pending",sentAt:null}},
      created_at:pick.createdAt,expires_at:PERMANENT_EXPIRY
    }));
    const inserted = await dbRequest("api_cache?on_conflict=cache_key",{
      method:"POST",
      headers:{Prefer:"resolution=ignore-duplicates,return=representation"},
      body:JSON.stringify(batch)
    });
    for (const row of arr(inserted)) {
      const stored = obj(row.data);
      const cacheKey = clean(row.cache_key || stored.cacheKey,300);
      if (!cacheKey) continue;
      const delivery = await sendTelegramPick(stored);
      insertResults.push({cacheKey,telegram:delivery});
      const updated = {...stored,telegram:delivery};
      await dbRequest("api_cache?cache_key=eq."+encodeURIComponent(cacheKey),{
        method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({data:updated})
      }).catch(error=>console.error("Telegram coupon delivery status:",clean(error.message,180)));
    }
  }
  return insertResults;
}

async function loadLedger() {
  const rows = [];
  for (let start=0; start<MAX_LEDGER_ROWS; start+=1000) {
    const page = await dbRequest("api_cache?provider=eq."+PROVIDER+"&select=cache_key,data,created_at&order=created_at.desc&limit=1000&offset="+start);
    rows.push(...arr(page));
    if (page.length<1000) break;
  }
  return rows.map(row=>({...obj(row.data),cacheKey:row.cache_key || obj(row.data).cacheKey})).filter(row=>row.cacheKey);
}

async function syncCouponPicks(now = Date.now()) {
  const date = algeriaDate(now);
  const start = new Date(date+"T00:00:00+01:00").toISOString();
  const end = new Date(Date.parse(start)+24*60*60*1000).toISOString();
  const analyses = await dbRequest("match_analyses?select=fixture_id,home_team,away_team,match_start,analysis,created_at&match_start=gte."+encodeURIComponent(start)+"&match_start=lt."+encodeURIComponent(end)+"&order=match_start.asc&limit=1000");
  const createdAtNow = new Date(now).toISOString();
  const coupon = analyses.flatMap(row=>buildCoupon([row],now,{date,futureOnly:false,quoteNow:row.created_at||createdAtNow}));
  const existing = await loadLedger();
  const existingKeys = new Set(existing.map(item=>item.cacheKey));
  const newPicks = [];
  const analysisCreatedAt = new Map(analyses.map(row=>[row.fixture_id,row.created_at||createdAtNow]));
  for (const item of coupon) {
    const pick = normalizePick(item,"coupon_du_jour",analysisCreatedAt.get(item.fixtureId)||createdAtNow);
    if (pick) newPicks.push(pick);
  }

  const reports = await dbRequest("api_cache?provider=eq.LABORATORY_INTELLIGENCE&select=data,created_at&order=created_at.desc&limit=100");
  for (const row of arr(reports)) {
    const report = obj(row.data), createdAt = report.generatedAt || row.created_at || createdAtNow;
    for (const item of arr(report.selections)) {
      const pick = normalizePick(item,"laboratoire",createdAt);
      if (pick) newPicks.push(pick);
    }
  }
  const uniqueNewPicks = [...new Map(newPicks.map(pick=>[pick.cacheKey,pick])).values()];
  const insertResults = await insertMissingPicks(uniqueNewPicks,existingKeys);
  const insertedKeys = new Set(insertResults.map(item=>item.cacheKey));
  const insertedPicks = uniqueNewPicks.filter(p=>insertedKeys.has(p.cacheKey));
  const couponAdded = insertedPicks.filter(p=>p.source==="coupon_du_jour").length;
  const laboratoryAdded = insertedPicks.filter(p=>p.source==="laboratoire").length;
  return {couponCandidates:coupon.length,couponNew:couponAdded,laboratoryNew:laboratoryAdded,date,
    telegramSent:insertResults.filter(item=>item.telegram.status==="sent").length,
    telegramNotConfigured:insertResults.filter(item=>item.telegram.status==="not_configured").length,
    telegramErrors:insertResults.filter(item=>item.telegram.status==="error").length};
}

function evaluatePick(pick, homeGoals, awayGoals) {
  const total = homeGoals + awayGoals, selection = String(pick.selection || ""), market = String(pick.market || ""), line = num(pick.line);
  if (market === "1X2") {
    if (selection === "1") return homeGoals > awayGoals ? "won" : "lost";
    if (selection === "X") return homeGoals === awayGoals ? "won" : "lost";
    if (selection === "2") return homeGoals < awayGoals ? "won" : "lost";
  }
  if (market === "DOUBLE_CHANCE") {
    if (selection === "1X") return homeGoals >= awayGoals ? "won" : "lost";
    if (selection === "X2") return awayGoals >= homeGoals ? "won" : "lost";
    if (selection === "12") return homeGoals !== awayGoals ? "won" : "lost";
  }
  if (market === "DNB") {
    if (homeGoals === awayGoals) return "void";
    if (selection === "DOMICILE") return homeGoals > awayGoals ? "won" : "lost";
    if (selection === "EXTERIEUR") return awayGoals > homeGoals ? "won" : "lost";
  }
  if (market === "TEAM_GOALS_HOME" || market === "TEAM_GOALS_AWAY") {
    const required = Number(selection.replace("PLUS_",""));
    if (!Number.isFinite(required)) return "unavailable";
    return (market === "TEAM_GOALS_HOME" ? homeGoals : awayGoals) >= required ? "won" : "lost";
  }
  if (market === "TOTAL_GOALS" && line !== null) {
    if (selection.startsWith("OVER_")) return total > line ? "won" : "lost";
    if (selection.startsWith("UNDER_")) return total < line ? "won" : "lost";
  }
  if (market === "BTTS") {
    const both = homeGoals > 0 && awayGoals > 0;
    if (selection === "YES") return both ? "won" : "lost";
    if (selection === "NO") return both ? "lost" : "won";
  }
  if (market === "EXACT_SCORE") return selection === homeGoals+"-"+awayGoals ? "won" : "lost";
  return "unavailable";
}

async function settleTrackedPicks(options = {}) {
  const now = Number(options.now || Date.now());
  const matchesById = options.matchesById && typeof options.matchesById === "object" ? options.matchesById : null;
  const maxFixtures = matchesById ? 10000 : Math.max(1,Math.min(20,Number(options.maxFixtures)||MAX_FIXTURES_PER_CYCLE));
  const ledger = await loadLedger();
  const pending = ledger.filter(item=>item.status==="pending" && Date.parse(item.kickoff)<=now &&
    (matchesById || !item.lastCheckedAt || now-Date.parse(item.lastCheckedAt)>=10*60*1000));
  const grouped = new Map();
  for (const item of pending) {
    if (!grouped.has(item.fixtureId)) grouped.set(item.fixtureId,[]);
    grouped.get(item.fixtureId).push(item);
  }
  const fixtureIds = [...grouped.entries()].sort((a,b)=>
    Math.min(...a[1].map(x=>Date.parse(x.kickoff)))-Math.min(...b[1].map(x=>Date.parse(x.kickoff)))
  ).filter(([fixtureId]) => !matchesById || Boolean(matchesById[fixtureId.slice("football-data:".length)]))
   .slice(0,maxFixtures).map(([fixtureId])=>fixtureId);
  const results = [];
  const token = process.env.FOOTBALL_DATA_TOKEN || "";
  if (!matchesById && !token) return {fixturesChecked:0,picksPending:pending.length,reason:"FOOTBALL_DATA_TOKEN absent; les sélections restent en attente.",results:[]};

  for (const fixtureId of fixtureIds) {
    const id = fixtureId.slice("football-data:".length);
    if (!/^\d+$/.test(id)) continue;
    try {
      let match;
      if (matchesById) {
        match = matchesById[id];
      } else {
        const response = await fetch("https://api.football-data.org/v4/matches/"+id,{headers:{"X-Auth-Token":token}});
        const body = await response.json().catch(()=>({}));
        if (!response.ok) throw new Error("Football-Data HTTP "+response.status);
        match = body.match || body;
      }
      if (!match) continue;
      const status = String(match.status || "").toUpperCase();
      let nextStatus = null, homeGoals = null, awayGoals = null;
      if (status==="CANCELLED" || status==="POSTPONED") nextStatus="void";
      else if (status==="FINISHED") {
        homeGoals=num(match.score && match.score.fullTime && match.score.fullTime.home);
        awayGoals=num(match.score && match.score.fullTime && match.score.fullTime.away);
        if (homeGoals!==null && awayGoals!==null) nextStatus="settled";
      }
      if (nextStatus) {
        for (const item of grouped.get(fixtureId)) {
          const resultStatus = nextStatus==="void" ? "void" : evaluatePick(item,homeGoals,awayGoals);
          const updated = {...item,status:resultStatus,score:homeGoals===null?null:homeGoals+"-"+awayGoals,
            resultSource:"Football-Data.org",resolvedAt:new Date(now).toISOString(),matchStatus:status};
          await dbRequest("api_cache?cache_key=eq."+encodeURIComponent(item.cacheKey),{
            method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({data:updated})
          });
        }
        results.push({fixtureId,status:nextStatus,score:homeGoals===null?null:homeGoals+"-"+awayGoals,picks:grouped.get(fixtureId).length});
      } else {
        for (const item of grouped.get(fixtureId)) {
          const updated = {...item,lastCheckedAt:new Date(now).toISOString(),matchStatus:status||"UNKNOWN",
            lastCheckError:status==="FINISHED"?"Score final indisponible":null};
          await dbRequest("api_cache?cache_key=eq."+encodeURIComponent(item.cacheKey),{
            method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({data:updated})
          });
        }
        results.push({fixtureId,status,message:status==="FINISHED"?"Score final indisponible; en attente.":"Match non terminé; en attente."});
      }
    } catch (error) {
      for (const item of grouped.get(fixtureId)) {
        const updated = {...item,lastCheckedAt:new Date(now).toISOString(),lastCheckError:clean(error.message,160)};
        await dbRequest("api_cache?cache_key=eq."+encodeURIComponent(item.cacheKey),{
          method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({data:updated})
        }).catch(()=>null);
      }
      results.push({fixtureId,status:"error",message:clean(error.message,180)});
    }
  }
  return {fixturesChecked:fixtureIds.length,picksPending:pending.length,results};
}

function summarizeLedger(entries) {
  const counts = {total:entries.length,won:0,lost:0,pending:0,void:0,unavailable:0,settled:0,uniqueMatches:new Set(entries.map(x=>x.fixtureId)).size};
  for (const item of entries) if (Object.prototype.hasOwnProperty.call(counts,item.status)) counts[item.status]++;
  counts.settled=counts.won+counts.lost;
  counts.successPercent=counts.settled?Number((counts.won/counts.settled*100).toFixed(1)):null;
  const groups=new Map();
  for (const item of entries) {
    const key=item.couponDate+"|"+item.source;
    if(!groups.has(key)) groups.set(key,{date:item.couponDate,source:item.source,entries:[],won:0,lost:0,pending:0,void:0,unavailable:0});
    const g=groups.get(key);g.entries.push(item);
    if(Object.prototype.hasOwnProperty.call(g,item.status))g[item.status]++;
  }
  const coupons=[...groups.values()].map(group=>{
    const active=group.entries.filter(x=>x.status!=="void"&&x.status!=="unavailable");
    const oddsProduct=active.reduce((product,item)=>product*Number(item.odds),1);
    const settled=group.won+group.lost;
    const status=group.lost>0?"lost":group.pending>0?"pending":settled>0?"won":group.void>0?"void":"pending";
    return {...group,total:group.entries.length,uniqueMatches:new Set(group.entries.map(x=>x.fixtureId)).size,
      settled,successPercent:settled?Number((group.won/settled*100).toFixed(1)):null,
      oddsMultiplier:active.length?Number.isFinite(oddsProduct)?Number(oddsProduct.toFixed(2)):null:null,status};
  }).sort((a,b)=>b.date.localeCompare(a.date)||a.source.localeCompare(b.source));
  return {summary:counts,coupons,entries:entries.sort((a,b)=>String(b.kickoff).localeCompare(String(a.kickoff)))};
}

async function getCouponPerformance(options = {}) {
  if (options.sync !== false) await syncCouponPicks();
  const settlement = options.settle === false ? null : await settleTrackedPicks();
  const ledger=await loadLedger();
  return {...summarizeLedger(ledger),settlement};
}

function registerCouponPerformance(app) {
  app.get("/api/coupon-performance",async(req,res)=>{
    try{res.json(await getCouponPerformance());}
    catch(error){res.status(503).json({error:clean(error.message,260)});}
  });
  app.post("/api/coupon-performance/refresh",async(req,res)=>{
    try{res.json(await getCouponPerformance());}
    catch(error){res.status(503).json({error:clean(error.message,260)});}
  });
}

async function runScheduledCouponPerformance(options = {}) {
  const sync=await syncCouponPicks(options.now || Date.now());
  const settlement=await settleTrackedPicks({maxFixtures:20,matchesById:options.matchesById,now:options.now});
  return {status:"ok",sync,settlement};
}

async function getPendingCouponFixtureIds(now = Date.now()) {
  const ledger = await loadLedger();
  return [...new Set(ledger
    .filter(item => item.status === "pending" && Date.parse(item.kickoff) <= now)
    .map(item => String(item.fixtureId || ""))
    .filter(id => /^football-data:\d+$/.test(id)))];
}

module.exports={registerCouponPerformance,runScheduledCouponPerformance,getCouponPerformance,
  normalizePick,evaluatePick,summarizeLedger,syncCouponPicks,settleTrackedPicks,getPendingCouponFixtureIds,
  buildTelegramPickText,sendTelegramPick};
