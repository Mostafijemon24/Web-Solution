export const REPORT_JOB_KIND = "report-email";
export const SEND_LOCK_MS = 10 * 60 * 1000;
export const MAX_REPORT_RETRY = 3;

export function reportLogType(scheduleId: string, occurrenceKey: string) {
  return `report:${scheduleId}:${occurrenceKey}`;
}

export function alreadySentThisOccurrence(lastOccurrenceKey: string | null | undefined, occurrenceKey: string) {
  return Boolean(lastOccurrenceKey && lastOccurrenceKey === occurrenceKey);
}

/** SENT is done. Recent SENDING is in-flight. Stale SENDING or FAILED may retry. */
export function emailLogBlocksOccurrence(
  log: { status: string; createdAt: Date } | null | undefined,
  now = new Date(),
) {
  if (!log) return false;
  if (log.status === "SENT") return true;
  if (log.status === "SENDING" && now.getTime() - log.createdAt.getTime() < SEND_LOCK_MS) return true;
  return false;
}

export function nextRetryAt(now: Date, retryCount: number, max = MAX_REPORT_RETRY) {
  const giveUp = retryCount >= max;
  return {
    giveUp,
    nextRunAtOffsetMs: giveUp ? null : 15 * 60 * 1000,
  };
}

export function claimScheduleWhere(id: string, occurrenceKey: string, now: Date) {
  const lockExpired = new Date(now.getTime() - SEND_LOCK_MS);
  return {
    id,
    enabled: true,
    AND: [
      { OR: [{ lastOccurrenceKey: null }, { lastOccurrenceKey: { not: occurrenceKey } }] },
      { OR: [{ lastStatus: null }, { lastStatus: { not: "SENDING" } }, { updatedAt: { lt: lockExpired } }] },
    ],
  };
}
