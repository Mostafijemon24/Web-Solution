import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { json, HttpError, errorResponse } from "@/lib/http";
import { sha256 } from "@/lib/crypto";
import { Severity } from "@prisma/client";
import { openOrUpdateIncident } from "@/lib/incidents/engine";
import { notifyOrg } from "@/lib/notifications/engine";
import { env } from "@/lib/env";

function agentAuth(req: NextRequest) {
  const raw = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || req.headers.get("x-agent-token") || "";
  return raw;
}

async function siteFromToken(token: string) {
  if (!token) throw new HttpError(401, "Missing agent token");
  const conn = await prisma.websiteConnection.findFirst({
    where: { tokenHash: sha256(token), revokedAt: null },
    include: { website: true },
  });
  if (!conn) throw new HttpError(401, "Invalid agent token");
  return conn;
}

export async function POST(req: NextRequest) {
  try {
    const conn = await siteFromToken(agentAuth(req));
    const body = (await req.json()) as {
      kind?: string;
      pluginVersion?: string;
      heartbeat?: boolean;
      users?: { username: string; email?: string; role: string; createdAt?: string; ip?: string }[];
      loginEvents?: { type: string; username: string; ip?: string; country?: string }[];
      files?: { path: string; hash: string; kind?: string }[];
      malware?: { finding: string; detail: string; confidence?: string; path?: string }[];
      backups?: { kind: string; success: boolean; takenAt: string }[];
      errors?: unknown;
    };

    await prisma.websiteConnection.update({
      where: { id: conn.id },
      data: {
        lastHeartbeatAt: new Date(),
        pluginVersion: body.pluginVersion,
      },
    });
    await prisma.website.update({ where: { id: conn.websiteId }, data: { lastSyncAt: new Date() } });

    if (body.users) {
      for (const u of body.users) {
        const existing = await prisma.monitoredUser.findUnique({
          where: { websiteId_username: { websiteId: conn.websiteId, username: u.username } },
        });
        if (!existing) {
          await prisma.monitoredUser.create({
            data: {
              websiteId: conn.websiteId,
              username: u.username,
              email: u.email,
              role: u.role,
              createdOn: u.createdAt ? new Date(u.createdAt) : new Date(),
              source: "agent",
              metadata: { ip: u.ip },
            },
          });
          const elevated = /admin|administrator|super/i.test(u.role);
          await openOrUpdateIncident({
            organizationId: conn.website.organizationId,
            websiteId: conn.websiteId,
            category: elevated ? "NewAdmin" : "NewUser",
            title: elevated
              ? `A new administrator account was created (${u.username}).`
              : `A new WordPress user was created (${u.username}).`,
            severity: elevated ? Severity.CRITICAL : Severity.WARNING,
            evidence: { username: u.username, email: u.email, role: u.role, ip: u.ip },
          });
        }
      }
    }

    if (body.loginEvents) {
      const cfg = await prisma.bruteForceConfig.findUnique({ where: { organizationId: conn.website.organizationId } });
      for (const e of body.loginEvents) {
        await prisma.loginEvent.create({
          data: {
            websiteId: conn.websiteId,
            type: e.type,
            username: e.username,
            ip: e.ip,
            country: e.country,
            risk: e.type === "Failed" ? "High" : "Low",
          },
        });
      }
      const failed = await prisma.loginEvent.count({
        where: {
          websiteId: conn.websiteId,
          type: "Failed",
          createdAt: { gte: new Date(Date.now() - (cfg?.shortMinutes || env().BF_WINDOW_SHORT_MINUTES) * 60 * 1000) },
        },
      });
      if (failed >= (cfg?.shortCount || env().BF_THRESHOLD_SHORT)) {
        await openOrUpdateIncident({
          organizationId: conn.website.organizationId,
          websiteId: conn.websiteId,
          category: "BruteForce",
          title: `Brute-force pattern detected — ${failed} failed attempts.`,
          severity: Severity.CRITICAL,
          evidence: { failed, windowMinutes: cfg?.shortMinutes || env().BF_WINDOW_SHORT_MINUTES },
        });
      }
    }

    if (body.files) {
      for (const f of body.files) {
        const baseline = await prisma.fileBaseline.findUnique({
          where: { websiteId_path: { websiteId: conn.websiteId, path: f.path } },
        });
        if (!baseline) {
          await prisma.fileBaseline.create({ data: { websiteId: conn.websiteId, path: f.path, hash: f.hash } });
        } else if (baseline.hash !== f.hash) {
          await prisma.fileChange.create({
            data: {
              websiteId: conn.websiteId,
              path: f.path,
              kind: "MODIFIED",
              hash: f.hash,
              previousHash: baseline.hash,
            },
          });
          await openOrUpdateIncident({
            organizationId: conn.website.organizationId,
            websiteId: conn.websiteId,
            category: "FileIntegrity",
            title: `Unexpected file change detected (${f.path}).`,
            severity: /wp-config|\.htaccess|index\.php/i.test(f.path) ? Severity.CRITICAL : Severity.IMPORTANT,
            evidence: { path: f.path, hash: f.hash },
          });
        }
      }
    }

    if (body.malware) {
      for (const m of body.malware) {
        await prisma.malwareEvent.create({
          data: {
            websiteId: conn.websiteId,
            finding: m.finding,
            detail: m.detail,
            confidence: (m.confidence as "POSSIBLE") || "POSSIBLE",
            path: m.path,
          },
        });
        await openOrUpdateIncident({
          organizationId: conn.website.organizationId,
          websiteId: conn.websiteId,
          category: "Malware",
          title: m.finding,
          severity: m.confidence === "CONFIRMED" ? Severity.CRITICAL : Severity.WARNING,
          evidence: { detail: m.detail, path: m.path, confidence: m.confidence || "POSSIBLE" },
        });
      }
    }

    if (body.backups) {
      for (const b of body.backups) {
        await prisma.backupRecord.create({
          data: {
            websiteId: conn.websiteId,
            kind: b.kind,
            success: b.success,
            takenAt: new Date(b.takenAt),
          },
        });
      }
    }

    await prisma.agentEvent.create({
      data: { websiteId: conn.websiteId, kind: body.kind || "heartbeat", payload: body as object },
    });

    return json({ ok: true, siteId: conn.sitePublicId });
  } catch (err) {
    return errorResponse(err);
  }
}
