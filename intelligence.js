"use strict";
const crypto = require("crypto");
module.exports = function(app) {
 const base=process.env.SUPABASE_URL, key=process.env.SUPABASE_SECRET_KEY;
 const secret=process.env.INTELLIGENCE_INGEST_SECRET||process.env.CRON_SECRET;
 const fail=(m,s)=>Object.assign(new Error(m),{status:s||400});
 const clean=(v,n,max)=>{const x=String(v||"").trim();if(!x||x.length>(max||200))throw fail(n+" invalide");return x;};
 const hash=x=>crypto.createHash("sha256").update(JSON.stringify(x)).digest("hex");
 async function db(path,opts={}) { if(!base||!key)throw fail("Supabase non configuré",503); const r=await fetch(base+"/rest/v1/"+path,{...opts,headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",...(opts.headers||{})}}); const t=await r.text(); if(!r.ok){console.error("Intelligence DB",r.status,t.slice(0,300));throw fail("Erreur Supabase intelligence",502);} return t?JSON.parse(t):[]; }
 function guard(req){req._intHits=(req._intHits||0)+1;if(req._intHits>40)throw fail("Limite atteinte",429);}
 function auth(req){if(!secret)throw fail("Secret d’import non configuré",503);if(req.headers.authorization!=="Bearer "+secret)throw fail("Accès refusé",401);}
 app.get("/api/intelligence/overview",async(req,res)=>{try{const a=await Promise.all([db("intelligence_sources?select=id,status"),db("external_predictions?select=id,status"),db("public_coupons?select=id"),db("community_polls?select=id")]);const done=a[1].filter(x=>x.status==="won"||x.status==="lost");const won=done.filter(x=>x.status==="won").length;res.json({sources:{total:a[0].length,active:a[0].filter(x=>x.status==="active").length,pending:a[0].filter(x=>x.status==="pending_review").length},predictions:{total:a[1].length,pending:a[1].filter(x=>x.status==="pending").length,settled:done.length,hitRate:done.length?Math.round(won/done.length*1000)/10:null},coupons:a[2].length,polls:a[3].length,warning:"Popularité et consensus ne prouvent pas la fiabilité."});}catch(e){res.status(e.status||500).json({error:e.message});}});
 const defaultSources=[
  {name:"AccuratePredict",source_type:"prediction_site",homepage_url:"https://accuratepredict.com/",access_mode:"public_page_review",status:"pending_review",notes:"Fonctions à comparer : probabilités 1X2, marchés multiples, historique public des résultats et prévisions live. Les conditions interdisent le scraping ou la copie massive sans autorisation écrite."},
  {name:"ProTipster",source_type:"prediction_site",homepage_url:"https://www.protipster.com/",access_mode:"public_page_review",status:"pending_review",notes:"Fonctions à comparer : tips avant match et live, notation des tips 0 à 10, statistiques et classements des tipsters, coupons combinés. Une partie du contenu live est réservée à l’application."},
  {name:"Betiper",source_type:"prediction_site",homepage_url:"https://betiper.com/",access_mode:"public_page_review",status:"pending_review",notes:"Fonctions à comparer : consensus pondéré des pronostics, marchés 1X2, plus/moins 2,5 et BTTS, classement et statistiques des tipsters (ROI, réussite, cotes)."},
  {name:"Prebetone",source_type:"prediction_site",homepage_url:"https://prebetone.com/predictions",access_mode:"public_page_review",status:"pending_review",notes:"Fonctions à comparer : pronostics IA, experts et communauté, score de confiance, statistiques d’équipes, historique public, classements et suivi live. Les conditions interdisent l’accès automatisé sans permission; certains picks exigent un compte."}
 ];
 async function ensureDefaultSources(){
  for(const source of defaultSources){
   await db("intelligence_sources?on_conflict=name",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=minimal"},body:JSON.stringify(source)});
   const rows=await db("intelligence_sources?name=eq."+encodeURIComponent(source.name)+"&select=id&limit=1");
   if(rows.length) await db("intelligence_sources?id=eq."+encodeURIComponent(rows[0].id),{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({notes:source.notes})});
  }
 }
 app.get("/api/intelligence/sources",async(req,res)=>{try{await ensureDefaultSources();res.json({sources:await db("intelligence_sources?select=*&order=created_at.desc&limit=200")});}catch(e){res.status(e.status||500).json({error:e.message});}});
 app.get("/api/intelligence/predictions",async(req,res)=>{try{const q=new URLSearchParams({select:"*",order:"published_at.desc",limit:String(Math.min(200,Math.max(1,Number(req.query.limit)||50)))});if(req.query.status)q.set("status","eq."+clean(req.query.status,"statut",20));if(req.query.sport)q.set("sport","eq."+clean(req.query.sport,"sport",50));const a=await db("external_predictions?"+q.toString());res.json({predictions:a,results:a.length});}catch(e){res.status(e.status||500).json({error:e.message});}});
 app.get("/api/intelligence/coupons",async(req,res)=>{try{res.json({coupons:await db("public_coupons?select=*,coupon_selections(*)&order=published_at.desc&limit=100")});}catch(e){res.status(e.status||500).json({error:e.message});}});
 app.get("/api/intelligence/polls",async(req,res)=>{try{res.json({polls:await db("community_polls?select=*,community_poll_options(*)&order=observed_at.desc&limit=100")});}catch(e){res.status(e.status||500).json({error:e.message});}});
 app.get("/api/intelligence/performance",async(req,res)=>{try{const a=await db("external_predictions?select=source_id,source_name,status&limit=5000"),m={};for(const x of a){const k=x.source_id;if(!m[k])m[k]={source:x.source_name,total:0,won:0,lost:0,pending:0};m[k].total++;if(m[k][x.status]!==undefined)m[k][x.status]++;}res.json({performance:Object.values(m).map(x=>({...x,settled:x.won+x.lost,hitRate:x.won+x.lost?Math.round(x.won/(x.won+x.lost)*1000)/10:null,sampleWarning:x.won+x.lost<30?"Moins de 30 résultats réglés":null}))});}catch(e){res.status(e.status||500).json({error:e.message});}});
 app.get("/api/intelligence/compare",async(req,res)=>{try{const event=clean(req.query.event,"événement",200);const a=await db("external_predictions?event_name=ilike."+encodeURIComponent(event)+"&select=source_name,market,selection,odds,probability,published_at,status&order=published_at.desc&limit=100"),m={};for(const x of a){const k=x.market+" / "+x.selection;if(!m[k])m[k]={market:x.market,selection:x.selection,sources:[]};m[k].sources.push({name:x.source_name,odds:x.odds,probability:x.probability,publishedAt:x.published_at,status:x.status});}res.json({event,results:a.length,comparisons:Object.values(m),note:"La convergence des sources n’est pas une garantie."});}catch(e){res.status(e.status||500).json({error:e.message});}});
 app.post("/api/intelligence/ingest",async(req,res)=>{try{auth(req);const p=req.body||{};const name=clean(p.sourceName,"sourceName",160);let src=await db("intelligence_sources?name=eq."+encodeURIComponent(name)+"&select=*&limit=1");if(!src.length)src=await db("intelligence_sources",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify({name,source_type:p.sourceType||"tipster",homepage_url:p.sourceUrl||null,status:"pending_review",access_mode:"authorized_feed"})});const source=src[0];const tips=(Array.isArray(p.predictions)?p.predictions:[]).slice(0,100).map(x=>({source_id:source.id,source_name:source.name,source_item_id:String(x.sourceItemId||hash(x)),sport:x.sport||"football",competition:x.competition||null,event_name:clean(x.eventName,"événement",200),event_start:new Date(x.eventStart).toISOString(),market:clean(x.market,"marché",100),selection:clean(x.selection,"sélection",160),odds:x.odds==null?null:Number(x.odds),probability:x.probability==null?null:Number(x.probability),analysis:x.analysis||null,published_at:new Date(x.publishedAt||Date.now()).toISOString(),source_url:x.sourceUrl||null,raw_hash:hash(x),status:"pending"}));let saved=[];if(tips.length)saved=await db("external_predictions?on_conflict=source_id,source_item_id",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=representation"},body:JSON.stringify(tips)});res.status(201).json({status:"accepted",source:source.name,predictionsInserted:saved.length,duplicatesIgnored:tips.length-saved.length,couponsAndPolls:"Import coupons/sondages disponible via /api/intelligence/ingest-community avec une source autorisée."});}catch(e){res.status(e.status||500).json({error:e.message});}});
 app.post("/api/intelligence/ingest-community",async(req,res)=>{
  try{
   auth(req);
   const p=req.body||{};
   const name=clean(p.sourceName,"sourceName",160);
   let src=await db("intelligence_sources?name=eq."+encodeURIComponent(name)+"&select=*&limit=1");
   if(!src.length) src=await db("intelligence_sources",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify({name,source_type:"prediction_site",homepage_url:p.sourceUrl||null,status:"pending_review",access_mode:"authorized_feed"})});
   const source=src[0];
   let couponsSaved=0,couponSelectionsSaved=0,pollsSaved=0,pollOptionsSaved=0;
   for(const item of (Array.isArray(p.coupons)?p.coupons:[]).slice(0,50)){
    const sourceItemId=String(item.sourceItemId||hash(item));
    const coupon=[{source_id:source.id,source_item_id:sourceItemId,title:clean(item.title||item.eventName,"titre coupon",240),sport:item.sport||"football",published_at:new Date(item.publishedAt||Date.now()).toISOString(),source_url:item.sourceUrl||null,combined_odds:item.combinedOdds==null?null:Number(item.combinedOdds),raw_hash:hash(item),status:"pending"}];
    await db("public_coupons?on_conflict=source_id,source_item_id",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=minimal"},body:JSON.stringify(coupon)});
    const rows=await db("public_coupons?source_id=eq."+encodeURIComponent(source.id)+"&source_item_id=eq."+encodeURIComponent(sourceItemId)+"&select=id&limit=1");
    if(!rows.length) continue;
    const selections=(Array.isArray(item.selections)?item.selections:[]).slice(0,30).map((selection,index)=>({coupon_id:rows[0].id,position:index+1,event_name:clean(selection.eventName,"match coupon",200),market:clean(selection.market,"marché coupon",100),selection:clean(selection.selection,"sélection coupon",160),odds:selection.odds==null?null:Number(selection.odds)}));
    if(selections.length){await db("coupon_selections?on_conflict=coupon_id,position",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=minimal"},body:JSON.stringify(selections)});couponSelectionsSaved+=selections.length;}
    couponsSaved++;
   }
   for(const item of (Array.isArray(p.polls)?p.polls:[]).slice(0,50)){
    const sourceItemId=String(item.sourceItemId||hash(item));
    const poll=[{source_id:source.id,source_item_id:sourceItemId,event_name:clean(item.eventName,"événement sondage",200),question:clean(item.question,"question sondage",240),observed_at:new Date(item.observedAt||Date.now()).toISOString(),source_url:item.sourceUrl||null,total_votes:item.totalVotes==null?null:Number(item.totalVotes),raw_hash:hash(item)}];
    await db("community_polls?on_conflict=source_id,source_item_id",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=minimal"},body:JSON.stringify(poll)});
    const rows=await db("community_polls?source_id=eq."+encodeURIComponent(source.id)+"&source_item_id=eq."+encodeURIComponent(sourceItemId)+"&select=id&limit=1");
    if(!rows.length) continue;
    const options=(Array.isArray(item.options)?item.options:[]).slice(0,20).map(option=>({poll_id:rows[0].id,label:clean(option.label,"option vote",120),votes:option.votes==null?null:Number(option.votes),percentage:option.percentage==null?null:Number(option.percentage)}));
    for(const option of options){
     const existing=await db("community_poll_options?poll_id=eq."+encodeURIComponent(option.poll_id)+"&label=eq."+encodeURIComponent(option.label)+"&select=id&limit=1");
     if(existing.length){await db("community_poll_options?id=eq."+encodeURIComponent(existing[0].id),{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({votes:option.votes,percentage:option.percentage})});}
     else{await db("community_poll_options",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify([option])});}
     pollOptionsSaved++;
    }
    pollsSaved++;
   }
   res.status(201).json({status:"accepted",source:source.name,couponsSaved,couponSelectionsSaved,pollsSaved,pollOptionsSaved,warning:"N'envoyer que des données obtenues via une API, un flux ou une autorisation d'accès valide. Les doublons sont ignorés."});
  }catch(e){res.status(e.status||500).json({error:e.message});}
 });
 app.post("/api/intelligence/settle",async(req,res)=>{try{auth(req);const pending=await db("external_predictions?status=eq.pending&select=id&limit=1000"),out=[];for(const x of (req.body&&Array.isArray(req.body.results)?req.body.results:[])){if(!["won","lost","void"].includes(x.status)||!pending.some(p=>p.id===x.id))throw fail("Résultat invalide ou déjà réglé");await db("external_predictions?id=eq."+encodeURIComponent(x.id)+"&status=eq.pending",{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({status:x.status,settled_at:new Date().toISOString(),result_source:x.resultSource||"manual_verified"})});out.push({id:x.id,status:x.status});}res.json({settled:out.length,results:out});}catch(e){res.status(e.status||500).json({error:e.message});}});
};