const express = require("express");
const cors = require("cors");
const registerIntelligence = require("./intelligence");
const registerIntelligenceAgent = require("./intelligence-agent");
const { registerWebPredictionCollectors } = require("./web-prediction-collectors");
const { registerFootballProviderHub } = require("./football-provider-hub");
const { cleanName: normalizeProviderTeamName } = require("./football-provider-normalizer");
const { buildProviderFusion } = require("./provider-evidence-fusion");
const registerAiSupervisor = require("./ai-supervisor");
const { registerLaboratoryIntelligence } = require("./laboratory-intelligence");
const { registerCouponPerformance } = require("./coupon-performance");
const buildForecastResearch = require("./forecast-research-engine");
const buildOutcomeBasinAtlas = require("./outcome-basin-atlas");
const { evaluateHistoricalPredictions } = require("./historical-evaluation-engine");
const { buildModelDisagreement } = require("./model-disagreement-engine");
const { auditDataQuality } = require("./data-quality-audit");
const { runMonteCarlo } = require("./monte-carlo-engine");
const { buildDiscoveryResearch } = require("./discovery-research-engine");
const { buildResearchPriority } = require("./research-priority-engine");
const { buildDecisionModel } = require("./single-match-decision-engine");
const { buildContextualAdjustment } = require("./match-context-engine");
const { buildExternalEvidence, eventMatchesFixture } = require("./external-evidence-engine");
const { applyPublicVoteWeight } = require("./public-vote-weight-engine");
const { getTheRundownOdds } = require("./therundown-odds-provider");
const { buildMatchNewsEvidence } = require("./match-news-evidence-engine");
const { LEAGUE_FOLDERS, seasonCode, buildMatchStatisticsEvidence } = require("./match-statistics-evidence-engine");

const app = express();
app.use(cors());
app.use(express.json({ limit: "100kb" }));

// =====================================
// ACCES PRIVE : SESSION SIGNEE 1 HEURE
// Les secrets sont fournis par Cloudflare, jamais par le code public.
// =====================================
const APP_ACCESS_PASSWORD = process.env.APP_ACCESS_PASSWORD || "";
const APP_SESSION_SECRET = process.env.APP_SESSION_SECRET || process.env.CRON_SECRET || "";
const ACCESS_SESSION_MS = 60 * 60 * 1000;
const accessLoginAttempts = new Map();

function bytesToBase64Url(bytes) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replaceAll("+", "-").replaceAll("/", "_");
}

function base64UrlToText(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return atob(padded);
}

async function accessSigningKey() {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(APP_SESSION_SECRET + ":BET_AGENT_AI_PRIVATE_SESSION_V1"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

async function createAccessToken(expiresAt) {
  const payload = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ exp: expiresAt })));
  const key = await accessSigningKey();
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return payload + "." + bytesToBase64Url(signature);
}

async function verifyAccessToken(token) {
  if (!APP_SESSION_SECRET || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  try {
    const key = await accessSigningKey();
    const signatureText = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const signaturePadded = signatureText + "=".repeat((4 - signatureText.length % 4) % 4);
    const signatureBinary = atob(signaturePadded);
    const signature = Uint8Array.from(signatureBinary, char => char.charCodeAt(0));
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      signature,
      new TextEncoder().encode(parts[0])
    );
    if (!valid) return null;
    const payload = JSON.parse(base64UrlToText(parts[0]));
    if (!Number.isFinite(payload.exp) || payload.exp <= Date.now()) return null;
    return { expiresAt: payload.exp };
  } catch {
    return null;
  }
}

async function passwordMatches(candidate) {
  const encoder = new TextEncoder();
  const [expected, actual] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(APP_ACCESS_PASSWORD)),
    crypto.subtle.digest("SHA-256", encoder.encode(candidate))
  ]);
  const a = new Uint8Array(expected);
  const b = new Uint8Array(actual);
  let difference = 0;
  for (let index = 0; index < a.length; index++) difference |= a[index] ^ b[index];
  return difference === 0;
}

app.get("/api/auth/status", (req, res) => {
  res.json({ enabled: Boolean(APP_ACCESS_PASSWORD && APP_SESSION_SECRET.length >= 32) });
});

app.post("/api/auth/login", async (req, res) => {
  if (!APP_ACCESS_PASSWORD || APP_SESSION_SECRET.length < 32) {
    return res.status(503).json({
      error: "Protection non configurée. Ajoute APP_ACCESS_PASSWORD dans les secrets Cloudflare et vérifie que CRON_SECRET est présent (ou configure APP_SESSION_SECRET)."
    });
  }
  const client = String(req.headers["cf-connecting-ip"] || req.ip || "unknown");
  const now = Date.now();
  const attempt = accessLoginAttempts.get(client) || { count: 0, since: now };
  if (now - attempt.since > 15 * 60 * 1000) {
    attempt.count = 0;
    attempt.since = now;
  }
  if (attempt.count >= 5) {
    return res.status(429).json({ error: "Trop de tentatives. Réessaie dans 15 minutes." });
  }
  const candidate = typeof req.body?.password === "string" ? req.body.password : "";
  if (candidate.length > 128 || !(await passwordMatches(candidate))) {
    attempt.count += 1;
    accessLoginAttempts.set(client, attempt);
    return res.status(401).json({ error: "Mot de passe incorrect." });
  }
  accessLoginAttempts.delete(client);
  const expiresAt = Date.now() + ACCESS_SESSION_MS;
  const token = await createAccessToken(expiresAt);
  res.json({ token, expiresAt, expiresIn: ACCESS_SESSION_MS });
});

app.use(async (req, res, next) => {
  if (!req.path.startsWith("/api/") || req.method === "OPTIONS") return next();
  if (req.path === "/api/auth/status" || req.path === "/api/auth/login" || req.path === "/api/intelligence/agent/status" || (req.method === "POST" && req.path === "/api/intelligence/agent/run")) return next();
  // Le job CRON garde son authentification Bearer CRON_SECRET existante.
  if (req.path === "/api/jobs/daily-report") return next();
  if (!APP_ACCESS_PASSWORD || APP_SESSION_SECRET.length < 32) {
    return res.status(503).json({ error: "Protection privée non configurée sur le serveur." });
  }
  const authorization = String(req.headers.authorization || "");
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const session = await verifyAccessToken(token);
  if (!session) return res.status(401).json({ error: "Session absente ou expirée. Déverrouille à nouveau l'application." });
  req.accessSession = session;
  next();
});

app.get("/api/auth/session", (req, res) => {
  res.json({ valid: true, expiresAt: req.accessSession.expiresAt });
});

registerIntelligence(app);
registerIntelligenceAgent(app);
registerWebPredictionCollectors(app);
const footballProviderHub = registerFootballProviderHub(app, { getCache, setCache });
const aiSupervisor = registerAiSupervisor(app);
registerLaboratoryIntelligence(app);
registerCouponPerformance(app);

const PORT = process.env.PORT || 3000;

// =====================================
// CONFIGURATION 4.5
// =====================================

const MAX_HOUR = 60;
const MAX_DAY = 180;
const API_REQUEST_RETENTION_MS = 24 * 60 * 60 * 1000;
const PERMANENT_RETENTION_TIMESTAMP = "9999-12-31T23:59:59.999Z";
const CACHE_FIXTURES_MS = 15 * 60 * 1000; // Repli court si le flux ne contient aucun coup d'envoi exploitable.
const MATCH_CACHE_AFTER_KICKOFF_MS = 3 * 60 * 60 * 1000;
function fixtureCalendarCacheDuration(data) {
  const now = Date.now();
  const end = now + 48 * 60 * 60 * 1000;
  const upcomingStatuses = new Set(["SCHEDULED", "TIMED"]);
  const matches = Array.isArray(data && data.matches) ? data.matches : [];
  const kickoffs = matches
    .filter(match => {
      const kickoff = new Date(match && match.utcDate).getTime();
      const status = String(match && match.status || "").toUpperCase();
      return Number.isFinite(kickoff) && kickoff >= now && kickoff <= end && upcomingStatuses.has(status);
    })
    .map(match => new Date(match.utcDate).getTime());
  if (!kickoffs.length) return CACHE_FIXTURES_MS;
  return Math.max(CACHE_FIXTURES_MS, Math.max(...kickoffs) + MATCH_CACHE_AFTER_KICKOFF_MS - now);
}
const CACHE_CATALOG_MS = 12 * 60 * 60 * 1000;
const RESEARCH_CACHE_MS = 6 * 60 * 60 * 1000;
const MAX_RESEARCH_PER_DAY = 10;
const MAX_SEARCHES_PER_MATCH = 6;
const MAX_RESULTS_PER_SEARCH = 8;

const DAILY_REPORT_RETENTION_DAYS = 30;
const DAILY_REPORT_RETENTION_MS =
  DAILY_REPORT_RETENTION_DAYS * 24 * 60 * 60 * 1000;

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SECRET_KEY;

const FOOTBALL_DATA_TOKEN = process.env.FOOTBALL_DATA_TOKEN;
const FOOTBALL_CHARTS_KEY = process.env.FOOTBALL_CHARTS_KEY;
const THESPORTSDB_KEY = process.env.THESPORTSDB_KEY || "123";

const GROQ_API_KEY = process.env.GROQ_API_KEY;
const CRON_SECRET = process.env.CRON_SECRET;
const GROQ_MODEL = "openai/gpt-oss-120b";

// =====================================
// OUTILS GENERAUX
// =====================================

function httpError(message, status = 500) {
const error = new Error(message);
error.status = status;
return error;
}

function safeArray(value) {
return Array.isArray(value) ? value : [];
}

function validateTeamName(value, fieldName) {
const name = String(value || "").trim();

if (!name || name.length > 100) {
throw httpError(
`${fieldName} doit contenir entre 1 et 100 caractères.`,
400
);
}

return name;
}

function average(values) {
if (!values.length) return 0;
return values.reduce((a, b) => a + b, 0) / values.length;
}

function poisson(lambda, goals) {
let factorial = 1;

for (let i = 2; i <= goals; i++) factorial *= i;

return Math.exp(-lambda) * Math.pow(lambda, goals) / factorial;
}

function percent(value) {
return Math.round(value * 1000) / 10;
}

function isoDate(date) {
return new Date(date).toISOString();
}

function safeNumber(value) {
const number = Number(value);
return Number.isFinite(number) ? number : null;
}

// =====================================
// SUPABASE
// =====================================

function dbHeaders(extra = {}) {
return {
apikey: SUPABASE_KEY,
Authorization: `Bearer ${SUPABASE_KEY}`,
"Content-Type": "application/json",
...extra
};
}

function checkDatabaseConfig() {
if (!SUPABASE_URL || !SUPABASE_KEY) {
throw new Error("Configuration Supabase manquante.");
}
}

async function dbRequest(path, options = {}) {
checkDatabaseConfig();

const response = await fetch(
`${SUPABASE_URL}/rest/v1/${path}`,
{
...options,
headers: dbHeaders(options.headers || {})
}
);

if (!response.ok) {
const message = await response.text();
console.error("Supabase:", message);
throw new Error("Erreur de base de données.");
}

const text = await response.text();
return text ? JSON.parse(text) : null;
}

// =====================================
// NETTOYAGE
// =====================================

async function cleanupExpired() {
  const now = new Date().toISOString();
  const requestCutoff = new Date(
    Date.now() - API_REQUEST_RETENTION_MS
  ).toISOString();
  const reportCutoff = new Date(
    Date.now() - DAILY_REPORT_RETENTION_MS
  ).toISOString().slice(0, 10);

  // Les analyses et pronostics sont des archives permanentes :
  // aucun nettoyage automatique ne les supprime, quelle que soit leur date.
  await Promise.all([
    dbRequest(
      `api_cache?expires_at=lt.${encodeURIComponent(now)}`,
      { method: "DELETE" }
    ),
    dbRequest(
      `api_requests?requested_at=lt.${encodeURIComponent(requestCutoff)}`,
      { method: "DELETE" }
    ),
    dbRequest(
      `daily_reports?report_date=lt.${encodeURIComponent(reportCutoff)}`,
      { method: "DELETE" }
    )
  ]);
}

let cleanupRunning = false;

async function scheduledCleanup() {
if (cleanupRunning) return;

cleanupRunning = true;

try {
await cleanupExpired();
} catch (error) {
console.error("Nettoyage:", error.message);
} finally {
cleanupRunning = false;
}
}

// Cloudflare Workers are event-driven: cleanup runs on demand in protected API routes.

// =====================================
// QUOTAS PERSISTANTS
// =====================================

async function reserveRequest(provider) {
const result = await dbRequest("rpc/reserve_api_request", {
method: "POST",
body: JSON.stringify({
p_provider: provider,
p_max_hour: MAX_HOUR,
p_max_day: MAX_DAY
})
});

const row = Array.isArray(result) ? result[0] : result;

if (!row || !row.allowed) {
throw httpError("Quota API atteint.", 429);
}

return {
hourlyUsed: Number(row.hourly_used),
dailyUsed: Number(row.daily_used)
};
}

async function getUsage() {
const hourAgo = new Date(
Date.now() - 60 * 60 * 1000
).toISOString();

const dayAgo = new Date(
Date.now() - 24 * 60 * 60 * 1000
).toISOString();

const rows = await dbRequest(
`api_requests?select=requested_at&requested_at=gt.${encodeURIComponent(dayAgo)}`
);

const hourly = rows.filter(
item => item.requested_at > hourAgo
).length;

return {
hourly: {
used: hourly,
remaining: Math.max(0, MAX_HOUR - hourly),
limit: MAX_HOUR
},
daily: {
used: rows.length,
remaining: Math.max(0, MAX_DAY - rows.length),
limit: MAX_DAY
}
};
}

// =====================================
// CACHE PERSISTANT
// =====================================

async function getCache(key) {
const encoded = encodeURIComponent(key);

const rows = await dbRequest(
`api_cache?cache_key=eq.${encoded}&select=data,expires_at&limit=1`
);

if (!rows.length) return null;

const item = rows[0];

if (new Date(item.expires_at).getTime() <= Date.now()) {
await dbRequest(
`api_cache?cache_key=eq.${encoded}`, 
{ method: "DELETE" }
);
return null;
}

return item.data;
}

async function setCache(key, provider, data, duration) {
const expires = new Date(
Date.now() + duration
).toISOString();

await dbRequest("api_cache?on_conflict=cache_key", {
method: "POST",
headers: {
Prefer: "resolution=merge-duplicates,return=minimal"
},
body: JSON.stringify({
cache_key: key,
provider,
data,
created_at: new Date().toISOString(),
expires_at: expires
})
});
}

// =====================================
// APPELS API CENTRALISES
// =====================================

const trackedFetchInFlight = new Map();
async function trackedFetch(url, provider, options = {}, cacheDuration = CACHE_FIXTURES_MS) {
  const cached = await getCache(url);
  if (cached !== null) return { data: cached, fromCache: true };
  if (trackedFetchInFlight.has(url)) {
    const shared = await trackedFetchInFlight.get(url);
    return { data: shared.data, fromCache: true, sharedRequest: true };
  }
  const request = (async () => {
    await reserveRequest(provider);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    let response;
    try { response = await fetch(url, { ...options, signal: controller.signal }); }
    finally { clearTimeout(timeout); }
    if (!response.ok) throw httpError(`Erreur ${provider}: HTTP ${response.status}`, response.status);
    const data = await response.json();
    const effectiveCacheDuration = typeof cacheDuration === "function"
      ? cacheDuration(data)
      : cacheDuration;
    if (Number.isFinite(effectiveCacheDuration) && effectiveCacheDuration > 0) {
      await setCache(url, provider, data, effectiveCacheDuration);
    }
    return { data, fromCache: false };
  })();
  trackedFetchInFlight.set(url, request);
  try { return await request; }
  finally { if (trackedFetchInFlight.get(url) === request) trackedFetchInFlight.delete(url); }
}

// Téléchargement texte contrôlé pour les CSV publics : cache, quota et timeout.
const trackedTextFetchInFlight = new Map();
async function trackedTextFetch(url, provider, cacheDuration = 12 * 60 * 60 * 1000) {
  const cached = await getCache(url);
  if (cached && typeof cached.text === "string") return { data: cached.text, fromCache: true };
  if (trackedTextFetchInFlight.has(url)) {
    const shared = await trackedTextFetchInFlight.get(url);
    return { data: shared.data, fromCache: true, sharedRequest: true };
  }
  const request = (async () => {
    await reserveRequest(provider);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    let response;
    try { response = await fetch(url, { signal: controller.signal }); }
    finally { clearTimeout(timeout); }
    if (!response.ok) throw httpError(`Erreur ${provider}: HTTP ${response.status}`, response.status);
    const data = await response.text();
    if (!data || data.length > 8 * 1024 * 1024) throw httpError(`Fichier ${provider} vide ou trop volumineux.`, 502);
    await setCache(url, provider, { text: data }, cacheDuration);
    return { data, fromCache: false };
  })();
  trackedTextFetchInFlight.set(url, request);
  try { return await request; }
  finally { if (trackedTextFetchInFlight.get(url) === request) trackedTextFetchInFlight.delete(url); }
}

async function getMatchStatisticsEvidence(fixture) {
  const code = String(fixture?.competition?.code || "").toUpperCase();
  const folder = LEAGUE_FOLDERS[code];
  if (!folder) {
    return buildMatchStatisticsEvidence({ fixture, csvText: null });
  }
  const season = seasonCode(fixture?.utcDate);
  if (!season) {
    return { status: "unavailable", source: "open-matchday", reason: "Saison ou date inconnue." };
  }
  const url = `https://raw.githubusercontent.com/oladeeayo/open-matchday/master/data/${folder}/results_${season}.csv`;
  try {
    const result = await trackedTextFetch(url, "OPEN_MATCHDAY", 12 * 60 * 60 * 1000);
    return {
      ...buildMatchStatisticsEvidence({ fixture, csvText: result.data, minimumSample: 5 }),
      cache: result.fromCache,
      sourceUrl: "https://github.com/oladeeayo/open-matchday"
    };
  } catch (error) {
    return {
      status: "unavailable",
      source: "open-matchday",
      competitionCode: code,
      folder,
      season,
      reason: String(error.message || error).slice(0, 200)
    };
  }
}

// =====================================
// FOURNISSEUR FOOTBALL-DATA
// =====================================

async function footballDataFetch(
endpoint,
cacheDuration = CACHE_FIXTURES_MS
) {
if (!FOOTBALL_DATA_TOKEN) {
throw httpError(
"Jeton FOOTBALL_DATA_TOKEN manquant dans les secrets Cloudflare du Worker.",
503
);
}

return trackedFetch(
`https://api.football-data.org/v4/${endpoint}`, 
"FOOTBALL_DATA",
{
headers: {
"X-Auth-Token": FOOTBALL_DATA_TOKEN
}
},
cacheDuration
);
}

app.get("/api/providers/football-data/test", async (req, res) => {
try {
const result = await footballDataFetch(
"competitions/",
CACHE_CATALOG_MS
);

const competitions = safeArray(  
  result.data.competitions  
).map(c => ({  
  id: c.id,  
  name: c.name,  
  country: c.area?.name,  
  countryCode: c.area?.code,  
  code: c.code,  
  type: c.type,  
  emblem: c.emblem  
}));  

res.json({  
  provider: "Football-Data.org",  
  status: "connected",  
  competitionsAvailable: competitions.length,  
  competitions,  
  cache: result.fromCache,  
  quotas: await getUsage()  
});

} catch (error) {
res.status(error.status || 500).json({
provider: "Football-Data.org",
status: "error",
message: error.message,
quotas: await getUsage().catch(() => null)
});
}
});

// =====================================
// FOURNISSEUR FOOTBALL CHARTS
// =====================================

async function footballChartsFetch(endpoint) {
if (!FOOTBALL_CHARTS_KEY) {
throw httpError(
"Clé FOOTBALL_CHARTS_KEY manquante dans les secrets Cloudflare du Worker.",
503
);
}

return trackedFetch(
`https://footballcharts-backend.onrender.com/api/v1/${endpoint}`, 
"FOOTBALL_CHARTS",
{
headers: {
Authorization: `Bearer ${FOOTBALL_CHARTS_KEY}`
}
},
CACHE_CATALOG_MS
);
}

app.get("/api/providers/football-charts/test", async (req, res) => {
try {
const result = await footballChartsFetch("leagues/");
const data = result.data;

const leagues = Array.isArray(data)  
  ? data  
  : safeArray(data.leagues || data.results);  

res.json({  
  provider: "Football Charts",  
  status: "connected",  
  leaguesAvailable: leagues.length,  
  leagues,  
  teamsEndpoint: "Non confirmé : aucune route équipes n'est appelée.",  
  cache: result.fromCache,  
  quotas: await getUsage()  
});

} catch (error) {
res.status(error.status || 500).json({
provider: "Football Charts",
status: "error",
message: error.message,
quotas: await getUsage().catch(() => null)
});
}
});

// =====================================
// FOURNISSEUR THESPORTSDB
// =====================================

async function theSportsDBFetch(endpoint) {
const url =
`https://www.thesportsdb.com/api/v1/json/${THESPORTSDB_KEY}/${endpoint}`;

return trackedFetch(
url,
"THESPORTSDB",
{},
CACHE_CATALOG_MS
);
}

app.get("/api/providers/thesportsdb/test", async (req, res) => {
try {
const result = await theSportsDBFetch("all_leagues.php");
const leagues = safeArray(result.data.leagues);

res.json({  
  provider: "TheSportsDB",  
  status: "connected",  
  leaguesAvailable: leagues.length,  
  footballLeaguesAvailable: leagues.filter(  
    league =>  
      String(league.strSport || "").toLowerCase() === "soccer"  
  ).length,  
  leagues,  
  cache: result.fromCache,  
  quotas: await getUsage()  
});

} catch (error) {
res.status(error.status || 500).json({
provider: "TheSportsDB",
status: "error",
message: error.message,
quotas: await getUsage().catch(() => null)
});
}
});

// =====================================
// CATALOGUE MULTI-FOURNISSEURS
// =====================================

app.get("/api/catalog", async (req, res) => {
const providers = [];
const errors = [];

try {
const result = await footballDataFetch(
"competitions/",
CACHE_CATALOG_MS
);

const competitions = safeArray(  
  result.data.competitions  
).map(c => ({  
  provider: "football-data",  
  id: String(c.id),  
  name: c.name,  
  country: c.area?.name || "",  
  countryCode: c.area?.code || "",  
  code: c.code || "",  
  type: c.type || "",  
  emblem: c.emblem || ""  
}));  

providers.push({  
  provider: "Football-Data.org",  
  status: "connected",  
  count: competitions.length,  
  competitions  
});

} catch (error) {
errors.push({
provider: "Football-Data.org",
message: error.message
});

providers.push({  
  provider: "Football-Data.org",  
  status: "error",  
  count: 0,  
  competitions: []  
});

}

try {
const result = await footballChartsFetch("leagues/");
const raw = Array.isArray(result.data)
? result.data
: safeArray(result.data.leagues || result.data.results);

const competitions = raw.map(league => ({  
  provider: "football-charts",  
  id: String(  
    league.league ||  
    league.id ||  
    league.idLeague ||  
    league.name ||  
    ""  
  ),  
  name: league.name || league.league || "Championnat",  
  country: league.country || "",  
  seasons: safeArray(league.seasons),  
  url: league.url || ""  
}));  

providers.push({  
  provider: "Football Charts",  
  status: "connected",  
  count: competitions.length,  
  competitions,  
  teamsAvailable: false  
});

} catch (error) {
errors.push({
provider: "Football Charts",
message: error.message
});

providers.push({  
  provider: "Football Charts",  
  status: "error",  
  count: 0,  
  competitions: []  
});

}

try {
const result = await theSportsDBFetch("all_leagues.php");

const raw = safeArray(result.data.leagues).filter(  
  league =>  
    String(league.strSport || "").toLowerCase() === "soccer"  
);  

const competitions = raw.map(league => ({  
  provider: "thesportsdb",  
  id: String(league.idLeague || ""),  
  name: league.strLeague || "Championnat",  
  country: league.strCountry || "",  
  alternateName: league.strLeagueAlternate || ""  
}));  

providers.push({  
  provider: "TheSportsDB",  
  status: "connected",  
  count: competitions.length,  
  competitions  
});

} catch (error) {
errors.push({
provider: "TheSportsDB",
message: error.message
});

providers.push({  
  provider: "TheSportsDB",  
  status: "error",  
  count: 0,  
  competitions: []  
});

}

const total = providers.reduce(
(sum, item) => sum + item.count,
0
);

res.json({
app: "BET AGENT AI",
version: "4.5",
status: total > 0 ? "completed" : "unavailable",
totalCompetitionEntries: total,
providers,
errors
});
});

// =====================================
// CATALOGUE DES EQUIPES
// =====================================

app.get("/api/catalog/teams", async (req, res) => {
try {
const provider = String(
req.query.provider || ""
).trim().toLowerCase();

const competitionId = String(  
  req.query.competitionId || req.query.leagueId || ""  
).trim();  

if (!competitionId || competitionId.length > 50) {  
  throw httpError(  
    "Indique competitionId (ou leagueId).",  
    400  
  );  
}  

let teams = [];  
let cache = false;  
let providerName = "";  

if (provider === "football-data") {  
  providerName = "Football-Data.org";  

  const result = await footballDataFetch(  
    `competitions/${encodeURIComponent(competitionId)}/teams`,  
    CACHE_CATALOG_MS  
  );  

  cache = result.fromCache;  

  teams = safeArray(result.data.teams).map(team => ({  
    id: team.id,  
    name: team.name,  
    shortName: team.shortName || "",  
    tla: team.tla || "",  
    crest: team.crest || ""  
  }));  

} else if (provider === "thesportsdb") {  
  providerName = "TheSportsDB";  

  const result = await theSportsDBFetch(  
    `lookup_all_teams.php?id=${encodeURIComponent(competitionId)}`  
  );  

  cache = result.fromCache;  

  teams = safeArray(result.data.teams).map(team => ({  
    id: team.idTeam,  
    name: team.strTeam,  
    shortName: team.strTeamShort || "",  
    country: team.strCountry || "",  
    badge: team.strTeamBadge || ""  
  }));  

} else if (provider === "football-charts") {  
  throw httpError(  
    "Endpoint des équipes Football Charts non confirmé.",  
    501  
  );  
} else {  
  throw httpError("Fournisseur invalide.", 400);  
}  

res.json({  
  app: "BET AGENT AI",  
  version: "4.5",  
  provider: providerName,  
  competitionId,  
  results: teams.length,  
  teams,  
  cache  
});

} catch (error) {
res.status(error.status || 500).json({
status: "error",
message: error.message
});
}
});

// =====================================
// RECHERCHE GOOGLE ACTUALITES
// =====================================

let researchDay = new Date().toISOString().slice(0, 10);
let researchCount = 0;

function checkResearchLimit() {
const today = new Date().toISOString().slice(0, 10);

if (today !== researchDay) {
researchDay = today;
researchCount = 0;
}

if (researchCount >= MAX_RESEARCH_PER_DAY) {
throw httpError(
"Limite quotidienne de recherches Internet atteinte.",
429
);
}

researchCount++;
}

function decodeXml(value = "") {
return String(value)
.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
.replace(/&#x([0-9a-f]+);/gi, (_, n) =>
String.fromCharCode(parseInt(n, 16))
)
.replace(/&#(\d+);/g, (_, n) =>
String.fromCharCode(Number(n))
)
.replace(/&lt;/g, "<")
.replace(/&gt;/g, ">")
.replace(/&quot;/g, '"')
.replace(/&apos;/g, "'")
.replace(/&amp;/g, "&");
}

function cleanText(value = "") {
return decodeXml(value)
.replace(/<[^>]*>/g, " ")
.replace(/\s+/g, " ")
.trim();
}

function getXmlTag(block, tag) {
const expression = new RegExp(
  "<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)<\\/" + tag + ">",
  "i"
);

const match = block.match(expression);
return match ? cleanText(match[1]) : "";
}

function parseGoogleNewsRSS(xml) {
const blocks =
xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) || [];

return blocks.map(block => {
const title = getXmlTag(block, "title");
const link = getXmlTag(block, "link");
const published = getXmlTag(block, "pubDate");
const description = getXmlTag(block, "description");
const source = getXmlTag(block, "source");

const timestamp = Date.parse(published);

return {
  title,
  link,
  source: source || "Source non précisée",
  publishedAt: Number.isFinite(timestamp)
    ? new Date(timestamp).toISOString()
    : null,
  description: description.slice(0, 700)
};
}).filter(item =>
item.title &&
item.link &&
/^https:\/\/news\.google\.com\//i.test(item.link)
);
}

async function googleNewsSearch(query, quotaState = null) {
const cacheKey = `GOOGLE_NEWS_RSS:${query}`;
const cached = await getCache(cacheKey);

if (cached !== null) return { ...cached, fromCache: true };
// Une recherche approfondie ne consomme qu'une unité si au moins une requête sort du cache.
if (quotaState && !quotaState.counted) {
  checkResearchLimit();
  quotaState.counted = true;
}

const params = new URLSearchParams({
q: query,
hl: "fr",
gl: "FR",
ceid: "FR:fr"
});

const url =
`https://news.google.com/rss/search?${params.toString()}`;

const controller = new AbortController();
const timeout = setTimeout(
() => controller.abort(),
12000
);

let response;

try {
response = await fetch(url, {
signal: controller.signal,
headers: {
"User-Agent": "BET-AGENT-AI/4.5",
Accept: "application/rss+xml, application/xml, text/xml"
}
});
} finally {
clearTimeout(timeout);
}

if (!response.ok) {
throw new Error(
`Google Actualités HTTP ${response.status}.`
);
}

const xml = await response.text();

if (!xml.includes("<rss") && !xml.includes("<feed")) {
throw new Error("Réponse RSS invalide.");
}

const articles = parseGoogleNewsRSS(xml)
.slice(0, MAX_RESULTS_PER_SEARCH);

const result = {
query,
articles,
resultCount: articles.length,
fromCache: false
};

await setCache(
cacheKey,
"GOOGLE_NEWS_RSS",
result,
RESEARCH_CACHE_MS
);

return result;
}

function buildResearchPlan(home, away) {
return [
{
category: "Match et actualités",
query: `"${home}" "${away}" football match actualités`
},
{
category: "Blessures domicile",
query: `"${home}" blessures blessés suspendus football`
},
{
category: "Blessures extérieur",
query: `"${away}" blessures blessés suspendus football`
},
{
category: "Compositions et tactique",
query: `"${home}" "${away}" compositions probables football`
}
];
}

function buildFollowUpPlan(home, away, articles) {
const text = articles.map(article =>
`${article.title} ${article.description}`
).join(" ").toLowerCase();

const pattern =
/\b(blessé|blessure|injury|injured|absent|absence|suspendu|suspension|forfait|incertain|doubtful|out for|ruled out)\b/i;

if (!pattern.test(text)) return [];

return [
{
category: "Vérification des absences",
query: `"${home}" OR "${away}" blessure joueur forfait dernière nouvelle`
},
{
category: "Remplaçants et compositions",
query: `"${home}" "${away}" remplaçant titulaire absent composition`
}
];
}

function detectPossibleAbsences(articles) {
const pattern =
/\b(blessé|blessure|injury|injured|absent|absence|suspendu|suspension|forfait|incertain|doubtful|ruled out)\b/i;

return articles
.filter(article =>
pattern.test(`${article.title} ${article.description}`)
)
.map(article => ({
title: article.title,
source: article.source,
publishedAt: article.publishedAt,
link: article.link,
status: "Information à vérifier",
warning:
"La présence de mots liés aux absences ne confirme pas une blessure."
}));
}

app.get("/api/research", async (req, res) => {
try {
const home = validateTeamName(req.query.home, "home");
const away = validateTeamName(req.query.away, "away");

if (home.toLowerCase() === away.toLowerCase()) {  
  throw httpError("Les équipes doivent être différentes.", 400);  
}  

checkResearchLimit();  

const plan = buildResearchPlan(home, away);  
const searches = [];  
const searchErrors = [];  
const researchQuotaState = { counted: false };  
let articles = [];  

for (const item of plan) {  
  try {  
    const result = await googleNewsSearch(item.query, researchQuotaState);  

    searches.push({  
      category: item.category,  
      query: item.query,  
      results: result.resultCount,  
      cache: result.fromCache  
    });  

    articles.push(...result.articles);  
  } catch (error) {  
    searchErrors.push({  
      query: item.query,  
      message: error.message  
    });  
  }  
}  

const uniqueArticles = list => {  
  const seen = new Set();  

  return list.filter(article => {  
    if (seen.has(article.link)) return false;  
    seen.add(article.link);  
    return true;  
  });  
};  

articles = uniqueArticles(articles);  

const followUps = buildFollowUpPlan(  
  home,  
  away,  
  articles  
);  

for (const item of followUps.slice(  
  0,  
  MAX_SEARCHES_PER_MATCH - searches.length  
)) {  
  try {  
    const result = await googleNewsSearch(item.query, researchQuotaState);  

    searches.push({  
      category: item.category,  
      query: item.query,  
      results: result.resultCount,  
      cache: result.fromCache  
    });  

    articles.push(...result.articles);  
  } catch (error) {  
    searchErrors.push({  
      query: item.query,  
      message: error.message  
    });  
  }  
}  

articles = uniqueArticles(articles);  

articles.sort((a, b) =>  
  new Date(b.publishedAt || 0).getTime() -  
  new Date(a.publishedAt || 0).getTime()  
);  

res.json({  
  app: "BET AGENT AI",  
  version: "4.5",  
  status: "completed",  
  teams: { home, away },  
  searchEngine: "Google Actualités RSS",  
  searchesGenerated: searches.length,  
  searches,  
  articlesFound: articles.length,  
  articles,  
  possibleAbsences: detectPossibleAbsences(articles),  
  followUpTriggered: followUps.length > 0,  
  errors: searchErrors,  
  researchUsage: {  
    usedToday: researchCount,  
    remainingToday: Math.max(  
      0,  
      MAX_RESEARCH_PER_DAY - researchCount  
    ),  
    dailyLimit: MAX_RESEARCH_PER_DAY  
  },  
  footballApiQuotas: await getUsage()  
});

} catch (error) {
res.status(error.status || 500).json({
status: "error",
message: error.message
});
}
});

// =====================================
// MATCHS DANS LES 48 PROCHAINES HEURES
// =====================================

// =====================================
// MATCHS EN DIRECT + VOTES + PRONOSTICS
// =====================================

app.get("/api/live", async (req, res) => {
try {
  const now = new Date();
  const dateFrom = now.toISOString().slice(0, 10);
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const result = await footballDataFetch(`matches?dateFrom=${dateFrom}&dateTo=${tomorrow}`, 90 * 1000);
  const liveStatuses = new Set(["IN_PLAY", "PAUSED", "EXTRA_TIME", "PENALTY_SHOOTOUT", "LIVE"]);
  const matches = safeArray(result.data.matches).filter(match =>
    liveStatuses.has(String(match.status || "").toUpperCase())
  );
  const fixtureIds = matches.filter(match => match.id != null)
    .map(match => `"football-data:${String(match.id).replace(/[^0-9]/g, "")}"`)
    .filter(id => id !== '"football-data:"');
  let predictions = [];
  let polls = [];
  if (fixtureIds.length) {
    predictions = await dbRequest(`predictions?fixture_id=in.(${fixtureIds.join(",")})&status=eq.pending&select=fixture_id,home_team,away_team,market,selection,line,probability,match_start&order=probability.desc&limit=500`);
  }
  try {
    polls = await dbRequest("community_polls?select=id,event_name,question,observed_at,source_url,total_votes,community_poll_options(label,votes,percentage)&order=observed_at.desc&limit=300");
  } catch (pollError) {
    console.warn("Votes live indisponibles:", pollError.message);
  }
  const norm = value => String(value || "").toLocaleLowerCase("fr").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const response = matches.map(match => {
    const fixtureId = `football-data:${match.id}`;
    const home = match.homeTeam?.name || "Domicile";
    const away = match.awayTeam?.name || "Extérieur";
    const relatedPolls = polls.filter(poll => {
      const pollText = norm(poll.event_name + " " + poll.question);
      return norm(home) && norm(away) && pollText.includes(norm(home)) && pollText.includes(norm(away));
    }).slice(0, 5);
    const saved = predictions.filter(item => item.fixture_id === fixtureId)
      .filter(item => ["1X2", "DOUBLE_CHANCE", "TOTAL_GOALS", "BTTS", "EXACT_SCORE"].includes(item.market))
      .sort((a, b) => Number(b.probability || 0) - Number(a.probability || 0)).slice(0, 5);
    const currentScore = match.score?.fullTime;
    return {
      id: match.id, fixtureId, competition: match.competition?.name || "Compétition",
      home, away, status: match.status, utcDate: match.utcDate,
      score: { home: currentScore?.home ?? null, away: currentScore?.away ?? null },
      predictions: saved,
      predictionLabel: saved.length ? "Probabilités calculées avant le match, non recalculées en direct." : "Aucun pronostic préalable enregistré pour ce match.",
      polls: relatedPolls,
      votesAvailable: relatedPolls.reduce((sum, poll) => sum + Number(poll.total_votes || 0), 0)
    };
  });
  res.json({
    provider: "Football-Data.org", results: response.length, matches: response,
    updatedAt: new Date().toISOString(), refreshSeconds: 120, cache: result.fromCache,
    note: "Les votes proviennent uniquement des sondages communautaires importés. Les probabilités affichées sont des calculs pré-match, pas une prédiction recalculée avec les événements du direct."
  });
} catch (error) {
  res.status(error.status || 500).json({ error: error.message, matches: [], quotas: await getUsage().catch(() => null) });
}
});

app.get("/api/fixtures", async (req, res) => {
try {
  await scheduledCleanup();
  const now = new Date();
  const end = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  const dateFrom = now.toISOString().slice(0, 10);
  const dateTo = end.toISOString().slice(0, 10);

  // Le calendrier mémorisé par le cycle quotidien est servi en priorité.
  let competitionCodes = [];
  let catalogueWarning = null;
  let result = null;
  let queryMode = "daily_persisted_cache";
  const dailyCalendar = await getCache("BET_DAILY_FIXTURE_CALENDAR");
  if (dailyCalendar && Array.isArray(dailyCalendar.matches)) {
    result = { data: { matches: dailyCalendar.matches }, fromCache: true };
  } else {
    try {
      const catalogue = await footballDataFetch("competitions/", CACHE_CATALOG_MS);
      competitionCodes = Array.from(new Set(safeArray(catalogue.data.competitions)
        .map(item => String(item.code || "").trim())
        .filter(code => /^[A-Z0-9_-]{2,12}$/.test(code))));
    } catch (catalogueError) {
      catalogueWarning = "Catalogue des compétitions indisponible : " + catalogueError.message;
    }
    const params = new URLSearchParams({ dateFrom, dateTo });
    if (competitionCodes.length) params.set("competitions", competitionCodes.join(","));
    queryMode = competitionCodes.length ? "all_accessible_competitions" : "provider_default";
    try {
      result = await footballDataFetch("matches?" + params.toString(), fixtureCalendarCacheDuration);
    } catch (filteredError) {
      if (!competitionCodes.length) throw filteredError;
      catalogueWarning = (catalogueWarning ? catalogueWarning + " " : "") +
        "Recherche filtrée indisponible; nouvelle tentative sans filtre de compétitions.";
      result = await footballDataFetch("matches?dateFrom=" + dateFrom + "&dateTo=" + dateTo, fixtureCalendarCacheDuration);
      queryMode = "provider_default_fallback";
    }
  }

  const rawMatches = safeArray(result.data.matches);
  const upcomingStatuses = new Set(["SCHEDULED", "TIMED"]);
  const seen = new Set();
  const fixtures = rawMatches.filter(match => {
    const kickoff = new Date(match.utcDate);
    const status = String(match.status || "").toUpperCase();
    if (!Number.isFinite(kickoff.getTime()) || kickoff < now || kickoff > end) return false;
    if (!upcomingStatuses.has(status)) return false;
    const key = String(match.id || "") || [
      match.homeTeam && match.homeTeam.name,
      match.awayTeam && match.awayTeam.name,
      match.utcDate
    ].join("|");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => new Date(a.utcDate) - new Date(b.utcDate));

  const statusCounts = rawMatches.reduce((acc, match) => {
    const status = String(match.status || "UNKNOWN").toUpperCase();
    acc[status] = (acc[status] || 0) + 1;
    return acc;
  }, {});

  res.json({
    provider: "Football-Data.org",
    results: fixtures.length,
    response: fixtures,
    windowHours: 48,
    queryMode,
    competitionsQueried: competitionCodes,
    competitionsCount: competitionCodes.length,
    rawResults: rawMatches.length,
    statusCounts,
    cache: result.fromCache,
    warning: catalogueWarning,
    quotas: await getUsage()
  });
} catch (error) {
  res.status(error.status || 500).json({
    error: error.message,
    response: [],
    quotas: await getUsage().catch(() => null)
  });
}
});

// =====================================
// MOTEUR POISSON
// =====================================

function validateForm(form, label, required = true) {
if (!Array.isArray(form)) {
if (required) {
throw httpError(
`${label} : indique 3 à 10 résultats.`, 
400
);
}
return null;
}

if (form.length < 3 || form.length > 10) {
throw httpError(
`${label} : indique entre 3 et 10 matchs.`, 
400
);
}

const valid = form.every(match =>
match &&
Number.isFinite(Number(match.gf)) &&
Number.isFinite(Number(match.ga)) &&
Number(match.gf) >= 0 &&
Number(match.ga) >= 0 &&
Number.isInteger(Number(match.gf)) &&
Number.isInteger(Number(match.ga))
);

if (!valid) {
throw httpError(
`${label} : gf et ga doivent être des buts entiers positifs.`, 
400
);
}

return form.map(match => ({
gf: Number(match.gf),
ga: Number(match.ga)
}));
}

function analyzeMatch(home, away, context = {}) {
const homeHomeForm = validateForm(
home.homeForm || home.form,
"Forme domicile",
true
);

const awayAwayForm = validateForm(
away.awayForm || away.form,
"Forme extérieure",
true
);

const homeAwayForm = home.awayForm
? validateForm(home.awayForm, "Forme extérieure domicile", true)
: null;

const awayHomeForm = away.homeForm
? validateForm(away.homeForm, "Forme domicile extérieur", true)
: null;

const homeAttack = average(
homeHomeForm.map(match => match.gf)
);

const homeDefense = average(
homeHomeForm.map(match => match.ga)
);

const awayAttack = average(
awayAwayForm.map(match => match.gf)
);

const awayDefense = average(
awayAwayForm.map(match => match.ga)
);

const baseExpectedGoals = {
  home: Math.max(0.15, Math.min(4.5, (homeAttack + awayDefense) / 2)),
  away: Math.max(0.15, Math.min(4.5, (awayAttack + homeDefense) / 2))
};
const contextualAnalysis = buildContextualAdjustment({
  expectedGoals: baseExpectedGoals,
  standings: context.contextualData && context.contextualData.standings,
  headToHead: context.contextualData && context.contextualData.headToHead,
  rest: context.contextualData && context.contextualData.rest,
  homeTeamId: home.id,
  awayTeamId: away.id
});
const expectedHome = contextualAnalysis.adjustedExpectedGoals.home;
const expectedAway = contextualAnalysis.adjustedExpectedGoals.away;

let homeWin = 0;
let draw = 0;
let awayWin = 0;
let over15 = 0;
let over25 = 0;
let over35 = 0;
let btts = 0;

for (let h = 0; h <= 10; h++) {
for (let a = 0; a <= 10; a++) {
const p =
poisson(expectedHome, h) *
poisson(expectedAway, a);

if (h > a) homeWin += p;  
  else if (h === a) draw += p;  
  else awayWin += p;  

  if (h + a >= 2) over15 += p;  
  if (h + a >= 3) over25 += p;  
  if (h + a >= 4) over35 += p;  
  if (h > 0 && a > 0) btts += p;  
}

}


const expectedGoals = { home: expectedHome, away: expectedAway };
const decisionModel = buildDecisionModel({
  expectedGoals,
  bookmakerOdds: Array.isArray(context.bookmakerOdds) ? context.bookmakerOdds : null,
  requireBookmakerOdds: context.requireBookmakerOdds === true,
  dataQuality: {
    homeMatches: homeHomeForm.length,
    awayMatches: awayAwayForm.length,
    homeVenueConfirmed: context.homeVenueConfirmed === true,
    awayVenueConfirmed: context.awayVenueConfirmed === true
  }
});
if (decisionModel.probabilities) {
  homeWin = decisionModel.probabilities.homeWin / 100;
  draw = decisionModel.probabilities.draw / 100;
  awayWin = decisionModel.probabilities.awayWin / 100;
  over15 = decisionModel.probabilities.over15 / 100;
  over25 = decisionModel.probabilities.over25 / 100;
  over35 = decisionModel.probabilities.over35 / 100;
  btts = decisionModel.probabilities.bttsYes / 100;
}
const forecastResearch = buildForecastResearch({
  homeForm: homeHomeForm,
  awayForm: awayAwayForm,
  expectedGoals
});
const outcomeBasinAtlas = buildOutcomeBasinAtlas({ expectedGoals });
const monteCarlo = runMonteCarlo({ expectedGoals, simulations: 10000 });
const discoveryResearch = buildDiscoveryResearch({
  homeForm: homeHomeForm,
  awayForm: awayAwayForm,
  expectedGoals
});
const modelDisagreement = buildModelDisagreement({
  probabilities: {
    homeWin: percent(homeWin),
    draw: percent(draw),
    awayWin: percent(awayWin)
  },
  forecastResearch,
  outcomeBasinAtlas,
  monteCarlo
});
const researchPriority = buildResearchPriority({
  homeForm: homeHomeForm,
  awayForm: awayAwayForm,
  forecastResearch,
  atlas: outcomeBasinAtlas,
  disagreement: modelDisagreement
});

return {
method: "Poisson + ajustements contextuels prudents (classement, confrontations directes, repos)",

contextualAnalysis,

decision: decisionModel.decision,

marketProbabilities: decisionModel.probabilities,

marketCandidates: decisionModel.candidates,

unavailableMarkets: decisionModel.unavailableMarkets,

expectedGoals: {  
  home: Number(expectedHome.toFixed(2)),  
  away: Number(expectedAway.toFixed(2))  
},  

probabilities: {  
  homeWin: percent(homeWin),  
  draw: percent(draw),  
  awayWin: percent(awayWin),  
  over15: percent(over15),  
  over25: percent(over25),  
  over35: percent(over35),  
  under25: percent(1 - over25),  
  btts: percent(btts)  
},  

data: {  
  homeTeamHomeMatches: homeHomeForm.length,  
  awayTeamAwayMatches: awayAwayForm.length,  
  homeTeamAwayMatches: homeAwayForm ? homeAwayForm.length : 0,  
  awayTeamHomeMatches: awayHomeForm ? awayHomeForm.length : 0,  
  additionalSplitFormsProvided: Boolean(  
    homeAwayForm && awayHomeForm  
  )  
},  

calculation: {  
  homeExpectedGoals:  
    "Moyenne entre buts marqués à domicile par l'équipe qui reçoit et buts encaissés à l'extérieur par l'équipe visiteuse.",  
  awayExpectedGoals:  
    "Moyenne entre buts marqués à l'extérieur par l'équipe visiteuse et buts encaissés à domicile par l'équipe qui reçoit."  
},  

forecastResearch,

outcomeBasinAtlas,

monteCarlo,

discoveryResearch,

modelDisagreement,

researchPriority,

warning:
  "Estimation statistique basée sur les résultats fournis. Elle ne garantit pas le résultat."

};
}

// =====================================
// GENERATION DES PRONOSTICS 4.5
// =====================================

function predictionKey(
fixtureId,
market,
selection,
line = null
) {
return [
String(fixtureId),
market,
selection,
line === null ? "" : String(line)
].join("|").toLowerCase();
}

function makePredictionRows({
fixtureId,
home,
away,
kickoff,
analysis
}) {
const lambdaHome = analysis.expectedGoals.home;
const lambdaAway = analysis.expectedGoals.away;
const rows = [];

function add(market, selection, probability, line = null) {
const p = safeNumber(probability);

rows.push({  
  prediction_key: predictionKey(  
    fixtureId,  
    market,  
    selection,  
    line  
  ),  
  fixture_id: String(fixtureId),  
  home_team: home,  
  away_team: away,  
  match_start: kickoff,  
  market,  
  selection,  
  line,  
  probability: p === null ? null : Math.max(  
    0,  
    Math.min(100, p)  
  ),  
  status: p === null ? "unavailable" : "pending",  
  expires_at: PERMANENT_RETENTION_TIMESTAMP  
});

}

// Calcul des probabilités exactes sur une grille de scores.
const grid = [];
let homeWin = 0;
let draw = 0;
let awayWin = 0;
let bttsYes = 0;
let totalOver = {
0.5: 0,
1.5: 0,
2.5: 0,
3.5: 0,
4.5: 0
};

let homeGoals = Array(7).fill(0);
let awayGoals = Array(7).fill(0);

for (let h = 0; h <= 12; h++) {
for (let a = 0; a <= 12; a++) {
const probability =
poisson(lambdaHome, h) *
poisson(lambdaAway, a);

grid.push({  
    home: h,  
    away: a,  
    probability  
  });  

  if (h > a) homeWin += probability;  
  else if (h === a) draw += probability;  
  else awayWin += probability;  

  if (h > 0 && a > 0) bttsYes += probability;  

  const total = h + a;  

  for (const line of Object.keys(totalOver)) {  
    if (total > Number(line)) {  
      totalOver[line] += probability;  
    }  
  }  

  if (h < 7) homeGoals[h] += probability;  
  if (a < 7) awayGoals[a] += probability;  
}

}

// 1X2
add("1X2", "1", percent(homeWin));
add("1X2", "X", percent(draw));
add("1X2", "2", percent(awayWin));

// Double chance
add("DOUBLE_CHANCE", "1X", percent(homeWin + draw));
add("DOUBLE_CHANCE", "X2", percent(draw + awayWin));
add("DOUBLE_CHANCE", "12", percent(homeWin + awayWin));

// Draw no bet
const homeDnb = homeWin + draw > 0
? homeWin / (homeWin + awayWin)
: 0;

const awayDnb = homeWin + awayWin > 0
? awayWin / (homeWin + awayWin)
: 0;

add("DNB", "DOMICILE", percent(homeDnb));
add("DNB", "EXTERIEUR", percent(awayDnb));

// Buts équipe domicile et extérieur
for (let goals = 1; goals <= 6; goals++) {
const homeProbability = homeGoals
.slice(goals)
.reduce((sum, value) => sum + value, 0);

const awayProbability = awayGoals  
  .slice(goals)  
  .reduce((sum, value) => sum + value, 0);  

add(  
  "TEAM_GOALS_HOME",  
  `PLUS_${goals}`,  
  percent(homeProbability),  
  goals - 0.5  
);  

add(  
  "TEAM_GOALS_AWAY",  
  `PLUS_${goals}`,  
  percent(awayProbability),  
  goals - 0.5  
);

}

// Total buts
for (const line of Object.keys(totalOver)) {
const over = totalOver[line];

add(  
  "TOTAL_GOALS",  
  `OVER_${line}`,  
  percent(over),  
  Number(line)  
);  

add(  
  "TOTAL_GOALS",  
  `UNDER_${line}`,  
  percent(1 - over),  
  Number(line)  
);

}

// Les deux équipes marquent
add("BTTS", "YES", percent(bttsYes));
add("BTTS", "NO", percent(1 - bttsYes));

// Scores exacts : les 5 probabilités les plus élevées
grid.sort((a, b) => b.probability - a.probability);

for (const score of grid.slice(0, 5)) {
add(
"EXACT_SCORE",
`${score.home}-${score.away}`, 
percent(score.probability)
);
}

// Marchés non disponibles sans statistiques réelles
const unavailableMarkets = [
["CORNERS_TOTAL", "STATISTIQUES_REQUISES"],
["CORNERS_HOME", "STATISTIQUES_REQUISES"],
["CORNERS_AWAY", "STATISTIQUES_REQUISES"],
["YELLOW_CARDS", "STATISTIQUES_REQUISES"],
["RED_CARDS", "STATISTIQUES_REQUISES"],
["FOULS_TOTAL", "STATISTIQUES_REQUISES"],
["FOULS_HOME", "STATISTIQUES_REQUISES"],
["FOULS_AWAY", "STATISTIQUES_REQUISES"],
["OFFSIDES_TOTAL", "STATISTIQUES_REQUISES"],
["OFFSIDES_HOME", "STATISTIQUES_REQUISES"],
["OFFSIDES_AWAY", "STATISTIQUES_REQUISES"],
["HALF_TIME_RESULT", "DONNEES_MI_TEMPS_REQUISES"],
["SECOND_HALF_RESULT", "DONNEES_MI_TEMPS_REQUISES"],
["HALF_TIME_GOALS", "DONNEES_MI_TEMPS_REQUISES"],
["SECOND_HALF_GOALS", "DONNEES_MI_TEMPS_REQUISES"]
];

for (const [market, selection] of unavailableMarkets) {
add(market, selection, null);
}

return rows;
}

async function saveAutomaticPredictions(params) {
const decision = params.analysis && params.analysis.decision;
const pick = decision && decision.status === "recommended"
  ? decision.recommendation
  : null;

// Aucune ligne n'est créée si le moteur ne peut pas défendre une sélection.
if (!pick || !Number.isFinite(Number(pick.probability))) return [];

const row = {
  prediction_key: predictionKey(params.fixtureId, pick.market, pick.selection, pick.line),
  fixture_id: String(params.fixtureId),
  home_team: params.home,
  away_team: params.away,
  match_start: params.kickoff,
  market: pick.market,
  selection: pick.selection,
  line: pick.line == null ? null : pick.line,
  probability: Math.max(0, Math.min(100, Number(pick.probability))),
  status: "pending",
  expires_at: PERMANENT_RETENTION_TIMESTAMP
};

await dbRequest("predictions?on_conflict=prediction_key", {
  method: "POST",
  headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
  body: JSON.stringify([row])
});
return [row];
}

// =====================================
// ANALYSE MANUELLE
// =====================================

app.post("/api/analyze/manual", async (req, res) => {
try {
const { home, away } = req.body || {};

if (!home || !away) {  
  throw httpError("Les deux équipes sont obligatoires.", 400);  
}  

const homeName = validateTeamName(  
  home.name,  
  "Nom de l'équipe domicile"  
);  

const awayName = validateTeamName(  
  away.name,  
  "Nom de l'équipe extérieure"  
);  

if (homeName.toLowerCase() === awayName.toLowerCase()) {  
  throw httpError("Les équipes doivent être différentes.", 400);  
}  

const analysis = analyzeMatch(home, away);  

res.json({  
  app: "BET AGENT AI",  
  version: "4.5",  
  status: "Analyse manuelle calculée",  
  saved: false,  
  teams: {  
    home: homeName,  
    away: awayName  
  },  
  analysis,  
  note:  
    "Analyse manuelle non associée à un match programmé. Aucun pronostic n'est enregistré dans l'historique."  
});

} catch (error) {
res.status(error.status || 400).json({
error: error.message
});
}
});

// =====================================
// ANALYSE PROGRAMMEE + ENREGISTREMENT
// =====================================

app.post("/api/analyze", async (req, res) => {
try {
await scheduledCleanup();

const {  
  home,  
  away,  
  fixtureId,
  matchStart,
  competition
} = req.body || {};  

if (!home || !away || !fixtureId || !matchStart) {  
  throw httpError(  
    "Match, équipes et date de coup d'envoi obligatoires.",  
    400  
  );  
}  

const kickoff = new Date(matchStart);  
const now = new Date();  
const end = new Date(  
  now.getTime() + 48 * 60 * 60 * 1000  
);  

if (  
  Number.isNaN(kickoff.getTime()) ||  
  kickoff < now ||  
  kickoff > end  
) {  
  throw httpError(  
    "Ce match n'est pas dans les 48 prochaines heures.",  
    400  
  );  
}  

const homeName = validateTeamName(  
  home.name,  
  "Nom de l'équipe domicile"  
);  

const awayName = validateTeamName(  
  away.name,  
  "Nom de l'équipe extérieure"  
);  

if (homeName.toLowerCase() === awayName.toLowerCase()) {  
  throw httpError("Les équipes doivent être différentes.", 400);  
}  

const rundownOdds = await getTheRundownOdds({
  competition: competition && (competition.name || competition),
  home: homeName,
  away: awayName,
  kickoff: kickoff.toISOString(),
  cacheStore: { getCache, setCache, reserveRequest }
});
const analysis = analyzeMatch(home, away, {
  bookmakerOdds: rundownOdds.odds,
  requireBookmakerOdds: true
});
analysis.bookmakerOdds = {
  status: rundownOdds.status,
  source: "TheRundown",
  sportId: rundownOdds.sportId || null,
  eventId: rundownOdds.eventId || null,
  collectedAt: rundownOdds.collectedAt || null,
  cached: Boolean(rundownOdds.cached),
  quoteCount: safeArray(rundownOdds.odds).length,
  reason: rundownOdds.reason || null,
  limitations: safeArray(rundownOdds.limitations)
};
const created = new Date();  

const analysisExpires = PERMANENT_RETENTION_TIMESTAMP;

const rawFixtureId = String(fixtureId);
const fixtureKey = rawFixtureId.startsWith("football-data:") || rawFixtureId.startsWith("manual-hub:")
  ? rawFixtureId
  : `football-data:${rawFixtureId}`;  

// Sauvegarde permanente de l'analyse  
await dbRequest("match_analyses", {  
  method: "POST",  
  headers: {  
    Prefer: "return=minimal"  
  },  
  body: JSON.stringify({  
    fixture_id: fixtureKey,  
    home_team: homeName,  
    away_team: awayName,  
    match_start: kickoff.toISOString(),  
    analysis,  
    created_at: created.toISOString(),  
    expires_at: analysisExpires  
  })  
});  

// Sauvegarde automatique de tous les marchés calculables  
const predictions = await saveAutomaticPredictions({  
  fixtureId: fixtureKey,  
  home: homeName,  
  away: awayName,  
  kickoff: kickoff.toISOString(),  
  analysis  
});  

res.json({  
  app: "BET AGENT AI",  
  version: "4.5",  
  status: "Analyse et pronostics enregistrés",  
  teams: {  
    home: homeName,  
    away: awayName  
  },  
  fixtureId: fixtureKey,  
  analysis,  
  predictions: {  
    generated: predictions.length,  
    saved: true,  
    available: predictions.filter(  
      item => item.status === "pending"  
    ).length,  
    unavailable: predictions.filter(  
      item => item.status === "unavailable"  
    ).length  
  },  
  retentionPolicy: "permanent"  
});

} catch (error) {
console.error("Analyse:", error.message);

res.status(error.status || 400).json({  
  error: error.message  
});

}
});


// =====================================
// ANALYSE AUTOMATIQUE PAR LOTS

async function getRecentTeamForm(teamId, venue, kickoff) {
  if (!teamId) throw httpError("Identifiant d'équipe indisponible.",422);
  const result=await footballDataFetch(`teams/${encodeURIComponent(teamId)}/matches?status=FINISHED&limit=100`,6*60*60*1000);
  const matches=safeArray(result.data.matches).filter(m=>{
    const x=m.score?.fullTime;
    return m.status==="FINISHED"&&Number.isInteger(x?.home)&&Number.isInteger(x?.away)&&m.utcDate;
  }).sort((a,b)=>new Date(b.utcDate)-new Date(a.utcDate));
  const exact=matches.filter(m=>venue==="HOME"?Number(m.homeTeam?.id)===Number(teamId):Number(m.awayTeam?.id)===Number(teamId));
  const selected=(exact.length>=3?exact:matches).slice(0,5);
  if(selected.length<3)throw httpError("Historique insuffisant : moins de 3 résultats terminés disponibles.",422);
  const kickoffMs=new Date(kickoff||Date.now()).getTime();
  const lastMatchMs=matches.length?new Date(matches[0].utcDate).getTime():NaN;
  const restDays=Number.isFinite(lastMatchMs)?Math.max(0,Number(((kickoffMs-lastMatchMs)/86400000).toFixed(1))):null;
  const daysAgo=days=>matches.filter(m=>kickoffMs-new Date(m.utcDate).getTime()<=days*86400000&&kickoffMs>=new Date(m.utcDate).getTime()).length;
  return {
    form:selected.map(m=>{const isHome=Number(m.homeTeam?.id)===Number(teamId);return {gf:isHome?m.score.fullTime.home:m.score.fullTime.away,ga:isHome?m.score.fullTime.away:m.score.fullTime.home};}),
    exactVenue:exact.length>=3,matchesUsed:selected.length,cache:result.fromCache,
    restDays,recentMatches7d:daysAgo(7),recentMatches14d:daysAgo(14),
    lastPlayedAt:matches[0]?.utcDate||null
  };
}
async function getFixtureContext(fixture, forms) {
  const competitionId=fixture.competition?.id;
  const matchId=fixture.id;
  const rest={homeDays:forms.home.restDays,awayDays:forms.away.restDays};
  const output={
    standings:{home:null,away:null,status:"unavailable"},
    headToHead:{matches:[],status:"unavailable",sample:0},
    newsResearch:{status:"not_started",searches:[],errors:[],evidence:{status:"unavailable",observations:[],coverage:{}}},
    rest:{
      ...rest,
      homeMatches7d:forms.home.recentMatches7d,
      awayMatches7d:forms.away.recentMatches7d,
      homeMatches14d:forms.home.recentMatches14d,
      awayMatches14d:forms.away.recentMatches14d
    }
  };
  const tasks=[];
  if(competitionId!==undefined&&competitionId!==null){
    tasks.push(footballDataFetch(`competitions/${encodeURIComponent(competitionId)}/standings`,6*60*60*1000)
      .then(result=>{
        const tables=safeArray(result.data.standings);
        const total=tables.find(item=>String(item.type||"").toUpperCase()==="TOTAL")||tables[0];
        const rows=safeArray(total&&total.table);
        const findTeam=id=>rows.find(row=>Number(row.team?.id)===Number(id))||null;
        output.standings={
          home:findTeam(fixture.homeTeam?.id),
          away:findTeam(fixture.awayTeam?.id),
          status:findTeam(fixture.homeTeam?.id)&&findTeam(fixture.awayTeam?.id)?"available":"partial",
          competition:result.data.competition?.name||fixture.competition?.name||null,
          updatedAt:result.data.season?.currentMatchday?null:null,
          cache:result.fromCache
        };
      }).catch(error=>{output.standings.status="unavailable";output.standings.reason=String(error.message||error).slice(0,180);})
    );
  }
  if(matchId!==undefined&&matchId!==null){
    tasks.push(footballDataFetch(`matches/${encodeURIComponent(matchId)}/head2head?limit=10`,12*60*60*1000)
      .then(result=>{
        const matches=safeArray(result.data.matches).filter(match=>match.status==="FINISHED");
        output.headToHead={matches,status:matches.length?"available":"empty",sample:matches.length,cache:result.fromCache};
      }).catch(error=>{output.headToHead.status="unavailable";output.headToHead.reason=String(error.message||error).slice(0,180);})
    );
  }
  const homeName=String(fixture.homeTeam?.name||"");
  const awayName=String(fixture.awayTeam?.name||"");
  const newsPlan=[
    {category:"Absences et suspensions",query:"("+JSON.stringify(homeName)+" OR "+JSON.stringify(awayName)+") (injury OR injured OR suspension OR suspended OR blessure OR forfait OR absent)"},
    {category:"Compositions et tactiques",query:"("+JSON.stringify(homeName)+" "+JSON.stringify(awayName)+") (lineup OR formation OR tactical OR pressing OR composition probable OR tactique)"}
  ];
  tasks.push(Promise.all(newsPlan.map(async item=>{
    try{
      const result=await googleNewsSearch(item.query);
      return {category:item.category,query:item.query,resultCount:result.resultCount,fromCache:result.fromCache,articles:result.articles};
    }catch(error){
      output.newsResearch.errors.push({category:item.category,message:String(error.message||error).slice(0,180)});
      return {category:item.category,resultCount:0,articles:[]};
    }
  })).then(results=>{
    output.newsResearch.searches=results.map(({articles,...item})=>item);
    const articles=results.flatMap(item=>safeArray(item.articles));
    const unique=Array.from(new Map(articles.filter(item=>item.link).map(item=>[item.link,item])).values());
    output.newsResearch.evidence=buildMatchNewsEvidence({articles:unique,home:homeName,away:awayName,kickoff:fixture.utcDate});
    output.newsResearch.status=output.newsResearch.errors.length
      ? (output.newsResearch.evidence.observations.length?"partial":"unavailable")
      : output.newsResearch.evidence.status;
  }));
  await Promise.all(tasks);
  return output;
}
async function getExternalEvidence(fixture) {
  const kickoff=new Date(fixture.utcDate);
  const kickoffMs=kickoff.getTime();
  if(!Number.isFinite(kickoffMs))return {status:"unavailable",reason:"Date du match invalide.",observations:[],consensus:[],polls:[]};
  const from=new Date(kickoffMs-36*60*60*1000).toISOString();
  const to=new Date(kickoffMs+3*60*60*1000).toISOString();
  const errors=[];
  let predictions=[];
  let pollRows=[];
  const requests=await Promise.allSettled([
    dbRequest(`external_predictions?select=source_name,source_item_id,event_name,event_start,market,selection,odds,probability,published_at,source_url,status&sport=eq.football&event_start=gte.${encodeURIComponent(from)}&event_start=lte.${encodeURIComponent(to)}&published_at=gte.${encodeURIComponent(from)}&published_at=lte.${encodeURIComponent(kickoff.toISOString())}&status=eq.pending&order=published_at.desc&limit=200`),
    dbRequest(`community_polls?select=id,source_id,event_name,question,observed_at,source_url,total_votes&observed_at=gte.${encodeURIComponent(from)}&observed_at=lte.${encodeURIComponent(kickoff.toISOString())}&limit=200`)
  ]);
  if(requests[0].status==="fulfilled")predictions=safeArray(requests[0].value);
  else errors.push("Pronostics externes: "+String(requests[0].reason?.message||requests[0].reason).slice(0,160));
  if(requests[1].status==="fulfilled")pollRows=safeArray(requests[1].value);
  else errors.push("Votes publics: "+String(requests[1].reason?.message||requests[1].reason).slice(0,160));
  const matchedPollRows=pollRows.filter(poll=>eventMatchesFixture(poll.event_name,fixture.homeTeam?.name,fixture.awayTeam?.name));
  let options=[];
  if(matchedPollRows.length){
    const ids=matchedPollRows.map(poll=>poll.id).filter(Boolean);
    if(ids.length){
      try{
        options=await dbRequest(`community_poll_options?select=poll_id,label,votes,percentage&poll_id=in.(${ids.join(",")})`);
      }catch(error){errors.push("Options des votes publics: "+String(error.message||error).slice(0,160));}
    }
  }
  const grouped=matchedPollRows.map(poll=>({
    ...poll,
    options:safeArray(options).filter(option=>option.poll_id===poll.id)
  }));
  const evidence=buildExternalEvidence({
    predictions,
    polls:grouped,
    home:fixture.homeTeam?.name,
    away:fixture.awayTeam?.name,
    kickoff:fixture.utcDate
  });
  return {
    ...evidence,
    storage:{externalPredictionsRead:predictions.length,communityPollsRead:pollRows.length,matchedPolls:matchedPollRows.length},
    errors,
    sources:{
      AccuratePredict:"Données utilisées uniquement si elles sont présentes dans external_predictions et correspondent exactement au match.",
      Prebetone:"Les pages publiques sont archivées en snapshots; les sélections masquées ne sont pas utilisées.",
      communityVotes:matchedPollRows.length?"Votes publics correspondants trouvés.":"Aucun vote public correspondant enregistré."
    }
  };
}
async function getProviderHubEvidence(fixture) {
  const kickoff = new Date(fixture && fixture.utcDate);
  if (!Number.isFinite(kickoff.getTime())) {
    return { status: "unavailable", reason: "Date du match invalide.", observations: [], providerStatuses: [] };
  }
  try {
    // Automatic collection: the hub reuses its 10-minute memory/persistent cache,
    // so several matches on the same date do not trigger a fresh provider burst.
    const date = kickoff.toISOString().slice(0, 10);
    const collection = await footballProviderHub.collectDate(date);
    return buildProviderFusion({
      fixture,
      collection,
      normalizeName: normalizeProviderTeamName
    });
  } catch (error) {
    return {
      status: "unavailable",
      reason: String(error.message || error).slice(0, 180),
      providerCount: 0,
      providers: [],
      providerStatuses: [],
      observations: []
    };
  }
}

async function saveFixtureAnalysis(fixture,forms){
  const homeName=validateTeamName(fixture.homeTeam?.name,"Nom équipe domicile"),awayName=validateTeamName(fixture.awayTeam?.name,"Nom équipe extérieure");
  const kickoff=new Date(fixture.utcDate),now=new Date();
  if(!Number.isFinite(kickoff.getTime())||kickoff<now||kickoff>new Date(now.getTime()+48*60*60*1000))throw httpError("Rencontre hors de la fenêtre des 48 prochaines heures.",422);
  const fixtureKey="football-data:"+String(fixture.id);
  const existing=await dbRequest(`match_analyses?fixture_id=eq.${encodeURIComponent(fixtureKey)}&select=id&limit=1`);
  if(existing.length)return {fixtureId:fixtureKey,status:"already_analyzed",home:homeName,away:awayName};
  const [contextualData,externalEvidence,matchStatistics,providerHubEvidence,rundownOdds]=await Promise.all([
    getFixtureContext(fixture,forms),
    getExternalEvidence(fixture),
    getMatchStatisticsEvidence(fixture),
    getProviderHubEvidence(fixture),
    getTheRundownOdds({competition:fixture.competition?.name,home:homeName,away:awayName,kickoff:fixture.utcDate,cacheStore:{getCache,setCache,reserveRequest}})
  ]);
  const analysis=analyzeMatch(
    {id:fixture.homeTeam?.id,name:homeName,homeForm:forms.home.form},
    {id:fixture.awayTeam?.id,name:awayName,awayForm:forms.away.form},
    {homeVenueConfirmed:forms.home.exactVenue,awayVenueConfirmed:forms.away.exactVenue,contextualData,bookmakerOdds:rundownOdds.odds,requireBookmakerOdds:true}
  );
  analysis.bookmakerOdds={status:rundownOdds.status,source:"TheRundown",sportId:rundownOdds.sportId||null,eventId:rundownOdds.eventId||null,collectedAt:rundownOdds.collectedAt||null,cached:Boolean(rundownOdds.cached),quoteCount:safeArray(rundownOdds.odds).length,reason:rundownOdds.reason||null,limitations:safeArray(rundownOdds.limitations)};
  analysis.externalEvidence=externalEvidence;
  analysis.publicVoteSummary=applyPublicVoteWeight(analysis,externalEvidence,homeName,awayName);
  analysis.matchStatistics=matchStatistics;
  analysis.providerHubEvidence=providerHubEvidence;
  analysis.newsEvidence=contextualData.newsResearch.evidence;
  analysis.newsResearch={status:contextualData.newsResearch.status,searches:contextualData.newsResearch.searches,errors:contextualData.newsResearch.errors};
  analysis.dataQuality={
    provider:"Football-Data.org",
    homeVenueHistory:forms.home.exactVenue?"Domicile confirmé":"Forme générale faute de 3 matchs à domicile",
    awayVenueHistory:forms.away.exactVenue?"Extérieur confirmé":"Forme générale faute de 3 matchs à l'extérieur",
    homeMatches:forms.home.matchesUsed,awayMatches:forms.away.matchesUsed,
    standings:contextualData.standings.status,
    headToHead:contextualData.headToHead.status,
    newsEvidence:contextualData.newsResearch.status,
    newsSignals:safeArray(contextualData.newsResearch.evidence.observations).length,
    externalEvidence:externalEvidence.status,
    externalSourceCount:externalEvidence.independentSourceCount||0,
    externalConsensusCount:safeArray(externalEvidence.consensus).length,
    publicPollCount:safeArray(externalEvidence.polls).length,
    providerHub:providerHubEvidence.status,
    bookmakerOdds:rundownOdds.status,
    bookmakerOddsCount:safeArray(rundownOdds.odds).length,
    providerHubSourceCount:providerHubEvidence.providerCount||0,
    providerHubAvailableCollectors:providerHubEvidence.collectionSummary?.availableCollectorCount||0,
    providerHubUnavailableCollectors:providerHubEvidence.collectionSummary?.unavailableCollectorCount||0,
    providerHubProviders:safeArray(providerHubEvidence.providerStatuses).map(item=>({provider:item.provider,role:item.role,status:item.status,configured:item.configured,error:item.error})),
    providerHubConflicts:safeArray(providerHubEvidence.conflicts).length,
    matchStatistics:matchStatistics.status,
    matchStatisticsAvailableMetrics:matchStatistics.availableMetrics||0,
    matchStatisticsSource:"open-matchday",
    restDays:{home:forms.home.restDays,away:forms.away.restDays},
    scheduleDensity:{home7d:forms.home.recentMatches7d,away7d:forms.away.recentMatches7d,home14d:forms.home.recentMatches14d,away14d:forms.away.recentMatches14d},
    warning:"Classement, confrontations directes et repos sont intégrés lorsque disponibles. Les cotes TheRundown gratuites sont retardées et limitées aux marchés pré-match principaux couverts ; aucune cote absente ou sous 1,20 n’est affichée."
  };
  const created=new Date();
  await dbRequest("match_analyses",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify({fixture_id:fixtureKey,home_team:homeName,away_team:awayName,match_start:kickoff.toISOString(),analysis,created_at:created.toISOString(),expires_at:PERMANENT_RETENTION_TIMESTAMP})});
  const predictions=await saveAutomaticPredictions({fixtureId:fixtureKey,home:homeName,away:awayName,kickoff:kickoff.toISOString(),analysis});
  let supervisor={status:"unavailable",reason:"Contrôle IA non exécuté."};
  try{
    supervisor=await aiSupervisor.reviewMatch({
      fixtureId:fixtureKey,
      home:homeName,
      away:awayName,
      kickoff:kickoff.toISOString(),
      competition:fixture.competition?.name||null,
      analysis
    });
  }catch(error){
    supervisor={status:"unavailable",reason:String(error.message||error).slice(0,240)};
    console.error("AI supervisor:",supervisor.reason);
  }
  return {fixtureId:fixtureKey,status:"analyzed",home:homeName,away:awayName,predictionsGenerated:predictions.length,predictionsAvailable:predictions.filter(x=>x.status==="pending").length,dataQuality:analysis.dataQuality,supervisor:{status:supervisor.status,conclusion:supervisor.conclusion||supervisor.reason||null}};
}
app.post("/api/analyze/batch",async(req,res)=>{
 try{
  const all=safeArray(req.body?.fixtures).slice(0,100),offset=Math.max(0,Math.floor(Number(req.body?.offset)||0)),batchSize=Math.min(2,Math.max(1,Math.floor(Number(req.body?.batchSize)||2)));
  if(!all.length)throw httpError("Aucun match transmis à analyser.",400);
  if(offset>=all.length)return res.json({status:"completed",total:all.length,processed:0,nextIndex:all.length,done:true,results:[]});
  const results=[];let nextIndex=offset,rateLimited=false;
  for(const fixture of all.slice(offset,offset+batchSize)){
   try{
    if(!fixture?.id||!fixture.homeTeam?.id||!fixture.awayTeam?.id)throw httpError("Identifiants des équipes absents : analyse automatique impossible.",422);
    const [home,away]=await Promise.all([getRecentTeamForm(fixture.homeTeam.id,"HOME",fixture.utcDate),getRecentTeamForm(fixture.awayTeam.id,"AWAY",fixture.utcDate)]);
    results.push(await saveFixtureAnalysis(fixture,{home,away}));nextIndex++;
   }catch(error){
    if(error.status===429){rateLimited=true;break;}
    results.push({fixtureId:fixture?.id==null?null:"football-data:"+fixture.id,status:"failed",home:fixture?.homeTeam?.name||"",away:fixture?.awayTeam?.name||"",error:error.message});nextIndex++;
   }
  }
  res.json({status:nextIndex>=all.length?"completed":rateLimited?"rate_limited":"processing",total:all.length,processed:nextIndex-offset,nextIndex,done:nextIndex>=all.length,rateLimited,results,quotas:await getUsage().catch(()=>null),note:"Les rencontres sans historique suffisant sont signalées ; aucun pronostic n'est inventé."});
 }catch(error){res.status(error.status||500).json({error:error.message});}
});

// =====================================
// LISTE DES PRONOSTICS
// =====================================

app.get("/api/predictions", async (req, res) => {
try {
const status = String(req.query.status || "").trim();
const market = String(req.query.market || "").trim();
const limit = Math.min(
500,
Math.max(1, Number(req.query.limit) || 100)
);

let filters =  
  `select=*&order=match_start.desc&limit=${limit}`;  

if (  
  status &&  
  ["pending", "won", "lost", "void", "unavailable"].includes(status)  
) {  
  filters += `&status=eq.${encodeURIComponent(status)}`;  
}  

if (market) {  
  filters += `&market=eq.${encodeURIComponent(market)}`;  
}  

const rows = await dbRequest(`predictions?${filters}`);  

res.json({  
  app: "BET AGENT AI",  
  version: "4.5",  
  results: rows.length,  
  predictions: rows  
});

} catch (error) {
res.status(500).json({
error: error.message
});
}
});

// =====================================
// PERFORMANCE DES PRONOSTICS
// =====================================

app.get("/api/predictions/performance", async (req, res) => {
try {
const rows = await dbRequest(
"predictions?select=market,status,probability&limit=10000"
);

const summary = {  
  total: rows.length,  
  pending: 0,  
  won: 0,  
  lost: 0,  
  void: 0,  
  unavailable: 0,  
  settled: 0,  
  accuracy: null,  
  byMarket: {}  
};  

for (const row of rows) {  
  if (summary[row.status] !== undefined) {  
    summary[row.status]++;  
  }  

  if (!summary.byMarket[row.market]) {  
    summary.byMarket[row.market] = {  
      total: 0,  
      pending: 0,  
      won: 0,  
      lost: 0,  
      void: 0,  
      unavailable: 0,  
      accuracy: null  
    };  
  }  

  const item = summary.byMarket[row.market];  
  item.total++;  

  if (item[row.status] !== undefined) {  
    item[row.status]++;  
  }  
}  

summary.settled = summary.won + summary.lost;  

summary.accuracy = summary.settled  
  ? percent(summary.won / summary.settled)  
  : null;  

for (const item of Object.values(summary.byMarket)) {  
  const settled = item.won + item.lost;  

  item.accuracy = settled  
    ? percent(item.won / settled)  
    : null;  
}  

res.json({  
  app: "BET AGENT AI",  
  version: "4.5",  
  performance: summary  
});

} catch (error) {
res.status(500).json({
error: error.message
});
}
});

// =====================================
// REGLEMENT DES PRONOSTICS
// FOOTBALL-DATA UNIQUEMENT POUR SES IDS
// =====================================

function getFootballDataId(fixtureId) {
const value = String(fixtureId || "");

if (!value.startsWith("football-data:")) {
return null;
}

const id = value.slice("football-data:".length);

return /^\d+$/.test(id) ? id : null;
}

function evaluatePrediction(row, homeGoals, awayGoals) {
const total = homeGoals + awayGoals;
const selection = row.selection;
const market = row.market;
const line = safeNumber(row.line);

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

if (selection === "DOMICILE") {  
  return homeGoals > awayGoals ? "won" : "lost";  
}  

if (selection === "EXTERIEUR") {  
  return awayGoals > homeGoals ? "won" : "lost";  
}

}

if (market === "TEAM_GOALS_HOME") {
const required = Number(selection.replace("PLUS_", ""));
return homeGoals >= required ? "won" : "lost";
}

if (market === "TEAM_GOALS_AWAY") {
const required = Number(selection.replace("PLUS_", ""));
return awayGoals >= required ? "won" : "lost";
}

if (market === "TOTAL_GOALS" && line !== null) {
if (selection.startsWith("OVER_")) {
return total > line ? "won" : "lost";
}

if (selection.startsWith("UNDER_")) {  
  return total < line ? "won" : "lost";  
}

}

if (market === "BTTS") {
const both = homeGoals > 0 && awayGoals > 0;

if (selection === "YES") return both ? "won" : "lost";  
if (selection === "NO") return both ? "lost" : "won";

}

if (market === "EXACT_SCORE") {
return selection === `${homeGoals}-${awayGoals}`
? "won"
: "lost";
}

// Marchés statistiques non évaluables sans statistiques fiables.
return "unavailable";
}

async function settleFixture(fixtureId) {
const rows = await dbRequest(
`predictions?fixture_id=eq.${encodeURIComponent(fixtureId)}&status=eq.pending&select=*`
);

if (!rows.length) {
return {
fixtureId,
evaluated: 0,
message: "Aucun pronostic en attente."
};
}

const footballId = getFootballDataId(fixtureId);

if (!footballId) {
return {
fixtureId,
evaluated: 0,
message: "Identifiant non compatible avec Football-Data."
};
}

const result = await footballDataFetch(
`matches/${footballId}`, 
0
);

const match = result.data;

if (match.status === "CANCELLED" || match.status === "POSTPONED") {
await dbRequest(
`predictions?fixture_id=eq.${encodeURIComponent(fixtureId)}&status=eq.pending`, 
{
method: "PATCH",
headers: {
Prefer: "return=minimal"
},
body: JSON.stringify({
status: "void",
result_source: "Football-Data.org",
resolved_at: new Date().toISOString()
})
}
);

return {  
  fixtureId,  
  evaluated: rows.length,  
  status: "void"  
};

}

if (match.status !== "FINISHED") {
return {
fixtureId,
evaluated: 0,
status: match.status,
message: "Match pas encore terminé."
};
}

const homeGoals = safeNumber(
match.score?.fullTime?.home
);

const awayGoals = safeNumber(
match.score?.fullTime?.away
);

if (homeGoals === null || awayGoals === null) {
return {
fixtureId,
evaluated: 0,
message: "Score final non disponible."
};
}

let evaluated = 0;
const grouped = new Map();

for (const row of rows) {
  const status = evaluatePrediction(row, homeGoals, awayGoals);
  if (!grouped.has(status)) grouped.set(status, []);
  grouped.get(status).push(row.prediction_key);
  evaluated++;
}

// Regrouper les mises à jour par résultat : une requête PATCH par statut,
// au lieu d'une requête par pronostic. Cela réduit fortement les sous-requêtes Worker.
for (const [status, keys] of grouped.entries()) {
  const encodedKeys = keys.map(key => encodeURIComponent(key)).join(",");
  await dbRequest(
    `predictions?fixture_id=eq.${encodeURIComponent(fixtureId)}&prediction_key=in.(${encodedKeys})&status=eq.pending`,
    {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        status,
        actual_value: homeGoals + awayGoals,
        actual_selection: `${homeGoals}-${awayGoals}`,
        result_source: "Football-Data.org",
        resolved_at: new Date().toISOString()
      })
    }
  );
}

return {
fixtureId,
evaluated,
score: `${homeGoals}-${awayGoals}`,
status: "FINISHED"
};
}

// Synchronisation quotidienne : résultats officiels, calendrier et ledger coupons/laboratoire.
async function runDailyFootballOperations() {
  const now = Date.now();
  const algeriaNow = new Date(now + 60 * 60 * 1000);
  const localDate = algeriaNow.toISOString().slice(0, 10);
  const from = new Date(algeriaNow);
  from.setUTCDate(from.getUTCDate() - 7);
  const dateFrom = from.toISOString().slice(0, 10);
  const to = new Date(algeriaNow);
  to.setUTCDate(to.getUTCDate() + 2);
  const dateTo = to.toISOString().slice(0, 10);

  let competitionCodes = [];
  let catalogueWarning = null;
  try {
    const catalogue = await footballDataFetch("competitions/", CACHE_CATALOG_MS);
    competitionCodes = Array.from(new Set(safeArray(catalogue.data.competitions)
      .map(item => String(item.code || "").trim())
      .filter(code => /^[A-Z0-9_-]{2,12}$/.test(code))));
  } catch (error) {
    catalogueWarning = String(error.message || error).slice(0, 180);
  }

  // Un seul appel groupé pour récupérer les résultats récents et les rencontres à venir.
  const params = new URLSearchParams({ dateFrom, dateTo });
  if (competitionCodes.length) params.set("competitions", competitionCodes.join(","));
  let providerResult;
  try {
    providerResult = await footballDataFetch("matches?" + params.toString(), 30 * 60 * 1000);
  } catch (error) {
    if (!competitionCodes.length) throw error;
    catalogueWarning = (catalogueWarning ? catalogueWarning + " " : "") +
      "Filtre compétitions indisponible; tentative sans filtre.";
    providerResult = await footballDataFetch("matches?dateFrom=" + dateFrom + "&dateTo=" + dateTo, 30 * 60 * 1000);
  }
  const allMatches = safeArray(providerResult.data.matches);
  const upcoming = allMatches.filter(match => {
    const kickoff = Date.parse(match.utcDate || "");
    return Number.isFinite(kickoff) && kickoff > now && kickoff <= now + 48 * 60 * 60 * 1000 &&
      ["SCHEDULED", "TIMED"].includes(String(match.status || "").toUpperCase());
  });
  await setCache("BET_DAILY_FIXTURE_CALENDAR", "FOOTBALL_DATA_DAILY_CALENDAR", {
    date: localDate, updatedAt: new Date(now).toISOString(), matches: upcoming
  }, 36 * 60 * 60 * 1000);

  const settledMatches = new Map();
  for (const match of allMatches) {
    if (!match.id) continue;
    const status = String(match.status || "").toUpperCase();
    if (["FINISHED", "CANCELLED", "POSTPONED"].includes(status)) {
      settledMatches.set("football-data:" + String(match.id), match);
    }
  }

  // Lecture paginée circulaire : le curseur permet de parcourir progressivement
  // les archives même si certains anciens pronostics restent en attente.
  let classicEvaluated = 0, classicFixtures = 0;
  const classicCursor = await getCache("BET_CLASSIC_PENDING_CURSOR") || {};
  const readPendingPredictions = async (afterFixtureId = null) => {
    const rows = [];
    const afterFilter = afterFixtureId
      ? "&fixture_id=gt." + encodeURIComponent(afterFixtureId)
      : "";
    for (let offset = 0; offset < 10000; offset += 1000) {
      const page = await dbRequest(
        "predictions?status=eq.pending&select=*&order=fixture_id.asc" + afterFilter,
        { headers: { Range: offset + "-" + (offset + 999) } }
      );
      rows.push(...safeArray(page));
      if (!page || page.length < 1000) break;
    }
    return rows;
  };
  let pendingRows = await readPendingPredictions(classicCursor.lastFixtureId || null);
  if (!pendingRows.length && classicCursor.lastFixtureId) {
    pendingRows = await readPendingPredictions();
  }
  if (pendingRows.length) {
    await setCache("BET_CLASSIC_PENDING_CURSOR", "BET_AGENT_AI_CLASSIC_CURSOR", {
      lastFixtureId: String(pendingRows[pendingRows.length - 1].fixture_id || ""),
      updatedAt: new Date(now).toISOString()
    }, 365 * 24 * 60 * 60 * 1000);
  }

  // Rattrapage historique progressif : l'API accepte une liste d'identifiants de matchs.
  // Le curseur persistant répartit les anciennes rencontres sur plusieurs cycles quotidiens.
  const historicalCutoff = Date.parse(dateFrom + "T00:00:00Z");
  const couponModule = require("./coupon-performance");
  const historicalFixtureIds = new Set();
  for (const row of pendingRows) {
    const fixtureId = String(row.fixture_id || "");
    const kickoff = Date.parse(row.match_start || "");
    const matchId = getFootballDataId(fixtureId);
    if (matchId && Number.isFinite(kickoff) && kickoff < historicalCutoff &&
        !settledMatches.has("football-data:" + matchId)) historicalFixtureIds.add(matchId);
  }
  const couponPendingIds = await couponModule.getPendingCouponFixtureIds(now);
  for (const fixtureId of couponPendingIds) {
    const matchId = getFootballDataId(fixtureId);
    if (matchId && !settledMatches.has("football-data:" + matchId)) historicalFixtureIds.add(matchId);
  }

  const historicalCursor = await getCache("BET_HISTORICAL_MATCH_CURSOR") || {};
  const sortedHistoricalIds = [...historicalFixtureIds].sort((a, b) => Number(a) - Number(b));
  let historicalQueue = sortedHistoricalIds.filter(id => Number(id) > Number(historicalCursor.lastId || 0));
  if (!historicalQueue.length) historicalQueue = sortedHistoricalIds;
  const historicalBatchSize = 10;
  const historicalMaxBatches = 1;
  const historicalSelected = historicalQueue.slice(0, historicalBatchSize * historicalMaxBatches);
  let historicalMatchesFetched = 0;
  let historicalBatchesFetched = 0;
  let historicalLastProcessedId = historicalCursor.lastId || null;
  for (let offset = 0; offset < historicalSelected.length; offset += historicalBatchSize) {
    const batch = historicalSelected.slice(offset, offset + historicalBatchSize);
    try {
      const historicalResult = await footballDataFetch("matches?ids=" + batch.join(","), 30 * 60 * 1000);
      for (const match of safeArray(historicalResult.data.matches)) {
        if (!match.id) continue;
        const status = String(match.status || "").toUpperCase();
        if (["FINISHED", "CANCELLED", "POSTPONED"].includes(status)) {
          settledMatches.set("football-data:" + String(match.id), match);
          historicalMatchesFetched++;
        }
      }
      historicalBatchesFetched++;
      historicalLastProcessedId = batch[batch.length - 1];
    } catch (error) {
      catalogueWarning = (catalogueWarning ? catalogueWarning + " " : "") +
        "Rattrapage historique : " + String(error.message || error).slice(0, 140);
      break;
    }
  }
  if (historicalLastProcessedId && historicalLastProcessedId !== historicalCursor.lastId) {
    await setCache("BET_HISTORICAL_MATCH_CURSOR", "BET_AGENT_AI_HISTORICAL_CURSOR", {
      lastId: historicalLastProcessedId,
      updatedAt: new Date(now).toISOString()
    }, 365 * 24 * 60 * 60 * 1000);
  }

  const grouped = new Map();
  for (const row of pendingRows) {
    const match = settledMatches.get(String(row.fixture_id || ""));
    if (!match) continue;
    const status = String(match.status || "").toUpperCase();
    let outcome;
    let homeGoals = null, awayGoals = null;
    if (status === "CANCELLED" || status === "POSTPONED") outcome = "void";
    else {
      homeGoals = safeNumber(match.score && match.score.fullTime && match.score.fullTime.home);
      awayGoals = safeNumber(match.score && match.score.fullTime && match.score.fullTime.away);
      if (homeGoals === null || awayGoals === null) continue;
      outcome = evaluatePrediction(row, homeGoals, awayGoals);
    }
    const key = String(row.fixture_id);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push({ row, outcome, match, homeGoals, awayGoals });
  }
  for (const [fixtureId, entries] of grouped) {
    const byStatus = new Map();
    for (const entry of entries) {
      if (!byStatus.has(entry.outcome)) byStatus.set(entry.outcome, []);
      byStatus.get(entry.outcome).push(entry);
    }
    for (const [status, group] of byStatus) {
      const keys = group.map(item => item.row.prediction_key).filter(Boolean);
      if (!keys.length) continue;
      const match = group[0].match, homeGoals = group[0].homeGoals, awayGoals = group[0].awayGoals;
      await dbRequest("predictions?fixture_id=eq." + encodeURIComponent(fixtureId) +
        "&prediction_key=in.(" + keys.map(key => encodeURIComponent(key)).join(",") + ")&status=eq.pending", {
          method: "PATCH", headers: { Prefer: "return=minimal" },
          body: JSON.stringify({
            status, actual_value: homeGoals === null || awayGoals === null ? null : homeGoals + awayGoals,
            actual_selection: homeGoals === null || awayGoals === null ? null : homeGoals + "-" + awayGoals,
            result_source: "Football-Data.org", resolved_at: new Date(now).toISOString()
          })
        });
      classicEvaluated += group.length;
    }
    classicFixtures++;
  }

  const matchesById = {};
  for (const [fixtureId, match] of settledMatches) {
    matchesById[fixtureId.slice("football-data:".length)] = match;
  }
  const coupon = await couponModule.runScheduledCouponPerformance({ matchesById, now });
  return {
    status: "completed", timezone: "Africa/Algiers",
    resultsWindow: { dateFrom, dateTo, providerMatches: allMatches.length, resultsAvailable: settledMatches.size },
    calendar: { date: localDate, upcomingStored: upcoming.length, cacheKey: "BET_DAILY_FIXTURE_CALENDAR" },
    classicPredictions: {
      rowsScanned: pendingRows.length,
      fixturesEvaluated: classicFixtures,
      predictionsEvaluated: classicEvaluated
    },
    historicalCatchUp: {
      pendingFixtureIds: sortedHistoricalIds.length,
      requestedFixtureIds: historicalSelected.length,
      batchesFetched: historicalBatchesFetched,
      settledMatchesFetched: historicalMatchesFetched,
      nextCursor: historicalLastProcessedId
    },
    coupon, catalogueWarning
  };
}

// =====================================
// EVALUATION AUTOMATIQUE DES MATCHS FINIS
// =====================================

app.post("/api/predictions/settle", async (req, res) => {
try {
  // Curseur stable : chaque invocation traite au maximum 2 matchs.
  // Le curseur évite de retraiter les matchs déjà parcourus même s'ils sont réglés.
  const after = String(req.query.after || "").trim();
  const limit = 2;
  const afterFilter = after
    ? `&fixture_id=gt.${encodeURIComponent(after)}`
    : "";
  const rows = await dbRequest(
    `predictions?select=fixture_id&status=eq.pending&order=fixture_id.asc&limit=1000${afterFilter}`
  );
  const fixtureIds = [...new Set(rows.map(row => row.fixture_id))]
    .sort()
    .slice(0, limit);
  const results = [];

  for (const fixtureId of fixtureIds) {
    try {
      results.push(await settleFixture(fixtureId));
    } catch (error) {
      results.push({ fixtureId, error: error.message });
    }
  }

  const nextAfter = fixtureIds.length ? fixtureIds[fixtureIds.length - 1] : after;
  res.json({
    app: "BET AGENT AI",
    version: "4.5",
    fixturesChecked: fixtureIds.length,
    totalPendingFixturesAfterCursor: [...new Set(rows.map(row => row.fixture_id))].length,
    nextAfter,
    done: rows.length === 0 || fixtureIds.length === 0 ||
      [...new Set(rows.map(row => row.fixture_id))].length <= limit,
    results
  });
} catch (error) {
  res.status(500).json({ error: error.message });
}
});

// =====================================
// RAPPORT QUOTIDIEN GROQ
// DATE ALGERIE UTC+1
// =====================================

function algeriaDate(date = new Date()) {
return new Intl.DateTimeFormat("en-CA", {
timeZone: "Africa/Algiers",
year: "numeric",
month: "2-digit",
day: "2-digit"
}).format(date);
}

function yesterdayAlgeria() {
const now = new Date();
const today = algeriaDate(now);

const [year, month, day] = today.split("-").map(Number);
const utc = new Date(Date.UTC(year, month - 1, day));

utc.setUTCDate(utc.getUTCDate() - 1);

return [
utc.getUTCFullYear(),
String(utc.getUTCMonth() + 1).padStart(2, "0"),
String(utc.getUTCDate()).padStart(2, "0")
].join("-");
}

async function generateDailyReport(reportDate) {
const existing = await dbRequest(
`daily_reports?report_date=eq.${encodeURIComponent(reportDate)}&select=report&limit=1`
);

if (existing.length) {
return {
alreadyGenerated: true,
report: existing[0].report
};
}

const start = new Date(
`${reportDate}T00:00:00+01:00`
).toISOString();

const end = new Date(
new Date(start).getTime() + 24 * 60 * 60 * 1000
).toISOString();

const rows = await dbRequest(
`predictions?select=*&match_start=gte.${encodeURIComponent(start)}&match_start=lt.${encodeURIComponent(end)}&limit=10000`
);

const aggregate = {
date: reportDate,
total: rows.length,
won: 0,
lost: 0,
pending: 0,
void: 0,
unavailable: 0,
accuracy: null,
markets: {}
};

for (const row of rows) {
if (aggregate[row.status] !== undefined) {
aggregate[row.status]++;
}

if (!aggregate.markets[row.market]) {  
  aggregate.markets[row.market] = {  
    total: 0,  
    won: 0,  
    lost: 0,  
    pending: 0,  
    void: 0,  
    unavailable: 0,  
    accuracy: null  
  };  
}  

const market = aggregate.markets[row.market];  
market.total++;  

if (market[row.status] !== undefined) {  
  market[row.status]++;  
}

}

const settled = aggregate.won + aggregate.lost;

aggregate.accuracy = settled
? percent(aggregate.won / settled)
: null;

for (const market of Object.values(aggregate.markets)) {
const count = market.won + market.lost;

market.accuracy = count  
  ? percent(market.won / count)  
  : null;

}

let aiReport = null;
let groqError = null;

if (GROQ_API_KEY) {
try {
const controller = new AbortController();
const timeout = setTimeout(
() => controller.abort(),
30000
);

let response;  

  try {  
    response = await fetch(  
      "https://api.groq.com/openai/v1/chat/completions",  
      {  
        method: "POST",  
        signal: controller.signal,  
        headers: {  
          Authorization: `Bearer ${GROQ_API_KEY}`,  
          "Content-Type": "application/json"  
        },  
        body: JSON.stringify({  
          model: GROQ_MODEL,  
          temperature: 0.2,  
          response_format: {  
            type: "json_object"  
          },  
          messages: [  
            {  
              role: "system",  
              content:  
                "Tu es un analyste statistique de football. " +  
                "Analyse uniquement les données fournies. " +  
                "Ne prétends jamais qu'une tendance est certaine. " +  
                "Ne recommande pas de miser de l'argent. " +  
                "Retourne un JSON avec les clés: summary, strengths, weaknesses, marketAnalysis, recommendations, limitations."  
            },  
            {  
              role: "user",  
              content:  
                "Rapport des pronostics du " +  
                reportDate +  
                ". Analyse les performances par marché, " +  
                "les réussites, les échecs, les limites et les pistes d'amélioration. " +  
                "Données: " +  
                JSON.stringify(aggregate)  
            }  
          ]  
        })  
      }  
    );  
  } finally {  
    clearTimeout(timeout);  
  }  

  if (!response.ok) {  
    throw new Error(  
      `Groq HTTP ${response.status}: ${await response.text()}`  
    );  
  }  

  const data = await response.json();  
  const content = data.choices?.[0]?.message?.content;  

  if (!content) {  
    throw new Error("Réponse Groq vide.");  
  }  

  aiReport = JSON.parse(content);  

} catch (error) {  
  groqError = error.message;  
}

} else {
groqError = "GROQ_API_KEY non configurée.";
}

const report = {
date: reportDate,
generatedAt: new Date().toISOString(),
statistics: aggregate,
ai: aiReport,
aiError: groqError,
model: GROQ_MODEL
};

await dbRequest("daily_reports", {
method: "POST",
headers: {
Prefer: "resolution=ignore-duplicates,return=representation"
},
body: JSON.stringify({
report_date: reportDate,
report,
created_at: new Date().toISOString()
})
});

return {
alreadyGenerated: false,
report
};
}

// =====================================
// ROUTE PROTEGEE DU RAPPORT QUOTIDIEN
// =====================================

app.post("/api/jobs/daily-report", async (req, res) => {
try {
if (!CRON_SECRET) {
throw httpError(
"CRON_SECRET n'est pas configuré.",
503
);
}

const authorization = req.headers.authorization || "";  
const expected = `Bearer ${CRON_SECRET}`;  

if (authorization !== expected) {  
  throw httpError("Accès refusé.", 401);  
}  

const reportDate = yesterdayAlgeria();  
const result = await generateDailyReport(reportDate);  

res.json({  
  app: "BET AGENT AI",  
  version: "4.5",  
  status: "completed",  
  reportDate,  
  alreadyGenerated: result.alreadyGenerated,  
  report: result.report  
});

} catch (error) {
res.status(error.status || 500).json({
status: "error",
message: error.message
});
}
});

// =====================================
// CONSULTER LES RAPPORTS
// =====================================

app.get("/api/reports", async (req, res) => {
try {
const limit = Math.min(
30,
Math.max(1, Number(req.query.limit) || 10)
);

const rows = await dbRequest(  
  `daily_reports?select=*&order=report_date.desc&limit=${limit}`  
);  

res.json({  
  app: "BET AGENT AI",  
  version: "4.5",  
  results: rows.length,  
  reports: rows  
});

} catch (error) {
res.status(500).json({
error: error.message
});
}
});

// =====================================
// HISTORIQUE DES ANALYSES
// =====================================

app.get("/api/analyses", async (req, res) => {
try {
await scheduledCleanup();

const rows = await dbRequest(  
  `match_analyses?select=*&order=created_at.desc`  
);  

res.json({  
  results: rows.length,  
  analyses: rows  
});

} catch (error) {
res.status(500).json({
error: error.message
});
}
});

// =====================================
// COMPTEUR ET ETAT DU SERVEUR
// =====================================

// STORAGE MONITORING + EXPLICIT CLEANUP
app.get("/api/storage", async (req, res) => {
  try {
    const result = await dbRequest("rpc/bet_agent_storage_maintenance", { method:"POST", body:JSON.stringify({p_action:"stats",p_scope:null}) });
    res.json(result);
  } catch (error) { res.status(503).json({error:error.message,storage:"unavailable"}); }
});
app.post("/api/storage/preview", async (req, res) => {
  try {
    const scope=String(req.body?.scope||"");
    if (!["technical","archives"].includes(scope)) throw httpError("Catégorie invalide.",400);
    const result=await dbRequest("rpc/bet_agent_storage_maintenance",{method:"POST",body:JSON.stringify({p_action:"preview",p_scope:scope})});
    res.json(result);
  } catch(error) { res.status(error.status||500).json({error:error.message}); }
});
app.post("/api/storage/clean", async (req, res) => {
  try {
    const scope=String(req.body?.scope||"");
    if (!["technical","archives"].includes(scope)) throw httpError("Catégorie invalide.",400);
    if(req.body?.confirmation!=="SUPPRIMER 50%") throw httpError("Confirmation explicite requise.",400);
    const result=await dbRequest("rpc/bet_agent_storage_maintenance",{method:"POST",body:JSON.stringify({p_action:"execute",p_scope:scope})});
    res.json(result);
  } catch(error) { res.status(error.status||500).json({error:error.message}); }
});

app.get("/api/usage", async (req, res) => {
try {
await scheduledCleanup();

res.json({  
  app: "BET AGENT AI",  
  version: "4.5",  
  quotas: await getUsage(),  
  research: {  
    usedToday: researchCount,  
    remainingToday: Math.max(  
      0,  
      MAX_RESEARCH_PER_DAY - researchCount  
    ),  
    dailyLimit: MAX_RESEARCH_PER_DAY  
  },  
  protection: "active",  
  database: "connected"  
});

} catch (error) {
res.status(503).json({
error: error.message
});
}
});

app.get("/", (req, res) => {
res.json({
app: "BET AGENT AI",
status: "Serveur connecté",
version: "4.5",
database: "Supabase",
providers: [
"Football-Data.org",
"Football Charts",
"TheSportsDB",
"Google Actualités RSS",
"Groq AI"
],
features: [
"Catalogue multi-fournisseurs",
"Recherche Internet autonome",
"Détection indicative des absences",
"Analyse Poisson domicile/extérieur",
"Pronostics automatiques 1X2",
"Double chance et DNB",
"Buts par équipe",
"Total de buts",
"BTTS",
"Scores exacts",
"Enregistrement automatique Supabase",
"Suivi des résultats",
"Performance par marché",
"Rapport quotidien Groq",
"Rétention des pronostics 30 jours",
"Protection par quotas API",
"Laboratoire Monte-Carlo reproductible",
"Comparaison des désaccords entre modèles",
"Évaluation historique Brier, Log Loss et RPS",
"Audit de qualité des données",
"Recherche exploratoire et scénarios contrefactuels"
],
endpoints: [
"/api/live",
"/api/intelligence/overview",
"/api/intelligence/sources",
"/api/intelligence/predictions",
"/api/intelligence/coupons",
"/api/intelligence/polls",
"/api/intelligence/performance",
"/api/intelligence/compare",
"/api/intelligence/ingest",
"/api/intelligence/ingest-community",
"/api/fixtures",
"/api/catalog",
"/api/catalog/teams",
"/api/research",
"/api/analyze",
"/api/analyze/manual",
"/api/analyses",
"/api/predictions",
"/api/predictions/performance",
"/api/predictions/settle",
"/api/reports",
"/api/usage",
"/api/laboratory/evaluation",
"/api/laboratory/data-quality",
"/api/laboratory/model-disagreement"
]
});
});

// =====================================
 // LABORATOIRES : EVALUATION, DESACCORD, QUALITE
 // Routes en lecture seule, sans nouvelle table ni fournisseur.
 // =====================================

app.get("/api/laboratory/evaluation", async (req, res) => {
  try {
    const limit = Math.min(10000, Math.max(1, Number(req.query.limit) || 10000));
    const rows = await dbRequest("predictions?select=fixture_id,match_start,market,selection,probability,status,actual_selection&order=match_start.asc&limit=" + limit);
    res.json({
      app: "BET AGENT AI",
      laboratory: "historical-evaluation",
      evaluation: evaluateHistoricalPredictions(rows),
      generatedAt: new Date().toISOString()
    });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message, laboratory: "historical-evaluation" });
  }
});

app.get("/api/laboratory/data-quality", async (req, res) => {
  try {
    const [predictions, analyses] = await Promise.all([
      dbRequest("predictions?select=prediction_key,fixture_id,match_start,probability,status,actual_selection&limit=10000"),
      dbRequest("match_analyses?select=analysis&limit=1000").catch(() => [])
    ]);
    res.json({
      app: "BET AGENT AI",
      laboratory: "data-quality-audit",
      audit: auditDataQuality(predictions, analyses),
      generatedAt: new Date().toISOString()
    });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message, laboratory: "data-quality-audit" });
  }
});

app.get("/api/laboratory/model-disagreement", async (req, res) => {
  try {
    const fixtureId = String(req.query.fixtureId || "").trim();
    if (fixtureId.length > 160) throw httpError("Identifiant de match invalide.", 400);
    const filter = fixtureId
      ? "match_analyses?fixture_id=eq." + encodeURIComponent(fixtureId) + "&select=fixture_id,home_team,away_team,analysis,created_at&order=created_at.desc&limit=1"
      : "match_analyses?select=fixture_id,home_team,away_team,analysis,created_at&order=created_at.desc&limit=25";
    const rows = await dbRequest(filter);
    res.json({
      app: "BET AGENT AI",
      laboratory: "model-disagreement",
      results: rows.map(row => ({
        fixtureId: row.fixture_id,
        home: row.home_team,
        away: row.away_team,
        createdAt: row.created_at,
        comparison: buildModelDisagreement(row.analysis || {})
      })),
      note: "Comparaison descriptive des moteurs disponibles ; aucune cote de marché n'est inventée."
    });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message, laboratory: "model-disagreement" });
  }
});

// =====================================
// DEMARRAGE
// =====================================

module.exports.runDailyFootballOperations = runDailyFootballOperations;

app.listen(PORT, () => {
console.log(
`BET AGENT AI version 4.5 lancée sur le port ${PORT}`
);
});
