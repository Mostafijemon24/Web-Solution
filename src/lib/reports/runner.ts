import { prisma } from "../db";
import { computeNextRun, currentOccurrenceKey } from "./schedule";
import { sendReportEmail } from "./send";
import {
  MAX_REPORT_RETRY,
  alreadySentThisOccurrence,
  claimScheduleWhere,
  emailLogBlocksOccurrence,
  reportLogType,
} from "./idempotency";

function nextFrom(schedule: {
  frequency: string;
  hour: number;
  minute: number;
  weekday: number | null;
  intervalDays: number | null;
  timezone: string;
  lastRunAt: Date | null;
}, from: Date, lastRunAt?: Date | null) {
  return computeNextRun({
    frequency: schedule.frequency,
    hour: schedule.hour,
    minute: schedule.minute,
    weekday: schedule.weekday,
    intervalDays: schedule.intervalDays,
    timezone: schedule.timezone,
    from,
    lastRunAt: lastRunAt === undefined ? schedule.lastRunAt : lastRunAt,
  });
}

export async function processDueReportSchedules(now = new Date()) {
  const due = await prisma.reportSchedule.findMany({
    where: { enabled: true, nextRunAt: { lte: now } },
    take: 25,
  });
  for (const schedule of due) {
    try {
      const key = currentOccurrenceKey(schedule.timezone, schedule.hour, schedule.minute, now);
      if (alreadySentThisOccurrence(schedule.lastOccurrenceKey, key)) {
        await prisma.reportSchedule.update({
          where: { id: schedule.id },
          data: { nextRunAt: nextFrom(schedule, now) },
        });
        continue;
      }
      const logType = reportLogType(schedule.id, key);
      const already = await prisma.emailLog.findFirst({
        where: { organizationId: schedule.organizationId, type: logType },
        orderBy: { createdAt: "desc" },
      });
      if (emailLogBlocksOccurrence(already, now)) {
        await prisma.reportSchedule.update({
          where: { id: schedule.id },
          data: {
            lastOccurrenceKey: already?.status === "SENT" ? key : schedule.lastOccurrenceKey,
            lastStatus: already?.status === "SENT" ? "SENT" : "SENDING",
            retryCount: already?.status === "SENT" ? 0 : schedule.retryCount,
            nextRunAt: already?.status === "SENT" ? nextFrom(schedule, now, now) : new Date(now.getTime() + 15 * 60 * 1000),
          },
        });
        continue;
      }
      const claimed = await prisma.reportSchedule.updateMany({
        where: claimScheduleWhere(schedule.id, key, now),
        data: { lastStatus: "SENDING" },
      });
      if (!claimed.count) continue;

      const result = await sendReportEmail({
        organizationId: schedule.organizationId,
        reportType: schedule.reportType,
        recipients: schedule.recipients,
        frequency: schedule.frequency,
        logType,
      });
      if (result.ok) {
        await prisma.reportSchedule.update({
          where: { id: schedule.id },
          data: {
            lastRunAt: now,
            lastStatus: "SENT",
            lastError: null,
            lastOccurrenceKey: key,
            retryCount: 0,
            nextRunAt: nextFrom(schedule, now, now),
          },
        });
      } else {
        const retries = schedule.retryCount + 1;
        const giveUp = retries >= MAX_REPORT_RETRY;
        await prisma.reportSchedule.update({
          where: { id: schedule.id },
          data: {
            lastStatus: "FAILED",
            lastError: result.error?.slice(0, 400),
            retryCount: retries,
            lastOccurrenceKey: giveUp ? key : schedule.lastOccurrenceKey,
            nextRunAt: giveUp ? nextFrom(schedule, now, now) : new Date(now.getTime() + 15 * 60 * 1000),
          },
        });
      }
    } catch (err) {
      console.error("[worker] report schedule failed", schedule.id, err instanceof Error ? err.message : err);
      await prisma.reportSchedule
        .update({
          where: { id: schedule.id },
          data: {
            lastStatus: "FAILED",
            lastError: err instanceof Error ? err.message.slice(0, 400) : "send failed",
            retryCount: { increment: 1 },
            nextRunAt: new Date(now.getTime() + 15 * 60 * 1000),
          },
        })
        .catch(() => undefined);
    }
  }
}
