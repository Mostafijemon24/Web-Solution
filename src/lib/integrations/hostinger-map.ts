import { registrableDomainOf } from "../monitoring/domain-name";
import type { HostingerHostingWebsite, HostingerPortfolioDomain, HostingerSubscription } from "./hostinger-client";
import { classifyHostingSubscriptions } from "./hostinger-client";

export type DomainSource = "HOSTINGER_API" | "RDAP" | "UNKNOWN";
export type HostingSource = "HOSTINGER_API" | "MANUAL" | "UNKNOWN";

export function domainSourcePriority(opts: { inHostingerPortfolio: boolean; rdapOk: boolean }): DomainSource {
  if (opts.inHostingerPortfolio) return "HOSTINGER_API";
  if (opts.rdapOk) return "RDAP";
  return "UNKNOWN";
}

export function hostingSourcePriority(opts: { providerIsHostinger: boolean; apiAvailable: boolean }): HostingSource | "PROVIDER ERROR" {
  if (!opts.providerIsHostinger) return "UNKNOWN";
  if (!opts.apiAvailable) return "PROVIDER ERROR";
  return "HOSTINGER_API";
}

export function matchPortfolioDomain(
  websiteUrlOrHost: string,
  portfolio: HostingerPortfolioDomain[],
): HostingerPortfolioDomain | null {
  const registrable = registrableDomainOf(websiteUrlOrHost);
  if (!registrable) return null;
  return portfolio.find((d) => d.domain === registrable) || null;
}

export function matchHostingWebsite(
  websiteUrlOrHost: string,
  websites: HostingerHostingWebsite[],
): HostingerHostingWebsite | null {
  const registrable = registrableDomainOf(websiteUrlOrHost);
  if (!registrable) return null;
  return (
    websites.find((w) => w.domain === registrable) ||
    websites.find((w) => w.parent_domain === registrable) ||
    null
  );
}

/**
 * Website ≠ Hostinger subscription.
 * Only auto-map when the website is on a Hostinger hosting vhost AND exactly one
 * non-domain subscription exists, or an explicit subscriptionId is already stored.
 */
export function pickHostingSubscription(opts: {
  explicitSubscriptionId?: string | null;
  hostedOnHostinger: boolean;
  subscriptions: HostingerSubscription[];
  portfolioDomains: string[];
}): { subscription: HostingerSubscription | null; reason: "explicit" | "unique" | "unmapped" | "not-hostinger" } {
  const hostingSubs = classifyHostingSubscriptions(opts.subscriptions, opts.portfolioDomains);
  if (opts.explicitSubscriptionId) {
    const hit = hostingSubs.find((s) => s.id === opts.explicitSubscriptionId) || opts.subscriptions.find((s) => s.id === opts.explicitSubscriptionId);
    if (hit) return { subscription: hit, reason: "explicit" };
  }
  if (!opts.hostedOnHostinger) return { subscription: null, reason: "not-hostinger" };
  if (hostingSubs.length === 1) return { subscription: hostingSubs[0], reason: "unique" };
  return { subscription: null, reason: "unmapped" };
}

export function detectRenewal(previous: Date | null | undefined, next: Date | null | undefined): boolean {
  if (!previous || !next) return false;
  return next.getTime() - previous.getTime() >= 24 * 60 * 60 * 1000;
}

export function expiryDiscrepancy(portfolio: Date | null, renewal: Date | null): boolean {
  if (!portfolio || !renewal) return false;
  return portfolio.toISOString().slice(0, 10) !== renewal.toISOString().slice(0, 10);
}

export function keepLastKnownExpiresAt(opts: {
  apiOk: boolean;
  incoming: Date | null;
  previousExpiresAt: Date | null | undefined;
  previousLastKnown: Date | null | undefined;
}): Date | null {
  if (opts.apiOk && opts.incoming) return opts.incoming;
  return opts.previousLastKnown || opts.previousExpiresAt || null;
}

export function keepExpiresAtOnFailure(opts: {
  apiOk: boolean;
  incoming: Date | null;
  previous: Date | null | undefined;
}): Date | null {
  if (opts.incoming) return opts.incoming;
  return opts.previous ?? null;
}

export function domainExpiryFingerprint(websiteId: string, domain: string, threshold: string): string {
  return `domain-expiring-${websiteId}-${domain}-${threshold}`;
}

export function hostingExpiryFingerprint(websiteId: string, subscriptionId: string, threshold: string): string {
  return `hosting-expiring-${websiteId}-${subscriptionId}-${threshold}`;
}

export function dataSourceLabel(source: string | null | undefined): string {
  switch (source) {
    case "HOSTINGER_API":
      return "Hostinger API";
    case "RDAP":
      return "RDAP";
    case "UNKNOWN":
      return "UNKNOWN";
    case "MANUAL":
      return "Manual";
    case "API":
      return "API";
    case "IMPORTED":
      return "Imported";
    case "AGENT":
      return "Agent";
    default:
      return source || "UNKNOWN";
  }
}

export function isLiveApiSource(source: string | null | undefined): boolean {
  return source === "HOSTINGER_API" || source === "RDAP" || source === "API";
}

/** Presentation only. Does not change expiration dates or Hostinger mapping. */
export function hostingUiState(h?: {
  status?: string | null;
  lastError?: string | null;
  expiresAt?: Date | null;
} | null): { label: string; k: string; dated: boolean } {
  if (!h) return { label: "Not Configured", k: "gray", dated: false };
  const status = (h.status || "").toUpperCase().replace(/[-\s]/g, "_");
  const err = (h.lastError || "").toUpperCase().replace(/[-\s]/g, "_");
  if (status === "UNMAPPED") return { label: "Needs Mapping", k: "warn", dated: false };
  if (status === "AUTH_REQUIRED" || status === "REAUTH") return { label: "Auth Required", k: "gray", dated: false };
  if (status === "FORBIDDEN") return { label: "Forbidden", k: "gray", dated: false };
  if (status === "RATE_LIMITED") return { label: "Rate Limited", k: "gray", dated: false };
  if (status === "PROVIDER_TIMEOUT" || status === "TIMEOUT") return { label: "Provider Timeout", k: "gray", dated: false };
  if (status === "PROVIDER_ERROR") return { label: "Provider Error", k: "gray", dated: false };
  if (status === "NOT_CONFIGURED") return { label: "Not Configured", k: "gray", dated: false };
  if (h.expiresAt) return { label: "dated", k: "ok", dated: true };
  if (err.includes("AUTH_REQUIRED") || err.includes("REAUTH")) return { label: "Auth Required", k: "gray", dated: false };
  if (err.includes("FORBIDDEN")) return { label: "Forbidden", k: "gray", dated: false };
  if (err.includes("RATE_LIMITED")) return { label: "Rate Limited", k: "gray", dated: false };
  if (err.includes("TIMEOUT")) return { label: "Provider Timeout", k: "gray", dated: false };
  if (err.includes("PROVIDER_ERROR")) return { label: "Provider Error", k: "gray", dated: false };
  if (status === "UNKNOWN" || !status) return { label: "Unknown", k: "gray", dated: false };
  return { label: "Unknown", k: "gray", dated: false };
}
