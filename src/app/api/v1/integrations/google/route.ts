import { NextRequest, NextResponse } from "next/server";
import { withTenant, HttpError } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { googleAuthUrl, googleLoginConfigured, isGoogleIntegrationKey } from "@/lib/integrations/google";
import { env } from "@/lib/env";

export async function GET(req: NextRequest) {
  return withTenant(async (tenant) => {
    assertCan(tenant, "integrations", "manage");
    const key = req.nextUrl.searchParams.get("key");
    if (!key || !isGoogleIntegrationKey(key)) throw new HttpError(400, "Unknown Google integration");
    if (!googleLoginConfigured()) {
      return NextResponse.redirect(new URL("/integrations?error=google-not-configured", env().APP_URL));
    }
    return NextResponse.redirect(googleAuthUrl(tenant.organization.id, key));
  });
}
