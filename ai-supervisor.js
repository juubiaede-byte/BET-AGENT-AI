"use strict";

const crypto = require("crypto");

module.exports = function registerAiSupervisor(app) {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_KEY = process.env.SUPABASE_SECRET_KEY;
  const GROQ_API_KEY = process.env.GROQ_API_KEY;
  const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

  const GROQ_MODEL = "openai/gpt-oss-120b";
  const GEMINI_MODEL = "gemini-3.5-flash-lite";
  const REPORT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  const MAX_REPORTS_PER_DAY = 10;
  const MAX_PROMPT_CHARS = 12000;

  function hash(value) {
    return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
  }

  function safeObject(value) {
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  }

  function parseJson(text) {
    const raw = String(text || "").trim()
      .replace(/^\u0060\u0060\u0060(?:json)?\s*/i, "")
      .replace(/\s*\u0060\u0060\u0060$/i, "");
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start < 0 || end <= start) throw new Error("Réponse JSON non reconnue.");
    return JSON.parse(raw.slice(start, end + 1));
  }

  async function db(path, options = {}) {
    if (!SUPABASE_URL || !SUPABASE_KEY) throw new Error("Supabase non configuré.");
    const response = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
      ...options,
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: "Bearer " + SUPABASE_KEY,
        "Content-Type": "application/json",
        ...(options.headers || {})
      }
    });
    const body = await response.text();
    if (!response.ok) throw new Error("Supabase HTTP " + response.status + ".");
    return body ? JSON.parse(body) : [];
  }

  async function requestJson(url, options, timeoutMs = 18000) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...options, signal: controller.signal });
      const body = await response.text();
      let data = {};
      try { data = body ? JSON.parse(body) : {}; } catch (_) {}
      if (!response.ok) {
        const message = data.error?.message || data.error?.status || ("HTTP " + response.status);
        throw new Error(String(message).slice(0, 240));
      }
      return data;
    } finally {
      clearTimeout(timeout);
    }
  }

  function normalizeReview(value) {
    const item = safeObject(value);
    const verdict = ["coherent", "caution", "insufficient"].includes(item.verdict)
      ? item.verdict : "caution";
    const confidence = Number(item.confidence);
    return {
      verdict,
      confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(100, confidence)) : null,
      summary: String(item.summary || "Aucun résumé exploitable fourni.").slice(0, 900),
      issues: Array.isArray(item.issues) ? item.issues.map(x => String(x).slice(0, 300)).slice(0, 8) : [],
      missingData: Array.isArray(item.missingData) ? item.missingData.map(x => String(x).slice(0, 200)).slice(0, 8) : [],
      checks: Array.isArray(item.checks) ? item.checks.map(x => String(x).slice(0, 220)).slice(0, 8) : []
    };
  }

  const systemPrompt =
    "Tu es un auditeur statistique indépendant de BET AGENT AI. " +
    "Tu ne prédis pas le résultat et tu ne recommandes jamais de pari. " +
    "Contrôle uniquement la cohérence des données, des probabilités et des limites méthodologiques fournies. " +
    "N'invente aucune donnée externe. Signale explicitement les données absentes. " +
    "Une estimation Poisson basée sur peu de matchs ne doit pas être présentée comme fiable. " +
    "Les preuves multi-fournisseurs sont des corroborations : vérifie leur correspondance exacte, leur fraîcheur et leurs contradictions. " +
    "Ne mélange pas des probabilités ou cotes de sources différentes comme si elles étaient comparables. " +
    "Ne laisse jamais une source isolée remplacer les données statistiques principales ; signale les conflits et les sources absentes. " +
    "Retourne uniquement un objet JSON avec les clés verdict (coherent|caution|insufficient), confidence (0 à 100), summary, issues (tableau), missingData (tableau), checks (tableau).";

  async function askGroq(payload) {
    if (!GROQ_API_KEY) throw new Error("GROQ_API_KEY non configurée.");
    const data = await requestJson("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + GROQ_API_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        temperature: 0.1,
        max_tokens: 700,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: "Audite ce match et cette analyse. Données uniquement : " + JSON.stringify(payload).slice(0, MAX_PROMPT_CHARS) }
        ]
      })
    });
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error("Réponse Groq vide.");
    return normalizeReview(parseJson(content));
  }

  async function askGemini(payload) {
    if (!GEMINI_API_KEY) throw new Error("GEMINI_API_KEY non configurée.");
    const data = await requestJson(
      "https://generativelanguage.googleapis.com/v1beta/models/" + GEMINI_MODEL + ":generateContent",
      {
        method: "POST",
        headers: {
          "x-goog-api-key": GEMINI_API_KEY,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{
            role: "user",
            parts: [{ text: "Effectue ton propre audit indépendant. Ne copie pas un autre avis. Données : " + JSON.stringify(payload).slice(0, MAX_PROMPT_CHARS) }]
          }],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 700,
            responseMimeType: "application/json"
          }
        })
      }
    );
    const content = data.candidates?.[0]?.content?.parts?.map(x => x.text || "").join("");
    if (!content) throw new Error("Réponse Gemini vide ou bloquée.");
    return normalizeReview(parseJson(content));
  }

  function deterministicAudit(analysis) {
    const probabilities = safeObject(analysis.probabilities);
    const required = ["homeWin", "draw", "awayWin"];
    const values = required.map(key => Number(probabilities[key]));
    const valid = values.every(value => Number.isFinite(value) && value >= 0 && value <= 100);
    const sum = valid ? values.reduce((total, value) => total + value, 0) : null;
    const counts = safeObject(analysis.data);
    const homeMatches = Number(counts.homeTeamHomeMatches || 0);
    const awayMatches = Number(counts.awayTeamAwayMatches || 0);
    const issues = [];
    const missingData = [];

    if (!valid) issues.push("Probabilités 1X2 absentes ou hors intervalle 0–100.");
    if (valid && (sum < 98 || sum > 102)) issues.push("La somme des probabilités 1X2 est incohérente (" + sum.toFixed(1) + "%).");
    if (homeMatches < 3) missingData.push("Historique domicile insuffisant : " + homeMatches + " match(s).");
    if (awayMatches < 3) missingData.push("Historique extérieur insuffisant : " + awayMatches + " match(s).");
    const quality = safeObject(analysis.dataQuality);
    if (!quality.absences || !quality.lineups || !quality.odds) {
      missingData.push("Absences, compositions probables et cotes non intégrées à cette analyse.");
    }
    if (analysis.warning) missingData.push(String(analysis.warning).slice(0, 220));
    const providerFusion = safeObject(analysis.providerHubEvidence);
    const providerConflicts = Array.isArray(providerFusion.conflicts) ? providerFusion.conflicts : [];
    if (providerConflicts.length) {
      missingData.push("Contradictions à vérifier entre fournisseurs : " + providerConflicts.map(item => item.type || "inconnue").join(", ") + ".");
    }
    if (!providerFusion.providerCount) {
      missingData.push("Aucune corroboration de match suffisamment fiable issue du hub multi-fournisseurs.");
    }

    return {
      status: issues.length ? "blocked" : (missingData.length ? "caution" : "checks_passed"),
      oneXtwoSum: sum === null ? null : Number(sum.toFixed(2)),
      homeVenueMatches: homeMatches,
      awayVenueMatches: awayMatches,
      issues,
      missingData
    };
  }

  async function dailyCapacityAvailable() {
    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);
    const rows = await db(
      "api_cache?provider=eq.AI_SUPERVISOR&created_at=gte." +
      encodeURIComponent(start.toISOString()) + "&select=cache_key&limit=" + (MAX_REPORTS_PER_DAY + 1)
    );
    return rows.length < MAX_REPORTS_PER_DAY;
  }

  async function reviewMatch(input) {
    const fixtureId = String(input.fixtureId || "");
    const home = String(input.home || "");
    const away = String(input.away || "");
    const analysis = safeObject(input.analysis);
    if (!fixtureId || !home || !away || !Object.keys(analysis).length) {
      return { status: "skipped", reason: "Données du match incomplètes." };
    }

    const reportKey = "AI_SUPERVISOR:" + hash({ fixtureId, analysis });
    const existing = await db(
      "api_cache?cache_key=eq." + encodeURIComponent(reportKey) + "&select=data&limit=1"
    );
    if (existing.length) return existing[0].data;

    const deterministic = deterministicAudit(analysis);
    let capacity = false;
    try { capacity = await dailyCapacityAvailable(); } catch (_) {}
    const payload = {
      fixtureId,
      match: { home, away, kickoff: input.kickoff || null, competition: input.competition || null },
      analysis: {
        method: analysis.method || null,
        expectedGoals: analysis.expectedGoals || null,
        probabilities: analysis.probabilities || null,
        data: analysis.data || null,
        modelDisagreement: analysis.modelDisagreement || null,
        researchPriority: analysis.researchPriority || null,
        warning: analysis.warning || null,
        dataQuality: analysis.dataQuality || null,
        newsEvidence: {
          status: analysis.newsEvidence?.status || "unavailable",
          observations: (Array.isArray(analysis.newsEvidence?.observations) ? analysis.newsEvidence.observations : []).slice(0, 8).map(item => ({
            category: item.category, teams: item.teams, title: item.title,
            source: item.source, publishedAt: item.publishedAt,
            verification: item.verification, url: item.url
          }))
        },
        externalEvidence: {
          status: analysis.externalEvidence?.status || "unavailable",
          observations: (Array.isArray(analysis.externalEvidence?.observations) ? analysis.externalEvidence.observations : []).slice(0, 8),
          consensus: (Array.isArray(analysis.externalEvidence?.consensus) ? analysis.externalEvidence.consensus : []).slice(0, 6),
          polls: (Array.isArray(analysis.externalEvidence?.polls) ? analysis.externalEvidence.polls : []).slice(0, 5)
        },
        providerHubEvidence: {
          status: analysis.providerHubEvidence?.status || "unavailable",
          collectionDate: analysis.providerHubEvidence?.collectionDate || null,
          collectionCached: Boolean(analysis.providerHubEvidence?.collectionCached),
          providerCount: Number(analysis.providerHubEvidence?.providerCount || 0),
          providers: (Array.isArray(analysis.providerHubEvidence?.providers) ? analysis.providerHubEvidence.providers : []).slice(0, 10),
          providerStatuses: (Array.isArray(analysis.providerHubEvidence?.providerStatuses) ? analysis.providerHubEvidence.providerStatuses : []).slice(0, 12),
          collectionSummary: analysis.providerHubEvidence?.collectionSummary || null,
          kickoffSpreadMinutes: analysis.providerHubEvidence?.kickoffSpreadMinutes || 0,
          conflicts: (Array.isArray(analysis.providerHubEvidence?.conflicts) ? analysis.providerHubEvidence.conflicts : []).slice(0, 5),
          observations: (Array.isArray(analysis.providerHubEvidence?.observations) ? analysis.providerHubEvidence.observations : []).slice(0, 10),
          usagePolicy: analysis.providerHubEvidence?.usagePolicy || null,
          note: analysis.providerHubEvidence?.note || null
        }
      },
      deterministicAudit: deterministic
    };

    let groq = null;
    let gemini = null;
    const errors = [];
    if (capacity) {
      const results = await Promise.allSettled([
        askGroq(payload),
        askGemini(payload)
      ]);
      if (results[0].status === "fulfilled") groq = results[0].value;
      else errors.push({ provider: "Groq", message: String(results[0].reason?.message || "Échec Groq").slice(0, 240) });
      if (results[1].status === "fulfilled") gemini = results[1].value;
      else errors.push({ provider: "Gemini", message: String(results[1].reason?.message || "Échec Gemini").slice(0, 240) });
    } else {
      errors.push({ provider: "AI supervisor", message: "Plafond de sécurité de 10 rapports par jour atteint." });
    }

    const disagreement = Boolean(
      groq && gemini &&
      (groq.verdict !== gemini.verdict ||
       (groq.confidence !== null && gemini.confidence !== null && Math.abs(groq.confidence - gemini.confidence) >= 30))
    );
    const status = deterministic.status === "blocked"
      ? "blocked"
      : (groq && gemini ? (disagreement ? "disagreement" : "reviewed") : (groq || gemini ? "partial" : "unavailable"));

    const report = {
      id: hash({ reportKey, createdAt: new Date().toISOString() }),
      fixtureId,
      match: payload.match,
      createdAt: new Date().toISOString(),
      status,
      deterministic,
      models: {
        groq: groq ? { model: GROQ_MODEL, review: groq } : null,
        gemini: gemini ? { model: GEMINI_MODEL, review: gemini } : null
      },
      disagreement,
      errors,
      conclusion: deterministic.status === "blocked"
        ? "Contrôle technique bloquant : ne pas présenter cette analyse comme exploitable."
        : disagreement
          ? "Désaccord entre les deux IA : contrôle humain ou données complémentaires nécessaires."
          : (!groq && !gemini)
            ? "Contrôle IA indisponible ; seuls les contrôles techniques sont conservés."
            : (deterministic.status === "caution" || groq?.verdict !== "coherent" || gemini?.verdict !== "coherent")
              ? "Analyse à considérer avec prudence : limites ou données manquantes détectées."
              : "Les contrôles n'ont pas relevé de contradiction majeure ; cela ne garantit pas le résultat du match."
    };

    await db("api_cache?on_conflict=cache_key", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        cache_key: reportKey,
        provider: "AI_SUPERVISOR",
        data: report,
        created_at: report.createdAt,
        expires_at: new Date(Date.now() + REPORT_TTL_MS).toISOString()
      })
    });
    return report;
  }

  app.get("/api/supervisor/status", (req, res) => {
    res.json({
      status: "ready",
      groqConfigured: Boolean(GROQ_API_KEY),
      geminiConfigured: Boolean(GEMINI_API_KEY),
      models: { groq: GROQ_MODEL, gemini: GEMINI_MODEL },
      maxReportsPerDay: MAX_REPORTS_PER_DAY,
      retentionDays: REPORT_TTL_MS / 86400000,
      billingMode: "Aucune activation de facturation effectuée par l'application.",
      note: "Les quotas gratuits dépendent du projet fournisseur. Les erreurs et limites sont affichées sans bascule vers une offre payante."
    });
  });

  app.get("/api/supervisor/reports", async (req, res) => {
    try {
      const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
      const rows = await db(
        "api_cache?provider=eq.AI_SUPERVISOR&select=data,created_at&order=created_at.desc&limit=" + limit
      );
      res.json({ reports: rows.map(row => row.data).filter(Boolean), count: rows.length });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  return { reviewMatch };
};
