import { describe, expect, it } from "vitest";
import {
  bruteForceTriggered,
  classifyDomainExpiry,
  classifyFilePath,
  classifyRedirectChain,
  classifySmtp,
  classifySsl,
  hostMatchesCertificate,
  dnsRecordsEqual,
  hostingAlertSlot,
  httpErrorKind,
  isElevatedRole,
  loginRisk,
  replayTooOld,
  roleEscalation,
  stripWww,
  uptimeAfterCheck,
} from "@/lib/monitoring/classify";
import { scanContent, shouldScanPath } from "@/lib/monitoring/malware";
import { displayStatus, agentDisplay } from "@/lib/monitoring/status";

describe("uptime consecutive thresholds", () => {
  it("does not mark offline on a single failure", () => {
    const r = uptimeAfterCheck({ consecutiveFail: 0, consecutiveOk: 2, currentlyDown: false, thisOk: false });
    expect(r.decision).toBe("none");
    expect(r.consecutiveFail).toBe(1);
  });
  it("marks offline after 3 consecutive failures", () => {
    const r = uptimeAfterCheck({ consecutiveFail: 2, consecutiveOk: 0, currentlyDown: false, thisOk: false });
    expect(r.decision).toBe("offline");
    expect(r.currentlyDown).toBe(true);
  });
  it("recovers after 3 consecutive successes", () => {
    const r = uptimeAfterCheck({ consecutiveFail: 0, consecutiveOk: 2, currentlyDown: true, thisOk: true });
    expect(r.decision).toBe("recovered");
    expect(r.currentlyDown).toBe(false);
  });
});

describe("ssl classification", () => {
  it("treats expired and mismatch as critical", () => {
    expect(classifySsl({ daysRemaining: -1 }).band).toBe("expired");
    expect(classifySsl({ daysRemaining: 40, mismatch: true }).band).toBe("invalid");
    expect(classifySsl({ daysRemaining: 5 }).band).toBe("critical");
    expect(classifySsl({ daysRemaining: 20 }).band).toBe("warning");
    expect(classifySsl({ daysRemaining: 90 }).band).toBe("healthy");
  });
  it("accepts wildcard SANs used by preview hosts", () => {
    expect(hostMatchesCertificate("peru-whale-119042.hostingersite.com", "DNS:*.hostingersite.com", "*.hostingersite.com")).toBe(true);
    expect(hostMatchesCertificate("a.b.hostingersite.com", "DNS:*.hostingersite.com")).toBe(false);
    expect(hostMatchesCertificate("example.com", "DNS:www.example.com", "www.example.com")).toBe(false);
    expect(hostMatchesCertificate("www.example.com", "DNS:www.example.com, DNS:example.com")).toBe(true);
  });
});

describe("domain expiry", () => {
  it("does not fake a date when RDAP fails", () => {
    expect(classifyDomainExpiry({ daysRemaining: null, rdapOk: false }).band).toBe("unverified");
  });
});

describe("redirects", () => {
  it("flags external hijack redirects", () => {
    const r = classifyRedirectChain({
      originalUrl: "https://example.com",
      finalUrl: "https://hacked-domain.com/x",
      hops: [
        { status: 301, location: "https://hacked-domain.com/x", url: "https://example.com" },
        { status: 200, location: null, url: "https://hacked-domain.com/x" },
      ],
    });
    expect(r.external).toBe(true);
    expect(r.suspicious).toBe(true);
    expect(r.kind).toBe("external");
  });
  it("treats http→https as canonical", () => {
    const r = classifyRedirectChain({
      originalUrl: "http://www.example.com",
      finalUrl: "https://example.com/",
      hops: [
        { status: 301, location: "https://example.com/", url: "http://www.example.com" },
        { status: 200, location: null, url: "https://example.com/" },
      ],
    });
    expect(r.kind).toBe("canonical");
    expect(r.suspicious).toBe(false);
  });
  it("detects loops", () => {
    const r = classifyRedirectChain({
      originalUrl: "https://example.com",
      finalUrl: "https://example.com",
      hops: [
        { status: 302, location: "https://example.com", url: "https://example.com" },
        { status: 302, location: "https://example.com", url: "https://example.com" },
      ],
    });
    expect(r.kind).toBe("loop");
  });
});

describe("smtp labels", () => {
  it("does not call MX existence SMTP connected", () => {
    const r = classifySmtp({ mxCount: 2, smtpConnectOk: null, credentialsConfigured: false, authOk: null });
    expect(r.mx).toBe("healthy");
    expect(r.smtp).toBe("not_configured");
    expect(r.delivery).toBe("not_configured");
  });
});

describe("users and brute force", () => {
  it("detects admin elevation", () => {
    expect(isElevatedRole("administrator")).toBe(true);
    expect(roleEscalation("editor", "administrator")).toBe("NEW_ADMIN");
    expect(roleEscalation("subscriber", "editor")).toBe("ESCALATION");
    expect(roleEscalation("editor", "subscriber")).toBe(null);
  });
  it("groups brute force by threshold", () => {
    expect(bruteForceTriggered(9, 10)).toBe(false);
    expect(bruteForceTriggered(10, 10)).toBe(true);
  });
  it("scores login risk without overstating", () => {
    expect(loginRisk({ type: "Success", failedInWindow: 0, newIp: false, followedFailures: false }).risk).toBe("Low");
    expect(loginRisk({ type: "Success", failedInWindow: 3, newIp: true, followedFailures: true }).risk).toBe("High");
  });
});

describe("file and malware", () => {
  it("classifies critical paths", () => {
    expect(classifyFilePath("wp-config.php")).toBe("critical");
    expect(classifyFilePath("wp-content/uploads/x.php")).toBe("suspicious");
  });
  it("detects webshell indicators without executing", () => {
    const hits = scanContent("wp-content/uploads/shell.php", "<?php eval(base64_decode('a'));");
    expect(hits.some((h) => h.indicator === "php-in-uploads")).toBe(true);
    expect(hits.some((h) => h.indicator === "eval(base64_decode)")).toBe(true);
    expect(shouldScanPath("wp-config.php", 100)).toBe(true);
    expect(shouldScanPath("video.mp4", 100)).toBe(false);
  });
});

describe("status honesty", () => {
  it("never shows healthy when not configured", () => {
    expect(displayStatus({ configured: false }).state).toBe("not_configured");
    expect(displayStatus({ configured: true, lastChecked: null, ok: true }).state).toBe("unknown");
    expect(displayStatus({ configured: true, lastChecked: new Date(), ok: true }).state).toBe("healthy");
    expect(agentDisplay({ status: "NEVER_CONNECTED" }).label).toBe("Not Connected");
    expect(agentDisplay({ status: "CONNECTED" }).label).toBe("Not Connected");
    expect(agentDisplay({ status: "CONNECTED", lastHeartbeatAt: new Date() }).label).toBe("Connected");
    expect(agentDisplay({ status: "STALE", lastHeartbeatAt: new Date(Date.now() - 20 * 60 * 1000) }).label).toBe("No Recent Heartbeat");
    expect(agentDisplay({ status: "CONNECTED", handshakeAt: new Date(), lastHeartbeatAt: new Date(Date.now() - 20 * 60 * 1000) }).label).toBe("No Recent Heartbeat");
  });
});

describe("misc", () => {
  it("hosting slots and replay window", () => {
    expect(hostingAlertSlot(30)).toBe("30");
    expect(hostingAlertSlot(14)).toBe("14");
    expect(hostingAlertSlot(7)).toBe("7");
    expect(hostingAlertSlot(3)).toBe("3");
    expect(hostingAlertSlot(1)).toBe("1");
    expect(hostingAlertSlot(-1)).toBe("expired");
    expect(hostingAlertSlot(90)).toBe(null);
    expect(replayTooOld(Date.now() - 10 * 60 * 1000)).toBe(true);
    expect(httpErrorKind(new Error("timeout"))).toBe("timeout");
    expect(stripWww("www.Example.com")).toBe("example.com");
    expect(dnsRecordsEqual({ A: ["1.1.1.1"] }, { A: ["1.1.1.1"] })).toBe(true);
  });
});
