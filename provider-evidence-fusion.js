"use strict";

const MATCH_COLLECTORS = ["BSD", "PitchAPI", "Highlightly", "GOAL API", "Skorbot", "SportScore"];
const ANALYSIS_ENRICHERS = ["Bet Better"];
const PLAYER_DATA = ["PlayerElo"];

function scoreKey(score) {
  if (!score || score.home == null || score.away == null) return null;
  return String(score.home) + "-" + String(score.away);
}

function buildProviderFusion({ fixture, collection, normalizeName }) {
  const kickoff = new Date(fixture && fixture.utcDate);
  const home = normalizeName(fixture && fixture.homeTeam && fixture.homeTeam.name);
  const away = normalizeName(fixture && fixture.awayTeam && fixture.awayTeam.name);
  const providerStatuses = Array.isArray(collection && collection.providers)
    ? collection.providers.map(item => ({
        provider: item.provider,
        role: MATCH_COLLECTORS.includes(item.provider) ? "match_collection"
          : ANALYSIS_ENRICHERS.includes(item.provider) ? "analysis_enrichment"
          : PLAYER_DATA.includes(item.provider) ? "player_data"
          : "unclassified",
        configured: Boolean(item.configured),
        status: item.status || "unknown",
        cached: Boolean(item.cached),
        collectedAt: item.collectedAt || null,
        error: item.error || null
      }))
    : [];

  const candidates = Array.isArray(collection && collection.normalizedMatches && collection.normalizedMatches.matches)
    ? collection.normalizedMatches.matches : [];
  const match = candidates.find(item => {
    if (!item || item.homeKey !== home || item.awayKey !== away || !item.kickoff) return false;
    const candidateTime = new Date(item.kickoff).getTime();
    return Number.isFinite(kickoff.getTime()) && Number.isFinite(candidateTime)
      && Math.abs(candidateTime - kickoff.getTime()) <= 3 * 60 * 60 * 1000;
  }) || null;

  const rawObservations = match && Array.isArray(match.sourceObservations) ? match.sourceObservations : [];
  const observations = rawObservations.slice(0, 8).map(item => ({
    provider: item.provider,
    sourceId: item.sourceId || null,
    kickoff: item.kickoff || null,
    competition: item.competition || null,
    status: item.status || null,
    score: item.score || null,
    evidencePreview: item.evidence == null ? null : JSON.stringify(item.evidence).slice(0, 800)
  }));
  const kickoffTimes = observations.map(item => item.kickoff ? new Date(item.kickoff).getTime() : NaN).filter(Number.isFinite);
  const scoreValues = Array.from(new Set(observations.map(item => scoreKey(item.score)).filter(Boolean)));
  const kickoffSpreadMinutes = kickoffTimes.length > 1
    ? Math.round((Math.max(...kickoffTimes) - Math.min(...kickoffTimes)) / 60000) : 0;
  const conflicts = [];
  if (kickoffSpreadMinutes > 30) conflicts.push({
    type: "kickoff_time",
    values: observations.filter(item => item.kickoff).map(item => ({ provider: item.provider, value: item.kickoff }))
  });
  if (scoreValues.length > 1) conflicts.push({
    type: "score",
    values: observations.filter(item => scoreKey(item.score)).map(item => ({ provider: item.provider, value: scoreKey(item.score) }))
  });

  const matchedProviders = match && Array.isArray(match.providers) ? match.providers : [];
  const collectionProviders = providerStatuses.filter(item => item.role === "match_collection");
  const availableCollectors = collectionProviders.filter(item => item.status === "available" || item.status === "fresh" || item.status === "stale");
  const unavailableCollectors = collectionProviders.filter(item => !["available", "fresh", "stale"].includes(item.status));

  return {
    status: !collection ? "unavailable" : !match ? "no_matching_provider_fixture" : conflicts.length ? "matched_with_conflicts" : matchedProviders.length > 1 ? "multi_provider_match" : "single_provider_match",
    collectionDate: collection && collection.date || (Number.isFinite(kickoff.getTime()) ? kickoff.toISOString().slice(0, 10) : null),
    collectionCached: Boolean(collection && collection.cached),
    providerCount: matchedProviders.length,
    providers: matchedProviders,
    providerStatuses,
    collectionSummary: {
      collectorCount: collectionProviders.length,
      availableCollectorCount: availableCollectors.length,
      unavailableCollectorCount: unavailableCollectors.length,
      enrichmentProviders: providerStatuses.filter(item => item.role === "analysis_enrichment"),
      playerDataProviders: providerStatuses.filter(item => item.role === "player_data")
    },
    matchQuality: match ? (matchedProviders.length > 1 ? "multi_source_identity_match" : "single_source_identity_match") : "no_identity_match",
    kickoffSpreadMinutes,
    conflicts,
    observations,
    match: match ? {
      home: match.home, away: match.away, kickoff: match.kickoff,
      competition: match.competition || null, status: match.status || null
    } : null,
    usagePolicy: "Les flux sont collectés et rapprochés automatiquement. Les données restent des éléments de corroboration transmis à l'IA de contrôle ; elles ne modifient pas directement les probabilités tant que leur format, leur fraîcheur et leur comparabilité ne sont pas validés.",
    note: match
      ? "Rencontre rapprochée par équipes normalisées et coup d'envoi à ±3 heures. Les contradictions sont signalées."
      : "Aucune correspondance assez fiable trouvée dans les flux de matchs ; les sources non correspondantes ne sont pas attribuées à cette rencontre."
  };
}

module.exports = { buildProviderFusion };
