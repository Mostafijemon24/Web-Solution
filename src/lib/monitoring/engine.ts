import { CheckKind, DataSource, Prisma, Severity, WebsiteStatus } from "@prisma/client";
import { prisma } from "../db";
import { env } from "../env";
import { daysUntil, scoreFromDays, weightsForOrg, computeHealthScore, boolScore } from "../health/score";
import { openOrUpdateIncident, recoverIncident } from "../incidents/engine";

const timeout = () => env().MONITOR_REQUEST_TIMEOUT_MS;

function hostnameOf(url: string) {
  try {
    return new URL(url.startsWith("http") ? url : `https://${url}`).hostname;
  } catch {
    return url;
  }
}

async function fetchWithTimeout(url: string) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout());
  const started = Date.now();
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "manual",
      signal: ctrl.signal,
      headers: { "User-Agent": "WebSolutionMonitor/1.0" },
    });
    const latencyMs = Date.now() - started;
    const text = await res.text().catch(() => "");
    return { res, latencyMs, text };
  } finally {
    clearTimeout(t);
  }
}

export async function checkHttp(websiteId: string, url: string) {
  const target = url.startsWith("http") ? url : `https://${url}`;
  try {
    const { res, latencyMs, text } = await fetchWithTimeout(target);
    const ok = res.status >= 200 && res.status < 400;
    await prisma.monitoringCheck.create({
      data: {
        websiteId,
        kind: CheckKind.HTTP,
        ok,
        statusCode: res.status,
        latencyMs,
        message: ok ? "HTTP reachable" : `HTTP ${res.status}`,
      },
    });
    await prisma.monitoringCheck.create({
      data: {
        websiteId,
        kind: CheckKind.UPTIME,
        ok,
        statusCode: res.status,
        latencyMs,
        message: ok ? "Up" : "Down",
      },
    });
    await prisma.performanceCheck.upsert({
      where: { websiteId },
      create: { websiteId, ttfbMs: latencyMs, loadMs: latencyMs, lastCheckedAt: new Date() },
      update: { ttfbMs: latencyMs, loadMs: latencyMs, lastCheckedAt: new Date() },
    });
    const noindex = /name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(text);
    const canonical = text.match(/rel=["']canonical["'][^>]*href=["']([^"']+)/i)?.[1] || null;
    await prisma.seoCheck.upsert({
      where: { websiteId },
      create: { websiteId, noindex, canonical, indexable: !noindex, lastCheckedAt: new Date() },
      update: { noindex, canonical, indexable: !noindex, lastCheckedAt: new Date() },
    });
    return { ok, status: res.status, latencyMs, noindex, text };
  } catch (err) {
    await prisma.monitoringCheck.create({
      data: {
        websiteId,
        kind: CheckKind.HTTP,
        ok: false,
        message: err instanceof Error ? err.message : "Request failed",
      },
    });
    await prisma.monitoringCheck.create({
      data: { websiteId, kind: CheckKind.UPTIME, ok: false, message: "Unreachable" },
    });
    return { ok: false, status: 0, latencyMs: null, noindex: false, text: "" };
  }
}

export async function checkSsl(websiteId: string, url: string) {
  const host = hostnameOf(url);
  try {
    const tls = await import("tls");
    const expiresAt = await new Promise<Date | null>((resolve, reject) => {
      const socket = tls.connect({ host, port: 443, servername: host, timeout: timeout() }, () => {
        const cert = socket.getPeerCertificate();
        socket.end();
        if (cert && cert.valid_to) resolve(new Date(cert.valid_to));
        else resolve(null);
      });
      socket.on("error", reject);
      socket.on("timeout", () => {
        socket.destroy();
        reject(new Error("TLS timeout"));
      });
    });
    const days = daysUntil(expiresAt);
    const valid = days != null && days >= 0;
    await prisma.certificateRecord.upsert({
      where: { websiteId },
      create: {
        websiteId,
        subject: host,
        expiresAt: expiresAt ?? undefined,
        valid,
        source: DataSource.API,
        lastCheckedAt: new Date(),
      },
      update: { expiresAt: expiresAt ?? undefined, valid, lastCheckedAt: new Date() },
    });
    await prisma.monitoringCheck.create({
      data: {
        websiteId,
        kind: CheckKind.SSL,
        ok: valid && (days ?? 0) > 14,
        message: days == null ? "No certificate" : `Expires in ${days} days`,
      },
    });
    if (expiresAt) {
      await prisma.renewalItem.upsert({
        where: { id: (await prisma.renewalItem.findFirst({ where: { websiteId, type: "SSL" } }))?.id ?? "new" },
        create: { websiteId, type: "SSL", expiresAt, source: DataSource.API, provider: "Certificate", autoRenew: false },
        update: { expiresAt },
      }).catch(async () => {
        const existing = await prisma.renewalItem.findFirst({ where: { websiteId, type: "SSL" } });
        if (existing) await prisma.renewalItem.update({ where: { id: existing.id }, data: { expiresAt } });
        else await prisma.renewalItem.create({ data: { websiteId, type: "SSL", expiresAt, source: DataSource.API, provider: "Certificate" } });
      });
    }
    return { ok: valid, days, expiresAt };
  } catch (err) {
    await prisma.monitoringCheck.create({
      data: { websiteId, kind: CheckKind.SSL, ok: false, message: err instanceof Error ? err.message : "SSL check failed" },
    });
    return { ok: false, days: null, expiresAt: null };
  }
}

export async function checkDns(websiteId: string, url: string) {
  const host = hostnameOf(url);
  try {
    const dns = await import("dns").then((m) => m.promises);
    const records = await dns.resolve4(host).catch(() => [] as string[]);
    const mx = await dns.resolveMx(host).catch(() => [] as { exchange: string; priority: number }[]);
    const txt = await dns.resolveTxt(host).catch(() => [] as string[][]);
    const flatTxt = txt.map((t) => t.join(""));
    const spf = flatTxt.find((t) => t.startsWith("v=spf1")) || null;
    let dmarc: string | null = null;
    try {
      const dmarcTxt = await dns.resolveTxt(`_dmarc.${host}`);
      dmarc = dmarcTxt.map((t) => t.join("")).find((t) => t.includes("v=DMARC1")) || null;
    } catch {
      dmarc = null;
    }
    await prisma.smtpCheck.upsert({
      where: { websiteId },
      create: {
        websiteId,
        mx: mx.map((m) => m.exchange),
        spf,
        dmarc,
        connected: mx.length > 0,
        lastCheckedAt: new Date(),
      },
      update: { mx: mx.map((m) => m.exchange), spf, dmarc, connected: mx.length > 0, lastCheckedAt: new Date() },
    });
    await prisma.monitoringCheck.create({
      data: {
        websiteId,
        kind: CheckKind.DNS,
        ok: records.length > 0,
        message: records.length ? records.join(", ") : "No A records",
      },
    });
    return { ok: records.length > 0, records, mx, spf, dmarc };
  } catch (err) {
    await prisma.monitoringCheck.create({
      data: { websiteId, kind: CheckKind.DNS, ok: false, message: err instanceof Error ? err.message : "DNS failed" },
    });
    return { ok: false, records: [], mx: [], spf: null, dmarc: null };
  }
}

export async function checkDomain(websiteId: string, url: string) {
  const host = hostnameOf(url);
  try {
    const res = await fetch(`https://rdap.org/domain/${host}`, {
      headers: { Accept: "application/rdap+json" },
      signal: AbortSignal.timeout(timeout()),
    });
    if (!res.ok) throw new Error(`RDAP ${res.status}`);
    const data = (await res.json()) as {
      events?: { eventAction: string; eventDate: string }[];
      nameservers?: { ldhName: string }[];
      entities?: { vcardArray?: unknown[] }[];
      status?: string[];
    };
    const exp = data.events?.find((e) => e.eventAction === "expiration")?.eventDate;
    const expiresAt = exp ? new Date(exp) : null;
    const registrar =
      (data.entities?.[0] as { vcardArray?: [string, [string, unknown, unknown, string][]] } | undefined)?.vcardArray?.[1]?.find(
        (v) => v[0] === "fn",
      )?.[3] || null;
    await prisma.domainRecord.upsert({
      where: { websiteId },
      create: {
        websiteId,
        domain: host,
        registrar,
        expiresAt: expiresAt ?? undefined,
        status: data.status?.[0],
        nameservers: data.nameservers?.map((n) => n.ldhName) ?? [],
        source: DataSource.API,
        lastCheckedAt: new Date(),
      },
      update: {
        registrar,
        expiresAt: expiresAt ?? undefined,
        status: data.status?.[0],
        nameservers: data.nameservers?.map((n) => n.ldhName) ?? [],
        lastCheckedAt: new Date(),
      },
    });
    if (expiresAt) {
      const existing = await prisma.renewalItem.findFirst({ where: { websiteId, type: "DOMAIN" } });
      if (existing) await prisma.renewalItem.update({ where: { id: existing.id }, data: { expiresAt, provider: registrar ?? undefined } });
      else await prisma.renewalItem.create({ data: { websiteId, type: "DOMAIN", expiresAt, source: DataSource.API, provider: registrar ?? "Registrar" } });
    }
    await prisma.monitoringCheck.create({
      data: {
        websiteId,
        kind: CheckKind.DOMAIN,
        ok: !expiresAt || daysUntil(expiresAt)! > 14,
        message: expiresAt ? `Expires ${expiresAt.toISOString().slice(0, 10)}` : "Expiration unknown",
      },
    });
    return { ok: true, expiresAt, registrar };
  } catch (err) {
    await prisma.monitoringCheck.create({
      data: { websiteId, kind: CheckKind.DOMAIN, ok: true, message: "RDAP unavailable — using stored date if any" },
    });
    return { ok: null, expiresAt: null, registrar: null, error: err instanceof Error ? err.message : "RDAP failed" };
  }
}

export async function checkRobots(websiteId: string, url: string) {
  const origin = (() => {
    try {
      const u = new URL(url.startsWith("http") ? url : `https://${url}`);
      return u.origin;
    } catch {
      return `https://${url}`;
    }
  })();
  try {
    const res = await fetch(`${origin}/robots.txt`, { signal: AbortSignal.timeout(timeout()) });
    const body = res.ok ? await res.text() : "";
    const sitemap = /sitemap:/i.test(body);
    await prisma.seoCheck.upsert({
      where: { websiteId },
      create: { websiteId, robotsTxt: body.slice(0, 4000), sitemap, lastCheckedAt: new Date() },
      update: { robotsTxt: body.slice(0, 4000), sitemap, lastCheckedAt: new Date() },
    });
    return { ok: res.ok, sitemap };
  } catch {
    return { ok: false, sitemap: false };
  }
}

async function persistProblemsAndIncidents(websiteId: string, organizationId: string, findings: {
  category: string;
  title: string;
  meaning: string;
  action: string;
  who: string;
  severity: Severity;
  fingerprint: string;
  evidence?: Prisma.InputJsonValue;
}[]) {
  const open = await prisma.problem.findMany({ where: { websiteId, open: true } });
  const found = new Set(findings.map((f) => f.fingerprint));
  for (const p of open) {
    if (!found.has(p.fingerprint)) {
      await prisma.problem.update({ where: { id: p.id }, data: { open: false, resolvedAt: new Date() } });
      await recoverIncident({
        organizationId,
        websiteId,
        category: p.category,
        title: `${p.title.replace(/\.$/, "")} — now resolved.`,
      });
    }
  }
  for (const f of findings) {
    const problem = await prisma.problem.upsert({
      where: { websiteId_fingerprint: { websiteId, fingerprint: f.fingerprint } },
      create: {
        websiteId,
        organizationId,
        category: f.category,
        title: f.title,
        meaning: f.meaning,
        action: f.action,
        who: f.who,
        severity: f.severity,
        evidence: f.evidence,
        fingerprint: f.fingerprint,
        open: true,
      },
      update: {
        title: f.title,
        meaning: f.meaning,
        action: f.action,
        who: f.who,
        severity: f.severity,
        evidence: f.evidence,
        open: true,
        resolvedAt: null,
      },
    });
    await openOrUpdateIncident({
      organizationId,
      websiteId,
      problemId: problem.id,
      category: f.category,
      title: f.title,
      severity: f.severity,
      evidence: f.evidence,
    });
  }
}

export async function recomputeWebsiteHealth(websiteId: string) {
  const site = await prisma.website.findUnique({
    where: { id: websiteId },
    include: {
      certificate: true,
      domain: true,
      smtp: true,
      seo: true,
      performance: true,
      backups: { orderBy: { takenAt: "desc" }, take: 1 },
      incidents: {
        where: { status: { in: ["DETECTED", "INVESTIGATING", "ACKNOWLEDGED"] } },
      },
      malwareEvents: { where: { open: true } },
      fileChanges: { where: { review: "PENDING" } },
      connection: true,
    },
  });
  if (!site) return null;
  const latestHttp = await prisma.monitoringCheck.findFirst({
    where: { websiteId, kind: CheckKind.UPTIME },
    orderBy: { createdAt: "desc" },
  });
  const weights = await weightsForOrg(site.organizationId);
  const sslDays = daysUntil(site.certificate?.expiresAt);
  const domainDays = daysUntil(site.domain?.expiresAt);
  const backupAgeDays = site.backups[0] ? Math.ceil((Date.now() - site.backups[0].takenAt.getTime()) / 86400000) : 99;
  const parts = [
    { key: "availability" as const, label: "Availability", score: latestHttp?.ok === false ? 15 : latestHttp?.ok ? 99 : 70, weight: weights.availability },
    {
      key: "security" as const,
      label: "Security",
      score: site.malwareEvents.length || site.fileChanges.length || site.incidents.some((i) => i.category === "Security")
        ? 35
        : 99,
      weight: weights.security,
    },
    { key: "performance" as const, label: "Performance", score: (site.performance?.loadMs ?? 2000) > 4000 ? 60 : 95, weight: weights.performance },
    { key: "seo" as const, label: "SEO", score: site.seo?.noindex ? 55 : boolScore(site.seo?.indexable, 90), weight: weights.seo },
    { key: "ssl" as const, label: "SSL", score: scoreFromDays(sslDays, 30, 7), weight: weights.ssl },
    { key: "domain" as const, label: "Domain", score: scoreFromDays(domainDays, 30, 7), weight: weights.domain },
    { key: "email" as const, label: "Email", score: site.smtp?.connected === false ? 40 : 95, weight: weights.email },
    { key: "backup" as const, label: "Backups", score: backupAgeDays > 7 ? 50 : 95, weight: weights.backup },
  ];
  const critical = site.incidents.some((i) => i.severity === Severity.CRITICAL);
  const score = computeHealthScore(parts, critical);
  let status: WebsiteStatus = WebsiteStatus.HEALTHY;
  if (site.monitoringPaused || !site.connection?.verifiedAt) status = WebsiteStatus.NOT_MONITORED;
  else if (latestHttp?.ok === false || critical) status = WebsiteStatus.CRITICAL;
  else if (score < 50) status = WebsiteStatus.CRITICAL;
  else if (score < 75) status = WebsiteStatus.IMPORTANT;
  else if (score < 90) status = WebsiteStatus.ATTENTION;
  await prisma.healthScore.create({
    data: { websiteId, score, breakdown: parts, reason: critical ? "Held back by an open critical incident." : "Computed from latest checks." },
  });
  await prisma.website.update({
    where: { id: websiteId },
    data: { healthScore: score, status, lastCheckedAt: new Date() },
  });
  return { score, status, parts };
}

export async function runWebsiteMonitor(websiteId: string) {
  const site = await prisma.website.findUnique({ where: { id: websiteId } });
  if (!site || site.monitoringPaused) return;
  const http = await checkHttp(websiteId, site.url);
  const ssl = await checkSsl(websiteId, site.url);
  await checkDns(websiteId, site.url);
  const domain = await checkDomain(websiteId, site.url);
  await checkRobots(websiteId, site.url);

  const findings: Parameters<typeof persistProblemsAndIncidents>[2] = [];
  if (!http.ok) {
    findings.push({
      category: "Availability",
      fingerprint: "uptime-down",
      title: "Your website is currently unavailable.",
      meaning: "Visitors may not be able to access your website or place orders right now.",
      action: "Check your hosting or server status, or contact your developer. We'll keep checking and let you know the moment it's back online.",
      who: "Hosting provider / developer",
      severity: Severity.CRITICAL,
      evidence: { status: http.status },
    });
  }
  if (ssl.days != null && ssl.days <= 14) {
    findings.push({
      category: "SSL",
      fingerprint: "ssl-expiring",
      title: "Your website's secure connection will expire soon.",
      meaning: "After it expires, visitors may see a security warning in their browser and some may leave.",
      action: `Renew your SSL certificate — ${ssl.days} days left. Many hosts renew this automatically, so check with your host first.`,
      who: "Hosting provider or developer",
      severity: ssl.days <= 7 ? Severity.CRITICAL : Severity.WARNING,
      evidence: { days: ssl.days, expiresAt: ssl.expiresAt },
    });
  }
  if (domain.expiresAt) {
    const d = daysUntil(domain.expiresAt);
    if (d != null && d <= 14) {
      findings.push({
        category: "Domain",
        fingerprint: "domain-expiring",
        title: "Your website domain is expiring soon.",
        meaning: "If the domain expires, your website and email could stop working entirely.",
        action: `Renew your domain before it expires — ${d} days left. This is usually done at your domain registrar.`,
        who: "Domain registrar / developer",
        severity: d <= 7 ? Severity.CRITICAL : Severity.IMPORTANT,
        evidence: { days: d, registrar: domain.registrar },
      });
    }
  }
  if (http.noindex) {
    findings.push({
      category: "SEO",
      fingerprint: "seo-noindex",
      title: "Search engines may not find your website correctly.",
      meaning: "Your site could gradually lose visibility and traffic from Google and other search engines.",
      action: "Ask your developer to remove the 'noindex' setting so search engines can list your pages again.",
      who: "Developer / SEO specialist",
      severity: Severity.WARNING,
    });
  }

  await persistProblemsAndIncidents(websiteId, site.organizationId, findings);
  await recomputeWebsiteHealth(websiteId);
}

export async function runAllMonitors() {
  const sites = await prisma.website.findMany({
    where: { monitoringPaused: false },
    select: { id: true },
  });
  for (const s of sites) {
    try {
      await runWebsiteMonitor(s.id);
    } catch (err) {
      console.error("[monitor]", s.id, err);
    }
  }
}

export async function runOrgMonitors(organizationId: string) {
  const sites = await prisma.website.findMany({
    where: { organizationId, monitoringPaused: false },
    select: { id: true },
  });
  for (const s of sites) {
    try {
      await runWebsiteMonitor(s.id);
    } catch (err) {
      console.error("[monitor]", s.id, err);
    }
  }
}
