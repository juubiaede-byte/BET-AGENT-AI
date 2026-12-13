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
