import { withTenant } from "@/lib/http";
import { loadShell } from "@/lib/queries";

export async function GET() {
  return withTenant(async (tenant) => ({ data: await loadShell(tenant) }));
}
