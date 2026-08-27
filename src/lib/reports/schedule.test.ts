import { describe, expect, it } from "vitest";
import { PERMISSIONS, hasRole } from "@/lib/rbac";
import { normalizeRecipients } from "./recipients";
import {
  computeNextRun,
  currentOccurrenceKey,
  describeFrequency,
  isValidTimeZone,
  occurrenceKey,
  parseScheduleInput,
  partsInZone,
  reportSubject,
  reportTypeLabel,
} from "./schedule";
import { reportEmailHtml, type ReportPayload } from "./email-html";

function partsHour(tz: string, date: Date) {
  return partsInZone(date, tz).hour;
}

describe("report recipients", () => {
  it("validates and caps emails", () => {
    expect(normalizeRecipients("Admin@Example.com, other@example.com")).toEqual(["admin@example.com", "other@example.com"]);
    expect(() => normalizeRecipients("not-an-email")).toThrow(/Invalid recipient/);
    expect(() => normalizeRecipients([])).toThrow(/At least one recipient/);
    expect(normalizeRecipients([], "owner@example.com")).toEqual(["owner@example.com"]);
    expect(() => normalizeRecipients(Array.from({ length: 11 }, (_, i) => `u${i}@example.com`))).toThrow(/At most 10/);
    expect(() => normalizeRecipients(`${"a".repeat(250)}@x.com`)).toThrow(/too long/);
  });
});

describe("report schedule", () => {
  it("keeps Asia/Dhaka semantics", () => {
    expect(isValidTimeZone("Asia/Dhaka")).toBe(true);
    expect(isValidTimeZone("Not/AZone")).toBe(false);
    const from = new Date("2026-08-27T00:00:00.000Z");
    const next = computeNextRun({ frequency: "DAILY", hour: 8, minute: 0, timezone: "Asia/Dhaka", from });
    expect(next.getTime()).toBeGreaterThan(from.getTime());
    const key = occurrenceKey({ dateKey: "2026-08-27", hour: 8, minute: 0 });
    expect(key).toBe("2026-08-27T08:00");
    expect(currentOccurrenceKey("UTC", 8, 0, new Date("2026-08-27T10:15:00Z")).startsWith("2026-08-27T08:00")).toBe(true);
  });

  it("does not create high-frequency custom schedules", () => {
    expect(() => parseScheduleInput({ reportType: "health", frequency: "CUSTOM", hour: 8, minute: 0, intervalDays: 1, timezone: "UTC" })).toThrow(/2–30 days/);
    const weekly = parseScheduleInput({ reportType: "security", frequency: "WEEKLY", hour: 8, minute: 0, weekday: 1, timezone: "Asia/Dhaka" });
    expect(weekly.intervalDays).toBeNull();
    expect(describeFrequency({ ...weekly })).toContain("Asia/Dhaka");
  });

  it("computes Daily/Weekly next runs in UTC, Dhaka, New York and London", () => {
    const from = new Date("2026-08-27T12:00:00.000Z");
    const utc = computeNextRun({ frequency: "DAILY", hour: 8, minute: 0, timezone: "UTC", from });
    expect(partsHour("UTC", utc)).toBe(8);
    const dhaka = computeNextRun({ frequency: "DAILY", hour: 8, minute: 0, timezone: "Asia/Dhaka", from });
    expect(partsHour("Asia/Dhaka", dhaka)).toBe(8);
    const ny = computeNextRun({ frequency: "DAILY", hour: 8, minute: 0, timezone: "America/New_York", from: new Date("2026-03-08T10:00:00.000Z") });
    expect(partsHour("America/New_York", ny)).toBe(8);
    const london = computeNextRun({ frequency: "WEEKLY", hour: 9, minute: 0, weekday: 1, timezone: "Europe/London", from: new Date("2026-03-27T10:00:00.000Z") });
    expect(partsHour("Europe/London", london)).toBe(9);
  });

  it("prevents duplicate occurrence keys for the same slot", () => {
    const a = currentOccurrenceKey("Asia/Dhaka", 8, 0, new Date("2026-08-27T02:10:00Z"));
    const b = currentOccurrenceKey("Asia/Dhaka", 8, 0, new Date("2026-08-27T02:40:00Z"));
    expect(a).toBe(b);
  });

  it("uses real report type labels in subjects", () => {
    expect(reportTypeLabel("full")).toBe("Full Website Health Report");
    expect(reportSubject("Avonix", "health", "DAILY")).toContain("Daily");
    expect(reportSubject("Avonix", "security", "WEEKLY")).toContain("Weekly Security Report");
  });
});

describe("report email html", () => {
  it("is static HTML with live payload values and no script", () => {
    const payload: ReportPayload = {
      orgName: "Test Org <script>",
      generatedAt: "2026-08-27T08:00:00.000Z",
      type: "full",
      portfolio: { total: 2, healthy: 1, attention: 1, critical: 0, notmon: 0, score: 88 },
      metrics: [{ label: "Critical", value: 0, tone: "ok", href: "/websites" }],
      issues: [{ text: "Site A — Attention", tone: "warn" }],
    };
    const html = reportEmailHtml(payload, "https://websolution.avonixai.com");
    expect(html).toContain("WEB SOLUTION");
    expect(html).not.toContain("<script>");
    expect(html).toContain("Test Org &lt;script&gt;");
    expect(html).not.toContain("javascript:");
    expect(html).toContain('href="https://websolution.avonixai.com/dashboard"');
    const injected = reportEmailHtml(payload, 'https://websolution.avonixai.com/" onclick="alert(1)');
    expect(injected).not.toContain("onclick=");
    expect(injected).toContain('href="#"');
  });
});

describe("report rbac", () => {
  it("viewers cannot generate or configure delivery", () => {
    expect(hasRole("VIEWER", PERMISSIONS.reports.generate)).toBe(false);
    expect(hasRole("VIEWER", PERMISSIONS.reports.view)).toBe(true);
    expect(hasRole("OWNER", PERMISSIONS.reports.generate)).toBe(true);
    expect(hasRole("ADMIN", PERMISSIONS.reports.generate)).toBe(true);
  });
});
