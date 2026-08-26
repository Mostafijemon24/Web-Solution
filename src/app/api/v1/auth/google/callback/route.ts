import { NextRequest, NextResponse } from "next/server";
import { env } from "@/lib/env";
import { prisma } from "@/lib/db";
import { createSession, ensureActiveOrganizationCookie } from "@/lib/auth";
import { createOrganizationForOwner } from "@/lib/auth-service";
import { parseUa } from "@/lib/ua";
import { clientMeta } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const e = env();
  const code = req.nextUrl.searchParams.get("code");
  if (!code) return NextResponse.redirect(new URL("/login?error=google", e.APP_URL));
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: e.GOOGLE_CLIENT_ID,
      client_secret: e.GOOGLE_CLIENT_SECRET,
      redirect_uri: `${e.APP_URL}/api/v1/auth/google/callback`,
      grant_type: "authorization_code",
    }),
  });
  const tokens = (await tokenRes.json()) as { access_token?: string };
  if (!tokens.access_token) return NextResponse.redirect(new URL("/login?error=google", e.APP_URL));
  const profileRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const profile = (await profileRes.json()) as { id: string; email: string; name: string; verified_email?: boolean };
  if (!profile.email) return NextResponse.redirect(new URL("/login?error=google", e.APP_URL));
  let user = await prisma.user.findFirst({ where: { OR: [{ googleId: profile.id }, { email: profile.email.toLowerCase() }] } });
  if (!user) {
    user = await prisma.user.create({
      data: {
        email: profile.email.toLowerCase(),
        name: profile.name || profile.email,
        displayName: profile.name?.split(" ")[0],
        googleId: profile.id,
        provider: "GOOGLE",
        emailVerifiedAt: new Date(),
      },
    });
    await createOrganizationForOwner(user.id, `${user.name}'s workspace`);
  } else if (!user.googleId) {
    await prisma.user.update({
      where: { id: user.id },
      data: { googleId: profile.id, emailVerifiedAt: user.emailVerifiedAt ?? new Date() },
    });
  }
  const meta = clientMeta(req);
  await createSession(user.id, { ...meta, ...parseUa(meta.userAgent) });
  await ensureActiveOrganizationCookie(user.id);
  return NextResponse.redirect(new URL("/dashboard", e.APP_URL));
}
