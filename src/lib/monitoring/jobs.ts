import { JobStatus } from "@prisma/client";
import { prisma } from "../db";

export async function runJob<T>(kind: string, websiteId: string | null, fn: () => Promise<T>): Promise<{ result: T; jobId: string }> {
  const job = await prisma.monitorJob.create({
    data: { kind, websiteId: websiteId || undefined, status: JobStatus.RUNNING, startedAt: new Date() },
  });
  const started = Date.now();
  try {
    const result = await fn();
    await prisma.monitorJob.update({
      where: { id: job.id },
      data: { status: JobStatus.COMPLETED, completedAt: new Date(), durationMs: Date.now() - started },
    });
    return { result, jobId: job.id };
  } catch (err) {
    await prisma.monitorJob.update({
      where: { id: job.id },
      data: {
        status: JobStatus.FAILED,
        completedAt: new Date(),
        durationMs: Date.now() - started,
        error: err instanceof Error ? err.message.slice(0, 500) : "failed",
        retryCount: { increment: 1 },
      },
    });
    throw err;
  }
}

export const SLOW_JOB_KINDS = ["domain-rdap", "smtp-connect", "pagespeed-scan"] as const;
export type SlowJobKind = (typeof SLOW_JOB_KINDS)[number];

export async function enqueueJob(kind: SlowJobKind, websiteId: string) {
  const existing = await prisma.monitorJob.findFirst({
    where: {
      websiteId,
      kind,
      status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
      createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
    },
    orderBy: { createdAt: "desc" },
  });
  if (existing) return existing;
  return prisma.monitorJob.create({ data: { kind, websiteId, status: JobStatus.QUEUED } });
}

export async function claimQueuedSlowJobs(limit = 8) {
  const queued = await prisma.monitorJob.findMany({
    where: { status: JobStatus.QUEUED, kind: { in: [...SLOW_JOB_KINDS] } },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  const claimed = [];
  for (const job of queued) {
    const updated = await prisma.monitorJob.updateMany({
      where: { id: job.id, status: JobStatus.QUEUED },
      data: { status: JobStatus.RUNNING, startedAt: new Date() },
    });
    if (updated.count) claimed.push(job);
  }
  return claimed;
}

export async function finishJob(id: string, started: number, error?: string) {
  await prisma.monitorJob.update({
    where: { id },
    data: {
      status: error ? JobStatus.FAILED : JobStatus.COMPLETED,
      completedAt: new Date(),
      durationMs: Date.now() - started,
      error: error?.slice(0, 500),
      ...(error ? { retryCount: { increment: 1 } } : {}),
    },
  });
}

export async function runExclusiveJob<T>(kind: string, websiteId: string | null, fn: () => Promise<T>) {
  const existing = await prisma.monitorJob.findFirst({
    where: {
      kind,
      websiteId: websiteId || undefined,
      status: JobStatus.RUNNING,
      startedAt: { gte: new Date(Date.now() - 12 * 60 * 1000) },
    },
  });
  if (existing) return { skipped: true as const, jobId: existing.id };
  return runJob(kind, websiteId, fn);
}

export async function lastJob(kind: string, websiteId?: string) {
  return prisma.monitorJob.findFirst({
    where: { kind, ...(websiteId ? { websiteId } : {}) },
    orderBy: { createdAt: "desc" },
  });
}
