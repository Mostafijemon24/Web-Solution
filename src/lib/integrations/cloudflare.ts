import { env } from "../env";
import { prisma } from "../db";
import { readCreds, STATUS, writeCreds } from "./secrets";

const CF = "https://api.cloudflare.com/client/v4";

async function tokenFor(organizationId: string) {
  const creds = await readCreds(organizationId, "cloudflare");
  return creds.apiToken || env().CLOUDFLARE_API_TOKEN || "";
}

export async function cloudflareVerify(token: string) {
  const res = await fetch(`${CF}/user/tokens/verify`, { headers: { Authorization: `Bearer ${token}` } });
  const data = (await res.json()) as { success?: boolean; errors?: { message?: string }[] };
  if (!res.ok || !data.success) {
    return { ok: false as const, detail: data.errors?.[0]?.message || `Cloudflare ${res.status}` };
  }
  return { ok: true as const, detail: "Cloudflare API token is valid" };
}

export async function listZones(token: string) {
  const res = await fetch(`${CF}/zones?per_page=50`, { headers: { Authorization: `Bearer ${token}` } });
  const data = (await res.json()) as { success?: boolean; result?: { id: string; name: string; status: string }[] };
  if (!res.ok || !data.success) throw new Error("Cloudflare zone listing failed");
  return data.result || [];
}

async function optionalCf(url: string, headers: Record<string, string>) {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function fetchZone(token: string, zoneId: string) {
  const headers = { Authorization: `Bearer ${token}` };
  const zoneRes = await fetch(`${CF}/zones/${zoneId}`, { headers });
  const sslRes = await fetch(`${CF}/zones/${zoneId}/settings/ssl`, { headers });
  const dnsRes = await fetch(`${CF}/zones/${zoneId}/dns_records?per_page=50`, { headers });
  const zone = (await zoneRes.json()) as { success?: boolean; result?: { name: string; status: string } };
  if (!zoneRes.ok || zone.success === false) throw new Error("Cloudflare zone lookup failed");
  const ssl = (await sslRes.json()) as { result?: { value?: string } };
  const dns = (await dnsRes.json()) as { result?: unknown };
  const security = await optionalCf(`${CF}/zones/${zoneId}/security/events?per_page=20`, headers);
  const firewall = security ? null : await optionalCf(`${CF}/zones/${zoneId}/firewall/events?per_page=20`, headers);
  const traffic = await optionalCf(`${CF}/zones/${zoneId}/analytics/dashboard?since=-1440`, headers);
  return {
    name: zone.result?.name || "",
    status: zone.result?.status || "",
    sslMode: ssl.result?.value || null,
    dns: dns.result || [],
    security: security || firewall,
    traffic,
  };
}

export async function connectCloudflare(organizationId: string, apiToken?: string) {
  if (apiToken) await writeCreds(organizationId, "cloudflare", { apiToken });
  const token = await tokenFor(organizationId);
  if (!token) {
    await prisma.integration.update({
      where: { organizationId_key: { organizationId, key: "cloudflare" } },
      data: { status: STATUS.NOT_CONFIGURED, lastError: "Cloudflare API token is required" },
    });
    return { ok: false, status: STATUS.NOT_CONFIGURED, detail: "Cloudflare API token is required" };
  }
  const verified = await cloudflareVerify(token);
  if (!verified.ok) {
    await prisma.integration.update({
      where: { organizationId_key: { organizationId, key: "cloudflare" } },
      data: { status: STATUS.ERROR, lastError: verified.detail, lastTestAt: new Date() },
    });
    return { ok: false, status: STATUS.ERROR, detail: verified.detail };
  }
  const zones = await listZones(token);
  await prisma.integration.update({
    where: { organizationId_key: { organizationId, key: "cloudflare" } },
    data: {
      status: zones.length ? STATUS.CONNECTING : STATUS.CONNECTED,
      lastTestAt: new Date(),
      lastVerifiedAt: new Date(),
      lastError: null,
      configJson: { zones: zones.map((z) => ({ id: z.id, name: z.name, status: z.status })) },
    },
  });
  return { ok: true, status: zones.length ? STATUS.CONNECTING : STATUS.CONNECTED, detail: verified.detail, zones };
}

export async function selectCloudflareZone(organizationId: string, zoneId: string) {
  const token = await tokenFor(organizationId);
  if (!token) return { ok: false, detail: "Cloudflare API token is required" };
  const zone = await fetchZone(token, zoneId);
  await prisma.cloudflareSnapshot.create({
    data: {
      organizationId,
      zoneId,
      zoneName: zone.name,
      status: zone.status,
      sslMode: zone.sslMode,
      payload: { dns: zone.dns, security: zone.security, traffic: zone.traffic } as object,
    },
  });
  await prisma.integration.update({
    where: { organizationId_key: { organizationId, key: "cloudflare" } },
    data: { selectedResource: zoneId, status: STATUS.HEALTHY, lastSyncAt: new Date(), lastVerifiedAt: new Date(), lastError: null },
  });
  return { ok: true, zone };
}
