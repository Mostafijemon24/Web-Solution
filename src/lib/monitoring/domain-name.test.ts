import { describe, expect, it } from "vitest";
import { registrableDomainOf, requestedHostnameOf } from "./domain-name";

describe("registrable domain (Public Suffix List)", () => {
  it("strips www and app subdomains on .com", () => {
    expect(registrableDomainOf("www.example.com")).toBe("example.com");
    expect(registrableDomainOf("app.example.com")).toBe("example.com");
    expect(registrableDomainOf("https://www.example.com/path")).toBe("example.com");
  });

  it("maps a SaaS hostname to the registrable domain", () => {
    expect(requestedHostnameOf("https://websolution.avonixai.com/wpsite/")).toBe("websolution.avonixai.com");
    expect(registrableDomainOf("websolution.avonixai.com")).toBe("avonixai.com");
  });

  it("handles multi-level public suffixes without last-two-labels logic", () => {
    expect(registrableDomainOf("example.co.uk")).toBe("example.co.uk");
    expect(registrableDomainOf("sub.example.co.uk")).toBe("example.co.uk");
    expect(registrableDomainOf("www.example.com.au")).toBe("example.com.au");
    expect(registrableDomainOf("shop.example.com.au")).toBe("example.com.au");
  });

  it("does not invent a domain for IPs or localhost", () => {
    expect(registrableDomainOf("127.0.0.1")).toBeNull();
    expect(registrableDomainOf("localhost")).toBeNull();
    expect(registrableDomainOf("site.local")).toBeNull();
  });
});
