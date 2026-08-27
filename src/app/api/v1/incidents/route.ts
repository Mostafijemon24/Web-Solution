import { NextRequest } from "next/server";
import { z } from "zod";
import { IncidentStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { withTenant, HttpError } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { timeAgo } from "@/lib/queries";

export async function GET(req: NextRequest) {
  return withTenant(async (tenant) => {
    const filter = new URL(req.url).searchParams.get("filter") || "All";
    const where = {
      organizationId: tenant.organization.id,
      ...(filter === "Active" ? { status: { in: [IncidentStatus.DETECTED, IncidentStatus.INVESTIGATING, IncidentStatus.ACKNOWLEDGED] } } : {}),
      ...(filter === "Critical" ? { severity: "CRITICAL" as const } : {}),
      ...(filter === "Resolved" ? { status: { in: [IncidentStatus.RESOLVED, IncidentStatus.CLOSED] } } : {}),
    };
    const rows = await prisma.incident.findMany({
      where,
      include: { website: { include: { connection: true } }, problem: true },
      orderBy: { detectedAt: "desc" },
      take: 100,
    });
    return {
      data: rows.map((i) => ({
        id: i.id,
        publicId: i.publicId,
        site: i.website.name,
        host: i.website.url.replace(/^https?:\/\//, "").replace(/\/$/, ""),
        url: i.website.url,
        websiteId: i.websiteId,
        agentConnected: Boolean(i.website.connection?.handshakeAt || i.website.connection?.lastHeartbeatAt),
        title: i.title,
        severity: i.severity,
        status: i.status,
        detected: timeAgo(i.detectedAt),
        category: i.category,
        problemId: i.problemId,
        evidence: i.evidence,
        timeline: i.timeline,
        meaning: i.problem?.meaning,
        cause: i.problem?.meaning,
        code: i.problem?.fingerprint || i.category,
        action: i.problem?.action,
        who: i.problem?.who,
        tech: i.evidence,
      })),
    };
  });
}

export async function POST(req: NextRequest) {
  return withTenant(async (tenant) => {
    const body = z.object({ id: z.string(), action: z.enum(["ack", "resolve", "close"]) }).parse(await req.json());
    const inc = await prisma.incident.findFirst({ where: { id: body.id, organizationId: tenant.organization.id } });
    if (!inc) throw new HttpError(404, "Incident not found");
    const timeline = Array.isArray(inc.timeline) ? inc.timeline : [];
    if (body.action === "ack") {
      assertCan(tenant, "incidents", "ack");
      await prisma.incident.update({
        where: { id: inc.id },
        data: {
          status: IncidentStatus.ACKNOWLEDGED,
          acknowledgedAt: new Date(),
          timeline: [...timeline, { at: new Date().toISOString(), status: "Acknowledged" }],
        },
      });
    } else if (body.action === "resolve") {
      assertCan(tenant, "incidents", "resolve");
      await prisma.incident.update({
        where: { id: inc.id },
        data: {
          status: IncidentStatus.RESOLVED,
          resolvedAt: new Date(),
          timeline: [...timeline, { at: new Date().toISOString(), status: "Resolved" }],
        },
      });
      if (inc.problemId) await prisma.problem.update({ where: { id: inc.problemId }, data: { open: false, resolvedAt: new Date() } });
    } else {
      assertCan(tenant, "incidents", "resolve");
      await prisma.incident.update({
        where: { id: inc.id },
        data: {
          status: IncidentStatus.CLOSED,
          closedAt: new Date(),
          timeline: [...timeline, { at: new Date().toISOString(), status: "Closed" }],
        },
      });
    }
    return { ok: true };
  });
}
