import { IncidentStatus, Role } from "@prisma/client";
import { prisma } from "./db";
import { TenantContext } from "./auth";
import { band, daysUntil } from "./health/score";
import { can, roleLabel } from "./rbac";
import { agentDisplay, displayStatus } from "./monitoring/status";
import { pagespeedConfigured } from "./monitoring/pagespeed";
import { PLAN_CATALOG } from "./billing/provider";
import { dataSourceLabel, hostingUiState, isLiveApiSource } from "./integrations/hostinger-map";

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
    ATTENTION: { label: "Attention", k: "warn", glyph: "!", msg: "Something needs a look soon." },
    IMPORTANT: { label: "Attention", k: "imp", glyph: "!", msg: "Action recommended soon." },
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
    where: { userId: tenant.user.id, organizationId: tenant.organization.id, read: false, dismissedAt: null },
  });
  const attn = await prisma.website.count({
    where: {
      organizationId: tenant.organization.id,
      status: { in: ["ATTENTION", "IMPORTANT", "CRITICAL"] },
      connection: { lastHeartbeatAt: { not: null }, agentStatus: "CONNECTED" },
    },
  });
  const user = await prisma.user.findUnique({
    where: { id: tenant.user.id },
    select: { bio: true, phone: true, country: true, timezone: true, personalWebsite: true, createdAt: true, lastPasswordChangeAt: true },
  });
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
    canChangePlan: can(tenant, "org", "billing"),
    canCreateWebsite: can(tenant, "websites", "create"),
    canManageReports: can(tenant, "reports", "generate"),
    theme: pref?.theme || "light",
    roleView: tenant.membership.role === Role.VIEWER ? "client" : pref?.roleView || "admin",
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

function siteAgentOk(s: { connection?: { agentStatus?: string | null; lastHeartbeatAt?: Date | null; handshakeAt?: Date | null } | null }) {
  const agent = agentDisplay({
    status: s.connection?.agentStatus || "NEVER_CONNECTED",
    lastHeartbeatAt: s.connection?.lastHeartbeatAt,
    handshakeAt: s.connection?.handshakeAt,
  });
  return agent.state !== "not_configured" && agent.state !== "failed";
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
      backups: { orderBy: { takenAt: "desc" }, take: 1 },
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
    where: { organizationId: tenant.organization.id, userId: tenant.user.id, dismissedAt: null },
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
  const expirySerial = connectedSites.flatMap(presentExpirySerial).sort((a, b) => (a.days ?? 9999) - (b.days ?? 9999));
  const expCenter = (["Domain", "Hosting", "SSL"] as const).map((kind) => presentExpGroup(kind, expirySerial.filter((r) => r.kind === kind)));
  const downExact = connectedSites.filter((s) => s.problems.some((p) => p.category === "Availability") || s.status === "CRITICAL").length;
  const pref = await prisma.userPreference.findUnique({ where: { userId: tenant.user.id } });
  const roleView = tenant.membership.role === Role.VIEWER ? "client" : pref?.roleView || "admin";

  const attnCategories = [
    { glyph: "⛔", label: "Websites Down", count: downExact, k: "crit" as const, href: "/websites?filter=critical" },
    { glyph: "☣", label: "Malware Findings", count: incidents.filter((i) => i.category === "Malware").length, k: "crit" as const, href: "/security?tab=malware" },
    { glyph: "🛡", label: "Brute-force Attacks", count: incidents.filter((i) => i.category === "BruteForce").length, k: "crit" as const, href: "/security?tab=login" },
    { glyph: "👤", label: "Suspicious Logins", count: incidents.filter((i) => i.category === "SuspiciousLogin" || i.category === "Login").length, k: "imp" as const, href: "/security?tab=login" },
    { glyph: "📄", label: "File Changes", count: incidents.filter((i) => i.category === "FileIntegrity").length, k: "imp" as const, href: "/security?tab=files" },
    { glyph: "➕", label: "New Administrators", count: incidents.filter((i) => i.category === "NewAdmin" || i.category === "RoleEscalation").length, k: "imp" as const, href: "/security?tab=users" },
    { glyph: "👥", label: "New Users", count: incidents.filter((i) => i.category === "NewUser").length, k: "warn" as const, href: "/security?tab=users" },
    { glyph: "🌐", label: "Domains Expiring", count: expirySerial.filter((r) => r.kind === "Domain" && r.days != null && r.days <= 29).length, k: "warn" as const, href: "/renewals" },
    { glyph: "🖥", label: "Hosting Expiring", count: expirySerial.filter((r) => r.kind === "Hosting" && r.days != null && r.days <= 29).length, k: "warn" as const, href: "/renewals" },
    { glyph: "🔒", label: "SSL Expiring", count: expirySerial.filter((r) => r.kind === "SSL" && r.days != null && r.days <= 29).length, k: "warn" as const, href: "/renewals" },
  ].filter((c) => c.count > 0);

  return {
    today: new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date()),
    counts,
    portScore,
    portPrev,
    portBand: band(portScore),
    roleView,
    sites: connectedSites.map((s) => presentWebsite(s)),
    expirySerial,
    expCenter,
    attnCategories,
    attnCritCount: attnCategories.filter((c) => c.k === "crit").reduce((n, c) => n + c.count, 0),
    expiryCards: connectedSites.map((s) => presentExpiryCards(s)),
    dashRenewals: renewals.slice(0, 4).map(presentRenewal),
    recent: notifications.slice(0, 4).map(presentNotif),
    secStats: [
      { label: "New admins", value: incidents.filter((i) => i.category === "NewAdmin" || i.category === "RoleEscalation").length, tab: "users", k: "crit" },
      { label: "New users", value: incidents.filter((i) => i.category === "NewUser").length, tab: "users", k: "warn" },
      { label: "Suspicious logins", value: incidents.filter((i) => i.category === "SuspiciousLogin" || i.category === "Login").length, tab: "login", k: "imp" },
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
  problems?: { title: string; severity: string; id: string; category?: string }[];
  connection?: {
    verifiedAt: Date | null;
    lastHeartbeatAt?: Date | null;
    handshakeAt?: Date | null;
    agentStatus?: string | null;
    sitePublicId?: string;
    tokenPreview?: string;
    pluginVersion?: string | null;
  } | null;
  smtp?: { mxHealthy?: boolean; smtpConnectOk?: boolean | null; lastCheckedAt?: Date | null } | null;
  performance?: { ttfbMs?: number | null; psiPerformance?: number | null; source?: string | null; lastCheckedAt?: Date | null; lastError?: string | null } | null;
  backups?: { takenAt: Date }[];
}) {
  const meta = statusMeta(s.status);
  const sslDays = daysUntil(s.certificate?.expiresAt);
  const domainDays = daysUntil(s.domain?.expiresAt);
  const hostingUi = hostingUiState(s.hosting);
  const hostingDays = daysUntil(s.hosting?.expiresAt);
  const hostingLabel = hostingUi.dated ? `${hostingDays} days` : hostingUi.label;
  const hostingK = hostingUi.dated
    ? hostingDays == null
      ? "gray"
      : hostingDays <= 6
        ? "crit"
        : hostingDays <= 29
          ? "warn"
          : "ok"
    : hostingUi.k;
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
    handshakeAt: s.connection?.handshakeAt,
  });
  const backupAgeDays = s.backups?.[0] ? Math.ceil((Date.now() - s.backups[0].takenAt.getTime()) / 86400000) : null;
  const backupK = agent.state === "not_configured" ? "gray" : backupAgeDays == null ? "gray" : backupAgeDays > 7 ? "warn" : "ok";
  const backupLabel = agent.state === "not_configured" ? "Agent off" : backupAgeDays == null ? "Not configured" : backupAgeDays > 7 ? "Stale" : "Fresh";
  const smtpK = !s.smtp?.lastCheckedAt ? "gray" : s.smtp.smtpConnectOk === false || s.smtp.mxHealthy === false ? "crit" : "ok";
  const smtpLabel = !s.smtp?.lastCheckedAt ? "Not configured" : smtpK === "crit" ? "Failing" : "OK";
  const availK = s.status === "NOT_MONITORED" || s.status === "PAUSED" ? "gray" : s.status === "CRITICAL" ? "crit" : "ok";
  const securityK =
    agent.state === "not_configured"
      ? "gray"
      : problem?.category === "Security" || problem?.category === "Malware" || problem?.category === "FileIntegrity"
        ? "crit"
        : "ok";
  return {
    id: s.id,
    name: s.name,
    url: s.url,
    host: hostFromUrl(s.url),
    client: s.clientName || s.name,
    initial: initial(s.name),
    status: s.status,
    statusLabel: meta.label,
    k: meta.k,
    glyph: meta.glyph,
    score: s.healthScore,
    scoreText: s.healthScore == null ? "—" : String(s.healthScore),
    lastChecked: s.lastCheckedAt ? timeAgo(s.lastCheckedAt) : "—",
    message:
      problem?.title ||
      (agent.state === "not_configured"
        ? "WordPress agent is not connected. External HTTP/SSL/DNS can still run."
        : agent.state === "stale"
          ? "WordPress agent connected — waiting for the next plugin heartbeat."
          : meta.msg),
    sslLabel:
      !s.certificate?.lastCheckedAt && sslDays == null
        ? "Unknown"
        : sslDays == null
          ? "Not verified"
          : `${sslDays} days`,
    domainLabel: s.domain?.lastError && !s.domain.expiresAt ? "Could not verify" : domainDays == null ? "Unknown" : `${domainDays} days`,
    hostingLabel,
    hasProblem: Boolean(problem),
    problemId: problem?.id,
    externalMonitoring: external,
    agentMonitoring: agent,
    agentConnected: agent.state !== "not_configured" && agent.state !== "failed",
    httpResponseMs: s.performance?.ttfbMs ?? null,
    psiScore: s.performance?.source === "pagespeed" ? (s.performance?.psiPerformance ?? null) : null,
    psiSource: s.performance?.source === "pagespeed" && s.performance?.psiPerformance != null ? "pagespeed" : null,
    mxHealthy: s.smtp?.mxHealthy ?? null,
    smtpConnected: s.smtp?.smtpConnectOk ?? null,
    sitePublicId: s.connection?.sitePublicId,
    pluginVersion: s.connection?.pluginVersion,
    backupLabel: backupLabel,
    backupK,
    smtpLabel,
    smtpK,
    availK,
    securityK,
    domainK: domainDays == null ? "gray" : domainDays <= 6 ? "crit" : domainDays <= 29 ? "warn" : "ok",
    hostingK,
    sslK: sslDays == null ? "gray" : sslDays <= 6 ? "crit" : sslDays <= 29 ? "warn" : "ok",
  };
}

export function presentExpGroup(kind: "Domain" | "Hosting" | "SSL", rows: ReturnType<typeof presentExpirySerial>) {
  const dated = rows.filter((r) => r.days != null).sort((a, b) => (a.days ?? 9999) - (b.days ?? 9999));
  const crit = dated.filter((r) => (r.days ?? 99) <= 6).length;
  const warn = dated.filter((r) => (r.days ?? 99) > 6 && (r.days ?? 99) <= 29).length + rows.filter((r) => r.days == null && r.k === "warn").length;
  const ok = dated.filter((r) => (r.days ?? 0) > 29).length;
  const unknown = rows.filter((r) => r.days == null && r.k !== "warn").length;
  const soonest = dated[0];
  const glyph = kind === "Domain" ? "🌐" : kind === "Hosting" ? "🖥" : "🔒";
  const headK = crit ? "crit" : warn ? "warn" : dated.length ? "ok" : "gray";
  return {
    type: kind,
    glyph,
    headK,
    count: rows.length,
    crit,
    warn,
    ok,
    unknown,
    soonest: soonest ? soonest.daysLabel : "—",
    soonestK: soonest?.k || "gray",
    rows,
  };
}

export function presentExpirySerial(s: {
  id: string;
  name: string;
  url: string;
  domain?: { domain?: string; registrableDomain?: string | null; expiresAt: Date | null; source?: string | null } | null;
  hosting?: { provider?: string | null; expiresAt?: Date | null; source?: string | null; status?: string | null; lastError?: string | null } | null;
  certificate?: { expiresAt: Date | null; issuer?: string | null; lastCheckedAt?: Date | null } | null;
}) {
  const host = hostFromUrl(s.url);
  const rows: {
    kind: "Domain" | "Hosting" | "SSL";
    expiresAt: Date | null | undefined;
    source: string;
    extra: string;
    hostingState?: ReturnType<typeof hostingUiState>;
  }[] = [
    {
      kind: "Domain",
      expiresAt: s.domain?.expiresAt,
      source: dataSourceLabel(s.domain?.source),
      extra: s.domain?.registrableDomain || s.domain?.domain || host,
    },
    {
      kind: "Hosting",
      expiresAt: s.hosting?.expiresAt,
      source: dataSourceLabel(s.hosting?.source),
      extra: s.hosting?.provider === "HOSTINGER" ? "Hostinger" : s.hosting?.provider || "—",
      hostingState: hostingUiState(s.hosting),
    },
    {
      kind: "SSL",
      expiresAt: s.certificate?.expiresAt,
      source: s.certificate?.lastCheckedAt ? "TLS check" : "Unknown",
      extra: s.certificate?.issuer || "Certificate",
    },
  ];
  return rows.map((row) => {
    const days = daysUntil(row.expiresAt);
    const datedK = days == null ? "gray" : days < 0 ? "crit" : days <= 7 ? "crit" : days <= 30 ? "warn" : "ok";
    const hostState = row.kind === "Hosting" ? row.hostingState : undefined;
    const k = hostState && !hostState.dated ? hostState.k : datedK;
    return {
      websiteId: s.id,
      host,
      site: s.name,
      kind: row.kind,
      extra: row.extra,
      expiresAt: row.expiresAt ? row.expiresAt.toISOString().slice(0, 10) : null,
      days,
      daysLabel:
        hostState && !hostState.dated
          ? hostState.label
          : days == null
            ? "Unknown"
            : days < 0
              ? "Expired"
              : `${days} days left`,
      source: row.source,
      k,
    };
  });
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
  certificate?: { expiresAt: Date | null; issuer?: string | null; lastCheckedAt?: Date | null } | null;
}) {
  const domainName = s.domain?.registrableDomain || s.domain?.domain || hostFromUrl(s.url);
  const domainDays = daysUntil(s.domain?.expiresAt);
  const hostingDays = daysUntil(s.hosting?.expiresAt);
  const sslDays = daysUntil(s.certificate?.expiresAt);
  const domainK = !s.domain?.expiresAt ? "gray" : (domainDays ?? 99) < 0 ? "crit" : (domainDays ?? 99) <= 7 ? "crit" : (domainDays ?? 99) <= 30 ? "warn" : "ok";
  const hostingUi = hostingUiState(s.hosting);
  const hostingK = hostingUi.dated
    ? (hostingDays ?? 99) < 0
      ? "crit"
      : (hostingDays ?? 99) <= 7
        ? "crit"
        : (hostingDays ?? 99) <= 30
          ? "warn"
          : "ok"
    : hostingUi.k;
  const sslK = !s.certificate?.expiresAt ? "gray" : (sslDays ?? 99) < 0 ? "crit" : (sslDays ?? 99) <= 7 ? "crit" : (sslDays ?? 99) <= 30 ? "warn" : "ok";
  const lastVerifiedDomain = s.domain?.lastVerifiedAt || s.domain?.lastCheckedAt;
  const lastVerifiedHosting = s.hosting?.lastVerifiedAt || s.hosting?.lastCheckedAt;
  return {
    websiteId: s.id,
    websiteName: s.name,
    websiteHost: hostFromUrl(s.url),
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
      daysLabel: hostingUi.dated
        ? hostingDays == null
          ? "Unknown"
          : hostingDays < 0
            ? "Expired"
            : `${hostingDays} days remaining`
        : hostingUi.label,
      source: dataSourceLabel(s.hosting?.source),
      sourceKey: s.hosting?.source || "UNKNOWN",
      lastChecked: s.hosting?.lastCheckedAt ? timeAgo(s.hosting.lastCheckedAt) : "Never",
      lastVerified: lastVerifiedHosting ? timeAgo(lastVerifiedHosting) : "Never",
      lastError: s.hosting?.lastError || null,
      status: s.hosting?.status || null,
      k: hostingK,
    },
    ssl: {
      title: "SSL",
      name: s.certificate?.issuer || "Certificate",
      expiresAt: s.certificate?.expiresAt ? s.certificate.expiresAt.toISOString().slice(0, 10) : null,
      daysRemaining: sslDays,
      daysLabel: sslDays == null ? "Unknown" : sslDays < 0 ? "Expired" : `${sslDays} days remaining`,
      source: s.certificate?.lastCheckedAt ? "TLS check" : "Unknown",
      lastChecked: s.certificate?.lastCheckedAt ? timeAgo(s.certificate.lastCheckedAt) : "Never",
      k: sslK,
    },
  };
}

export function presentRenewal(r: { type: string; expiresAt: Date; provider: string | null; source: string; autoRenew: boolean; website: { id: string; name: string; url: string } }) {
  const days = daysUntil(r.expiresAt) ?? 0;
  const k = days <= 6 ? "crit" : days <= 14 ? "imp" : days <= 29 ? "warn" : "ok";
  const glyph = { DOMAIN: "🌐", SSL: "🔒", HOSTING: "🖥", LICENSE: "🧩" }[r.type] || "•";
  const source = dataSourceLabel(r.source);
  return {
    websiteId: r.website.id,
    site: r.website.name,
    host: hostFromUrl(r.website.url),
    type: ({ DOMAIN: "Domain", SSL: "SSL", HOSTING: "Hosting", LICENSE: "License" } as Record<string, string>)[r.type] || r.type,
    expiresAt: r.expiresAt.toISOString().slice(0, 10),
    days,
    daysLabel: `${days} day${days === 1 ? "" : "s"}`,
    provider: r.provider === "HOSTINGER" ? "Hostinger" : r.provider || "—",
    source,
    sourceKey: r.source,
    auto: r.autoRenew,
    autoLabel: r.autoRenew ? "Auto-renew on" : "Auto-renew off",
    k,
    glyph,
    statusLabel: days <= 6 ? "Critical" : days <= 29 ? "Attention" : "Healthy",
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
