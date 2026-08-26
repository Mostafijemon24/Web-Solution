import { prisma } from "../db";
import { runJob } from "../monitoring/jobs";
import { resolvePagespeedKey, runPageSpeed } from "./pagespeed";
import { STATUS } from "./secrets";
import { refreshAccess, fetchGsc, fetchGa4, detectTrafficAnomaly } from "./google";
import { fetchZone } from "./cloudflare";
import { readCreds } from "./secrets";
import { Severity } from "@prisma/client";
import { openOrUpdateIncident } from "../incidents/engine";

export async function beat(kind: string, meta?: object) {
  await prisma.workerHeartbeat.upsert({
    where: { kind },
    create: { kind, lastBeatAt: new Date(), meta: (meta as object) || undefined },
    update: { lastBeatAt: new Date(), meta: (meta as object) || undefined },
  });
}

export async function syncPageSpeed(organizationId: string) {
  const row = await prisma.integration.findUnique({ where: { organizationId_key: { organizationId, key: "psi" } } });
  if (!row || (row.status !== STATUS.HEALTHY && row.status !== STATUS.CONNECTED)) return;
  const key = await resolvePagespeedKey(organizationId);
  if (!key) return;
  const cfg = await prisma.orgMonitorConfig.findUnique({ where: { organizationId } });
  const intervalMs = (cfg?.pagespeedIntervalHours || 24) * 3600000;
  const sites = await prisma.website.findMany({ where: { organizationId, monitoringPaused: false } });
  for (const site of sites) {
    const latest = await prisma.performanceHistory.findFirst({ where: { websiteId: site.id }, orderBy: { capturedAt: "desc" } });
    if (latest && Date.now() - latest.capturedAt.getTime() < intervalMs) continue;
    await runJob("pagespeed-check", site.id, async () => {
      for (const strategy of ["mobile", "desktop"] as const) {
        const psi = await runPageSpeed(site.url, key, strategy);
        if (strategy === "mobile") {
          await prisma.performanceCheck.upsert({
            where: { websiteId: site.id },
            create: {
              websiteId: site.id,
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
        }
        await prisma.performanceHistory.create({
          data: {
            websiteId: site.id,
            strategy,
            url: site.url,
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
    });
  }
  await prisma.integration.update({ where: { id: row.id }, data: { lastSyncAt: new Date() } });
}

export async function syncSearchConsole(organizationId: string) {
  const row = await prisma.integration.findUnique({ where: { organizationId_key: { organizationId, key: "gsc" } } });
  if (!row?.selectedResource || row.status !== STATUS.HEALTHY) return;
  const access = await refreshAccess(organizationId, "gsc");
  const sample = await fetchGsc(access, row.selectedResource);
  const site = await prisma.website.findFirst({ where: { organizationId, url: { contains: row.selectedResource.replace(/^sc-domain:/, "").replace(/^https?:\/\//, "").replace(/\/$/, "") } } });
  if (!site) return;
  await runJob("search-console-sync", site.id, async () => {
    await prisma.searchConsoleSnapshot.create({
      data: {
        websiteId: site.id,
        clicks: Math.round(sample.clicks),
        impressions: Math.round(sample.impressions),
        ctr: sample.ctr,
        position: sample.position,
        payload: sample as object,
      },
    });
  });
  await prisma.integration.update({ where: { id: row.id }, data: { lastSyncAt: new Date() } });
}

export async function syncAnalytics(organizationId: string) {
  const row = await prisma.integration.findUnique({ where: { organizationId_key: { organizationId, key: "ga4" } } });
  if (!row?.selectedResource || row.status !== STATUS.HEALTHY) return;
  const access = await refreshAccess(organizationId, "ga4");
  const sample = await fetchGa4(access, row.selectedResource);
  const site = await prisma.website.findFirst({ where: { organizationId } });
  if (!site) return;
  await runJob("analytics-sync", site.id, async () => {
    const prev = await prisma.analyticsSnapshot.findFirst({ where: { websiteId: site.id }, orderBy: { capturedAt: "desc" } });
    await prisma.analyticsSnapshot.create({
      data: {
        websiteId: site.id,
        users: sample.users,
        sessions: sample.sessions,
        organic: sample.organic,
        engagement: sample.engagement,
        payload: sample.payload as object,
      },
    });
    const cfg = await prisma.orgMonitorConfig.findUnique({ where: { organizationId } });
    const anomaly = detectTrafficAnomaly(prev || {}, sample, cfg?.analyticsDropPct, cfg?.analyticsSpikePct);
    if (anomaly) {
      await openOrUpdateIncident({
        organizationId,
        websiteId: site.id,
        category: "Analytics",
        title: `Traffic anomaly (${anomaly.kind}) on ${site.name}.`,
        severity: anomaly.severity === "CRITICAL" ? Severity.CRITICAL : Severity.WARNING,
        evidence: anomaly as object,
      });
    }
  });
  await prisma.integration.update({ where: { id: row.id }, data: { lastSyncAt: new Date() } });
}

export async function syncCloudflare(organizationId: string) {
  const row = await prisma.integration.findUnique({ where: { organizationId_key: { organizationId, key: "cloudflare" } } });
  if (!row?.selectedResource || (row.status !== STATUS.HEALTHY && row.status !== STATUS.CONNECTED)) return;
  const creds = await readCreds(organizationId, "cloudflare");
  if (!creds.apiToken) return;
  await runJob("cloudflare-sync", null, async () => {
    const zone = await fetchZone(creds.apiToken, row.selectedResource!);
    await prisma.cloudflareSnapshot.create({
      data: { organizationId, zoneId: row.selectedResource!, zoneName: zone.name, status: zone.status, sslMode: zone.sslMode, payload: { dns: zone.dns, security: zone.security, traffic: zone.traffic } as object },
    });
  });
  await prisma.integration.update({ where: { id: row.id }, data: { lastSyncAt: new Date() } });
}

export async function checkBackupAge(organizationId: string) {
  const cfg = await prisma.orgMonitorConfig.findUnique({ where: { organizationId } });
  const warnH = cfg?.backupWarnHours ?? 24;
  const critH = cfg?.backupCritHours ?? 72;
  const sites = await prisma.website.findMany({ where: { organizationId }, include: { backups: { orderBy: { takenAt: "desc" }, take: 1 } } });
  for (const site of sites) {
    const last = site.backups[0];
    if (!last) continue;
    const ageH = (Date.now() - last.takenAt.getTime()) / 3600000;
    if (ageH > critH || ageH > warnH) {
      await openOrUpdateIncident({
        organizationId,
        websiteId: site.id,
        category: "Backup",
        title: ageH > critH ? `Backup is stale (${Math.round(ageH)}h) on ${site.name}.` : `Backup is older than expected on ${site.name}.`,
        severity: ageH > critH ? Severity.CRITICAL : Severity.WARNING,
        evidence: { ageHours: ageH, takenAt: last.takenAt, provider: last.provider },
      });
    }
  }
}

export async function runIntegrationSyncs() {
  await beat("integration-sync");
  const orgs = await prisma.organization.findMany({ select: { id: true } });
  for (const org of orgs) {
    await syncPageSpeed(org.id).catch((err) => console.error("[sync] psi", err));
    await syncSearchConsole(org.id).catch((err) => console.error("[sync] gsc", err));
    await syncAnalytics(org.id).catch((err) => console.error("[sync] ga4", err));
    await syncCloudflare(org.id).catch((err) => console.error("[sync] cf", err));
    await checkBackupAge(org.id).catch((err) => console.error("[sync] backup", err));
  }
}
