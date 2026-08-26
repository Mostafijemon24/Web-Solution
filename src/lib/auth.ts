import { cookies, headers } from "next/headers";
import { NextRequest } from "next/server";
import { MembershipStatus, Prisma, Role } from "@prisma/client";
import { prisma } from "./db";
import { env } from "./env";
import { randomToken, sha256 } from "./crypto";

export const SESSION_COOKIE = "ws_session";
export const ORG_COOKIE = "ws_org";
const SESSION_DAYS = 30;

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  displayName: string | null;
  photoPath: string | null;
  jobTitle: string | null;
  twoFactorEnabled: boolean;
  emailVerifiedAt: Date | null;
};

export type TenantContext = {
  user: SessionUser;
  sessionId: string;
  organization: {
    id: string;
    name: string;
    slug: string;
    logoPath: string | null;
  };
  membership: {
    id: string;
    role: Role;
    status: MembershipStatus;
  };
};

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: env().NODE_ENV === "production",
    path: "/",
    maxAge,
  };
}

export async function createSession(userId: string, meta: { ip?: string; userAgent?: string; device?: string; browser?: string; os?: string; country?: string; city?: string; remember?: boolean }) {
  const token = randomToken(32);
  const days = meta.remember ? 90 : SESSION_DAYS;
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  await prisma.session.create({
    data: {
      userId,
      tokenHash: sha256(token),
      expiresAt,
      ip: meta.ip,
      userAgent: meta.userAgent,
      device: meta.device,
      browser: meta.browser,
      os: meta.os,
      country: meta.country,
      city: meta.city,
    },
  });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, cookieOptions(days * 24 * 60 * 60));
  return token;
}

export async function destroySession(token?: string) {
  const jar = await cookies();
  const value = token ?? jar.get(SESSION_COOKIE)?.value;
  if (value) {
    await prisma.session.updateMany({
      where: { tokenHash: sha256(value), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  jar.delete(SESSION_COOKIE);
}

export async function destroyOtherSessions(userId: string, currentTokenHash: string) {
  await prisma.session.updateMany({
    where: { userId, tokenHash: { not: currentTokenHash }, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function readSessionToken() {
  const jar = await cookies();
  return jar.get(SESSION_COOKIE)?.value ?? null;
}

export async function getSessionUser(): Promise<{ user: SessionUser; sessionId: string; tokenHash: string } | null> {
  const token = await readSessionToken();
  if (!token) return null;
  const tokenHash = sha256(token);
  const session = await prisma.session.findUnique({
    where: { tokenHash },
    include: { user: true },
  });
  if (!session || session.revokedAt || session.expiresAt < new Date()) return null;
  await prisma.session.update({
    where: { id: session.id },
    data: { lastActiveAt: new Date() },
  });
  const u = session.user;
  return {
    sessionId: session.id,
    tokenHash,
    user: {
      id: u.id,
      email: u.email,
      name: u.name,
      displayName: u.displayName,
      photoPath: u.photoPath,
      jobTitle: u.jobTitle,
      twoFactorEnabled: u.twoFactorEnabled,
      emailVerifiedAt: u.emailVerifiedAt,
    },
  };
}

export async function setActiveOrganization(organizationId: string) {
  const jar = await cookies();
  jar.set(ORG_COOKIE, organizationId, cookieOptions(SESSION_DAYS * 24 * 60 * 60));
}

/** Route handlers only — never call from Server Components. */
export async function ensureActiveOrganizationCookie(userId: string) {
  const existing = await getActiveOrganizationId();
  if (existing) {
    const ok = await prisma.membership.findFirst({
      where: { userId, organizationId: existing, status: MembershipStatus.ACTIVE },
    });
    if (ok) return existing;
  }
  const first = await prisma.membership.findFirst({
    where: { userId, status: MembershipStatus.ACTIVE },
    orderBy: { createdAt: "asc" },
  });
  if (first) await setActiveOrganization(first.organizationId);
  return first?.organizationId ?? null;
}

export async function getActiveOrganizationId() {
  const jar = await cookies();
  return jar.get(ORG_COOKIE)?.value ?? null;
}

export async function getTenant(): Promise<TenantContext | null> {
  const session = await getSessionUser();
  if (!session) return null;
  if (!session.user.emailVerifiedAt) return null;

  const memberships = await prisma.membership.findMany({
    where: { userId: session.user.id, status: { in: [MembershipStatus.ACTIVE] } },
    include: { organization: true },
    orderBy: { createdAt: "asc" },
  });
  if (!memberships.length) return null;

  const preferred = await getActiveOrganizationId();
  const current = memberships.find((m) => m.organizationId === preferred) ?? memberships[0];

  return {
    user: session.user,
    sessionId: session.sessionId,
    organization: {
      id: current.organization.id,
      name: current.organization.name,
      slug: current.organization.slug,
      logoPath: current.organization.logoPath,
    },
    membership: {
      id: current.id,
      role: current.role,
      status: current.status,
    },
  };
}

export async function requireTenant(): Promise<TenantContext> {
  const t = await getTenant();
  if (!t) {
    const err = new Error("UNAUTHORIZED");
    err.name = "UNAUTHORIZED";
    throw err;
  }
  return t;
}

export function clientMeta(req?: NextRequest | Request) {
  const h = req?.headers ?? null;
  const ip =
    h?.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    h?.get("x-real-ip") ||
    "unknown";
  const userAgent = h?.get("user-agent") || "unknown";
  return { ip, userAgent };
}

export async function requestMeta() {
  const h = await headers();
  return {
    ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown",
    userAgent: h.get("user-agent") || "unknown",
  };
}

export const userSelect = {
  id: true,
  email: true,
  name: true,
  displayName: true,
  photoPath: true,
  jobTitle: true,
  twoFactorEnabled: true,
  emailVerifiedAt: true,
} satisfies Prisma.UserSelect;
