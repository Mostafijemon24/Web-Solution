import { PROVIDER_TIMEOUT_MS, isTimeoutError, withDeadline, anyAbortSignal, type CheckState } from "./timeouts";
import { registrableDomainOf, requestedHostnameOf } from "./domain-name";

export type RdapLookup = {
  status: CheckState;
  source: "RDAP";
  requestedHostname: string;
  registrableDomain: string | null;
  expiresAt: Date | null;
  registrar: string | null;
  nameservers: string[];
  domainStatus: string | null;
  error?: string;
  durationMs: number;
  retryCount: number;
  endpoint?: string;
};

type CacheEntry = { at: number; result: Omit<RdapLookup, "durationMs" | "retryCount"> };
const memoryCache = new Map<string, CacheEntry>();
const SUCCESS_TTL_MS = 6 * 60 * 60 * 1000;
const TIMEOUT_TTL_MS = 15 * 60 * 1000;

const TLD_RDAP: Record<string, (host: string) => string> = {
  com: (h) => `https://rdap.verisign.com/com/v1/domain/${h}`,
  net: (h) => `https://rdap.verisign.com/net/v1/domain/${h}`,
  org: (h) => `https://rdap.publicinterestregistry.org/rdap/domain/${h}`,
};

export function isRdapEligibleHost(host: string) {
  return Boolean(registrableDomainOf(host));
}

function tldEndpoint(host: string) {
  const tld = host.split(".").pop()?.toLowerCase() || "";
  return TLD_RDAP[tld]?.(host) || null;
}

function parseRdap(data: {
  events?: { eventAction: string; eventDate: string }[];
  nameservers?: { ldhName: string }[];
  entities?: { vcardArray?: unknown[] }[];
  status?: string[];
}): { expiresAt: Date | null; registrar: string | null; nameservers: string[]; domainStatus: string | null } {
  const exp = data.events?.find((e) => e.eventAction === "expiration")?.eventDate;
  const expiresAt = exp ? new Date(exp) : null;
  if (expiresAt && Number.isNaN(expiresAt.getTime())) {
    return { expiresAt: null, registrar: null, nameservers: data.nameservers?.map((n) => n.ldhName) ?? [], domainStatus: data.status?.[0] || null };
  }
  const registrar =
    (data.entities?.[0] as { vcardArray?: [string, [string, unknown, unknown, string][]] } | undefined)?.vcardArray?.[1]?.find((v) => v[0] === "fn")?.[3] || null;
  return {
    expiresAt,
    registrar,
    nameservers: data.nameservers?.map((n) => n.ldhName) ?? [],
    domainStatus: data.status?.[0] || null,
  };
}

async function fetchHop(url: string, timeoutMs: number, signal: AbortSignal): Promise<{ status: number; location: string | null; json: unknown | null }> {
  const hop = anyAbortSignal([signal, AbortSignal.timeout(timeoutMs)]);
  const res = await fetch(url, {
    headers: { Accept: "application/rdap+json" },
    redirect: "manual",
    signal: hop,
  });
  const location = res.headers.get("location");
  if (res.status >= 300 && res.status < 400 && location) {
    return { status: res.status, location: new URL(location, url).toString(), json: null };
  }
  if (!res.ok) {
    return { status: res.status, location: null, json: null };
  }
  const json = await res.json().catch(() => null);
  return { status: res.status, location: null, json };
}

async function fetchRdapJson(startUrl: string, signal: AbortSignal, timeoutMs: number): Promise<{ json: unknown; endpoint: string }> {
  let url = startUrl;
  for (let hop = 0; hop < 3; hop++) {
    const result = await fetchHop(url, timeoutMs, signal);
    if (result.json) return { json: result.json, endpoint: url };
    if (result.location) {
      url = result.location;
      continue;
    }
    throw new Error(`RDAP ${result.status}`);
  }
  throw new Error("RDAP redirect limit");
}

function cacheTtl(status: CheckState) {
  return status === "TIMEOUT" || status === "UNKNOWN" ? TIMEOUT_TTL_MS : SUCCESS_TTL_MS;
}

export function clearRdapCache() {
  memoryCache.clear();
}

function emptyLookup(requestedHostname: string, registrableDomain: string | null, extra: Partial<RdapLookup> & Pick<RdapLookup, "status">): RdapLookup {
  return {
    source: "RDAP",
    requestedHostname,
    registrableDomain,
    expiresAt: null,
    registrar: null,
    nameservers: [],
    domainStatus: null,
    durationMs: 0,
    retryCount: 0,
    ...extra,
  };
}

export async function lookupRdap(host: string, opts?: { now?: number; timeoutMs?: number }): Promise<RdapLookup> {
  const started = Date.now();
  const requestedHostname = requestedHostnameOf(host);
  const registrableDomain = registrableDomainOf(requestedHostname);
  if (!registrableDomain) {
    return emptyLookup(requestedHostname, null, {
      status: "NOT_APPLICABLE",
      error: "RDAP is not applicable for this host",
    });
  }
  const now = opts?.now ?? Date.now();
  const cached = memoryCache.get(registrableDomain);
  if (cached && now - cached.at < cacheTtl(cached.result.status)) {
    return {
      ...cached.result,
      requestedHostname,
      registrableDomain,
      durationMs: Date.now() - started,
      retryCount: 0,
    };
  }

  const timeoutMs = opts?.timeoutMs ?? PROVIDER_TIMEOUT_MS.rdap;
  const endpoints = [tldEndpoint(registrableDomain), `https://rdap.org/domain/${registrableDomain}`].filter(Boolean) as string[];
  let retryCount = 0;
  let lastError = "RDAP unavailable";
  let lastStatus: CheckState = "UNKNOWN";
  let lastEndpoint = endpoints[0];

  const tryEndpoint = async (endpoint: string) => {
    const { json, endpoint: used } = await withDeadline("rdap", timeoutMs, (signal) => fetchRdapJson(endpoint, signal, timeoutMs));
    const parsed = parseRdap((json || {}) as Parameters<typeof parseRdap>[0]);
    const result: RdapLookup = {
      status: parsed.expiresAt ? "PASS" : "UNKNOWN",
      source: "RDAP",
      requestedHostname,
      registrableDomain,
      expiresAt: parsed.expiresAt,
      registrar: parsed.registrar,
      nameservers: parsed.nameservers,
      domainStatus: parsed.domainStatus,
      error: parsed.expiresAt ? undefined : "RDAP returned no expiration date",
      durationMs: Date.now() - started,
      retryCount,
      endpoint: used,
    };
    memoryCache.set(registrableDomain, { at: now, result });
    return result;
  };

  for (const endpoint of endpoints) {
    lastEndpoint = endpoint;
    try {
      return await tryEndpoint(endpoint);
    } catch (err) {
      lastStatus = isTimeoutError(err) ? "TIMEOUT" : "UNKNOWN";
      lastError = lastStatus === "TIMEOUT" ? "RDAP timeout / unavailable" : err instanceof Error ? err.message : "RDAP unavailable";
    }
  }

  retryCount = 1;
  await new Promise((r) => setTimeout(r, 400));
  try {
    return await tryEndpoint(lastEndpoint);
  } catch (err) {
    lastStatus = isTimeoutError(err) ? "TIMEOUT" : "UNKNOWN";
    lastError = lastStatus === "TIMEOUT" ? "RDAP timeout / unavailable" : err instanceof Error ? err.message : "RDAP unavailable";
  }

  const failed: RdapLookup = {
    status: lastStatus,
    source: "RDAP",
    requestedHostname,
    registrableDomain,
    expiresAt: null,
    registrar: null,
    nameservers: [],
    domainStatus: null,
    error: lastError,
    durationMs: Date.now() - started,
    retryCount,
  };
  memoryCache.set(registrableDomain, { at: now, result: failed });
  return failed;
}
