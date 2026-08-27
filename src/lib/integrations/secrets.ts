import { prisma } from "../db";
import { decryptSecret, encryptSecret } from "../crypto";

export type Creds = Record<string, string>;

export async function readCreds(organizationId: string, key: string): Promise<Creds> {
  const row = await prisma.integration.findUnique({ where: { organizationId_key: { organizationId, key } } });
  if (!row?.credentialsEnc) return {};
  try {
    return JSON.parse(decryptSecret(row.credentialsEnc)) as Creds;
  } catch {
    return {};
  }
}

function cleanedCreds(creds: Creds): Creds {
  const cleaned: Creds = {};
  for (const [k, v] of Object.entries(creds)) {
    if (v) cleaned[k] = v;
  }
  return cleaned;
}

export async function writeCreds(organizationId: string, key: string, creds: Creds) {
  const prev = await readCreds(organizationId, key);
  const merged = { ...prev, ...cleanedCreds(creds) };
  await prisma.integration.update({
    where: { organizationId_key: { organizationId, key } },
    data: { credentialsEnc: encryptSecret(JSON.stringify(merged)) },
  });
}

export async function replaceCreds(organizationId: string, key: string, creds: Creds) {
  const cleaned = cleanedCreds(creds);
  await prisma.integration.update({
    where: { organizationId_key: { organizationId, key } },
    data: { credentialsEnc: Object.keys(cleaned).length ? encryptSecret(JSON.stringify(cleaned)) : null },
  });
}

export async function clearCreds(organizationId: string, key: string) {
  await prisma.integration.update({
    where: { organizationId_key: { organizationId, key } },
    data: {
      credentialsEnc: null,
      selectedResource: null,
      configJson: undefined,
      status: "not_configured",
      lastError: null,
      lastVerifiedAt: null,
    },
  });
}

export function maskSecret(value?: string | null) {
  if (!value) return "";
  if (value.length < 8) return "••••";
  return `${value.slice(0, 4)}••••${value.slice(-2)}`;
}

export const STATUS = {
  NOT_CONFIGURED: "not_configured",
  CONNECTING: "connecting",
  CONNECTED: "connected",
  HEALTHY: "healthy",
  DEGRADED: "degraded",
  ERROR: "error",
  EXPIRED: "expired",
  REAUTH: "reauth_required",
} as const;

export function publicStatusLabel(status: string) {
  switch (status) {
    case STATUS.HEALTHY:
      return "Healthy";
    case STATUS.CONNECTED:
      return "Connected";
    case STATUS.CONNECTING:
      return "Connecting";
    case STATUS.DEGRADED:
      return "Degraded";
    case STATUS.ERROR:
      return "Connection Failed";
    case STATUS.EXPIRED:
      return "Expired";
    case STATUS.REAUTH:
      return "Reauthorization Required";
    default:
      return "Not Configured";
  }
}

export function isPositiveStatus(status: string) {
  return status === STATUS.CONNECTED || status === STATUS.HEALTHY;
}
