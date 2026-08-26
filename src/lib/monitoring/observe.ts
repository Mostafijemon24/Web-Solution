import { CheckKind } from "@prisma/client";
import { prisma } from "../db";
import type { CheckState } from "./timeouts";

export async function recordProviderCheck(opts: {
  websiteId: string;
  kind: CheckKind;
  provider: string;
  startedAt: Date;
  status: CheckState;
  retryCount?: number;
  message?: string;
  evidence?: Record<string, unknown>;
}) {
  const ended = new Date();
  const durationMs = Math.max(0, ended.getTime() - opts.startedAt.getTime());
  await prisma.monitoringCheck.create({
    data: {
      websiteId: opts.websiteId,
      kind: opts.kind,
      ok: opts.status === "PASS",
      latencyMs: durationMs,
      message: opts.message || opts.status,
      evidence: {
        provider: opts.provider,
        start: opts.startedAt.toISOString(),
        end: ended.toISOString(),
        durationMs,
        status: opts.status,
        timeout: opts.status === "TIMEOUT",
        retryCount: opts.retryCount ?? 0,
        ...(opts.evidence || {}),
      },
    },
  });
}
