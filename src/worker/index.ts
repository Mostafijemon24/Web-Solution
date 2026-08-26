import { env } from "../lib/env";
import { runAllMonitors } from "../lib/monitoring/engine";
import { prisma } from "../lib/db";
import cron from "node-cron";

async function tick() {
  console.info("[worker] monitor tick", new Date().toISOString());
  await runAllMonitors();
}

async function dailyDigest() {
  const orgs = await prisma.organization.findMany({ select: { id: true, name: true } });
  for (const org of orgs) {
    const sites = await prisma.website.count({ where: { organizationId: org.id } });
    const critical = await prisma.website.count({ where: { organizationId: org.id, status: "CRITICAL" } });
    console.info("[worker] daily digest", org.name, { sites, critical });
  }
}

async function main() {
  env();
  console.info("[worker] Web Solution monitoring engine started");
  await tick();
  const seconds = env().MONITOR_INTERVAL_SECONDS;
  const expr = seconds >= 60 ? `*/${Math.round(seconds / 60)} * * * *` : "* * * * *";
  cron.schedule(expr, () => {
    tick().catch((err) => console.error("[worker] tick failed", err));
  });
  cron.schedule("0 7 * * *", () => {
    dailyDigest().catch((err) => console.error("[worker] digest failed", err));
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
