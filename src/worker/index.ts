import { env } from "../lib/env";
import { drainSlowJobs, runAllMonitors, runSlowMonitors, markStaleAgents, runHostingAlerts } from "../lib/monitoring/engine";
import { prisma } from "../lib/db";
import { sendAlertEmail } from "../lib/email/templates";
import cron from "node-cron";
import { runExclusiveJob, runJob } from "../lib/monitoring/jobs";
import { beat, runIntegrationSyncs } from "../lib/integrations/sync";
import { runHostingerDomainSync, runHostingerSubscriptionSync } from "../lib/integrations/hostinger-sync";
import { smtpPublicStatus } from "../lib/integrations/smtp";
import { STATUS } from "../lib/integrations/secrets";
import { processDueReportSchedules } from "../lib/reports/runner";
import { REPORT_JOB_KIND } from "../lib/reports/idempotency";

async function tick() {
  console.info("[worker] monitor tick", new Date().toISOString());
  await beat("monitor-fast");
  await markStaleAgents();
  await runAllMonitors({ includeSlow: false });
  await drainSlowJobs(8);
}

async function slowTick() {
  console.info("[worker] slow tick", new Date().toISOString());
  await beat("monitor-slow");
  await runSlowMonitors();
}

async function dailyDigest() {
  const orgs = await prisma.organization.findMany({ select: { id: true, name: true } });
  for (const org of orgs) {
    const hasEnabledReportSchedule = await prisma.reportSchedule.count({
      where: { organizationId: org.id, enabled: true },
    });
    if (hasEnabledReportSchedule) {
      console.info("[worker] daily digest skipped — enabled report schedule owns delivery for", org.name);
      continue;
    }
    try {
    const smtp = await smtpPublicStatus(org.id);
    if (smtp !== STATUS.CONNECTED && smtp !== STATUS.HEALTHY) {
      console.info("[worker] daily digest skipped — SMTP not verified for", org.name);
      continue;
    }
    const sites = await prisma.website.count({ where: { organizationId: org.id } });
    const critical = await prisma.website.count({ where: { organizationId: org.id, status: "CRITICAL" } });
    const members = await prisma.membership.findMany({ where: { organizationId: org.id, status: "ACTIVE" }, include: { user: true } });
    const emails = members.map((m) => m.user.email);
    if (!emails.length) continue;
    await sendAlertEmail({
      to: emails,
      organizationId: org.id,
      type: "daily-summary",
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
    } catch (err) {
      console.error("[worker] daily digest failed for", org.name, err instanceof Error ? err.message : err);
    }
  }
}

async function main() {
  env();
  console.info("[worker] Web Solution monitoring engine started");
  await beat("worker");
  await tick();
  const seconds = env().MONITOR_INTERVAL_SECONDS;
  const expr = seconds >= 60 ? `*/${Math.round(seconds / 60)} * * * *` : "* * * * *";
  cron.schedule(expr, () => {
    tick().catch((err) => console.error("[worker] tick failed", err));
  });
  cron.schedule("*/30 * * * *", () => {
    slowTick().catch((err) => console.error("[worker] slow tick failed", err));
  });
  cron.schedule("15 * * * *", () => {
    runJob("integration-sync", null, () => runIntegrationSyncs()).catch((err) => console.error("[worker] integrations", err));
  });
  cron.schedule("0 */6 * * *", () => {
    runJob("hosting-expiry-check", null, () => runHostingAlerts()).catch((err) => console.error("[worker] hosting", err));
  });
  cron.schedule("15 4 * * *", () => {
    runJob("hostinger-subscription-sync", null, () => runHostingerSubscriptionSync()).catch((err) => console.error("[worker] hostinger-subscription-sync", err));
  });
  cron.schedule("25 4 * * *", () => {
    runJob("hostinger-domain-sync", null, () => runHostingerDomainSync()).catch((err) => console.error("[worker] hostinger-domain-sync", err));
  });
  cron.schedule("20 */6 * * *", () => {
    runJob("hostinger-subscription-sync", null, () => runHostingerSubscriptionSync({ approachingOnly: true })).catch((err) => console.error("[worker] hostinger-subscription-soon", err));
  });
  cron.schedule("35 */6 * * *", () => {
    runJob("hostinger-domain-sync", null, () => runHostingerDomainSync({ approachingOnly: true })).catch((err) => console.error("[worker] hostinger-domain-soon", err));
  });
  cron.schedule("0 7 * * *", () => {
    dailyDigest().catch((err) => console.error("[worker] digest failed", err));
  });
  cron.schedule("*/5 * * * *", () => {
    runExclusiveJob(REPORT_JOB_KIND, null, () => processDueReportSchedules()).catch((err) =>
      console.error("[worker] report-email", err),
    );
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
