import { DataSource } from "@prisma/client";
import { prisma } from "../db";
import { readCreds, STATUS, writeCreds } from "./secrets";

const HOSTINGER = "https://developers.hostinger.com";

type HostingProvider = {
  key: string;
  connect: (token: string) => Promise<{ ok: boolean; detail: string; services?: { name: string; expiresAt: string | null; autoRenew: boolean; plan?: string }[] }>;
};

async function hostingerConnect(token: string) {
  const res = await fetch(`${HOSTINGER}/api/billing/v1/subscriptions`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  if (res.status === 401 || res.status === 403) return { ok: false, detail: "Hostinger API token was rejected" };
  if (!res.ok) return { ok: false, detail: `Hostinger API ${res.status}` };
  const data = (await res.json()) as
    | { data?: { name?: string; expires_at?: string | null; is_auto_renewed?: boolean; status?: string }[] }
    | { name?: string; expires_at?: string | null; is_auto_renewed?: boolean }[];
  const rows = Array.isArray(data) ? data : data.data || [];
  return {
    ok: true,
    detail: `Hostinger returned ${rows.length} subscription(s)`,
    services: rows.map((s) => ({
      name: s.name || "Hostinger service",
      expiresAt: s.expires_at || null,
      autoRenew: Boolean(s.is_auto_renewed),
      plan: s.name,
    })),
  };
}

const providers: Record<string, HostingProvider> = {
  hostinger: { key: "hostinger", connect: hostingerConnect },
};

export async function connectHosting(organizationId: string, input: { provider?: string; apiToken?: string }) {
  const provider = (input.provider || "hostinger").toLowerCase();
  if (input.apiToken) await writeCreds(organizationId, "hosting", { apiToken: input.apiToken, provider });
  const creds = await readCreds(organizationId, "hosting");
  const token = creds.apiToken || "";
  if (!token) {
    await prisma.integration.update({
      where: { organizationId_key: { organizationId, key: "hosting" } },
      data: { status: STATUS.NOT_CONFIGURED, lastError: "Hosting API token is required, or use a manual renewal date." },
    });
    return { ok: false, status: STATUS.NOT_CONFIGURED, detail: "Hosting API token is required, or enter a manual expiration date." };
  }
  const adapter = providers[provider];
  if (!adapter) {
    return { ok: false, status: STATUS.ERROR, detail: `No documented adapter for ${provider}. Use a manual expiration date.` };
  }
  const result = await adapter.connect(token);
  await prisma.integration.update({
    where: { organizationId_key: { organizationId, key: "hosting" } },
    data: {
      status: result.ok ? STATUS.CONNECTED : STATUS.ERROR,
      lastTestAt: new Date(),
      lastVerifiedAt: result.ok ? new Date() : null,
      lastError: result.ok ? null : result.detail,
      configJson: { provider, services: result.services || [] },
    },
  });
  return { ...result, status: result.ok ? STATUS.CONNECTED : STATUS.ERROR };
}

export async function applyHostingService(organizationId: string, websiteId: string, serviceName: string) {
  const row = await prisma.integration.findUnique({ where: { organizationId_key: { organizationId, key: "hosting" } } });
  const services = ((row?.configJson as { services?: { name: string; expiresAt: string | null; autoRenew: boolean; plan?: string }[] } | null)?.services) || [];
  const svc = services.find((s) => s.name === serviceName) || services[0];
  if (!svc) return { ok: false, detail: "No Hostinger subscription matched this website." };
  const expiresAt = svc.expiresAt ? new Date(svc.expiresAt) : null;
  await prisma.hostingAccount.upsert({
    where: { websiteId },
    create: {
      websiteId,
      provider: "Hostinger",
      plan: svc.plan || svc.name,
      expiresAt,
      autoRenew: svc.autoRenew,
      source: expiresAt ? DataSource.API : DataSource.MANUAL,
      status: expiresAt ? "Verified" : "Manual",
      lastCheckedAt: new Date(),
      lastVerifiedAt: expiresAt ? new Date() : null,
    },
    update: {
      provider: "Hostinger",
      plan: svc.plan || svc.name,
      expiresAt,
      autoRenew: svc.autoRenew,
      source: expiresAt ? DataSource.API : DataSource.MANUAL,
      status: expiresAt ? "Verified" : "Manual",
      lastCheckedAt: new Date(),
      lastVerifiedAt: expiresAt ? new Date() : null,
    },
  });
  return { ok: true, expiresAt, source: expiresAt ? "API" : "Manual", note: expiresAt ? "Verified" : "Hostinger did not return an expiration date — keep a manual date." };
}
