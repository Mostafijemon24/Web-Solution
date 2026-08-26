import { NextRequest, NextResponse } from "next/server";
import { env } from "@/lib/env";
import { completeGoogleConnect, parseOAuthState } from "@/lib/integrations/google";
import { requireTenant } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const e = env();
  try {
    const tenant = await requireTenant();
    const code = req.nextUrl.searchParams.get("code");
    const state = req.nextUrl.searchParams.get("state") || "";
    const parsed = parseOAuthState(state);
    if (!code || !parsed) return NextResponse.redirect(new URL("/integrations?error=google", e.APP_URL));
    if (parsed.organizationId !== tenant.organization.id) {
      return NextResponse.redirect(new URL("/integrations?error=org", e.APP_URL));
    }
    await completeGoogleConnect(parsed.organizationId, parsed.key, code);
    return NextResponse.redirect(new URL(`/integrations?connected=${parsed.key}`, e.APP_URL));
  } catch {
    return NextResponse.redirect(new URL("/integrations?error=google", e.APP_URL));
  }
}
