import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withTenant, HttpError } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { timeAgo } from "@/lib/queries";
import { FileChangeReview } from "@prisma/client";

export async function GET() {
  return withTenant(async (tenant) => {
    assertCan(tenant, "security", "view");
    const [loginEvents, users, files, malware, incidents] = await Promise.all([
      prisma.loginEvent.findMany({
        where: { website: { organizationId: tenant.organization.id } },
        include: { website: true },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.monitoredUser.findMany({
        where: { website: { organizationId: tenant.organization.id } },
        include: { website: true },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.fileChange.findMany({
        where: { website: { organizationId: tenant.organization.id } },
        include: { website: true },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.malwareEvent.findMany({
        where: { website: { organizationId: tenant.organization.id } },
        include: { website: true },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
      prisma.incident.findMany({
        where: { organizationId: tenant.organization.id },
        include: { website: true },
        orderBy: { detectedAt: "desc" },
        take: 20,
      }),
    ]);
    const pendingFiles = files.filter((f) => f.review === "PENDING").length;
    const openMalware = malware.filter((m) => m.open).length;
    const openCrit = incidents.filter((i) => i.status !== "RESOLVED" && i.status !== "CLOSED" && i.severity === "CRITICAL").length;
    const score = Math.max(15, Math.min(99, 100 - pendingFiles * 4 - openMalware * 12 - openCrit * 18));
    return {
      data: {
        score,
        scoreBand: score >= 90 ? "Excellent" : score >= 75 ? "Good, watch it" : score >= 50 ? "At risk" : "Critical",
        loginEvents: loginEvents.map((e) => ({
          time: e.createdAt.toISOString().slice(11, 16),
          type: e.type,
          user: e.username,
          site: e.website.name,
          ip: e.ip,
          country: e.country,
          risk: e.risk,
        })),
        users: users.map((u) => ({
          username: u.username,
          site: u.website.name,
          role: u.role,
          created: u.createdOn ? timeAgo(u.createdOn) : timeAgo(u.createdAt),
          status: u.expected ? "Expected" : /admin/i.test(u.role) ? "New admin" : "Unexpected",
        })),
        files: files.map((f) => ({
          id: f.id,
          site: f.website.name,
          file: f.path,
          changed: timeAgo(f.createdAt),
          hash: f.hash ? `${f.hash.slice(0, 4)}…${f.hash.slice(-3)}` : "—",
          status: f.review === "PENDING" ? "Needs review" : f.review === "APPROVED" ? "Approved change" : f.review,
        })),
        malware: malware.map((m) => ({
          site: m.website.name,
          finding: m.finding,
          detail: m.detail,
          confidence: m.confidence === "HIGH_CONFIDENCE" ? "High" : m.confidence[0] + m.confidence.slice(1).toLowerCase().replace("_", " "),
        })),
        incidents: incidents.map((i) => ({
          id: i.publicId,
          site: i.website.name,
          title: i.title,
          severity: i.severity,
          detected: timeAgo(i.detectedAt),
          websiteId: i.websiteId,
        })),
      },
    };
  });
}

export async function PATCH(req: NextRequest) {
  return withTenant(async (tenant) => {
    assertCan(tenant, "security", "review");
    const body = z
      .object({
        fileChangeId: z.string(),
        review: z.enum(["APPROVED", "IGNORED", "BASELINE_UPDATED"]),
      })
      .parse(await req.json());
    const change = await prisma.fileChange.findFirst({
      where: { id: body.fileChangeId, website: { organizationId: tenant.organization.id } },
    });
    if (!change) throw new HttpError(404, "File change not found");
    const review = body.review as FileChangeReview;
    await prisma.fileChange.update({
      where: { id: change.id },
      data: { review, reviewedAt: new Date() },
    });
    if (review === "APPROVED" || review === "BASELINE_UPDATED") {
      if (change.hash) {
        await prisma.fileBaseline.upsert({
          where: { websiteId_path: { websiteId: change.websiteId, path: change.path } },
          create: { websiteId: change.websiteId, path: change.path, hash: change.hash },
          update: { hash: change.hash },
        });
      }
    }
    return { ok: true };
  });
}

