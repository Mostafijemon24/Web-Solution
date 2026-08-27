import { env } from "../env";
import { prisma } from "../db";
import { sendAndLog } from "../email/delivery";
import { smtpPublicStatus } from "../integrations/smtp";
import { STATUS } from "../integrations/secrets";
import { buildReportPayload } from "./payload";
import { reportEmailHtml } from "./email-html";
import { reportSubject } from "./schedule";

export async function sendReportEmail(opts: {
  organizationId: string;
  reportType: string;
  recipients: string[];
  frequency?: string;
  logType: string;
}) {
  const smtp = await smtpPublicStatus(opts.organizationId);
  if (smtp !== STATUS.CONNECTED && smtp !== STATUS.HEALTHY) {
    return { ok: false as const, error: "Email delivery is not configured for this workspace." };
  }
  const org = await prisma.organization.findUnique({
    where: { id: opts.organizationId },
    select: { name: true },
  });
  const payload = await buildReportPayload(opts.organizationId, opts.reportType);
  const html = reportEmailHtml(payload, env().APP_URL);
  try {
    const result = await sendAndLog({
      to: opts.recipients,
      organizationId: opts.organizationId,
      type: opts.logType,
      subject: reportSubject(org?.name || payload.orgName, opts.reportType, opts.frequency),
      html,
    });
    if (result.dev) return { ok: false as const, error: "Email notifications are not configured." };
    return { ok: true as const, messageId: result.messageId, provider: result.provider };
  } catch (err) {
    return { ok: false as const, error: err instanceof Error ? err.message.slice(0, 300) : "send failed" };
  }
}
