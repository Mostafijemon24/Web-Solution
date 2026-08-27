import { AgentConnectionStatus } from "@prisma/client";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withTenant, HttpError } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { z } from "zod";
import { clearCreds, isPositiveStatus, publicStatusLabel, STATUS } from "@/lib/integrations/secrets";
import { connectPagespeed } from "@/lib/integrations/pagespeed";
import { connectOrgSmtp, sendTestEmail, verifySmtp, orgSmtp } from "@/lib/integrations/smtp";
import { connectCloudflare, selectCloudflareZone } from "@/lib/integrations/cloudflare";
import { connectHosting } from "@/lib/integrations/hosting";
import { googleAuthUrl, googleLoginConfigured, selectGoogleResource } from "@/lib/integrations/google";
import { env } from "@/lib/env";

const CATALOG = [
  { key: "wp", name: "WordPress Agent", kind: "Companion plugin" },
  { key: "gsc", name: "Google Search Console", kind: "OAuth · Search data" },
  { key: "ga4", name: "Google Analytics 4", kind: "OAuth · Traffic" },
  { key: "psi", name: "PageSpeed Insights", kind: "Performance" },
  { key: "cloudflare", name: "Cloudflare", kind: "DNS · SSL · Firewall" },
  { key: "smtp", name: "SMTP / SendGrid", kind: "SMTP · SendGrid · Gmail" },
  { key: "hosting", name: "Hosting provider", kind: "Renewals · Hostinger API" },
];

async function ensureCatalog(organizationId: string) {
  for (const item of CATALOG) {
    await prisma.integration.upsert({
      where: { organizationId_key: { organizationId, key: item.key } },
      create: { organizationId, ...item, status: STATUS.NOT_CONFIGURED },
      update: { name: item.name, kind: item.kind },
    });
  }
}

function needsCredential(key: string, status: string) {
  if (isPositiveStatus(status) || status === STATUS.CONNECTING) return false;
  return ["psi", "smtp", "cloudflare", "hosting"].includes(key);
}

export async function GET() {
  return withTenant(async (tenant) => {
    assertCan(tenant, "integrations", "view");
    await ensureCatalog(tenant.organization.id);
    const rows = await prisma.integration.findMany({ where: { organizationId: tenant.organization.id } });
    const staleMs = 15 * 60 * 1000;
    const linkedWhere = {
      website: { organizationId: tenant.organization.id },
      revokedAt: null,
      agentStatus: { notIn: [AgentConnectionStatus.AUTH_FAILED, AgentConnectionStatus.DISCONNECTED] },
      OR: [{ handshakeAt: { not: null } }, { lastHeartbeatAt: { not: null } }],
    };
    const [linked, live] = await Promise.all([
      prisma.websiteConnection.count({ where: linkedWhere }),
      prisma.websiteConnection.count({
        where: { website: { organizationId: tenant.organization.id }, lastHeartbeatAt: { gte: new Date(Date.now() - staleMs) } },
      }),
    ]);
    const data = [];
    for (const g of rows) {
      let status = g.status || STATUS.NOT_CONFIGURED;
      if (g.key !== "wp" && (status === "disconnected" || (status === "connected" && !g.lastVerifiedAt && !g.lastTestAt))) {
        status = STATUS.NOT_CONFIGURED;
      }
      let detail = g.lastError || "";
      if (g.key === "wp") {
        status = live ? STATUS.HEALTHY : linked ? STATUS.CONNECTED : STATUS.NOT_CONFIGURED;
        detail = live
          ? `${live} website${live === 1 ? "" : "s"} with a live plugin heartbeat. Connected from Add Website — not a separate login here.`
          : linked
            ? `${linked} website${linked === 1 ? "" : "s"} connected. Waiting for the next plugin heartbeat (WP-Cron / site traffic).`
            : "Install the plugin on a site from Add Website. This card is not a separate WordPress login.";
      } else if (!detail) {
        if (status === STATUS.HEALTHY) detail = "Last API verification succeeded.";
        else if (status === STATUS.CONNECTED) detail = "Connected. Run a test or select a property to finish.";
        else if (status === STATUS.CONNECTING) detail = "Select a property or zone to finish connecting.";
        else if (status === STATUS.NOT_CONFIGURED && g.key === "smtp") {
          detail = "SendGrid or any SMTP host with username and password, or connect Gmail with Google.";
        } else if (status === STATUS.NOT_CONFIGURED) detail = "Not configured.";
      }
      const cfg = (g.configJson as {
        resources?: { id: string; name: string }[];
        zones?: { id: string; name: string }[];
        services?: { name: string }[];
        authType?: string;
        from?: string;
        host?: string;
      } | null) || {};
      const resources = cfg;
      if (g.key === "smtp" && (status === STATUS.CONNECTED || status === STATUS.HEALTHY) && !g.lastError) {
        detail =
          cfg.authType === "google"
            ? `Sending through Gmail (Google)${cfg.from ? ` as ${cfg.from}` : ""}. Send a test email to mark delivery as verified.`
            : cfg.host
              ? `SMTP connected to ${cfg.host}. Send a test email to mark delivery as verified.`
              : detail;
      }
      data.push({
        id: g.id,
        key: g.key,
        name: g.name,
        kind: g.kind,
        status,
        statusLabel: g.key === "wp" ? (linked || live ? "Connected" : "Not Configured") : publicStatusLabel(status),
        detail,
        lastTestAt: g.lastTestAt,
        lastVerifiedAt: g.lastVerifiedAt,
        lastSyncAt: g.lastSyncAt,
        selectedResource: g.selectedResource,
        needsCredential: needsCredential(g.key, status),
        needsResource: status === STATUS.CONNECTING && g.key !== "smtp" && g.key !== "wp",
        oauth: (g.key === "gsc" || g.key === "ga4") && googleLoginConfigured(),
        oauthMissing: (g.key === "gsc" || g.key === "ga4") && !googleLoginConfigured(),
        authMode: g.key === "smtp" ? (cfg.authType === "google" ? "google" : cfg.authType === "smtp" ? "smtp" : null) : null,
        resources: resources.resources || resources.zones || (resources.services || []).map((s) => ({ id: s.name, name: s.name })),
        fields:
          g.key === "psi"
            ? ["apiKey"]
            : g.key === "cloudflare"
              ? ["apiToken"]
              : g.key === "hosting"
                ? ["apiToken"]
                : g.key === "smtp"
                  ? ["host", "port", "user", "pass", "from"]
                  : [],
      });
    }
    return { data, googleOAuth: googleLoginConfigured(), appUrl: env().APP_URL };
  });
}

export async function POST(req: NextRequest) {
  return withTenant(async (tenant) => {
    assertCan(tenant, "integrations", "manage");
    await ensureCatalog(tenant.organization.id);
    const body = z
      .object({
        id: z.string(),
        action: z.enum(["connect", "disconnect", "test", "sendTest", "select"]),
        credentials: z
          .object({
            apiKey: z.string().optional(),
            apiToken: z.string().optional(),
            host: z.string().optional(),
            port: z.coerce.number().optional(),
            user: z.string().optional(),
            pass: z.string().optional(),
            from: z.string().optional(),
            secure: z.boolean().optional(),
            provider: z.string().optional(),
          })
          .optional(),
        resourceId: z.string().optional(),
        to: z.string().email().optional(),
      })
      .parse(await req.json());
    const row = await prisma.integration.findFirst({ where: { id: body.id, organizationId: tenant.organization.id } });
    if (!row) throw new HttpError(404, "Integration not found");
    const org = tenant.organization.id;

    if (body.action === "disconnect") {
      if (row.key === "wp") {
        return {
          ok: false,
          message: "WordPress Agent is connected per website, not here. Open the website and revoke the token to disconnect it.",
        };
      }
      await clearCreds(org, row.key);
      return { ok: true, message: `${row.name} disconnected` };
    }

    if (body.action === "select" && body.resourceId) {
      if (row.key === "gsc" || row.key === "ga4") {
        const result = await selectGoogleResource(org, row.key, body.resourceId);
        return { ok: result.ok, message: result.ok ? "Property verified" : "Property verification failed" };
      }
      if (row.key === "cloudflare") {
        const result = await selectCloudflareZone(org, body.resourceId);
        return { ok: result.ok, message: result.ok ? `Zone ${result.zone?.name} verified` : result.detail };
      }
    }

    if (body.action === "sendTest") {
      if (row.key !== "smtp") throw new HttpError(400, "Test email is only for SMTP");
      const result = await sendTestEmail(org, body.to || tenant.user.email);
      return { ok: result.ok, message: result.detail };
    }

    if (row.key === "psi") {
      const result = await connectPagespeed(org, body.credentials?.apiKey);
      return { ok: result.ok, message: result.detail };
    }
    if (row.key === "smtp") {
      if (body.action === "test") {
        const settings = await orgSmtp(org);
        if (!settings) return { ok: false, message: "Email notifications are not configured." };
        const result = await verifySmtp(settings);
        await prisma.integration.update({
          where: { id: row.id },
          data: { status: result.ok ? STATUS.CONNECTED : STATUS.ERROR, lastTestAt: new Date(), lastError: result.ok ? null : result.detail },
        });
        return { ok: result.ok, message: result.detail };
      }
      const result = await connectOrgSmtp(org, {
        host: body.credentials?.host,
        port: body.credentials?.port,
        user: body.credentials?.user,
        pass: body.credentials?.pass,
        from: body.credentials?.from,
        secure: body.credentials?.secure,
      });
      return { ok: result.ok, message: result.detail };
    }
      if (row.key === "cloudflare") {
        const result = await connectCloudflare(org, body.credentials?.apiToken);
        if (body.action === "test") {
          return { ok: result.ok, message: result.detail };
        }
        return { ok: result.ok, message: result.detail, zones: result.ok ? (result as { zones?: unknown }).zones : undefined };
      }
    if (row.key === "hosting") {
      const result = await connectHosting(org, { apiToken: body.credentials?.apiToken, provider: body.credentials?.provider || "hostinger" });
      return { ok: result.ok, message: result.detail };
    }
    if (row.key === "gsc" || row.key === "ga4") {
      if (!googleLoginConfigured()) return { ok: false, message: "Google OAuth is not configured (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)." };
      return { ok: true, redirect: googleAuthUrl(org, row.key as "gsc" | "ga4") };
    }
    if (row.key === "wp") {
      const staleMs = 15 * 60 * 1000;
      const linked = await prisma.websiteConnection.count({
        where: {
          website: { organizationId: org },
          revokedAt: null,
          agentStatus: { notIn: [AgentConnectionStatus.AUTH_FAILED, AgentConnectionStatus.DISCONNECTED] },
          OR: [{ handshakeAt: { not: null } }, { lastHeartbeatAt: { not: null } }],
        },
      });
      const live = await prisma.websiteConnection.count({
        where: { website: { organizationId: org }, lastHeartbeatAt: { gte: new Date(Date.now() - staleMs) } },
      });
      if (live || linked) {
        await prisma.integration.update({
          where: { id: row.id },
          data: { status: live ? STATUS.HEALTHY : STATUS.CONNECTED, lastTestAt: new Date(), lastVerifiedAt: live ? new Date() : undefined, lastError: null },
        });
        return {
          ok: true,
          message: live
            ? `${live} WordPress agent${live === 1 ? "" : "s"} with a recent heartbeat.`
            : `${linked} WordPress agent${linked === 1 ? "" : "s"} connected. Last heartbeat is older than 15 minutes — open the WordPress site so WP-Cron can ping, or click Send handshake now in the plugin.`,
        };
      }
      return {
        ok: false,
        message: "No WordPress agent handshake yet. Add a website, install the plugin, save Site ID / token / ingest URL, then use Test Connection on that website.",
      };
    }
    throw new HttpError(400, "This integration has no adapter");
  });
}
