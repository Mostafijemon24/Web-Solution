import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withTenant, HttpError } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { z } from "zod";
import { env, emailConfigured } from "@/lib/env";
import { pagespeedConfigured } from "@/lib/monitoring/pagespeed";

type Adapter = {
  key: string;
  connect: () => Promise<{ status: string; detail: string }>;
  disconnect: () => Promise<{ status: string }>;
  test: () => Promise<{ ok: boolean; detail: string }>;
  health: () => Promise<{ ok: boolean; detail: string }>;
};

function adapters(organizationId: string): Record<string, Adapter> {
  return {
    psi: {
      key: "psi",
      async connect() {
        if (!pagespeedConfigured()) return { status: "disconnected", detail: "Requires PAGESPEED_API_KEY" };
        return { status: "connected", detail: "PageSpeed Insights key present" };
      },
      async disconnect() {
        return { status: "disconnected" };
      },
      async test() {
        if (!pagespeedConfigured()) return { ok: false, detail: "Requires integration: PAGESPEED_API_KEY" };
        return { ok: true, detail: "API key is configured. Scans run on the slow monitor schedule." };
      },
      async health() {
        return this.test();
      },
    },
    smtp: {
      key: "smtp",
      async connect() {
        if (!emailConfigured()) return { status: "disconnected", detail: "Requires SMTP_HOST" };
        return { status: "connected", detail: "Application SMTP is configured for notifications" };
      },
      async disconnect() {
        return { status: "disconnected" };
      },
      async test() {
        if (!emailConfigured()) return { ok: false, detail: "Email notifications are not configured." };
        return { ok: true, detail: `SMTP host ${env().SMTP_HOST}` };
      },
      async health() {
        return this.test();
      },
    },
    wp: {
      key: "wp",
      async connect() {
        const n = await prisma.websiteConnection.count({ where: { website: { organizationId }, lastHeartbeatAt: { not: null } } });
        return n ? { status: "connected", detail: `${n} agent(s) with a heartbeat` } : { status: "disconnected", detail: "Requires Web Solution Agent" };
      },
      async disconnect() {
        return { status: "disconnected" };
      },
      async test() {
        const n = await prisma.websiteConnection.count({ where: { website: { organizationId }, lastHeartbeatAt: { not: null } } });
        return n ? { ok: true, detail: `${n} connected agent(s)` } : { ok: false, detail: "Requires Web Solution Agent" };
      },
      async health() {
        return this.test();
      },
    },
    gsc: {
      key: "gsc",
      async connect() {
        return { status: "disconnected", detail: "Requires Google Search Console OAuth" };
      },
      async disconnect() {
        return { status: "disconnected" };
      },
      async test() {
        return { ok: false, detail: "Requires integration" };
      },
      async health() {
        return this.test();
      },
    },
    ga4: {
      key: "ga4",
      async connect() {
        return { status: "disconnected", detail: "Requires Google Analytics OAuth" };
      },
      async disconnect() {
        return { status: "disconnected" };
      },
      async test() {
        return { ok: false, detail: "Requires integration" };
      },
      async health() {
        return this.test();
      },
    },
    cloudflare: {
      key: "cloudflare",
      async connect() {
        if (!env().CLOUDFLARE_API_TOKEN) return { status: "disconnected", detail: "Requires CLOUDFLARE_API_TOKEN" };
        return { status: "connected", detail: "Token present" };
      },
      async disconnect() {
        return { status: "disconnected" };
      },
      async test() {
        if (!env().CLOUDFLARE_API_TOKEN) return { ok: false, detail: "Requires integration" };
        return { ok: true, detail: "Token configured" };
      },
      async health() {
        return this.test();
      },
    },
  };
}

export async function GET() {
  return withTenant(async (tenant) => {
    assertCan(tenant, "integrations", "view");
    const rows = await prisma.integration.findMany({ where: { organizationId: tenant.organization.id } });
    const ad = adapters(tenant.organization.id);
    const data = [];
    for (const g of rows) {
      const health = ad[g.key] ? await ad[g.key].health() : { ok: g.status === "connected", detail: g.lastError || "Unknown adapter" };
      data.push({
        id: g.id,
        key: g.key,
        name: g.name,
        kind: g.kind,
        status: health.ok ? "connected" : "disconnected",
        detail: health.detail,
        lastTestAt: g.lastTestAt,
      });
    }
    return { data };
  });
}

export async function POST(req: NextRequest) {
  return withTenant(async (tenant) => {
    assertCan(tenant, "integrations", "manage");
    const body = z.object({ id: z.string(), action: z.enum(["connect", "disconnect", "test"]) }).parse(await req.json());
    const row = await prisma.integration.findFirst({ where: { id: body.id, organizationId: tenant.organization.id } });
    if (!row) throw new HttpError(404, "Integration not found");
    const ad = adapters(tenant.organization.id)[row.key];
    if (!ad) throw new HttpError(400, "This integration has no adapter");
    if (body.action === "test") {
      const result = await ad.test();
      await prisma.integration.update({
        where: { id: row.id },
        data: { lastTestAt: new Date(), lastError: result.ok ? null : result.detail, status: result.ok ? "connected" : "disconnected" },
      });
      return { ok: result.ok, message: result.detail };
    }
    if (body.action === "disconnect") {
      const result = await ad.disconnect();
      await prisma.integration.update({ where: { id: row.id }, data: { status: result.status, credentialsEnc: null } });
      return { ok: true };
    }
    const result = await ad.connect();
    await prisma.integration.update({
      where: { id: row.id },
      data: { status: result.status, lastSyncAt: new Date(), lastError: result.status === "connected" ? null : result.detail },
    });
    return { ok: result.status === "connected", message: result.detail };
  });
}
