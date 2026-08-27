import { describe, expect, it } from "vitest";
import { scanContent, scanStatus, malwareLabel } from "@/lib/monitoring/malware";
import { detectTrafficAnomaly, isGoogleIntegrationKey, scopesFor } from "@/lib/integrations/google";
import { isGmailOAuthCreds } from "@/lib/integrations/smtp";
import { publicStatusLabel, STATUS, isPositiveStatus } from "@/lib/integrations/secrets";
import { hostingAlertSlot } from "@/lib/monitoring/classify";

describe("malware layers", () => {
  it("detects the controlled test fixture without executing it", () => {
    const hits = scanContent("wp-content/uploads/ws-malware-test.txt", "harmless WS-MALWARE-TEST-FIXTURE marker");
    expect(hits.some((h) => h.indicator === "ws-test-fixture")).toBe(true);
    expect(hits[0].detail).toMatch(/not executed/i);
  });
  it("never claims confirmed malware for entropy-only hits", () => {
    const hits = scanContent("wp-content/plugins/x.php", "eval(base64_decode('abc'));");
    expect(scanStatus(hits)).toBe("THREAT_DETECTED");
  });
  it("keeps not configured gray until a scan exists", () => {
    expect(malwareLabel(null, false).k).toBe("gray");
    expect(malwareLabel("COMPLETED", true).label).toBe("No Threats Detected");
    expect(malwareLabel("THREAT_DETECTED", true).k).toBe("crit");
  });
});

describe("integration honesty", () => {
  it("does not treat credentials-present as healthy", () => {
    expect(isPositiveStatus(STATUS.NOT_CONFIGURED)).toBe(false);
    expect(isPositiveStatus(STATUS.ERROR)).toBe(false);
    expect(publicStatusLabel(STATUS.NOT_CONFIGURED)).toBe("Not Configured");
    expect(publicStatusLabel(STATUS.REAUTH)).toBe("Reauthorization Required");
  });
});

describe("Gmail SMTP OAuth", () => {
  it("treats smtp as a Google integration with gmail.send, not Search Console", () => {
    expect(isGoogleIntegrationKey("smtp")).toBe(true);
    expect(isGoogleIntegrationKey("gsc")).toBe(true);
    expect(isGoogleIntegrationKey("hosting")).toBe(false);
    expect(scopesFor("smtp")).toContain("gmail.send");
    expect(scopesFor("gsc")).not.toContain("gmail.send");
    expect(scopesFor("ga4")).not.toContain("gmail.send");
  });
  it("requires google authType plus refresh token and user", () => {
    expect(isGmailOAuthCreds({ authType: "google", refreshToken: "rt", user: "ops@example.com" })).toBe(true);
    expect(isGmailOAuthCreds({ authType: "smtp", host: "smtp.sendgrid.net", user: "apikey", pass: "sg" })).toBe(false);
    expect(isGmailOAuthCreds({ authType: "google", user: "ops@example.com" })).toBe(false);
  });
});
describe("analytics anomaly", () => {
  it("flags a 50% session drop", () => {
    const a = detectTrafficAnomaly({ sessions: 1000, organic: 400 }, { users: 200, sessions: 400, organic: 100 }, 50, 300);
    expect(a?.kind).toBe("drop");
  });
  it("does not flag a small change", () => {
    expect(detectTrafficAnomaly({ sessions: 1000 }, { users: 900, sessions: 950, organic: 400 })).toBeNull();
  });
});

describe("hosting alerts", () => {
  it("includes 3-day slot", () => {
    expect(hostingAlertSlot(3)).toBe("3");
    expect(hostingAlertSlot(1)).toBe("1");
  });
});
