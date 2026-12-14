import { httpServerHandler } from "cloudflare:node";
import "./server.js";
import webCollectors from "./web-prediction-collectors.js";
import laboratoryIntelligence from "./laboratory-intelligence.js";
import couponPerformance from "./coupon-performance.js";

export default httpServerHandler({ port: 3000 });

// Collecte horaire des pages publiques autorisées.
export async function scheduled(controller, env, ctx) {
  const tasks = [webCollectors.collectWebPredictions().catch((error) => {
    console.error("BET AGENT AI web collection:", error && error.message ? error.message : error);
  })];
  if (controller.cron === "0 */2 * * *") {
    tasks.push(laboratoryIntelligence.runScheduledLaboratory().catch((error) => {
      console.error("BET AGENT AI laboratory cycle:", error && error.message ? error.message : error);
    }));
  }
  if (controller.cron === "*/15 * * * *") {
    tasks.push(couponPerformance.runScheduledCouponPerformance().catch((error) => {
      console.error("BET AGENT AI coupon performance:", error && error.message ? error.message : error);
    }));
  }
  ctx.waitUntil(Promise.allSettled(tasks));
}
