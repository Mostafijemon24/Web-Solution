import nodemailer from "nodemailer";
import { env } from "../env";
import { prisma } from "../db";
import { emailShell, sendEmail } from "../email/mailer";
import { EmailDeliveryStatus } from "@prisma/client";
import { readCreds, STATUS, writeCreds } from "./secrets";

export type SmtpSettings = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
};

export async function orgSmtp(organizationId: string): Promise<SmtpSettings | null> {
  const creds = await readCreds(organizationId, "smtp");
  if (creds.host) {
    return {
      host: creds.host,
      port: Number(creds.port || 587),
      secure: creds.secure === "true" || creds.secure === "1",
      user: creds.user || "",
      pass: creds.pass || "",
      from: creds.from || env().SMTP_FROM,
    };
  }
  if (!env().SMTP_HOST) return null;
  return {
    host: env().SMTP_HOST,
    port: env().SMTP_PORT,
    secure: env().SMTP_SECURE,
    user: env().SMTP_USER,
    pass: env().SMTP_PASS,
    from: env().SMTP_FROM,
  };
}

export async function verifySmtp(settings: SmtpSettings) {
  const transport = nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    auth: settings.user ? { user: settings.user, pass: settings.pass } : undefined,
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 15000,
  });
  try {
    await transport.verify();
    return { ok: true as const, detail: `SMTP connection succeeded to ${settings.host}:${settings.port}` };
  } catch (err) {
    return { ok: false as const, detail: err instanceof Error ? err.message.slice(0, 280) : "SMTP connection failed" };
  } finally {
    transport.close();
  }
}

export async function connectOrgSmtp(organizationId: string, incoming: Partial<SmtpSettings>) {
  if (incoming.host) {
    await writeCreds(organizationId, "smtp", {
      host: incoming.host,
      port: String(incoming.port || 587),
      secure: incoming.secure ? "true" : "false",
      user: incoming.user || "",
      pass: incoming.pass || "",
      from: incoming.from || "",
    });
  }
  const settings = await orgSmtp(organizationId);
  if (!settings?.host) {
    await prisma.integration.update({
      where: { organizationId_key: { organizationId, key: "smtp" } },
      data: { status: STATUS.NOT_CONFIGURED, lastError: "SMTP host is required" },
    });
    return { ok: false, status: STATUS.NOT_CONFIGURED, detail: "SMTP host is required" };
  }
  const result = await verifySmtp(settings);
  await prisma.integration.update({
    where: { organizationId_key: { organizationId, key: "smtp" } },
    data: {
      status: result.ok ? STATUS.CONNECTED : STATUS.ERROR,
      lastTestAt: new Date(),
      lastError: result.ok ? null : result.detail,
      configJson: { host: settings.host, port: settings.port, secure: settings.secure, from: settings.from, user: settings.user ? "configured" : "" },
    },
  });
  return { ...result, status: result.ok ? STATUS.CONNECTED : STATUS.ERROR };
}

export async function sendTestEmail(organizationId: string, to: string) {
  const settings = await orgSmtp(organizationId);
  if (!settings?.host) return { ok: false, detail: "Email notifications are not configured." };
  const verified = await verifySmtp(settings);
  if (!verified.ok) return verified;
  const log = await prisma.emailLog.create({
    data: { organizationId, recipient: to, type: "smtp-test", status: EmailDeliveryStatus.SENDING, provider: settings.host },
  });
  try {
    const result = await sendEmail({
      to,
      smtp: settings,
      subject: "Web Solution — test email",
      html: emailShell(`
        <h1 style="font-size:22px;margin:0 0 8px">Test email delivered</h1>
        <p>This confirms Web Solution can send mail through ${settings.host}. This is not a website alert.</p>
      `),
    });
    if (result.dev) {
      await prisma.emailLog.update({ where: { id: log.id }, data: { status: EmailDeliveryStatus.FAILED, error: "Email notifications are not configured." } });
      return { ok: false, detail: "Email notifications are not configured." };
    }
    await prisma.emailLog.update({
      where: { id: log.id },
      data: { status: EmailDeliveryStatus.SENT, sentAt: new Date(), messageId: result.messageId || null, provider: settings.host },
    });
    await prisma.integration.update({
      where: { organizationId_key: { organizationId, key: "smtp" } },
      data: { status: STATUS.HEALTHY, lastVerifiedAt: new Date(), lastTestAt: new Date(), lastError: null },
    });
    return { ok: true, detail: `Test email sent to ${to}`, messageId: result.messageId };
  } catch (err) {
    const detail = err instanceof Error ? err.message.slice(0, 280) : "Send failed";
    await prisma.emailLog.update({ where: { id: log.id }, data: { status: EmailDeliveryStatus.FAILED, error: detail } });
    await prisma.integration.update({
      where: { organizationId_key: { organizationId, key: "smtp" } },
      data: { status: STATUS.ERROR, lastError: detail, lastTestAt: new Date() },
    });
    return { ok: false, detail };
  }
}

export async function smtpPublicStatus(organizationId: string) {
  const row = await prisma.integration.findUnique({ where: { organizationId_key: { organizationId, key: "smtp" } } });
  return row?.status || STATUS.NOT_CONFIGURED;
}
