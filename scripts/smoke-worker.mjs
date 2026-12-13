import { spawn } from "node:child_process";

const child = spawn("npx", ["wrangler", "dev", "--local", "--ip", "127.0.0.1", "--port", "8787"], {
  detached: true,
  stdio: ["ignore", "pipe", "pipe"]
});

let logs = "";
for (const stream of [child.stdout, child.stderr]) {
  stream.on("data", chunk => {
    logs = (logs + chunk.toString()).slice(-12000);
  });
}
child.on("error", error => {
  logs += "\n" + error.message;
});

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error("Wrangler s’est arrêté avant de répondre :\n" + logs);
    }

    try {
      const response = await fetch("http://127.0.0.1:8787/", {
        signal: AbortSignal.timeout(1000)
      });
      if (response.ok) {
        const body = await response.text();
        if (!body.includes('"app":"BET AGENT AI"')) {
          throw new Error("Réponse inattendue du Worker : " + body);
        }
        console.log("Worker Express opérationnel :", body);
        const checks = [
          { path: "/api/live", expectedStatus: 503, label: "LIVE route/configuration guard" },
          { path: "/api/intelligence/overview", expectedStatus: 503, label: "Intelligence route/configuration guard" },
          { path: "/api/intelligence/agent/status", expectedStatus: 200, label: "Autonomous intelligence agent status" }
        ];
        for (const check of checks) {
          const route = await fetch("http://127.0.0.1:8787" + check.path, {
            signal: AbortSignal.timeout(3000)
          });
          if (route.status !== check.expectedStatus) {
            throw new Error(check.label + ": HTTP " + route.status + ", attendu " + check.expectedStatus);
          }
          const payload = await route.json();
          if (!payload || typeof payload !== "object" || (check.expectedStatus === 503 && !payload.error) || (check.expectedStatus === 200 && !payload.agent)) {
            throw new Error(check.label + ": réponse d'erreur structurée absente");
          }
          console.log("Route vérifiée :", check.path, route.status);
        }
        return;
      }
    } catch (error) {
      if (error.message.startsWith("Réponse inattendue")) throw error;
    }

    await sleep(500);
  }

  throw new Error("Le Worker n’a pas répondu en 20 secondes :\n" + logs);
}

try {
  await main();
} finally {
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    child.kill("SIGTERM");
  }
}
