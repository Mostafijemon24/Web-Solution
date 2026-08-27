import { NextRequest } from "next/server";
import { z } from "zod";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { withTenant, HttpError } from "@/lib/http";
import { assertCan, roleLabel } from "@/lib/rbac";
import { acceptInvitation, createInvitation } from "@/lib/auth-service";

export async function GET() {
  return withTenant(async (tenant) => {
    assertCan(tenant, "team", "view");
    const members = await prisma.membership.findMany({
      where: { organizationId: tenant.organization.id },
      include: { user: { select: { name: true, email: true } } },
      orderBy: { createdAt: "asc" },
    });
    const invites = await prisma.invitation.findMany({
      where: { organizationId: tenant.organization.id, acceptedAt: null, revokedAt: null },
    });
    return {
      data: {
        members: members.map((m) => ({
          id: m.id,
          userId: m.userId,
          name: m.user.name,
          email: m.user.email,
          role: roleLabel(m.role),
          roleKey: m.role,
          status: m.status === "INVITED" ? "Invited" : m.status === "SUSPENDED" ? "Suspended" : "Active",
          initial: m.user.name[0]?.toUpperCase() || "?",
        })),
        invites: invites.map((i) => ({
          id: i.id,
          email: i.email,
          role: roleLabel(i.role),
          status: "Invited",
          initial: i.email[0]?.toUpperCase() || "?",
          name: i.email,
        })),
      },
    };
  });
}

export async function POST(req: NextRequest) {
  return withTenant(async (tenant) => {
    const body = (await req.json()) as Record<string, unknown>;
    const action = String(body.action || "invite");
    if (action === "invite") {
      assertCan(tenant, "team", "invite");
      const parsed = z.object({ email: z.string().email(), role: z.nativeEnum(Role) }).parse(body);
      await createInvitation(tenant.organization.id, tenant.user.id, parsed.email, parsed.role);
      return { ok: true };
    }
    if (action === "resend") {
      assertCan(tenant, "team", "invite");
      const parsed = z.object({ id: z.string() }).parse(body);
      const inv = await prisma.invitation.findFirst({ where: { id: parsed.id, organizationId: tenant.organization.id } });
      if (!inv) throw new HttpError(404, "Invitation not found");
      await prisma.invitation.update({ where: { id: inv.id }, data: { revokedAt: new Date() } });
      await createInvitation(tenant.organization.id, tenant.user.id, inv.email, inv.role);
      return { ok: true };
    }
    if (action === "revoke") {
      assertCan(tenant, "team", "manage");
      const parsed = z.object({ id: z.string() }).parse(body);
      await prisma.invitation.updateMany({
        where: { id: parsed.id, organizationId: tenant.organization.id },
        data: { revokedAt: new Date() },
      });
      return { ok: true };
    }
    if (action === "role") {
      assertCan(tenant, "team", "manage");
      const parsed = z.object({ membershipId: z.string(), role: z.nativeEnum(Role) }).parse(body);
      const m = await prisma.membership.findFirst({ where: { id: parsed.membershipId, organizationId: tenant.organization.id } });
      if (!m) throw new HttpError(404, "Member not found");
      if (m.role === Role.OWNER) throw new HttpError(400, "Cannot change the owner role");
      await prisma.membership.update({ where: { id: m.id }, data: { role: parsed.role } });
      return { ok: true };
    }
    if (action === "remove" || action === "suspend") {
      assertCan(tenant, "team", "manage");
      const parsed = z.object({ membershipId: z.string() }).parse(body);
      const m = await prisma.membership.findFirst({ where: { id: parsed.membershipId, organizationId: tenant.organization.id } });
      if (!m) throw new HttpError(404, "Member not found");
      if (m.role === Role.OWNER) throw new HttpError(400, "Cannot remove the owner");
      if (action === "remove") await prisma.membership.delete({ where: { id: m.id } });
      else await prisma.membership.update({ where: { id: m.id }, data: { status: "SUSPENDED" } });
      return { ok: true };
    }
    throw new HttpError(400, "Unknown action");
  });
}
