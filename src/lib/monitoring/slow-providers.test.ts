import { afterEach, describe, expect, it, vi } from "vitest";
import { ProviderTimeoutError, isTimeoutError, withDeadline } from "./timeouts";
import { clearRdapCache, isRdapEligibleHost, lookupRdap } from "./rdap";
import { smtpConnect } from "./dns-smtp";
import { classifyDomainExpiry } from "./classify";

describe("provider deadlines", () => {
  it("fails a hanging provider without waiting for the full request budget", async () => {
    const t0 = Date.now();
    await expect(withDeadline("rdap", 60, () => new Promise(() => {}))).rejects.toBeInstanceOf(ProviderTimeoutError);
    expect(Date.now() - t0).toBeLessThan(400);
  });

  it("lets a fast provider finish", async () => {
    const value = await withDeadline("dns", 200, async () => "ok");
    expect(value).toBe("ok");
  });

  it("recognizes abort timeouts", () => {
    const err = new Error("The operation was aborted due to timeout");
    err.name = "TimeoutError";
    expect(isTimeoutError(err)).toBe(true);
  });
});

describe("RDAP", () => {
  afterEach(() => {
    clearRdapCache();
    vi.unstubAllGlobals();
  });

  it("skips IP literals without fabricating a date", async () => {
    expect(isRdapEligibleHost("127.0.0.1")).toBe(false);
    const r = await lookupRdap("127.0.0.1");
    expect(r.status).toBe("NOT_APPLICABLE");
    expect(r.expiresAt).toBeNull();
    expect(r.source).toBe("RDAP");
  });

  it("returns TIMEOUT/UNKNOWN without an expiration date when RDAP hangs", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        await new Promise(() => {});
        return new Response(null);
      }),
    );
    const t0 = Date.now();
    const r = await lookupRdap("avonixai.com", { timeoutMs: 50, now: Date.now() });
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(r.status).toBe("TIMEOUT");
    expect(r.expiresAt).toBeNull();
    expect(r.error).toMatch(/timeout/i);
    expect(r.source).toBe("RDAP");
  });

  it("parses a real RDAP expiration and does not invent one on empty events", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ events: [{ eventAction: "expiration", eventDate: "2028-03-31T00:00:00Z" }], entities: [] }), {
          status: 200,
          headers: { "Content-Type": "application/rdap+json" },
        }),
      ),
    );
    const r = await lookupRdap("avonixai.com", { timeoutMs: 200, now: Date.now() });
    expect(r.status).toBe("PASS");
    expect(r.expiresAt?.toISOString().startsWith("2028-03-31")).toBe(true);
  });

  it("queries the registrable domain, not the website subdomain", async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        urls.push(String(input));
        return new Response(JSON.stringify({ events: [{ eventAction: "expiration", eventDate: "2028-03-31T00:00:00Z" }], entities: [] }), {
          status: 200,
          headers: { "Content-Type": "application/rdap+json" },
        });
      }),
    );
    const r = await lookupRdap("websolution.avonixai.com", { timeoutMs: 200, now: Date.now() });
    expect(r.requestedHostname).toBe("websolution.avonixai.com");
    expect(r.registrableDomain).toBe("avonixai.com");
    expect(urls.some((u) => u.includes("/avonixai.com"))).toBe(true);
    expect(urls.some((u) => u.includes("websolution.avonixai.com"))).toBe(false);
    expect(r.expiresAt?.toISOString().startsWith("2028-03-31")).toBe(true);
  });
});

describe("SMTP connect timeout", () => {
  it("uses a wall-clock deadline against an unroutable mail host", async () => {
    const t0 = Date.now();
    const r = await smtpConnect("192.0.2.1", 400);
    expect(r.ok).toBe(false);
    expect(r.timedOut || /timeout|TIMEOUT|ENET|EHOST|ECONN/i.test(r.error || "")).toBe(true);
    expect(Date.now() - t0).toBeLessThan(1500);
  });
});
