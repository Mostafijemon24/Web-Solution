import { env } from "../env";
import { classifyRedirectChain, type RedirectHop } from "./classify";

export type RedirectProbe = {
  originalUrl: string;
  finalUrl: string;
  hops: RedirectHop[];
  status: number;
  latencyMs: number;
  body: string;
  error?: string;
  classification: ReturnType<typeof classifyRedirectChain>;
};

export async function probeUrl(url: string): Promise<RedirectProbe> {
  const originalUrl = url.startsWith("http") ? url : `https://${url}`;
  const hops: RedirectHop[] = [];
  let current = originalUrl;
  let latencyMs = 0;
  let body = "";
  let status = 0;
  const max = 8;
  const seen = new Set<string>();

  for (let i = 0; i < max; i++) {
    if (seen.has(current)) {
      hops.push({ status: 0, location: null, url: current });
      break;
    }
    seen.add(current);
    const started = Date.now();
    try {
      const res = await fetch(current, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(env().MONITOR_REQUEST_TIMEOUT_MS),
        headers: { "User-Agent": "WebSolutionMonitor/1.0" },
      });
      latencyMs += Date.now() - started;
      status = res.status;
      const location = res.headers.get("location");
      hops.push({ status, location, url: current });
      if (status >= 300 && status < 400 && location) {
        current = new URL(location, current).toString();
        continue;
      }
      body = await res.text().catch(() => "");
      break;
    } catch (err) {
      latencyMs += Date.now() - started;
      return {
        originalUrl,
        finalUrl: current,
        hops,
        status: 0,
        latencyMs,
        body: "",
        error: err instanceof Error ? err.message : "Request failed",
        classification: classifyRedirectChain({ originalUrl, hops, finalUrl: current }),
      };
    }
  }

  const classification = classifyRedirectChain({ originalUrl, hops, finalUrl: current });
  return { originalUrl, finalUrl: current, hops, status, latencyMs, body, classification };
}
