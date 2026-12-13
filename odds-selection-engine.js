"use strict";

/*
 * Classement des marchés à partir de probabilités internes et de cotes réelles.
 * Les cotes ne créent jamais une probabilité : elles servent à mesurer le prix
 * proposé. Les probabilités restent celles du modèle BET AGENT AI.
 */
const MIN_COLLECTED_ODDS = 1.25;
const MIN_PRIMARY_ODDS = 1.40;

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
        expectedReturnPercent: null, oddsStatus: "unavailable" };
    }
    const best = matches.reduce((a, b) => b.odds > a.odds ? b : a);
    const probability = Number(candidate.probability);
    // Retirer la marge du bookmaker uniquement si les issues du même marché
    // et du même bookmaker sont toutes présentes dans le flux.
    const sameBookMarket = rows.filter(row =>
      row.market === best.market && row.bookmaker === best.bookmaker
    );
    const rawImpliedTotal = sameBookMarket.reduce((sum, row) => sum + (100 / row.odds), 0);
    const implied = 100 / best.odds;
    const fairImplied = sameBookMarket.length >= 2 && rawImpliedTotal > 0
      ? implied / rawImpliedTotal * 100
      : implied;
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
      marginRemoved: sameBookMarket.length >= 2,
      edgePercentagePoints: edge === null ? null : Number(edge.toFixed(1)),
      expectedReturnPercent: expectedReturn === null ? null : Number(expectedReturn.toFixed(1)),
      oddsStatus: best.odds >= MIN_PRIMARY_ODDS ? "eligible_price" : "comparison_only",
      bookmakerQuotes: matches
    };
  });
  return enriched;
}

function chooseOddsAwareDecision(candidates, options = {}) {
  const minimumProbability = Number(options.minimumProbability || 65);
  const enriched = applyOddsToCandidates(candidates, options.odds || []);
  const eligible = enriched.filter(candidate =>
    candidate.primaryEligible !== false &&
    Number(candidate.probability) >= minimumProbability &&
    Number(candidate.probability) <= Number(options.maximumProbability || 90) &&
    Number(candidate.odds) >= MIN_PRIMARY_ODDS &&
    Number(candidate.edgePercentagePoints) > 0 &&
    Number(candidate.expectedReturnPercent) > 0
  );
  // La sélection n'est pas celle qui affiche simplement le plus haut taux :
  // on privilégie l'avantage estimé, puis la probabilité, puis le prix.
  eligible.sort((a, b) =>
    (b.expectedReturnPercent - a.expectedReturnPercent) ||
    (b.edgePercentagePoints - a.edgePercentagePoints) ||
    (b.probability - a.probability)
  );
  const recommendation = eligible[0] || null;
  return {
    candidates: enriched.sort((a, b) =>
      (Number(b.expectedReturnPercent ?? -Infinity) - Number(a.expectedReturnPercent ?? -Infinity)) ||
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
