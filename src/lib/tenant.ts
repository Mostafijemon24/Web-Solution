import { prisma } from "./db";
import { TenantContext } from "./auth";

export function orgWhere(tenant: TenantContext) {
  return { organizationId: tenant.organization.id };
}

export async function getWebsiteForTenant(tenant: TenantContext, websiteId: string) {
  const site = await prisma.website.findFirst({
    where: { id: websiteId, organizationId: tenant.organization.id },
  });
  if (!site) {
    const err = new Error("NOT_FOUND");
    err.name = "NOT_FOUND";
    throw err;
  }
  return site;
}

export async function assertWebsiteOwned(organizationId: string, websiteId: string) {
  const site = await prisma.website.findFirst({
    where: { id: websiteId, organizationId },
    select: { id: true },
  });
  return Boolean(site);
}
