import { prisma } from "@/lib/db";
import { withTenant } from "@/lib/http";
import { can, assertCan } from "@/lib/rbac";
import { PLAN_CATALOG } from "@/lib/billing/provider";

export async function GET() {
  return withTenant(async (tenant) => {
    const sub = await prisma.subscription.findUnique({
      where: { organizationId: tenant.organization.id },
      include: { plan: true },
    });
    const invoices = await prisma.invoice.findMany({
      where: { organizationId: tenant.organization.id },
      orderBy: { issuedAt: "desc" },
      take: 12,
    });
    const sites = await prisma.website.count({ where: { organizationId: tenant.organization.id } });
    const members = await prisma.membership.count({ where: { organizationId: tenant.organization.id } });
    return {
      data: {
        plan: sub?.plan,
        status: sub?.status,
        periodEnd: sub?.currentPeriodEnd,
        usage: {
          sites,
          sitesLimit: sub?.plan.websiteLimit ?? 100,
          members,
          membersLimit: sub?.plan.memberLimit ?? 20,
        },
        catalog: PLAN_CATALOG,
        canChangePlan: can(tenant, "org", "billing"),
        invoices: invoices.map((i) => ({
          date: i.issuedAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
          amount: `$${(i.amountCents / 100).toFixed(2)}`,
          status: i.status[0] + i.status.slice(1).toLowerCase(),
        })),
      },
    };
  });
}

export async function POST() {
  return withTenant(async (tenant) => {
    assertCan(tenant, "org", "billing");
    return { ok: false, message: "No payment provider is configured. Plans are tracked; checkout is disabled until BILLING_PROVIDER is set." };
  });
}
