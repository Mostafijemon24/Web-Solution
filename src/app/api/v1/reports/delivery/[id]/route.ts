import { Prisma } from "@prisma/client";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withTenant } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { normalizeRecipients } from "@/lib/reports/recipients";
import { computeNextRun, parseScheduleInput } from "@/lib/reports/schedule";

async function loadOwn(organizationId: string, id: string) {
  const row = await prisma.reportSchedule.findFirst({ where: { id, organizationId } });
  if (!row) {
    const err = new Error("Schedule not found");
    err.name = "NOT_FOUND";
    throw err;
  }
  return row;
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return withTenant(async (tenant) => {
    assertCan(tenant, "reports", "generate");
    const { id } = await ctx.params;
    const existing = await loadOwn(tenant.organization.id, id);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const patch: Prisma.ReportScheduleUpdateInput = {};
    if (typeof body.enabled === "boolean") {
      patch.enabled = body.enabled;
      if (body.enabled) {
        patch.retryCount = 0;
        patch.nextRunAt = computeNextRun({
          frequency: existing.frequency,
          hour: existing.hour,
          minute: existing.minute,
          weekday: existing.weekday,
          intervalDays: existing.intervalDays,
          timezone: existing.timezone,
          from: new Date(),
          lastRunAt: existing.lastRunAt,
        });
      }
    }
    const scheduleTouched = ["reportType", "frequency", "hour", "minute", "weekday", "intervalDays", "timezone"].some((k) => k in body);
    if (scheduleTouched) {
      const parsed = parseScheduleInput({ ...existing, ...body } as Record<string, unknown>, existing.timezone);
      patch.reportType = parsed.reportType;
      patch.frequency = parsed.frequency;
      patch.hour = parsed.hour;
      patch.minute = parsed.minute;
      patch.weekday = parsed.weekday;
      patch.intervalDays = parsed.intervalDays;
      patch.timezone = parsed.timezone;
      patch.nextRunAt = computeNextRun({ ...parsed, from: new Date(), lastRunAt: existing.lastRunAt });
    }
    if ("recipients" in body) {
      patch.recipients = normalizeRecipients(body.recipients, tenant.user.email);
    }
    const row = await prisma.reportSchedule.update({ where: { id: existing.id }, data: patch });
    return { ok: true, id: row.id, enabled: row.enabled };
  });
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return withTenant(async (tenant) => {
    assertCan(tenant, "reports", "generate");
    const { id } = await ctx.params;
    const existing = await loadOwn(tenant.organization.id, id);
    await prisma.reportSchedule.delete({ where: { id: existing.id } });
    return { ok: true };
  });
}
