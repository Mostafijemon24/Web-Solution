import { IncidentStatus, Prisma, Severity } from "@prisma/client";
import { prisma } from "../db";
import { notifyOrg } from "../notifications/engine";

function nextPublicId(n: number) {
  return `INC-${1040 + n}`;
}

export async function openOrUpdateIncident(opts: {
  organizationId: string;
  websiteId: string;
  problemId?: string;
  category: string;
  title: string;
  severity: Severity;
  evidence?: Prisma.InputJsonValue;
}) {
  const existing = opts.problemId
    ? await prisma.incident.findFirst({
        where: { problemId: opts.problemId },
        orderBy: { detectedAt: "desc" },
      })
    : await prisma.incident.findFirst({
        where: {
          websiteId: opts.websiteId,
          category: opts.category,
          status: { in: [IncidentStatus.DETECTED, IncidentStatus.INVESTIGATING, IncidentStatus.ACKNOWLEDGED] },
        },
      });
  if (existing) {
    const closed = existing.status === IncidentStatus.RESOLVED || existing.status === IncidentStatus.CLOSED;
    const timeline = Array.isArray(existing.timeline) ? existing.timeline : [];
    await prisma.incident.update({
      where: { id: existing.id },
      data: {
        title: opts.title,
        severity: opts.severity,
        evidence: opts.evidence,
        lastAlertedAt: new Date(),
        ...(closed
          ? {
              status: IncidentStatus.DETECTED,
              recoveredAt: null,
              resolvedAt: null,
              closedAt: null,
              timeline: [...timeline, { at: new Date().toISOString(), status: "Detected" }],
            }
          : {}),
      },
    });
    if (!closed) return { incident: existing, created: false };
    const site = await prisma.website.findUnique({ where: { id: opts.websiteId } });
    const color =
      opts.severity === Severity.CRITICAL ? "#d92626" : opts.severity === Severity.IMPORTANT ? "#e0620a" : "#b4780f";
    await notifyOrg({
      organizationId: opts.organizationId,
      title: opts.title,
      site: site?.name,
      category: opts.severity === Severity.CRITICAL ? "Critical" : "Warning",
      severity: opts.severity,
      href: `/problems/${opts.websiteId}`,
      fingerprint: `${opts.websiteId}:${opts.problemId || opts.category}`,
      email: {
        subject: `${opts.severity === Severity.CRITICAL ? "🔴" : "⚠️"} ${opts.title} — ${site?.name}`,
        intro:
          opts.severity === Severity.CRITICAL
            ? "We found a critical problem that needs your attention right away."
            : "Just a heads up about one of your websites.",
        label: "Problem",
        problem: opts.title,
        action: "Open Web Solution to see what happened and the recommended action.",
        button: "View the problem",
        color,
      },
    });
    return { incident: existing, created: true };
  }

  const count = await prisma.incident.count({ where: { organizationId: opts.organizationId } });
  let incident = null as Awaited<ReturnType<typeof prisma.incident.create>> | null;
  let created = false;
  for (let attempt = 0; attempt < 6 && !incident; attempt++) {
    const publicId =
      attempt === 0 ? nextPublicId(count + 1) : `INC-${1040 + count + 1}-${Date.now().toString(36).toUpperCase()}-${attempt}`;
    try {
      incident = await prisma.incident.create({
        data: {
          publicId,
          organizationId: opts.organizationId,
          websiteId: opts.websiteId,
          problemId: opts.problemId,
          category: opts.category,
          title: opts.title,
          severity: opts.severity,
          status: IncidentStatus.DETECTED,
          evidence: opts.evidence,
          timeline: [{ at: new Date().toISOString(), status: "Detected" }],
          lastAlertedAt: new Date(),
        },
      });
      created = true;
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") throw err;
      if (opts.problemId) {
        const again = await prisma.incident.findFirst({ where: { problemId: opts.problemId }, orderBy: { detectedAt: "desc" } });
        if (again) {
          incident = again;
          created = false;
          break;
        }
      }
      if (attempt < 5) continue;
      throw err;
    }
  }
  if (!incident) throw new Error("Could not allocate incident id");
  if (!created) return { incident, created: false };

  const site = await prisma.website.findUnique({ where: { id: opts.websiteId } });
  const color =
    opts.severity === Severity.CRITICAL ? "#d92626" : opts.severity === Severity.IMPORTANT ? "#e0620a" : "#b4780f";
  await notifyOrg({
    organizationId: opts.organizationId,
    title: opts.title,
    site: site?.name,
    category: opts.severity === Severity.CRITICAL ? "Critical" : "Warning",
    severity: opts.severity,
    href: `/problems/${opts.websiteId}`,
    fingerprint: `${opts.websiteId}:${opts.problemId || opts.category}`,
    email: {
      subject: `${opts.severity === Severity.CRITICAL ? "🔴" : "⚠️"} ${opts.title} — ${site?.name}`,
      intro:
        opts.severity === Severity.CRITICAL
          ? "We found a critical problem that needs your attention right away."
          : "Just a heads up about one of your websites.",
      label: "Problem",
      problem: opts.title,
      action: "Open Web Solution to see what happened and the recommended action.",
      button: "View the problem",
      color,
    },
  });

  return { incident, created: true };
}

export async function recoverIncident(opts: {
  organizationId: string;
  websiteId: string;
  category: string;
  title: string;
}) {
  const existing = await prisma.incident.findFirst({
    where: {
      websiteId: opts.websiteId,
      category: opts.category,
      status: { in: [IncidentStatus.DETECTED, IncidentStatus.INVESTIGATING, IncidentStatus.ACKNOWLEDGED] },
    },
  });
  if (!existing) return null;
  const timeline = Array.isArray(existing.timeline) ? existing.timeline : [];
  await prisma.incident.update({
    where: { id: existing.id },
    data: {
      status: IncidentStatus.RESOLVED,
      recoveredAt: new Date(),
      resolvedAt: new Date(),
      timeline: [...timeline, { at: new Date().toISOString(), status: "Resolved" }],
    },
  });
  const site = await prisma.website.findUnique({ where: { id: opts.websiteId } });
  await notifyOrg({
    organizationId: opts.organizationId,
    title: opts.title,
    site: site?.name,
    category: "Resolved",
    severity: Severity.INFO,
    href: `/problems/${opts.websiteId}`,
    email: {
      subject: `🟢 Website problem resolved — ${site?.name}`,
      intro: "Good news — a problem we alerted you about is now fixed.",
      label: "Resolved",
      problem: opts.title,
      action: "No action needed. We'll keep watching.",
      button: "View website",
      color: "#12a150",
    },
  });
  return existing;
}
