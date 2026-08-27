import { describe, expect, it } from "vitest";
import {
  classifyHostingSubscriptions,
  mapHostingerHttpStatus,
  normalizePortfolioDomain,
  normalizeRenewal,
  normalizeSubscription,
  parseHostingerDate,
  sameCalendarDate,
  subscriptionExpiresAt,
} from "@/lib/integrations/hostinger-client";
import {
  detectRenewal,
  domainExpiryFingerprint,
  domainSourcePriority,
  expiryDiscrepancy,
  hostingExpiryFingerprint,
  hostingSourcePriority,
  keepExpiresAtOnFailure,
  keepLastKnownExpiresAt,
  matchHostingWebsite,
  matchPortfolioDomain,
  pickHostingSubscription,
  hostingUiState,
} from "@/lib/integrations/hostinger-map";

describe("Hostinger HTTP mapping", () => {
  it("maps official failure codes without fabricating data", () => {
    expect(mapHostingerHttpStatus(401)).toBe("AUTH REQUIRED");
    expect(mapHostingerHttpStatus(403)).toBe("FORBIDDEN");
    expect(mapHostingerHttpStatus(429)).toBe("RATE LIMITED");
    expect(mapHostingerHttpStatus(500)).toBe("PROVIDER ERROR");
    expect(mapHostingerHttpStatus(503)).toBe("PROVIDER ERROR");
  });
});

describe("Hostinger date parsing", () => {
  it("parses expires_at and never uses next_billing_at as expiration", () => {
    const sub = normalizeSubscription({
      id: "sub_1",
      name: "Business Web Hosting",
      status: "active",
      created_at: "2025-01-01T00:00:00Z",
      expires_at: "2026-09-25T00:00:00Z",
      next_billing_at: "2026-01-01T00:00:00Z",
      is_auto_renewed: true,
    });
    expect(sub?.expires_at).toBe("2026-09-25T00:00:00Z");
    expect(subscriptionExpiresAt(sub! )?.toISOString().startsWith("2026-09-25")).toBe(true);
    expect(subscriptionExpiresAt({ next_billing_at: "2026-01-01T00:00:00Z" } as { expires_at?: unknown })).toBeNull();
    expect(parseHostingerDate("not-a-date")).toBeNull();
    expect(parseHostingerDate(null)).toBeNull();
  });
});

describe("source priority", () => {
  it("uses Hostinger API for Hostinger-registered domains and RDAP otherwise", () => {
    expect(domainSourcePriority({ inHostingerPortfolio: true, rdapOk: true })).toBe("HOSTINGER_API");
    expect(domainSourcePriority({ inHostingerPortfolio: false, rdapOk: true })).toBe("RDAP");
    expect(domainSourcePriority({ inHostingerPortfolio: false, rdapOk: false })).toBe("UNKNOWN");
  });
  it("does not silently fall back hosting dates when Hostinger API is unavailable", () => {
    expect(hostingSourcePriority({ providerIsHostinger: true, apiAvailable: true })).toBe("HOSTINGER_API");
    expect(hostingSourcePriority({ providerIsHostinger: true, apiAvailable: false })).toBe("PROVIDER ERROR");
  });
});

describe("website mapping", () => {
  it("does not assume a Hostinger domain is the hosting service", () => {
    const portfolio = [{ id: "1", domain: "mostafijemon.com", status: "active", created_at: null, expires_at: "2026-09-25T00:00:00Z" }];
    const hostingSites = [{ domain: "mostafijemon.com", parent_domain: null, username: "u", order_id: "9", is_enabled: true }];
    expect(matchPortfolioDomain("https://www.mostafijemon.com", portfolio)?.domain).toBe("mostafijemon.com");
    expect(matchHostingWebsite("https://www.mostafijemon.com", hostingSites)?.domain).toBe("mostafijemon.com");
    const domainSub = { id: "d1", name: "mostafijemon.com", status: "active", created_at: null, expires_at: "2026-09-25T00:00:00Z", next_billing_at: null, is_auto_renewed: false };
    const hostingSub = { id: "h1", name: "Business Web Hosting", status: "active", created_at: null, expires_at: "2026-10-01T00:00:00Z", next_billing_at: null, is_auto_renewed: true };
    const hostingOnly = classifyHostingSubscriptions([domainSub, hostingSub], ["mostafijemon.com"]);
    expect(hostingOnly).toHaveLength(1);
    expect(hostingOnly[0].id).toBe("h1");
  });

  it("does not pick a hosting subscription when multiple exist and none is explicit", () => {
    const pick = pickHostingSubscription({
      hostedOnHostinger: true,
      subscriptions: [
        { id: "a", name: "Plan A", status: "active", created_at: null, expires_at: "2026-01-01T00:00:00Z", next_billing_at: null, is_auto_renewed: false },
        { id: "b", name: "Plan B", status: "active", created_at: null, expires_at: "2026-02-01T00:00:00Z", next_billing_at: null, is_auto_renewed: false },
      ],
      portfolioDomains: ["mostafijemon.com"],
    });
    expect(pick.reason).toBe("unmapped");
    expect(pick.subscription).toBeNull();
  });
});

describe("renewal and discrepancy", () => {
  it("detects a renewed expiration and reports a mismatch", () => {
    expect(detectRenewal(new Date("2026-09-01T00:00:00Z"), new Date("2027-09-01T00:00:00Z"))).toBe(true);
    expect(detectRenewal(new Date("2026-09-01T00:00:00Z"), new Date("2026-09-01T12:00:00Z"))).toBe(false);
    expect(expiryDiscrepancy(new Date("2026-09-25T00:00:00Z"), new Date("2026-09-26T00:00:00Z"))).toBe(true);
    expect(sameCalendarDate(new Date("2026-09-25T08:00:00Z"), new Date("2026-09-25T20:00:00Z"))).toBe(true);
  });
});

describe("API failure keeps last known date", () => {
  it("does not delete or expire on provider error", () => {
    const known = new Date("2026-09-25T00:00:00Z");
    expect(keepExpiresAtOnFailure({ apiOk: false, incoming: null, previous: known })?.toISOString()).toBe(known.toISOString());
    expect(keepLastKnownExpiresAt({ apiOk: false, incoming: null, previousExpiresAt: known, previousLastKnown: known })).toEqual(known);
    expect(keepExpiresAtOnFailure({ apiOk: true, incoming: null, previous: known })?.toISOString()).toBe(known.toISOString());
  });
});

describe("hosting presentation labels", () => {
  it("maps UNMAPPED to Needs Mapping without inventing an expiry date", () => {
    expect(hostingUiState({ status: "UNMAPPED" })).toEqual({ label: "Needs Mapping", k: "warn", dated: false });
    expect(hostingUiState({ status: "NOT_CONFIGURED" })).toEqual({ label: "Not Configured", k: "gray", dated: false });
    expect(hostingUiState({ status: "AUTH_REQUIRED" })).toEqual({ label: "Auth Required", k: "gray", dated: false });
    expect(hostingUiState({ status: "PROVIDER_ERROR" })).toEqual({ label: "Provider Error", k: "gray", dated: false });
    expect(hostingUiState({ status: "FORBIDDEN" })).toEqual({ label: "Forbidden", k: "gray", dated: false });
    expect(hostingUiState({ status: "RATE_LIMITED" })).toEqual({ label: "Rate Limited", k: "gray", dated: false });
    expect(hostingUiState({ status: "PROVIDER_TIMEOUT" })).toEqual({ label: "Provider Timeout", k: "gray", dated: false });
    expect(hostingUiState({ status: "UNKNOWN" })).toEqual({ label: "Unknown", k: "gray", dated: false });
    expect(hostingUiState(null)).toEqual({ label: "Not Configured", k: "gray", dated: false });
    const dated = hostingUiState({ status: "CONNECTED", expiresAt: new Date("2026-10-01T00:00:00Z") });
    expect(dated).toEqual({ label: "dated", k: "ok", dated: true });
    expect(hostingUiState({ status: "CONNECTED", expiresAt: new Date("2026-10-01T00:00:00Z"), lastError: "TIMEOUT" }).dated).toBe(true);
  });
});

describe("deterministic fingerprints", () => {
  it("includes website, domain/subscription and threshold", () => {
    expect(domainExpiryFingerprint("site1", "mostafijemon.com", "30")).toBe("domain-expiring-site1-mostafijemon.com-30");
    expect(hostingExpiryFingerprint("site1", "sub_9", "14")).toBe("hosting-expiring-site1-sub_9-14");
  });
});

describe("renewal payload", () => {
  it("reads expires_at from snake_case or camelCase without inventing a date", () => {
    expect(normalizeRenewal({ expires_at: "2026-09-25T00:00:00Z" }).expires_at).toBe("2026-09-25T00:00:00Z");
    expect(normalizeRenewal({ data: { currentExpiresAt: "2026-09-25T00:00:00Z" } }).expires_at).toBe("2026-09-25T00:00:00Z");
    expect(normalizeRenewal({})).toEqual({ expires_at: null, raw: {} });
    expect(normalizePortfolioDomain({ id: 12, domain: "Mostafijemon.com", status: "active", expires_at: "2026-09-25T00:00:00Z" })?.domain).toBe("mostafijemon.com");
  });
});
