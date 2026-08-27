import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withTenant, HttpError } from "@/lib/http";
import { presentExpiryCards, presentWebsite } from "@/lib/queries";
import { band, DEFAULT_WEIGHTS } from "@/lib/health/score";
import { agentDisplay, displayStatus, timeAgo } from "@/lib/monitoring/status";
import { pagespeedConfigured } from "@/lib/monitoring/pagespeed";
import { malwareLabel } from "@/lib/monitoring/malware";
import { smtpPublicStatus } from "@/lib/integrations/smtp";
import { STATUS } from "@/lib/integrations/secrets";
import { dataSourceLabel, hostingUiState } from "@/lib/integrations/hostinger-map";

function publicRecord(value: unknown): unknown {
  if (value == null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(publicRecord);
  if (value instanceof Date) return value.toISOString();
  const out: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (/hash|secret|password|token|credentials|enc$/i.test(key)) continue;
    out[key] = publicRecord(nested);
  }
  return out;
}

function domainHuman(d: {
  requestedHostname?: string | null;
  registrableDomain?: string | null;
  domain: string;
  registrar?: string | null;
  expiresAt?: Date | null;
  lastError?: string | null;
  lastCheckedAt?: Date | null;
  source?: string | null;
  expiryDiscrepancy?: boolean;
} | null) {
  if (!d) return "No domain lookup yet.";
  const host = d.requestedHostname || d.domain;
  const reg = d.registrableDomain || d.domain;
  const checked = d.lastCheckedAt ? ` · Last checked ${timeAgo(d.lastCheckedAt)}` : "";
  if (d.expiresAt) {
    const date = d.expiresAt.toISOString().slice(0, 10);
    const names = host && reg && host !== reg ? `Website ${host}. Domain ${reg}. ` : `Domain ${reg}. `;
    const disc = d.expiryDiscrepancy ? " Portfolio and renewal dates differ." : "";
    return `${names}Expires ${date}. Source: ${dataSourceLabel(d.source)}${checked}${disc}`;
  }
  if (d.lastError) return d.lastError;
  return "No domain lookup yet.";
}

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
        incidents: { where: { status: { in: ["DETECTED", "INVESTIGATING", "ACKNOWLEDGED"] } } },
      },
    });
    if (!site) throw new HttpError(404, "Website not found");
    const smtpStatus = await smtpPublicStatus(tenant.organization.id);
    const presented = presentWebsite(site);
    const expiry = presentExpiryCards(site);
    const hostingIntegration = await prisma.integration.findUnique({
      where: { organizationId_key: { organizationId: tenant.organization.id, key: "hosting" } },
    });
    const hostingServices =
      ((hostingIntegration?.configJson as { services?: { id?: string; name: string }[] } | null)?.services) || [];
    const b = band(site.healthScore);
    const cat = (name: string, st: string, human: string, glyph: string, extra?: { lastChecked?: string; source?: string }) => ({
      name,
      st,
      human,
      glyph,
      statusLabel: st === "ok" ? "Healthy" : st === "crit" ? "Critical" : st === "gray" ? "Not configured" : st === "stale" ? "Stale data" : "Attention",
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
    const agent = agentDisplay({
      status: site.connection?.agentStatus || "NEVER_CONNECTED",
      lastHeartbeatAt: site.connection?.lastHeartbeatAt,
      handshakeAt: site.connection?.handshakeAt,
    });
    const malwareScan = site.malwareScans[0];
    const malwareUi = malwareLabel(malwareScan?.status || null, Boolean(malwareScan));
    const psi = site.performance?.source === "pagespeed" && site.performance.psiPerformance != null;
    const hostUi = hostingUiState(site.hosting);
    const hostMsg = hostUi.dated
      ? `${site.hosting?.source === "MANUAL" ? "Manual renewal date" : "Verified by provider"} · ${site.hosting?.provider === "HOSTINGER" ? "Hostinger" : site.hosting?.provider}`
      : hostUi.label;
    const hostK = hostUi.dated ? (site.hosting?.source === "MANUAL" ? "warn" : "ok") : hostUi.k;
    const smtpMx = displayStatus({ configured: true, lastChecked: site.smtp?.lastCheckedAt, ok: site.smtp ? site.smtp.mxHealthy : null });
    const smtpConn = displayStatus({
      configured: site.smtp?.smtpConnectOk != null,
      lastChecked: site.smtp?.lastConnectAt,
      ok: site.smtp?.smtpConnectOk,
    });
    const categories = [
      cat("Website", httpDown ? "crit" : site.lastCheckedAt ? (site.status === "CRITICAL" ? "crit" : "ok") : "gray", httpDown ? "Your website is not responding normally." : site.lastCheckedAt ? "External availability check ran." : "Waiting for the first external check.", "◍", { lastChecked: timeAgo(site.lastCheckedAt), source: "External Monitor" }),
      cat("Security", agent.state === "not_configured" ? "gray" : [...site.problems, ...site.incidents].some((p) => ["Security", "FileIntegrity", "Malware", "NewAdmin", "NewUser", "BruteForce", "RoleEscalation", "SuspiciousLogin"].includes(p.category)) ? "crit" : "ok", agent.state === "not_configured" ? "Agent not connected — install the Web Solution Agent for login, users and file integrity." : "Based on agent events.", "⛨", { source: "WordPress Agent" }),
      cat("SSL", ssl.k === "ok" ? "ok" : ssl.k === "gray" ? "gray" : ssl.k === "crit" ? "crit" : "warn", ssl.label + (site.certificate?.lastCheckedAt ? ` · Last checked ${timeAgo(site.certificate.lastCheckedAt)}` : ""), "🔒", { lastChecked: timeAgo(site.certificate?.lastCheckedAt), source: "TLS inspection" }),
      cat("Domain", domain.k === "ok" ? "ok" : domain.k === "gray" ? "gray" : "warn", domainHuman(site.domain), "🌐", { lastChecked: timeAgo(site.domain?.lastCheckedAt), source: dataSourceLabel(site.domain?.source) }),
      cat("HTTP response time", site.performance?.ttfbMs != null ? "ok" : "gray", site.performance?.ttfbMs != null ? `${site.performance.ttfbMs} ms server response (not PageSpeed).` : "No timing sample yet.", "⚡", { source: "HTTP probe" }),
      cat("PageSpeed", psi ? "ok" : "gray", psi ? `Performance ${site.performance?.psiPerformance}. Last scan ${timeAgo(site.performance?.psiCapturedAt)}.` : pagespeedConfigured() ? "PageSpeed is configured but has not scanned this site yet." : "Requires PageSpeed API key.", "📊", { lastChecked: timeAgo(site.performance?.psiCapturedAt), source: "Google PageSpeed Insights" }),
      cat("SEO", site.seo?.lastCheckedAt ? (site.seo.noindex ? "warn" : "ok") : "gray", site.seo?.lastCheckedAt ? (site.seo.noindex ? "Search engines may not index your site correctly." : "No noindex tag on the homepage.") : "Not checked yet.", "🔎", { source: "External HTML" }),
      cat("MX", smtpMx.k === "ok" ? "ok" : smtpMx.k === "gray" ? "gray" : "warn", site.smtp ? (site.smtp.mxHealthy ? "MX records present." : "No MX records.") : "DNS MX not checked yet.", "✉", { source: "DNS" }),
      cat("SMTP", smtpConn.k === "ok" ? "ok" : "gray", smtpConn.state === "not_configured" ? "SMTP connection has not been tested yet." : smtpConn.label, "✉", { source: "SMTP banner" }),
      cat("Redirects", site.redirectObs ? (site.redirectObs.external || site.redirectObs.loop ? "crit" : "ok") : "gray", site.redirectObs ? `${site.redirectObs.hopCount} hop(s) → ${site.redirectObs.finalUrl}` : "No redirect probe yet.", "↪", { source: "HTTP redirects" }),
      cat("Backups", site.backups[0] ? "ok" : "gray", site.backups[0] ? `${site.backups[0].provider || "UpdraftPlus"} · Last backup ${timeAgo(site.backups[0].takenAt)}.` : "No backup reports from the agent.", "⭮", { lastChecked: site.backups[0] ? timeAgo(site.backups[0].takenAt) : undefined, source: site.backups[0]?.provider ? `WordPress Agent / ${site.backups[0].provider}` : "WordPress Agent / UpdraftPlus" }),
      cat("Malware", malwareUi.k, `${malwareUi.label}. ${malwareUi.blurb}`, "☣", { source: "Signature and heuristic analysis" }),
      cat("WordPress", agent.k === "ok" ? "ok" : agent.state === "stale" ? "warn" : agent.state === "not_configured" ? "gray" : agent.k, agent.state === "not_configured" ? "Agent not connected." : `${agent.label}${site.connection?.pluginVersion ? ` · plugin ${site.connection.pluginVersion}` : ""}`, "❖", { lastChecked: timeAgo(site.connection?.lastHeartbeatAt), source: "WordPress Agent" }),
      cat("Hosting", hostK, hostMsg, "🖥", { lastChecked: timeAgo(site.hosting?.lastVerifiedAt || site.hosting?.lastCheckedAt), source: dataSourceLabel(site.hosting?.source) }),
    ];
    return {
      data: {
        ...presented,
        scoreBand: b.label,
        breakdown: (site.healthScores[0]?.breakdown as { label: string; score: number; weight: number }[]) || Object.entries(DEFAULT_WEIGHTS).map(([k, w]) => ({ label: k, score: site.healthScore ?? 0, weight: w })),
        categories,
        expiry,
        hostingServices,
        hostingLocked: site.hosting?.source === "HOSTINGER_API" && Boolean(site.hosting.lastKnownExpiresAt || site.hosting.expiresAt),
        layers: {
          external: presented.externalMonitoring,
          agent: presented.agentMonitoring,
        },
        emailConfigured: smtpStatus === STATUS.CONNECTED || smtpStatus === STATUS.HEALTHY,
        tech: JSON.stringify(
          publicRecord({
            url: site.url,
            ssl: site.certificate,
            domain: site.domain,
            hosting: site.hosting,
            smtp: site.smtp,
            seo: site.seo,
            performance: site.performance,
            redirect: site.redirectObs,
            dns: site.dnsSnapshots[0]?.records ?? null,
          }),
          null,
          2,
        ),
        connection: site.connection
          ? {
              sitePublicId: site.connection.sitePublicId,
              pluginVersion: site.connection.pluginVersion,
              agentStatus: site.connection.agentStatus,
              lastHeartbeatAt: site.connection.lastHeartbeatAt,
              handshakeAt: site.connection.handshakeAt,
              connectStep: site.connection.connectStep,
              verifiedAt: site.connection.verifiedAt,
            }
          : null,
        problems: site.problems.map((p) => ({
          id: p.id,
          title: p.title,
          category: p.category,
          severity: p.severity,
          open: p.open,
          detectedAt: p.detectedAt,
          meaning: p.meaning,
          action: p.action,
        })),
      },
    };
  });
}
