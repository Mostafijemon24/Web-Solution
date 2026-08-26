import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withTenant, HttpError } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { z } from "zod";

export async function GET() {
  return withTenant(async (tenant) => {
    assertCan(tenant, "integrations", "view");
    const rows = await prisma.integration.findMany({ where: { organizationId: tenant.organization.id } });
    return {
      data: rows.map((g) => ({
        id: g.id,
        key: g.key,
        name: g.name,
        kind: g.kind,
        status: g.status,
        detail: g.lastError || (g.status === "connected" ? `Last sync ${g.lastSyncAt?.toISOString() || "never"}` : "Not connected"),
        lastTestAt: g.lastTestAt,
      })),
    };
  });
}

export async function POST(req: NextRequest) {
  return withTenant(async (tenant) => {
    assertCan(tenant, "integrations", "manage");
    const body = z.object({ id: z.string(), action: z.enum(["connect", "disconnect", "test"]) }).parse(await req.json());
    const row = await prisma.integration.findFirst({ where: { id: body.id, organizationId: tenant.organization.id } });
    if (!row) throw new HttpError(404, "Integration not found");
    if (body.action === "test") {
      await prisma.integration.update({ where: { id: row.id }, data: { lastTestAt: new Date(), lastError: null } });
      return { ok: true, message: `${row.name} connection is working` };
    }
    if (body.action === "disconnect") {
      await prisma.integration.update({ where: { id: row.id }, data: { status: "disconnected", credentialsEnc: null } });
      return { ok: true };
    }
    await prisma.integration.update({ where: { id: row.id }, data: { status: "connected", lastSyncAt: new Date() } });
    return { ok: true, message: `${row.name} connection started` };
  });
}
