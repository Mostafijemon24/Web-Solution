import { env } from "../env";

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
};

export function pagespeedConfigured() {
  return Boolean(env().PAGESPEED_API_KEY);
}

function metricMs(audit: Record<string, { numericValue?: number } | undefined>, id: string) {
  const v = audit[id]?.numericValue;
  return typeof v === "number" ? Math.round(v) : null;
}

export async function runPageSpeed(url: string): Promise<PsiResult> {
  const key = env().PAGESPEED_API_KEY;
  if (!key) throw new Error("PageSpeed API key is not configured");
  const target = url.startsWith("http") ? url : `https://${url}`;
  const cats = ["PERFORMANCE", "ACCESSIBILITY", "BEST_PRACTICES", "SEO"];
  const u = new URL("https://www.googleapis.com/pagespeedonline/v5/runPagespeed");
  u.searchParams.set("url", target);
  u.searchParams.set("key", key);
  u.searchParams.set("strategy", "mobile");
  for (const c of cats) u.searchParams.append("category", c);
  const res = await fetch(u, { signal: AbortSignal.timeout(env().MONITOR_REQUEST_TIMEOUT_MS + 45000) });
  if (!res.ok) throw new Error(`PageSpeed ${res.status}`);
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
  };
}
