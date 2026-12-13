"use strict";

/*
 * Classement des marchés à partir de probabilités internes et de cotes réelles.
 * Les cotes ne créent jamais une probabilité : elles servent à mesurer le prix
 * proposé. Les probabilités restent celles du modèle BET AGENT AI.
 */
const MIN_COLLECTED_ODDS = 1.20;
const MIN_PRIMARY_ODDS = 1.20;

function normalizeOddsRows(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.map(row => ({
    market: String(row.market || "").trim().toUpperCase(),
    selection: String(row.selection || "").trim().toUpperCase(),
    odds: Number(row.odds),
    bookmaker: String(row.bookmaker || "Source inconnue"),
    observedAt: row.observedAt || null,
    eventId: row.eventId || null,
    source: row.source || "TheRundown"
  })).filter(row =>
    row.market && row.selection &&
    Number.isFinite(row.odds) && row.odds >= MIN_COLLECTED_ODDS &&
    row.odds <= 1000
  );
}

function applyOddsToCandidates(candidates, oddsRows) {
  const rows = normalizeOddsRows(oddsRows);
  const enriched = (Array.isArray(candidates) ? candidates : []).map(candidate => {
    const matches = rows.filter(row =>
      row.market === String(candidate.market || "").toUpperCase() &&
      row.selection === String(candidate.selection || "").toUpperCase()
    );
    if (!matches.length) {
      return { ...candidate, odds: null, bestOdds: null, bookmaker: null,
        impliedProbability: null, edgePercentagePoints: null,
        expectedReturnPercent: null, oddsStatus: "unavailable", valueAssessment: "no_quote" };
    }
    const best = matches.reduce((a, b) => b.odds > a.odds ? b : a);
    const probability = Number(candidate.probability);
    // Ne jamais retirer la marge sans preuve que toutes les issues du marché sont présentes.
    // La probabilité implicite sert uniquement de référence de prix, jamais de probabilité du modèle.
    const implied = 100 / best.odds;
    const fairImplied = implied;
    const edge = Number.isFinite(probability) ? probability - fairImplied : null;
    const expectedReturn = Number.isFinite(probability)
      ? (probability / 100) * best.odds * 100 - 100 : null;
    return {
      ...candidate,
      odds: best.odds,
      bestOdds: best.odds,
      bookmaker: best.bookmaker,
      observedAt: best.observedAt,
      source: best.source,
      impliedProbability: Number(fairImplied.toFixed(1)),
      rawImpliedProbability: Number(implied.toFixed(1)),
      marginRemoved: false,
      edgePercentagePoints: edge === null ? null : Number(edge.toFixed(1)),
      expectedReturnPercent: expectedReturn === null ? null : Number(expectedReturn.toFixed(1)),
      oddsStatus: best.odds >= MIN_PRIMARY_ODDS ? "eligible_price" : "comparison_only",
      valueAssessment: "price_attached_not_used_for_ranking",
      bookmakerQuotes: matches
    };
  });
  return enriched;
}

function chooseOddsAwareDecision(candidates, options = {}) {
  const minimumProbability = Number.isFinite(Number(options.minimumProbability)) ? Number(options.minimumProbability) : 0;
  const maximumProbability = Number.isFinite(Number(options.maximumProbability)) ? Number(options.maximumProbability) : 100;
  const enriched = applyOddsToCandidates(candidates, options.odds || []);
  const eligible = enriched.filter(candidate =>
    candidate.primaryEligible !== false &&
    Number(candidate.probability) >= minimumProbability &&
    Number(candidate.probability) <= maximumProbability &&
    Number(candidate.odds) >= MIN_PRIMARY_ODDS
  );
  // Les cotes ne classent pas les pronostics : elles ne servent qu'au filtre 1,20.
  // Le classement repose sur les probabilités issues du modèle sportif indépendant.
  eligible.sort((a, b) =>
    (Number(b.evidenceScore || b.supportScore || 0) - Number(a.evidenceScore || a.supportScore || 0)) ||
    (b.probability - a.probability)
  );
  const recommendation = eligible[0] || null;
  return {
    candidates: enriched.sort((a, b) =>
      (Number(b.evidenceScore || b.supportScore || 0) - Number(a.evidenceScore || a.supportScore || 0)) ||
      (Number(b.probability || 0) - Number(a.probability || 0))
    ),
    recommendation,
    oddsCoverage: {
      received: Array.isArray(options.odds) ? options.odds.length : 0,
      matched: enriched.filter(item => item.odds !== null).length,
      collectedFrom: MIN_COLLECTED_ODDS,
      primaryMinimum: MIN_PRIMARY_ODDS
    }
  };
}

module.exports = {
  MIN_COLLECTED_ODDS,
  MIN_PRIMARY_ODDS,
  normalizeOddsRows,
  applyOddsToCandidates,
  chooseOddsAwareDecision
};
