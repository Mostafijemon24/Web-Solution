import { env } from "../env";
import { ctaButton, emailShell } from "./mailer";
import { sendAndLog } from "./delivery";

const app = () => env().APP_URL;

export async function sendVerificationEmail(to: string, token: string) {
  const href = `${app()}/verify-email?token=${encodeURIComponent(token)}`;
  return sendAndLog({
    to,
    type: "verify-email",
    subject: "Verify your email — Web Solution",
    html: emailShell(`
      <h1 style="font-size:22px;margin:0 0 8px">Verify your email</h1>
      <p>Confirm this address to activate your Web Solution account. The link expires in 24 hours.</p>
      ${ctaButton(href, "Verify email")}
    `),
  });
}

export async function sendPasswordResetEmail(to: string, token: string) {
  const href = `${app()}/reset-password?token=${encodeURIComponent(token)}`;
  return sendAndLog({
    to,
    type: "password-reset",
    subject: "Reset your password — Web Solution",
    html: emailShell(`
      <h1 style="font-size:22px;margin:0 0 8px">Reset your password</h1>
      <p>We received a request to reset your password. The link expires in 30 minutes and can be used once.</p>
      ${ctaButton(href, "Choose a new password")}
      <p style="font-size:13px;color:#5c6673">If you didn't ask for this, you can ignore this email.</p>
    `),
  });
}

export async function sendEmailChangeVerify(to: string, token: string) {
  const href = `${app()}/verify-email-change?token=${encodeURIComponent(token)}`;
  return sendAndLog({
    to,
    type: "email-change-verify",
    subject: "Confirm your new email — Web Solution",
    html: emailShell(`
      <h1 style="font-size:22px;margin:0 0 8px">Confirm your new email</h1>
      <p>Someone requested to change a Web Solution account email to this address. Confirm to finish the change.</p>
      ${ctaButton(href, "Confirm new email")}
    `),
  });
}

export async function sendEmailChangeNotice(oldEmail: string, newEmail: string) {
  return sendAndLog({
    to: oldEmail,
    type: "email-change-notice",
    subject: "Your Web Solution email is changing",
    html: emailShell(`
      <h1 style="font-size:22px;margin:0 0 8px">Email change requested</h1>
      <p>A request was made to change this account's email to <strong>${newEmail}</strong>. The change will not take effect until the new address is verified.</p>
      <p>If this wasn't you, sign in immediately and change your password.</p>
    `, "#d92626"),
  });
}

export async function sendInviteEmail(to: string, orgName: string, token: string, role: string) {
  const href = `${app()}/invite/${encodeURIComponent(token)}`;
  return sendAndLog({
    to,
    type: "invite",
    subject: `You're invited to ${orgName} on Web Solution`,
    html: emailShell(`
      <h1 style="font-size:22px;margin:0 0 8px">Join ${orgName}</h1>
      <p>You've been invited as <strong>${role}</strong>. Accept to start monitoring websites with the team.</p>
      ${ctaButton(href, "Accept invitation")}
    `),
  });
}

export async function sendAlertEmail(opts: {
  to: string | string[];
  subject: string;
  intro: string;
  site: string;
  label: string;
  problem: string;
  action: string;
  button: string;
  href: string;
  color: string;
  organizationId?: string;
  websiteId?: string;
  type?: string;
}) {
  return sendAndLog({
    to: opts.to,
    type: opts.type || "alert",
    organizationId: opts.organizationId,
    websiteId: opts.websiteId,
    subject: opts.subject,
    html: emailShell(`
      <p>Hello,</p>
      <p>${opts.intro}</p>
      <div style="background:#f4f6f8;border-radius:12px;padding:14px;margin:16px 0">
        <div style="font-size:13px;color:#5c6673">Website</div>
        <div style="font-weight:800;margin-bottom:8px">${opts.site}</div>
        <div style="font-size:13px;color:#5c6673">${opts.label}</div>
        <div style="font-weight:700;color:${opts.color}">${opts.problem}</div>
      </div>
      <p><strong>What to do:</strong> ${opts.action}</p>
      ${ctaButton(opts.href, opts.button, opts.color)}
    `, opts.color),
  });
}
