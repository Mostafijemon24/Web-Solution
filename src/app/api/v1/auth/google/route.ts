import { env } from "@/lib/env";
import { NextResponse } from "next/server";

export async function GET() {
  const e = env();
  if (!e.GOOGLE_CLIENT_ID || !e.GOOGLE_CLIENT_SECRET) {
    return NextResponse.redirect(new URL("/login?error=google-not-configured", e.APP_URL));
  }
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.searchParams.set("client_id", e.GOOGLE_CLIENT_ID);
  u.searchParams.set("redirect_uri", `${e.APP_URL}/api/v1/auth/google/callback`);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", "openid email profile");
  u.searchParams.set("prompt", "select_account");
  return NextResponse.redirect(u);
}
