import { env } from "../env";
import { PROVIDER_TIMEOUT_MS, ProviderTimeoutError, isTimeoutError, withDeadline } from "../monitoring/timeouts";
import { readCreds } from "./secrets";

export const HOSTINGER_API_BASE = "https://developers.hostinger.com";

export type HostingerFailureCode =
  | "AUTH REQUIRED"
  | "FORBIDDEN"
  | "RATE LIMITED"
  | "PROVIDER ERROR"
  | "PROVIDER TIMEOUT"
  | "NOT CONFIGURED"
  | "NOT FOUND";

export type HostingerOk<T> = {
  ok: true;
  status: number;
  durationMs: number;
  data: T;
};

export type HostingerErr = {
  ok: false;
  status: number;
  durationMs: number;
  code: HostingerFailureCode;
  detail: string;
};

export type HostingerResult<T> = HostingerOk<T> | HostingerErr;

export type HostingerSubscription = {
  id: string;
  name: string;
  status: string;
  created_at: string | null;
  expires_at: string | null;
  next_billing_at: string | null;
  is_auto_renewed: boolean;
};

export type HostingerPortfolioDomain = {
  id: string | null;
  domain: string;
  status: string | null;
  created_at: string | null;
  expires_at: string | null;
};

export type HostingerRenewalInfo = {
  expires_at: string | null;
  raw: Record<string, unknown>;
};

export type HostingerHostingWebsite = {
  domain: string | null;
  parent_domain: string | null;
  username: string | null;
  order_id: string | null;
  is_enabled: boolean | null;
};

export function mapHostingerHttpStatus(status: number): HostingerFailureCode {
  if (status === 401) return "AUTH REQUIRED";
  if (status === 403) return "FORBIDDEN";
  if (status === 404) return "NOT FOUND";
  if (status === 429) return "RATE LIMITED";
  if (status >= 500) return "PROVIDER ERROR";
  if (status >= 400) return "PROVIDER ERROR";
  return "PROVIDER ERROR";
}

/** Parse an official Hostinger datetime. Returns null — never an estimated date. */
export function parseHostingerDate(value: unknown): Date | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string" && typeof value !== "number") return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

/**
 * Source of truth for Hostinger hosting expiration is expires_at only.
 * next_billing_at is stored separately and is never used as a substitute.
 */
export function subscriptionExpiresAt(row: { expires_at?: unknown; expiresAt?: unknown }): Date | null {
  return parseHostingerDate(row.expires_at ?? row.expiresAt);
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function unwrapList(json: unknown): unknown[] {
  if (Array.isArray(json)) return json;
  const rec = asRecord(json);
  if (!rec) return [];
  if (Array.isArray(rec.data)) return rec.data;
  if (Array.isArray(rec.items)) return rec.items;
  return [];
}

function str(v: unknown): string | null {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
}

function bool(v: unknown): boolean {
  return v === true || v === "true" || v === 1;
}

export function normalizeSubscription(raw: unknown): HostingerSubscription | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const id = str(rec.id);
  if (!id) return null;
  return {
    id,
    name: str(rec.name) || "Hostinger service",
    status: str(rec.status) || "unknown",
    created_at: str(rec.created_at) || str(rec.createdAt),
    expires_at: str(rec.expires_at) || str(rec.expiresAt),
    next_billing_at: str(rec.next_billing_at) || str(rec.nextBillingAt),
    is_auto_renewed: bool(rec.is_auto_renewed ?? rec.isAutoRenewed),
  };
}

export function normalizePortfolioDomain(raw: unknown): HostingerPortfolioDomain | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const domain = (str(rec.domain) || "").toLowerCase();
  if (!domain) return null;
  return {
    id: str(rec.id),
    domain,
    status: str(rec.status),
    created_at: str(rec.created_at) || str(rec.createdAt),
    expires_at: str(rec.expires_at) || str(rec.expiresAt),
  };
}

function pickRenewalExpires(raw: Record<string, unknown>): string | null {
  return (
    str(raw.expires_at) ||
    str(raw.expiresAt) ||
    str(raw.current_expires_at) ||
    str(raw.currentExpiresAt) ||
    str(raw.expiration_date) ||
    str(raw.expirationDate) ||
    null
  );
}

export function normalizeRenewal(json: unknown): HostingerRenewalInfo {
  const rec = asRecord(json) || {};
  const inner = asRecord(rec.data) || rec;
  return { expires_at: pickRenewalExpires(inner), raw: inner };
}

export function normalizeHostingWebsite(raw: unknown): HostingerHostingWebsite | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  return {
    domain: str(rec.domain)?.toLowerCase() || null,
    parent_domain: str(rec.parent_domain)?.toLowerCase() || str(rec.parentDomain)?.toLowerCase() || null,
    username: str(rec.username),
    order_id: str(rec.order_id) || str(rec.orderId),
    is_enabled: rec.is_enabled == null && rec.isEnabled == null ? null : bool(rec.is_enabled ?? rec.isEnabled),
  };
}

export function hostingerTokenConfigured(orgToken?: string | null): boolean {
  return Boolean((orgToken && orgToken.trim()) || env().HOSTINGER_API_TOKEN);
}

/**
 * Org encrypted credential first, then HOSTINGER_API_TOKEN.
 * Never log, return, or persist the resolved value in plaintext.
 */
export async function resolveHostingerToken(organizationId?: string | null): Promise<string | null> {
  if (organizationId) {
    const creds = await readCreds(organizationId, "hosting");
    if (creds.apiToken?.trim()) return creds.apiToken.trim();
  }
  const fromEnv = env().HOSTINGER_API_TOKEN?.trim();
  return fromEnv || null;
}

async function hostingerGet(token: string, path: string): Promise<HostingerResult<unknown>> {
  const started = Date.now();
  try {
    return await withDeadline("hostinger", PROVIDER_TIMEOUT_MS.hostinger, async (signal) => {
      const res = await fetch(`${HOSTINGER_API_BASE}${path}`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        signal,
      });
      const durationMs = Date.now() - started;
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          ok: false as const,
          status: res.status,
          durationMs,
          code: mapHostingerHttpStatus(res.status),
          detail: mapHostingerHttpStatus(res.status),
        };
      }
      return { ok: true as const, status: res.status, durationMs, data: json };
    });
  } catch (err) {
    const durationMs = Date.now() - started;
    if (isTimeoutError(err) || err instanceof ProviderTimeoutError) {
      return { ok: false, status: 0, durationMs, code: "PROVIDER TIMEOUT", detail: "PROVIDER TIMEOUT" };
    }
    return { ok: false, status: 0, durationMs, code: "PROVIDER ERROR", detail: "PROVIDER ERROR" };
  }
}

export async function getHostingerSubscriptions(token: string): Promise<HostingerResult<HostingerSubscription[]>> {
  const res = await hostingerGet(token, "/api/billing/v1/subscriptions");
  if (!res.ok) return res;
  const rows = unwrapList(res.data).map(normalizeSubscription).filter((s): s is HostingerSubscription => Boolean(s));
  return { ok: true, status: res.status, durationMs: res.durationMs, data: rows };
}

export async function getHostingerPortfolio(token: string): Promise<HostingerResult<HostingerPortfolioDomain[]>> {
  const res = await hostingerGet(token, "/api/domains/v1/portfolio");
  if (!res.ok) return res;
  const rows = unwrapList(res.data).map(normalizePortfolioDomain).filter((d): d is HostingerPortfolioDomain => Boolean(d));
  return { ok: true, status: res.status, durationMs: res.durationMs, data: rows };
}

export async function getHostingerDomain(token: string, domain: string): Promise<HostingerResult<HostingerPortfolioDomain>> {
  const res = await hostingerGet(token, `/api/domains/v1/portfolio/${encodeURIComponent(domain)}`);
  if (!res.ok) return res;
  const rec = asRecord(res.data);
  const inner = rec?.data != null ? rec.data : res.data;
  const domainRow = normalizePortfolioDomain(inner);
  if (!domainRow) {
    return { ok: false, status: res.status, durationMs: res.durationMs, code: "PROVIDER ERROR", detail: "Domain payload missing expires_at fields" };
  }
  return { ok: true, status: res.status, durationMs: res.durationMs, data: domainRow };
}

export async function getHostingerDomainRenewal(token: string, domain: string): Promise<HostingerResult<HostingerRenewalInfo>> {
  const res = await hostingerGet(token, `/api/domains/v1/portfolio/${encodeURIComponent(domain)}/renewal`);
  if (!res.ok) return res;
  return { ok: true, status: res.status, durationMs: res.durationMs, data: normalizeRenewal(res.data) };
}

export async function getHostingerHostingWebsites(token: string): Promise<HostingerResult<HostingerHostingWebsite[]>> {
  const res = await hostingerGet(token, "/api/hosting/v1/websites");
  if (!res.ok) return res;
  const rows = unwrapList(res.data).map(normalizeHostingWebsite).filter((w): w is HostingerHostingWebsite => Boolean(w));
  return { ok: true, status: res.status, durationMs: res.durationMs, data: rows };
}

export type HostingerProbe = {
  authentication: HostingerFailureCode | "PASS";
  subscriptions: { status: number; durationMs: number; count: number | null; code?: HostingerFailureCode };
  portfolio: { status: number; durationMs: number; count: number | null; code?: HostingerFailureCode };
  specificDomain: {
    domain: string;
    status: number;
    durationMs: number;
    expiresAt: string | null;
    code?: HostingerFailureCode;
  };
  renewal: {
    domain: string;
    status: number;
    durationMs: number;
    expiresAt: string | null;
    code?: HostingerFailureCode;
  };
  discrepancy: boolean;
  hostingExpiresAt: string | null;
  hostingServiceName: string | null;
};

export async function probeHostingerApi(token: string, verifyDomain = "mostafijemon.com"): Promise<HostingerProbe> {
  const domain = verifyDomain.toLowerCase();
  const subs = await getHostingerSubscriptions(token);
  const portfolio = await getHostingerPortfolio(token);
  const specific = await getHostingerDomain(token, domain);
  const renewal = await getHostingerDomainRenewal(token, domain);

  const auth: HostingerFailureCode | "PASS" = !subs.ok && (subs.code === "AUTH REQUIRED" || subs.code === "FORBIDDEN")
    ? subs.code
    : !subs.ok && subs.code === "NOT CONFIGURED"
      ? "NOT CONFIGURED"
      : subs.ok || portfolio.ok
        ? "PASS"
        : subs.code;

  const hostingSubs = subs.ok
    ? classifyHostingSubscriptions(
        subs.data,
        portfolio.ok ? portfolio.data.map((d) => d.domain) : [],
      )
    : [];
  const hosting = hostingSubs[0];

  const portfolioExpires = specific.ok ? specific.data.expires_at : null;
  const renewalExpires = renewal.ok ? renewal.data.expires_at : null;
  const discrepancy = Boolean(portfolioExpires && renewalExpires && calendarDate(portfolioExpires) !== calendarDate(renewalExpires));

  return {
    authentication: auth,
    subscriptions: {
      status: subs.status,
      durationMs: subs.durationMs,
      count: subs.ok ? subs.data.length : null,
      code: subs.ok ? undefined : subs.code,
    },
    portfolio: {
      status: portfolio.status,
      durationMs: portfolio.durationMs,
      count: portfolio.ok ? portfolio.data.length : null,
      code: portfolio.ok ? undefined : portfolio.code,
    },
    specificDomain: {
      domain,
      status: specific.status,
      durationMs: specific.durationMs,
      expiresAt: portfolioExpires,
      code: specific.ok ? undefined : specific.code,
    },
    renewal: {
      domain,
      status: renewal.status,
      durationMs: renewal.durationMs,
      expiresAt: renewalExpires,
      code: renewal.ok ? undefined : renewal.code,
    },
    discrepancy,
    hostingExpiresAt: hosting?.expires_at || null,
    hostingServiceName: hosting?.name || null,
  };
}

function calendarDate(iso: string): string {
  const d = parseHostingerDate(iso);
  return d ? d.toISOString().slice(0, 10) : iso.slice(0, 10);
}

export function classifyHostingSubscriptions(subs: HostingerSubscription[], portfolioDomains: string[]): HostingerSubscription[] {
  const domains = new Set(portfolioDomains.map((d) => d.toLowerCase()));
  return subs.filter((s) => !domains.has(s.name.trim().toLowerCase()));
}

export function sameCalendarDate(a: Date | null, b: Date | null): boolean {
  if (!a || !b) return false;
  return a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10);
}
