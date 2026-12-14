import { httpServerHandler } from "cloudflare:node";
import server from "./server.js";
import laboratoryIntelligence from "./laboratory-intelligence.js";
import couponPerformance from "./coupon-performance.js";

export default httpServerHandler({ port: 3000 });

// 00:10 en Algérie = 23:10 UTC. Le laboratoire conserve son cycle de 2 heures.
export async function scheduled(controller, env, ctx) {
  const tasks = [];
  if (controller.cron === "0 */2 * * *") {
    tasks.push((async () => {
      await laboratoryIntelligence.runScheduledLaboratory();
      const sync = await couponPerformance.syncCouponPicks();
      console.log("BET AGENT AI coupon performance sync:", JSON.stringify(sync));
    })().catch((error) => {
      console.error("BET AGENT AI laboratory/performance cycle:", error && error.message ? error.message : error);
    }));
  }
  if (controller.cron === "10 23 * * *") {
    tasks.push(server.runDailyFootballOperations().catch((error) => {
      console.error("BET AGENT AI daily football sync:", error && error.message ? error.message : error);
    }));
  }
  ctx.waitUntil(Promise.allSettled(tasks));
}
