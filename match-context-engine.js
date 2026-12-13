"use strict";

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
function finite(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
function pointsPerGame(row) {
  const points = finite(row && row.points);
  const played = finite(row && row.playedGames);
  return points !== null && played > 0 ? points / played : null;
}
function h2hSignal(matches, homeTeamId, awayTeamId, now = Date.now()) {
  const cutoff = now - 5 * 365.25 * 24 * 60 * 60 * 1000;
  const relevant = (Array.isArray(matches) ? matches : [])
    .filter(match => {
      const date = new Date(match.utcDate).getTime();
      const score = match.score && match.score.fullTime;
      return match.status === "FINISHED" && date >= cutoff && date <= now &&
        Number.isInteger(score && score.home) && Number.isInteger(score && score.away) &&
        [Number(match.homeTeam && match.homeTeam.id), Number(match.awayTeam && match.awayTeam.id)]
          .includes(Number(homeTeamId)) &&
        [Number(match.homeTeam && match.homeTeam.id), Number(match.awayTeam && match.awayTeam.id)]
          .includes(Number(awayTeamId));
    })
    .sort((a, b) => new Date(b.utcDate) - new Date(a.utcDate))
    .slice(0, 5);
  if (relevant.length < 3) return { sample: relevant.length, signal: 0, used: false };
  let homePoints = 0, awayPoints = 0;
  for (const match of relevant) {
    const homeId = Number(match.homeTeam.id);
    const homeGoals = match.score.fullTime.home;
    const awayGoals = match.score.fullTime.away;
    let homeSidePoints = homeGoals > awayGoals ? 3 : homeGoals === awayGoals ? 1 : 0;
    let awaySidePoints = awayGoals > homeGoals ? 3 : awayGoals === homeGoals ? 1 : 0;
    if (homeId !== Number(homeTeamId)) {
      const swap = homeSidePoints;
      homeSidePoints = awaySidePoints;
      awaySidePoints = swap;
    }
    homePoints += homeSidePoints;
    awayPoints += awaySidePoints;
  }
  const signal = clamp((homePoints - awayPoints) / (relevant.length * 3), -1, 1);
  return { sample: relevant.length, signal, used: true };
}
function buildContextualAdjustment({ expectedGoals, standings, headToHead, rest, homeTeamId, awayTeamId, now } = {}) {
  const homeBase = finite(expectedGoals && expectedGoals.home);
  const awayBase = finite(expectedGoals && expectedGoals.away);
  if (homeBase === null || awayBase === null || homeBase <= 0 || awayBase <= 0) {
    throw new Error("Buts attendus invalides pour l'ajustement contextuel.");
  }
  const signals = { standings: 0, headToHead: 0, rest: 0 };
  const evidence = {};
  const homePpg = pointsPerGame(standings && standings.home);
  const awayPpg = pointsPerGame(standings && standings.away);
  if (homePpg !== null && awayPpg !== null) {
    signals.standings = clamp((homePpg - awayPpg) / 2, -1, 1);
    evidence.standings = {
      used: true, homePosition: finite(standings.home.position),
      awayPosition: finite(standings.away.position),
      homePointsPerGame: Number(homePpg.toFixed(3)),
      awayPointsPerGame: Number(awayPpg.toFixed(3))
    };
  } else {
    evidence.standings = { used: false, reason: "Classement absent ou non exploitable." };
  }
  const h2h = h2hSignal(headToHead && headToHead.matches, homeTeamId, awayTeamId, now);
  signals.headToHead = h2h.used ? h2h.signal : 0;
  evidence.headToHead = { used: h2h.used, sample: h2h.sample, weighting: "Faible; maximum 5 confrontations récentes sur 5 ans." };
  const homeRest = finite(rest && rest.homeDays);
  const awayRest = finite(rest && rest.awayDays);
  if (homeRest !== null && awayRest !== null) {
    signals.rest = clamp((homeRest - awayRest) / 7, -1, 1);
    evidence.rest = { used: true, homeDays: homeRest, awayDays: awayRest };
  } else {
    evidence.rest = { used: false, reason: "Repos non calculable." };
  }
  // Conservative caps: standings 2.5%, H2H 1.5%, rest 2% per side.
  const homeFactor = 1 + signals.standings * 0.025 + signals.headToHead * 0.015 + signals.rest * 0.02;
  const awayFactor = 1 - signals.standings * 0.025 - signals.headToHead * 0.015 - signals.rest * 0.02;
  const adjusted = {
    home: Number(clamp(homeBase * homeFactor, 0.05, 6).toFixed(4)),
    away: Number(clamp(awayBase * awayFactor, 0.05, 6).toFixed(4))
  };
  const used = Object.values(evidence).some(item => item.used);
  return {
    applied: used,
    baseExpectedGoals: { home: homeBase, away: awayBase },
    adjustedExpectedGoals: adjusted,
    signals,
    evidence,
    note: "Ajustements limités et transparents. Les confrontations directes ont un poids faible et ne remplacent pas la forme récente."
  };
}
module.exports = { buildContextualAdjustment, h2hSignal, pointsPerGame };
