import { prisma } from "@/lib/db";
import { withTenant, HttpError } from "@/lib/http";
import { presentRenewal } from "@/lib/queries";
import { NextRequest } from "next/server";
import { z } from "zod";
import { assertCan } from "@/lib/rbac";
import { DataSource } from "@prisma/client";
import { applyHostingService } from "@/lib/integrations/hosting";

export async function GET() {
  return withTenant(async (tenant) => {
    const rows = await prisma.renewalItem.findMany({
      where: { website: { organizationId: tenant.organization.id } },
      include: { website: true },
      orderBy: { expiresAt: "asc" },
    });
    return { data: rows.map(presentRenewal) };
  });
}

export async function POST(req: NextRequest) {
  return withTenant(async (tenant) => {
    assertCan(tenant, "websites", "edit");
    const body = z.object({ websiteId: z.string(), subscriptionId: z.string().min(1) }).parse(await req.json());
    const site = await prisma.website.findFirst({ where: { id: body.websiteId, organizationId: tenant.organization.id } });
    if (!site) throw new HttpError(404, "Website not found");
    const result = await applyHostingService(tenant.organization.id, site.id, body.subscriptionId);
    if (!result.ok) throw new HttpError(400, result.detail || "Could not map Hostinger subscription");
    return { ok: true, source: "HOSTINGER_API", expiresAt: result.expiresAt };
  });
}

export async function PATCH(req: NextRequest) {
  return withTenant(async (tenant) => {
    assertCan(tenant, "websites", "edit");
    const body = z
      .object({
        websiteId: z.string(),
        provider: z.string().min(1),
        plan: z.string().optional(),
        expiresAt: z.string(),
        autoRenew: z.boolean().optional(),
      })
      .parse(await req.json());
    const site = await prisma.website.findFirst({
      where: { id: body.websiteId, organizationId: tenant.organization.id },
      include: { hosting: true },
    });
    if (!site) throw new HttpError(404, "Website not found");
    if (site.hosting?.source === DataSource.HOSTINGER_API && (site.hosting.lastKnownExpiresAt || site.hosting.expiresAt)) {
      throw new HttpError(409, "A verified Hostinger API expiration exists. Manual dates cannot replace it.");
    }
    const expiresAt = new Date(body.expiresAt);
    if (Number.isNaN(expiresAt.getTime())) throw new HttpError(400, "Invalid expiration date");
    await prisma.hostingAccount.upsert({
      where: { websiteId: site.id },
      create: {
        websiteId: site.id,
        provider: body.provider,
        plan: body.plan,
        expiresAt,
        autoRenew: body.autoRenew ?? false,
        source: DataSource.MANUAL,
        status: "manual",
      },
      update: {
        provider: body.provider,
        plan: body.plan,
        expiresAt,
        autoRenew: body.autoRenew ?? false,
        source: DataSource.MANUAL,
        status: "manual",
      },
    });
    const existing = await prisma.renewalItem.findFirst({
      where: { websiteId: site.id, type: "HOSTING" },
    });
    if (existing) {
      await prisma.renewalItem.update({
        where: { id: existing.id },
        data: { expiresAt, provider: body.provider, autoRenew: body.autoRenew ?? false, source: DataSource.MANUAL },
      });
    } else {
      await prisma.renewalItem.create({
        data: {
          websiteId: site.id,
          type: "HOSTING",
          expiresAt,
          provider: body.provider,
          autoRenew: body.autoRenew ?? false,
          source: DataSource.MANUAL,
        },
      });
    }
    return { ok: true, source: "MANUAL", note: "Manually entered hosting dates are not independently verified." };
  });
}
