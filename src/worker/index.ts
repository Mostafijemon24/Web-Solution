import { env } from "../lib/env";
import { runAllMonitors, runSlowMonitors, markStaleAgents, runHostingAlerts } from "../lib/monitoring/engine";
import { prisma } from "../lib/db";
import { emailConfigured } from "../lib/env";
import { sendAlertEmail } from "../lib/email/templates";
import cron from "node-cron";
import { runJob } from "../lib/monitoring/jobs";

async function tick() {
  console.info("[worker] monitor tick", new Date().toISOString());
  await markStaleAgents();
  await runAllMonitors({ includeSlow: false });
}

async function slowTick() {
  console.info("[worker] slow tick", new Date().toISOString());
  await runSlowMonitors();
}

async function dailyDigest() {
  if (!emailConfigured()) {
    console.info("[worker] daily digest skipped — email notifications are not configured");
    return;
  }
  const orgs = await prisma.organization.findMany({ select: { id: true, name: true } });
  for (const org of orgs) {
    const sites = await prisma.website.count({ where: { organizationId: org.id } });
    const critical = await prisma.website.count({ where: { organizationId: org.id, status: "CRITICAL" } });
    const members = await prisma.membership.findMany({ where: { organizationId: org.id, status: "ACTIVE" }, include: { user: true } });
    const emails = members.map((m) => m.user.email);
    if (!emails.length) continue;
    await sendAlertEmail({
      to: emails,
      subject: `Daily Website Health Report — ${org.name}`,
      intro: "Here's how your websites are doing today.",
      site: org.name,
      label: "Summary",
      problem: `${sites} sites monitored. ${critical} currently critical.`,
      action: "Open your dashboard to see the details.",
      button: "View full dashboard",
      href: `${env().APP_URL}/dashboard`,
      color: "#0479c2",
    });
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
  cron.schedule("*/30 * * * *", () => {
    slowTick().catch((err) => console.error("[worker] slow tick failed", err));
  });
  cron.schedule("0 */6 * * *", () => {
    runJob("hosting-expiry-check", null, () => runHostingAlerts()).catch((err) => console.error("[worker] hosting", err));
  });
  cron.schedule("0 7 * * *", () => {
    dailyDigest().catch((err) => console.error("[worker] digest failed", err));
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
