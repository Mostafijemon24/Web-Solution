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
  hostMatchesCertificate,
  hostnameOf,
  hostingAlertSlot,
  httpErrorKind,
  uptimeAfterCheck,
} from "./classify";
import { dnsChanged, resolveDns, smtpConnect } from "./dns-smtp";
import { probeUrl } from "./probe";
import { claimQueuedSlowJobs, enqueueJob, finishJob, runJob, type SlowJobKind } from "./jobs";
import { lookupRdap, isRdapEligibleHost } from "./rdap";
import { recordProviderCheck } from "./observe";
import { PROVIDER_TIMEOUT_MS, isTimeoutError, withDeadline } from "./timeouts";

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
  return ENGINE_FINGERPRINTS.has(fp) || fp.startsWith("hosting-expiring") || fp.startsWith("domain-expiring");
}

function fingerprintCoveredBy(auth: Set<string>, fingerprint: string) {
  return [...auth].some((a) => fingerprint === a || fingerprint.startsWith(`${a}-`));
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
      if (auth && !fingerprintCoveredBy(auth, p.fingerprint)) continue;
      if (!found.has(p.fingerprint)) {
        await prisma.problem.update({ where: { id: p.id }, data: { open: false, resolvedAt: new Date() } });
        await recoverIncident({
          organizationId,
          websiteId,
          category: p.category,
          title: `${p.title.replace(/\.$/, "")} — now resolved.`,
        }).catch((err) => console.error("[recover]", websiteId, p.fingerprint, err));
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
    }).catch((err) => console.error("[incident]", websiteId, f.fingerprint, err));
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
  const head = probe.body.slice(0, 512_000);
  const noindex = /name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(head);
  const canonical = head.match(/rel=["']canonical["'][^>]*href=["']([^"']+)/i)?.[1] || null;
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
  const protocol = (() => {
    try {
      return new URL(url.startsWith("http") ? url : `https://${url}`).protocol;
    } catch {
      return "https:";
    }
  })();
  if (protocol === "http:") {
    return { ok: true, skipped: true as const, days: null, expiresAt: null, mismatch: false, band: classifySsl({ daysRemaining: null }) };
  }
  try {
    const tls = await import("tls");
    let socket: import("tls").TLSSocket | undefined;
    const inspected = await withDeadline("ssl", PROVIDER_TIMEOUT_MS.ssl, () => new Promise<{
      expiresAt: Date | null;
      validFrom: Date | null;
      issuer: string | null;
      subject: string | null;
      mismatch: boolean;
      tlsVersion: string | null;
    }>((resolve, reject) => {
      socket = tls.connect({ host, port: 443, servername: host }, () => {
        const cert = socket!.getPeerCertificate();
        const tlsVersion = socket!.getProtocol();
        socket!.end();
        if (!cert || !cert.valid_to) {
          resolve({ expiresAt: null, validFrom: null, issuer: null, subject: null, mismatch: true, tlsVersion });
          return;
        }
        const alt = String((cert as { subjectaltname?: string }).subjectaltname || "");
        const cn = (cert.subject as { CN?: string } | undefined)?.CN;
        const mismatch = Boolean(host) && !hostMatchesCertificate(host, alt, cn);
        const expiresAt = new Date(cert.valid_to);
        const validFrom = cert.valid_from ? new Date(cert.valid_from) : null;
        resolve({
          expiresAt: Number.isNaN(expiresAt.getTime()) ? null : expiresAt,
          validFrom: validFrom && !Number.isNaN(validFrom.getTime()) ? validFrom : null,
          issuer: (cert.issuer as { O?: string; CN?: string } | undefined)?.O || (cert.issuer as { CN?: string } | undefined)?.CN || null,
          subject: cn || host,
          mismatch,
          tlsVersion,
        });
      });
      socket.on("error", reject);
    }), () => socket?.destroy());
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
    const timedOut = isTimeoutError(err);
    await prisma.monitoringCheck.create({
      data: {
        websiteId,
        kind: CheckKind.SSL,
        ok: false,
        message: timedOut ? "TIMEOUT" : err instanceof Error ? err.message : "SSL check failed",
        evidence: { provider: "ssl", status: timedOut ? "TIMEOUT" : "FAIL", timeout: timedOut },
      },
    });
    if (!timedOut) {
      await prisma.certificateRecord.upsert({
        where: { websiteId },
        create: { websiteId, valid: false, tlsIssue: err instanceof Error ? err.message : "TLS failure", lastCheckedAt: new Date() },
        update: { valid: false, tlsIssue: err instanceof Error ? err.message : "TLS failure", lastCheckedAt: new Date() },
      });
    } else {
      await prisma.certificateRecord.updateMany({
        where: { websiteId },
        data: { tlsIssue: "TIMEOUT", lastCheckedAt: new Date() },
      });
    }
    return { ok: false, skipped: false as const, days: null, expiresAt: null, mismatch: false, band: classifySsl({ daysRemaining: null, valid: timedOut ? undefined : false }), timedOut };
  }
}

export async function checkDns(websiteId: string, url: string) {
  const startedAt = new Date();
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
    const ok = bundle.A.length > 0 || bundle.AAAA.length > 0 || bundle.CNAME.length > 0;
    await recordProviderCheck({
      websiteId,
      kind: CheckKind.DNS,
      provider: "dns",
      startedAt,
      status: ok ? "PASS" : "FAIL",
      message: bundle.A.length ? bundle.A.join(", ") : "No A records",
      evidence: { previous: prev?.records ?? null, current: bundle, changed },
    });
    return { ok: bundle.A.length > 0 || bundle.AAAA.length > 0, bundle, changed, previous: prev?.records ?? null, timedOut: false };
  } catch (err) {
    const timedOut = isTimeoutError(err);
    await recordProviderCheck({
      websiteId,
      kind: CheckKind.DNS,
      provider: "dns",
      startedAt,
      status: timedOut ? "TIMEOUT" : "FAIL",
      message: timedOut ? "TIMEOUT" : err instanceof Error ? err.message : "DNS failed",
    });
    return { ok: false, bundle: null, changed: false, previous: null, timedOut };
  }
}

export async function checkDomain(websiteId: string, url: string) {
  const requestedHostname = hostnameOf(url);
  const startedAt = new Date();
  const previous = await prisma.domainRecord.findUnique({ where: { websiteId } });
  if (previous?.source === DataSource.HOSTINGER_API) {
    await recordProviderCheck({
      websiteId,
      kind: CheckKind.DOMAIN,
      provider: "hostinger",
      startedAt,
      status: "PASS",
      message: previous.expiresAt ? `Expires ${previous.expiresAt.toISOString().slice(0, 10)}` : "Hostinger API is source of truth",
      evidence: { source: "HOSTINGER_API", skippedRdap: true, registrableDomain: previous.registrableDomain },
    });
    return {
      ok: Boolean(previous.expiresAt),
      expiresAt: previous.expiresAt,
      registrar: previous.registrar,
      rdapOk: false,
      source: DataSource.HOSTINGER_API,
      status: "PASS",
      error: previous.lastError,
      requestedHostname: previous.requestedHostname || requestedHostname,
      registrableDomain: previous.registrableDomain,
    };
  }
  const lookup = await lookupRdap(requestedHostname);
  const registrableDomain = lookup.registrableDomain;
  const storedDomain = registrableDomain || requestedHostname;
  const sameDomain = !previous?.registrableDomain || previous.registrableDomain === registrableDomain;
  const expiresAt = lookup.expiresAt || (sameDomain ? previous?.expiresAt : null) || null;
  const registrar = lookup.registrar || (sameDomain ? previous?.registrar : null) || null;
  const source = lookup.expiresAt ? DataSource.RDAP : DataSource.UNKNOWN;
  const lastError =
    lookup.status === "TIMEOUT"
      ? "RDAP timeout / unavailable"
      : lookup.status === "NOT_APPLICABLE"
        ? lookup.error || "RDAP is not applicable for this host"
        : lookup.expiresAt
          ? null
          : lookup.error || "Expiration could not be automatically verified.";
  await prisma.domainRecord.upsert({
    where: { websiteId },
    create: {
      websiteId,
      domain: storedDomain,
      requestedHostname,
      registrableDomain,
      registrar,
      expiresAt: lookup.expiresAt ?? undefined,
      lastKnownExpiresAt: lookup.expiresAt ?? undefined,
      status: lookup.status === "TIMEOUT" || lookup.status === "UNKNOWN" ? "UNKNOWN" : lookup.domainStatus,
      nameservers: lookup.nameservers,
      source,
      lastError,
      lastCheckedAt: new Date(),
      lastVerifiedAt: lookup.expiresAt ? new Date() : undefined,
    },
    update: {
      domain: storedDomain,
      requestedHostname,
      registrableDomain,
      source,
      ...(lookup.registrar ? { registrar: lookup.registrar } : sameDomain ? {} : { registrar: null }),
      ...(lookup.expiresAt
        ? { expiresAt: lookup.expiresAt, lastKnownExpiresAt: lookup.expiresAt, lastVerifiedAt: new Date() }
        : sameDomain
          ? {}
          : { expiresAt: previous?.lastKnownExpiresAt || previous?.expiresAt || null }),
      ...(lookup.nameservers.length ? { nameservers: lookup.nameservers } : {}),
      status: lookup.status === "TIMEOUT" || lookup.status === "UNKNOWN" ? "UNKNOWN" : lookup.domainStatus,
      lastError,
      lastCheckedAt: new Date(),
    },
  });
  if (lookup.expiresAt) {
    const existing = await prisma.renewalItem.findFirst({ where: { websiteId, type: "DOMAIN" } });
    if (existing) await prisma.renewalItem.update({ where: { id: existing.id }, data: { expiresAt: lookup.expiresAt, provider: lookup.registrar ?? undefined, source: DataSource.RDAP } });
    else await prisma.renewalItem.create({ data: { websiteId, type: "DOMAIN", expiresAt: lookup.expiresAt, source: DataSource.RDAP, provider: lookup.registrar ?? "Registrar" } });
  }
  await recordProviderCheck({
    websiteId,
    kind: CheckKind.DOMAIN,
    provider: "rdap",
    startedAt,
    status: lookup.status,
    retryCount: lookup.retryCount,
    message:
      lookup.status === "TIMEOUT"
        ? "RDAP timeout / unavailable"
        : lookup.expiresAt
          ? `Expires ${lookup.expiresAt.toISOString().slice(0, 10)}`
          : "Expiration could not be automatically verified.",
    evidence: {
      source: "RDAP",
      endpoint: lookup.endpoint,
      error: lookup.error,
      requestedHostname,
      registrableDomain,
    },
  });
  return {
    ok: lookup.status === "PASS",
    expiresAt,
    registrar,
    rdapOk: lookup.status === "PASS",
    source,
    status: lookup.status,
    error: lastError,
    requestedHostname,
    registrableDomain,
  };
}

export async function checkSmtpHealth(websiteId: string, url: string) {
  const host = hostnameOf(url);
  const startedAt = new Date();
  const dns = await import("dns").then((m) => m.promises);
  const mx = isRdapEligibleHost(host)
    ? await withDeadline("dns", PROVIDER_TIMEOUT_MS.dns, () => dns.resolveMx(host)).catch(() => [] as { exchange: string; priority: number }[])
    : [];
  const mxHost = mx.sort((a, b) => a.priority - b.priority)[0]?.exchange;
  let smtpConnectOk: boolean | null = null;
  let tlsOk: boolean | null = null;
  let lastError: string | null = null;
  let timedOut = false;
  if (mxHost) {
    const result = await smtpConnect(mxHost, PROVIDER_TIMEOUT_MS.smtp);
    timedOut = Boolean(result.timedOut);
    smtpConnectOk = timedOut ? null : result.ok;
    tlsOk = timedOut ? null : result.tlsOk;
    lastError = result.timedOut ? "TIMEOUT" : result.error || null;
  } else if (!isRdapEligibleHost(host)) {
    lastError = "SMTP connect is not applicable for this host";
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
      lastConnectAt: mxHost ? new Date() : undefined,
      lastCheckedAt: new Date(),
    },
    update: {
      mx: mx.map((m) => m.exchange),
      mxHealthy: mx.length > 0,
      smtpConnectOk,
      tlsOk,
      connected: smtpConnectOk === true,
      lastError,
      lastConnectAt: mxHost ? new Date() : undefined,
      lastCheckedAt: new Date(),
    },
  });
  const smtpStatus = timedOut ? "TIMEOUT" : smtpConnectOk === true ? "PASS" : smtpConnectOk === false ? "FAIL" : mxHost ? "UNKNOWN" : "NOT_APPLICABLE";
  await recordProviderCheck({
    websiteId,
    kind: CheckKind.SMTP,
    provider: "smtp",
    startedAt,
    status: smtpStatus,
    message:
      smtpStatus === "TIMEOUT"
        ? "TIMEOUT"
        : smtpConnectOk === true
          ? "SMTP banner received"
          : mxHost
            ? lastError || "SMTP connect failed"
            : "No MX records",
    evidence: { mxHost, mxCount: mx.length },
  });
  return { mxHealthy: mx.length > 0, smtpConnectOk, tlsOk, credentialsConfigured: row.credentialsConfigured, timedOut, status: smtpStatus };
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
  const { resolvePagespeedKey, pagespeedReady, runPageSpeed, recordPagespeedSuccess } = await import("../integrations/pagespeed");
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
    const mobile = await runPageSpeed(url, key, "mobile", PROVIDER_TIMEOUT_MS.pagespeed);
    let desktop: typeof mobile | null = null;
    try {
      desktop = await runPageSpeed(url, key, "desktop", PROVIDER_TIMEOUT_MS.pagespeed);
    } catch {
      desktop = null;
    }
    await prisma.performanceCheck.upsert({
      where: { websiteId },
      create: {
        websiteId,
        ttfbMs: mobile.ttfbMs ?? undefined,
        lcpMs: mobile.lcpMs ?? undefined,
        inpMs: mobile.inpMs ?? undefined,
        cls: mobile.cls ?? undefined,
        fcpMs: mobile.fcpMs ?? undefined,
        psiPerformance: mobile.performance ?? undefined,
        psiAccessibility: mobile.accessibility ?? undefined,
        psiBestPractices: mobile.bestPractices ?? undefined,
        psiSeo: mobile.seo ?? undefined,
        source: "pagespeed",
        psiCapturedAt: new Date(),
        lastCheckedAt: new Date(),
        lastError: null,
      },
      update: {
        ttfbMs: mobile.ttfbMs ?? undefined,
        lcpMs: mobile.lcpMs ?? undefined,
        inpMs: mobile.inpMs ?? undefined,
        cls: mobile.cls ?? undefined,
        fcpMs: mobile.fcpMs ?? undefined,
        psiPerformance: mobile.performance ?? undefined,
        psiAccessibility: mobile.accessibility ?? undefined,
        psiBestPractices: mobile.bestPractices ?? undefined,
        psiSeo: mobile.seo ?? undefined,
        source: "pagespeed",
        psiCapturedAt: new Date(),
        lastCheckedAt: new Date(),
        lastError: null,
      },
    });
    for (const psi of [mobile, desktop]) {
      if (!psi) continue;
      await prisma.performanceHistory.create({
        data: {
          websiteId,
          strategy: psi.strategy,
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
    }
    await prisma.monitoringCheck.create({
      data: { websiteId, kind: CheckKind.PERFORMANCE, ok: (mobile.performance ?? 0) >= 50, message: `PSI ${mobile.performance ?? "—"}` },
    });
    await recordPagespeedSuccess(organizationId);
    return { configured: true, psi: mobile, desktop };
  } catch (err) {
    const timedOut = isTimeoutError(err);
    const msg = timedOut ? "TIMEOUT" : err instanceof Error ? err.message : "PageSpeed failed";
    await prisma.performanceCheck.upsert({
      where: { websiteId },
      create: { websiteId, source: "pagespeed", lastError: msg, lastCheckedAt: new Date() },
      update: { lastError: msg, lastCheckedAt: new Date() },
    });
    await recordProviderCheck({
      websiteId,
      kind: CheckKind.PERFORMANCE,
      provider: "pagespeed",
      startedAt: new Date(Date.now() - (timedOut ? PROVIDER_TIMEOUT_MS.pagespeed : 0)),
      status: timedOut ? "TIMEOUT" : "FAIL",
      message: msg,
    });
    return { configured: true, error: msg, timedOut };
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
  const agentLive = Boolean(site.connection?.lastHeartbeatAt);
  const parts = [
    { key: "availability" as const, label: "Availability", score: latestHttp?.ok === false ? 15 : latestHttp?.ok ? 99 : 50, weight: weights.availability },
    {
      key: "security" as const,
      label: "Security",
      score: !agentLive
        ? 50
        : site.malwareEvents.length
          ? 20
          : site.fileChanges.length
            ? 45
            : malwareScanned
              ? 90
              : 50,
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
    { key: "backup" as const, label: "Backups", score: !agentLive || backupAgeDays == null ? 50 : backupAgeDays > 7 ? 45 : 95, weight: weights.backup },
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

function domainFindings(
  websiteId: string,
  domain: Awaited<ReturnType<typeof checkDomain>>,
  _cfg: { domainWarnDays: number; domainCritDays: number },
) {
  if (domain.source === DataSource.HOSTINGER_API) return [];
  const stored = domain.expiresAt;
  const days = daysUntil(stored);
  const classified = classifyDomainExpiry({
    daysRemaining: days,
    rdapOk: domain.rdapOk,
  });
  const slot = hostingAlertSlot(days);
  if (!slot || !classified.severity) return [];
  const domainName = domain.registrableDomain || domain.requestedHostname;
  return [
    {
      category: "Domain",
      fingerprint: `domain-expiring-${websiteId}-${domainName}-${slot}`,
      title:
        classified.band === "expired"
          ? "Your website domain has expired."
          : slot === "1"
            ? "Your website domain expires in 1 day."
            : `Your website domain expires in ${days} days.`,
      meaning: "If the domain expires, your website and email could stop working entirely.",
      action: stored ? `Renew your domain — ${days} days left.` : "Verify the expiry date with your registrar. Automatic lookup could not confirm it.",
      who: "Domain registrar / developer",
      severity: classified.severity,
      evidence: {
        registrar: domain.registrar,
        source: domain.rdapOk ? "RDAP" : "UNKNOWN",
        status: domain.status,
        requestedHostname: domain.requestedHostname,
        registrableDomain: domain.registrableDomain,
        slot,
      } as Prisma.InputJsonValue,
    },
  ];
}

function smtpFindings(smtp: Awaited<ReturnType<typeof checkSmtpHealth>>) {
  if (smtp.smtpConnectOk !== false) return [];
  return [
    {
      category: "SMTP",
      fingerprint: "smtp-down",
      title: "This domain's mail server is not accepting connections.",
      meaning: "Email for the domain may not be delivered.",
      action: "Check MX records and the mail host. MX existing is not the same as SMTP working.",
      who: "Email / hosting provider",
      severity: Severity.IMPORTANT,
      evidence: { mxHealthy: smtp.mxHealthy, smtpConnectOk: smtp.smtpConnectOk, status: smtp.status } as Prisma.InputJsonValue,
    },
  ];
}

export async function runWebsiteMonitor(websiteId: string, opts?: { includeSlow?: boolean }) {
  const site = await prisma.website.findUnique({ where: { id: websiteId } });
  if (!site || site.monitoringPaused) return;
  const cfg = await orgConfig(site.organizationId);
  const maintenance = site.maintenanceUntil && site.maintenanceUntil > new Date();

  const http = await checkHttpAndRedirect(websiteId, site.url).catch((err) => {
    console.error("[monitor] http", websiteId, err);
    const hops: { status: number; location: string | null; url: string }[] = [];
    return {
      ok: false,
      probe: {
        originalUrl: site.url,
        finalUrl: site.url,
        hops,
        status: 0,
        latencyMs: 0,
        body: "",
        error: err instanceof Error ? err.message : "HTTP check failed",
        classification: classifyRedirectChain({ originalUrl: site.url, hops, finalUrl: site.url }),
      },
      noindex: false,
      kind: "error",
    };
  });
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
  if (!ssl.skipped && !("timedOut" in ssl && ssl.timedOut) && (ssl.mismatch || ssl.band.band === "invalid")) {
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
  if (!dns.ok && !dns.timedOut) {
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
    const [domainResult, smtpResult] = await Promise.allSettled([
      checkDomain(websiteId, site.url),
      checkSmtpHealth(websiteId, site.url),
    ]);
    if (domainResult.status === "fulfilled") {
      findings.push(...domainFindings(websiteId, domainResult.value, cfg));
    }
    if (smtpResult.status === "fulfilled") {
      findings.push(...smtpFindings(smtpResult.value));
    }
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
    try {
      await persistProblemsAndIncidents(websiteId, site.organizationId, findings, { authoritative });
    } catch (err) {
      console.error("[monitor] persist", websiteId, err);
    }
  } else if (uptime.decision === "offline" || (redir.external && redir.suspicious)) {
    try {
      await persistProblemsAndIncidents(
        websiteId,
        site.organizationId,
        findings.filter((f) => f.fingerprint === "uptime-down" || f.fingerprint === "redirect-external"),
        { authoritative: ["uptime-down", "redirect-external"] },
      );
    } catch (err) {
      console.error("[monitor] persist", websiteId, err);
    }
  }
  try {
    await recomputeWebsiteHealth(websiteId);
  } catch (err) {
    console.error("[monitor] health", websiteId, err);
  }
}

export async function runHostingAlerts() {
  const { emitHostingExpiryAlerts } = await import("../integrations/hostinger-sync");
  const accounts = await prisma.hostingAccount.findMany({ include: { website: true } });
  for (const h of accounts) {
    if (!h.expiresAt || h.website.monitoringPaused) continue;
    const subscriptionId = h.subscriptionId || (h.source === DataSource.MANUAL ? "manual" : "unknown");
    await emitHostingExpiryAlerts({
      websiteId: h.websiteId,
      organizationId: h.website.organizationId,
      subscriptionId,
      expiresAt: h.expiresAt,
      provider: h.provider,
      source: h.source,
      renewed: false,
    });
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

export async function enqueueSlowChecks(websiteId: string) {
  const site = await prisma.website.findUnique({ where: { id: websiteId }, select: { url: true, organizationId: true, monitoringPaused: true } });
  if (!site || site.monitoringPaused) return [];
  const host = hostnameOf(site.url);
  const jobs = [];
  if (isRdapEligibleHost(host)) jobs.push(await enqueueJob("domain-rdap", websiteId));
  if (isRdapEligibleHost(host)) jobs.push(await enqueueJob("smtp-connect", websiteId));
  const { pagespeedReady } = await import("../integrations/pagespeed");
  if (await pagespeedReady(site.organizationId)) jobs.push(await enqueueJob("pagespeed-scan", websiteId));
  return jobs;
}

async function processSlowJob(kind: SlowJobKind, websiteId: string) {
  const site = await prisma.website.findUnique({ where: { id: websiteId } });
  if (!site || site.monitoringPaused) return;
  const cfg = await orgConfig(site.organizationId);
  if (kind === "domain-rdap") {
    const domain = await checkDomain(websiteId, site.url);
    await persistProblemsAndIncidents(websiteId, site.organizationId, domainFindings(websiteId, domain, cfg), { authoritative: ["domain-expiring"] });
    await recomputeWebsiteHealth(websiteId);
    return;
  }
  if (kind === "smtp-connect") {
    const smtp = await checkSmtpHealth(websiteId, site.url);
    await persistProblemsAndIncidents(websiteId, site.organizationId, smtpFindings(smtp), { authoritative: ["smtp-down"] });
    await recomputeWebsiteHealth(websiteId);
    return;
  }
  await checkPageSpeed(websiteId, site.url, site.organizationId);
}

export async function drainSlowJobs(limit = 8) {
  const claimed = await claimQueuedSlowJobs(limit);
  await Promise.all(
    claimed.map(async (job) => {
      const started = Date.now();
      try {
        await processSlowJob(job.kind as SlowJobKind, job.websiteId!);
        await finishJob(job.id, started);
      } catch (err) {
        console.error("[slow-job]", job.kind, job.websiteId, err);
        await finishJob(job.id, started, err instanceof Error ? err.message : "failed");
      }
    }),
  );
  return claimed.length;
}

export async function runAllMonitors(opts?: { includeSlow?: boolean }) {
  const sites = await prisma.website.findMany({ where: { monitoringPaused: false }, select: { id: true } });
  for (const s of sites) {
    try {
      await runJob("website-health-check", s.id, () => runWebsiteMonitor(s.id, { includeSlow: false }));
      if (opts?.includeSlow) await enqueueSlowChecks(s.id);
    } catch (err) {
      console.error("[monitor]", s.id, err);
    }
  }
  if (opts?.includeSlow) await drainSlowJobs(12);
}

export async function runSlowMonitors() {
  const sites = await prisma.website.findMany({ where: { monitoringPaused: false }, select: { id: true } });
  for (const s of sites) {
    try {
      await enqueueSlowChecks(s.id);
    } catch (err) {
      console.error("[slow-enqueue]", s.id, err);
    }
  }
  await drainSlowJobs(20);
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
      await runWebsiteMonitor(s.id, { includeSlow: false });
      await enqueueSlowChecks(s.id);
    } catch (err) {
      console.error("[monitor]", s.id, err);
    }
  }
  void drainSlowJobs(8).catch((err) => console.error("[slow-drain]", err));
}

