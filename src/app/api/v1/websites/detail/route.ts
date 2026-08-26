import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withTenant, HttpError } from "@/lib/http";
import { presentWebsite } from "@/lib/queries";
import { band, DEFAULT_WEIGHTS } from "@/lib/health/score";
import { agentDisplay, displayStatus, timeAgo } from "@/lib/monitoring/status";
import { pagespeedConfigured } from "@/lib/monitoring/pagespeed";
import { malwareLabel } from "@/lib/monitoring/malware";
import { smtpPublicStatus } from "@/lib/integrations/smtp";
import { STATUS } from "@/lib/integrations/secrets";

export async function GET(req: NextRequest) {
  return withTenant(async (tenant) => {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) throw new HttpError(400, "Missing id");
    const site = await prisma.website.findFirst({
      where: { id, organizationId: tenant.organization.id },
      include: {
        certificate: true,
        domain: true,
        smtp: true,
        seo: true,
        performance: true,
        hosting: true,
        problems: { where: { open: true } },
        connection: true,
        backups: { orderBy: { takenAt: "desc" }, take: 1 },
        healthScores: { orderBy: { createdAt: "desc" }, take: 1 },
        redirectObs: true,
        malwareScans: { orderBy: { createdAt: "desc" }, take: 1 },
        dnsSnapshots: { orderBy: { createdAt: "desc" }, take: 2 },
      },
    });
    if (!site) throw new HttpError(404, "Website not found");
    const smtpStatus = await smtpPublicStatus(tenant.organization.id);
    const presented = presentWebsite(site);
    const b = band(site.healthScore);
    const cat = (name: string, st: string, human: string, glyph: string, extra?: { lastChecked?: string; source?: string }) => ({
      name,
      st,
      human,
      glyph,
      statusLabel: st === "ok" ? "Healthy" : st === "crit" ? "Problem" : st === "gray" ? "Not configured" : st === "stale" ? "Stale data" : "Needs Attention",
      lastChecked: extra?.lastChecked,
      source: extra?.source,
    });
    const httpDown = site.problems.some((p) => p.category === "Availability" && p.open);
    const ssl = displayStatus({
      configured: true,
      lastChecked: site.certificate?.lastCheckedAt,
      ok: site.certificate ? site.certificate.valid && !site.certificate.mismatch : null,
    });
    const domain = displayStatus({
      configured: true,
      lastChecked: site.domain?.lastCheckedAt,
      ok: site.domain?.expiresAt ? !site.domain.lastError : site.domain?.lastError ? false : null,
    });
    const agent = agentDisplay({ status: site.connection?.agentStatus || "NEVER_CONNECTED", lastHeartbeatAt: site.connection?.lastHeartbeatAt });
    const malwareScan = site.malwareScans[0];
    const malwareUi = malwareLabel(malwareScan?.status || null, Boolean(malwareScan));
    const psi = site.performance?.source === "pagespeed" && site.performance.psiPerformance != null;
    const smtpMx = displayStatus({ configured: true, lastChecked: site.smtp?.lastCheckedAt, ok: site.smtp ? site.smtp.mxHealthy : null });
    const smtpConn = displayStatus({
      configured: site.smtp?.smtpConnectOk != null,
      lastChecked: site.smtp?.lastConnectAt,
      ok: site.smtp?.smtpConnectOk,
    });
    const categories = [
      cat("Website", httpDown ? "crit" : site.lastCheckedAt ? (site.status === "CRITICAL" ? "crit" : "ok") : "gray", httpDown ? "Your website is not responding normally." : site.lastCheckedAt ? "External availability check ran." : "Waiting for the first external check.", "◍", { lastChecked: timeAgo(site.lastCheckedAt), source: "External Monitor" }),
      cat("Security", agent.state === "not_configured" ? "gray" : site.problems.some((p) => ["Security", "FileIntegrity", "Malware", "NewAdmin"].includes(p.category)) ? "crit" : "ok", agent.state === "not_configured" ? "Agent not connected — install the Web Solution Agent for login, users and file integrity." : "Based on agent events.", "⛨", { source: "WordPress Agent" }),
      cat("SSL", ssl.k === "ok" ? "ok" : ssl.k === "gray" ? "gray" : ssl.k === "crit" ? "crit" : "warn", ssl.label + (site.certificate?.lastCheckedAt ? ` · Last checked ${timeAgo(site.certificate.lastCheckedAt)}` : ""), "🔒", { lastChecked: timeAgo(site.certificate?.lastCheckedAt), source: "TLS inspection" }),
      cat("Domain", domain.k === "ok" ? "ok" : domain.k === "gray" ? "gray" : "warn", site.domain?.lastError && !site.domain.expiresAt ? "Expiration could not be automatically verified." : site.domain?.expiresAt ? `Source: RDAP · Last checked ${timeAgo(site.domain.lastCheckedAt)}` : "No domain lookup yet.", "🌐", { source: site.domain?.source || "RDAP" }),
      cat("HTTP response time", site.performance?.ttfbMs != null ? "ok" : "gray", site.performance?.ttfbMs != null ? `${site.performance.ttfbMs} ms server response (not PageSpeed).` : "No timing sample yet.", "⚡", { source: "HTTP probe" }),
      cat("PageSpeed", psi ? "ok" : "gray", psi ? `Performance ${site.performance?.psiPerformance}. Last scan ${timeAgo(site.performance?.psiCapturedAt)}.` : pagespeedConfigured() ? "PageSpeed is configured but has not scanned this site yet." : "Requires PageSpeed API key.", "📊", { source: "Google PageSpeed Insights" }),
      cat("SEO", site.seo?.lastCheckedAt ? (site.seo.noindex ? "warn" : "ok") : "gray", site.seo?.lastCheckedAt ? (site.seo.noindex ? "Search engines may not index your site correctly." : "No noindex tag on the homepage.") : "Not checked yet.", "🔎", { source: "External HTML" }),
      cat("MX", smtpMx.k === "ok" ? "ok" : smtpMx.k === "gray" ? "gray" : "warn", site.smtp ? (site.smtp.mxHealthy ? "MX records present." : "No MX records.") : "DNS MX not checked yet.", "✉", { source: "DNS" }),
      cat("SMTP", smtpConn.k === "ok" ? "ok" : "gray", smtpConn.state === "not_configured" ? "SMTP connection has not been tested yet." : smtpConn.label, "✉", { source: "SMTP banner" }),
      cat("Redirects", site.redirectObs ? (site.redirectObs.external || site.redirectObs.loop ? "crit" : "ok") : "gray", site.redirectObs ? `${site.redirectObs.hopCount} hop(s) → ${site.redirectObs.finalUrl}` : "No redirect probe yet.", "↪", { source: "HTTP redirects" }),
      cat("Backups", site.backups[0] ? "ok" : "gray", site.backups[0] ? `Last backup ${timeAgo(site.backups[0].takenAt)}.` : "No backup reports from the agent.", "⭮", { source: "WordPress Agent" }),
      cat("Malware", malwareUi.k, `${malwareUi.label}. ${malwareUi.blurb}`, "☣", { source: "Signature and heuristic analysis" }),
      cat("WordPress", agent.k === "ok" ? "ok" : "gray", agent.state === "not_configured" ? "Agent not connected." : `${agent.label}${site.connection?.pluginVersion ? ` · plugin ${site.connection.pluginVersion}` : ""}`, "❖", { lastChecked: timeAgo(site.connection?.lastHeartbeatAt), source: "WordPress Agent" }),
      cat("Hosting", site.hosting?.expiresAt ? "ok" : "gray", site.hosting?.expiresAt ? `${site.hosting.source === "MANUAL" ? "Manual renewal date" : "Verified by provider"} · ${site.hosting.provider}` : "Manual data required.", "🖥", { source: site.hosting?.source || "Manual" }),
    ];
    return {
      data: {
        ...presented,
        scoreBand: b.label,
        breakdown: (site.healthScores[0]?.breakdown as { label: string; score: number; weight: number }[]) || Object.entries(DEFAULT_WEIGHTS).map(([k, w]) => ({ label: k, score: site.healthScore ?? 0, weight: w })),
        categories,
        layers: {
          external: presented.externalMonitoring,
          agent: presented.agentMonitoring,
        },
        emailConfigured: smtpStatus === STATUS.CONNECTED || smtpStatus === STATUS.HEALTHY,
        tech: JSON.stringify(
          {
            url: site.url,
            ssl: site.certificate,
            domain: site.domain,
            smtp: site.smtp,
            seo: site.seo,
            performance: site.performance,
            redirect: site.redirectObs,
            dns: site.dnsSnapshots[0]?.records ?? null,
          },
          null,
          2,
        ),
        connection: site.connection,
        problems: site.problems,
      },
    };
  });
}
