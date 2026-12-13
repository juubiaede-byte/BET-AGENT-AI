"use strict";

/*
 * Open-matchday historical match-statistics evidence.
 * This module never fabricates missing values and never converts averages
 * into betting probabilities. It only exposes auditable samples and means.
 */

const LEAGUE_FOLDERS = {
  PL: "ENG_1_premier-league",
  PD: "ESP_1_la-liga",
  BL1: "GER_1_bundesliga",
  SA: "ITA_1_serie-a",
  FL1: "FRA_1_ligue-1",
  PPL: "POR_1_primeira-liga",
  DED: "NED_1_eredivisie",
  ELC: "ENG_2_championship",
  SC0: "SCO_1_premiership",
  BSA: "BRA_1_serie-a",
  MLS: "USA_1_mls",
  CL: "UEFA_1_champions-league",
  EL: "UEFA_1_europa-league",
  ECL: "UEFA_1_conference-league"
};

const STAT_FIELDS = {
  shots: ["home_shots", "away_shots"],
  shotsOnTarget: ["home_target", "away_target"],
  fouls: ["home_fouls", "away_fouls"],
  corners: ["home_corners", "away_corners"],
  yellowCards: ["home_yellow", "away_yellow"],
  redCards: ["home_red", "away_red"]
};

const ALIASES = [
  ["brighton and hove albion", "brighton"],
  ["manchester city", "man city"],
  ["manchester united", "man utd"],
  ["nottingham forest", "nott m forest", "nott forest"],
  ["tottenham hotspur", "spurs"],
  ["newcastle united", "newcastle"],
  ["wolverhampton wanderers", "wolves"],
  ["west ham united", "west ham"],
  ["bayern munchen", "bayern munich"],
  ["paris saint germain", "psg"],
  ["atletico madrid", "atletico"],
  ["athletic club", "athletic bilbao"],
  ["internazionale", "inter milan", "inter"],
  ["olympique marseille", "marseille"],
  ["olympique lyonnais", "lyon"],
  ["az alkmaar", "az"],
  ["psv eindhoven", "psv"],
  ["sporting clube de portugal", "sporting cp", "sporting"],
  ["fc porto", "porto"],
  ["tsg 1899 hoffenheim", "hoffenheim"],
  ["stade rennais fc 1901", "stade rennais", "rennes"],
  ["rc deportivo la coruna", "deportivo la coruna"],
  ["1 fsv mainz 05", "mainz"],
  ["internazionale milano", "inter"],
  ["cd nacional", "nacional"],
  ["fc famalicao", "famalicao"],
  ["moreirense fc", "moreirense"],
  ["lille osc", "lille"],
  ["fc lorient", "lorient"],
  ["as monaco", "monaco"]
];

function normalizeTeam(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(fc|cf|afc|sc|ac|club|football|the)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const ALIAS_LOOKUP = new Map();
for (const group of ALIASES) {
  const keys = group.map(normalizeTeam);
  for (const key of keys) ALIAS_LOOKUP.set(key, keys);
}

function teamMatches(a, b) {
  const left = normalizeTeam(a);
  const right = normalizeTeam(b);
  if (!left || !right) return false;
  if (left === right) return true;
  const leftAliases = ALIAS_LOOKUP.get(left) || [left];
  const rightAliases = ALIAS_LOOKUP.get(right) || [right];
  return leftAliases.some(key => rightAliases.includes(key));
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const input = String(text || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (char === '"') {
      if (quoted && input[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      row.push(field);
      field = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && input[i + 1] === "\n") i++;
      row.push(field);
      if (row.some(value => value !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field !== "" || row.length) {
    row.push(field);
    if (row.some(value => value !== "")) rows.push(row);
  }
  if (!rows.length) return [];
  const headers = rows.shift().map(value => value.trim());
  return rows.map(values => {
    const record = {};
    headers.forEach((header, index) => { record[header] = values[index] ?? ""; });
    return record;
  });
}

function numberOrNull(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function seasonCode(dateValue) {
  const date = new Date(dateValue);
  if (!Number.isFinite(date.getTime())) return null;
  const year = date.getUTCFullYear();
  const start = date.getUTCMonth() >= 6 ? year : year - 1;
  return String(start).slice(-2) + String(start + 1).slice(-2);
}

function getTeamRows(rows, teamName, side, cutoffDate, statColumns) {
  const selected = rows.filter(row => {
    if (!row.date || row.date >= cutoffDate) return false;
    const column = side === "home" ? "home" : "away";
    if (!teamMatches(teamName, row[column])) return false;
    const statColumn = side === "home" ? statColumns[0] : statColumns[1];
    return numberOrNull(row[statColumn]) !== null;
  });
  return selected.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

function summarizeSide(rows, teamName, side, cutoffDate, columns) {
  const venueRows = getTeamRows(rows, teamName, side, cutoffDate, columns);
  const allRows = rows.filter(row => {
    if (!row.date || row.date >= cutoffDate) return false;
    const isHome = teamMatches(teamName, row.home);
    const isAway = teamMatches(teamName, row.away);
    if (!isHome && !isAway) return false;
    return numberOrNull(row[isHome ? columns[0] : columns[1]]) !== null;
  }).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const useVenue = venueRows.length >= 5;
  const chosen = (useVenue ? venueRows : allRows).slice(0, 10);
  const values = chosen.map(row => {
    const isHome = teamMatches(teamName, row.home);
    return {
      date: row.date,
      value: numberOrNull(row[isHome ? columns[0] : columns[1]])
    };
  }).filter(item => item.value !== null);
  const average = values.length
    ? Number((values.reduce((sum, item) => sum + item.value, 0) / values.length).toFixed(2))
    : null;
  return {
    average,
    sample: values.length,
    latestDate: values[0]?.date || null,
    venueSpecific: useVenue
  };
}

function buildMatchStatisticsEvidence({ fixture, csvText, minimumSample = 5 } = {}) {
  const competitionCode = String(fixture?.competition?.code || "").toUpperCase();
  const folder = LEAGUE_FOLDERS[competitionCode];
  const kickoff = new Date(fixture?.utcDate || "");
  const cutoffDate = Number.isFinite(kickoff.getTime())
    ? kickoff.toISOString().slice(0, 10)
    : null;
  if (!folder) {
    return {
      status: "unsupported_competition",
      source: "open-matchday",
      competitionCode: competitionCode || null,
      reason: "Aucun fichier de statistiques déclaré pour cette compétition."
    };
  }
  if (!cutoffDate || !csvText) {
    return {
      status: "unavailable",
      source: "open-matchday",
      competitionCode,
      folder,
      reason: !cutoffDate ? "Date du match invalide." : "Fichier CSV indisponible."
    };
  }

  const rows = parseCsv(csvText);
  const homeName = fixture?.homeTeam?.name || "";
  const awayName = fixture?.awayTeam?.name || "";
  if (!rows.length) {
    return { status: "unavailable", source: "open-matchday", competitionCode, folder, reason: "Aucune ligne historique." };
  }

  const metrics = {};
  let ready = 0;
  for (const [metric, columns] of Object.entries(STAT_FIELDS)) {
    const home = summarizeSide(rows, homeName, "home", cutoffDate, columns);
    const away = summarizeSide(rows, awayName, "away", cutoffDate, columns);
    const adequate = home.sample >= minimumSample && away.sample >= minimumSample;
    if (adequate) ready++;
    metrics[metric] = {
      status: adequate ? "available" : (home.sample || away.sample ? "partial" : "unavailable"),
      homeAverage: home.average,
      awayAverage: away.average,
      expectedTotal: adequate && home.average !== null && away.average !== null
        ? Number((home.average + away.average).toFixed(2))
        : null,
      homeSample: home.sample,
      awaySample: away.sample,
      homeVenueSpecific: home.venueSpecific,
      awayVenueSpecific: away.venueSpecific,
      homeLatestDate: home.latestDate,
      awayLatestDate: away.latestDate,
      minimumSample
    };
  }
  const availableMetrics = Object.values(metrics).filter(item => item.status === "available").length;
  return {
    status: availableMetrics === Object.keys(STAT_FIELDS).length
      ? "available"
      : availableMetrics > 0 ? "partial" : "insufficient_history",
    source: "open-matchday",
    sourceUrl: "https://github.com/oladeeayo/open-matchday",
    sourceUpdatedDaily: true,
    sourceCoverageNote: "Les statistiques ne sont pas disponibles pour tous les matchs ou toutes les compétitions.",
    competitionCode,
    folder,
    season: seasonCode(fixture.utcDate),
    cutoffDate,
    homeTeam: homeName,
    awayTeam: awayName,
    historicalRows: rows.length,
    minimumSample,
    availableMetrics,
    metrics,
    probabilityUsage: "Aucune probabilité de pari n'est déduite de ces moyennes dans cette étape."
  };
}

module.exports = {
  LEAGUE_FOLDERS,
  STAT_FIELDS,
  parseCsv,
  normalizeTeam,
  teamMatches,
  seasonCode,
  buildMatchStatisticsEvidence
};
