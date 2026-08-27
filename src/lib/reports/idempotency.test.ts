import { describe, expect, it } from "vitest";
import {
  MAX_REPORT_RETRY,
  alreadySentThisOccurrence,
  claimScheduleWhere,
  emailLogBlocksOccurrence,
  nextRetryAt,
  reportLogType,
} from "./idempotency";

describe("scheduled report idempotency", () => {
  it("treats the same occurrence key as already sent", () => {
    expect(alreadySentThisOccurrence("2026-08-27T08:00", "2026-08-27T08:00")).toBe(true);
    expect(alreadySentThisOccurrence(null, "2026-08-27T08:00")).toBe(false);
    expect(alreadySentThisOccurrence("2026-08-26T08:00", "2026-08-27T08:00")).toBe(false);
  });

  it("blocks SENT and in-flight SENDING, but not stale SENDING or FAILED", () => {
    const now = new Date("2026-08-27T08:05:00Z");
    expect(emailLogBlocksOccurrence({ status: "SENT", createdAt: now }, now)).toBe(true);
    expect(emailLogBlocksOccurrence({ status: "SENDING", createdAt: now }, now)).toBe(true);
    expect(
      emailLogBlocksOccurrence({ status: "SENDING", createdAt: new Date("2026-08-27T07:50:00Z") }, now),
    ).toBe(false);
    expect(emailLogBlocksOccurrence({ status: "FAILED", createdAt: now }, now)).toBe(false);
    expect(emailLogBlocksOccurrence(null, now)).toBe(false);
  });

  it("bounds retries at 3", () => {
    expect(nextRetryAt(new Date(), 2).giveUp).toBe(false);
    expect(nextRetryAt(new Date(), MAX_REPORT_RETRY).giveUp).toBe(true);
  });

  it("claims only when occurrence is not already locked", () => {
    const now = new Date("2026-08-27T08:00:00Z");
    const where = claimScheduleWhere("sch_1", "2026-08-27T08:00", now);
    expect(where.id).toBe("sch_1");
    expect(where.enabled).toBe(true);
    expect(reportLogType("sch_1", "2026-08-27T08:00")).toBe("report:sch_1:2026-08-27T08:00");
  });
});
