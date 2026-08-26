import { prisma } from "@/lib/db";
import { json } from "@/lib/http";
import { EmailDeliveryStatus } from "@prisma/client";

export const dynamic = "force-dynamic";

export async function GET() {
  const checks: Record<string, "ok" | "error" | "skipped"> = {
    app: "ok",
    database: "error",
    email: "skipped",
    worker: "skipped",
  };
  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.database = "ok";
  } catch {
    checks.database = "error";
  }
  const sent = await prisma.emailLog.findFirst({ where: { status: EmailDeliveryStatus.SENT }, orderBy: { sentAt: "desc" } }).catch(() => null);
  const failed = await prisma.emailLog.findFirst({ where: { status: EmailDeliveryStatus.FAILED }, orderBy: { createdAt: "desc" } }).catch(() => null);
  if (sent) checks.email = "ok";
  else if (failed) checks.email = "error";
  const beat = await prisma.workerHeartbeat.findUnique({ where: { kind: "worker" } }).catch(() => null);
  const job = await prisma.monitorJob.findFirst({ orderBy: { createdAt: "desc" } }).catch(() => null);
  const recent = (d?: Date | null) => d && Date.now() - d.getTime() < 10 * 60 * 1000;
  if (recent(beat?.lastBeatAt) || recent(job?.completedAt || job?.startedAt)) checks.worker = "ok";
  else if (job?.status === "FAILED") checks.worker = "error";
  const healthy = checks.app === "ok" && checks.database === "ok";
  return json(
    { status: healthy ? "ok" : "degraded", checks, time: new Date().toISOString() },
    { status: healthy ? 200 : 503 },
  );
}
