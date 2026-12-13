import { httpServerHandler } from "cloudflare:node";
import "./server.js";
import webCollectors from "./web-prediction-collectors.js";

export default httpServerHandler({ port: 3000 });

// Cloudflare Cron Trigger: collecte des pages publiques autorisées, sans clé tierce.
export async function scheduled(controller, env, ctx) {
  ctx.waitUntil(
    webCollectors.collectWebPredictions().catch((error) => {
      console.error("BET AGENT AI web collection:", error && error.message ? error.message : error);
    })
  );
}
