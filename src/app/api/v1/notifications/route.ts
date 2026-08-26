import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withTenant } from "@/lib/http";
import { presentNotif, timeAgo } from "@/lib/queries";
import { markNotificationsRead } from "@/lib/notifications/engine";

export async function GET(req: NextRequest) {
  return withTenant(async (tenant) => {
    const filter = new URL(req.url).searchParams.get("filter") || "All";
    const rows = await prisma.notification.findMany({
      where: {
        organizationId: tenant.organization.id,
        userId: tenant.user.id,
        ...(filter !== "All" ? { category: filter } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 80,
    });
    return { data: rows.map((n) => ({ ...presentNotif(n), id: n.id, read: n.read, href: n.href, time: timeAgo(n.createdAt) })) };
  });
}

export async function POST(req: NextRequest) {
  return withTenant(async (tenant) => {
    const body = (await req.json().catch(() => ({}))) as { ids?: string[] };
    await markNotificationsRead(tenant.user.id, body.ids);
    return { ok: true };
  });
}
