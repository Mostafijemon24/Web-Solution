import { CheckKind, DataSource, Prisma, Severity, WebsiteStatus } from "@prisma/client";
import { prisma } from "../db";
import { env } from "../env";
import { daysUntil, scoreFromDays, weightsForOrg, computeHealthScore } from "../health/score";
import { openOrUpdateIncident, recoverIncident } from "../incidents/engine";
import {
  classifyDomainExpiry,
  classifyRedirectChain,
  classifySsl,
  expectedHostOf,
  hostnameOf,
  hostingAlertSlot,
  httpErrorKind,
  uptimeAfterCheck,
} from "./classify";
import { dnsChanged, resolveDns, smtpConnect } from "./dns-smtp";
import { probeUrl } from "./probe";
import { runJob } from "./jobs";

async function orgConfig(organizationId: string) {
  return (
    (await prisma.orgMonitorConfig.findUnique({ where: { organizationId } })) || {
      failThreshold: 3,
      recoverThreshold: 3,
      sslWarnDays: 30,
      sslCritDays: 7,
      domainWarnDays: 30,
      domainCritDays: 7,
      hostingWarnDays: 30,
      hostingCritDays: 7,
      agentStaleMinutes: 15,
      pagespeedIntervalHours: 24,
      smtpIntervalMinutes: 30,
    }
  );
}

const ENGINE_FINGERPRINTS = new Set([
  "uptime-down",
  "ssl-expiring",
  "ssl-invalid",
  "domain-expiring",
  "seo-noindex",
  "redirect-loop",
  "redirect-external",
  "dns-changed",
  "dns-failure",
  "smtp-down",
]);

function isManagedFingerprint(fp: string) {
  return ENGINE_FINGERPRINTS.has(fp) || fp.startsWith("hosting-expiring");
}

export async function persistProblemsAndIncidents(
  websiteId: string,
  organizationId: string,
  findings: {
    category: string;
    title: string;
    meaning: string;
    action: string;
    who: string;
    severity: Severity;
    fingerprint: string;
    evidence?: Prisma.InputJsonValue;
  }[],
  opts?: { mergeOnly?: boolean; authoritative?: string[] },
) {
  const open = await prisma.problem.findMany({ where: { websiteId, open: true } });
  const found = new Set(findings.map((f) => f.fingerprint));
  if (!opts?.mergeOnly) {
    const auth = opts?.authoritative ? new Set(opts.authoritative) : null;
    for (const p of open) {
      if (!isManagedFingerprint(p.fingerprint)) continue;
      if (auth && !auth.has(p.fingerprint)) continue;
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

export async function checkHttpAndRedirect(websiteId: string, url: string) {
  const probe = await probeUrl(url);
  const ok = !probe.error && probe.status >= 200 && probe.status < 400;
  const kind = httpErrorKind(probe.error, probe.status);
  await prisma.monitoringCheck.create({
    data: {
      websiteId,
      kind: CheckKind.HTTP,
      ok,
      statusCode: probe.status || null,
      latencyMs: probe.latencyMs,
      message: probe.error || `HTTP ${probe.status}`,
      evidence: { finalUrl: probe.finalUrl, hops: probe.hops, errorType: kind },
    },
  });
  await prisma.monitoringCheck.create({
    data: {
      websiteId,
      kind: CheckKind.UPTIME,
      ok,
      statusCode: probe.status || null,
      latencyMs: probe.latencyMs,
      message: ok ? "Up" : kind,
      evidence: { originalUrl: probe.originalUrl, finalUrl: probe.finalUrl },
    },
  });
  await prisma.performanceCheck.upsert({
    where: { websiteId },
    create: { websiteId, ttfbMs: probe.latencyMs, loadMs: probe.latencyMs, source: "http", lastCheckedAt: new Date() },
    update: { ttfbMs: probe.latencyMs, loadMs: probe.latencyMs, lastCheckedAt: new Date() },
  });
  const noindex = /name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(probe.body);
  const canonical = probe.body.match(/rel=["']canonical["'][^>]*href=["']([^"']+)/i)?.[1] || null;
  await prisma.seoCheck.upsert({
    where: { websiteId },
    create: { websiteId, noindex, canonical, indexable: !noindex, lastCheckedAt: new Date() },
    update: { noindex, canonical, indexable: !noindex, lastCheckedAt: new Date() },
  });
  await prisma.redirectObservation.upsert({
    where: { websiteId },
    create: {
      websiteId,
      originalUrl: probe.originalUrl,
      finalUrl: probe.finalUrl,
      chain: probe.hops,
      hopCount: probe.hops.length,
      loop: probe.classification.kind === "loop",
      external: probe.classification.external,
      lastCheckedAt: new Date(),
    },
    update: {
      originalUrl: probe.originalUrl,
      finalUrl: probe.finalUrl,
      chain: probe.hops,
      hopCount: probe.hops.length,
      loop: probe.classification.kind === "loop",
      external: probe.classification.external,
      lastCheckedAt: new Date(),
    },
  });
  await prisma.monitoringCheck.create({
    data: {
      websiteId,
      kind: CheckKind.REDIRECT,
      ok: !probe.classification.suspicious,
      statusCode: probe.status || null,
      message: probe.classification.kind,
      evidence: { hops: probe.hops, finalUrl: probe.finalUrl },
    },
  });
  return { ok, probe, noindex, kind };
}

export async function checkSsl(websiteId: string, url: string) {
  const host = hostnameOf(url);
  try {
    const tls = await import("tls");
    const inspected = await new Promise<{
      expiresAt: Date | null;
      validFrom: Date | null;
      issuer: string | null;
      subject: string | null;
      mismatch: boolean;
      tlsVersion: string | null;
    }>((resolve, reject) => {
      const socket = tls.connect({ host, port: 443, servername: host, timeout: env().MONITOR_REQUEST_TIMEOUT_MS }, () => {
        const cert = socket.getPeerCertificate();
        const tlsVersion = socket.getProtocol();
        socket.end();
        if (!cert || !cert.valid_to) {
          resolve({ expiresAt: null, validFrom: null, issuer: null, subject: null, mismatch: true, tlsVersion });
          return;
        }
        const alt = String((cert as { subjectaltname?: string }).subjectaltname || "");
        const cn = (cert.subject as { CN?: string } | undefined)?.CN;
        const mismatch = Boolean(host) && !alt.toLowerCase().includes(host.toLowerCase()) && cn?.toLowerCase() !== host.toLowerCase();
        resolve({
          expiresAt: new Date(cert.valid_to),
          validFrom: cert.valid_from ? new Date(cert.valid_from) : null,
          issuer: (cert.issuer as { O?: string; CN?: string } | undefined)?.O || (cert.issuer as { CN?: string } | undefined)?.CN || null,
          subject: cn || host,
          mismatch,
          tlsVersion,
        });
      });
      socket.on("error", reject);
      socket.on("timeout", () => {
        socket.destroy();
        reject(new Error("TLS timeout"));
      });
    });
    const days = daysUntil(inspected.expiresAt);
    const valid = Boolean(inspected.expiresAt) && (days ?? -1) >= 0 && !inspected.mismatch;
    await prisma.certificateRecord.upsert({
      where: { websiteId },
      create: {
        websiteId,
        issuer: inspected.issuer ?? undefined,
        subject: inspected.subject ?? host,
        validFrom: inspected.validFrom ?? undefined,
        expiresAt: inspected.expiresAt ?? undefined,
        valid,
        mismatch: inspected.mismatch,
        tlsVersion: inspected.tlsVersion ?? undefined,
        source: DataSource.API,
        lastCheckedAt: new Date(),
      },
      update: {
        issuer: inspected.issuer ?? undefined,
        subject: inspected.subject ?? host,
        validFrom: inspected.validFrom ?? undefined,
        expiresAt: inspected.expiresAt ?? undefined,
        valid,
        mismatch: inspected.mismatch,
        tlsVersion: inspected.tlsVersion ?? undefined,
        lastCheckedAt: new Date(),
      },
    });
    const band = classifySsl({ daysRemaining: days, valid, mismatch: inspected.mismatch });
    await prisma.monitoringCheck.create({
      data: {
        websiteId,
        kind: CheckKind.SSL,
        ok: band.band === "healthy",
        message: inspected.mismatch ? "Hostname mismatch" : days == null ? "No certificate" : `Expires in ${days} days`,
        evidence: { issuer: inspected.issuer, tlsVersion: inspected.tlsVersion, days },
      },
    });
    if (inspected.expiresAt) {
      const existing = await prisma.renewalItem.findFirst({ where: { websiteId, type: "SSL" } });
      if (existing) await prisma.renewalItem.update({ where: { id: existing.id }, data: { expiresAt: inspected.expiresAt } });
      else await prisma.renewalItem.create({ data: { websiteId, type: "SSL", expiresAt: inspected.expiresAt, source: DataSource.API, provider: inspected.issuer || "Certificate" } });
    }
    return { ok: valid, days, expiresAt: inspected.expiresAt, mismatch: inspected.mismatch, band };
  } catch (err) {
    await prisma.monitoringCheck.create({
      data: { websiteId, kind: CheckKind.SSL, ok: false, message: err instanceof Error ? err.message : "SSL check failed" },
    });
    await prisma.certificateRecord.upsert({
      where: { websiteId },
      create: { websiteId, valid: false, tlsIssue: err instanceof Error ? err.message : "TLS failure", lastCheckedAt: new Date() },
      update: { valid: false, tlsIssue: err instanceof Error ? err.message : "TLS failure", lastCheckedAt: new Date() },
    });
    return { ok: false, days: null, expiresAt: null, mismatch: false, band: classifySsl({ daysRemaining: null, valid: false }) };
  }
}

export async function checkDns(websiteId: string, url: string) {
  try {
    const bundle = await resolveDns(url);
    const prev = await prisma.dnsSnapshot.findFirst({ where: { websiteId }, orderBy: { createdAt: "desc" } });
    const changed = prev ? dnsChanged(prev.records, bundle) : false;
    await prisma.dnsSnapshot.create({
      data: {
        websiteId,
        records: { A: bundle.A, AAAA: bundle.AAAA, CNAME: bundle.CNAME, MX: bundle.MX, NS: bundle.NS, TXT: bundle.TXT },
      },
    });
    await prisma.smtpCheck.upsert({
      where: { websiteId },
      create: {
        websiteId,
        mx: bundle.MX,
        spf: bundle.spf,
        dkim: bundle.dkim,
        dmarc: bundle.dmarc,
        mxHealthy: bundle.MX.length > 0,
        connected: false,
        lastCheckedAt: new Date(),
      },
      update: {
        mx: bundle.MX,
        spf: bundle.spf,
        dkim: bundle.dkim,
        dmarc: bundle.dmarc,
        mxHealthy: bundle.MX.length > 0,
        lastCheckedAt: new Date(),
      },
    });
    await prisma.monitoringCheck.create({
      data: {
        websiteId,
        kind: CheckKind.DNS,
        ok: bundle.A.length > 0 || bundle.AAAA.length > 0 || bundle.CNAME.length > 0,
        message: bundle.A.length ? bundle.A.join(", ") : "No A records",
        evidence: { previous: prev?.records ?? null, current: bundle, changed },
      },
    });
    return { ok: bundle.A.length > 0 || bundle.AAAA.length > 0, bundle, changed, previous: prev?.records ?? null };
  } catch (err) {
    await prisma.monitoringCheck.create({
      data: { websiteId, kind: CheckKind.DNS, ok: false, message: err instanceof Error ? err.message : "DNS failed" },
    });
    return { ok: false, bundle: null, changed: false, previous: null };
  }
}

export async function checkDomain(websiteId: string, url: string) {
  const host = hostnameOf(url);
  try {
    const res = await fetch(`https://rdap.org/domain/${host}`, {
      headers: { Accept: "application/rdap+json" },
      signal: AbortSignal.timeout(env().MONITOR_REQUEST_TIMEOUT_MS),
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
        lastError: expiresAt ? null : "RDAP returned no expiration date",
        lastCheckedAt: new Date(),
      },
      update: {
        registrar,
        expiresAt: expiresAt ?? undefined,
        status: data.status?.[0],
        nameservers: data.nameservers?.map((n) => n.ldhName) ?? [],
        lastError: expiresAt ? null : "RDAP returned no expiration date",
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
        ok: Boolean(expiresAt),
        message: expiresAt ? `Expires ${expiresAt.toISOString().slice(0, 10)}` : "Expiration could not be automatically verified.",
      },
    });
    return { ok: true, expiresAt, registrar, rdapOk: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "RDAP failed";
    await prisma.domainRecord.upsert({
      where: { websiteId },
      create: { websiteId, domain: host, source: DataSource.API, lastError: msg, lastCheckedAt: new Date() },
      update: { lastError: msg, lastCheckedAt: new Date() },
    });
    await prisma.monitoringCheck.create({
      data: { websiteId, kind: CheckKind.DOMAIN, ok: false, message: "Expiration could not be automatically verified." },
    });
    return { ok: false, expiresAt: null, registrar: null, rdapOk: false, error: msg };
  }
}

export async function checkSmtpHealth(websiteId: string, url: string) {
  const host = hostnameOf(url);
  const dns = await import("dns").then((m) => m.promises);
  const mx = await dns.resolveMx(host).catch(() => [] as { exchange: string; priority: number }[]);
  const mxHost = mx.sort((a, b) => a.priority - b.priority)[0]?.exchange;
  let smtpConnectOk: boolean | null = null;
  let tlsOk: boolean | null = null;
  let lastError: string | null = null;
  if (mxHost) {
    const result = await smtpConnect(mxHost);
    smtpConnectOk = result.ok;
    tlsOk = result.tlsOk;
    lastError = result.error || null;
  }
  const row = await prisma.smtpCheck.upsert({
    where: { websiteId },
    create: {
      websiteId,
      mx: mx.map((m) => m.exchange),
      mxHealthy: mx.length > 0,
      smtpConnectOk,
      tlsOk,
      connected: smtpConnectOk === true,
      lastError,
      lastConnectAt: smtpConnectOk != null ? new Date() : undefined,
      lastCheckedAt: new Date(),
    },
    update: {
      mx: mx.map((m) => m.exchange),
      mxHealthy: mx.length > 0,
      smtpConnectOk,
      tlsOk,
      connected: smtpConnectOk === true,
      lastError,
      lastConnectAt: smtpConnectOk != null ? new Date() : undefined,
      lastCheckedAt: new Date(),
    },
  });
  await prisma.monitoringCheck.create({
    data: {
      websiteId,
      kind: CheckKind.SMTP,
      ok: smtpConnectOk === true,
      message: smtpConnectOk === true ? "SMTP banner received" : mxHost ? lastError || "SMTP connect failed" : "No MX records",
    },
  });
  return { mxHealthy: mx.length > 0, smtpConnectOk, tlsOk, credentialsConfigured: row.credentialsConfigured };
}

export async function checkRobots(websiteId: string, url: string) {
  try {
    const u = new URL(url.startsWith("http") ? url : `https://${url}`);
    const res = await fetch(`${u.origin}/robots.txt`, { signal: AbortSignal.timeout(env().MONITOR_REQUEST_TIMEOUT_MS) });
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

export async function checkPageSpeed(websiteId: string, url: string, organizationId: string) {
  const { resolvePagespeedKey, pagespeedReady, runPageSpeed } = await import("../integrations/pagespeed");
  const ready = await pagespeedReady(organizationId);
  if (!ready) {
    await prisma.performanceCheck.upsert({
      where: { websiteId },
      create: { websiteId, source: "http", lastError: "PageSpeed is not configured", lastCheckedAt: new Date() },
      update: { lastError: "PageSpeed is not configured" },
    });
    return { configured: false };
  }
  const cfg = await orgConfig(organizationId);
  const last = await prisma.performanceHistory.findFirst({ where: { websiteId }, orderBy: { capturedAt: "desc" } });
  if (last && Date.now() - last.capturedAt.getTime() < cfg.pagespeedIntervalHours * 3600000) {
    return { configured: true, skipped: true };
  }
  const key = await resolvePagespeedKey(organizationId);
  try {
    const psi = await runPageSpeed(url, key, "mobile");
    await prisma.performanceCheck.upsert({
      where: { websiteId },
      create: {
        websiteId,
        ttfbMs: psi.ttfbMs ?? undefined,
        lcpMs: psi.lcpMs ?? undefined,
        inpMs: psi.inpMs ?? undefined,
        cls: psi.cls ?? undefined,
        fcpMs: psi.fcpMs ?? undefined,
        psiPerformance: psi.performance ?? undefined,
        psiAccessibility: psi.accessibility ?? undefined,
        psiBestPractices: psi.bestPractices ?? undefined,
        psiSeo: psi.seo ?? undefined,
        source: "pagespeed",
        psiCapturedAt: new Date(),
        lastCheckedAt: new Date(),
        lastError: null,
      },
      update: {
        ttfbMs: psi.ttfbMs ?? undefined,
        lcpMs: psi.lcpMs ?? undefined,
        inpMs: psi.inpMs ?? undefined,
        cls: psi.cls ?? undefined,
        fcpMs: psi.fcpMs ?? undefined,
        psiPerformance: psi.performance ?? undefined,
        psiAccessibility: psi.accessibility ?? undefined,
        psiBestPractices: psi.bestPractices ?? undefined,
        psiSeo: psi.seo ?? undefined,
        source: "pagespeed",
        psiCapturedAt: new Date(),
        lastCheckedAt: new Date(),
        lastError: null,
      },
    });
    await prisma.performanceHistory.create({
      data: {
        websiteId,
        strategy: "mobile",
        url,
        performance: psi.performance,
        accessibility: psi.accessibility,
        bestPractices: psi.bestPractices,
        seo: psi.seo,
        lcpMs: psi.lcpMs,
        inpMs: psi.inpMs,
        cls: psi.cls,
        fcpMs: psi.fcpMs,
        ttfbMs: psi.ttfbMs,
      },
    });
    await prisma.monitoringCheck.create({
      data: { websiteId, kind: CheckKind.PERFORMANCE, ok: (psi.performance ?? 0) >= 50, message: `PSI ${psi.performance ?? "—"}` },
    });
    return { configured: true, psi };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "PageSpeed failed";
    await prisma.performanceCheck.upsert({
      where: { websiteId },
      create: { websiteId, source: "pagespeed", lastError: msg, lastCheckedAt: new Date() },
      update: { lastError: msg, lastCheckedAt: new Date() },
    });
    return { configured: true, error: msg };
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
      incidents: { where: { status: { in: ["DETECTED", "INVESTIGATING", "ACKNOWLEDGED"] } } },
      malwareEvents: { where: { open: true } },
      malwareScans: { orderBy: { createdAt: "desc" }, take: 1 },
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
  const backupAgeDays = site.backups[0] ? Math.ceil((Date.now() - site.backups[0].takenAt.getTime()) / 86400000) : null;
  const malwareScanned = Boolean(site.malwareScans[0]?.completedAt);
  const parts = [
    { key: "availability" as const, label: "Availability", score: latestHttp?.ok === false ? 15 : latestHttp?.ok ? 99 : 50, weight: weights.availability },
    {
      key: "security" as const,
      label: "Security",
      score: site.malwareEvents.length
        ? 20
        : site.fileChanges.length
          ? 45
          : malwareScanned
            ? 90
            : 55,
      weight: weights.security,
    },
    {
      key: "performance" as const,
      label: "Performance",
      score: site.performance?.psiPerformance ?? ((site.performance?.loadMs ?? 2000) > 4000 ? 60 : site.performance?.loadMs ? 90 : 50),
      weight: weights.performance,
    },
    { key: "seo" as const, label: "SEO", score: site.seo?.lastCheckedAt ? (site.seo.noindex ? 55 : 90) : 50, weight: weights.seo },
    { key: "ssl" as const, label: "SSL", score: site.certificate?.lastCheckedAt ? scoreFromDays(sslDays, 30, 7) : 50, weight: weights.ssl },
    { key: "domain" as const, label: "Domain", score: site.domain?.expiresAt ? scoreFromDays(domainDays, 30, 7) : 50, weight: weights.domain },
    {
      key: "email" as const,
      label: "Email",
      score: site.smtp?.smtpConnectOk === true ? 95 : site.smtp?.smtpConnectOk === false ? 35 : site.smtp?.mxHealthy ? 70 : 50,
      weight: weights.email,
    },
    { key: "backup" as const, label: "Backups", score: backupAgeDays == null ? 50 : backupAgeDays > 7 ? 45 : 95, weight: weights.backup },
  ];
  const critical = site.incidents.some((i) => i.severity === Severity.CRITICAL);
  const score = computeHealthScore(parts, critical);
  let status: WebsiteStatus = WebsiteStatus.NOT_MONITORED;
  if (site.monitoringPaused) status = WebsiteStatus.PAUSED;
  else if (latestHttp) {
    if (latestHttp.ok === false || critical) status = WebsiteStatus.CRITICAL;
    else if (score < 50) status = WebsiteStatus.CRITICAL;
    else if (score < 75) status = WebsiteStatus.IMPORTANT;
    else if (score < 90) status = WebsiteStatus.ATTENTION;
    else status = WebsiteStatus.HEALTHY;
  }
  await prisma.healthScore.create({
    data: { websiteId, score, breakdown: parts, reason: critical ? "Held back by an open critical incident." : "Computed from latest checks." },
  });
  await prisma.website.update({
    where: { id: websiteId },
    data: { healthScore: score, status, lastCheckedAt: new Date() },
  });
  return { score, status, parts };
}

export async function runWebsiteMonitor(websiteId: string, opts?: { includeSlow?: boolean }) {
  const site = await prisma.website.findUnique({ where: { id: websiteId } });
  if (!site || site.monitoringPaused) return;
  const cfg = await orgConfig(site.organizationId);
  const maintenance = site.maintenanceUntil && site.maintenanceUntil > new Date();

  const http = await checkHttpAndRedirect(websiteId, site.url);
  const downOpen = await prisma.problem.findFirst({ where: { websiteId, fingerprint: "uptime-down", open: true } });
  const uptime = uptimeAfterCheck({
    consecutiveFail: site.consecutiveFail,
    consecutiveOk: site.consecutiveOk,
    currentlyDown: Boolean(downOpen),
    thisOk: http.ok,
    failThreshold: cfg.failThreshold,
    recoverThreshold: cfg.recoverThreshold,
  });
  await prisma.website.update({
    where: { id: websiteId },
    data: { consecutiveFail: uptime.consecutiveFail, consecutiveOk: uptime.consecutiveOk, expectedHost: expectedHostOf(site.url) },
  });

  const ssl = await checkSsl(websiteId, site.url);
  const dns = await checkDns(websiteId, site.url);
  await checkRobots(websiteId, site.url);

  const findings: Parameters<typeof persistProblemsAndIncidents>[2] = [];
  if (uptime.decision === "offline") {
    findings.push({
      category: "Availability",
      fingerprint: "uptime-down",
      title: "Your website is currently unavailable.",
      meaning: "Visitors may not be able to access your website or place orders right now.",
      action: "Check your hosting or server status, or contact your developer. We'll keep checking and let you know the moment it's back online.",
      who: "Hosting provider / developer",
      severity: Severity.CRITICAL,
      evidence: { status: http.probe.status, errorType: http.kind, consecutiveFail: uptime.consecutiveFail },
    });
  }
  const redir = http.probe.classification;
  if (redir.kind === "loop" || redir.kind === "too_many") {
    findings.push({
      category: "Redirect",
      fingerprint: "redirect-loop",
      title: "Your website is stuck in a redirect loop.",
      meaning: "Browsers cannot load the page because it keeps redirecting.",
      action: "Ask your developer to inspect redirect rules (.htaccess, WordPress site URL, CDN).",
      who: "Developer",
      severity: Severity.CRITICAL,
      evidence: { hops: http.probe.hops, finalUrl: http.probe.finalUrl },
    });
  } else if (redir.external && redir.suspicious) {
    findings.push({
      category: "Redirect",
      fingerprint: "redirect-external",
      title: "Your website is redirecting to a different domain.",
      meaning: "Visitors may be sent to a site you do not control — this is often a hijack.",
      action: "Check DNS, WordPress site URL, and recently changed plugins immediately.",
      who: "Developer / security",
      severity: Severity.CRITICAL,
      evidence: { originalUrl: http.probe.originalUrl, finalUrl: http.probe.finalUrl, hops: http.probe.hops },
    });
  }
  if (ssl.mismatch || ssl.band.band === "invalid") {
    findings.push({
      category: "SSL",
      fingerprint: "ssl-invalid",
      title: "Your website's secure connection is invalid.",
      meaning: "Browsers will warn visitors and some will leave.",
      action: "Install a certificate that matches this hostname, or fix the TLS handshake.",
      who: "Hosting provider or developer",
      severity: Severity.CRITICAL,
      evidence: { mismatch: ssl.mismatch },
    });
  } else if (ssl.days != null && ssl.days <= cfg.sslWarnDays) {
    findings.push({
      category: "SSL",
      fingerprint: "ssl-expiring",
      title: ssl.days < 0 ? "Your website's secure connection has expired." : "Your website's secure connection will expire soon.",
      meaning: "After it expires, visitors may see a security warning in their browser and some may leave.",
      action: `Renew your SSL certificate — ${ssl.days} days left.`,
      who: "Hosting provider or developer",
      severity: ssl.days <= cfg.sslCritDays ? Severity.CRITICAL : Severity.WARNING,
      evidence: { days: ssl.days, expiresAt: ssl.expiresAt },
    });
  }
  if (dns.changed && dns.previous) {
    findings.push({
      category: "DNS",
      fingerprint: "dns-changed",
      title: "DNS records for this website changed.",
      meaning: "Nameservers or addresses are different from the last snapshot.",
      action: "Confirm the change was expected. Unexpected DNS changes can hijack the site.",
      who: "Domain / DNS administrator",
      severity: Severity.IMPORTANT,
      evidence: { previous: dns.previous as object, current: dns.bundle as object },
    });
  }
  if (!dns.ok) {
    findings.push({
      category: "DNS",
      fingerprint: "dns-failure",
      title: "This website's domain is not resolving.",
      meaning: "Visitors cannot look up the site address.",
      action: "Check nameservers and A/AAAA records at the registrar.",
      who: "Domain / DNS administrator",
      severity: Severity.CRITICAL,
    });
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

  if (opts?.includeSlow) {
    const domain = await checkDomain(websiteId, site.url);
    const stored = domain.expiresAt || (await prisma.domainRecord.findUnique({ where: { websiteId } }))?.expiresAt || null;
    const classified = classifyDomainExpiry({
      daysRemaining: daysUntil(stored),
      rdapOk: domain.rdapOk,
      warnDays: cfg.domainWarnDays,
      critDays: cfg.domainCritDays,
    });
    if (classified.severity) {
      findings.push({
        category: "Domain",
        fingerprint: "domain-expiring",
        title: classified.band === "expired" ? "Your website domain has expired." : "Your website domain is expiring soon.",
        meaning: "If the domain expires, your website and email could stop working entirely.",
        action: stored ? `Renew your domain — ${daysUntil(stored)} days left.` : "Verify the expiry date with your registrar. Automatic lookup could not confirm it.",
        who: "Domain registrar / developer",
        severity: classified.severity,
        evidence: { registrar: domain.registrar, source: domain.rdapOk ? "RDAP" : "unavailable" },
      });
    }
    const smtp = await checkSmtpHealth(websiteId, site.url);
    if (smtp.smtpConnectOk === false) {
      findings.push({
        category: "SMTP",
        fingerprint: "smtp-down",
        title: "This domain's mail server is not accepting connections.",
        meaning: "Email for the domain may not be delivered.",
        action: "Check MX records and the mail host. MX existing is not the same as SMTP working.",
        who: "Email / hosting provider",
        severity: Severity.IMPORTANT,
        evidence: { mxHealthy: smtp.mxHealthy, smtpConnectOk: smtp.smtpConnectOk },
      });
    }
    await checkPageSpeed(websiteId, site.url, site.organizationId);
  }

  const authoritative = [
    "uptime-down",
    "redirect-loop",
    "redirect-external",
    "ssl-expiring",
    "ssl-invalid",
    "dns-changed",
    "dns-failure",
    "seo-noindex",
    ...(opts?.includeSlow ? ["domain-expiring", "smtp-down"] : []),
  ];
  if (!maintenance) {
    await persistProblemsAndIncidents(websiteId, site.organizationId, findings, { authoritative });
  } else if (uptime.decision === "offline" || (redir.external && redir.suspicious)) {
    await persistProblemsAndIncidents(
      websiteId,
      site.organizationId,
      findings.filter((f) => f.fingerprint === "uptime-down" || f.fingerprint === "redirect-external"),
      { authoritative: ["uptime-down", "redirect-external"] },
    );
  }
  await recomputeWebsiteHealth(websiteId);
}

export async function runHostingAlerts() {
  const accounts = await prisma.hostingAccount.findMany({ include: { website: true } });
  for (const h of accounts) {
    if (!h.expiresAt || h.website.monitoringPaused) continue;
    const days = daysUntil(h.expiresAt);
    const slot = hostingAlertSlot(days);
    if (!slot) continue;
    const fingerprint = `hosting-expiring-${slot}`;
    await persistProblemsAndIncidents(h.websiteId, h.website.organizationId, [
      {
        category: "Hosting",
        fingerprint,
        title: days != null && days < 0 ? "Hosting for this website has expired." : `Hosting for this website expires in ${days} days.`,
        meaning: "If hosting lapses, the website can go offline.",
        action: "Renew with the hosting provider. This date is from the source shown on the website.",
        who: "Hosting provider",
        severity: days != null && days <= 7 ? Severity.CRITICAL : Severity.WARNING,
        evidence: { expiresAt: h.expiresAt, source: h.source, provider: h.provider },
      },
    ], { mergeOnly: true });
  }
}

export async function markStaleAgents() {
  const staleBefore = new Date(Date.now() - 15 * 60 * 1000);
  await prisma.websiteConnection.updateMany({
    where: {
      revokedAt: null,
      handshakeAt: { not: null },
      lastHeartbeatAt: { lt: staleBefore },
      agentStatus: { in: ["CONNECTED", "DEGRADED"] },
    },
    data: { agentStatus: "STALE" },
  });
}

export async function runAllMonitors(opts?: { includeSlow?: boolean }) {
  const sites = await prisma.website.findMany({ where: { monitoringPaused: false }, select: { id: true } });
  for (const s of sites) {
    try {
      await runJob("website-health-check", s.id, () => runWebsiteMonitor(s.id, opts));
    } catch (err) {
      console.error("[monitor]", s.id, err);
    }
  }
}

export async function runSlowMonitors() {
  await runAllMonitors({ includeSlow: true });
  await runJob("hosting-expiry-check", null, () => runHostingAlerts());
  await markStaleAgents();
}

export async function runOrgMonitors(organizationId: string) {
  const sites = await prisma.website.findMany({
    where: { organizationId, monitoringPaused: false },
    select: { id: true },
  });
  for (const s of sites) {
    try {
      await runWebsiteMonitor(s.id, { includeSlow: true });
    } catch (err) {
      console.error("[monitor]", s.id, err);
    }
  }
}
