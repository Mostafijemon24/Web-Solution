import { Role } from "@prisma/client";
import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withTenant, HttpError } from "@/lib/http";
import { changePassword, requestEmailChange } from "@/lib/auth-service";
import { destroyOtherSessions, getSessionUser } from "@/lib/auth";
import { encryptSecret } from "@/lib/crypto";
import path from "path";
import { mkdir, writeFile, unlink } from "fs/promises";
import { env } from "@/lib/env";

export async function GET() {
  return withTenant(async (tenant) => {
    const profile = await prisma.user.findUnique({
      where: { id: tenant.user.id },
      select: {
        id: true,
        email: true,
        emailVerifiedAt: true,
        pendingEmail: true,
        provider: true,
        name: true,
        displayName: true,
        bio: true,
        jobTitle: true,
        phone: true,
        country: true,
        timezone: true,
        language: true,
        personalWebsite: true,
        photoPath: true,
        twoFactorEnabled: true,
        lastPasswordChangeAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    const sessions = await prisma.session.findMany({
      where: { userId: tenant.user.id, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastActiveAt: "desc" },
    });
    const loginActivity = await prisma.accountLoginEvent.findMany({
      where: { userId: tenant.user.id },
      orderBy: { createdAt: "desc" },
      take: 12,
    });
    const session = await getSessionUser();
    return {
      data: {
        profile,
        sessions: sessions.map((s) => ({
          id: s.id,
          device: s.device,
          browser: s.browser,
          os: s.os,
          loc: [s.city, s.country].filter(Boolean).join(", ") || "Unknown",
          last: s.lastActiveAt,
          current: session?.sessionId === s.id,
        })),
        loginActivity: loginActivity.map((l) => ({
          time: l.createdAt,
          device: [l.browser, l.os].filter(Boolean).join(" · "),
          loc: [l.city, l.country].filter(Boolean).join(", ") || "Unknown",
          ok: l.success,
        })),
      },
    };
  });
}

export async function PATCH(req: NextRequest) {
  return withTenant(async (tenant) => {
    const body = z
      .object({
        name: z.string().min(2).optional(),
        displayName: z.string().optional(),
        bio: z.string().optional(),
        jobTitle: z.string().optional(),
        phone: z.string().optional(),
        country: z.string().optional(),
        timezone: z.string().optional(),
        language: z.string().optional(),
        personalWebsite: z.string().optional(),
        theme: z.string().optional(),
        roleView: z.enum(["admin", "client"]).optional(),
      })
      .parse(await req.json());
    await prisma.user.update({
      where: { id: tenant.user.id },
      data: {
        name: body.name,
        displayName: body.displayName,
        bio: body.bio,
        jobTitle: body.jobTitle,
        phone: body.phone,
        country: body.country,
        timezone: body.timezone,
        language: body.language,
        personalWebsite: body.personalWebsite,
      },
    });
    if (body.roleView === "admin" && tenant.membership.role === Role.VIEWER) {
      throw new HttpError(403, "Clients cannot switch into Admin.");
    }
    if (body.theme || body.roleView) {
      await prisma.userPreference.upsert({
        where: { userId: tenant.user.id },
        create: { userId: tenant.user.id, theme: body.theme || "light", roleView: body.roleView || "admin" },
        update: { theme: body.theme, roleView: body.roleView },
      });
    }
    return { ok: true };
  });
}

export async function PUT(req: NextRequest) {
  return withTenant(async (tenant) => {
    const form = await req.formData();
    const action = String(form.get("action") || "upload");
    if (action === "remove") {
      const user = await prisma.user.findUnique({ where: { id: tenant.user.id } });
      if (user?.photoPath) {
        await unlink(path.join(env().UPLOAD_DIR, user.photoPath)).catch(() => {});
      }
      await prisma.user.update({ where: { id: tenant.user.id }, data: { photoPath: null } });
      return { ok: true };
    }
    const file = form.get("photo") as File | null;
    if (!file) throw new HttpError(400, "No photo uploaded");
    if (file.size > env().MAX_UPLOAD_MB * 1024 * 1024) throw new HttpError(400, "Photo is too large");
    const buf = Buffer.from(await file.arrayBuffer());
    const dir = path.join(env().UPLOAD_DIR, "avatars");
    await mkdir(dir, { recursive: true });
    const filename = `${tenant.user.id}-${Date.now()}.jpg`;
    await writeFile(path.join(dir, filename), buf);
    await prisma.user.update({ where: { id: tenant.user.id }, data: { photoPath: `avatars/${filename}` } });
    return { ok: true, path: `avatars/${filename}` };
  });
}

export async function POST(req: NextRequest) {
  return withTenant(async (tenant) => {
    const body = (await req.json()) as Record<string, unknown>;
    const action = String(body.action || "");
    if (action === "change-password") {
      const parsed = z.object({ current: z.string(), next: z.string() }).parse(body);
      await changePassword(tenant.user.id, parsed.current, parsed.next);
      return { ok: true };
    }
    if (action === "change-email") {
      const parsed = z.object({ email: z.string().email(), password: z.string() }).parse(body);
      await requestEmailChange(tenant.user.id, parsed.email, parsed.password);
      return { ok: true };
    }
    if (action === "revoke-others") {
      const session = await getSessionUser();
      if (session) await destroyOtherSessions(tenant.user.id, session.tokenHash);
      return { ok: true };
    }
    if (action === "2fa-setup") {
      const { authenticator } = await import("otplib");
      const QRCode = await import("qrcode");
      const secret = authenticator.generateSecret();
      await prisma.user.update({ where: { id: tenant.user.id }, data: { twoFactorSecretEnc: encryptSecret(secret) } });
      const otpauth = authenticator.keyuri(tenant.user.email, "Web Solution", secret);
      const qr = await QRCode.toDataURL(otpauth);
      return { qr };
    }
    if (action === "2fa-confirm") {
      const { authenticator } = await import("otplib");
      const { decryptSecret } = await import("@/lib/crypto");
      const totp = z.object({ totp: z.string().min(6) }).parse(body).totp;
      const user = await prisma.user.findUnique({ where: { id: tenant.user.id } });
      if (!user?.twoFactorSecretEnc) throw new HttpError(400, "Start 2FA setup first");
      if (!authenticator.check(totp, decryptSecret(user.twoFactorSecretEnc))) throw new HttpError(400, "Invalid code");
      await prisma.user.update({ where: { id: tenant.user.id }, data: { twoFactorEnabled: true } });
      return { ok: true };
    }
    if (action === "2fa-disable") {
      const parsed = z.object({ password: z.string() }).parse(body);
      const { verifyPassword } = await import("@/lib/crypto");
      const user = await prisma.user.findUnique({ where: { id: tenant.user.id } });
      if (!user?.passwordHash || !(await verifyPassword(parsed.password, user.passwordHash))) {
        throw new HttpError(400, "Password is incorrect");
      }
      await prisma.user.update({
        where: { id: tenant.user.id },
        data: { twoFactorEnabled: false, twoFactorSecretEnc: null },
      });
      return { ok: true };
    }
    throw new HttpError(400, "Unknown action");
  });
}
