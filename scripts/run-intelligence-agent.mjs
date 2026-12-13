const API_BASE = (process.env.BET_AGENT_API_URL || "https://bet-agent-ai.juubiaede.workers.dev").replace(/\/+$/, "");

async function request(path, options = {}) {
  const response = await fetch(API_BASE + path, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    signal: AbortSignal.timeout(30000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "HTTP " + response.status + " sur " + path);
  }
  return data;
}

const fixtures = await request("/api/fixtures");
const events = (fixtures.response || [])
  .filter(match => match.status === "SCHEDULED")
  .sort((a, b) => new Date(a.utcDate) - new Date(b.utcDate))
  .slice(0, 5)
  .map(match => ({
    home: match.homeTeam?.name,
    away: match.awayTeam?.name,
    competition: match.competition?.name,
    kickoff: match.utcDate
  }))
  .filter(match => match.home && match.away);

if (!events.length) {
  console.log("Aucun match programmé dans la fenêtre disponible : aucune collecte lancée.");
} else {
  const result = await request("/api/intelligence/agent/run", {
    method: "POST",
    body: JSON.stringify({ events })
  });
  console.log(JSON.stringify({
    status: result.status,
    eventsProcessed: result.eventsProcessed,
    articlesFound: result.articlesFound,
    note: result.note
  }, null, 2));
}
