"use strict";

// Central, server-side provider hub. No provider key is ever returned to clients.
// Collection is explicit and cached to protect free quotas.
const CACHE_TTL_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10000;
const cache = new Map();

const KEYED = {
  BSD: { env: "BSD_API_KEY", auth: "token", url: "https://sports.bzzoiro.com/api/v2/events/" },
  PitchAPI: { env: "PITCH_API_KEY", auth: "pitch", url: "https://api.pitchapi.dev/v1/date/" },
  Highlightly: { env: "HIGHLIGHTLY_API_KEY", auth: "highlightly", url: "https://soccer.highlightly.net/matches" },
  "GOAL API": { env: "GOAL_API_KEY", auth: "bearer", url: "https://api.goal-api.com/v1/fixtures/date/" },
  PlayerElo: { env: "PLAYER_ELO_API_KEY", auth: "bearer", url: "https://data-api.playerelo.football/v1/players" }
};

const PUBLIC = {
  Skorbot: "https://skorbot.live/api/v1/matches.json",
  "SportScore": "https://sportscore.com/api/widget/matches/?sport=football&limit=50"
};

const BETTER_LEAGUES = ["epl", "laliga", "bundesliga", "serie-a", "ligue-1"];

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return false;
  const d = new Date(value + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function headersFor(provider, key) {
  if (provider.auth === "token") return { Authorization: "Token " + key };
  if (provider.auth === "bearer") return { Authorization: "Bearer " + key };
  if (provider.auth === "pitch") return { "X-API-KEY": key };
  if (provider.auth === "highlightly") return { "x-rapidapi-key": key };
  return {};
}

async function getJson(url, headers = {}, provider = "provider") {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json", "User-Agent": "BET-AGENT-AI/1.0 (personal research)", ...headers },
      signal: controller.signal
    });
    const text = await response.text();
    let data;
    try { data = text ? JSON.parse(text) : null; }
    catch { throw new Error(provider + ": réponse non JSON (HTTP " + response.status + ")."); }
    if (!response.ok) throw new Error(provider + ": HTTP " + response.status + ".");
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function boundedPreview(value, maxChars = 60000, depth = 0) {
  if (value == null || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") return value.length > maxChars ? value.slice(0, maxChars) : value;
  if (depth >= 6) return Array.isArray(value) ? [] : "[objet imbrique limite]";

  if (Array.isArray(value)) {
    const output = [];
    for (const item of value.slice(0, 100)) {
      const remaining = maxChars - JSON.stringify(output).length - 2;
      if (remaining <= 100) break;
      output.push(boundedPreview(item, Math.max(100, Math.floor(remaining / 2)), depth + 1));
      if (JSON.stringify(output).length >= maxChars) {
        output.pop();
        break;
      }
    }
    return output;
  }

  if (typeof value === "object") {
    const output = {};
    for (const [key, item] of Object.entries(value).slice(0, 60)) {
      const remaining = maxChars - JSON.stringify(output).length - key.length - 8;
      if (remaining <= 100) break;
      output[key] = boundedPreview(item, Math.max(100, Math.floor(remaining / 2)), depth + 1);
      if (JSON.stringify(output).length > maxChars) {
        delete output[key];
        break;
      }
    }
    return output;
  }
  return String(value).slice(0, maxChars);
}

function providerFreshness(data) {
  if (!data || typeof data !== "object") return { status: "unknown", checkedAt: new Date().toISOString() };
  const timestamps = [
    data.generated_at,
    data.updated_at,
    data.last_updated,
    data.meta && data.meta.generated_at,
    ...(Array.isArray(data.matches) ? data.matches.slice(0, 200).map(match => match && (match.updated_at || match.last_updated)) : [])
  ].filter(Boolean).map(value => new Date(value).getTime()).filter(Number.isFinite);
  if (!timestamps.length) return { status: "unknown", checkedAt: new Date().toISOString() };
  const newest = Math.max(...timestamps);
  const ageMs = Math.max(0, Date.now() - newest);
  return {
    status: ageMs > 48 * 60 * 60 * 1000 ? "stale" : "fresh",
    newestAt: new Date(newest).toISOString(),
    ageMs,
    checkedAt: new Date().toISOString()
  };
}

function resultShape(provider, configured, data, error, cached) {
  return {
    provider,
    configured,
    status: error ? "error" : data == null ? "empty" : providerFreshness(data).status === "stale" ? "stale" : "available",
    freshness: data == null ? { status: "unknown", checkedAt: new Date().toISOString() } : providerFreshness(data),
    cached: Boolean(cached),
    collectedAt: new Date().toISOString(),
    data: data == null ? null : data,
    error: error || null
  };
}

async function collectOne(name, date) {
  if (KEYED[name]) {
    const config = KEYED[name];
    const key = process.env[config.env] || "";
    if (!key) return resultShape(name, false, null, null, false);
    let url = config.url;
    if (name === "BSD") url += "?date_from=" + date + "&date_to=" + date + "&limit=100";
    if (name === "PitchAPI" || name === "GOAL API") url += encodeURIComponent(date);
    if (name === "Highlightly") url += "?date=" + encodeURIComponent(date);
    if (name === "PlayerElo") url += "?limit=20&offset=0";
    const data = await getJson(url, headersFor(config, key), name);
    return resultShape(name, true, data, null, false);
  }
  if (name === "Skorbot" || name === "SportScore") {
    const data = await getJson(PUBLIC[name], {}, name);
    return resultShape(name, true, data, null, false);
  }
  if (name === "Bet Better") {
    const responses = await Promise.all(BETTER_LEAGUES.map(async league => {
      const url = "https://betbetter.world/soccer/" + league + "/picks?format=json&free=1";
      try { return { league, data: await getJson(url, {}, "Bet Better " + league) }; }
      catch (error) { return { league, error: error.message }; }
    }));
    const good = responses.filter(x => x.data != null);
    if (!good.length) {
      return resultShape(name, true, null, "Aucun flux de ligue accessible pour le moment.", false);
    }
    return resultShape(name, true, { leagues: responses, availableLeagues: good.map(x => x.league) }, null, false);
  }
  return resultShape(name, false, null, "Fournisseur non reconnu.", false);
}

function registerFootballProviderHub(app) {
  app.get("/api/providers/football/hub", async (req, res) => {
    const date = String(req.query.date || new Date().toISOString().slice(0, 10));
    if (!validDate(date)) return res.status(400).json({ error: "Date invalide. Format attendu : YYYY-MM-DD." });
    const cacheKey = "hub:" + date;
    const existing = cache.get(cacheKey);
    if (existing && Date.now() - existing.time < CACHE_TTL_MS) {
      return res.json({
        date,
        cached: true,
        cacheTtlMs: CACHE_TTL_MS,
        providers: existing.value.map(item => ({ ...item, cached: true }))
      });
    }
    const names = [...Object.keys(KEYED), ...Object.keys(PUBLIC), "Bet Better"];
    const settled = await Promise.all(names.map(async name => {
      try { return await collectOne(name, date); }
      catch (error) {
        return resultShape(name, Boolean(KEYED[name] ? process.env[KEYED[name].env] : true), null, String(error.message || error).slice(0, 240), false);
      }
    }));
    const providers = settled.map(item => ({
      ...item,
      // Preserve valid JSON objects while bounding the response size.
      data: item.data == null ? null : boundedPreview(item.data)
    }));
    cache.set(cacheKey, { time: Date.now(), value: providers });
    res.json({
      date,
      cached: false,
      cacheTtlMs: CACHE_TTL_MS,
      policy: "Collecte à la demande, cache 10 minutes, aucune clé transmise au navigateur.",
      attribution: ["Bet Better (CC BY 4.0)", "SportScore (Powered by SportScore)"],
      providers
    });
  });

  app.get("/api/providers/football/hub/status", (req, res) => {
    res.json({
      providers: Object.entries(KEYED).map(([name, config]) => ({
        name, configured: Boolean(process.env[config.env]), secretName: config.env
      })).concat(Object.keys(PUBLIC).map(name => ({ name, configured: true, secretName: null })), [
        { name: "Bet Better", configured: true, secretName: null }
      ]),
      note: "Configured means a secret is present; it does not mean the provider was successfully tested."
    });
  });
}

module.exports = { registerFootballProviderHub };
