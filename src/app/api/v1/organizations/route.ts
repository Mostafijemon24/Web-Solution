import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { setActiveOrganization } from "@/lib/auth";
import { withTenant, HttpError } from "@/lib/http";
import { createOrganizationForOwner } from "@/lib/auth-service";

export async function GET() {
  return withTenant(async (tenant) => {
    const memberships = await prisma.membership.findMany({
      where: { userId: tenant.user.id, status: "ACTIVE" },
      include: { organization: { include: { subscription: { include: { plan: true } } } } },
    });
    return {
      data: memberships.map((m) => ({
        id: m.organization.id,
        name: m.organization.name,
        role: m.role,
        plan: m.organization.subscription?.plan.name,
      })),
    };
  });
}

export async function POST(req: NextRequest) {
  return withTenant(async (tenant) => {
    const body = z.object({ name: z.string().min(2) }).parse(await req.json());
    const org = await createOrganizationForOwner(tenant.user.id, body.name);
    await setActiveOrganization(org.id);
    return { data: { id: org.id, name: org.name, slug: org.slug } };
  });
}

export async function PATCH(req: NextRequest) {
  return withTenant(async (tenant) => {
    const body = z.object({ organizationId: z.string() }).parse(await req.json());
    const m = await prisma.membership.findFirst({
      where: { userId: tenant.user.id, organizationId: body.organizationId, status: "ACTIVE" },
    });
    if (!m) throw new HttpError(403, "You are not a member of that workspace");
    await setActiveOrganization(body.organizationId);
    return { ok: true };
  });
}
