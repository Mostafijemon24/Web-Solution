import { NextRequest, NextResponse } from "next/server";

const PUBLIC = [
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/verify-email-change",
  "/invite",
  "/api/health",
  "/api/v1/auth",
  "/api/v1/agent",
];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/uploads") ||
    pathname === "/favicon.ico" ||
    PUBLIC.some((p) => pathname === p || pathname.startsWith(p + "/"))
  ) {
    return NextResponse.next();
  }
  if (pathname.startsWith("/api/")) {
    if (pathname.startsWith("/api/v1/auth") || pathname.startsWith("/api/v1/agent") || pathname === "/api/health") {
      return NextResponse.next();
    }
    const session = req.cookies.get("ws_session")?.value;
    if (!session) return NextResponse.json({ error: "Sign in required", code: "UNAUTHORIZED" }, { status: 401 });
    return NextResponse.next();
  }
  const session = req.cookies.get("ws_session")?.value;
  if (!session) {
    const origin = process.env.APP_URL || req.nextUrl.origin;
    const url = new URL("/login", origin);
    if (pathname !== "/") url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
