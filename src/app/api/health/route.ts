import { prisma } from "@/lib/db";
import { json } from "@/lib/http";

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
  const { emailConfigured } = await import("@/lib/env");
  checks.email = emailConfigured() ? "ok" : "skipped";
  const latestJob = await prisma.monitorJob.findFirst({ orderBy: { createdAt: "desc" } }).catch(() => null);
  checks.worker = latestJob ? "ok" : "skipped";
  const healthy = checks.app === "ok" && checks.database === "ok";
  return json(
    { status: healthy ? "ok" : "degraded", checks, time: new Date().toISOString() },
    { status: healthy ? 200 : 503 },
  );
}
