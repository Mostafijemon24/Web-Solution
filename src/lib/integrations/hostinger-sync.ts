import { CheckKind, DataSource, Prisma, Severity } from "@prisma/client";
import { prisma } from "../db";
import { env } from "../env";
import { daysUntil } from "../health/score";
import { persistProblemsAndIncidents } from "../monitoring/engine";
import { hostingAlertSlot } from "../monitoring/classify";
import { registrableDomainOf } from "../monitoring/domain-name";
import { recordProviderCheck } from "../monitoring/observe";
import { beat } from "./sync";
import { STATUS } from "./secrets";
import {
  getHostingerDomain,
  getHostingerDomainRenewal,
  getHostingerHostingWebsites,
  getHostingerPortfolio,
  getHostingerSubscriptions,
  parseHostingerDate,
  resolveHostingerToken,
  subscriptionExpiresAt,
  type HostingerFailureCode,
  type HostingerPortfolioDomain,
} from "./hostinger-client";
import {
  detectRenewal,
  domainExpiryFingerprint,
  expiryDiscrepancy,
  hostingExpiryFingerprint,
  keepLastKnownExpiresAt,
  matchHostingWebsite,
  matchPortfolioDomain,
  pickHostingSubscription,
} from "./hostinger-map";

const VERIFY_DOMAIN = "mostafijemon.com";
const APPROACHING_DAYS = 30;

async function orgsWithHostinger(): Promise<string[]> {
  const envToken = env().HOSTINGER_API_TOKEN?.trim();
  const rows = await prisma.integration.findMany({
    where: { key: "hosting" },
    select: { organizationId: true, credentialsEnc: true },
  });
  const ids = new Set<string>();
  for (const row of rows) {
    if (row.credentialsEnc || envToken) ids.add(row.organizationId);
  }
  return [...ids];
}

async function persistFailureOnIntegration(organizationId: string, code: HostingerFailureCode) {
  const row = await prisma.integration.findUnique({
    where: { organizationId_key: { organizationId, key: "hosting" } },
  });
  if (!row) return;
  await prisma.integration.update({
    where: { id: row.id },
    data: {
      status: code === "AUTH REQUIRED" || code === "FORBIDDEN" ? STATUS.REAUTH : STATUS.ERROR,
      lastError: code,
      lastTestAt: new Date(),
    },
  });
}

async function upsertRenewal(opts: {
  websiteId: string;
  type: "DOMAIN" | "HOSTING";
  expiresAt: Date;
  provider: string;
  autoRenew?: boolean;
  source: DataSource;
  status?: string;
}) {
  const existing = await prisma.renewalItem.findFirst({ where: { websiteId: opts.websiteId, type: opts.type } });
  const data = {
    expiresAt: opts.expiresAt,
    provider: opts.provider,
    autoRenew: opts.autoRenew ?? false,
    source: opts.source,
    status: opts.status,
  };
  if (existing) {
    await prisma.renewalItem.update({ where: { id: existing.id }, data });
    return;
  }
  await prisma.renewalItem.create({ data: { websiteId: opts.websiteId, type: opts.type, ...data } });
}

export async function emitDomainExpiryAlerts(opts: {
  websiteId: string;
  organizationId: string;
  domain: string;
  expiresAt: Date | null;
  registrar: string | null;
  source: DataSource;
  renewed: boolean;
}) {
  const days = daysUntil(opts.expiresAt);
  const slot = hostingAlertSlot(days);
  const findings: Parameters<typeof persistProblemsAndIncidents>[2] = [];
  if (slot && opts.expiresAt) {
    findings.push({
      category: "Domain",
      fingerprint: domainExpiryFingerprint(opts.websiteId, opts.domain, slot),
      title:
        slot === "expired"
          ? "Your website domain has expired."
          : slot === "1"
            ? "Your website domain expires in 1 day."
            : `Your website domain expires in ${days} days.`,
      meaning: "If the domain expires, your website and email could stop working entirely.",
      action: `Renew your domain — ${days} days left.`,
      who: "Domain registrar / developer",
      severity: days != null && days <= 7 ? Severity.CRITICAL : Severity.WARNING,
      evidence: {
        registrar: opts.registrar,
        source: opts.source,
        domain: opts.domain,
        expiresAt: opts.expiresAt.toISOString(),
        slot,
        renewed: opts.renewed,
      } as Prisma.InputJsonValue,
    });
  }
  await persistProblemsAndIncidents(opts.websiteId, opts.organizationId, findings, { authoritative: ["domain-expiring"] });
}

export async function emitHostingExpiryAlerts(opts: {
  websiteId: string;
  organizationId: string;
  subscriptionId: string;
  expiresAt: Date | null;
  provider: string;
  source: DataSource;
  renewed: boolean;
}) {
  const days = daysUntil(opts.expiresAt);
  const slot = hostingAlertSlot(days);
  const findings: Parameters<typeof persistProblemsAndIncidents>[2] = [];
  if (slot && opts.expiresAt) {
    findings.push({
      category: "Hosting",
      fingerprint: hostingExpiryFingerprint(opts.websiteId, opts.subscriptionId, slot),
      title: days != null && days < 0 ? "Hosting for this website has expired." : `Hosting for this website expires in ${days} days.`,
      meaning: "If hosting lapses, the website can go offline.",
      action: "Renew with the hosting provider. This date is from the Hostinger API.",
      who: "Hosting provider",
      severity: days != null && days <= 7 ? Severity.CRITICAL : Severity.WARNING,
      evidence: {
        expiresAt: opts.expiresAt.toISOString(),
        source: opts.source,
        provider: opts.provider,
        subscriptionId: opts.subscriptionId,
        slot,
        renewed: opts.renewed,
      } as Prisma.InputJsonValue,
    });
  }
  await persistProblemsAndIncidents(opts.websiteId, opts.organizationId, findings, { authoritative: ["hosting-expiring"] });
}

function toPortfolio(row: { domain: string; hostingerId?: string | null; status?: string | null; expiresAt?: Date | null }): HostingerPortfolioDomain {
  return {
    id: row.hostingerId || null,
    domain: row.domain,
    status: row.status || null,
    created_at: null,
    expires_at: row.expiresAt ? row.expiresAt.toISOString() : null,
  };
}

export async function syncHostingerSubscriptions(organizationId: string, opts?: { approachingOnly?: boolean }) {
  const token = await resolveHostingerToken(organizationId);
  if (!token) {
    await persistFailureOnIntegration(organizationId, "NOT CONFIGURED");
    return { status: "NOT CONFIGURED" as const, count: 0 };
  }
  const result = await getHostingerSubscriptions(token);
  if (!result.ok) {
    await persistFailureOnIntegration(organizationId, result.code);
    const accounts = await prisma.hostingAccount.findMany({
      where: { website: { organizationId }, source: DataSource.HOSTINGER_API },
    });
    for (const account of accounts) {
      await prisma.hostingAccount.update({
        where: { id: account.id },
        data: {
          lastError: result.code,
          lastCheckedAt: new Date(),
          status: result.code,
          expiresAt: account.lastKnownExpiresAt || account.expiresAt,
        },
      });
    }
    return { status: result.code, count: 0 };
  }

  const now = new Date();
  for (const sub of result.data) {
    const expiresAt = subscriptionExpiresAt(sub);
    await prisma.hostingerSubscription.upsert({
      where: { organizationId_subscriptionId: { organizationId, subscriptionId: sub.id } },
      create: {
        organizationId,
        subscriptionId: sub.id,
        name: sub.name,
        status: sub.status,
        createdAtApi: parseHostingerDate(sub.created_at),
        expiresAt,
        nextBillingAt: parseHostingerDate(sub.next_billing_at),
        autoRenew: sub.is_auto_renewed,
        lastVerifiedAt: now,
        lastError: expiresAt ? null : "Hostinger API returned no expires_at",
      },
      update: {
        name: sub.name,
        status: sub.status,
        createdAtApi: parseHostingerDate(sub.created_at),
        expiresAt,
        nextBillingAt: parseHostingerDate(sub.next_billing_at),
        autoRenew: sub.is_auto_renewed,
        lastVerifiedAt: now,
        lastError: expiresAt ? null : "Hostinger API returned no expires_at",
      },
    });
  }

  const portfolio = await prisma.hostingerDomain.findMany({ where: { organizationId }, select: { domain: true } });
  const portfolioDomains = portfolio.map((d) => d.domain);
  const websitesApi = await getHostingerHostingWebsites(token);
  const hostingWebsites = websitesApi.ok ? websitesApi.data : [];

  const sites = await prisma.website.findMany({
    where: { organizationId },
    include: { hosting: true },
  });

  for (const site of sites) {
    const hosted = matchHostingWebsite(site.url, hostingWebsites);
    const pick = pickHostingSubscription({
      explicitSubscriptionId: site.hosting?.subscriptionId,
      hostedOnHostinger: Boolean(hosted),
      subscriptions: result.data,
      portfolioDomains,
    });
    const previous = site.hosting;
    if (opts?.approachingOnly && previous?.expiresAt) {
      const days = daysUntil(previous.expiresAt);
      if (days == null || days > APPROACHING_DAYS) continue;
    }

    if (!hosted && pick.reason === "not-hostinger") continue;

    if (pick.reason === "unmapped" && hosted) {
      await prisma.hostingAccount.upsert({
        where: { websiteId: site.id },
        create: {
          websiteId: site.id,
          provider: "HOSTINGER",
          status: "UNMAPPED",
          source: DataSource.UNKNOWN,
          lastCheckedAt: now,
          lastError: "Multiple Hostinger subscriptions — map this website to a hosting service.",
        },
        update: {
          provider: "HOSTINGER",
          status: "UNMAPPED",
          lastCheckedAt: now,
          lastError: "Multiple Hostinger subscriptions — map this website to a hosting service.",
        },
      });
      continue;
    }

    const sub = pick.subscription;
    if (!sub) continue;

    const incoming = subscriptionExpiresAt(sub);
    const renewed = detectRenewal(previous?.lastKnownExpiresAt || previous?.expiresAt, incoming);
    const lastKnown = keepLastKnownExpiresAt({
      apiOk: Boolean(incoming),
      incoming,
      previousExpiresAt: previous?.expiresAt,
      previousLastKnown: previous?.lastKnownExpiresAt,
    });

    await prisma.hostingAccount.upsert({
      where: { websiteId: site.id },
      create: {
        websiteId: site.id,
        provider: "HOSTINGER",
        plan: sub.name,
        serviceName: sub.name,
        subscriptionId: sub.id,
        expiresAt: incoming,
        lastKnownExpiresAt: lastKnown,
        nextBillingAt: parseHostingerDate(sub.next_billing_at),
        autoRenew: sub.is_auto_renewed,
        status: sub.status,
        source: DataSource.HOSTINGER_API,
        lastError: incoming ? null : "Hostinger API returned no expires_at",
        lastCheckedAt: now,
        lastVerifiedAt: incoming ? now : null,
      },
      update: {
        provider: "HOSTINGER",
        plan: sub.name,
        serviceName: sub.name,
        subscriptionId: sub.id,
        expiresAt: incoming ?? previous?.expiresAt ?? undefined,
        lastKnownExpiresAt: lastKnown,
        nextBillingAt: parseHostingerDate(sub.next_billing_at),
        autoRenew: sub.is_auto_renewed,
        status: sub.status,
        source: DataSource.HOSTINGER_API,
        lastError: incoming ? null : "Hostinger API returned no expires_at",
        lastCheckedAt: now,
        lastVerifiedAt: incoming ? now : previous?.lastVerifiedAt,
      },
    });

    if (incoming || lastKnown) {
      await upsertRenewal({
        websiteId: site.id,
        type: "HOSTING",
        expiresAt: incoming || lastKnown!,
        provider: "HOSTINGER",
        autoRenew: sub.is_auto_renewed,
        source: DataSource.HOSTINGER_API,
        status: renewed ? "RENEWED" : sub.status,
      });
    }

    if (!site.monitoringPaused) {
      await emitHostingExpiryAlerts({
        websiteId: site.id,
        organizationId,
        subscriptionId: sub.id,
        expiresAt: incoming || lastKnown,
        provider: "HOSTINGER",
        source: DataSource.HOSTINGER_API,
        renewed,
      });
    }
  }

  await prisma.integration.updateMany({
    where: { organizationId, key: "hosting" },
    data: {
      status: STATUS.HEALTHY,
      lastError: null,
      lastSyncAt: now,
      lastVerifiedAt: now,
      configJson: {
        provider: "hostinger",
        services: result.data.map((s) => ({
          id: s.id,
          name: s.name,
          status: s.status,
          expiresAt: s.expires_at,
          nextBillingAt: s.next_billing_at,
          autoRenew: s.is_auto_renewed,
        })),
      },
    },
  });

  return { status: "PASS" as const, count: result.data.length };
}

export async function syncHostingerDomains(organizationId: string, opts?: { approachingOnly?: boolean }) {
  const token = await resolveHostingerToken(organizationId);
  if (!token) return { status: "NOT CONFIGURED" as const, count: 0, discrepancy: false };

  const portfolio = await getHostingerPortfolio(token);
  if (!portfolio.ok) {
    await persistFailureOnIntegration(organizationId, portfolio.code);
    const records = await prisma.domainRecord.findMany({
      where: { website: { organizationId }, source: DataSource.HOSTINGER_API },
    });
    for (const rec of records) {
      await prisma.domainRecord.update({
        where: { id: rec.id },
        data: {
          lastError: portfolio.code,
          lastCheckedAt: new Date(),
          status: portfolio.code,
          expiresAt: rec.lastKnownExpiresAt || rec.expiresAt,
        },
      });
    }
    return { status: portfolio.code, count: 0, discrepancy: false };
  }

  const now = new Date();
  for (const domain of portfolio.data) {
    const expiresAt = parseHostingerDate(domain.expires_at);
    await prisma.hostingerDomain.upsert({
      where: { organizationId_domain: { organizationId, domain: domain.domain } },
      create: {
        organizationId,
        hostingerId: domain.id,
        domain: domain.domain,
        status: domain.status,
        createdAtApi: parseHostingerDate(domain.created_at),
        expiresAt,
        lastVerifiedAt: now,
        lastError: expiresAt ? null : "Hostinger API returned no expires_at",
      },
      update: {
        hostingerId: domain.id,
        status: domain.status,
        createdAtApi: parseHostingerDate(domain.created_at),
        expiresAt,
        lastVerifiedAt: now,
        lastError: expiresAt ? null : "Hostinger API returned no expires_at",
      },
    });
  }

  const verifyTargets = new Set<string>([VERIFY_DOMAIN, ...portfolio.data.map((d) => d.domain)]);
  let anyDiscrepancy = false;

  for (const domainName of verifyTargets) {
    const inPortfolio = portfolio.data.some((d) => d.domain === domainName);
    if (!inPortfolio && domainName !== VERIFY_DOMAIN) continue;
    const details = await getHostingerDomain(token, domainName);
    const renewal = await getHostingerDomainRenewal(token, domainName);
    const fromList = portfolio.data.find((d) => d.domain === domainName);
    const portfolioExpires = details.ok ? parseHostingerDate(details.data.expires_at) : parseHostingerDate(fromList?.expires_at);
    const renewalExpires = renewal.ok ? parseHostingerDate(renewal.data.expires_at) : null;
    const discrepancy = expiryDiscrepancy(portfolioExpires, renewalExpires);
    if (discrepancy) anyDiscrepancy = true;
    await prisma.hostingerDomain.upsert({
      where: { organizationId_domain: { organizationId, domain: domainName } },
      create: {
        organizationId,
        hostingerId: details.ok ? details.data.id : null,
        domain: domainName,
        status: details.ok ? details.data.status : "UNKNOWN",
        createdAtApi: details.ok ? parseHostingerDate(details.data.created_at) : null,
        expiresAt: portfolioExpires,
        renewalExpiresAt: renewalExpires,
        discrepancy,
        lastVerifiedAt: now,
        lastError: discrepancy
          ? `DISCREPANCY: portfolio ${portfolioExpires?.toISOString().slice(0, 10) || "none"} ≠ renewal ${renewalExpires?.toISOString().slice(0, 10) || "none"}`
          : details.ok
            ? null
            : details.code,
      },
      update: {
        hostingerId: details.ok ? details.data.id : undefined,
        status: details.ok ? details.data.status : undefined,
        expiresAt: portfolioExpires ?? undefined,
        renewalExpiresAt: renewalExpires,
        discrepancy,
        lastVerifiedAt: details.ok || renewal.ok ? now : undefined,
        lastError: discrepancy
          ? `DISCREPANCY: portfolio ${portfolioExpires?.toISOString().slice(0, 10) || "none"} ≠ renewal ${renewalExpires?.toISOString().slice(0, 10) || "none"}`
          : details.ok
            ? null
            : details.code,
      },
    });
  }

  const cached = await prisma.hostingerDomain.findMany({ where: { organizationId } });
  const sites = await prisma.website.findMany({
    where: { organizationId },
    include: { domain: true },
  });

  for (const site of sites) {
    const hit = matchPortfolioDomain(site.url, cached.map(toPortfolio));
    const previous = site.domain;
    if (opts?.approachingOnly && previous?.expiresAt) {
      const days = daysUntil(previous.expiresAt);
      if (days == null || days > APPROACHING_DAYS) continue;
    }
    if (!hit) continue;

    const cacheRow = cached.find((d) => d.domain === hit.domain);
    const expiresIncoming = parseHostingerDate(hit.expires_at) || cacheRow?.expiresAt || null;
    const renewed = detectRenewal(previous?.lastKnownExpiresAt || previous?.expiresAt, expiresIncoming);
    const lastKnown = keepLastKnownExpiresAt({
      apiOk: Boolean(expiresIncoming),
      incoming: expiresIncoming,
      previousExpiresAt: previous?.expiresAt,
      previousLastKnown: previous?.lastKnownExpiresAt,
    });
    const discrepancy = cacheRow?.discrepancy ?? false;
    const registrable = registrableDomainOf(site.url);

    await prisma.domainRecord.upsert({
      where: { websiteId: site.id },
      create: {
        websiteId: site.id,
        domain: hit.domain,
        requestedHostname: registrable,
        registrableDomain: hit.domain,
        registrar: "Hostinger",
        expiresAt: expiresIncoming,
        lastKnownExpiresAt: lastKnown,
        renewalExpiresAt: cacheRow?.renewalExpiresAt || null,
        expiryDiscrepancy: discrepancy,
        status: hit.status,
        source: DataSource.HOSTINGER_API,
        hostingerDomainId: hit.id || cacheRow?.hostingerId || null,
        lastError: discrepancy
          ? cacheRow?.lastError || "DISCREPANCY between portfolio and renewal expiration"
          : expiresIncoming
            ? null
            : "Hostinger API returned no expires_at",
        lastCheckedAt: now,
        lastVerifiedAt: expiresIncoming ? now : null,
      },
      update: {
        domain: hit.domain,
        requestedHostname: registrable,
        registrableDomain: hit.domain,
        registrar: "Hostinger",
        expiresAt: expiresIncoming ?? previous?.expiresAt ?? undefined,
        lastKnownExpiresAt: lastKnown,
        renewalExpiresAt: cacheRow?.renewalExpiresAt || null,
        expiryDiscrepancy: discrepancy,
        status: hit.status || cacheRow?.status,
        source: DataSource.HOSTINGER_API,
        hostingerDomainId: hit.id || cacheRow?.hostingerId || null,
        lastError: discrepancy
          ? cacheRow?.lastError || "DISCREPANCY between portfolio and renewal expiration"
          : expiresIncoming
            ? null
            : previous?.lastError,
        lastCheckedAt: now,
        lastVerifiedAt: expiresIncoming ? now : previous?.lastVerifiedAt,
      },
    });

    if (expiresIncoming || lastKnown) {
      await upsertRenewal({
        websiteId: site.id,
        type: "DOMAIN",
        expiresAt: expiresIncoming || lastKnown!,
        provider: "Hostinger",
        source: DataSource.HOSTINGER_API,
        status: renewed ? "RENEWED" : discrepancy ? "DISCREPANCY" : hit.status || undefined,
      });
    }

    await recordProviderCheck({
      websiteId: site.id,
      kind: CheckKind.DOMAIN,
      provider: "hostinger",
      startedAt: now,
      status: expiresIncoming ? "PASS" : "UNKNOWN",
      message: expiresIncoming ? `Expires ${expiresIncoming.toISOString().slice(0, 10)}` : "Hostinger API returned no expires_at",
      evidence: {
        source: "HOSTINGER_API",
        domain: hit.domain,
        registrar: "Hostinger",
        discrepancy,
        renewed,
        renewalExpiresAt: cacheRow?.renewalExpiresAt?.toISOString() || null,
      },
    });

    if (!site.monitoringPaused) {
      await emitDomainExpiryAlerts({
        websiteId: site.id,
        organizationId,
        domain: hit.domain,
        expiresAt: expiresIncoming || lastKnown,
        registrar: "Hostinger",
        source: DataSource.HOSTINGER_API,
        renewed,
      });
    }
  }

  return { status: "PASS" as const, count: portfolio.data.length, discrepancy: anyDiscrepancy };
}

export async function runHostingerSubscriptionSync(opts?: { approachingOnly?: boolean }) {
  await beat("hostinger-subscription-sync");
  const results = [];
  for (const organizationId of await orgsWithHostinger()) {
    results.push(await syncHostingerSubscriptions(organizationId, opts));
  }
  return results;
}

export async function runHostingerDomainSync(opts?: { approachingOnly?: boolean }) {
  await beat("hostinger-domain-sync");
  const results = [];
  for (const organizationId of await orgsWithHostinger()) {
    results.push(await syncHostingerDomains(organizationId, opts));
  }
  return results;
}
