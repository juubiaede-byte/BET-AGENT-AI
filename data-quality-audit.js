"use strict";

/* Read-only integrity audit for existing prediction and analysis records. */
function auditDataQuality(predictions, analyses) {
  const rows = Array.isArray(predictions) ? predictions : [];
  const analysisRows = Array.isArray(analyses) ? analyses : [];
  const keys = new Set();
  let duplicateKeys = 0, missingProbability = 0, invalidProbability = 0;
  let missingFixture = 0, missingKickoff = 0, unknownStatus = 0, settledWithoutScore = 0;
  for (const row of rows) {
    const key = row.prediction_key;
    if (key && keys.has(key)) duplicateKeys++;
    if (key) keys.add(key);
    if (!row.fixture_id) missingFixture++;
    if (!row.match_start || !Number.isFinite(Date.parse(row.match_start))) missingKickoff++;
    if (row.probability === null || row.probability === undefined || row.probability === "") missingProbability++;
    else if (!Number.isFinite(Number(row.probability)) || Number(row.probability) < 0 || Number(row.probability) > 100) invalidProbability++;
    if (!["pending", "won", "lost", "void", "unavailable"].includes(String(row.status))) unknownStatus++;
    if (["won", "lost"].includes(String(row.status)) && !/^\d{1,2}[-:]\d{1,2}$/.test(String(row.actual_selection || ""))) settledWithoutScore++;
  }
  const issues = [];
  if (duplicateKeys) issues.push("Clés de prédiction dupliquées détectées.");
  if (missingProbability) issues.push("Probabilités absentes : ne pas les remplacer par zéro.");
  if (invalidProbability) issues.push("Probabilités hors plage 0–100 ou non numériques.");
  if (missingFixture) issues.push("Identifiants de match absents.");
  if (missingKickoff) issues.push("Dates de match absentes ou invalides.");
  if (unknownStatus) issues.push("Statuts inconnus détectés.");
  if (settledWithoutScore) issues.push("Pronostics réglés sans score final exploitable.");
  return {
    status: issues.length ? "issues_detected" : "no_detected_issues",
    scope: "existing_database_records_only",
    predictions: {
      total: rows.length, uniqueKeys: keys.size, duplicateKeys,
      missingProbability, invalidProbability, missingFixture, missingKickoff,
      unknownStatus, settledWithoutScore
    },
    analyses: { total: analysisRows.length, missingAnalysisPayload: analysisRows.filter(row => !row.analysis || typeof row.analysis !== "object").length },
    issues,
    guardrails: { readOnly: true, noAutomaticRepair: true, noSyntheticData: true }
  };
}
module.exports = { auditDataQuality };
