import { EmailDeliveryStatus } from "@prisma/client";
import { prisma } from "../db";
import { sendEmail, SendEmailInput } from "./mailer";
import { orgSmtp } from "../integrations/smtp";

export async function sendAndLog(
  input: SendEmailInput & { type: string; organizationId?: string; websiteId?: string },
) {
  const recipients = Array.isArray(input.to) ? input.to : [input.to];
  const logs = await Promise.all(
    recipients.map((recipient) =>
      prisma.emailLog.create({
        data: {
          organizationId: input.organizationId,
          websiteId: input.websiteId,
          recipient,
          type: input.type,
          status: EmailDeliveryStatus.SENDING,
          provider: "smtp",
        },
      }),
    ),
  );
  try {
    const smtp = input.organizationId ? await orgSmtp(input.organizationId) : null;
    const result = await sendEmail({ ...input, smtp: smtp || undefined });
    if (result.dev) {
      await prisma.emailLog.updateMany({
        where: { id: { in: logs.map((l) => l.id) } },
        data: { status: EmailDeliveryStatus.FAILED, error: "Email notifications are not configured." },
      });
      return { ...result, logs };
    }
    await prisma.emailLog.updateMany({
      where: { id: { in: logs.map((l) => l.id) } },
      data: {
        status: EmailDeliveryStatus.SENT,
        sentAt: new Date(),
        messageId: result.messageId || null,
        provider: result.provider || "smtp",
      },
    });
    return { ...result, logs };
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 500) : "send failed";
    await prisma.emailLog.updateMany({
      where: { id: { in: logs.map((l) => l.id) } },
      data: { status: EmailDeliveryStatus.FAILED, error: msg },
    });
    throw err;
  }
}

export async function lastSuccessfulSend() {
  return prisma.emailLog.findFirst({
    where: { status: EmailDeliveryStatus.SENT },
    orderBy: { sentAt: "desc" },
  });
}
