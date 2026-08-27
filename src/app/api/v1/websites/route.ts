import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withTenant, HttpError } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { presentWebsite } from "@/lib/queries";
import { randomToken, sha256, tokenPreview } from "@/lib/crypto";
import { drainSlowJobs, enqueueSlowChecks, runWebsiteMonitor } from "@/lib/monitoring/engine";
import { runJob } from "@/lib/monitoring/jobs";
import { ingestUrl, verifyWebsiteConnection } from "@/lib/monitoring/verify";
import { AgentConnectionStatus } from "@prisma/client";

function newSitePublicId() {
  return `ws_${randomToken(8).replace(/[^a-zA-Z0-9]/g, "").slice(0, 16).toUpperCase()}`;
}

const createSchema = z.object({
  url: z.string().min(3),
  name: z.string().min(2),
  clientName: z.string().optional(),
});

export async function GET() {
  return withTenant(async (tenant) => {
    const sites = await prisma.website.findMany({
      where: { organizationId: tenant.organization.id },
      include: { certificate: true, domain: true, hosting: true, problems: { where: { open: true }, take: 1 }, connection: true, performance: true, smtp: true, backups: { orderBy: { takenAt: "desc" }, take: 1 } },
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
        expectedHost: new URL(url).hostname,
        connection: {
          create: {
            sitePublicId: newSitePublicId(),
            tokenHash: sha256(token),
            tokenPreview: tokenPreview(token),
            agentStatus: AgentConnectionStatus.NEVER_CONNECTED,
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
        ingestUrl: ingestUrl(),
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
        regenerateToken: z.boolean().optional(),
        revokeToken: z.boolean().optional(),
        testConnection: z.boolean().optional(),
        maintenanceUntil: z.string().nullable().optional(),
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
        maintenanceUntil: body.maintenanceUntil === null ? null : body.maintenanceUntil ? new Date(body.maintenanceUntil) : undefined,
      },
    });
    if (body.connectStep && site.connection) {
      await prisma.websiteConnection.update({ where: { websiteId: site.id }, data: { connectStep: body.connectStep } });
    }
    if (body.revokeToken && site.connection) {
      await prisma.websiteConnection.update({
        where: { websiteId: site.id },
        data: { revokedAt: new Date(), agentStatus: AgentConnectionStatus.DISCONNECTED, verifiedAt: null },
      });
      return { ok: true, revoked: true };
    }
    if (body.regenerateToken && site.connection) {
      const token = randomToken(32);
      await prisma.websiteConnection.update({
        where: { websiteId: site.id },
        data: {
          tokenHash: sha256(token),
          tokenPreview: tokenPreview(token),
          revokedAt: null,
          verifiedAt: null,
          handshakeAt: null,
          agentStatus: AgentConnectionStatus.NEVER_CONNECTED,
        },
      });
      return { ok: true, token, sitePublicId: site.connection.sitePublicId, ingestUrl: ingestUrl() };
    }
    if ((body.verify || body.testConnection) && site.connection) {
      const result = await verifyWebsiteConnection(site.id);
      return { ok: result.connected, ...result, ingestUrl: ingestUrl(), sitePublicId: site.connection.sitePublicId };
    }
    if (body.scan) {
      try {
        const { jobId } = await runJob("website-health-check", site.id, () => runWebsiteMonitor(site.id, { includeSlow: false }));
        const queued = await enqueueSlowChecks(site.id).catch((err) => {
          console.error("[scan] enqueue", err);
          return [];
        });
        void drainSlowJobs(6).catch((err) => console.error("[scan] slow drain", err));
        return {
          ok: true,
          scanId: jobId,
          status: queued.length ? "COMPLETED_WITH_PENDING_CHECKS" : "COMPLETED",
        };
      } catch (err) {
        console.error("[scan]", err);
        return {
          ok: true,
          status: "SCAN_FAILED",
          message: err instanceof Error ? err.message : "Initial scan could not finish. Monitoring will retry on the next scheduled check.",
        };
      }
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
