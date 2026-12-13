"use strict";
const crypto = require("crypto");

module.exports = function registerIntelligenceAgent(app) {
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  const TTL_MS = 6 * 60 * 60 * 1000;
  const COOLDOWN_MS = 15 * 60 * 1000;
  const MAX_EVENTS = 5;
  let lastRunAt = 0;
  let running = false;

  const fail = (message, status = 400) => Object.assign(new Error(message), { status });
  const clean = value => String(value || "").replace(/\s+/g, " ").trim();
  const hash = value => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");

  async function db(path, options = {}) {
    if (!base || !key) throw fail("Supabase non configuré : l'agent ne peut pas conserver ses observations.", 503);
    const response = await fetch(base + "/rest/v1/" + path, {
      ...options,
      headers: {
        apikey: key,
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
        ...(options.headers || {})
      }
    });
    const body = await response.text();
    if (!response.ok) {
      console.error("Intelligence agent DB", response.status, body.slice(0, 300));
      throw fail("Erreur de stockage des observations de veille.", 502);
    }
    return body ? JSON.parse(body) : [];
  }

  function decode(value = "") {
    return String(value)
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&amp;/g, "&");
  }

  function tag(block, name) {
    const match = block.match(new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + name + ">", "i"));
    return match ? decode(match[1].replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim() : "";
  }

  function parseRss(xml) {
    const blocks = xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) || [];
    return blocks.map(block => {
      const title = tag(block, "title");
      const link = tag(block, "link");
      const published = tag(block, "pubDate");
      const source = tag(block, "source") || "Source non précisée";
      const description = tag(block, "description").slice(0, 600);
      const timestamp = Date.parse(published);
      const text = (title + " " + description).toLowerCase();
      const signals = [];
      if (/prediction|pronostic|tipster|tips|betting|par(i|y)|cote|odds/.test(text)) signals.push("pronostic_ou_cote_mentionne");
      if (/vote|poll|sondage|consensus|community/.test(text)) signals.push("vote_ou_consensus_mentionne");
      if (/injur|bless|absen|suspend|line.?up|composition/.test(text)) signals.push("effectif_ou_absence_mentionne");
      return {
        title,
        googleNewsUrl: link,
        source,
        publishedAt: Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null,
        description,
        signals,
        evidenceOnly: true
      };
    }).filter(item => item.title && item.googleNewsUrl && /^https:\/\/news\.google\.com\//i.test(item.googleNewsUrl));
  }

  async function search(query) {
    const params = new URLSearchParams({ q: query, hl: "fr", gl: "FR", ceid: "FR:fr" });
    const response = await fetch("https://news.google.com/rss/search?" + params.toString(), {
      headers: {
        "User-Agent": "BET-AGENT-AI/4.6 (+public RSS research)",
        Accept: "application/rss+xml, application/xml, text/xml"
      },
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error("Google Actualités HTTP " + response.status);
    const xml = await response.text();
    if (!xml.includes("<rss")) throw new Error("Flux RSS non reconnu.");
    return parseRss(xml).slice(0, 8);
  }


  async function ensureAgentSource() {
    const name = "Google Actualités RSS";
    const rows = await db("intelligence_sources?name=eq." + encodeURIComponent(name) + "&select=id&limit=1");
    const source = {
      name,
      source_type: "public_news_feed",
      homepage_url: "https://news.google.com/",
      access_mode: "public_rss",
      status: "active",
      notes: "Flux RSS public utilisé par l'agent de veille. Les résultats sont des références éditoriales à vérifier, pas des pronostics validés."
    };
    if (rows.length) {
      await db("intelligence_sources?id=eq." + encodeURIComponent(rows[0].id), {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(source)
      });
      return rows[0].id;
    }
    const created = await db("intelligence_sources", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(source)
    });
    return created[0] && created[0].id || null;
  }

  app.get("/api/intelligence/agent/status", (req, res) => {
    res.json({
      agent: "BET AGENT AI — veille externe",
      status: running ? "running" : "ready",
      mode: "Google Actualités RSS public uniquement",
      storage: base && key ? "Supabase configuré" : "Supabase manquant",
      cooldownMinutes: COOLDOWN_MS / 60000,
      maxEventsPerRun: MAX_EVENTS,
      lastRunAt: lastRunAt ? new Date(lastRunAt).toISOString() : null,
      capabilities: [
        "Recherche publique de pronostics et cotes mentionnés",
        "Détection indicative des mentions de votes et consensus",
        "Repérage des actualités d'effectif",
        "Déduplication et conservation des observations pendant six heures"
      ],
      limitations: [
        "Un article ou un extrait n'est pas un pronostic vérifié.",
        "Les votes ne sont affichés que s'ils sont explicitement présents dans une source accessible.",
        "Aucun scraping de sites qui l'interdisent, aucun contournement de connexion ou de paywall.",
        "Les observations ne sont pas injectées automatiquement comme prédictions validées."
      ]
    });
  });

  app.get("/api/intelligence/agent/recent", async (req, res) => {
    try {
      const rows = await db("api_cache?provider=eq.INTELLIGENCE_AGENT&select=cache_key,data,created_at,expires_at&order=created_at.desc&limit=20");
      const now = Date.now();
      const observations = rows.filter(row => !row.expires_at || new Date(row.expires_at).getTime() > now).map(row => row.data);
      res.json({ observations, count: observations.length });
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message, observations: [] });
    }
  });

  app.post("/api/intelligence/agent/run", async (req, res) => {
    try {
      if (running) throw fail("Une collecte est déjà en cours.", 409);
      if (Date.now() - lastRunAt < COOLDOWN_MS) {
        const remaining = Math.ceil((COOLDOWN_MS - (Date.now() - lastRunAt)) / 60000);
        throw fail("Protection anti-abus : nouvelle collecte possible dans environ " + remaining + " minute(s).", 429);
      }
      if (!base || !key) throw fail("Supabase non configuré : ajoute les secrets côté Cloudflare.", 503);
      const events = Array.isArray(req.body && req.body.events) ? req.body.events.slice(0, MAX_EVENTS) : [];
      if (!events.length) throw fail("Aucun match transmis à l'agent.", 400);

      const normalized = events.map(event => {
        const home = clean(event.home).slice(0, 100);
        const away = clean(event.away).slice(0, 100);
        if (!home || !away || home.toLowerCase() === away.toLowerCase()) throw fail("Un match transmis contient des équipes invalides.", 400);
        return {
          home,
          away,
          competition: clean(event.competition).slice(0, 120) || null,
          kickoff: event.kickoff && !Number.isNaN(Date.parse(event.kickoff)) ? new Date(event.kickoff).toISOString() : null
        };
      });

      const agentSourceId = await ensureAgentSource();
      running = true;
      lastRunAt = Date.now();
      const startedAt = new Date().toISOString();
      const results = [];
      try {
        for (const event of normalized) {
          const queries = [
            { category: "Pronostics, cotes et analyses publiques", query: '"' + event.home + '" "' + event.away + '" football prediction OR pronostic OR odds OR cotes' },
            { category: "Votes, consensus et actualités d'effectif", query: '"' + event.home + '" "' + event.away + '" football vote OR poll OR consensus OR injury OR blessure' }
          ];
          const collected = [];
          const errors = [];
          for (const item of queries) {
            try {
              collected.push(...await search(item.query));
            } catch (error) {
              errors.push({ category: item.category, message: error.message });
            }
          }
          const seen = new Set();
          const articles = collected.filter(article => {
            if (seen.has(article.googleNewsUrl)) return false;
            seen.add(article.googleNewsUrl);
            return true;
          }).sort((a, b) => new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0));

          const observation = {
            id: hash({ event, startedAt }),
            sourceId: agentSourceId,
            sourceName: "Google Actualités RSS",
            event,
            collectedAt: startedAt,
            searchEngine: "Google Actualités RSS",
            searches: queries.map(item => ({ category: item.category, query: item.query })),
            articlesFound: articles.length,
            articles,
            errors,
            verdict: "VEILLE — éléments à vérifier, pas des pronostics validés.",
            confidence: "non calculée"
          };
          await db("api_cache?on_conflict=cache_key", {
            method: "POST",
            headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
            body: JSON.stringify({
              cache_key: "INTELLIGENCE_AGENT:" + observation.id,
              provider: "INTELLIGENCE_AGENT",
              data: observation,
              created_at: startedAt,
              expires_at: new Date(Date.now() + TTL_MS).toISOString()
            })
          });
          results.push(observation);
        }
      } finally {
        running = false;
      }

      res.json({
        status: "completed",
        eventsProcessed: results.length,
        articlesFound: results.reduce((sum, item) => sum + item.articlesFound, 0),
        observations: results,
        retentionHours: TTL_MS / 3600000,
        note: "Les sources originales doivent être ouvertes et vérifiées avant toute utilisation comme pronostic."
      });
    } catch (error) {
      running = false;
      res.status(error.status || 500).json({ error: error.message });
    }
  });
};
