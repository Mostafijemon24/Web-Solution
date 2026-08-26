import { DataSource } from "@prisma/client";
import { prisma } from "../db";
import { STATUS, writeCreds } from "./secrets";
import { getHostingerHostingWebsites, getHostingerSubscriptions, resolveHostingerToken, subscriptionExpiresAt } from "./hostinger-client";
import { syncHostingerDomains, syncHostingerSubscriptions } from "./hostinger-sync";

export async function connectHosting(organizationId: string, input: { provider?: string; apiToken?: string }) {
  const provider = (input.provider || "hostinger").toLowerCase();
  if (provider !== "hostinger") {
    return { ok: false, status: STATUS.ERROR, detail: `No documented adapter for ${provider}. Hostinger API is the supported provider.` };
  }
  if (input.apiToken) await writeCreds(organizationId, "hosting", { apiToken: input.apiToken, provider });
  const token = await resolveHostingerToken(organizationId);
  if (!token) {
    await prisma.integration.update({
      where: { organizationId_key: { organizationId, key: "hosting" } },
      data: { status: STATUS.NOT_CONFIGURED, lastError: "NOT CONFIGURED" },
    });
    return { ok: false, status: STATUS.NOT_CONFIGURED, detail: "HOSTINGER_API_TOKEN is required." };
  }
  const result = await getHostingerSubscriptions(token);
  if (!result.ok) {
    await prisma.integration.update({
      where: { organizationId_key: { organizationId, key: "hosting" } },
      data: { status: result.code === "AUTH REQUIRED" || result.code === "FORBIDDEN" ? STATUS.REAUTH : STATUS.ERROR, lastTestAt: new Date(), lastError: result.code },
    });
    return { ok: false, status: result.code === "AUTH REQUIRED" ? STATUS.REAUTH : STATUS.ERROR, detail: result.code };
  }
  const websites = await getHostingerHostingWebsites(token);
  await prisma.integration.update({
    where: { organizationId_key: { organizationId, key: "hosting" } },
    data: {
      status: STATUS.CONNECTED,
      lastTestAt: new Date(),
      lastVerifiedAt: new Date(),
      lastError: null,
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
        websites: websites.ok ? websites.data : [],
      },
    },
  });
  await syncHostingerSubscriptions(organizationId).catch(() => undefined);
  await syncHostingerDomains(organizationId).catch(() => undefined);
  return {
    ok: true,
    status: STATUS.CONNECTED,
    detail: `Hostinger returned ${result.data.length} subscription(s)`,
    services: result.data.map((s) => ({
      id: s.id,
      name: s.name,
      status: s.status,
      expiresAt: s.expires_at,
      autoRenew: s.is_auto_renewed,
      plan: s.name,
    })),
  };
}

export async function applyHostingService(organizationId: string, websiteId: string, serviceIdOrName: string) {
  const row = await prisma.integration.findUnique({ where: { organizationId_key: { organizationId, key: "hosting" } } });
  const services =
    ((row?.configJson as { services?: { id?: string; name: string; expiresAt: string | null; autoRenew: boolean; plan?: string; status?: string }[] } | null)?.services) || [];
  const svc = services.find((s) => s.id === serviceIdOrName || s.name === serviceIdOrName);
  if (!svc) return { ok: false, detail: "No Hostinger subscription matched this website." };
  const existing = await prisma.hostingAccount.findUnique({ where: { websiteId } });
  const expiresAt = svc.expiresAt ? new Date(svc.expiresAt) : null;
  const safeExpires = expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null;
  if (!safeExpires && !existing?.lastKnownExpiresAt && !existing?.expiresAt) {
    return { ok: false, detail: "Hostinger API returned no expires_at for this subscription." };
  }
  const now = new Date();
  await prisma.hostingAccount.upsert({
    where: { websiteId },
    create: {
      websiteId,
      provider: "HOSTINGER",
      plan: svc.plan || svc.name,
      serviceName: svc.name,
      subscriptionId: svc.id || null,
      expiresAt: safeExpires,
      lastKnownExpiresAt: safeExpires,
      autoRenew: svc.autoRenew,
      source: DataSource.HOSTINGER_API,
      status: svc.status || "active",
      lastCheckedAt: now,
      lastVerifiedAt: safeExpires ? now : null,
      lastError: safeExpires ? null : "Hostinger API returned no expires_at",
    },
    update: {
      provider: "HOSTINGER",
      plan: svc.plan || svc.name,
      serviceName: svc.name,
      subscriptionId: svc.id || existing?.subscriptionId || null,
      expiresAt: safeExpires ?? existing?.expiresAt ?? undefined,
      lastKnownExpiresAt: safeExpires ?? existing?.lastKnownExpiresAt ?? existing?.expiresAt,
      autoRenew: svc.autoRenew,
      source: DataSource.HOSTINGER_API,
      status: svc.status || "active",
      lastCheckedAt: now,
      lastVerifiedAt: safeExpires ? now : existing?.lastVerifiedAt,
      lastError: safeExpires ? null : "Hostinger API returned no expires_at",
    },
  });
  return {
    ok: true,
    expiresAt: safeExpires || existing?.expiresAt || null,
    source: "HOSTINGER_API",
    note: safeExpires ? "Verified from Hostinger API expires_at" : "Kept last known Hostinger expiration — API returned no expires_at.",
  };
}

export { subscriptionExpiresAt };
