"use strict";

function cleanName(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/\b(football club|soccer club|athletic club|fc|afc|cf|sc|ac|club|the)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}
function firstValue(values) {
  for (const value of values) if (value !== undefined && value !== null && value !== "") return value;
  return null;
}
function nested(obj, paths) {
  for (const path of paths) {
    let value = obj;
    for (const key of path.split(".")) value = value && typeof value === "object" ? value[key] : null;
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return null;
}
function teamName(value) {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (!value || typeof value !== "object") return null;
  return firstValue([value.name, value.shortName, value.displayName, value.team_name, value.title, value.full_name]);
}
function parseEventName(value) {
  const parts = String(value || "").split(/\s+(?:vs?\.?|v|versus|@)\s+/i);
  return parts.length === 2 ? { home: parts[0].trim(), away: parts[1].trim() } : null;
}
function kickoffValue(item) {
  const raw = firstValue([
    nested(item, ["utcDate"]), nested(item, ["kickoffUtc"]), nested(item, ["kickoff"]), nested(item, ["kickoff_time"]),
    nested(item, ["time_utc"]), nested(item, ["start_time"]), nested(item, ["event_start"]), nested(item, ["event_date"]),
    nested(item, ["match_date"]), nested(item, ["fixture.date"]), nested(item, ["date_time"]), nested(item, ["datetime"]),
    nested(item, ["scheduled_at"]), nested(item, ["timestamp"]), nested(item, ["date"])
  ]);
  if (raw === null || /^\d{4}-\d{2}-\d{2}$/.test(String(raw))) return null;
  let date;
  if (typeof raw === "number" || /^\d{10,13}$/.test(String(raw))) {
    const number = Number(raw);
    date = new Date(String(raw).length <= 10 ? number * 1000 : number);
  } else {
    date = new Date(raw);
  }
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}
function candidateFrom(item, provider) {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  const event = parseEventName(firstValue([item.event_name, item.match_name, item.fixture_name, item.name]));
  const home = teamName(firstValue([
    nested(item, ["homeTeam"]), nested(item, ["home_team"]), nested(item, ["home"]),
    nested(item, ["teams.home"]), nested(item, ["participants.0"]), item.homeTeamName, item.home_team_name
  ])) || (event && event.home);
  const away = teamName(firstValue([
    nested(item, ["awayTeam"]), nested(item, ["away_team"]), nested(item, ["away"]),
    nested(item, ["teams.away"]), nested(item, ["participants.1"]), item.awayTeamName, item.away_team_name
  ])) || (event && event.away);
  if (!home || !away || cleanName(home) === cleanName(away)) return null;
  const kickoff = kickoffValue(item);
  const id = firstValue([item.id, item.fixture_id, item.match_id, item.event_id, nested(item, ["fixture.id"])]);
  const competition = firstValue([
    teamName(item.competition), teamName(item.league), item.competition_name, item.league_name,
    nested(item, ["tournament.name"]), nested(item, ["competition.name"])
  ]);
  const status = firstValue([item.status, nested(item, ["state.description"]), item.state, item.match_status, nested(item, ["fixture.status.short"])]);
  const currentScore = firstValue([nested(item, ["state.score.current"]), nested(item, ["score.current"])]);
  const scoreParts = typeof currentScore === "string" ? currentScore.match(/^(\\d+)\\s*[-:]\\s*(\\d+)$/) : null;
  const score = {
    home: firstValue([nested(item, ["score.fullTime.home"]), nested(item, ["score.home"]), item.home_score, item.homeScore, scoreParts ? Number(scoreParts[1]) : null]),
    away: firstValue([nested(item, ["score.fullTime.away"]), nested(item, ["score.away"]), item.away_score, item.awayScore, scoreParts ? Number(scoreParts[2]) : null])
  };
  const evidence = {};
  for (const key of ["predictions", "prediction", "probabilities", "markets", "odds", "stats", "statistics", "lineups", "expectedGoals", "xg"]) {
    if (item[key] !== undefined && item[key] !== null) evidence[key] = item[key];
  }
  const evidenceText = JSON.stringify(evidence);
  const boundedEvidence = evidenceText.length > 3000 ? { note: "Détails présents dans le flux brut du fournisseur mais omis de l'aperçu normalisé." } : evidence;
  return {
    provider, sourceId: id == null ? null : String(id),
    home: String(home).trim(), away: String(away).trim(),
    homeKey: cleanName(home), awayKey: cleanName(away),
    kickoff, competition: competition || null, status: status == null ? null : String(status),
    score: score.home == null && score.away == null ? null : score,
    evidence: boundedEvidence
  };
}
function collectCandidates(value, provider, output, seen, depth = 0) {
  if (!value || typeof value !== "object" || depth > 8 || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value.slice(0, 1000)) collectCandidates(item, provider, output, seen, depth + 1);
    return;
  }
  const candidate = candidateFrom(value, provider);
  if (candidate) output.push(candidate);
  for (const [key, child] of Object.entries(value)) {
    if (child && typeof child === "object" && !["lineups", "players", "statistics", "odds", "predictions"].includes(key.toLowerCase())) {
      collectCandidates(child, provider, output, seen, depth + 1);
    }
  }
}
function normalizeProviderMatches(providers, date) {
  const output = [];
  for (const providerResult of Array.isArray(providers) ? providers : []) {
    if (!providerResult || providerResult.status === "error" || providerResult.status === "stale" || providerResult.provider === "PlayerElo") continue;
    const candidates = [];
    collectCandidates(providerResult.data, providerResult.provider, candidates, new Set());
    const unique = new Map();
    for (const item of candidates) {
      const key = [item.homeKey, item.awayKey, item.kickoff || "no-time", item.sourceId || ""].join("|");
      if (!unique.has(key)) unique.set(key, item);
    }
    output.push(...unique.values());
  }

  const groups = [];
  const maxGapMs = 3 * 60 * 60 * 1000;
  for (const item of output) {
    let group = null;
    if (item.kickoff) {
      const time = new Date(item.kickoff).getTime();
      group = groups.find(existing => existing.homeKey === item.homeKey && existing.awayKey === item.awayKey &&
        existing.kickoff && Math.abs(new Date(existing.kickoff).getTime() - time) <= maxGapMs);
    }
    if (!group) {
      group = {
        matchKey: null, date, home: item.home, away: item.away,
        homeKey: item.homeKey, awayKey: item.awayKey,
        kickoff: item.kickoff, competition: item.competition,
        status: item.status, score: item.score, providers: [], sourceIds: {}, sourceObservations: []
      };
      groups.push(group);
    }
    if (!group.providers.includes(item.provider)) group.providers.push(item.provider);
    group.sourceIds[item.provider] = item.sourceId;
    group.sourceObservations.push({ provider: item.provider, sourceId: item.sourceId, kickoff: item.kickoff, competition: item.competition, status: item.status, score: item.score, evidence: item.evidence });
    if (!group.competition && item.competition) group.competition = item.competition;
    if (!group.status && item.status) group.status = item.status;
    if (!group.score && item.score) group.score = item.score;
  }

  for (const group of groups) {
    group.matchKey = group.kickoff
      ? [group.homeKey, group.awayKey, group.kickoff.slice(0, 16)].join("|")
      : [group.homeKey, group.awayKey, "unmatched-time", Object.keys(group.sourceIds).sort().join(",")].join("|");
    group.providerCount = group.providers.length;
    group.matchQuality = group.providerCount > 1 ? "strong_multi_provider_match" : group.kickoff ? "single_provider_match" : "unmatched_kickoff";
    const times = group.sourceObservations.map(item => item.kickoff).filter(Boolean).map(value => new Date(value).getTime());
    group.kickoffSpreadMinutes = times.length > 1 ? Math.round((Math.max(...times) - Math.min(...times)) / 60000) : 0;
  }
  return {
    date,
    count: groups.length,
    matchedAcrossProviders: groups.filter(group => group.providerCount > 1).length,
    matches: groups.sort((a, b) => (a.kickoff || "9999").localeCompare(b.kickoff || "9999"))
  };
}
module.exports = { cleanName, normalizeProviderMatches };
