import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withTenant } from "@/lib/http";

export async function GET() {
  return withTenant(async (tenant) => {
    const rows = await prisma.tourProgress.findMany({ where: { userId: tenant.user.id } });
    return { data: Object.fromEntries(rows.map((r) => [r.page, r.version])) };
  });
}

export async function POST(req: NextRequest) {
  return withTenant(async (tenant) => {
    const body = z.object({ page: z.string(), version: z.number().optional() }).parse(await req.json());
    await prisma.tourProgress.upsert({
      where: { userId_page_version: { userId: tenant.user.id, page: body.page, version: body.version ?? 1 } },
      create: { userId: tenant.user.id, page: body.page, version: body.version ?? 1 },
      update: { completedAt: new Date() },
    });
    return { ok: true };
  });
}
