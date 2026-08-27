import nodemailer from "nodemailer";
import { env } from "../env";

let transporter: nodemailer.Transporter | null = null;

function getTransport() {
  const e = env();
  if (!e.SMTP_HOST) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: e.SMTP_HOST,
      port: e.SMTP_PORT,
      secure: e.SMTP_SECURE,
      auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASS } : undefined,
    });
  }
  return transporter;
}

export type SmtpOverride = {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  from?: string;
  oauthRefreshToken?: string;
};

function smtpAuth(smtp: SmtpOverride) {
  if (smtp.oauthRefreshToken) {
    const e = env();
    return {
      type: "OAuth2" as const,
      user: smtp.user || "",
      clientId: e.GOOGLE_CLIENT_ID,
      clientSecret: e.GOOGLE_CLIENT_SECRET,
      refreshToken: smtp.oauthRefreshToken,
    };
  }
  return smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined;
}

export function createMailTransport(smtp: SmtpOverride) {
  return nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtpAuth(smtp),
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 15000,
  });
}

export type SendEmailInput = {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  smtp?: SmtpOverride;
};

export async function sendEmail(input: SendEmailInput) {
  const e = env();
  const owned = Boolean(input.smtp);
  const t = input.smtp ? createMailTransport(input.smtp) : getTransport();
  const payload = {
    from: input.smtp?.from || e.SMTP_FROM,
    to: Array.isArray(input.to) ? input.to.join(", ") : input.to,
    subject: input.subject,
    html: input.html,
    text: input.text || input.html.replace(/<[^>]+>/g, " "),
  };
  if (!t) {
    console.info("[email:dev]", payload.subject, "→", payload.to);
    return { queued: false, dev: true as const, messageId: undefined as string | undefined, provider: undefined as string | undefined };
  }
  try {
    const info = await t.sendMail(payload);
    return { queued: true, dev: false as const, messageId: info.messageId, provider: input.smtp?.host || e.SMTP_HOST };
  } finally {
    if (owned) t.close();
  }
}

export function emailShell(inner: string, accent = "#4f46e5") {
  return `<!doctype html>
<html><body style="margin:0;background:#f4f6f8;font-family:'Hanken Grotesk',system-ui,sans-serif;color:#171a20">
  <div style="max-width:560px;margin:32px auto;background:#fff;border:1px solid #e4e7ec;border-radius:16px;overflow:hidden">
    <div style="height:6px;background:${accent}"></div>
    <div style="padding:28px 24px">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:18px">
        <div style="width:32px;height:32px;border-radius:10px;background:#4f46e5;color:#fff;text-align:center;line-height:32px;font-weight:800">◍</div>
        <div style="font-weight:800;font-size:16px">Web Solution</div>
      </div>
      ${inner}
      <div style="margin-top:28px;font-size:12px;color:#5c6673">Web Solution · transactional notice</div>
    </div>
  </div>
</body></html>`;
}

export function ctaButton(href: string, label: string, color = "#4f46e5") {
  return `<p><a href="${href}" style="display:inline-block;padding:11px 18px;border-radius:11px;background:${color};color:#fff;font-weight:700;text-decoration:none">${label}</a></p>`;
}
