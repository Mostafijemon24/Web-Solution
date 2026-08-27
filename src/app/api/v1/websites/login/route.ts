import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withTenant, HttpError } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { randomToken, sha256 } from "@/lib/crypto";

export async function POST(req: NextRequest) {
  return withTenant(async (tenant) => {
    assertCan(tenant, "websites", "view");
    const body = z.object({ id: z.string() }).parse(await req.json());
    const site = await prisma.website.findFirst({
      where: { id: body.id, organizationId: tenant.organization.id },
      include: { connection: true },
    });
    if (!site) throw new HttpError(404, "Website not found");
    const conn = site.connection;
    if (!conn || conn.revokedAt || (!conn.handshakeAt && !conn.lastHeartbeatAt)) {
      throw new HttpError(400, "WordPress agent is not connected on this website.");
    }
    const ticket = randomToken(24);
    await prisma.agentEvent.create({
      data: {
        websiteId: site.id,
        kind: "login-ticket",
        payload: { hash: sha256(ticket), exp: Date.now() + 90_000, by: tenant.user.id, used: false },
      },
    });
    const base = site.url.replace(/\/$/, "");
    return { url: `${base}/wp-login.php?ws_agent_login=${encodeURIComponent(ticket)}` };
  });
}
