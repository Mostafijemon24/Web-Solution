import { IncidentStatus, Role } from "@prisma/client";
import { prisma } from "./db";
import { TenantContext } from "./auth";
import { band, daysUntil } from "./health/score";
import { roleLabel } from "./rbac";
import { agentDisplay, displayStatus } from "./monitoring/status";
import { pagespeedConfigured } from "./monitoring/pagespeed";
import { PLAN_CATALOG } from "./billing/provider";
import { dataSourceLabel, isLiveApiSource } from "./integrations/hostinger-map";

function initial(name: string) {
  return (name.trim()[0] || "?").toUpperCase();
}

function hostFromUrl(url: string) {
  try {
    return new URL(url.startsWith("http") ? url : `https://${url}`).hostname;
  } catch {
    return url;
  }
}

export function statusMeta(status: string) {
  const map: Record<string, { label: string; k: string; glyph: string; msg: string }> = {
    HEALTHY: { label: "Healthy", k: "ok", glyph: "✓", msg: "Website is working normally." },
    ATTENTION: { label: "Needs Attention", k: "warn", glyph: "!", msg: "Something needs a look soon." },
    IMPORTANT: { label: "Important", k: "imp", glyph: "!", msg: "Action recommended soon." },
    CRITICAL: { label: "Critical", k: "crit", glyph: "✕", msg: "Immediate action required." },
    NOT_MONITORED: { label: "Not Monitored", k: "gray", glyph: "?", msg: "Website added. External checks have not run yet, and the WordPress agent is not connected." },
    PAUSED: { label: "Not Monitored", k: "gray", glyph: "?", msg: "Monitoring is paused." },
  };
  return map[status] || map.NOT_MONITORED;
}

export function cssVar(k: string) {
  return `var(--${k})`;
}

export async function loadShell(tenant: TenantContext) {
  const orgs = await prisma.membership.findMany({
    where: { userId: tenant.user.id, status: "ACTIVE" },
    include: { organization: { include: { subscription: { include: { plan: true } } } } },
  });
  const unread = await prisma.notification.count({
    where: { userId: tenant.user.id, organizationId: tenant.organization.id, read: false },
  });
  const attn = await prisma.website.count({
    where: {
      organizationId: tenant.organization.id,
      status: { in: ["ATTENTION", "IMPORTANT", "CRITICAL"] },
      connection: { lastHeartbeatAt: { not: null }, agentStatus: "CONNECTED" },
    },
  });
  const user = await prisma.user.findUnique({ where: { id: tenant.user.id } });
  const pref = await prisma.userPreference.findUnique({ where: { userId: tenant.user.id } });
  const smtp = await prisma.integration.findUnique({ where: { organizationId_key: { organizationId: tenant.organization.id, key: "smtp" } } });
  const psi = await prisma.integration.findUnique({ where: { organizationId_key: { organizationId: tenant.organization.id, key: "psi" } } });
  return {
    user: {
      id: tenant.user.id,
      email: tenant.user.email,
      name: tenant.user.name,
      displayName: tenant.user.displayName,
      photoPath: tenant.user.photoPath,
      jobTitle: tenant.user.jobTitle,
      initial: initial(tenant.user.name),
      role: roleLabel(tenant.membership.role),
      roleKey: tenant.membership.role,
      twoFactorEnabled: tenant.user.twoFactorEnabled,
    },
    organization: {
      id: tenant.organization.id,
      name: tenant.organization.name,
      initial: initial(tenant.organization.name),
      plan: orgs.find((o) => o.organizationId === tenant.organization.id)?.organization.subscription?.plan.name
        ? `${orgs.find((o) => o.organizationId === tenant.organization.id)?.organization.subscription?.plan.name} plan`
        : "Agency plan",
    },
    orgList: orgs.map((m) => ({
      id: m.organization.id,
      name: m.organization.name,
      initial: initial(m.organization.name),
      plan: m.organization.subscription?.plan.name ? `${m.organization.subscription.plan.name} plan` : "Plan",
      active: m.organizationId === tenant.organization.id,
    })),
    unreadCount: unread,
    attnCount: attn,
    isAdmin: tenant.membership.role !== Role.VIEWER,
    theme: pref?.theme || "light",
    roleView: pref?.roleView || (tenant.membership.role === Role.VIEWER ? "client" : "admin"),
    googleOAuth: Boolean(process.env.GOOGLE_CLIENT_ID),
    emailConfigured: smtp?.status === "connected" || smtp?.status === "healthy",
    emailVerified: smtp?.status === "healthy",
    pagespeedConfigured: psi?.status === "connected" || psi?.status === "healthy" || pagespeedConfigured(),
    profile: {
      bio: user?.bio,
      phone: user?.phone,
      country: user?.country,
      timezone: user?.timezone,
      website: user?.personalWebsite,
      joined: user?.createdAt,
      lastPwChange: user?.lastPasswordChangeAt,
    },
  };
}

function siteAgentOk(s: { connection?: { agentStatus?: string | null; lastHeartbeatAt?: Date | null } | null }) {
  return agentDisplay({
    status: s.connection?.agentStatus || "NEVER_CONNECTED",
    lastHeartbeatAt: s.connection?.lastHeartbeatAt,
  }).k === "ok";
}

export async function loadDashboard(tenant: TenantContext) {
  const sites = await prisma.website.findMany({
    where: { organizationId: tenant.organization.id },
    include: {
      certificate: true,
      domain: true,
      hosting: true,
      problems: { where: { open: true }, orderBy: { detectedAt: "desc" }, take: 1 },
      connection: true,
      smtp: true,
      performance: true,
    },
    orderBy: { name: "asc" },
  });
  const connectedSites = sites.filter(siteAgentOk);
  const renewals = await prisma.renewalItem.findMany({
    where: { website: { organizationId: tenant.organization.id }, expiresAt: { lte: new Date(Date.now() + 90 * 86400000) } },
    include: { website: true },
    orderBy: { expiresAt: "asc" },
    take: 8,
  });
  const notifications = await prisma.notification.findMany({
    where: { organizationId: tenant.organization.id, userId: tenant.user.id },
    orderBy: { createdAt: "desc" },
    take: 8,
  });
  const incidents = await prisma.incident.findMany({
    where: { organizationId: tenant.organization.id, status: { in: [IncidentStatus.DETECTED, IncidentStatus.INVESTIGATING, IncidentStatus.ACKNOWLEDGED] } },
  });
  const openProblems = await prisma.problem.findMany({
    where: { website: { organizationId: tenant.organization.id }, open: true },
  });
  const counts = {
    total: connectedSites.length,
    healthy: connectedSites.filter((s) => s.status === "HEALTHY").length,
    attention: connectedSites.filter((s) => s.status === "ATTENTION" || s.status === "IMPORTANT").length,
    critical: connectedSites.filter((s) => s.status === "CRITICAL").length,
    notmon: connectedSites.filter((s) => s.status === "NOT_MONITORED" || s.status === "PAUSED").length,
  };
  const scored = connectedSites.filter((s) => s.healthScore != null);
  const portScore = scored.length ? Math.round(scored.reduce((a, b) => a + (b.healthScore || 0), 0) / scored.length) : 0;
  const prev = await prisma.healthScore.findMany({
    where: { website: { organizationId: tenant.organization.id }, createdAt: { lte: new Date(Date.now() - 7 * 86400000) } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const portPrev = prev.length ? Math.round(prev.reduce((a, b) => a + b.score, 0) / prev.length) : Math.max(0, portScore - 3);

  return {
    today: new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date()),
    counts,
    portScore,
    portPrev,
    portBand: band(portScore),
    sites: connectedSites.map((s) => presentWebsite(s)),
    expiryCards: connectedSites.map((s) => presentExpiryCards(s)),
    dashRenewals: renewals.slice(0, 4).map(presentRenewal),
    recent: notifications.slice(0, 4).map(presentNotif),
    secStats: [
      { label: "New admins (24h)", value: incidents.filter((i) => i.category === "NewAdmin").length, tab: "users", k: "crit" },
      { label: "Suspicious logins", value: incidents.filter((i) => i.category === "Login").length, tab: "login", k: "imp" },
      { label: "Brute-force alerts", value: incidents.filter((i) => i.category === "BruteForce").length, tab: "login", k: "crit" },
      { label: "File changes to review", value: incidents.filter((i) => i.category === "FileIntegrity").length, tab: "files", k: "imp" },
      { label: "Malware signals", value: incidents.filter((i) => i.category === "Malware").length, tab: "malware", k: "warn" },
    ],
    problemTrends: [
      ["Security", "crit"],
      ["Availability", "crit"],
      ["SSL", "warn"],
      ["Domain", "imp"],
      ["SEO", "warn"],
      ["Performance", "imp"],
      ["Email", "warn"],
      ["Backup", "warn"],
    ].map(([label, col]) => ({
      label,
      count: openProblems.filter((p) => p.category.toLowerCase().includes(label.toLowerCase()) || (label === "Email" && p.category === "SMTP")).length,
      color: col,
    })),
  };
}

export function presentWebsite(s: {
  id: string;
  name: string;
  url: string;
  clientName: string | null;
  status: string;
  healthScore: number | null;
  lastCheckedAt: Date | null;
  certificate?: { expiresAt: Date | null; lastCheckedAt?: Date | null; valid?: boolean } | null;
  domain?: {
    domain?: string;
    registrableDomain?: string | null;
    registrar?: string | null;
    expiresAt: Date | null;
    lastCheckedAt?: Date | null;
    lastVerifiedAt?: Date | null;
    lastError?: string | null;
    source?: string | null;
    expiryDiscrepancy?: boolean;
    renewalExpiresAt?: Date | null;
  } | null;
  hosting?: {
    provider?: string | null;
    plan?: string | null;
    serviceName?: string | null;
    expiresAt?: Date | null;
    lastCheckedAt?: Date | null;
    lastVerifiedAt?: Date | null;
    lastError?: string | null;
    source?: string | null;
    status?: string | null;
    subscriptionId?: string | null;
  } | null;
  problems?: { title: string; severity: string; id: string }[];
  connection?: {
    verifiedAt: Date | null;
    lastHeartbeatAt?: Date | null;
    agentStatus?: string | null;
    sitePublicId?: string;
    tokenPreview?: string;
    pluginVersion?: string | null;
  } | null;
  smtp?: { mxHealthy?: boolean; smtpConnectOk?: boolean | null; lastCheckedAt?: Date | null } | null;
  performance?: { ttfbMs?: number | null; psiPerformance?: number | null; source?: string | null; lastCheckedAt?: Date | null; lastError?: string | null } | null;
}) {
  const meta = statusMeta(s.status);
  const sslDays = daysUntil(s.certificate?.expiresAt);
  const domainDays = daysUntil(s.domain?.expiresAt);
  const problem = s.problems?.[0];
  const external = displayStatus({
    configured: true,
    lastChecked: s.lastCheckedAt,
    ok: s.status === "NOT_MONITORED" || s.status === "PAUSED" ? null : s.status !== "CRITICAL",
    warning: s.status === "ATTENTION" || s.status === "IMPORTANT",
  });
  const agent = agentDisplay({
    status: s.connection?.agentStatus || "NEVER_CONNECTED",
    lastHeartbeatAt: s.connection?.lastHeartbeatAt,
  });
  return {
    id: s.id,
    name: s.name,
    url: s.url,
    client: s.clientName || s.name,
    initial: initial(s.name),
    status: s.status,
    statusLabel: meta.label,
    k: meta.k,
    glyph: meta.glyph,
    score: s.healthScore,
    scoreText: s.healthScore == null ? "—" : String(s.healthScore),
    lastChecked: s.lastCheckedAt ? timeAgo(s.lastCheckedAt) : "—",
    message: problem?.title || (agent.k === "ok" ? meta.msg : "WordPress agent is not connected. External HTTP/SSL/DNS can still run."),
    sslLabel:
      !s.certificate?.lastCheckedAt && sslDays == null
        ? "Unknown"
        : sslDays == null
          ? "Not verified"
          : `${sslDays} days`,
    domainLabel: s.domain?.lastError && !s.domain.expiresAt ? "Could not verify" : domainDays == null ? "Unknown" : `${domainDays} days`,
    hostingLabel: s.hosting?.expiresAt ? `${daysUntil(s.hosting.expiresAt)} days` : "Unknown",
    hasProblem: Boolean(problem),
    problemId: problem?.id,
    externalMonitoring: external,
    agentMonitoring: agent,
    agentConnected: agent.k === "ok",
    httpResponseMs: s.performance?.ttfbMs ?? null,
    psiScore: s.performance?.psiPerformance ?? null,
    psiSource: s.performance?.source || "http",
    mxHealthy: s.smtp?.mxHealthy ?? null,
    smtpConnected: s.smtp?.smtpConnectOk ?? null,
    sitePublicId: s.connection?.sitePublicId,
    tokenPreview: s.connection?.tokenPreview,
    pluginVersion: s.connection?.pluginVersion,
  };
}

export function presentExpiryCards(s: {
  id: string;
  name: string;
  url: string;
  domain?: {
    domain?: string;
    registrableDomain?: string | null;
    registrar?: string | null;
    expiresAt: Date | null;
    lastCheckedAt?: Date | null;
    lastVerifiedAt?: Date | null;
    lastError?: string | null;
    source?: string | null;
    expiryDiscrepancy?: boolean;
    renewalExpiresAt?: Date | null;
  } | null;
  hosting?: {
    provider?: string | null;
    plan?: string | null;
    serviceName?: string | null;
    expiresAt?: Date | null;
    lastCheckedAt?: Date | null;
    lastVerifiedAt?: Date | null;
    lastError?: string | null;
    source?: string | null;
    status?: string | null;
  } | null;
}) {
  const domainName = s.domain?.registrableDomain || s.domain?.domain || hostFromUrl(s.url);
  const domainDays = daysUntil(s.domain?.expiresAt);
  const hostingDays = daysUntil(s.hosting?.expiresAt);
  const domainK = !s.domain?.expiresAt ? "gray" : (domainDays ?? 99) < 0 ? "crit" : (domainDays ?? 99) <= 7 ? "crit" : (domainDays ?? 99) <= 30 ? "warn" : "ok";
  const hostingK = !s.hosting?.expiresAt ? "gray" : (hostingDays ?? 99) < 0 ? "crit" : (hostingDays ?? 99) <= 7 ? "crit" : (hostingDays ?? 99) <= 30 ? "warn" : "ok";
  const lastVerifiedDomain = s.domain?.lastVerifiedAt || s.domain?.lastCheckedAt;
  const lastVerifiedHosting = s.hosting?.lastVerifiedAt || s.hosting?.lastCheckedAt;
  return {
    websiteId: s.id,
    websiteName: s.name,
    domain: {
      title: "DOMAIN",
      name: domainName,
      expiresAt: s.domain?.expiresAt ? s.domain.expiresAt.toISOString().slice(0, 10) : null,
      daysRemaining: domainDays,
      daysLabel: domainDays == null ? "Unknown" : domainDays < 0 ? "Expired" : `${domainDays} days remaining`,
      registrar: s.domain?.registrar || "Unknown",
      source: dataSourceLabel(s.domain?.source),
      sourceKey: s.domain?.source || "UNKNOWN",
      lastChecked: s.domain?.lastCheckedAt ? timeAgo(s.domain.lastCheckedAt) : "Never",
      lastVerified: lastVerifiedDomain ? timeAgo(lastVerifiedDomain) : "Never",
      lastError: s.domain?.lastError || null,
      discrepancy: Boolean(s.domain?.expiryDiscrepancy),
      renewalExpiresAt: s.domain?.renewalExpiresAt ? s.domain.renewalExpiresAt.toISOString().slice(0, 10) : null,
      k: domainK,
    },
    hosting: {
      title: "HOSTING",
      provider: s.hosting?.provider === "HOSTINGER" ? "Hostinger" : s.hosting?.provider || "Unknown",
      plan: s.hosting?.serviceName || s.hosting?.plan || null,
      expiresAt: s.hosting?.expiresAt ? s.hosting.expiresAt.toISOString().slice(0, 10) : null,
      daysRemaining: hostingDays,
      daysLabel: hostingDays == null ? "Unknown" : hostingDays < 0 ? "Expired" : `${hostingDays} days remaining`,
      source: dataSourceLabel(s.hosting?.source),
      sourceKey: s.hosting?.source || "UNKNOWN",
      lastChecked: s.hosting?.lastCheckedAt ? timeAgo(s.hosting.lastCheckedAt) : "Never",
      lastVerified: lastVerifiedHosting ? timeAgo(lastVerifiedHosting) : "Never",
      lastError: s.hosting?.lastError || null,
      status: s.hosting?.status || null,
      k: hostingK,
    },
  };
}

export function presentRenewal(r: { type: string; expiresAt: Date; provider: string | null; source: string; autoRenew: boolean; website: { id: string; name: string } }) {
  const days = daysUntil(r.expiresAt) ?? 0;
  const k = days <= 6 ? "crit" : days <= 14 ? "imp" : days <= 29 ? "warn" : "ok";
  const glyph = { DOMAIN: "🌐", SSL: "🔒", HOSTING: "🖥", LICENSE: "🧩" }[r.type] || "•";
  const source = dataSourceLabel(r.source);
  return {
    websiteId: r.website.id,
    site: r.website.name,
    type: r.type[0] + r.type.slice(1).toLowerCase(),
    days,
    daysLabel: `${days} day${days === 1 ? "" : "s"}`,
    provider: r.provider === "HOSTINGER" ? "Hostinger" : r.provider || "—",
    source,
    sourceKey: r.source,
    auto: r.autoRenew,
    autoLabel: r.autoRenew ? "Auto-renew on" : "Auto-renew off",
    k,
    glyph,
    statusLabel: days <= 6 ? "Critical" : days <= 14 ? "High Priority" : days <= 29 ? "Warning" : "Healthy",
    verified: isLiveApiSource(r.source),
  };
}

export function presentNotif(n: { title: string; site: string | null; category: string; createdAt: Date }) {
  const k = n.category === "Critical" ? "crit" : n.category === "Warning" ? "warn" : n.category === "Resolved" ? "ok" : "info";
  const glyph = k === "crit" ? "✕" : k === "ok" ? "✓" : k === "info" ? "i" : "!";
  return { title: n.title, site: n.site, category: n.category, time: timeAgo(n.createdAt), k, glyph };
}

export function timeAgo(d: Date) {
  const s = Math.max(1, Math.round((Date.now() - d.getTime()) / 1000));
  if (s < 60) return `${s} sec ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr ago`;
  const days = Math.round(h / 24);
  if (days === 1) return "Yesterday";
  return `${days} days ago`;
}

export { PLAN_CATALOG };
