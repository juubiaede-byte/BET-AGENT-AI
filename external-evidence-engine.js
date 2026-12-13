"use strict";

function normalizeTeamName(value) {
  return String(value || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(football club|soccer club|athletic club|fc|afc|cf|sc|ac|club|the)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim().replace(/\s+/g, " ");
}
function splitEventName(value) {
  const parts = String(value || "").split(/\s+(?:vs?\.?|v)\s+/i);
  if (parts.length !== 2) return null;
  return { home: normalizeTeamName(parts[0]), away: normalizeTeamName(parts[1]) };
}
function eventMatchesFixture(eventName, home, away) {
  const parts = splitEventName(eventName);
  return Boolean(parts && parts.home && parts.away &&
    parts.home === normalizeTeamName(home) &&
    parts.away === normalizeTeamName(away));
}
function normalizeMarket(market, selection) {
  const m = String(market || "").toUpperCase();
  const s = String(selection || "").trim().toUpperCase().replace(/\s+/g, "_");
  if (m === "1X2" && ["1", "X", "2"].includes(s)) return { market: "1X2", selection: s };
  if (m === "DOUBLE_CHANCE" && ["1X", "X2", "12"].includes(s)) return { market: m, selection: s };
  if (m === "DNB" && ["DOMICILE", "EXTERIEUR"].includes(s)) return { market: m, selection: s };
  if (m === "BTTS" && ["YES", "NO"].includes(s)) return { market: m, selection: s };
  if (m === "TOTAL_GOALS" && /^(OVER|UNDER)_\d+(?:\.\d+)?$/.test(s)) return { market: m, selection: s };
  return null;
}
function buildExternalEvidence({ predictions = [], polls = [], home, away, kickoff, now = Date.now() } = {}) {
  const kickoffMs = new Date(kickoff).getTime();
  if (!Number.isFinite(kickoffMs)) return { status: "unavailable", reason: "Date du match invalide.", observations: [], consensus: [], polls: [] };
  const minPublished = kickoffMs - 36 * 60 * 60 * 1000;
  const matched = (Array.isArray(predictions) ? predictions : []).filter(row => {
    const eventMs = new Date(row.event_start).getTime();
    const publishedMs = new Date(row.published_at).getTime();
    return eventMatchesFixture(row.event_name, home, away) &&
      Number.isFinite(eventMs) && Math.abs(eventMs - kickoffMs) <= 3 * 60 * 60 * 1000 &&
      Number.isFinite(publishedMs) && publishedMs >= minPublished &&
      publishedMs <= Math.min(kickoffMs, now) &&
      String(row.status || "pending") === "pending";
  }).map(row => {
    const mapped = normalizeMarket(row.market, row.selection);
    if (!mapped) return null;
    const probability = row.probability == null ? null : Number(row.probability);
    const odds = row.odds == null ? null : Number(row.odds);
    return {
      source: String(row.source_name || "Source inconnue"),
      sourceItemId: row.source_item_id || null,
      market: mapped.market,
      selection: mapped.selection,
      probability: Number.isFinite(probability) && probability >= 0 && probability <= 100 ? probability : null,
      odds: Number.isFinite(odds) && odds > 1 ? odds : null,
      publishedAt: row.published_at,
      sourceUrl: row.source_url || null
    };
  }).filter(Boolean);
  const groups = new Map();
  for (const item of matched) {
    const key = item.market + "|" + item.selection;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  const consensus = [];
  for (const [key, items] of groups.entries()) {
    const independent = new Map();
    for (const item of items) {
      const previous = independent.get(item.source);
      if (!previous || new Date(item.publishedAt) > new Date(previous.publishedAt)) independent.set(item.source, item);
    }
    const sources = Array.from(independent.values());
    if (sources.length >= 2) {
      const values = sources.map(item => item.probability).filter(value => value !== null);
      consensus.push({
        market: key.split("|")[0], selection: key.split("|")[1],
        independentSources: sources.length,
        probabilityMean: values.length ? Number((values.reduce((a,b)=>a+b,0)/values.length).toFixed(1)) : null,
        probabilityRange: values.length ? Number((Math.max(...values)-Math.min(...values)).toFixed(1)) : null,
        sourceNames: sources.map(item=>item.source),
        status: values.length >= 2 ? "multi_source_observation" : "multi_source_without_probability"
      });
    }
  }
  const matchedPolls = (Array.isArray(polls) ? polls : []).filter(poll => {
    const observed = new Date(poll.observed_at).getTime();
    return eventMatchesFixture(poll.event_name, home, away) &&
      Number.isFinite(observed) && observed >= minPublished && observed <= kickoffMs;
  }).map(poll => ({
    source: poll.source_name || "Sondage public",
    question: poll.question,
    totalVotes: Number(poll.total_votes) || 0,
    observedAt: poll.observed_at,
    sourceUrl: poll.source_url || null,
    options: Array.isArray(poll.options) ? poll.options.map(option => ({
      label: option.label,
      votes: Number(option.votes) || 0,
      percentage: option.percentage == null ? null : Number(option.percentage)
    })) : []
  }));
  return {
    status: matched.length || matchedPolls.length ? "observations_found" : "no_matching_public_observations",
    observations: matched,
    independentSourceCount: new Set(matched.map(item => item.source)).size,
    consensus,
    polls: matchedPolls,
    rules: [
      "Correspondance exacte des noms d'équipes normalisés et du coup d'envoi à ±3 heures.",
      "Seules les informations publiées avant le match et datant de moins de 36 heures sont retenues.",
      "Les cotes ne sont pas converties en probabilités sans retrait de marge.",
      "Une source unique ne constitue pas un consensus indépendant.",
      "Les observations externes ne modifient pas les probabilités internes dans cette version."
    ]
  };
}
module.exports = { buildExternalEvidence, eventMatchesFixture, normalizeMarket, normalizeTeamName };
