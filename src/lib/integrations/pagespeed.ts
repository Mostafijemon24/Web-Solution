import { env } from "../env";
import { prisma } from "../db";
import { readCreds, STATUS, writeCreds } from "./secrets";

export type PsiResult = {
  performance: number | null;
  accessibility: number | null;
  bestPractices: number | null;
  seo: number | null;
  lcpMs: number | null;
  inpMs: number | null;
  cls: number | null;
  fcpMs: number | null;
  ttfbMs: number | null;
  strategy: "mobile" | "desktop";
};

export async function resolvePagespeedKey(organizationId?: string) {
  if (organizationId) {
    const creds = await readCreds(organizationId, "psi");
    if (creds.apiKey) return creds.apiKey;
  }
  return env().PAGESPEED_API_KEY || "";
}

export function pagespeedConfigured() {
  return Boolean(env().PAGESPEED_API_KEY);
}

export async function pagespeedReady(organizationId: string) {
  return Boolean(await resolvePagespeedKey(organizationId));
}

export async function recordPagespeedSuccess(organizationId: string) {
  await prisma.integration.upsert({
    where: { organizationId_key: { organizationId, key: "psi" } },
    create: {
      organizationId,
      key: "psi",
      name: "PageSpeed Insights",
      kind: "Performance",
      status: STATUS.HEALTHY,
      lastTestAt: new Date(),
      lastVerifiedAt: new Date(),
      lastSyncAt: new Date(),
    },
    update: {
      status: STATUS.HEALTHY,
      lastTestAt: new Date(),
      lastVerifiedAt: new Date(),
      lastSyncAt: new Date(),
      lastError: null,
    },
  });
}

function metricMs(audit: Record<string, { numericValue?: number } | undefined>, id: string) {
  const v = audit[id]?.numericValue;
  return typeof v === "number" ? Math.round(v) : null;
}

export async function runPageSpeed(url: string, key: string, strategy: "mobile" | "desktop" = "mobile", timeoutMs = 60_000): Promise<PsiResult> {
  if (!key) throw new Error("PageSpeed API key is not configured");
  const target = url.startsWith("http") ? url : `https://${url}`;
  const cats = ["PERFORMANCE", "ACCESSIBILITY", "BEST_PRACTICES", "SEO"];
  const u = new URL("https://www.googleapis.com/pagespeedonline/v5/runPagespeed");
  u.searchParams.set("url", target);
  u.searchParams.set("key", key);
  u.searchParams.set("strategy", strategy);
  for (const c of cats) u.searchParams.append("category", c);
  const res = await fetch(u, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`PageSpeed ${res.status}${body.includes("API key") ? " — invalid API key" : ""}`);
  }
  const data = (await res.json()) as {
    lighthouseResult?: {
      categories?: Record<string, { score?: number }>;
      audits?: Record<string, { numericValue?: number }>;
    };
  };
  const catsRes = data.lighthouseResult?.categories || {};
  const audits = data.lighthouseResult?.audits || {};
  const score = (k: string) => (typeof catsRes[k]?.score === "number" ? Math.round(catsRes[k]!.score! * 100) : null);
  return {
    performance: score("performance"),
    accessibility: score("accessibility"),
    bestPractices: score("best-practices"),
    seo: score("seo"),
    lcpMs: metricMs(audits, "largest-contentful-paint"),
    inpMs: metricMs(audits, "interaction-to-next-paint") ?? metricMs(audits, "max-potential-fid"),
    cls: typeof audits["cumulative-layout-shift"]?.numericValue === "number" ? audits["cumulative-layout-shift"]!.numericValue! : null,
    fcpMs: metricMs(audits, "first-contentful-paint"),
    ttfbMs: metricMs(audits, "server-response-time"),
    strategy,
  };
}

export async function validatePagespeedKey(apiKey: string) {
  try {
    await runPageSpeed("https://example.com", apiKey, "desktop");
    return { ok: true as const, detail: "PageSpeed Insights accepted the key and returned a scan." };
  } catch (err) {
    return { ok: false as const, detail: err instanceof Error ? err.message.slice(0, 280) : "PageSpeed validation failed" };
  }
}

export async function connectPagespeed(organizationId: string, apiKey?: string) {
  if (apiKey) await writeCreds(organizationId, "psi", { apiKey });
  const key = await resolvePagespeedKey(organizationId);
  if (!key) {
    await prisma.integration.update({
      where: { organizationId_key: { organizationId, key: "psi" } },
      data: { status: STATUS.NOT_CONFIGURED, lastError: "PageSpeed API key is required" },
    });
    return { ok: false, status: STATUS.NOT_CONFIGURED, detail: "PageSpeed API key is required" };
  }
  const result = await validatePagespeedKey(key);
  await prisma.integration.update({
    where: { organizationId_key: { organizationId, key: "psi" } },
    data: {
      status: result.ok ? STATUS.HEALTHY : STATUS.ERROR,
      lastTestAt: new Date(),
      lastVerifiedAt: result.ok ? new Date() : null,
      lastError: result.ok ? null : result.detail,
    },
  });
  return { ...result, status: result.ok ? STATUS.HEALTHY : STATUS.ERROR };
}
