import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withTenant } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { normalizeRecipients } from "@/lib/reports/recipients";
import { REPORT_TYPES } from "@/lib/reports/schedule";
import { sendReportEmail } from "@/lib/reports/send";

export async function POST(req: NextRequest) {
  return withTenant(async (tenant) => {
    assertCan(tenant, "reports", "generate");
    const orgId = tenant.organization.id;
    const body = (await req.json().catch(() => ({}))) as {
      scheduleId?: string;
      reportType?: string;
      recipients?: unknown;
    };
    let reportType = body.reportType || "full";
    let recipients: string[] = [];
    let frequency: string | undefined;
    let scheduleId: string | undefined;
    if (body.scheduleId) {
      if (typeof body.scheduleId !== "string") {
        const err = new Error("Invalid schedule");
        err.name = "VALIDATION";
        throw err;
      }
      const schedule = await prisma.reportSchedule.findFirst({
        where: { id: body.scheduleId, organizationId: orgId },
      });
      if (!schedule) {
        const err = new Error("Schedule not found");
        err.name = "NOT_FOUND";
        throw err;
      }
      reportType = schedule.reportType;
      recipients = schedule.recipients;
      frequency = schedule.frequency;
      scheduleId = schedule.id;
    } else {
      if (!REPORT_TYPES.includes(reportType as (typeof REPORT_TYPES)[number])) {
        const err = new Error("Unsupported report type");
        err.name = "VALIDATION";
        throw err;
      }
      recipients = normalizeRecipients(body.recipients, tenant.user.email);
    }
    const logType = `report:${scheduleId || "now"}:manual:${Date.now()}`;
    const result = await sendReportEmail({
      organizationId: orgId,
      reportType,
      recipients,
      frequency,
      logType,
    });
    if (scheduleId) {
      await prisma.reportSchedule.update({
        where: { id: scheduleId },
        data: result.ok
          ? { lastRunAt: new Date(), lastStatus: "SENT", lastError: null }
          : { lastStatus: "FAILED", lastError: result.error?.slice(0, 400) },
      });
    }
    if (!result.ok) {
      const err = new Error(result.error || "Send failed");
      err.name = "VALIDATION";
      throw err;
    }
    return { ok: true, provider: result.provider, messageId: result.messageId };
  });
}
