export type ReportMetric = { label: string; value: string | number; tone: "ok" | "warn" | "crit" | "gray"; href: string };

export type ReportPayload = {
  orgName: string;
  generatedAt: string;
  type: string;
  portfolio: { total: number; healthy: number; attention: number; critical: number; notmon: number; score: number | null };
  metrics: ReportMetric[];
  issues: { text: string; tone: "ok" | "warn" | "crit" | "gray" }[];
};

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] || c);
}

function safeLink(appUrl: string, path = "/") {
  const base = String(appUrl || "").trim().replace(/\/$/, "");
  const p = path.startsWith("/") ? path : `/${path}`;
  if (!/^https?:\/\/[^\s<>"']+$/i.test(base)) return "#";
  if (/[<>"']/.test(p)) return "#";
  return esc(`${base}${p}`);
}

export function reportEmailHtml(payload: ReportPayload, appUrl: string) {
  const color = { ok: "#12a150", warn: "#b4780f", crit: "#d92626", gray: "#697588" };
  const bg = { ok: "#e6f6ec", warn: "#faf0d6", crit: "#fce6e6", gray: "#eceef2" };
  const score = payload.portfolio.score == null ? "No data" : String(payload.portfolio.score);
  const overall =
    payload.portfolio.critical > 0 ? "Critical" : payload.portfolio.attention > 0 ? "Attention" : payload.portfolio.healthy > 0 ? "Healthy" : "Not Monitored";
  const overallTone = overall === "Critical" ? "crit" : overall === "Attention" ? "warn" : overall === "Healthy" ? "ok" : "gray";
  const title =
    payload.type === "security"
      ? "Security Report"
      : payload.type === "expiration"
        ? "Expiration Report"
        : payload.type === "full"
          ? "Full Website Health Report"
          : "Website Health Report";
  const cells: string[] = [];
  for (let i = 0; i < payload.metrics.length; i += 3) {
    let row = "<tr>";
    for (let j = 0; j < 3; j++) {
      const m = payload.metrics[i + j];
      if (!m) {
        row += "<td></td>";
        continue;
      }
      row += `<td style="padding:6px;vertical-align:top">
        <a href="${safeLink(appUrl, m.href)}" style="display:block;text-decoration:none;background:${bg[m.tone]};border-radius:12px;padding:12px;color:#171a20">
          <div style="font-size:11px;font-weight:800;color:${color[m.tone]};text-transform:uppercase;letter-spacing:.04em">${esc(m.label)}</div>
          <div style="font-size:22px;font-weight:800;margin-top:4px">${esc(String(m.value))}</div>
        </a>
      </td>`;
    }
    row += "</tr>";
    cells.push(row);
  }
  const metricHtml = cells.join("");
  const issueHtml = payload.issues.length
    ? payload.issues
        .map(
          (i) =>
            `<div style="padding:10px 0;border-bottom:1px solid #e4e7ec;font-size:14px"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${color[i.tone]};margin-right:8px"></span>${esc(i.text)}</div>`,
        )
        .join("")
    : `<div style="color:#5c6673;font-size:14px">No open site-level issues in this report.</div>`;

  return `<!doctype html>
<html><body style="margin:0;background:#f4f6f8;font-family:'Hanken Grotesk',system-ui,sans-serif;color:#171a20">
  <div style="max-width:640px;margin:24px auto;background:#fff;border:1px solid #e4e7ec;border-radius:16px;overflow:hidden">
    <div style="height:6px;background:${color[overallTone]}"></div>
    <div style="padding:28px 24px">
      <div style="font-weight:800;font-size:13px;color:#4f46e5;letter-spacing:.04em;margin-bottom:6px">WEB SOLUTION</div>
      <h1 style="margin:0 0 6px;font-size:22px">${esc(title)}</h1>
      <p style="margin:0 0 18px;color:#5c6673;font-size:14px">${esc(payload.orgName)} · ${esc(payload.generatedAt.slice(0, 16).replace("T", " "))} UTC</p>
      <div style="background:${bg[overallTone]};border-radius:12px;padding:16px;margin-bottom:18px">
        <div style="font-size:12px;font-weight:800;color:${color[overallTone]}">OVERALL PORTFOLIO STATUS</div>
        <div style="font-size:26px;font-weight:800;color:${color[overallTone]}">${overall}</div>
        <div style="font-size:13px;color:#5c6673;margin-top:4px">Score ${score} · ${payload.portfolio.total} monitored · ${payload.portfolio.critical} critical · ${payload.portfolio.attention} attention · ${payload.portfolio.healthy} healthy · ${payload.portfolio.notmon} not monitored</div>
      </div>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">${metricHtml}</table>
      <h2 style="font-size:16px;margin:22px 0 8px">Open issues</h2>
      ${issueHtml}
      <p style="margin:22px 0 0">${cta(safeLink(appUrl, "/dashboard"), "Open dashboard")}</p>
      <p style="margin:16px 0 0;font-size:12px;color:#5c6673">Values come from live monitoring. Gray means not configured or no data — never a fake healthy score.</p>
    </div>
  </div>
</body></html>`;
}

function cta(href: string, label: string) {
  return `<a href="${href}" style="display:inline-block;padding:11px 18px;border-radius:11px;background:#4f46e5;color:#fff;font-weight:700;text-decoration:none">${esc(label)}</a>`;
}
