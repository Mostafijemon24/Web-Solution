import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { TenantContext, requireTenant } from "./auth";
import { PermissionAction, PermissionGroup, assertCan } from "./rbac";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function json<T>(data: T, init?: { status?: number }) {
  return NextResponse.json(data, { status: init?.status ?? 200 });
}

export function errorResponse(err: unknown) {
  if (err instanceof HttpError) {
    return NextResponse.json({ error: err.message, code: err.code ?? "ERROR" }, { status: err.status });
  }
  if (err instanceof ZodError) {
    return NextResponse.json(
      { error: "Validation failed", code: "VALIDATION", issues: err.issues },
      { status: 400 },
    );
  }
  if (err instanceof Error) {
    if (err.name === "UNAUTHORIZED" || err.message === "UNAUTHORIZED") {
      return NextResponse.json({ error: err.message === "UNAUTHORIZED" ? "Sign in required" : err.message, code: "UNAUTHORIZED" }, { status: 401 });
    }
    if (err.name === "UNVERIFIED") {
      return NextResponse.json({ error: err.message, code: "UNVERIFIED" }, { status: 403 });
    }
    if (err.name === "FORBIDDEN" || err.message === "FORBIDDEN") {
      return NextResponse.json({ error: "You do not have permission to do that", code: "FORBIDDEN" }, { status: 403 });
    }
    if (err.name === "VALIDATION" || err.name === "NOT_FOUND") {
      return NextResponse.json({ error: err.message, code: err.name }, { status: err.name === "NOT_FOUND" ? 404 : 400 });
    }
    if ((err as Error & { status?: number }).status === 429) {
      return NextResponse.json({ error: err.message, code: "RATE_LIMIT" }, { status: 429 });
    }
  }
  console.error("[api]", err);
  return NextResponse.json({ error: "Something went wrong", code: "SERVER" }, { status: 500 });
}

export async function withTenant<T>(
  fn: (tenant: TenantContext) => Promise<T>,
  permission?: { group: PermissionGroup; action: string },
) {
  try {
    const tenant = await requireTenant();
    if (permission) {
      assertCan(tenant, permission.group, permission.action as PermissionAction<typeof permission.group>);
    }
    const result = await fn(tenant);
    if (result instanceof Response) return result;
    return json(result);
  } catch (err) {
    return errorResponse(err);
  }
}

export function parseBody<T>(schema: { parse: (v: unknown) => T }, raw: unknown): T {
  return schema.parse(raw);
}
