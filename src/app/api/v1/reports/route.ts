import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withTenant } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { loadDashboard, timeAgo } from "@/lib/queries";
import { pagespeedConfigured } from "@/lib/monitoring/pagespeed";
import { emailConfigured } from "@/lib/env";
import ExcelJS from "exceljs";

type ReportBlock = {
  name: string;
  summary: string;
  source: string;
  lastChecked: string;
  coverage: string;
  limitations: string;
  metrics: { value: string | number; label: string; k: string }[];
  issues: { text: string; tag: string; k: string }[];
};

export async function GET(req: NextRequest) {
  const format = new URL(req.url).searchParams.get("format");
  if (format) return POST(req);
  return withTenant(async (tenant) => {
    assertCan(tenant, "reports", "view");
    const type = new URL(req.url).searchParams.get("type") || "health";
    const dash = await loadDashboard(tenant);
    const sites = await prisma.website.findMany({
      where: { organizationId: tenant.organization.id },
      include: { certificate: true, domain: true, smtp: true, seo: true, performance: true, connection: true, malwareScans: { take: 1, orderBy: { createdAt: "desc" } }, fileChanges: { where: { review: "PENDING" } }, loginEvents: { take: 1, orderBy: { createdAt: "desc" } } },
    });
    const latestCheck = sites.reduce((a, s) => (s.lastCheckedAt && (!a || s.lastCheckedAt > a) ? s.lastCheckedAt : a), null as Date | null);
    const health: ReportBlock = {
      name: "Website Health Report",
      summary: "Availability, SSL, DNS and open problems from the external monitor — not a substitute for PageSpeed or malware scans.",
      source: "External Monitor + open incidents",
      lastChecked: latestCheck ? timeAgo(latestCheck) : "Never",
      coverage: `${sites.length} websites`,
      limitations: "Internal WordPress data is included only when the agent is connected.",
      metrics: [
        { value: dash.portScore, label: "Avg Score", k: "ok" },
        { value: dash.counts.healthy, label: "Healthy", k: "ok" },
        { value: dash.counts.attention, label: "Attention", k: "warn" },
        { value: dash.counts.critical, label: "Critical", k: "crit" },
      ],
      issues: dash.sites.filter((s) => s.hasProblem).map((s) => ({ text: `${s.name} — ${s.message}`, tag: s.statusLabel, k: s.k })),
    };
    const ssl: ReportBlock = {
      name: "SSL Report",
      summary: "TLS certificates inspected from the public hostname.",
      source: "TLS handshake",
      lastChecked: sites.find((s) => s.certificate?.lastCheckedAt)?.certificate?.lastCheckedAt ? timeAgo(sites.find((s) => s.certificate?.lastCheckedAt)!.certificate!.lastCheckedAt!) : "Never",
      coverage: `${sites.filter((s) => s.certificate?.lastCheckedAt).length} of ${sites.length} scanned`,
      limitations: "Does not include private or intranet-only hosts.",
      metrics: [
        { value: sites.filter((s) => s.certificate?.valid).length, label: "Valid", k: "ok" },
        { value: sites.filter((s) => s.certificate && !s.certificate.valid).length, label: "Invalid", k: "crit" },
      ],
      issues: sites.filter((s) => s.certificate && (!s.certificate.valid || s.certificate.mismatch)).map((s) => ({ text: `${s.name} — certificate problem`, tag: "SSL", k: "crit" })),
    };
    const security: ReportBlock = {
      name: "Security Report",
      summary: "Agent-reported users, logins, file changes and malware scans.",
      source: "WordPress Agent",
      lastChecked: sites.find((s) => s.connection?.lastHeartbeatAt)?.connection?.lastHeartbeatAt ? timeAgo(sites.find((s) => s.connection?.lastHeartbeatAt)!.connection!.lastHeartbeatAt!) : "Never",
      coverage: `${sites.filter((s) => s.connection?.lastHeartbeatAt).length} agents connected`,
      limitations: "Sites without the agent have no internal security telemetry.",
      metrics: [
        { value: sites.filter((s) => s.connection?.lastHeartbeatAt).length, label: "Agents", k: "ok" },
        { value: sites.reduce((n, s) => n + s.fileChanges.length, 0), label: "File reviews", k: "warn" },
      ],
      issues: sites.filter((s) => !s.connection?.lastHeartbeatAt).map((s) => ({ text: `${s.name} — agent not connected`, tag: "Requires Agent", k: "gray" })),
    };
    const speed: ReportBlock = {
      name: "Performance Report",
      summary: pagespeedConfigured() ? "Lighthouse categories from Google PageSpeed Insights where a scan has completed." : "HTTP server response time only. PageSpeed Insights is not configured.",
      source: pagespeedConfigured() ? "Google PageSpeed Insights" : "HTTP probe (server response time)",
      lastChecked: sites.find((s) => s.performance?.psiCapturedAt || s.performance?.lastCheckedAt)?.performance?.psiCapturedAt
        ? timeAgo(sites.find((s) => s.performance?.psiCapturedAt)!.performance!.psiCapturedAt!)
        : sites.find((s) => s.performance?.lastCheckedAt)?.performance?.lastCheckedAt
          ? timeAgo(sites.find((s) => s.performance?.lastCheckedAt)!.performance!.lastCheckedAt!)
          : "Never",
      coverage: pagespeedConfigured() ? `${sites.filter((s) => s.performance?.source === "pagespeed" && s.performance?.psiPerformance != null).length} PSI scans` : `${sites.filter((s) => s.performance?.ttfbMs != null).length} HTTP timings`,
      limitations: pagespeedConfigured() ? "PSI is scheduled, not per-heartbeat." : "This is not Core Web Vitals until a PageSpeed API key is set.",
      metrics: sites[0]?.performance?.source === "pagespeed" && sites[0]?.performance?.psiPerformance != null
        ? [{ value: sites[0].performance.psiPerformance, label: "PSI", k: "ok" }]
        : [{ value: sites[0]?.performance?.ttfbMs ?? "—", label: "HTTP ms", k: "ok" }],
      issues: [],
    };
    const malware: ReportBlock = {
      name: "Malware Report",
      summary: "Heuristic scans reported by the WordPress agent. Not a third-party antivirus certification.",
      source: "Agent signature/heuristic scan",
      lastChecked: sites.find((s) => s.malwareScans[0]?.completedAt)?.malwareScans[0]?.completedAt ? timeAgo(sites.find((s) => s.malwareScans[0]?.completedAt)!.malwareScans[0]!.completedAt!) : "Never",
      coverage: `${sites.filter((s) => s.malwareScans[0]).length} sites scanned`,
      limitations: "Signature and heuristic analysis only — not enterprise antivirus. No scan means Not configured. Completed scans say No threats detected in last scan, never malware-free.",
      metrics: [{ value: sites.filter((s) => s.malwareScans[0]).length, label: "Scanned", k: "ok" }],
      issues: sites.filter((s) => !s.malwareScans[0]).map((s) => ({ text: `${s.name} — scanner not configured`, tag: "Not configured", k: "gray" })),
    };
    const domain: ReportBlock = {
      name: "Renewals Report",
      summary: "Domain dates from Hostinger API when the registrar is Hostinger, otherwise RDAP. Hosting dates from Hostinger subscriptions when the website is mapped to Hostinger hosting.",
      source: "Hostinger API (HOSTINGER_API) or RDAP. Hosting never uses a domain expiration.",
      lastChecked: latestCheck ? timeAgo(latestCheck) : "Never",
      coverage: `${sites.filter((s) => s.domain?.expiresAt).length} domains with a date`,
      limitations: "RDAP looks up the registrable domain (not an arbitrary subdomain). Missing dates are unverified, not healthy.",
      metrics: [{ value: sites.filter((s) => s.domain?.expiresAt).length, label: "Dated", k: "ok" }],
      issues: sites.filter((s) => s.domain?.lastError && !s.domain.expiresAt).map((s) => ({ text: `${s.name} — ${s.domain?.lastError}`, tag: "Unverified", k: "warn" })),
    };
    const seo: ReportBlock = {
      name: "SEO Report",
      summary: "Homepage HTML signals (noindex, canonical) from the external fetch.",
      source: "External HTML",
      lastChecked: sites.find((s) => s.lastCheckedAt)?.lastCheckedAt ? timeAgo(sites.find((s) => s.lastCheckedAt)!.lastCheckedAt!) : "Never",
      coverage: `${sites.filter((s) => s).length} homepages`,
      limitations: "Not Google Search Console data unless that integration is connected.",
      metrics: [{ value: sites.filter((s) => s.seo?.noindex).length, label: "noindex", k: "warn" }],
      issues: [],
    };
    const reports: Record<string, ReportBlock> = { health, ssl, security, speed, malware, domain, seo };
    return { data: reports[type] || health, types: Object.keys(reports), emailConfigured: emailConfigured() };
  });
}

export async function POST(req: NextRequest) {
  return withTenant(async (tenant) => {
    assertCan(tenant, "reports", "generate");
    const { searchParams } = new URL(req.url);
    const format = searchParams.get("format") || "csv";
    const dash = await loadDashboard(tenant);
    if (format === "csv") {
      const header = "Website,Status,Score,Message\n";
      const rows = dash.sites.map((s) => `${s.name},${s.statusLabel},${s.scoreText},"${s.message.replace(/"/g, '""')}"`).join("\n");
      return new Response(header + rows, {
        headers: { "Content-Type": "text/csv", "Content-Disposition": 'attachment; filename="web-solution-report.csv"' },
      });
    }
    if (format === "xlsx") {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Health");
      ws.addRow(["Website", "Status", "Score", "Message"]);
      dash.sites.forEach((s) => ws.addRow([s.name, s.statusLabel, s.scoreText, s.message]));
      const buf = await wb.xlsx.writeBuffer();
      return new Response(buf, {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": 'attachment; filename="web-solution-report.xlsx"',
        },
      });
    }
    const lines = [`Web Solution Health Report`, `Generated ${new Date().toISOString()}`, `Source: live monitoring records`, "", ...dash.sites.map((s) => `${s.name} — ${s.statusLabel} — ${s.scoreText}`)].join("\n");
    return new Response(lines, {
      headers: { "Content-Type": "text/plain", "Content-Disposition": 'attachment; filename="web-solution-report.txt"' },
    });
  });
}
