import { withTenant, HttpError } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { buildAgentPluginZip, PLUGIN_ZIP_NAME } from "@/lib/wordpress-plugin-zip";

export async function GET() {
  return withTenant(async (tenant) => {
    assertCan(tenant, "websites", "view");
    try {
      const zip = buildAgentPluginZip();
      return new Response(new Uint8Array(zip), {
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename="${PLUGIN_ZIP_NAME}"`,
          "Cache-Control": "private, no-store",
        },
      });
    } catch {
      throw new HttpError(404, "Plugin zip is not available. Contact your administrator.");
    }
  });
}
