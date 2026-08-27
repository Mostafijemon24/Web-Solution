import { AgentConnectionStatus } from "@prisma/client";
import { prisma } from "../db";
import { env } from "../env";
import { probeUrl } from "./probe";
import { agentDisplay, timeAgo } from "./status";
import { expectedHostOf } from "./classify";

export type VerifyResult = {
  connected: boolean;
  checks: Record<string, { ok: boolean; detail: string }>;
};

export async function verifyWebsiteConnection(websiteId: string): Promise<VerifyResult> {
  const site = await prisma.website.findUnique({ where: { id: websiteId }, include: { connection: true } });
  if (!site?.connection) {
    return {
      connected: false,
      checks: {
        external: { ok: false, detail: "Website record missing." },
        agent: { ok: false, detail: "No connection token has been generated." },
        auth: { ok: false, detail: "Not authenticated." },
        websiteMatch: { ok: false, detail: "Cannot match website." },
        heartbeat: { ok: false, detail: "No heartbeat." },
      },
    };
  }
  const conn = site.connection;
  const probe = await probeUrl(site.url);
  const externalOk = probe.status >= 200 && probe.status < 400 && !probe.error;
  const agentFresh = conn.lastHeartbeatAt && Date.now() - conn.lastHeartbeatAt.getTime() < 15 * 60 * 1000;
  const handshakeOk =
    (Boolean(conn.handshakeAt) || Boolean(conn.lastHeartbeatAt)) && conn.agentStatus !== AgentConnectionStatus.AUTH_FAILED;
  const hostMatch =
    !conn.handshakeAt ||
    expectedHostOf(site.url) === expectedHostOf(site.expectedHost ? `https://${site.expectedHost}` : site.url);
  const authOk =
    (Boolean(conn.handshakeAt) || Boolean(conn.lastHeartbeatAt)) && !conn.revokedAt && conn.agentStatus !== AgentConnectionStatus.AUTH_FAILED;
  const checks = {
    external: {
      ok: externalOk,
      detail: probe.error ? probe.error : `HTTP ${probe.status} in ${probe.latencyMs}ms → ${probe.finalUrl}`,
    },
    agent: {
      ok: Boolean(handshakeOk && agentFresh),
      detail: handshakeOk
        ? agentFresh
          ? `Agent ${conn.pluginVersion || "unknown"} responding.`
          : `Last heartbeat ${timeAgo(conn.lastHeartbeatAt)} — stale.`
        : "Install the Web Solution Agent and save the Site ID, token and ingest URL.",
    },
    auth: {
      ok: authOk,
      detail: authOk ? "Site ID and token accepted." : conn.lastError || "Agent has not completed handshake.",
    },
    websiteMatch: {
      ok: hostMatch,
      detail: hostMatch ? `Host ${expectedHostOf(site.url)} matches this workspace site.` : "Agent reported a different website URL.",
    },
    heartbeat: {
      ok: Boolean(agentFresh),
      detail: conn.lastHeartbeatAt ? timeAgo(conn.lastHeartbeatAt) : "No heartbeat received yet.",
    },
  };
  const connected = checks.external.ok && checks.agent.ok && checks.auth.ok && checks.websiteMatch.ok;
  await prisma.websiteConnection.update({
    where: { id: conn.id },
    data: {
      verifiedAt: connected ? new Date() : conn.verifiedAt,
      agentStatus: connected
        ? AgentConnectionStatus.CONNECTED
        : handshakeOk
          ? agentFresh
            ? AgentConnectionStatus.DEGRADED
            : AgentConnectionStatus.STALE
          : AgentConnectionStatus.NEVER_CONNECTED,
      lastError: connected ? null : Object.values(checks).find((c) => !c.ok)?.detail,
    },
  });
  return { connected, checks };
}

export function ingestUrl() {
  return `${env().APP_URL.replace(/\/$/, "")}/api/v1/agent/ingest`;
}
