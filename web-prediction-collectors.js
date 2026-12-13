"use strict";

const crypto = require("crypto");

const SOURCE_CONFIG = [
  {
    name: "AccuratePredict",
    homepage: "https://accuratepredict.com/",
    accessMode: "authorized_public_pages",
    pages: [
      { url: "https://accuratepredict.com/football-predictions/today", dayOffset: 0 },
      { url: "https://accuratepredict.com/football-predictions/tomorrow", dayOffset: 1 },
      { url: "https://accuratepredict.com/live-football-predictions", dayOffset: 0, pageType: "live" }
    ]
  },
  {
    name: "Prebetone",
    homepage: "https://prebetone.com/",
    accessMode: "authorized_public_pages",
    pages: [
      { url: "https://prebetone.com/predictions", dayOffset: 0, pageType: "upcoming" },
      { url: "https://prebetone.com/track-record", dayOffset: null, pageType: "track-record" }
    ]
  }
];

const MAX_HTML_BYTES = 2500000;
const FETCH_TIMEOUT_MS = 12000;
const PARSER_VERSION = "1.0.0";

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function decodeEntities(value) {
  return String(value || "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#x([0-9a-f]+);/gi, function (_, n) {
      return String.fromCharCode(parseInt(n, 16));
    })
    .replace(/&#(\d+);/g, function (_, n) {
      return String.fromCharCode(Number(n));
    });
}

function textOf(html) {
  return decodeEntities(String(html || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " "))
    .trim();
}

function cellTexts(row) {
  const cells = row.match(/<t[dh]\b[^>]*>[\s\S]*?<\/t[dh]>/gi) || [];
  return cells.map(textOf).filter(Boolean);
}

function getWATDate(offsetDays) {
  const now = new Date();
  const wat = new Date(now.getTime() + 60 * 60 * 1000);
  wat.setUTCDate(wat.getUTCDate() + Number(offsetDays || 0));
  return {
    year: wat.getUTCFullYear(),
    month: wat.getUTCMonth() + 1,
    day: wat.getUTCDate()
  };
}

function eventStartFromWAT(date, time) {
  const m = String(time || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!m || !date) return null;
  const utc = Date.UTC(date.year, date.month - 1, date.day, Number(m[1]) - 1, Number(m[2]));
  return new Date(utc).toISOString();
}

function splitFixture(value) {
  const clean = String(value || "").replace(/\s+/g, " ").trim();
  const vs = clean.match(/^(.+?)\s+vs\.?\s+(.+)$/i);
  if (!vs) return null;
  let home = vs[1].trim();
  let awayAndLeague = vs[2].trim();
  const leagueSplit = awayAndLeague.match(/^(.+?)\s+([A-Z][A-Za-z-]{2,})\s*[·|]\s*(.+)$/);
  let away = leagueSplit ? leagueSplit[1].trim() : awayAndLeague;
  const removeSuffix = function (v) {
    return v.replace(/\s+(?:Analysis|Stats|Upcoming|Live)$/i, "").trim();
  };
  home = removeSuffix(home);
  away = removeSuffix(away);
  if (!home || !away || home.length > 100 || away.length > 100) return null;
  return { home: home, away: away, eventName: home + " vs " + away,
    competition: leagueSplit ? leagueSplit[2] + " · " + leagueSplit[3].trim() : null };
}

function marketFromTip(tip) {
  const v = String(tip || "").trim().toUpperCase();
  if (v === "1" || v === "X" || v === "2" || v === "1X" || v === "X2" || v === "12") {
    return { market: "1X2", selection: v };
  }
  if (v === "GG" || v === "BTTS") return { market: "BTTS", selection: "YES" };
  const over = v.match(/^O(?:VER)?\s*(\d+(?:\.\d+)?)$/);
  if (over) return { market: "TOTAL_GOALS", selection: "OVER_" + over[1], line: Number(over[1]) };
  const under = v.match(/^U(?:NDER)?\s*(\d+(?:\.\d+)?)$/);
  if (under) return { market: "TOTAL_GOALS", selection: "UNDER_" + under[1], line: Number(under[1]) };
  return v ? { market: "SOURCE_TIP", selection: v } : null;
}

function parseAccurateRows(html, page, observedAt) {
  const rows = html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) || [];
  const date = getWATDate(page.dayOffset);
  const records = [];
  for (const row of rows) {
    const cells = cellTexts(row);
    const all = cells.join(" | ");
    const fixtureCell = cells.find(function (x) { return /\bvs\.?\b/i.test(x); });
    const fixture = splitFixture(fixtureCell || all);
    const time = cells.find(function (x) { return /^(?:LIVE|\d{1,2}:\d{2})$/i.test(x.trim()); });
    const isLive = Boolean(time && /^LIVE$/i.test(time.trim()));
    if (!fixture || !time) continue;
    const tipCell = cells.find(function (x) {
      return /^(?:1|X|2|1X|X2|12|GG|BTTS|O(?:VER)?\s*\d+(?:\.\d+)?|U(?:NDER)?\s*\d+(?:\.\d+)?)$/i.test(x.trim());
    });
    const probCell = cells.find(function (x) { return /^\d{1,3}(?:\.\d+)?%$/.test(x.trim()); });
    const oddsCell = cells.find(function (x) { return /^(?:—|-|N\/A|\d+(?:\.\d{1,3})?)$/i.test(x.trim()); });
    const mapped = marketFromTip(tipCell);
    const kickoff = isLive ? null : eventStartFromWAT(date, time);
    if (!mapped || (!kickoff && !isLive)) continue;
    const probability = probCell ? Number(probCell.replace("%", "")) : null;
    const odds = oddsCell && /^\d/.test(oddsCell) ? Number(oddsCell) : null;
    const sourceItemId = sha256([
      fixture.eventName.toLowerCase(), kickoff, mapped.market, mapped.selection
    ].join("|"));
    records.push({
      sourceName: "AccuratePredict",
      sourceItemId: sourceItemId,
      sport: "football",
      eventName: fixture.eventName,
      competition: fixture.competition,
      eventStart: kickoff,
      matchStatus: isLive ? "LIVE" : "SCHEDULED",
      pageType: page.pageType || "daily",
      market: mapped.market,
      selection: mapped.selection,
      line: mapped.line == null ? null : mapped.line,
      odds: Number.isFinite(odds) ? odds : null,
      probability: Number.isFinite(probability) ? probability : null,
      publishedAt: observedAt,
      sourceUrl: page.url,
      extractionConfidence: fixture.competition ? 0.9 : 0.78,
      selectionVisibility: "public",
      parserVersion: PARSER_VERSION
    });
  }
  return records;
}

function candidateBlocks(html) {
  const blocks = [];
  const patterns = [
    /<article\b[^>]*>[\s\S]*?<\/article>/gi,
    /<li\b[^>]*>[\s\S]*?<\/li>/gi,
    /<div\b[^>]*class=["'][^"']*(?:pick|prediction|fixture|card)[^"']*["'][^>]*>[\s\S]*?<\/div>/gi
  ];
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(html)) !== null) {
      if (match[0].length < 80 || match[0].length > 12000) continue;
      blocks.push(match[0]);
    }
  }
  return Array.from(new Set(blocks));
}

function parsePrebetone(html, page, observedAt) {
  const blocks = candidateBlocks(html);
  const records = [];
  const seen = new Set();
  for (const block of blocks) {
    const visible = textOf(block);
    const fixtureMatch = visible.match(/([\p{L}\p{N}.'’&()\- ]{2,90}?)\s+vs\.?\s+([\p{L}\p{N}.'’&()\- ]{2,90}?)(?=\s+(?:Over|Under|\d{1,3}%|@)|$)/iu);
    if (!fixtureMatch) continue;
    const home = fixtureMatch[1].trim();
    const away = fixtureMatch[2].trim();
    if (!home || !away || home.length > 90 || away.length > 90) continue;
    const eventName = home + " vs " + away;
    const marketMatch = visible.match(/\b(Over|Under)\s+(\d+(?:\.\d+)?)\s*(?:goals?)?\b/i);
    const confidenceMatch = visible.match(/(\d{1,3})\s*%\s*confidence/i);
    const oddsMatch = visible.match(/@\s*(\d+(?:\.\d+)?)/);
    const dateMatch = visible.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    const outcomeMatch = visible.match(/\b(won|lost|void|pending)\b/i);
    const key = eventName.toLowerCase() + "|" + (dateMatch ? dateMatch[1] : "") + "|" + (marketMatch ? marketMatch[0] : "");
    if (seen.has(key)) continue;
    seen.add(key);
    const gated = /sign up free to see|join free to see|create a free account/i.test(visible);
    records.push({
      sourceName: "Prebetone",
      sourceItemId: sha256(key),
      sport: "football",
      eventName: eventName,
      eventStart: null,
      market: marketMatch ? marketMatch[1].toUpperCase() + "_GOALS_" + marketMatch[2] : null,
      selection: null,
      odds: oddsMatch ? Number(oddsMatch[1]) : null,
      probability: confidenceMatch ? Number(confidenceMatch[1]) : null,
      publishedAt: observedAt,
      sourceUrl: page.url,
      sourceDate: dateMatch ? dateMatch[1] : null,
      selectionVisibility: gated ? "gated" : "not_exposed",
      pageType: page.pageType || "upcoming",
      outcome: outcomeMatch ? outcomeMatch[1].toLowerCase() : null,
      extractionConfidence: confidenceMatch && oddsMatch ? 0.72 : 0.45,
      note: "Seuls les champs visibles publiquement sont conservés; la sélection masquée n'est pas devinée.",
      parserVersion: PARSER_VERSION
    });
  }
  return records;
}

async function fetchPublicPage(page) {
  const controller = new AbortController();
  const timeout = setTimeout(function () { controller.abort(); }, FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(page.url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "Accept": "text/html,application/xhtml+xml",
        "User-Agent": "BET-AGENT-AI-public-page-monitor/1.0 (authorized public-page reading)"
      }
    });
    if (!response.ok) {
      return { ok: false, status: response.status, error: "HTTP " + response.status };
    }
    const type = response.headers.get("content-type") || "";
    if (!/text\/html|application\/xhtml\+xml/i.test(type)) {
      return { ok: false, status: response.status, error: "Type de contenu non HTML: " + type };
    }
    const declaredLength = Number(response.headers.get("content-length") || 0);
    if (declaredLength > MAX_HTML_BYTES) {
      return { ok: false, status: response.status, error: "Page trop volumineuse; limite de lecture atteinte." };
    }
    const html = await response.text();
    if (html.length > MAX_HTML_BYTES) {
      return { ok: false, status: response.status, error: "Page trop volumineuse; limite de lecture atteinte." };
    }
    return { ok: true, status: response.status, html: html, finalUrl: response.url || page.url };
  } catch (error) {
    return { ok: false, status: 0, error: error.name === "AbortError" ? "Délai de réponse dépassé." : error.message };
  } finally {
    clearTimeout(timeout);
  }
}

function databaseConfig() {
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!base || !key) throw new Error("Supabase non configuré.");
  return { base: base.replace(/\/+$/, ""), key: key };
}

async function db(path, options) {
  const config = databaseConfig();
  const response = await fetch(config.base + "/rest/v1/" + path, Object.assign({}, options || {}, {
    headers: Object.assign({
      "apikey": config.key,
      "Authorization": "Bearer " + config.key,
      "Content-Type": "application/json"
    }, options && options.headers || {})
  }));
  const body = await response.text();
  if (!response.ok) throw new Error("Supabase HTTP " + response.status + ": " + body.slice(0, 250));
  return body ? JSON.parse(body) : [];
}

async function saveSource(source) {
  await db("intelligence_sources?on_conflict=name", {
    method: "POST",
    headers: { "Prefer": "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      name: source.name,
      source_type: "prediction_site",
      homepage_url: source.homepage,
      access_mode: source.accessMode,
      status: "active",
      notes: "Lecture automatisée limitée aux pages publiques dans le cadre de l'autorisation annoncée. Aucune authentification, CAPTCHA ou restriction technique contournée."
    })
  });
  const rows = await db("intelligence_sources?name=eq." + encodeURIComponent(source.name) + "&select=id&limit=1");
  if (!rows.length) throw new Error("Source non enregistrée: " + source.name);
  return rows[0].id;
}

async function persistSnapshot(source, page, fetched, records, observedAt, status) {
  const contentHash = sha256(fetched.html || fetched.error || "");
  const snapshot = {
    source_name: source.name,
    page_url: page.url,
    final_url: fetched.finalUrl || page.url,
    observed_at: observedAt,
    http_status: fetched.status || null,
    content_hash: contentHash,
    extraction_status: status,
    visible_record_count: records.length,
    records: records,
    parser_version: PARSER_VERSION,
    error_message: fetched.error || null
  };
  await db("web_prediction_snapshots?on_conflict=source_name,page_url,content_hash", {
    method: "POST",
    headers: { "Prefer": "resolution=ignore-duplicates,return=minimal" },
    body: JSON.stringify(snapshot)
  });
  return contentHash;
}

async function persistAccuratePredictions(sourceId, records) {
  const eligible = records.filter(function (r) {
    return r.selection && r.eventStart && r.extractionConfidence >= 0.75;
  }).slice(0, 300);
  if (!eligible.length) return 0;
  const rows = eligible.map(function (r) {
    return {
      source_id: sourceId,
      source_name: "AccuratePredict",
      source_item_id: r.sourceItemId,
      sport: "football",
      competition: r.competition,
      event_name: r.eventName,
      event_start: r.eventStart,
      market: r.market,
      selection: r.selection,
      odds: r.odds,
      probability: r.probability,
      analysis: "Extraction publique automatisée; confiance d'extraction " + r.extractionConfidence + "; parser " + PARSER_VERSION,
      published_at: r.publishedAt,
      source_url: r.sourceUrl,
      raw_hash: sha256(JSON.stringify(r)),
      status: "pending"
    };
  });
  const inserted = await db("external_predictions?on_conflict=source_id,source_item_id", {
    method: "POST",
    headers: { "Prefer": "resolution=ignore-duplicates,return=representation" },
    body: JSON.stringify(rows)
  });
  return Array.isArray(inserted) ? inserted.length : 0;
}

async function collectWebPredictions() {
  const observedAt = new Date().toISOString();
  const summary = { startedAt: observedAt, sources: [], pagesFetched: 0, snapshotsSaved: 0, predictionsInserted: 0, errors: [] };
  for (const source of SOURCE_CONFIG) {
    let sourceId = null;
    try {
      sourceId = await saveSource(source);
    } catch (error) {
      summary.errors.push({ source: source.name, error: "Enregistrement de la source: " + error.message });
      summary.sources.push({ source: source.name, status: "database_error", pages: [] });
      continue;
    }
    const sourceResult = { source: source.name, status: "completed", pages: [] };
    for (const page of source.pages) {
      const fetched = await fetchPublicPage(page);
      summary.pagesFetched++;
      if (!fetched.ok) {
        sourceResult.status = "partial";
        try {
          await persistSnapshot(source, page, fetched, [], observedAt, "blocked_or_unavailable");
          summary.snapshotsSaved++;
        } catch (snapshotError) {
          summary.errors.push({ source: source.name, url: page.url, error: "Snapshot d’échec non enregistré: " + snapshotError.message });
        }
        sourceResult.pages.push({ url: page.url, status: "blocked_or_unavailable", httpStatus: fetched.status, error: fetched.error });
        summary.errors.push({ source: source.name, url: page.url, error: fetched.error });
        continue;
      }
      const records = source.name === "AccuratePredict"
        ? parseAccurateRows(fetched.html, page, observedAt)
        : parsePrebetone(fetched.html, page, observedAt);
      const extractionStatus = records.length ? "parsed" : "page_read_no_records";
      try {
        const hash = await persistSnapshot(source, page, fetched, records, observedAt, extractionStatus);
        summary.snapshotsSaved++;
        let inserted = 0;
        if (source.name === "AccuratePredict") {
          inserted = await persistAccuratePredictions(sourceId, records);
          summary.predictionsInserted += inserted;
        }
        sourceResult.pages.push({
          url: page.url,
          status: extractionStatus,
          httpStatus: fetched.status,
          records: records.length,
          predictionsInserted: inserted,
          contentHash: hash
        });
        if (!records.length) sourceResult.status = "partial";
      } catch (error) {
        sourceResult.status = "partial";
        sourceResult.pages.push({ url: page.url, status: "persistence_error", records: records.length, error: error.message });
        summary.errors.push({ source: source.name, url: page.url, error: error.message });
      }
    }
    summary.sources.push(sourceResult);
  }
  summary.completedAt = new Date().toISOString();
  return summary;
}

function registerWebPredictionCollectors(app) {
  const secret = process.env.CRON_SECRET;
  function authorize(req) {
    if (!secret) throw Object.assign(new Error("CRON_SECRET non configuré."), { status: 503 });
    if (req.headers.authorization !== "Bearer " + secret) {
      throw Object.assign(new Error("Accès refusé."), { status: 401 });
    }
  }

  app.get("/api/intelligence/web/status", async function (req, res) {
    try {
      const snapshots = await db("web_prediction_snapshots?select=source_name,page_url,observed_at,http_status,content_hash,extraction_status,visible_record_count,error_message&order=observed_at.desc&limit=30");
      res.json({
        status: "available",
        snapshots: snapshots,
        sources: SOURCE_CONFIG.map(function (s) { return { name: s.name, pages: s.pages.map(function (p) { return p.url; }) }; }),
        note: "Les instantanés sont immuables par empreinte. Les champs masqués ou non confirmés ne sont pas inventés."
      });
    } catch (error) {
      res.status(503).json({ status: "unavailable", error: error.message, note: "Vérifier que la migration web_prediction_snapshots a été appliquée." });
    }
  });

  app.post("/api/intelligence/web/collect", async function (req, res) {
    try {
      authorize(req);
      const result = await collectWebPredictions();
      res.status(result.errors.length ? 207 : 200).json(result);
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message });
    }
  });
}

module.exports = {
  registerWebPredictionCollectors: registerWebPredictionCollectors,
  collectWebPredictions: collectWebPredictions
};
