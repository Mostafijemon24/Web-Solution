import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withTenant } from "@/lib/http";
import { assertCan, roleAccessCopy, roleLabel } from "@/lib/rbac";
import { defaultNotificationKeys, ensureDefaultRules } from "@/lib/notifications/engine";
import { Role } from "@prisma/client";

export async function GET() {
  return withTenant(async (tenant) => {
    await ensureDefaultRules(tenant.organization.id, tenant.user.id);
    const rules = await prisma.notificationRule.findMany({
      where: { organizationId: tenant.organization.id, userId: tenant.user.id },
    });
    const org = await prisma.organization.findUnique({
      where: { id: tenant.organization.id },
      select: {
        id: true,
        name: true,
        slug: true,
        logoPath: true,
        website: true,
        description: true,
        email: true,
        phone: true,
        address: true,
        country: true,
        timezone: true,
      },
    });
    return {
      data: {
        settings: Object.fromEntries(rules.map((r) => [r.key, r.enabled])),
        items: defaultNotificationKeys,
        organization: org,
        roles: (Object.values(Role) as Role[]).map((r) => ({ name: roleLabel(r), access: roleAccessCopy(r) })),
        recipients: ["Admin", "Website Owner", "Client", "Developer", "Support Team"],
      },
    };
  });
}

export async function POST(req: NextRequest) {
  return withTenant(async (tenant) => {
    const body = z.object({ key: z.string(), enabled: z.boolean() }).parse(await req.json());
    await prisma.notificationRule.upsert({
      where: { organizationId_userId_key: { organizationId: tenant.organization.id, userId: tenant.user.id, key: body.key } },
      create: { organizationId: tenant.organization.id, userId: tenant.user.id, key: body.key, enabled: body.enabled, channels: ["EMAIL", "IN_APP"] },
      update: { enabled: body.enabled },
    });
    return { ok: true };
  });
}

export async function PATCH(req: NextRequest) {
  return withTenant(async (tenant) => {
    assertCan(tenant, "org", "manage");
    const body = z
      .object({
        name: z.string().optional(),
        website: z.string().optional(),
        description: z.string().optional(),
        email: z.string().optional(),
        phone: z.string().optional(),
        address: z.string().optional(),
        country: z.string().optional(),
        timezone: z.string().optional(),
      })
      .parse(await req.json());
    await prisma.organization.update({ where: { id: tenant.organization.id }, data: body });
    return { ok: true };
  });
}
