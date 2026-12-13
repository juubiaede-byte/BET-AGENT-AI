(function(){
const API=(window.BET_AGENT_API_URL||"").replace(/\/+$/, "");
const $=id=>document.getElementById(id);
async function get(path){if(!API)throw Error("Adresse du serveur Cloudflare non configurée dans Paramètres.");const token=sessionStorage.getItem("BET_AGENT_ACCESS_TOKEN")||"";const r=await fetch(API+path,{headers:token?{Authorization:"Bearer "+token}:{}});const d=await r.json().catch(()=>({}));if(r.status===401&&typeof window.lockApp==="function")window.lockApp("Session expirée. Saisis à nouveau le mot de passe.");if(!r.ok)throw Error(d.error||"HTTP "+r.status);return d;}
function add(root,tag,value,cls){const e=document.createElement(tag);e.textContent=value==null?"—":String(value);if(cls)e.className=cls;root.appendChild(e);return e;}
function card(root,title){const c=document.createElement("div");c.className="card";add(c,"h3",title,"green");root.appendChild(c);return c;}
function date(v){return v?new Date(v).toLocaleString("fr-FR"):"date inconnue";}
async function overview(){const root=$("intelligence-overview");try{const d=await get("/api/intelligence/overview");root.replaceChildren();const c=card(root,"Vue d'ensemble");add(c,"p","Sources : "+d.sources.total+" • actives : "+d.sources.active+" • à vérifier : "+d.sources.pending,"notice");add(c,"p","Pronostics : "+d.predictions.total+" • en attente : "+d.predictions.pending+" • réglés : "+d.predictions.settled,"notice");add(c,"p","Taux historique : "+(d.predictions.hitRate==null?"non calculé":d.predictions.hitRate+"%"),"notice");add(c,"p","Coupons : "+d.coupons+" • sondages : "+d.polls,"notice");add(c,"p",d.warning,"notice");}catch(e){root.textContent="Indisponible : "+e.message+" (migration SQL requise).";}}
async function list(path,id,key){const root=$(id);try{const d=await get(path),arr=d[key]||[];root.replaceChildren();if(!arr.length){add(root,"p","Aucune donnée importée.","notice");return;}arr.forEach(x=>{const c=card(root,x.event_name||x.title||x.source_name||"Source");add(c,"p",(x.source_name||"")+" • "+(x.market||x.question||"")+" • "+date(x.published_at||x.observed_at),"notice");if(x.selection)add(c,"p",x.selection+" • cote "+(x.odds||"—")+" • probabilité "+(x.probability==null?"—":x.probability+"%"),"notice");(x.coupon_selections||[]).forEach(l=>add(c,"p",l.event_name+" — "+l.market+" : "+l.selection,"notice"));(x.community_poll_options||[]).forEach(o=>add(c,"p",o.label+" : "+(o.percentage==null?"—":o.percentage+"%")+" ("+(o.votes||0)+" votes)","notice"));if(x.source_url){const a=document.createElement("a");a.href=x.source_url;a.target="_blank";a.rel="noopener noreferrer";a.textContent="Voir la source";c.appendChild(a);}});}catch(e){root.textContent=e.message;}}
async function performance(){const root=$("intelligence-performance");try{const d=await get("/api/intelligence/performance");root.replaceChildren();(d.performance||[]).forEach(x=>{const c=card(root,x.source);add(c,"p","Réglés : "+x.settled+" • gagnés : "+x.won+" • perdus : "+x.lost+" • en attente : "+x.pending,"notice");add(c,"p","Réussite : "+(x.hitRate==null?"—":x.hitRate+"%"),"notice");if(x.sampleWarning)add(c,"p",x.sampleWarning,"small");});if(!d.performance.length)add(root,"p","Aucune performance calculable.","notice");}catch(e){root.textContent=e.message;}}
async function compare(){const q=$("intelligence-event").value.trim(),root=$("intelligence-comparison");if(!q){root.textContent="Indique un match.";return;}try{const d=await get("/api/intelligence/compare?event="+encodeURIComponent(q));root.replaceChildren();add(root,"p",d.results+" pronostics trouvés.","notice");d.comparisons.forEach(g=>{const c=card(root,g.market+" — "+g.selection);g.sources.forEach(s=>add(c,"p",s.name+" • cote "+(s.odds||"—")+" • probabilité "+(s.probability==null?"—":s.probability+"%")+" • "+date(s.publishedAt),"small"));});add(root,"p",d.note,"notice");}catch(e){root.textContent=e.message;}}
async function sources(){const root=$("intelligence-sources");try{const d=await get("/api/intelligence/sources"),arr=d.sources||[];root.replaceChildren();if(!arr.length){add(root,"p","Aucun site enregistré pour le moment. Les sources autorisées apparaîtront ici dès leur enregistrement.","notice");return;}arr.forEach(x=>{const c=card(root,x.name||"Source sans nom");add(c,"p","Type : "+(x.source_type||"non précisé")+" • Statut : "+(x.status||"à vérifier")+" • Accès : "+(x.access_mode||"non précisé"),"notice");if(x.homepage_url){const a=document.createElement("a");a.href=x.homepage_url;a.target="_blank";a.rel="noopener noreferrer";a.textContent="Ouvrir le site";c.appendChild(a);}if(x.notes)add(c,"p",x.notes,"small");});}catch(e){root.textContent=e.message;}}

async function agentRequest(path, options={}) {
  if (!API) throw Error("Adresse du serveur Cloudflare non configurée.");
  const token = sessionStorage.getItem("BET_AGENT_ACCESS_TOKEN") || "";
  const response = await fetch(API + path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && typeof window.lockApp === "function") window.lockApp("Session expirée. Saisis à nouveau le mot de passe.");
  if (!response.ok) throw Error(data.error || "HTTP " + response.status);
  return data;
}
function renderAgentObservations(root, observations) {
  root.replaceChildren();
  if (!observations.length) {
    add(root, "p", "Aucune observation enregistrée pour le moment.", "notice");
    return;
  }
  observations.forEach(item => {
    const event = item.event || {};
    const c = card(root, (event.home || "Domicile") + " — " + (event.away || "Extérieur"));
    add(c, "p", "Collecte : " + date(item.collectedAt) + " • Articles : " + (item.articlesFound || 0), "notice");
    add(c, "p", item.verdict || "Éléments de veille à vérifier.", "small");
    (item.articles || []).slice(0, 8).forEach(article => {
      const row = document.createElement("div");
      row.className = "notice";
      add(row, "strong", article.title || "Article sans titre");
      add(row, "p", (article.source || "Source inconnue") + " • " + date(article.publishedAt), "small");
      if (article.description) add(row, "p", article.description, "small");
      if (article.signals?.length) add(row, "p", "Signaux : " + article.signals.join(" • "), "small");
      if (article.googleNewsUrl && /^https:\/\/news\.google\.com\//i.test(article.googleNewsUrl)) {
        const link = document.createElement("a");
        link.href = article.googleNewsUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "Ouvrir la référence Google Actualités";
        row.appendChild(link);
      }
      c.appendChild(row);
    });
    (item.errors || []).forEach(error => add(c, "p", "Recherche " + error.category + " : " + error.message, "small error"));
  });
}
async function loadAgentStatus(root) {
  try {
    const status = await agentRequest("/api/intelligence/agent/status");
    add(root, "p", "Agent : " + status.status + " • Stockage : " + status.storage + " • Maximum : " + status.maxEventsPerRun + " matchs/collecte", "notice");
    add(root, "p", "Mode : " + status.mode + " • Dernière collecte : " + date(status.lastRunAt), "small");
    add(root, "p", (status.limitations || []).join(" "), "small");
  } catch (error) {
    add(root, "p", "État agent indisponible : " + error.message, "error");
  }
}
async function initAgent() {
  const section = $("intelligence");
  if (!section || $("intelligence-agent-panel")) return;
  const panel = document.createElement("div");
  panel.className = "card";
  panel.id = "intelligence-agent-panel";
  const heading = add(panel, "h3", "🤖 Agent autonome de veille externe", "green");
  add(panel, "p", "Recherche publique de références sur les pronostics, cotes, votes et actualités. Les éléments trouvés restent des preuves à vérifier : ils ne deviennent jamais automatiquement des pronostics validés.", "notice");
  const controls = document.createElement("div");
  const run = document.createElement("button");
  run.type = "button";
  run.textContent = "Lancer la collecte automatique";
  const refresh = document.createElement("button");
  refresh.type = "button";
  refresh.textContent = "Actualiser les observations";
  controls.append(run, refresh);
  panel.appendChild(controls);
  const status = document.createElement("div");
  const output = document.createElement("div");
  panel.append(status, output);
  section.prepend(panel);
  await loadAgentStatus(status);
  try {
    const recent = await agentRequest("/api/intelligence/agent/recent");
    renderAgentObservations(output, recent.observations || []);
  } catch (error) {
    add(output, "p", error.message, "error");
  }
  refresh.addEventListener("click", async () => {
    status.replaceChildren();
    output.replaceChildren();
    await loadAgentStatus(status);
    try {
      const recent = await agentRequest("/api/intelligence/agent/recent");
      renderAgentObservations(output, recent.observations || []);
    } catch (error) {
      add(output, "p", error.message, "error");
    }
  });
  run.addEventListener("click", async () => {
    run.disabled = true;
    run.textContent = "Collecte en cours…";
    status.replaceChildren();
    output.replaceChildren();
    add(status, "p", "Récupération des prochains matchs puis recherche de sources publiques…", "loading");
    try {
      const fixtures = await agentRequest("/api/fixtures");
      const events = (fixtures.response || []).slice(0, 5).map(match => ({
        home: match.homeTeam?.name,
        away: match.awayTeam?.name,
        competition: match.competition?.name,
        kickoff: match.utcDate
      })).filter(match => match.home && match.away);
      if (!events.length) throw Error("Aucun match programmé disponible. Vérifie la connexion Football-Data.org.");
      const result = await agentRequest("/api/intelligence/agent/run", {
        method: "POST",
        body: JSON.stringify({ events })
      });
      add(status, "p", "Collecte terminée : " + result.eventsProcessed + " matchs • " + result.articlesFound + " références trouvées.", "success");
      renderAgentObservations(output, result.observations || []);
    } catch (error) {
      add(status, "p", "Collecte non terminée : " + error.message, "error");
    } finally {
      run.disabled = false;
      run.textContent = "Lancer la collecte automatique";
      await loadAgentStatus(status);
    }
  });
}

async function webStatus(){const root=$("intelligence-web-status");if(!root)return;try{const d=await get("/api/intelligence/web/status");root.replaceChildren();const snapshots=d.snapshots||[];add(root,"p","Instantanés conservés : "+snapshots.length,"notice");if(!snapshots.length)add(root,"p","Aucune collecte enregistrée. Vérifier la migration SQL et le prochain déclenchement programmé.","small");snapshots.slice(0,12).forEach(x=>{const c=card(root,x.source_name+" — "+x.extraction_status);add(c,"p",date(x.observed_at)+" • lignes visibles : "+x.visible_record_count+" • HTTP "+(x.http_status||"—"),"small");add(c,"p",x.page_url,"small");if(x.error_message)add(c,"p",x.error_message,"error");});}catch(e){root.textContent="Collecteur indisponible : "+e.message;}}

async function loadSupervisorReports(root) {
  try {
    const data = await agentRequest("/api/supervisor/reports?limit=20");
    root.replaceChildren();
    const reports = data.reports || [];
    if (!reports.length) {
      add(root, "p", "Aucun rapport pour le moment. Le contrôleur publiera un rapport après la prochaine analyse automatique.", "notice");
      return;
    }
    reports.forEach(report => {
      const match = report.match || {};
      const c = card(root, (match.home || "Domicile") + " — " + (match.away || "Extérieur"));
      add(c, "p", "Contrôle : " + date(report.createdAt) + " • État : " + report.status, "notice");
      add(c, "p", report.conclusion || "Conclusion indisponible.", "notice");
      const deterministic = report.deterministic || {};
      if (deterministic.oneXtwoSum != null) add(c, "p", "Contrôle 1X2 : " + deterministic.oneXtwoSum + "% • échantillon domicile/extérieur : " + deterministic.homeVenueMatches + "/" + deterministic.awayVenueMatches, "small");
      (deterministic.issues || []).forEach(x => add(c, "p", "Anomalie : " + x, "error"));
      (deterministic.missingData || []).forEach(x => add(c, "p", "Donnée manquante : " + x, "small"));
      const models = report.models || {};
      ["groq", "gemini"].forEach(name => {
        const item = models[name];
        if (!item) return;
        const review = item.review || {};
        add(c, "p", name.toUpperCase() + " • " + review.verdict + " • confiance " + (review.confidence == null ? "non fournie" : review.confidence + "%"), "notice");
        add(c, "p", review.summary || "Résumé absent.", "small");
        (review.issues || []).forEach(x => add(c, "p", "Point à contrôler : " + x, "small"));
        (review.missingData || []).forEach(x => add(c, "p", "Manque : " + x, "small"));
      });
      (report.errors || []).forEach(x => add(c, "p", (x.provider || "IA") + " : " + x.message, "error"));
    });
  } catch (error) {
    root.textContent = "Rapports du superviseur indisponibles : " + error.message;
  }
}
async function initSupervisor() {
  const section = $("intelligence");
  if (!section || $("ai-supervisor-panel")) return;
  const panel = document.createElement("div");
  panel.className = "card";
  panel.id = "ai-supervisor-panel";
  add(panel, "h3", "🧠 Superviseur IA — contrôle automatique", "green");
  add(panel, "p", "Chaque analyse enregistrée est contrôlée par des vérifications techniques, Groq et Gemini. Les rapports sont conservés ici ; aucun résultat n'est garanti.", "notice");
  const status = document.createElement("div");
  const output = document.createElement("div");
  panel.append(status, output);
  section.prepend(panel);
  try {
    const state = await agentRequest("/api/supervisor/status");
    add(status, "p", "Groq : " + (state.groqConfigured ? "configuré" : "clé absente") + " • Gemini : " + (state.geminiConfigured ? "configuré" : "clé absente"), "notice");
    add(status, "p", "Plafond de sécurité : " + state.maxReportsPerDay + " rapports/jour • Conservation : " + state.retentionDays + " jours.", "small");
  } catch (error) {
    add(status, "p", "État du superviseur indisponible : " + error.message, "error");
  }
  await loadSupervisorReports(output);
  window.setInterval(() => { if (window.BET_AGENT_AUTHENTICATED) loadSupervisorReports(output); }, 60000);
}

function refresh(){overview();sources();list("/api/intelligence/predictions","intelligence-predictions","predictions");list("/api/intelligence/coupons","intelligence-coupons","coupons");list("/api/intelligence/polls","intelligence-polls","polls");performance();webStatus();}
document.addEventListener("DOMContentLoaded",()=>{$("intelligence-refresh").addEventListener("click",refresh);$("intelligence-compare").addEventListener("click",compare);const webRefresh=$("intelligence-web-refresh");if(webRefresh)webRefresh.addEventListener("click",webStatus);const initialize=()=>{if(!window.BET_AGENT_AUTHENTICATED)return;refresh();initAgent();initSupervisor();};window.addEventListener("bet-agent-unlocked",initialize);if(window.BET_AGENT_AUTHENTICATED)initialize();});
})();