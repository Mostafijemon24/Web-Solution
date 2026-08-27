import { describe, expect, it } from "vitest";
import { isViewerRestrictedPath, portfolioSummary } from "./ui-copy";

describe("portfolioSummary", () => {
  it("uses live counts and never hardcodes a site total", () => {
    expect(portfolioSummary({ total: 2, healthy: 0, attention: 0, critical: 2, notmon: 0 })).toBe(
      "2 websites require immediate attention.",
    );
    expect(portfolioSummary({ total: 1, healthy: 0, attention: 0, critical: 1, notmon: 0 })).toBe(
      "1 website requires immediate attention.",
    );
    expect(portfolioSummary({ total: 4, healthy: 3, attention: 1, critical: 0, notmon: 0 })).toBe(
      "1 website requires attention.",
    );
    expect(portfolioSummary({ total: 3, healthy: 3, attention: 0, critical: 0, notmon: 0 })).toBe(
      "Your portfolio is healthy.",
    );
    expect(portfolioSummary({ total: 2, healthy: 0, attention: 0, critical: 0, notmon: 2 })).toBe(
      "No websites are currently being monitored.",
    );
  });
});

describe("isViewerRestrictedPath", () => {
  it("blocks admin surfaces without touching billing or websites list", () => {
    expect(isViewerRestrictedPath("/security")).toBe(true);
    expect(isViewerRestrictedPath("/team")).toBe(true);
    expect(isViewerRestrictedPath("/integrations")).toBe(true);
    expect(isViewerRestrictedPath("/websites/new")).toBe(true);
    expect(isViewerRestrictedPath("/billing")).toBe(false);
    expect(isViewerRestrictedPath("/websites")).toBe(false);
    expect(isViewerRestrictedPath("/dashboard")).toBe(false);
  });
});
