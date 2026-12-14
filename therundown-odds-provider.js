"use strict";

const CACHE_TTL_MS = 5 * 60 * 1000;
const cache = new Map();
const inFlight = new Map();
let lastRequestAt = 0;

const COMPETITION_SPORTS = [
  { id: 10, names: ["mls", "major league soccer"] },
  { id: 11, names: ["premier league", "english premier league", "epl"] },
  { id: 12, names: ["ligue 1", "france ligue 1"] },
  { id: 13, names: ["bundesliga", "german bundesliga"] },
  { id: 14, names: ["la liga", "laliga", "spanish la liga", "primera division"] },
  { id: 15, names: ["serie a", "italian serie a"] },
  { id: 16, names: ["uefa champions league", "champions league", "ucl"] },
  { id: 17, names: ["uefa europa league", "europa league", "uel"] },
  { id: 18, names: ["fifa world cup", "world cup"] },
  { id: 19, names: ["j1 league", "j league", "japan j1 league"] },
  { id: 34, names: ["liga mx", "mexican liga mx"] },
  { id: 44, names: ["copa del rey"] }
];
const AFFILIATES = { "19": "DraftKings", "22": "BetMGM", "23": "FanDuel" };

function cleanName(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/\b(fc|cf|sc|afc|club|football club|futbol club)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}
function sportForCompetition(competition) {
  const name = cleanName(competition);
  return name ? COMPETITION_SPORTS.find(item => item.names.some(alias => cleanName(alias) === name)) || null : null;
}
function toDecimalOdds(value) {
  const price = Number(value);
  if (!Number.isFinite(price) || price === 0 || Math.abs(price) < 1) return null;
  const decimal = price > 0 ? 1 + price / 100 : 1 + 100 / Math.abs(price);
  return Number.isFinite(decimal) && decimal >= 1.01 && decimal <= 1000 ? Number(decimal.toFixed(3)) : null;
}
function eventTeams(event) {
  if (Array.isArray(event.teams)) return event.teams.map(team => ({
    name: [team && team.name, team && team.mascot].filter(Boolean).join(" ").trim()
  }));
  return [event.home_team, event.away_team].filter(Boolean).map(team => ({ name: String(team.name || team) }));
}
function eventStart(event) {
  const raw = event.event_date || event.start_time || event.start_date || event.scheduled || event.event_start || event.commence_time || event.timestamp;
  if (raw == null) return NaN;
  const numeric = Number(raw);
  return new Date(typeof raw === "number" || /^\d{10,13}$/.test(String(raw))
    ? (String(raw).length <= 10 ? numeric * 1000 : numeric) : raw).getTime();
}
function findExactEvent(events, home, away, kickoff) {
  const h = cleanName(home), a = cleanName(away), target = new Date(kickoff).getTime();
  if (!h || !a || !Number.isFinite(target)) return null;
  const matches = (Array.isArray(events) ? events : []).filter(event => {
    const teams = eventTeams(event).map(team => cleanName(team.name));
    if (!teams.includes(h) || !teams.includes(a)) return false;
    const start = eventStart(event);
    return Number.isFinite(start) && Math.abs(start - target) <= 3 * 60 * 60 * 1000;
  });
  return matches.length === 1 ? matches[0] : null;
}
function lineNumber(value) {
  const n = Number(String(value).replace("+", ""));
  return Number.isFinite(n) ? String(Number(n.toFixed(2))) : null;
}
function participantSide(name, home, away) {
  const value = cleanName(name);
  if (["draw", "tie", "match nul", "x"].includes(value)) return "X";
  if (value === "over" || value.startsWith("over ") || value === "plus") return "OVER";
  if (value === "under" || value.startsWith("under ") || value === "moins") return "UNDER";
  if (["home", "1"].includes(value) || value === cleanName(home)) return "1";
  if (["away", "2"].includes(value) || value === cleanName(away)) return "2";
  return null;
}
function priceEntries(prices) {
  if (Array.isArray(prices)) return prices.map(item => [String(item.affiliate_id || item.affiliateId || ""), item]);
  return prices && typeof prices === "object" ? Object.entries(prices) : [];
}
function normalizeEventOdds(event, home, away) {
  const output = [], eventId = event.event_id || event.id || null;
  for (const market of (Array.isArray(event.markets) ? event.markets : [])) {
    const marketId = Number(market.market_id || market.id);
    if (![1, 2, 3].includes(marketId)) continue;
    for (const participant of (Array.isArray(market.participants) ? market.participants : [])) {
      const side = participantSide(participant.name || participant.label, home, away);
      for (const line of (Array.isArray(participant.lines) ? participant.lines : [])) {
        const lineValue = lineNumber(line.value);
        for (const [affiliateId, quote] of priceEntries(line.prices)) {
          const odds = toDecimalOdds(quote.price);
          if (odds == null || odds < 1.20 || quote.closed_at || quote.is_closed === true) continue;
          let normalizedMarket = null, selection = null;
          if (marketId === 1 && side) { normalizedMarket = "1X2"; selection = side; }
          else if (marketId === 3 && lineValue && (side === "OVER" || side === "UNDER")) {
            normalizedMarket = "TOTAL_GOALS"; selection = side + "_" + lineValue;
          } else if (marketId === 2 && lineValue && (side === "1" || side === "2")) {
            const homeHandicap = side === "1" ? lineValue : lineNumber(-Number(lineValue));
            normalizedMarket = "ASIAN_HANDICAP_HOME_" + homeHandicap;
            selection = side === "1" ? "HOME" : "AWAY";
          }
          if (!normalizedMarket || !selection) continue;
          output.push({
            market: normalizedMarket, selection, odds,
            bookmaker: AFFILIATES[String(affiliateId)] || quote.affiliate_name || quote.bookmaker || "Bookmaker " + affiliateId,
            observedAt: quote.updated_at || quote.last_updated || line.updated_at || null,
            eventId, source: "TheRundown", affiliateId: String(affiliateId), line: lineValue
          });
        }
      }
    }
  }
  return output;
}
async function waitForRateSlot() {
  const wait = Math.max(0, 1000 - (Date.now() - lastRequestAt));
  if (wait) await new Promise(resolve => setTimeout(resolve, wait));
  lastRequestAt = Date.now();
}
async function loadSportDate(sportId, date, apiKey, cacheStore = {}) {
  const key = sportId + ":" + date;
  const persistentKey = "therundown:v1:" + key;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return { events: cached.events, cached: true };
  if (typeof cacheStore.getCache === "function") {
    try {
      const saved = await cacheStore.getCache(persistentKey);
      if (saved && Array.isArray(saved.events)) {
        cache.set(key, { events: saved.events, expiresAt: Date.now() + CACHE_TTL_MS });
        return { events: saved.events, cached: true };
      }
    } catch (error) {
      // Le cache mémoire reste un repli si la base de cache n'est pas accessible.
    }
  }
  if (inFlight.has(key)) return inFlight.get(key);
  const task = (async () => {
    if (typeof cacheStore.reserveRequest === "function") await cacheStore.reserveRequest("THERUNDOWN");
    await waitForRateSlot();
    const params = new URLSearchParams({
      market_ids: "1,2,3", affiliate_ids: "19,22,23",
      main_line: "true", hide_closed: "true", offset: "0"
    });
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch("https://therundown.io/api/v2/sports/" + sportId + "/events/" + date + "?" + params.toString(), {
        headers: { Accept: "application/json", "X-TheRundown-Key": apiKey }, signal: controller.signal
      });
      const body = await response.text();
      let data;
      try { data = body ? JSON.parse(body) : {}; }
      catch { throw new Error("Réponse TheRundown non JSON (HTTP " + response.status + ")."); }
      if (!response.ok) throw new Error("TheRundown HTTP " + response.status + ".");
      const events = Array.isArray(data) ? data : Array.isArray(data.events) ? data.events : [];
      cache.set(key, { events, expiresAt: Date.now() + CACHE_TTL_MS });
      if (typeof cacheStore.setCache === "function") {
        try { await cacheStore.setCache(persistentKey, "THERUNDOWN", { events }, CACHE_TTL_MS); }
        catch (error) { /* Le cache mémoire reste actif. */ }
      }
      return { events, cached: false, datapoints: response.headers.get("X-Datapoints") || null };
    } finally { clearTimeout(timer); inFlight.delete(key); }
  })();
  inFlight.set(key, task);
  return task;
}
async function getTheRundownOdds({ competition, home, away, kickoff, cacheStore = {} } = {}) {
  const apiKey = process.env.THERUNDOWN_API_KEY || "";
  if (!apiKey) return { status: "not_configured", odds: [], reason: "Secret THERUNDOWN_API_KEY absent." };
  const sport = sportForCompetition(competition);
  if (!sport) return { status: "unsupported_competition", odds: [], reason: "Compétition non identifiée dans le catalogue football gratuit TheRundown : " + String(competition || "non renseignée") + "." };
  const start = new Date(kickoff);
  if (!Number.isFinite(start.getTime())) return { status: "invalid_fixture", odds: [], reason: "Date du match invalide." };
  try {
    const snapshot = await loadSportDate(sport.id, start.toISOString().slice(0, 10), apiKey, cacheStore);
    const event = findExactEvent(snapshot.events, home, away, start.toISOString());
    if (!event) return {
      status: "event_not_matched", odds: [], sportId: sport.id, cached: snapshot.cached,
      reason: "Aucun événement unique ne correspond exactement aux deux équipes et au coup d'envoi (tolérance ±3 h)."
    };
    const odds = normalizeEventOdds(event, home, away);
    return {
      status: odds.length ? "available" : "no_eligible_quotes", odds, sportId: sport.id,
      eventId: event.event_id || event.id || null, cached: snapshot.cached,
      datapoints: snapshot.datapoints || null, collectedAt: new Date().toISOString(),
      reason: odds.length ? null : "Aucune cote principale admissible à 1,20 ou plus pour ce match.",
      limitations: [
        "Couverture limitée aux compétitions documentées dans le catalogue gratuit.",
        "Cotes pré-match retardées d'environ cinq minutes.",
        "Marchés principaux 1X2, handicap et total ; disponibilité variable selon le match.",
        "Bookmakers gratuits : DraftKings, BetMGM et FanDuel."
      ]
    };
  } catch (error) {
    return { status: "error", odds: [], sportId: sport.id, reason: String(error.message || error).slice(0, 220) };
  }
}
module.exports = { getTheRundownOdds, toDecimalOdds, findExactEvent, normalizeEventOdds, sportForCompetition };
