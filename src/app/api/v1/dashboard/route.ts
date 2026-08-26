import { NextRequest } from "next/server";
import { z } from "zod";
import { withTenant } from "@/lib/http";
import { loadDashboard } from "@/lib/queries";
import { runOrgMonitors } from "@/lib/monitoring/engine";

export async function GET() {
  return withTenant(async (tenant) => ({ data: await loadDashboard(tenant) }));
}

export async function POST(req: NextRequest) {
  return withTenant(async (tenant) => {
    const body = z.object({ scan: z.boolean().optional() }).parse(await req.json().catch(() => ({})));
    if (body.scan) await runOrgMonitors(tenant.organization.id);
    return { data: await loadDashboard(tenant) };
  });
}
