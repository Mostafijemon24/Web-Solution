import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withTenant } from "@/lib/http";
import { presentNotif, timeAgo } from "@/lib/queries";
import { dismissNotifications, markNotificationsRead } from "@/lib/notifications/engine";
import { listWhere } from "@/lib/notifications/actions";

export async function GET(req: NextRequest) {
  return withTenant(async (tenant) => {
    const filter = new URL(req.url).searchParams.get("filter") || "All";
    const orgId = tenant.organization.id;
    const userId = tenant.user.id;
    const where = listWhere(orgId, userId, filter);
    const unreadWhere = listWhere(orgId, userId, "Unread");
    const [rows, unreadCount, allCount, criticalCount, warningCount, resolvedCount] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 80,
      }),
      prisma.notification.count({ where: unreadWhere }),
      prisma.notification.count({ where: listWhere(orgId, userId, "All") }),
      prisma.notification.count({ where: listWhere(orgId, userId, "Critical") }),
      prisma.notification.count({ where: listWhere(orgId, userId, "Warning") }),
      prisma.notification.count({ where: listWhere(orgId, userId, "Resolved") }),
    ]);
    return {
      data: rows.map((n) => ({ ...presentNotif(n), id: n.id, read: n.read, href: n.href, time: timeAgo(n.createdAt) })),
      unreadCount,
      showing: rows.length,
      limit: 80,
      counts: { All: allCount, Unread: unreadCount, Critical: criticalCount, Warning: warningCount, Resolved: resolvedCount },
    };
  });
}

export async function POST(req: NextRequest) {
  return withTenant(async (tenant) => {
    const body = (await req.json().catch(() => ({}))) as { ids?: string[]; action?: string };
    const ids = Array.isArray(body.ids) ? body.ids.filter((id) => typeof id === "string" && id.length > 0).slice(0, 200) : undefined;
    const action = body.action || "read";
    const orgId = tenant.organization.id;
    const userId = tenant.user.id;
    if (!["read", "read-all", "dismiss", "dismiss-all"].includes(action)) {
      const err = new Error("Unsupported notification action");
      err.name = "VALIDATION";
      throw err;
    }
    if ((action === "read" || action === "dismiss") && !ids?.length) {
      const err = new Error("Notification ids are required");
      err.name = "VALIDATION";
      throw err;
    }
    if (action === "dismiss" || action === "dismiss-all") {
      await dismissNotifications(userId, orgId, action === "dismiss-all" ? undefined : ids);
    } else {
      await markNotificationsRead(userId, orgId, action === "read-all" ? undefined : ids);
    }
    const unreadCount = await prisma.notification.count({
      where: listWhere(orgId, userId, "Unread"),
    });
    return { ok: true, unreadCount };
  });
}
