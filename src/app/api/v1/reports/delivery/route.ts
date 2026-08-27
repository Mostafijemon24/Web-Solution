import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withTenant } from "@/lib/http";
import { assertCan, can } from "@/lib/rbac";
import { normalizeRecipients } from "@/lib/reports/recipients";
import {
  TIMEZONES,
  computeNextRun,
  describeFrequency,
  formatUtcInZone,
  parseScheduleInput,
  reportTypeLabel,
} from "@/lib/reports/schedule";

function present(s: {
  id: string;
  reportType: string;
  frequency: string;
  hour: number;
  minute: number;
  weekday: number | null;
  intervalDays: number | null;
  timezone: string;
  recipients: string[];
  enabled: boolean;
  nextRunAt: Date | null;
  lastRunAt: Date | null;
  lastStatus: string | null;
  lastError: string | null;
}) {
  return {
    id: s.id,
    reportType: s.reportType,
    reportLabel: reportTypeLabel(s.reportType),
    frequency: s.frequency,
    hour: s.hour,
    minute: s.minute,
    weekday: s.weekday,
    intervalDays: s.intervalDays,
    timezone: s.timezone,
    recipients: s.recipients,
    enabled: s.enabled,
    status: s.enabled ? "Active" : "Paused",
    frequencyLabel: describeFrequency(s),
    nextDelivery: formatUtcInZone(s.nextRunAt, s.timezone),
    lastSent: formatUtcInZone(s.lastRunAt, s.timezone),
    lastStatus: s.lastStatus,
    lastError: s.lastError,
  };
}

export async function GET() {
  return withTenant(async (tenant) => {
    assertCan(tenant, "reports", "view");
    const orgId = tenant.organization.id;
    const [schedules, logs, owner, org] = await Promise.all([
      prisma.reportSchedule.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "desc" } }),
      prisma.emailLog.findMany({
        where: { organizationId: orgId, type: { startsWith: "report:" } },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: { id: true, recipient: true, type: true, status: true, sentAt: true, provider: true, error: true, createdAt: true },
      }),
      prisma.membership.findFirst({
        where: { organizationId: orgId, role: "OWNER", status: "ACTIVE" },
        include: { user: { select: { email: true } } },
      }),
      prisma.organization.findUnique({ where: { id: orgId }, select: { timezone: true, email: true } }),
    ]);
    return {
      data: {
        canManage: can(tenant, "reports", "generate"),
        timezone: org?.timezone || "UTC",
        timezones: TIMEZONES,
        accountEmail: tenant.user.email,
        ownerEmail: owner?.user.email || null,
        organizationEmail: org?.email || null,
        schedules: schedules.map(present),
        recent: logs.map((l) => ({
          id: l.id,
          recipient: l.recipient,
          type: l.type,
          status: l.status,
          sentAt: l.sentAt,
          provider: l.provider,
          error: l.error,
          createdAt: l.createdAt,
        })),
      },
    };
  });
}

export async function POST(req: NextRequest) {
  return withTenant(async (tenant) => {
    assertCan(tenant, "reports", "generate");
    const orgId = tenant.organization.id;
    const existing = await prisma.reportSchedule.count({ where: { organizationId: orgId } });
    if (existing >= 8) {
      const err = new Error("Maximum of 8 report schedules per workspace");
      err.name = "VALIDATION";
      throw err;
    }
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { timezone: true, email: true } });
    const parsed = parseScheduleInput(body, org?.timezone || "UTC");
    const recipients = normalizeRecipients(body.recipients, tenant.user.email);
    const duplicate = await prisma.reportSchedule.findFirst({
      where: {
        organizationId: orgId,
        reportType: parsed.reportType,
        frequency: parsed.frequency,
        hour: parsed.hour,
        minute: parsed.minute,
        weekday: parsed.weekday,
        intervalDays: parsed.intervalDays,
        timezone: parsed.timezone,
        enabled: true,
      },
    });
    if (duplicate) {
      const err = new Error("An equivalent enabled schedule already exists");
      err.name = "VALIDATION";
      throw err;
    }
    const nextRunAt = computeNextRun({ ...parsed, from: new Date() });
    const row = await prisma.reportSchedule.create({
      data: {
        organizationId: orgId,
        createdById: tenant.user.id,
        ...parsed,
        recipients,
        enabled: true,
        nextRunAt,
      },
    });
    return { data: present(row) };
  });
}
