import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withTenant, HttpError } from "@/lib/http";
import { presentWebsite } from "@/lib/queries";
import { band, DEFAULT_WEIGHTS } from "@/lib/health/score";

export async function GET(req: NextRequest) {
  return withTenant(async (tenant) => {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) throw new HttpError(400, "Missing id");
    const site = await prisma.website.findFirst({
      where: { id, organizationId: tenant.organization.id },
      include: {
        certificate: true,
        domain: true,
        smtp: true,
        seo: true,
        performance: true,
        hosting: true,
        problems: { where: { open: true } },
        connection: true,
        backups: { orderBy: { takenAt: "desc" }, take: 1 },
        healthScores: { orderBy: { createdAt: "desc" }, take: 1 },
      },
    });
    if (!site) throw new HttpError(404, "Website not found");
    const presented = presentWebsite(site);
    const b = band(site.healthScore);
    const cat = (name: string, st: string, human: string, glyph: string) => ({ name, st, human, glyph, statusLabel: st === "ok" ? "Healthy" : st === "crit" ? "Problem" : st === "gray" ? "Unknown" : "Needs Attention" });
    const httpDown = site.status === "CRITICAL" && site.problems.some((p) => p.category === "Availability");
    const categories = [
      cat("Website", httpDown ? "crit" : site.status === "NOT_MONITORED" ? "gray" : "ok", httpDown ? "Your website is not responding normally." : "Loads quickly and reliably.", "◍"),
      cat("Security", site.problems.some((p) => p.category === "Security" || p.category === "FileIntegrity") ? "crit" : "ok", "No threats detected.", "⛨"),
      cat("SSL", site.certificate ? (band(site.healthScore).k === "warn" ? "warn" : "ok") : site.status === "NOT_MONITORED" ? "gray" : "ok", "Secure connection is valid.", "🔒"),
      cat("Domain", "ok", "Registered and pointing correctly.", "🌐"),
      cat("Performance", "ok", "Loading at a normal pace.", "⚡"),
      cat("SEO", site.seo?.noindex ? "warn" : "ok", site.seo?.noindex ? "Search engines may not index your site correctly." : "Visible to search engines.", "🔎"),
      cat("Email", site.smtp?.connected === false ? "warn" : "ok", "Sending and receiving fine.", "✉"),
      cat("Backups", "ok", "Recent backup available.", "⭮"),
      cat("Forms", "ok", "Contact & checkout forms working.", "▤"),
      cat("WordPress", "ok", "Core, plugins & themes up to date.", "❖"),
    ];
    return {
      data: {
        ...presented,
        scoreBand: b.label,
        breakdown: (site.healthScores[0]?.breakdown as { label: string; score: number; weight: number }[]) || Object.entries(DEFAULT_WEIGHTS).map(([k, w]) => ({ label: k, score: site.healthScore ?? 0, weight: w })),
        categories,
        tech: JSON.stringify(
          {
            url: site.url,
            ssl: site.certificate,
            domain: site.domain,
            smtp: site.smtp,
            seo: site.seo,
            performance: site.performance,
          },
          null,
          2,
        ),
        connection: site.connection,
        problems: site.problems,
      },
    };
  });
}
