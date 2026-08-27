import { NextRequest } from "next/server";
import { AgentConnectionStatus, FileChangeKind, Severity } from "@prisma/client";
import { prisma } from "@/lib/db";
import { json, HttpError, errorResponse } from "@/lib/http";
import { sha256 } from "@/lib/crypto";
import { openOrUpdateIncident } from "@/lib/incidents/engine";
import { env } from "@/lib/env";
import { expectedHostOf, isElevatedRole, loginRisk, replayTooOld, roleEscalation, bruteForceTriggered, classifyFilePath } from "@/lib/monitoring/classify";
import { scanContent, scanStatus, scannerVersion } from "@/lib/monitoring/malware";
import { FindingSeverity } from "@prisma/client";

function agentAuth(req: NextRequest, bodyToken?: string) {
  return (
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    req.headers.get("x-agent-token") ||
    (bodyToken && bodyToken.trim()) ||
    ""
  );
}

async function siteFromToken(token: string, siteId?: string) {
  if (!token) throw new HttpError(401, "Missing agent token");
  const conn = await prisma.websiteConnection.findFirst({
    where: { tokenHash: sha256(token), revokedAt: null },
    include: { website: true },
  });
  if (!conn) throw new HttpError(401, "Invalid agent token");
  if (siteId && conn.sitePublicId !== siteId) {
    await prisma.websiteConnection.update({
      where: { id: conn.id },
      data: { agentStatus: AgentConnectionStatus.AUTH_FAILED, lastError: "Site ID does not match this token." },
    });
    throw new HttpError(403, "Site ID does not match this token");
  }
  return conn;
}

type AgentBody = {
  kind?: string;
  siteId?: string;
  ts?: number;
  nonce?: string;
  pluginVersion?: string;
  wpVersion?: string;
  phpVersion?: string;
  homeUrl?: string;
  theme?: string;
  plugins?: { name: string; version?: string; active?: boolean }[];
  heartbeat?: boolean;
  usersBaseline?: boolean;
  users?: { username: string; email?: string; role: string; createdAt?: string; wpUserId?: string }[];
  userEvents?: { type: "created" | "role" | "deleted"; username: string; email?: string; role: string; previousRole?: string; ip?: string }[];
  loginEvents?: { type: string; username: string; ip?: string; country?: string; userAgent?: string; role?: string; wpUserId?: string }[];
  files?: { path: string; hash: string; size?: number; kind?: string }[];
  malware?: { finding: string; detail: string; confidence?: string; path?: string; indicator?: string }[];
  malwareScan?: { status: string; filesScanned?: number; threats?: number; samples?: { path: string; content?: string }[] };
  backups?: { kind: string; success: boolean; takenAt: string; provider?: string; sizeBytes?: number }[];
  ticket?: string;
  cron?: unknown;
  db?: unknown;
  errors?: unknown;
};

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as AgentBody & { token?: string };
    if (body.ts && replayTooOld(body.ts)) throw new HttpError(401, "Stale agent request");
    const conn = await siteFromToken(agentAuth(req, body.token), body.siteId);
    const site = conn.website;

    if (body.homeUrl) {
      const reported = expectedHostOf(body.homeUrl);
      const expected = expectedHostOf(site.url);
      if (reported !== expected) {
        await prisma.websiteConnection.update({
          where: { id: conn.id },
          data: { lastError: `Agent host ${reported} does not match ${expected}`, agentStatus: AgentConnectionStatus.DEGRADED },
        });
        throw new HttpError(403, "Website URL does not match this Site ID");
      }
    }

    if (body.kind === "login-redeem") {
      const ticket = String(body.ticket || "");
      if (!ticket) throw new HttpError(400, "Missing login ticket");
      const hash = sha256(ticket);
      const rows = await prisma.agentEvent.findMany({
        where: { websiteId: conn.websiteId, kind: "login-ticket", createdAt: { gte: new Date(Date.now() - 3 * 60 * 1000) } },
        orderBy: { createdAt: "desc" },
        take: 20,
      });
      const match = rows.find((e) => {
        const p = e.payload as { hash?: string; exp?: number; used?: boolean };
        return p.hash === hash && !p.used && typeof p.exp === "number" && p.exp > Date.now();
      });
      if (!match) throw new HttpError(401, "Login link expired or already used");
      await prisma.agentEvent.update({
        where: { id: match.id },
        data: { payload: { ...(match.payload as object), used: true } },
      });
      await prisma.websiteConnection.update({
        where: { id: conn.id },
        data: { lastHeartbeatAt: new Date(), lastError: null, agentStatus: AgentConnectionStatus.CONNECTED },
      });
      return json({ ok: true, login: true });
    }

    const handshake = body.kind === "handshake" || body.kind === "heartbeat" || body.heartbeat;
    await prisma.websiteConnection.update({
      where: { id: conn.id },
      data: {
        lastHeartbeatAt: new Date(),
        handshakeAt: conn.handshakeAt ?? new Date(),
        pluginVersion: body.pluginVersion,
        wpVersion: body.wpVersion,
        phpVersion: body.phpVersion,
        themeName: body.theme,
        pluginsJson: body.plugins ? (body.plugins as object) : undefined,
        agentStatus: AgentConnectionStatus.CONNECTED,
        lastError: null,
        verifiedAt: conn.verifiedAt ?? (body.kind === "handshake" ? new Date() : conn.verifiedAt),
      },
    });
    await prisma.website.update({ where: { id: conn.websiteId }, data: { lastSyncAt: new Date() } });

    if (body.kind === "handshake") {
      await prisma.websiteConnection.update({
        where: { id: conn.id },
        data: { handshakeAt: new Date(), verifiedAt: new Date(), agentStatus: AgentConnectionStatus.CONNECTED },
      });
    }

    if (body.users) {
      const baselined = Boolean(conn.usersBaselinedAt) || body.usersBaseline === false;
      if (!conn.usersBaselinedAt) {
        for (const u of body.users) {
          await prisma.monitoredUser.upsert({
            where: { websiteId_username: { websiteId: conn.websiteId, username: u.username } },
            create: {
              websiteId: conn.websiteId,
              username: u.username,
              email: u.email,
              role: u.role,
              expected: true,
              createdOn: u.createdAt ? new Date(u.createdAt) : new Date(),
              source: "agent-baseline",
            },
            update: { email: u.email, role: u.role, expected: true },
          });
        }
        await prisma.websiteConnection.update({ where: { id: conn.id }, data: { usersBaselinedAt: new Date() } });
      } else if (baselined) {
        for (const u of body.users) {
          await prisma.monitoredUser.updateMany({
            where: { websiteId: conn.websiteId, username: u.username },
            data: { email: u.email, role: u.role },
          });
        }
      }
    }

    if (body.userEvents) {
      for (const ev of body.userEvents) {
        if (ev.type === "created") {
          await prisma.monitoredUser.upsert({
            where: { websiteId_username: { websiteId: conn.websiteId, username: ev.username } },
            create: {
              websiteId: conn.websiteId,
              username: ev.username,
              email: ev.email,
              role: ev.role,
              expected: false,
              createdOn: new Date(),
              source: "agent-event",
              metadata: { ip: ev.ip },
            },
            update: { role: ev.role, email: ev.email },
          });
          const elevated = isElevatedRole(ev.role);
          await openOrUpdateIncident({
            organizationId: site.organizationId,
            websiteId: conn.websiteId,
            category: elevated ? "NewAdmin" : "NewUser",
            title: elevated
              ? `A new administrator account was created (${ev.username}).`
              : `A new WordPress user was created (${ev.username}).`,
            severity: elevated ? Severity.CRITICAL : Severity.WARNING,
            evidence: { username: ev.username, email: ev.email, role: ev.role, ip: ev.ip },
          });
        }
        if (ev.type === "role") {
          const prev = ev.previousRole || "";
          const kind = roleEscalation(prev, ev.role);
          await prisma.monitoredUser.updateMany({
            where: { websiteId: conn.websiteId, username: ev.username },
            data: { role: ev.role },
          });
          if (kind === "NEW_ADMIN" || kind === "ESCALATION") {
            await openOrUpdateIncident({
              organizationId: site.organizationId,
              websiteId: conn.websiteId,
              category: kind === "NEW_ADMIN" ? "NewAdmin" : "RoleEscalation",
              title:
                kind === "NEW_ADMIN"
                  ? `${ev.username} was promoted to administrator.`
                  : `${ev.username} gained a higher WordPress role (${prev} → ${ev.role}).`,
              severity: Severity.CRITICAL,
              evidence: { username: ev.username, previousRole: prev, role: ev.role },
            });
          }
        }
        if (ev.type === "deleted") {
          await prisma.monitoredUser.deleteMany({ where: { websiteId: conn.websiteId, username: ev.username } });
          await openOrUpdateIncident({
            organizationId: site.organizationId,
            websiteId: conn.websiteId,
            category: "UserDeleted",
            title: `WordPress user ${ev.username} was deleted.`,
            severity: isElevatedRole(ev.role) ? Severity.IMPORTANT : Severity.WARNING,
            evidence: { username: ev.username, role: ev.role },
          });
        }
      }
    }

    if (body.loginEvents) {
      const cfg = await prisma.bruteForceConfig.findUnique({ where: { organizationId: site.organizationId } });
      const shortMin = cfg?.shortMinutes || env().BF_WINDOW_SHORT_MINUTES;
      const shortCount = cfg?.shortCount || env().BF_THRESHOLD_SHORT;
      for (const e of body.loginEvents) {
        const recentIps = await prisma.loginEvent.findMany({
          where: { websiteId: conn.websiteId, username: e.username, type: "Success" },
          orderBy: { createdAt: "desc" },
          take: 20,
          select: { ip: true },
        });
        const newIp = Boolean(e.ip) && !recentIps.some((r) => r.ip === e.ip);
        const failedInWindow = await prisma.loginEvent.count({
          where: {
            websiteId: conn.websiteId,
            type: "Failed",
            createdAt: { gte: new Date(Date.now() - shortMin * 60 * 1000) },
          },
        });
        const followedFailures = e.type === "Success" && failedInWindow > 0;
        const risk = loginRisk({ type: e.type, failedInWindow, newIp, followedFailures });
        await prisma.loginEvent.create({
          data: {
            websiteId: conn.websiteId,
            type: e.type,
            username: e.username,
            wpUserId: e.wpUserId,
            role: e.role,
            ip: e.ip,
            country: e.country,
            userAgent: e.userAgent,
            risk: risk.risk,
            metadata: { reasons: risk.reasons },
          },
        });
        if (risk.risk === "High" || risk.risk === "Critical") {
          await openOrUpdateIncident({
            organizationId: site.organizationId,
            websiteId: conn.websiteId,
            category: "SuspiciousLogin",
            title: `Suspicious login activity for ${e.username} (${risk.risk}).`,
            severity: risk.risk === "Critical" ? Severity.CRITICAL : Severity.IMPORTANT,
            evidence: { username: e.username, ip: e.ip, reasons: risk.reasons },
          });
        }
      }
      const failed = await prisma.loginEvent.count({
        where: {
          websiteId: conn.websiteId,
          type: "Failed",
          createdAt: { gte: new Date(Date.now() - shortMin * 60 * 1000) },
        },
      });
      if (bruteForceTriggered(failed, shortCount)) {
        await openOrUpdateIncident({
          organizationId: site.organizationId,
          websiteId: conn.websiteId,
          category: "BruteForce",
          title: `Brute-force pattern detected — ${failed} failed attempts.`,
          severity: Severity.CRITICAL,
          evidence: { failed, windowMinutes: shortMin },
        });
      }
    }

    const maintenance = site.maintenanceUntil && site.maintenanceUntil > new Date();
    if (body.files) {
      const existingCount = await prisma.fileBaseline.count({ where: { websiteId: conn.websiteId } });
      const establishing = existingCount === 0;
      for (const f of body.files) {
        const kind = (f.kind || "MODIFIED").toUpperCase();
        if (establishing && kind !== "DELETED") {
          await prisma.fileBaseline.create({
            data: { websiteId: conn.websiteId, path: f.path, hash: f.hash, size: f.size },
          });
          continue;
        }
        const baseline = await prisma.fileBaseline.findUnique({
          where: { websiteId_path: { websiteId: conn.websiteId, path: f.path } },
        });
        if (!baseline && kind !== "DELETED") {
          await prisma.fileBaseline.create({
            data: { websiteId: conn.websiteId, path: f.path, hash: f.hash, size: f.size },
          });
          continue;
        }
        if (kind === "DELETED" || (baseline && baseline.hash !== f.hash)) {
          await prisma.fileChange.create({
            data: {
              websiteId: conn.websiteId,
              path: f.path,
              kind: (kind === "CREATED" ? FileChangeKind.CREATED : kind === "DELETED" ? FileChangeKind.DELETED : FileChangeKind.MODIFIED),
              hash: f.hash,
              previousHash: baseline?.hash,
              prevSize: baseline?.size,
              newSize: f.size,
              classification: classifyFilePath(f.path),
              maintenance: Boolean(maintenance),
            },
          });
          if (!maintenance) {
            await openOrUpdateIncident({
              organizationId: site.organizationId,
              websiteId: conn.websiteId,
              category: "FileIntegrity",
              title: `Unexpected file change detected (${f.path}).`,
              severity: classifyFilePath(f.path) === "critical" ? Severity.CRITICAL : Severity.IMPORTANT,
              evidence: { path: f.path, hash: f.hash, previousHash: baseline?.hash, kind },
            });
          }
        }
      }
    }

    if (body.malwareScan?.samples) {
      const hits = body.malwareScan.samples.flatMap((s) => (s.content ? scanContent(s.path, s.content) : []));
      const status = scanStatus(hits);
      const scan = await prisma.malwareScan.create({
        data: {
          websiteId: conn.websiteId,
          organizationId: site.organizationId,
          status,
          filesScanned: body.malwareScan.filesScanned || body.malwareScan.samples.length,
          threats: hits.filter((h) => h.severity === "CRITICAL" || h.confidence === "HIGH_CONFIDENCE" || h.confidence === "CONFIRMED").length,
          suspiciousCount: hits.filter((h) => h.severity !== "CRITICAL").length,
          scannerVersion: scannerVersion(),
          startedAt: new Date(),
          completedAt: new Date(),
          evidence: hits as object,
        },
      });
      for (const m of hits) {
        await prisma.malwareFinding.create({
          data: {
            scanId: scan.id,
            websiteId: conn.websiteId,
            filePath: m.path,
            findingType: m.layer,
            severity: m.severity as FindingSeverity,
            confidence: m.confidence,
            signature: m.indicator,
            evidence: m.detail,
          },
        });
        await prisma.malwareEvent.create({
          data: {
            websiteId: conn.websiteId,
            finding: m.finding,
            detail: m.detail,
            confidence: m.confidence,
            indicator: m.indicator,
            path: m.path,
          },
        });
        await openOrUpdateIncident({
          organizationId: site.organizationId,
          websiteId: conn.websiteId,
          category: "Malware",
          title: m.finding,
          severity: m.severity === "CRITICAL" ? Severity.CRITICAL : m.severity === "HIGH" ? Severity.IMPORTANT : Severity.WARNING,
          evidence: { detail: m.detail, path: m.path, confidence: m.confidence, scanner: scannerVersion() },
        });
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
            indicator: m.indicator,
            path: m.path,
          },
        });
        await openOrUpdateIncident({
          organizationId: site.organizationId,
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
            provider: b.provider,
            sizeBytes: b.sizeBytes,
          },
        });
      }
    }

    const { token: _omitToken, ...safeBody } = body;
    await prisma.agentEvent.create({
      data: { websiteId: conn.websiteId, kind: body.kind || (handshake ? "heartbeat" : "event"), payload: { ...safeBody, malwareScan: body.malwareScan ? { status: body.malwareScan.status, filesScanned: body.malwareScan.filesScanned } : undefined } as object },
    });

    return json({ ok: true, siteId: conn.sitePublicId });
  } catch (err) {
    return errorResponse(err);
  }
}
