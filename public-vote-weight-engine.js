"use strict";

function norm(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9+.]/g, " ").trim().replace(/\s+/g, " ");
}
function optionTarget(label, question, home, away) {
  const l = norm(label), q = norm(question);
  const isHome = l === norm(home) || /^(1|home|home win|domicile|victoire domicile)$/.test(l);
  const isAway = l === norm(away) || /^(2|away|away win|exterieur|extérieur|victoire exterieur)$/.test(l);
  const isDraw = /^(x|draw|tie|nul|match nul)$/.test(l);
  if (/both teams|btts|les deux equipes|les deux équipes/.test(q)) {
    if (/^(yes|oui)$/.test(l)) return ["BTTS", "YES"];
    if (/^(no|non)$/.test(l)) return ["BTTS", "NO"];
  }
  const total = q.match(/(over|under|plus de|moins de)\s*(0\.5|1\.5|2\.5|3\.5|4\.5|5\.5)/);
  if (total) {
    const over = /^(over|plus de)$/.test(total[1]);
    return ["TOTAL_GOALS", (over ? "OVER_" : "UNDER_") + total[2]];
  }
  if (isHome) return ["1X2", "1"];
  if (isDraw) return ["1X2", "X"];
  if (isAway) return ["1X2", "2"];
  return null;
}
function applyPublicVoteWeight(analysis, externalEvidence, home, away) {
  const polls = Array.isArray(externalEvidence && externalEvidence.polls) ? externalEvidence.polls : [];
  const candidates = Array.isArray(analysis && analysis.marketCandidates) ? analysis.marketCandidates : [];
  const summary = polls.map(poll => ({
    question: poll.question || "Sondage public",
    source: poll.source || "Source inconnue",
    totalVotes: Math.max(0, Number(poll.totalVotes) || 0),
    observedAt: poll.observedAt || null,
    sourceUrl: poll.sourceUrl || null,
    options: (Array.isArray(poll.options) ? poll.options : []).map(option => ({
      label: option.label,
      votes: Math.max(0, Number(option.votes) || 0),
      percentage: option.percentage == null ? null : Number(option.percentage)
    }))
  }));
  const totalVotes = summary.reduce((sum, poll) => sum + poll.totalVotes, 0);
  let adjusted = 0;
  for (const candidate of candidates) {
    const matching = [];
    for (const poll of summary) {
      if (!poll.totalVotes) continue;
      for (const option of poll.options) {
        const target = optionTarget(option.label, poll.question, home, away);
        if (!target || target[0] !== candidate.market || target[1] !== candidate.selection) continue;
        const percentage = Number.isFinite(option.percentage) ? option.percentage :
          (poll.options.reduce((sum, item) => sum + item.votes, 0) > 0
            ? option.votes / poll.options.reduce((sum, item) => sum + item.votes, 0) * 100 : null);
        if (percentage !== null && percentage >= 0 && percentage <= 100) matching.push(percentage);
      }
    }
    if (!matching.length) continue;
    const votePct = matching.reduce((sum, value) => sum + value, 0) / matching.length;
    const modelPct = Number(candidate.probability);
    if (!Number.isFinite(modelPct)) continue;
    candidate.modelProbability = modelPct;
    candidate.publicVotePercentage = Number(votePct.toFixed(1));
    candidate.publicVoteWeight = 5;
    candidate.probability = Number((modelPct * 0.95 + votePct * 0.05).toFixed(1));
    adjusted++;
  }
  candidates.sort((a, b) => b.probability - a.probability);
  if (analysis && analysis.decision) {
    const d = analysis.decision;
    const best = candidates.find(candidate => candidate.primaryEligible !== false &&
      candidate.probability >= Number(d.minimumProbability || 65) &&
      candidate.probability <= Number(d.maximumProbability || 90));
    const enoughSample = d.sample && d.sample.adequate === true;
    d.recommendation = best && enoughSample ? {
      market: best.market, selection: best.selection, line: best.line,
      probability: best.probability, label: best.label,
      primaryEligible: best.primaryEligible,
      odds: best.odds,
      valueAssessment: best.valueAssessment,
      publicVoteWeight: best.publicVoteWeight || 0
    } : null;
    d.status = d.recommendation ? "recommended" : "no_reliable_pick";
    d.strongestScenario = best ? {
      market: best.market, selection: best.selection, line: best.line,
      probability: best.probability, label: best.label
    } : null;
    d.selectionMethod = String(d.selectionMethod || "") +
      " Votes publics vérifiés : poids maximal 5 %, uniquement sur les marchés et choix concordants.";
  }
  return {
    status: summary.length ? "available" : "unavailable",
    totalVotes,
    pollCount: summary.length,
    adjustedCandidates: adjusted,
    maxWeight: 5,
    applied: adjusted > 0,
    polls: summary,
    note: adjusted ? "Votes publics correspondants intégrés à 5 % maximum." :
      "Votes affichés s'ils existent ; aucun poids appliqué faute de correspondance exacte avec un marché."
  };
}
module.exports = { applyPublicVoteWeight };
