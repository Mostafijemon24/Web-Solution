import { IncidentStatus } from "@prisma/client";
import { prisma } from "../db";
import { daysUntil } from "../health/score";
import type { ReportMetric, ReportPayload } from "./email-html";

export type { ReportMetric, ReportPayload } from "./email-html";
export { reportEmailHtml } from "./email-html";

function countTone(n: number, alert: "warn" | "crit"): "ok" | "warn" | "crit" {
  return n > 0 ? alert : "ok";
}

function psiTone(score: number): "ok" | "warn" | "crit" {
  if (score < 50) return "crit";
  if (score < 90) return "warn";
  return "ok";
}

function toneFromStatus(status: string): "ok" | "warn" | "crit" | "gray" {
  if (status === "CRITICAL") return "crit";
  if (status === "ATTENTION" || status === "IMPORTANT") return "warn";
  if (status === "HEALTHY") return "ok";
  return "gray";
}

export async function buildReportPayload(organizationId: string, reportType: string): Promise<ReportPayload> {
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { name: true } });
  const sites = await prisma.website.findMany({
    where: { organizationId },
    include: {
      certificate: true,
      domain: true,
      hosting: true,
      problems: { where: { open: true } },
      connection: true,
      smtp: true,
      performance: true,
      backups: { orderBy: { takenAt: "desc" }, take: 1 },
    },
  });
  const incidents = await prisma.incident.findMany({
    where: { organizationId, status: { in: [IncidentStatus.DETECTED, IncidentStatus.INVESTIGATING, IncidentStatus.ACKNOWLEDGED] } },
  });
  const recovered = await prisma.incident.count({
    where: { organizationId, recoveredAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
  });
  const connected = sites.filter((s) => s.connection?.handshakeAt || s.connection?.lastHeartbeatAt);
  const portfolio = {
    total: connected.length,
    healthy: connected.filter((s) => s.status === "HEALTHY").length,
    attention: connected.filter((s) => s.status === "ATTENTION" || s.status === "IMPORTANT").length,
    critical: connected.filter((s) => s.status === "CRITICAL").length,
    notmon: connected.filter((s) => s.status === "NOT_MONITORED" || s.status === "PAUSED").length,
    score: connected.some((s) => s.healthScore != null)
      ? Math.round(connected.reduce((n, s) => n + (s.healthScore || 0), 0) / Math.max(1, connected.filter((s) => s.healthScore != null).length))
      : null,
  };
  const domainSoon = sites.filter((s) => {
    const d = daysUntil(s.domain?.expiresAt);
    return d != null && d <= 29;
  }).length;
  const hostingSoon = sites.filter((s) => {
    const d = daysUntil(s.hosting?.expiresAt);
    return d != null && d <= 29;
  }).length;
  const sslSoon = sites.filter((s) => {
    const d = daysUntil(s.certificate?.expiresAt);
    return d != null && d <= 29;
  }).length;
  const psi = sites.filter((s) => s.performance?.source === "pagespeed" && s.performance.psiPerformance != null);
  const backupOk = sites.filter((s) => s.backups[0]).length;
  const smtpOk = sites.filter((s) => s.smtp?.smtpConnectOk === true).length;
  const down = connected.filter((s) => s.problems.some((p) => p.category === "Availability") || s.status === "CRITICAL").length;

  const allMetrics: ReportMetric[] = [
    { label: "Healthy", value: portfolio.healthy, tone: "ok", href: "/websites?filter=healthy" },
    { label: "Attention", value: portfolio.attention, tone: countTone(portfolio.attention, "warn"), href: "/websites?filter=attention" },
    { label: "Critical", value: portfolio.critical, tone: countTone(portfolio.critical, "crit"), href: "/websites?filter=critical" },
    { label: "Websites down", value: down, tone: countTone(down, "crit"), href: "/websites?filter=critical" },
    { label: "Recovered (24h)", value: recovered, tone: recovered ? "ok" : "gray", href: "/incidents" },
    { label: "New administrators", value: incidents.filter((i) => i.category === "NewAdmin" || i.category === "RoleEscalation").length, tone: countTone(incidents.filter((i) => i.category === "NewAdmin" || i.category === "RoleEscalation").length, "crit"), href: "/security?tab=users" },
    { label: "New users", value: incidents.filter((i) => i.category === "NewUser").length, tone: countTone(incidents.filter((i) => i.category === "NewUser").length, "warn"), href: "/security?tab=users" },
    { label: "Suspicious logins", value: incidents.filter((i) => i.category === "SuspiciousLogin" || i.category === "Login").length, tone: countTone(incidents.filter((i) => i.category === "SuspiciousLogin" || i.category === "Login").length, "warn"), href: "/security?tab=login" },
    { label: "Brute-force", value: incidents.filter((i) => i.category === "BruteForce").length, tone: countTone(incidents.filter((i) => i.category === "BruteForce").length, "crit"), href: "/security?tab=login" },
    { label: "File changes", value: incidents.filter((i) => i.category === "FileIntegrity").length, tone: countTone(incidents.filter((i) => i.category === "FileIntegrity").length, "warn"), href: "/security?tab=files" },
    { label: "Malware findings", value: incidents.filter((i) => i.category === "Malware").length, tone: countTone(incidents.filter((i) => i.category === "Malware").length, "crit"), href: "/security?tab=malware" },
    { label: "Domains expiring", value: domainSoon, tone: countTone(domainSoon, "warn"), href: "/renewals" },
    { label: "Hosting expiring", value: hostingSoon, tone: countTone(hostingSoon, "warn"), href: "/renewals" },
    { label: "SSL expiring", value: sslSoon, tone: countTone(sslSoon, "warn"), href: "/renewals" },
    {
      label: "PageSpeed",
      value: psi.length ? Math.round(psi.reduce((n, s) => n + (s.performance?.psiPerformance || 0), 0) / psi.length) : "Not configured",
      tone: psi.length ? psiTone(Math.round(psi.reduce((n, s) => n + (s.performance?.psiPerformance || 0), 0) / psi.length)) : "gray",
      href: "/centers",
    },
    {
      label: "Backups",
      value: backupOk ? `${backupOk} with a record` : "No data",
      tone: backupOk ? "ok" : "gray",
      href: "/centers",
    },
    {
      label: "SMTP",
      value: smtpOk ? `${smtpOk} connected` : "Not configured",
      tone: smtpOk ? "ok" : "gray",
      href: "/centers",
    },
  ];

  const issues = connected
    .filter((s) => s.status !== "HEALTHY")
    .map((s) => ({
      text: `${s.name} — ${s.status === "CRITICAL" ? "Critical" : s.status === "NOT_MONITORED" || s.status === "PAUSED" ? "Not Monitored" : "Attention"}`,
      tone: toneFromStatus(s.status),
    }));

  const type = reportType === "security" || reportType === "expiration" || reportType === "full" ? reportType : "health";
  const metrics =
    type === "security"
      ? allMetrics.filter((m) =>
          ["New administrators", "New users", "Suspicious logins", "Brute-force", "File changes", "Malware findings"].includes(m.label),
        )
      : type === "expiration"
        ? allMetrics.filter((m) => ["Domains expiring", "Hosting expiring", "SSL expiring"].includes(m.label))
        : type === "health"
          ? allMetrics.filter((m) => ["Healthy", "Attention", "Critical", "Websites down", "Recovered (24h)"].includes(m.label))
          : allMetrics;

  return {
    orgName: org?.name || "Workspace",
    generatedAt: new Date().toISOString(),
    type,
    portfolio,
    metrics,
    issues: type === "expiration" || type === "security" ? issues.filter((_, i) => i < 12) : issues.slice(0, 12),
  };
}
