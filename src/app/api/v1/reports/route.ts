import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withTenant, HttpError } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { loadDashboard } from "@/lib/queries";
import ExcelJS from "exceljs";

export async function GET(req: NextRequest) {
  const format = new URL(req.url).searchParams.get("format");
  if (format) return POST(req);
  return withTenant(async (tenant) => {
    assertCan(tenant, "reports", "view");
    const type = new URL(req.url).searchParams.get("type") || "health";
    const dash = await loadDashboard(tenant);
    const reports: Record<string, { name: string; summary: string; metrics: { value: string | number; label: string; k: string }[]; issues: { text: string; tag: string; k: string }[] }> = {
      health: {
        name: "Website Health Report",
        summary: "A friendly overview of how all your websites are doing, written in plain language for clients.",
        metrics: [
          { value: dash.portScore, label: "Avg Score", k: "ok" },
          { value: dash.counts.healthy, label: "Healthy", k: "ok" },
          { value: dash.counts.attention + dash.counts.critical, label: "Need Attention", k: "warn" },
        ],
        issues: dash.sites.filter((s) => s.hasProblem).map((s) => ({ text: `${s.name} — ${s.message}`, tag: s.statusLabel, k: s.k })),
      },
    };
    return { data: reports[type] || reports.health, types: ["health", "ssl", "security", "seo", "domain", "speed"] };
  });
}

export async function POST(req: NextRequest) {
  return withTenant(async (tenant) => {
    assertCan(tenant, "reports", "generate");
    const { searchParams } = new URL(req.url);
    const format = searchParams.get("format") || "csv";
    const dash = await loadDashboard(tenant);
    if (format === "csv") {
      const header = "Website,Status,Score,Message\n";
      const rows = dash.sites.map((s) => `${s.name},${s.statusLabel},${s.scoreText},"${s.message.replace(/"/g, '""')}"`).join("\n");
      return new Response(header + rows, {
        headers: {
          "Content-Type": "text/csv",
          "Content-Disposition": 'attachment; filename="web-solution-report.csv"',
        },
      });
    }
    if (format === "xlsx") {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Health");
      ws.addRow(["Website", "Status", "Score", "Message"]);
      dash.sites.forEach((s) => ws.addRow([s.name, s.statusLabel, s.scoreText, s.message]));
      const buf = await wb.xlsx.writeBuffer();
      return new Response(buf, {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": 'attachment; filename="web-solution-report.xlsx"',
        },
      });
    }
    const lines = [`Web Solution Health Report`, `Generated ${new Date().toISOString()}`, "", ...dash.sites.map((s) => `${s.name} — ${s.statusLabel} — ${s.scoreText}`)].join("\n");
    return new Response(lines, {
      headers: {
        "Content-Type": "text/plain",
        "Content-Disposition": 'attachment; filename="web-solution-report.txt"',
      },
    });
  });
}
