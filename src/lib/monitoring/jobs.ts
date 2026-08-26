import { JobStatus } from "@prisma/client";
import { prisma } from "../db";

export async function runJob<T>(kind: string, websiteId: string | null, fn: () => Promise<T>): Promise<T> {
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
    return result;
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

export async function lastJob(kind: string, websiteId?: string) {
  return prisma.monitorJob.findFirst({
    where: { kind, ...(websiteId ? { websiteId } : {}) },
    orderBy: { createdAt: "desc" },
  });
}
