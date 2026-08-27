import { NotificationChannel, Prisma, Severity } from "@prisma/client";
import { prisma } from "../db";
import { env } from "../env";
import { sendAlertEmail } from "../email/templates";
import { smtpPublicStatus } from "../integrations/smtp";
import { STATUS } from "../integrations/secrets";
import { dismissWhere, markReadWhere } from "./actions";

const DEDUPE_MS = 30 * 60 * 1000;

export async function notifyOrg(opts: {
  organizationId: string;
  title: string;
  body?: string;
  site?: string;
  category: string;
  severity?: Severity;
  href?: string;
  email?: {
    subject: string;
    intro: string;
    label: string;
    problem: string;
    action: string;
    button: string;
    color: string;
  };
  fingerprint?: string;
}) {
  const members = await prisma.membership.findMany({
    where: { organizationId: opts.organizationId, status: "ACTIVE" },
    include: { user: true },
  });

  const recent = opts.fingerprint
    ? await prisma.notification.findFirst({
        where: {
          organizationId: opts.organizationId,
          title: opts.title,
          site: opts.site,
          createdAt: { gte: new Date(Date.now() - DEDUPE_MS) },
        },
      })
    : null;
  if (recent) return { deduped: true };

  if (!members.length) return { skipped: true as const };

  try {
    await prisma.notification.createMany({
      data: members.map((m) => ({
        organizationId: opts.organizationId,
        userId: m.userId,
        title: opts.title,
        body: opts.body,
        site: opts.site,
        category: opts.category,
        severity: opts.severity ?? Severity.INFO,
        href: opts.href,
      })),
    });
  } catch (err) {
    console.error("[notify]", err);
  }

  if (opts.email) {
    try {
      const smtpStatus = await smtpPublicStatus(opts.organizationId);
      const canSend = smtpStatus === STATUS.CONNECTED || smtpStatus === STATUS.HEALTHY;
      if (!canSend) {
        return { deduped: false, emailSkipped: true as const };
      }
      const rules = await prisma.notificationRule.findMany({
        where: { organizationId: opts.organizationId, enabled: true },
      });
      const emails = members
        .filter((m) => {
          const rule = rules.find((r) => r.userId === m.userId && r.key === opts.category);
          if (rule && !rule.channels.includes(NotificationChannel.EMAIL)) return false;
          return true;
        })
        .map((m) => m.user.email);

      if (emails.length) {
        await sendAlertEmail({
          to: emails,
          subject: opts.email.subject,
          intro: opts.email.intro,
          site: opts.site || "Portfolio",
          label: opts.email.label,
          problem: opts.email.problem,
          action: opts.email.action,
          button: opts.email.button,
          href: `${env().APP_URL}${opts.href || "/notifications"}`,
          color: opts.email.color,
          organizationId: opts.organizationId,
          type: opts.category,
        });
      }
    } catch (err) {
      console.error("[notify-email]", err);
    }
  }

  return { deduped: false };
}

export async function markNotificationsRead(userId: string, organizationId: string, ids?: string[]) {
  await prisma.notification.updateMany({
    where: markReadWhere(organizationId, userId, ids),
    data: { read: true },
  });
}

export async function dismissNotifications(userId: string, organizationId: string, ids?: string[]) {
  await prisma.notification.updateMany({
    where: dismissWhere(organizationId, userId, ids),
    data: { dismissedAt: new Date(), read: true },
  });
}

export const defaultNotificationKeys: { key: string; label: string; desc: string }[] = [
  { key: "criticalAlerts", label: "Immediate critical alerts", desc: "Email me the moment a website goes down or breaks." },
  { key: "securityAlerts", label: "Immediate security alerts", desc: "Email me instantly if a security problem is detected." },
  { key: "sslAlerts", label: "SSL expiry alerts", desc: "Warn me before secure connections expire." },
  { key: "domainAlerts", label: "Domain expiry alerts", desc: "Warn me before a domain expires." },
  { key: "seoAlerts", label: "SEO alerts", desc: "Tell me when search visibility might be affected." },
  { key: "emailAlerts", label: "Email delivery alerts", desc: "Notify me when a site can't send emails." },
  { key: "dailySummary", label: "Daily summary email", desc: "One simple digest of all websites each morning." },
  { key: "weeklySummary", label: "Weekly summary email", desc: "A weekly recap for you and your clients." },
];

export async function ensureDefaultRules(organizationId: string, userId: string) {
  for (const k of defaultNotificationKeys) {
    await prisma.notificationRule.upsert({
      where: { organizationId_userId_key: { organizationId, userId, key: k.key } },
      create: {
        organizationId,
        userId,
        key: k.key,
        enabled: !["seoAlerts", "weeklySummary"].includes(k.key),
        channels: [NotificationChannel.EMAIL, NotificationChannel.IN_APP],
      },
      update: {},
    });
  }
}

export type JsonValue = Prisma.InputJsonValue;
