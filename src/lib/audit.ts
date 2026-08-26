import { prisma } from "./db";

export async function audit(opts: {
  organizationId?: string | null;
  userId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  ip?: string;
  metadata?: Record<string, unknown>;
}) {
  await prisma.auditLog.create({
    data: {
      organizationId: opts.organizationId ?? undefined,
      userId: opts.userId ?? undefined,
      action: opts.action,
      targetType: opts.targetType,
      targetId: opts.targetId,
      ip: opts.ip,
      metadata: opts.metadata as object | undefined,
    },
  });
}
