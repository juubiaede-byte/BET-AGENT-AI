"use strict";

const { chooseOddsAwareDecision, MIN_PRIMARY_ODDS } = require("./odds-selection-engine");

/*
 * BET AGENT AI — catalogue central des marchés calculables.
 * Les marchés non couverts par des données fiables sont déclarés indisponibles.
 * Les probabilités proviennent d'une distribution de scores Poisson indépendante.
 * Sans cotes bookmaker, aucune value bet / espérance de gain n'est revendiquée.
 */

function round(value, digits = 4) {
  const scale = Math.pow(10, digits);
  return Math.round(value * scale) / scale;
}

function poissonDistribution(lambda, maxGoals = 24) {
  const values = Array(maxGoals + 1).fill(0);
  values[0] = Math.exp(-lambda);
  for (let goals = 1; goals <= maxGoals; goals++) {
    values[goals] = values[goals - 1] * lambda / goals;
  }
  const mass = values.reduce((sum, value) => sum + value, 0);
  if (!(mass > 0) || !Number.isFinite(mass)) {
    throw new Error("Distribution de buts invalide.");
  }
  return values.map(value => value / mass);
}

function buildDecisionModel({ expectedGoals, dataQuality = {}, bookmakerOdds = null, requireBookmakerOdds = false } = {}) {
  const homeLambda = Number(expectedGoals && expectedGoals.home);
  const awayLambda = Number(expectedGoals && expectedGoals.away);
  if (!Number.isFinite(homeLambda) || !Number.isFinite(awayLambda) ||
      homeLambda < 0.05 || awayLambda < 0.05 || homeLambda > 6 || awayLambda > 6) {
    return {
      status: "insufficient_data",
      probabilities: null,
      candidates: [],
      unavailableMarkets: [],
      decision: {
        status: "no_reliable_pick",
        reason: "Buts attendus invalides ou indisponibles.",
        recommendation: null,
        confidence: "non évaluée"
      }
    };
  }

  const home = poissonDistribution(homeLambda);
  const away = poissonDistribution(awayLambda);
  const matrix = [];
  let homeWin = 0, draw = 0, awayWin = 0, bttsYes = 0;
  let homeCleanSheetWin = 0, awayCleanSheetWin = 0, exactlyOneTeamScores = 0;
  const totalGoals = Array(2 * home.length - 1).fill(0);

  for (let h = 0; h < home.length; h++) {
    for (let a = 0; a < away.length; a++) {
      const probability = home[h] * away[a];
      matrix.push({ home: h, away: a, probability });
      if (h > a) homeWin += probability;
      else if (h === a) draw += probability;
      else awayWin += probability;
      if (h > 0 && a > 0) bttsYes += probability;
      if (h > a && a === 0) homeCleanSheetWin += probability;
      if (a > h && h === 0) awayCleanSheetWin += probability;
      if ((h > 0) !== (a > 0)) exactlyOneTeamScores += probability;
      totalGoals[h + a] += probability;
    }
  }

  const pct = value => round(value * 100, 1);
  const cumulativeOver = (distribution, line) =>
    distribution.reduce((sum, value, goals) => sum + (goals > line ? value : 0), 0);
  const cumulativeUnder = (distribution, line) =>
    distribution.reduce((sum, value, goals) => sum + (goals < line ? value : 0), 0);
  const totalOver = line =>
    totalGoals.reduce((sum, value, goals) => sum + (goals > line ? value : 0), 0);
  const totalUnder = line =>
    totalGoals.reduce((sum, value, goals) => sum + (goals < line ? value : 0), 0);

  const probabilities = {
    homeWin: pct(homeWin),
    draw: pct(draw),
    awayWin: pct(awayWin),
    doubleChance1X: pct(homeWin + draw),
    doubleChanceX2: pct(draw + awayWin),
    doubleChance12: pct(homeWin + awayWin),
    dnbHome: pct(homeWin / Math.max(1e-12, homeWin + awayWin)),
    dnbAway: pct(awayWin / Math.max(1e-12, homeWin + awayWin)),
    over05: pct(totalOver(0.5)),
    under05: pct(totalUnder(0.5)),
    over15: pct(totalOver(1.5)),
    under15: pct(totalUnder(1.5)),
    over25: pct(totalOver(2.5)),
    under25: pct(totalUnder(2.5)),
    over35: pct(totalOver(3.5)),
    under35: pct(totalUnder(3.5)),
    over45: pct(totalOver(4.5)),
    under45: pct(totalUnder(4.5)),
    over55: pct(totalOver(5.5)),
    under55: pct(totalUnder(5.5)),
    homeOver05: pct(cumulativeOver(home, 0.5)),
    homeUnder05: pct(cumulativeUnder(home, 0.5)),
    homeOver15: pct(cumulativeOver(home, 1.5)),
    homeUnder15: pct(cumulativeUnder(home, 1.5)),
    homeOver25: pct(cumulativeOver(home, 2.5)),
    homeUnder25: pct(cumulativeUnder(home, 2.5)),
    homeOver35: pct(cumulativeOver(home, 3.5)),
    homeUnder35: pct(cumulativeUnder(home, 3.5)),
    homeOver45: pct(cumulativeOver(home, 4.5)),
    homeUnder45: pct(cumulativeUnder(home, 4.5)),
    awayOver05: pct(cumulativeOver(away, 0.5)),
    awayUnder05: pct(cumulativeUnder(away, 0.5)),
    awayOver15: pct(cumulativeOver(away, 1.5)),
    awayUnder15: pct(cumulativeUnder(away, 1.5)),
    awayOver25: pct(cumulativeOver(away, 2.5)),
    awayUnder25: pct(cumulativeUnder(away, 2.5)),
    awayOver35: pct(cumulativeOver(away, 3.5)),
    awayUnder35: pct(cumulativeUnder(away, 3.5)),
    awayOver45: pct(cumulativeOver(away, 4.5)),
    awayUnder45: pct(cumulativeUnder(away, 4.5)),
    bttsYes: pct(bttsYes),
    bttsNo: pct(1 - bttsYes),
    exactlyOneTeamScores: pct(exactlyOneTeamScores),
    neitherTeamScores: pct(totalGoals[0] || 0),
    homeWinToNil: pct(homeCleanSheetWin),
    awayWinToNil: pct(awayCleanSheetWin)
  };

  const candidates = [];
  function add(market, selection, probability, options = {}) {
    const p = Number(probability);
    if (!Number.isFinite(p)) return;
    const candidate = {
      market,
      selection,
      line: options.line == null ? null : options.line,
      primaryEligible: options.primaryEligible !== false,
      probability: pct(p / 100),
      label: options.label || (market + " — " + selection),
      source: "poisson_score_distribution",
      odds: null,
      valueAssessment: bookmakerOdds ? "odds_not_matched_to_market" : "not_evaluated_no_bookmaker_odds"
    };
    candidates.push(candidate);
  }

  // Résultat et double chance.
  add("1X2", "1", probabilities.homeWin, { label: "Victoire domicile" });
  add("1X2", "X", probabilities.draw, { label: "Match nul" });
  add("1X2", "2", probabilities.awayWin, { label: "Victoire extérieur" });
  add("DOUBLE_CHANCE", "1X", probabilities.doubleChance1X, { label: "Domicile ou nul" });
  add("DOUBLE_CHANCE", "X2", probabilities.doubleChanceX2, { label: "Nul ou extérieur" });
  add("DOUBLE_CHANCE", "12", probabilities.doubleChance12, { label: "Une des deux équipes gagne" });
  add("DNB", "HOME", probabilities.dnbHome, { label: "Domicile — remboursé si nul" });
  add("DNB", "AWAY", probabilities.dnbAway, { label: "Extérieur — remboursé si nul" });

  // Total du match : 1,5 but est la ligne minimale autorisée pour la sélection principale.
  for (const line of [0.5, 1.5, 2.5, 3.5, 4.5, 5.5]) {
    const suffix = String(line).replace(".", "");
    add("TOTAL_GOALS", "OVER_" + line, probabilities["over" + suffix], {
      line, primaryEligible: line !== 0.5, label: "Match : plus de " + line + " but(s)"
    });
    add("TOTAL_GOALS", "UNDER_" + line, probabilities["under" + suffix], {
      line, primaryEligible: line !== 0.5, label: "Match : moins de " + line + " but(s)"
    });
  }

  // Total de buts de chaque équipe : overs ET unders, calculés séparément.
  for (const side of ["home", "away"]) {
    const teamLabel = side === "home" ? "Équipe domicile" : "Équipe extérieure";
    for (const line of [0.5, 1.5, 2.5, 3.5, 4.5]) {
      const suffix = String(line).replace(".", "");
      const market = side === "home" ? "TEAM_GOALS_HOME" : "TEAM_GOALS_AWAY";
      add(market, "OVER_" + line, probabilities[side + "Over" + suffix], {
        line, primaryEligible: line !== 0.5, label: teamLabel + " : plus de " + line + " but(s)"
      });
      add(market, "UNDER_" + line, probabilities[side + "Under" + suffix], {
        line, primaryEligible: line !== 0.5, label: teamLabel + " : moins de " + line + " but(s)"
      });
    }
    add(side === "home" ? "TEAM_GOALS_HOME" : "TEAM_GOALS_AWAY", "NO_GOAL",
      probabilities[side + "Under05"], { line: 0.5, primaryEligible: false, label: teamLabel + " ne marque pas" });
    add(side === "home" ? "TEAM_GOALS_HOME" : "TEAM_GOALS_AWAY", "WIN_TO_NIL",
      side === "home" ? probabilities.homeWinToNil : probabilities.awayWinToNil,
      { label: teamLabel + " gagne sans encaisser" });
  }

  add("BTTS", "YES", probabilities.bttsYes, { label: "Les deux équipes marquent : oui" });
  add("BTTS", "NO", probabilities.bttsNo, { label: "Les deux équipes marquent : non" });
  add("SCORING_PATTERN", "EXACTLY_ONE_TEAM", probabilities.exactlyOneTeamScores, {
    label: "Une seule équipe marque"
  });
  add("SCORING_PATTERN", "NEITHER_TEAM", probabilities.neitherTeamScores, {
    label: "Aucune équipe ne marque"
  });

  // Répartition des buts du match, utile pour l'analyse mais pas automatiquement sélectionnable.
  for (const goals of [0, 1, 2, 3, 4, 5]) {
    add("EXACT_TOTAL_GOALS", String(goals), pct(totalGoals[goals] || 0), {
      label: "Exactement " + goals + " but(s)"
    });
  }
  add("EXACT_TOTAL_GOALS", "6_PLUS", pct(totalGoals.slice(6).reduce((a, b) => a + b, 0)), {
    label: "6 buts ou plus"
  });
  for (const [low, high] of [[2, 3], [2, 4], [3, 5]]) {
    const p = totalGoals.reduce((sum, value, goals) => sum + (goals >= low && goals <= high ? value : 0), 0);
    add("GOAL_BAND", low + "_" + high, pct(p), { label: "Entre " + low + " et " + high + " buts" });
  }

  // Handicaps européens à trois issues, calculés depuis la matrice des scores.
  for (const handicap of [-2, -1, 1, 2]) {
    let home = 0, level = 0, away = 0;
    for (const score of matrix) {
      const adjusted = score.home + handicap - score.away;
      if (adjusted > 0) home += score.probability;
      else if (adjusted === 0) level += score.probability;
      else away += score.probability;
    }
    add("EUROPEAN_HANDICAP_HOME_" + (handicap > 0 ? "+" : "") + handicap, "HOME", pct(home), {
      label: "Handicap européen domicile " + (handicap > 0 ? "+" : "") + handicap
    });
    add("EUROPEAN_HANDICAP_HOME_" + (handicap > 0 ? "+" : "") + handicap, "DRAW", pct(level), {
      label: "Handicap européen domicile " + (handicap > 0 ? "+" : "") + handicap + " : nul"
    });
    add("EUROPEAN_HANDICAP_HOME_" + (handicap > 0 ? "+" : "") + handicap, "AWAY", pct(away), {
      label: "Handicap européen domicile " + (handicap > 0 ? "+" : "") + handicap + " : extérieur"
    });
  }

  // Handicaps asiatiques : les lignes entières sont conditionnelles au remboursement en cas d'égalité.
  for (const handicap of [-2, -1.5, -1, -0.5, 0.5, 1, 1.5, 2]) {
    let homeWinWithHandicap = 0, awayWinWithHandicap = 0, push = 0;
    for (const score of matrix) {
      const adjusted = score.home + handicap - score.away;
      if (adjusted > 0) homeWinWithHandicap += score.probability;
      else if (adjusted === 0) push += score.probability;
      else awayWinWithHandicap += score.probability;
    }
    const market = "ASIAN_HANDICAP_HOME_" + (handicap > 0 ? "+" : "") + handicap;
    const decisive = Math.max(1e-12, homeWinWithHandicap + awayWinWithHandicap);
    add(market, "HOME", pct(homeWinWithHandicap / decisive), {
      line: handicap, label: "Handicap asiatique domicile " + (handicap > 0 ? "+" : "") + handicap
    });
    add(market, "AWAY", pct(awayWinWithHandicap / decisive), {
      line: handicap, label: "Handicap asiatique extérieur contre " + handicap
    });
    if (push > 0) {
      add(market, "PUSH", pct(push), {
        line: handicap, label: "Handicap asiatique : remboursement possible"
      });
    }
  }

  const unavailableMarkets = [
    { market: "HALF_TIME_RESULT", reason: "DONNEES_DE_MI_TEMPS_REQUISES", note: "Historique séparé première mi-temps requis." },
    { market: "SECOND_HALF_RESULT", reason: "DONNEES_DE_MI_TEMPS_REQUISES", note: "Historique séparé deuxième mi-temps requis." },
    { market: "HALF_TIME_GOALS", reason: "DONNEES_DE_MI_TEMPS_REQUISES", note: "Buts par période requis ; aucune répartition artificielle." },
    { market: "SECOND_HALF_GOALS", reason: "DONNEES_DE_MI_TEMPS_REQUISES", note: "Buts par période requis ; aucune répartition artificielle." },
    { market: "FIRST_HALF_BTTS", reason: "DONNEES_DE_MI_TEMPS_REQUISES", note: "Buts des deux équipes en première période requis." },
    { market: "TEAM_SCORES_BOTH_HALVES_HOME", reason: "DONNEES_DE_MI_TEMPS_REQUISES", note: "Buts de l'équipe domicile par période requis." },
    { market: "TEAM_SCORES_BOTH_HALVES_AWAY", reason: "DONNEES_DE_MI_TEMPS_REQUISES", note: "Buts de l'équipe extérieure par période requis." },
    { market: "HALF_TIME_FULL_TIME", reason: "DONNEES_DE_MI_TEMPS_REQUISES", note: "Scores à la mi-temps et finaux requis." },
    { market: "MOST_GOALS_HALF", reason: "DONNEES_DE_MI_TEMPS_REQUISES", note: "Buts séparés par période requis." },
    { market: "FIRST_LAST_GOAL", reason: "DONNEES_BUTS_EN_DIRECT_REQUISES", note: "Chronologie des buts requise." },
    { market: "CORNERS_TOTAL", reason: "STATISTIQUES_CORNERS_REQUISES", note: "Historique corners total requis." },
    { market: "CORNERS_HOME", reason: "STATISTIQUES_CORNERS_REQUISES", note: "Historique corners domicile requis." },
    { market: "CORNERS_AWAY", reason: "STATISTIQUES_CORNERS_REQUISES", note: "Historique corners extérieur requis." },
    { market: "CORNERS_FIRST_HALF", reason: "STATISTIQUES_CORNERS_REQUISES", note: "Historique corners première période requis." },
    { market: "CORNERS_MOST", reason: "STATISTIQUES_CORNERS_REQUISES", note: "Historique comparatif des corners par équipe requis." },
    { market: "CORNERS_HANDICAP", reason: "STATISTIQUES_CORNERS_REQUISES", note: "Historique corners par équipe requis." },
    { market: "YELLOW_CARDS", reason: "STATISTIQUES_CARTONS_REQUISES", note: "Historique cartons jaunes requis." },
    { market: "RED_CARDS", reason: "STATISTIQUES_CARTONS_REQUISES", note: "Historique cartons rouges requis." },
    { market: "CARDS_HOME", reason: "STATISTIQUES_CARTONS_REQUISES", note: "Historique cartons de l'équipe domicile requis." },
    { market: "CARDS_AWAY", reason: "STATISTIQUES_CARTONS_REQUISES", note: "Historique cartons de l'équipe extérieure requis." },
    { market: "FIRST_HALF_CARDS", reason: "STATISTIQUES_CARTONS_REQUISES", note: "Historique cartons par période requis." },
    { market: "PLAYER_CARD", reason: "DONNEES_JOUEURS_REQUISES", note: "Compositions et historique individuel requis." },
    { market: "FOULS_TOTAL", reason: "STATISTIQUES_FAUTES_REQUISES", note: "Historique fautes requis." },
    { market: "FOULS_HOME", reason: "STATISTIQUES_FAUTES_REQUISES", note: "Historique fautes domicile requis." },
    { market: "FOULS_AWAY", reason: "STATISTIQUES_FAUTES_REQUISES", note: "Historique fautes extérieur requis." },
    { market: "OFFSIDES_TOTAL", reason: "STATISTIQUES_HORS_JEU_REQUISES", note: "Historique hors-jeu requis." },
    { market: "OFFSIDES_HOME", reason: "STATISTIQUES_HORS_JEU_REQUISES", note: "Historique hors-jeu domicile requis." },
    { market: "OFFSIDES_AWAY", reason: "STATISTIQUES_HORS_JEU_REQUISES", note: "Historique hors-jeu extérieur requis." },
    { market: "SHOTS_TOTAL", reason: "STATISTIQUES_TIRS_REQUISES", note: "Historique tirs requis." },
    { market: "SHOTS_HOME", reason: "STATISTIQUES_TIRS_REQUISES", note: "Historique tirs domicile requis." },
    { market: "SHOTS_AWAY", reason: "STATISTIQUES_TIRS_REQUISES", note: "Historique tirs extérieur requis." },
    { market: "SHOTS_ON_TARGET", reason: "STATISTIQUES_TIRS_CADRES_REQUISES", note: "Historique tirs cadrés requis." },
    { market: "PENALTY", reason: "EVENEMENTS_PENALTY_REQUIS", note: "Historique des penalties requis." },
    { market: "HEADER_GOAL", reason: "DETAIL_BUTS_REQUIS", note: "Origine des buts de la tête requise." },
    { market: "SET_PIECE_GOAL", reason: "DETAIL_BUTS_REQUIS", note: "Origine des buts sur coups de pied arrêtés requise." }
  ];

  candidates.sort((a, b) => b.probability - a.probability);
  const homeMatches = Number(dataQuality.homeMatches || 0);
  const awayMatches = Number(dataQuality.awayMatches || 0);
  const sampleAdequate = homeMatches >= 5 && awayMatches >= 5;
  const minimumProbability = requireBookmakerOdds ? 0 : 65;
  const maximumProbability = requireBookmakerOdds ? 100 : 90;
  const eligibleCandidates = candidates.filter(candidate =>
    candidate.probability >= minimumProbability &&
    candidate.probability <= maximumProbability &&
    candidate.primaryEligible !== false
  );
  const oddsAware = chooseOddsAwareDecision(candidates, {
    odds: Array.isArray(bookmakerOdds) ? bookmakerOdds : [],
    minimumProbability
  });
  const oddsAvailable = Array.isArray(bookmakerOdds) && bookmakerOdds.length > 0;
  const best = requireBookmakerOdds
    ? oddsAware.recommendation
    : (eligibleCandidates[0] || null);
  const oddsStatus = requireBookmakerOdds
    ? (oddsAvailable ? (oddsAware.oddsCoverage.matched > 0 ? "matched_and_compared" : "quotes_unmatched") : "not_provided")
    : (bookmakerOdds ? "odds_provided_but_not_matched" : "not_provided");
  const eligible = sampleAdequate && Boolean(best);
  const oddsEligible = requireBookmakerOdds
    ? (oddsAvailable && sampleAdequate && Boolean(best))
    : eligible;
  const recommendation = oddsEligible ? {
    market: best.market,
    selection: best.selection,
    line: best.line,
    probability: best.probability,
    label: best.label,
    primaryEligible: best.primaryEligible,
    odds: best.odds,
    bookmaker: best.bookmaker,
    observedAt: best.observedAt,
    oddsSource: best.source,
    impliedProbability: best.impliedProbability,
    edgePercentagePoints: best.edgePercentagePoints,
    expectedReturnPercent: best.expectedReturnPercent,
    valueAssessment: best.valueAssessment
  } : null;

  const limitations = [
    "Probabilités dérivées d'un modèle Poisson indépendant ; elles ne sont pas des cotes bookmaker ni une garantie.",
    "Les cotes bookmaker ne sont pas intégrées ou rapprochées de chaque marché : la value bet n'est donc pas évaluée.",
    "Les marchés fortement corrélés ne constituent pas des preuves indépendantes.",
    "Les marchés de mi-temps, corners, cartons, tirs, fautes et hors-jeu restent indisponibles sans historiques adaptés."
  ];
  if (!sampleAdequate) limitations.push("Échantillon inférieur à cinq matchs par équipe.");
  const venueConfirmed = dataQuality.homeVenueConfirmed === true && dataQuality.awayVenueConfirmed === true;
  if (!venueConfirmed) limitations.push("Séparation domicile/extérieur incomplète ou non confirmée.");

  return {
    status: "calculated",
    probabilities,
    candidates: requireBookmakerOdds ? oddsAware.candidates.filter(candidate => Number(candidate.odds) >= MIN_PRIMARY_ODDS) : candidates,
    unavailableMarkets,
    decision: {
      status: oddsEligible ? "recommended" : "no_reliable_pick",
      recommendation,
      strongestScenario: oddsEligible && best ? {
        market: best.market, selection: best.selection, line: best.line,
        probability: best.probability, odds: best.odds, label: best.label
      } : null,
      minimumProbability,
      maximumProbability,
      sample: { homeMatches, awayMatches, adequate: sampleAdequate },
      confidence: oddsEligible && venueConfirmed ? "limitée à modérée" : "faible",
      selectionMethod: requireBookmakerOdds ? "Les marchés sont calculés indépendamment des cotes ; seules les propositions justifiées avec une cote réelle d’au moins 1,20 sont affichées. La sélection principale exige un avantage estimé positif et un échantillon suffisant." : "Marchés comparés par probabilité estimée, avec seuil de confiance, échantillon minimal et exclusion des lignes 0,5 ; aucune value bet sans cote bookmaker correspondante.",
      oddsStatus,
      oddsCoverage: requireBookmakerOdds ? oddsAware.oddsCoverage : (oddsAvailable ? oddsAware.oddsCoverage : { received: 0, matched: 0, collectedFrom: 1.25, primaryMinimum: 1.40 }),
      limitations: requireBookmakerOdds && oddsAware.oddsCoverage.matched > 0
        ? limitations.filter(item => !item.includes("ne sont pas intégrées"))
        : limitations,
      rule: requireBookmakerOdds ? "Analyse indépendante des cotes ; afficher uniquement les marchés justifiés disposant d’une cote réelle >= 1,20. Une seule sélection principale au maximum, uniquement si l’avantage estimé est positif et les données suffisantes." : "Une seule sélection principale au maximum. Les marchés 0,5 ne sont jamais sélectionnés. Si aucune sélection entre 65 et 90% ne satisfait les preuves minimales, aucune sélection validée."
    }
  };
}

module.exports = { buildDecisionModel, poissonDistribution };
