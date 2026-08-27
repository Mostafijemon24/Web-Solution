import { env } from "../env";
import { prisma } from "../db";
import { createMailTransport, emailShell, sendEmail, type SmtpOverride } from "../email/mailer";
import { EmailDeliveryStatus } from "@prisma/client";
import { readCreds, replaceCreds, STATUS } from "./secrets";

export type SmtpSettings = SmtpOverride & {
  user: string;
  pass: string;
  from: string;
};

export function isGmailOAuthCreds(creds: Record<string, string>) {
  return creds.authType === "google" && Boolean(creds.refreshToken && creds.user);
}

export async function orgSmtp(organizationId: string): Promise<SmtpSettings | null> {
  const creds = await readCreds(organizationId, "smtp");
  if (isGmailOAuthCreds(creds)) {
    return {
      host: creds.host || "smtp.gmail.com",
      port: Number(creds.port || 465),
      secure: creds.secure !== "false",
      user: creds.user,
      pass: "",
      from: creds.from || creds.user,
      oauthRefreshToken: creds.refreshToken,
    };
  }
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
  const transport = createMailTransport(settings);
  try {
    await transport.verify();
    const via = settings.oauthRefreshToken ? "Gmail (Google)" : `${settings.host}:${settings.port}`;
    return { ok: true as const, detail: `SMTP connection succeeded to ${via}` };
  } catch (err) {
    return { ok: false as const, detail: err instanceof Error ? err.message.slice(0, 280) : "SMTP connection failed" };
  } finally {
    transport.close();
  }
}

export async function connectOrgSmtp(organizationId: string, incoming: Partial<SmtpSettings>) {
  if (incoming.host) {
    await replaceCreds(organizationId, "smtp", {
      authType: "smtp",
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
      configJson: {
        authType: settings.oauthRefreshToken ? "google" : "smtp",
        host: settings.host,
        port: settings.port,
        secure: settings.secure,
        from: settings.from,
        user: settings.user ? "configured" : "",
      },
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

export async function finalizeGmailSmtp(organizationId: string) {
  const settings = await orgSmtp(organizationId);
  if (!settings?.oauthRefreshToken) {
    await prisma.integration.update({
      where: { organizationId_key: { organizationId, key: "smtp" } },
      data: { status: STATUS.ERROR, lastError: "Gmail did not finish connecting." },
    });
    return { ok: false as const, detail: "Gmail did not finish connecting." };
  }
  const result = await verifySmtp(settings);
  await prisma.integration.update({
    where: { organizationId_key: { organizationId, key: "smtp" } },
    data: {
      status: result.ok ? STATUS.CONNECTED : STATUS.ERROR,
      lastTestAt: new Date(),
      lastError: result.ok ? null : result.detail,
      configJson: {
        authType: "google",
        host: settings.host,
        port: settings.port,
        secure: settings.secure,
        from: settings.from,
        user: "configured",
      },
    },
  });
  return result;
}
