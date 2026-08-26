import { describe, expect, it } from "vitest";
import { passwordMeetsPolicy, passwordStrength, slugify, sha256 } from "@/lib/crypto";
import { computeHealthScore } from "@/lib/health/score";
import { hasRole } from "@/lib/rbac";

describe("password policy", () => {
  it("rejects weak passwords", () => {
    expect(passwordMeetsPolicy("short")).toBe(false);
    expect(passwordMeetsPolicy("nouppercase1!")).toBe(false);
    expect(passwordMeetsPolicy("ChangeMe!123")).toBe(true);
  });
  it("scores strength", () => {
    expect(passwordStrength("ChangeMe!123").label).toBe("Strong");
  });
});

describe("health score", () => {
  it("weights categories and caps on critical incidents", () => {
    const parts = [
      { key: "availability" as const, label: "Availability", score: 99, weight: 25 },
      { key: "security" as const, label: "Security", score: 99, weight: 20 },
      { key: "performance" as const, label: "Performance", score: 99, weight: 15 },
      { key: "seo" as const, label: "SEO", score: 99, weight: 15 },
      { key: "ssl" as const, label: "SSL", score: 99, weight: 10 },
      { key: "domain" as const, label: "Domain", score: 99, weight: 5 },
      { key: "email" as const, label: "Email", score: 99, weight: 5 },
      { key: "backup" as const, label: "Backup", score: 99, weight: 5 },
    ];
    expect(computeHealthScore(parts, false)).toBe(99);
    expect(computeHealthScore(parts, true)).toBeLessThanOrEqual(55);
  });
});

describe("rbac", () => {
  it("viewers cannot manage websites", () => {
    expect(hasRole("VIEWER", ["OWNER", "ADMIN"])).toBe(false);
    expect(hasRole("OWNER", ["OWNER", "ADMIN"])).toBe(true);
  });
});

describe("crypto", () => {
  it("hashes deterministically", () => {
    expect(sha256("a")).toBe(sha256("a"));
    expect(slugify("Mostafij Web Agency")).toBe("mostafij-web-agency");
  });
});
