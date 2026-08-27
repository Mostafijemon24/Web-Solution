import { MembershipStatus, Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "./db";
import { hashPassword, passwordMeetsPolicy, randomToken, sha256, slugify, verifyPassword } from "./crypto";
import { createSession, destroySession, SESSION_COOKIE, ensureActiveOrganizationCookie } from "./auth";
import { sendEmailChangeNotice, sendEmailChangeVerify, sendInviteEmail, sendPasswordResetEmail, sendVerificationEmail } from "./email/templates";
import { ensureDefaultRules } from "./notifications/engine";
import { audit } from "./audit";
import { parseUa } from "./ua";
import { PLAN_CATALOG } from "./billing/provider";
import { cookies } from "next/headers";

export const registerSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email(),
  password: z.string().min(8),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  remember: z.boolean().optional(),
  totp: z.string().optional(),
});

async function uniqueSlug(base: string) {
  const s = slugify(base);
  let candidate = s;
  let i = 1;
  while (await prisma.organization.findUnique({ where: { slug: candidate } })) {
    candidate = `${s}-${i++}`;
  }
  return candidate;
}

export async function ensurePlans() {
  for (const p of PLAN_CATALOG) {
    await prisma.plan.upsert({
      where: { key: p.key },
      create: {
        key: p.key,
        name: p.name,
        priceCents: p.priceCents,
        websiteLimit: p.websiteLimit,
        memberLimit: p.memberLimit,
        custom: "custom" in p && Boolean(p.custom),
      },
      update: {
        name: p.name,
        priceCents: p.priceCents,
        websiteLimit: p.websiteLimit,
        memberLimit: p.memberLimit,
      },
    });
  }
}

export async function createOrganizationForOwner(userId: string, name: string) {
  await ensurePlans();
  const org = await prisma.organization.create({
    data: {
      name,
      slug: await uniqueSlug(name),
      memberships: { create: { userId, role: Role.OWNER, status: MembershipStatus.ACTIVE } },
    },
  });
  const plan = await prisma.plan.findUnique({ where: { key: "agency" } });
  if (plan) {
    await prisma.subscription.create({
      data: {
        organizationId: org.id,
        planId: plan.id,
        status: "TRIALING",
        currentPeriodEnd: new Date(Date.now() + 14 * 86400000),
      },
    });
  }
  await prisma.healthWeightConfig.create({ data: { organizationId: org.id } });
  await prisma.bruteForceConfig.create({ data: { organizationId: org.id } });
  const defaultIntegrations = [
    { key: "wp", name: "WordPress Agent", kind: "Companion plugin", status: "not_configured" },
    { key: "gsc", name: "Google Search Console", kind: "OAuth · Search data", status: "not_configured" },
    { key: "ga4", name: "Google Analytics 4", kind: "OAuth · Traffic", status: "not_configured" },
    { key: "psi", name: "PageSpeed Insights", kind: "Performance", status: "not_configured" },
    { key: "cloudflare", name: "Cloudflare", kind: "DNS · SSL · Firewall", status: "not_configured" },
    { key: "smtp", name: "SMTP / SendGrid", kind: "SMTP · SendGrid · Gmail", status: "not_configured" },
    { key: "hosting", name: "Hosting provider", kind: "Renewals · Hostinger API", status: "not_configured" },
  ];
  await prisma.integration.createMany({
    data: defaultIntegrations.map((i) => ({ organizationId: org.id, ...i })),
  });
  await ensureDefaultRules(org.id, userId);
  return org;
}

export async function registerUser(input: z.infer<typeof registerSchema>, meta: { ip?: string }) {
  if (!passwordMeetsPolicy(input.password)) {
    throw Object.assign(new Error("Password must be 8+ characters with upper, lower, number and symbol."), { name: "VALIDATION" });
  }
  const email = input.email.toLowerCase().trim();
  const exists = await prisma.user.findUnique({ where: { email } });
  if (exists) throw Object.assign(new Error("An account with that email already exists."), { name: "VALIDATION" });
  const user = await prisma.user.create({
    data: {
      email,
      name: input.name.trim(),
      displayName: input.name.trim().split(" ")[0],
      passwordHash: await hashPassword(input.password),
      lastPasswordChangeAt: new Date(),
    },
  });
  await createOrganizationForOwner(user.id, `${input.name.trim()}'s workspace`);
  const token = randomToken(32);
  await prisma.emailVerificationToken.create({
    data: { email, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 24 * 3600 * 1000) },
  });
  await sendVerificationEmail(email, token);
  await audit({ userId: user.id, action: "auth.register", ip: meta.ip });
  return { userId: user.id, email };
}

export async function verifyEmail(token: string) {
  const row = await prisma.emailVerificationToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!row || row.usedAt || row.expiresAt < new Date()) {
    throw Object.assign(new Error("This verification link is invalid or expired."), { name: "VALIDATION" });
  }
  await prisma.$transaction([
    prisma.emailVerificationToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
    prisma.user.updateMany({ where: { email: row.email }, data: { emailVerifiedAt: new Date() } }),
  ]);
  return { email: row.email };
}

export async function resendVerification(email: string) {
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user || user.emailVerifiedAt) return;
  const token = randomToken(32);
  await prisma.emailVerificationToken.create({
    data: { email: user.email, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 24 * 3600 * 1000) },
  });
  await sendVerificationEmail(user.email, token);
}

export async function loginUser(input: z.infer<typeof loginSchema>, meta: { ip?: string; userAgent?: string }) {
  const email = input.email.toLowerCase().trim();
  const user = await prisma.user.findUnique({ where: { email } });
  const ua = parseUa(meta.userAgent);
  const fail = async (reason: string) => {
    await prisma.accountLoginEvent.create({
      data: { email, success: false, ip: meta.ip, reason, ...ua, userId: user?.id },
    });
    throw Object.assign(new Error("Invalid email or password."), { name: "UNAUTHORIZED" });
  };
  if (!user || !user.passwordHash) await fail("unknown");
  const ok = await verifyPassword(input.password, user!.passwordHash!);
  if (!ok) await fail("password");
  if (!user!.emailVerifiedAt) {
    throw Object.assign(new Error("Please verify your email before signing in."), { name: "UNVERIFIED" });
  }
  if (user!.twoFactorEnabled) {
    if (!input.totp) {
      return { needs2fa: true as const, email };
    }
    const { authenticator } = await import("otplib");
    const { decryptSecret } = await import("./crypto");
    if (!user!.twoFactorSecretEnc) await fail("2fa");
    const secret = decryptSecret(user!.twoFactorSecretEnc!);
    if (!authenticator.check(input.totp, secret)) await fail("totp");
  }
  await prisma.accountLoginEvent.create({
    data: { email, success: true, ip: meta.ip, userId: user!.id, ...ua },
  });
  await createSession(user!.id, { ip: meta.ip, userAgent: meta.userAgent, ...ua, remember: input.remember });
  await ensureActiveOrganizationCookie(user!.id);
  await audit({ userId: user!.id, action: "auth.login", ip: meta.ip });
  return { needs2fa: false as const, userId: user!.id };
}

export async function logoutCurrent() {
  await destroySession();
}

export async function requestPasswordReset(emailRaw: string) {
  const email = emailRaw.toLowerCase().trim();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) return;
  await prisma.passwordResetToken.updateMany({ where: { email, usedAt: null }, data: { usedAt: new Date() } });
  const token = randomToken(32);
  await prisma.passwordResetToken.create({
    data: { email, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 30 * 60 * 1000) },
  });
  await sendPasswordResetEmail(email, token);
}

export async function resetPassword(token: string, password: string) {
  if (!passwordMeetsPolicy(password)) {
    throw Object.assign(new Error("Password must be 8+ characters with upper, lower, number and symbol."), { name: "VALIDATION" });
  }
  const row = await prisma.passwordResetToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!row || row.usedAt || row.expiresAt < new Date()) {
    throw Object.assign(new Error("This reset link is invalid or expired."), { name: "VALIDATION" });
  }
  const user = await prisma.user.findUnique({ where: { email: row.email } });
  if (!user) throw Object.assign(new Error("Account not found."), { name: "VALIDATION" });
  await prisma.$transaction([
    prisma.passwordResetToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
    prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password), lastPasswordChangeAt: new Date() } }),
    prisma.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);
  await audit({ userId: user.id, action: "auth.password_reset" });
}

export async function changePassword(userId: string, current: string, next: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user?.passwordHash) throw Object.assign(new Error("Password login is not available for this account."), { name: "VALIDATION" });
  if (!(await verifyPassword(current, user.passwordHash))) {
    throw Object.assign(new Error("Current password is incorrect."), { name: "VALIDATION" });
  }
  if (!passwordMeetsPolicy(next)) {
    throw Object.assign(new Error("Password must be 8+ characters with upper, lower, number and symbol."), { name: "VALIDATION" });
  }
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: await hashPassword(next), lastPasswordChangeAt: new Date() },
  });
  await audit({ userId, action: "auth.password_change" });
}

export async function requestEmailChange(userId: string, newEmailRaw: string, password: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user?.passwordHash) throw Object.assign(new Error("Confirm your password to change email."), { name: "VALIDATION" });
  if (!(await verifyPassword(password, user.passwordHash))) {
    throw Object.assign(new Error("Current password is incorrect."), { name: "VALIDATION" });
  }
  const newEmail = newEmailRaw.toLowerCase().trim();
  if (newEmail === user.email) throw Object.assign(new Error("That is already your email."), { name: "VALIDATION" });
  const taken = await prisma.user.findUnique({ where: { email: newEmail } });
  if (taken) throw Object.assign(new Error("That email is already in use."), { name: "VALIDATION" });
  const token = randomToken(32);
  await prisma.user.update({
    where: { id: userId },
    data: {
      pendingEmail: newEmail,
      pendingEmailTokenHash: sha256(token),
      pendingEmailExpiresAt: new Date(Date.now() + 24 * 3600 * 1000),
    },
  });
  await sendEmailChangeVerify(newEmail, token);
  await sendEmailChangeNotice(user.email, newEmail);
  await audit({ userId, action: "auth.email_change_requested", metadata: { newEmail } });
}

export async function confirmEmailChange(token: string) {
  const hash = sha256(token);
  const user = await prisma.user.findFirst({
    where: { pendingEmailTokenHash: hash, pendingEmailExpiresAt: { gt: new Date() } },
  });
  if (!user?.pendingEmail) throw Object.assign(new Error("This confirmation link is invalid or expired."), { name: "VALIDATION" });
  await prisma.user.update({
    where: { id: user.id },
    data: {
      email: user.pendingEmail,
      pendingEmail: null,
      pendingEmailTokenHash: null,
      pendingEmailExpiresAt: null,
      emailVerifiedAt: new Date(),
    },
  });
  await audit({ userId: user.id, action: "auth.email_changed" });
}

export async function createInvitation(organizationId: string, invitedById: string, emailRaw: string, role: Role) {
  if (role === Role.OWNER) throw Object.assign(new Error("Cannot invite an owner."), { name: "VALIDATION" });
  const email = emailRaw.toLowerCase().trim();
  const token = randomToken(32);
  await prisma.invitation.create({
    data: {
      organizationId,
      email,
      role,
      tokenHash: sha256(token),
      invitedById,
      expiresAt: new Date(Date.now() + 7 * 86400000),
    },
  });
  const org = await prisma.organization.findUnique({ where: { id: organizationId } });
  await sendInviteEmail(email, org?.name || "a workspace", token, role.replace("_", " ").toLowerCase());
  return token;
}

export async function acceptInvitation(token: string, userId: string) {
  const inv = await prisma.invitation.findUnique({ where: { tokenHash: sha256(token) } });
  if (!inv || inv.revokedAt || inv.acceptedAt || inv.expiresAt < new Date()) {
    throw Object.assign(new Error("This invitation is invalid or expired."), { name: "VALIDATION" });
  }
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.email.toLowerCase() !== inv.email.toLowerCase()) {
    throw Object.assign(new Error("Sign in with the invited email address to accept."), { name: "FORBIDDEN" });
  }
  await prisma.$transaction([
    prisma.invitation.update({ where: { id: inv.id }, data: { acceptedAt: new Date() } }),
    prisma.membership.upsert({
      where: { organizationId_userId: { organizationId: inv.organizationId, userId } },
      create: { organizationId: inv.organizationId, userId, role: inv.role, status: MembershipStatus.ACTIVE },
      update: { role: inv.role, status: MembershipStatus.ACTIVE },
    }),
  ]);
  await ensureDefaultRules(inv.organizationId, userId);
}

export async function googleEnabled() {
  const { env } = await import("./env");
  return Boolean(env().GOOGLE_CLIENT_ID && env().GOOGLE_CLIENT_SECRET);
}

export async function readSessionCookie() {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}
