"use strict";

function normalizeText(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
function containsTeam(text, team) {
  const name = normalizeText(team).replace(/\b(fc|afc|cf|sc|ac|club)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
  if (!name) return false;
  const haystack = " " + normalizeText(text).replace(/[^a-z0-9]+/g, " ").trim() + " ";
  const tokens = name.split(/\s+/).filter(token => token.length > 2);
  if (!tokens.length) return false;
  return haystack.includes(" " + name + " ") || tokens.length >= 2 && tokens.every(token => haystack.includes(" " + token + " "));
}
const RULES = [
  { category: "injury", label: "Blessure / indisponibilité", pattern: /\b(injur(?:y|ed|ies)|injured|blessure|blesse|out injured|ruled out|unavailable|absent|absence|forfait|medical)\b/i },
  { category: "suspension", label: "Suspension", pattern: /\b(suspend(?:ed|sion)|suspended|suspension|cartons? jaunes?|red card ban)\b/i },
  { category: "lineup", label: "Composition / titulaires", pattern: /\b(line.?up|starting xi|starting eleven|team news|probable lineup|composition|titulaire|titularisation|starting team)\b/i },
  { category: "tactics", label: "Tactique / système", pattern: /\b(tactic|tactical|formation|4-3-3|4-2-3-1|pressing|low block|high line|counter.?attack|system of play)\b/i },
  { category: "style", label: "Style de jeu", pattern: /\b(style of play|playing style|possession|press(?:ing)?|counter.?attacking|transitions|build.?up|direct play)\b/i },
  { category: "fatigue", label: "Fatigue / calendrier", pattern: /\b(fatigue|tired|rest days|fixture congestion|schedule|recovery|travel|three games in|short rest)\b/i }
];
function buildMatchNewsEvidence({ articles = [], home, away, kickoff, now = Date.now(), maxAgeDays = 10 } = {}) {
  const kickoffMs = new Date(kickoff).getTime();
  if (!Number.isFinite(kickoffMs)) return { status: "unavailable", reason: "Date du match invalide.", observations: [], coverage: {} };
  const cutoff = kickoffMs - maxAgeDays * 86400000;
  const observations = [];
  const seen = new Set();
  for (const article of Array.isArray(articles) ? articles : []) {
    const publishedMs = new Date(article.publishedAt).getTime();
    if (!article.title || !article.link || !Number.isFinite(publishedMs) || publishedMs < cutoff || publishedMs > Math.min(kickoffMs, now)) continue;
    const text = String(article.title || "") + " " + String(article.description || "");
    const homeMentioned = containsTeam(text, home);
    const awayMentioned = containsTeam(text, away);
    if (!homeMentioned && !awayMentioned) continue;
    const rule = RULES.find(item => item.pattern.test(text));
    if (!rule || seen.has(article.link)) continue;
    seen.add(article.link);
    observations.push({
      category: rule.category,
      label: rule.label,
      teams: [homeMentioned ? "home" : null, awayMentioned ? "away" : null].filter(Boolean),
      title: String(article.title).slice(0, 350),
      source: String(article.source || "Source non précisée").slice(0, 120),
      publishedAt: new Date(publishedMs).toISOString(),
      url: article.link,
      verification: "unverified",
      warning: "Signal extrait d'un titre ou résumé de presse ; ce n'est pas une confirmation officielle."
    });
  }
  observations.sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
  const coverage = {};
  for (const rule of RULES) coverage[rule.category] = observations.filter(item => item.category === rule.category).length;
  return {
    status: observations.length ? "observations_found" : "no_verified_news_signal",
    observations: observations.slice(0, 20),
    coverage,
    searchedWindowDays: maxAgeDays,
    note: "Les articles sont des pistes documentaires non confirmées. Aucune absence, composition ou tactique n'est déclarée certaine et ces signaux ne changent pas seuls les probabilités."
  };
}
module.exports = { buildMatchNewsEvidence, normalizeText, containsTeam };
