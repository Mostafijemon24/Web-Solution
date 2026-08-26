import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withTenant, HttpError } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { presentWebsite } from "@/lib/queries";
import { randomToken, sha256, tokenPreview } from "@/lib/crypto";
import { runWebsiteMonitor } from "@/lib/monitoring/engine";

const createSchema = z.object({
  url: z.string().min(3),
  name: z.string().min(2),
  clientName: z.string().optional(),
});

export async function GET() {
  return withTenant(async (tenant) => {
    const sites = await prisma.website.findMany({
      where: { organizationId: tenant.organization.id },
      include: { certificate: true, domain: true, problems: { where: { open: true }, take: 1 }, connection: true },
      orderBy: { name: "asc" },
    });
    return { data: sites.map(presentWebsite) };
  });
}

export async function POST(req: NextRequest) {
  return withTenant(async (tenant) => {
    assertCan(tenant, "websites", "create");
    const body = createSchema.parse(await req.json());
    const url = body.url.startsWith("http") ? body.url : `https://${body.url}`;
    const token = randomToken(32);
    const site = await prisma.website.create({
      data: {
        organizationId: tenant.organization.id,
        name: body.name,
        url,
        clientName: body.clientName,
        status: "NOT_MONITORED",
        connection: {
          create: {
            sitePublicId: `site_${randomToken(8)}`,
            tokenHash: sha256(token),
            tokenPreview: tokenPreview(token),
            connectStep: 1,
          },
        },
      },
      include: { connection: true },
    });
    return {
      data: {
        website: presentWebsite(site),
        token,
        sitePublicId: site.connection?.sitePublicId,
        preview: site.connection?.tokenPreview,
      },
    };
  });
}

export async function PATCH(req: NextRequest) {
  return withTenant(async (tenant) => {
    const body = z
      .object({
        id: z.string(),
        name: z.string().optional(),
        clientName: z.string().optional(),
        paused: z.boolean().optional(),
        connectStep: z.number().optional(),
        verify: z.boolean().optional(),
        scan: z.boolean().optional(),
      })
      .parse(await req.json());
    const site = await prisma.website.findFirst({
      where: { id: body.id, organizationId: tenant.organization.id },
      include: { connection: true },
    });
    if (!site) throw new HttpError(404, "Website not found");
    if (body.paused != null) assertCan(tenant, "websites", "pause");
    if (body.name || body.clientName) assertCan(tenant, "websites", "edit");
    await prisma.website.update({
      where: { id: site.id },
      data: {
        name: body.name,
        clientName: body.clientName,
        monitoringPaused: body.paused,
        status: body.paused ? "PAUSED" : undefined,
      },
    });
    if (body.connectStep && site.connection) {
      await prisma.websiteConnection.update({ where: { websiteId: site.id }, data: { connectStep: body.connectStep } });
    }
    if (body.verify && site.connection) {
      await prisma.websiteConnection.update({
        where: { websiteId: site.id },
        data: { verifiedAt: new Date(), lastHeartbeatAt: new Date() },
      });
      await prisma.website.update({ where: { id: site.id }, data: { status: "HEALTHY" } });
    }
    if (body.scan) {
      await runWebsiteMonitor(site.id);
    }
    return { ok: true };
  });
}

export async function DELETE(req: NextRequest) {
  return withTenant(async (tenant) => {
    assertCan(tenant, "websites", "delete");
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) throw new HttpError(400, "Missing id");
    const site = await prisma.website.findFirst({ where: { id, organizationId: tenant.organization.id } });
    if (!site) throw new HttpError(404, "Website not found");
    await prisma.website.delete({ where: { id } });
    return { ok: true };
  });
}
