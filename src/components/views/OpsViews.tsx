"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/client";
import { chip, kColor, kSoft, tabStyle } from "@/lib/ui";
import { Gauge, PageHead } from "@/components/ui/Bits";

export function NotificationsView() {
  const [filter, setFilter] = useState("All");
  const [rows, setRows] = useState<{ title: string; site: string; category: string; time: string; k: string; glyph: string }[]>([]);
  useEffect(() => {
    api<{ data: typeof rows }>(`/api/v1/notifications?filter=${filter}`).then((r) => setRows(r.data));
  }, [filter]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, animation: "fadeUp .4s ease" }}>
      <PageHead tour="notifications-top" title="Notification Center" sub="Everything that happened across your websites." />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {["All", "Critical", "Warning", "Information", "Resolved"].map((f) => (
          <button key={f} onClick={() => setFilter(f)} style={chip(filter === f)}>{f}</button>
        ))}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {rows.length === 0 && <div style={{ color: "var(--muted)" }}>No notifications in this filter.</div>}
        {rows.map((n, i) => (
          <div key={i} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderLeft: `4px solid ${kColor(n.k)}`, borderRadius: 13, boxShadow: "var(--shadow)", padding: "15px 18px", display: "flex", alignItems: "center", gap: 14 }}>
            <span style={{ width: 36, height: 36, flexShrink: 0, borderRadius: 10, background: kSoft(n.k), color: kColor(n.k), display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800 }}>{n.glyph}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 700 }}>{n.title}</div>
              <div style={{ fontSize: 13, color: "var(--muted)" }}>{n.site} · {n.category}</div>
            </div>
            <span style={{ fontSize: 12, color: "var(--muted)", flexShrink: 0 }}>{n.time}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function IncidentsView() {
  const router = useRouter();
  const [filter, setFilter] = useState("All");
  const [rows, setRows] = useState<{ id: string; publicId: string; site: string; websiteId: string; title: string; severity: string; status: string; detected: string }[]>([]);
  useEffect(() => {
    api<{ data: typeof rows }>(`/api/v1/incidents?filter=${filter}`).then((r) => setRows(r.data));
  }, [filter]);
  const sevK = (s: string) => (s === "CRITICAL" ? "crit" : s === "IMPORTANT" ? "imp" : s === "WARNING" ? "warn" : "info");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, animation: "fadeUp .4s ease" }}>
      <PageHead tour="incidents-top" title="Incident Center" sub="Every problem, from the moment it's detected to when it's resolved." />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {["All", "Active", "Critical", "Resolved"].map((f) => (
          <button key={f} onClick={() => setFilter(f)} style={chip(filter === f)}>{f}</button>
        ))}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {rows.length === 0 && <div style={{ color: "var(--muted)" }}>No incidents in this filter.</div>}
        {rows.map((i) => {
          const k = sevK(i.severity);
          const resolved = i.status === "RESOLVED" || i.status === "CLOSED";
          return (
            <div key={i.id} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderLeft: `5px solid ${kColor(k)}`, borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: "18px 20px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <span style={{ fontFamily: "'Space Mono',monospace", fontSize: 12, color: "var(--muted)" }}>{i.publicId}</span>
                <span style={{ fontSize: 12, fontWeight: 800, color: kColor(k), background: kSoft(k), padding: "3px 10px", borderRadius: 20 }}>{i.severity}</span>
                <span style={{ fontSize: 12, fontWeight: 800, color: resolved ? "var(--ok)" : "var(--accent)", background: "var(--surface-2)", padding: "3px 10px", borderRadius: 20 }}>{i.status}</span>
                <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--muted)" }}>{i.detected}</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 12, flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div style={{ fontSize: 16, fontWeight: 800 }}>{i.site}</div>
                  <div style={{ fontSize: 14, color: "var(--muted)" }}>{i.title}</div>
                </div>
                <button onClick={() => router.push(`/problems/${i.websiteId}`)} style={{ padding: "9px 15px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", font: "700 13px inherit", cursor: "pointer" }}>{resolved ? "View timeline" : "Open problem"}</button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function RenewalsView() {
  const router = useRouter();
  const [range, setRange] = useState(90);
  const [rows, setRows] = useState<{ websiteId: string; site: string; type: string; days: number; daysLabel: string; provider: string; source: string; autoLabel: string; k: string; glyph: string; statusLabel: string }[]>([]);
  useEffect(() => {
    api<{ data: typeof rows }>("/api/v1/renewals").then((r) => setRows(r.data));
  }, []);
  const filtered = rows.filter((r) => r.days <= range);
  const crit = rows.filter((r) => r.days <= 6).length;
  const exp = rows.filter((r) => r.days > 6 && r.days <= 29).length;
  const up = rows.filter((r) => r.days > 29 && r.days <= 90).length;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, animation: "fadeUp .4s ease" }}>
      <PageHead title="Renewals & Expirations" sub="Every domain, SSL, hosting and license renewal across your portfolio — so nothing lapses by surprise." />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 14 }}>
        {[
          { label: "Critical (≤7d)", value: crit, k: "crit" },
          { label: "Expiring soon", value: exp, k: "warn" },
          { label: "Upcoming (≤90d)", value: up, k: "info" },
        ].map((s) => (
          <div key={s.label} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 18 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em" }}>{s.label}</span>
              <span style={{ width: 11, height: 11, borderRadius: "50%", background: kColor(s.k) }} />
            </div>
            <div style={{ fontSize: 38, fontWeight: 800, lineHeight: 1, color: kColor(s.k) }}>{s.value}</div>
          </div>
        ))}
      </div>
      <div data-tour="ren-filter" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: "var(--muted)" }}>Show items expiring within</span>
        <div style={{ display: "flex", background: "var(--surface-2)", borderRadius: 10, padding: 3 }}>
          {[7, 30, 60, 90].map((d) => (
            <button key={d} onClick={() => setRange(d)} style={{ padding: "6px 13px", borderRadius: 8, border: "none", background: range === d ? "var(--surface)" : "transparent", color: range === d ? "var(--text)" : "var(--muted)", font: "700 13px inherit", cursor: "pointer", boxShadow: range === d ? "var(--shadow)" : "none" }}>{d} days</button>
          ))}
        </div>
      </div>
      <div data-tour="ren-table" className="ws-table-scroll" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", overflow: "hidden" }}>
        <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1.1fr 1.2fr 1fr auto", gap: 12, padding: "12px 20px", borderBottom: "1px solid var(--border)", fontSize: 12, fontWeight: 800, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".04em" }}>
          <div>Website</div><div>Type</div><div>Expires in</div><div>Provider · Source</div><div>Status</div><div />
        </div>
        {filtered.map((r) => (
          <div key={r.site + r.type} style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1.1fr 1.2fr 1fr auto", gap: 12, alignItems: "center", padding: "14px 20px", borderBottom: "1px solid var(--border)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 11, minWidth: 0 }}>
              <span style={{ fontSize: 16 }}>{r.glyph}</span>
              <div style={{ fontWeight: 700, fontSize: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.site}</div>
            </div>
            <div style={{ fontSize: 13, color: "var(--muted)", fontWeight: 600 }}>{r.type}</div>
            <div style={{ fontSize: 14, fontWeight: 800, color: kColor(r.k) }}>{r.daysLabel}</div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>{r.provider}</div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 2 }}>
                <span style={{ fontSize: 10, fontWeight: 800, color: r.source === "Hostinger API" || r.source === "RDAP" || r.source === "API" ? "var(--info)" : "var(--muted)", background: r.source === "Hostinger API" || r.source === "RDAP" || r.source === "API" ? "var(--info-soft)" : "var(--surface-2)", padding: "1px 7px", borderRadius: 6 }}>{r.source}</span>
                <span style={{ fontSize: 11, color: "var(--muted)" }}>{r.autoLabel}</span>
              </div>
            </div>
            <div><span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 800, color: kColor(r.k), background: kSoft(r.k), padding: "4px 10px", borderRadius: 20 }}><span style={{ width: 7, height: 7, borderRadius: "50%", background: kColor(r.k) }} />{r.statusLabel}</span></div>
            <button onClick={() => router.push(`/websites/${r.websiteId}`)} style={{ padding: "8px 13px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", font: "700 13px inherit", cursor: "pointer" }}>View</button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SecurityView() {
  const router = useRouter();
  const params = useSearchParams();
  const [tab, setTab] = useState(params.get("tab") || "overview");
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  useEffect(() => {
    api<{ data: Record<string, unknown> }>("/api/v1/security").then((r) => setData(r.data));
  }, []);
  const incidents = (data?.incidents as { id: string; site: string; title: string; severity: string; detected: string; websiteId: string }[]) || [];
  const loginEvents = (data?.loginEvents as { time: string; type: string; user: string; site: string; ip: string; country: string; risk: string }[]) || [];
  const users = (data?.users as { username: string; site: string; role: string; created: string; status: string }[]) || [];
  const files = (data?.files as { id: string; site: string; file: string; changed: string; hash: string; status: string }[]) || [];
  const malware = (data?.malware as { site: string; finding: string; detail: string; confidence: string }[]) || [];
  const score = Number(data?.score ?? 0);
  const scoreBand = String(data?.scoreBand || "At risk");
  const scoreColor = score >= 90 ? "var(--ok)" : score >= 75 ? "var(--warn)" : score >= 50 ? "var(--imp)" : "var(--crit)";
  async function reviewFile(id: string, review: "APPROVED" | "IGNORED" | "BASELINE_UPDATED") {
    await api("/api/v1/security", { method: "PATCH", body: JSON.stringify({ fileChangeId: id, review }) });
    const r = await api<{ data: Record<string, unknown> }>("/api/v1/security");
    setData(r.data);
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, animation: "fadeUp .4s ease" }}>
      <PageHead title="Security Center" sub="Login activity, user changes, file integrity and malware signals across every website." />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 18, alignItems: "stretch" }}>
        <div data-tour="sec-score" style={{ flex: "1 1 260px", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 20, textAlign: "center", minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em" }}>Security Score</div>
          <Gauge value={score} color={scoreColor} size={190} />
          <div style={{ display: "inline-block", marginTop: 4, fontSize: 13, fontWeight: 800, color: scoreColor, background: score >= 90 ? "var(--ok-soft)" : score >= 75 ? "var(--warn-soft)" : "var(--imp-soft)", padding: "5px 14px", borderRadius: 20 }}>{scoreBand}</div>
        </div>
      </div>
      <div data-tour="sec-tabs" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {[["overview", "Overview"], ["login", "Login Activity"], ["users", "Users"], ["files", "File Integrity"], ["malware", "Malware"]].map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} style={tabStyle(tab === k)}>{label}</button>
        ))}
      </div>
      <div data-tour="sec-body">
        {tab === "overview" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {incidents.length === 0 && <div style={{ color: "var(--muted)" }}>No security incidents yet.</div>}
            {incidents.map((i) => (
              <div key={i.id} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderLeft: "5px solid var(--crit)", borderRadius: 14, boxShadow: "var(--shadow)", padding: "16px 18px", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                <span style={{ fontFamily: "'Space Mono',monospace", fontSize: 12, color: "var(--muted)" }}>{i.id}</span>
                <div style={{ flex: 1, minWidth: 180 }}>
                  <div style={{ fontSize: 15, fontWeight: 800 }}>{i.site}</div>
                  <div style={{ fontSize: 14, color: "var(--muted)" }}>{i.title}</div>
                </div>
                <button onClick={() => router.push(`/problems/${i.websiteId}`)} style={{ padding: "8px 13px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", font: "700 13px inherit", cursor: "pointer" }}>Investigate</button>
              </div>
            ))}
          </div>
        )}
        {tab === "login" && (
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", overflow: "hidden" }}>
            <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--border)", fontWeight: 800, fontSize: 15 }}>Login activity</div>
            {loginEvents.map((e, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 14, padding: "13px 20px", borderBottom: "1px solid var(--border)" }}>
                <span style={{ fontFamily: "'Space Mono',monospace", fontSize: 12, color: "var(--muted)", width: 44 }}>{e.time}</span>
                <span style={{ fontSize: 13, fontWeight: 800, width: 92 }}>{e.type}</span>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{e.user} · {e.site}</div>
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>{e.ip} · {e.country}</div>
                </div>
                <span style={{ fontSize: 12, fontWeight: 800 }}>Risk: {e.risk}</span>
              </div>
            ))}
            {loginEvents.length === 0 && <div style={{ padding: 20, color: "var(--muted)" }}>No login events reported by the WordPress agent yet.</div>}
          </div>
        )}
        {tab === "users" && (
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", overflow: "hidden" }}>
            {users.map((u, i) => (
              <div key={i} style={{ display: "grid", gridTemplateColumns: "1.4fr 1.6fr 1fr 1fr auto", gap: 12, padding: "14px 20px", borderBottom: "1px solid var(--border)" }}>
                <div style={{ fontWeight: 700 }}>{u.username}</div>
                <div style={{ color: "var(--muted)" }}>{u.site}</div>
                <div>{u.role}</div>
                <div style={{ color: "var(--muted)" }}>{u.created}</div>
                <span>{u.status}</span>
              </div>
            ))}
            {users.length === 0 && <div style={{ padding: 20, color: "var(--muted)" }}>No WordPress users reported yet.</div>}
          </div>
        )}
        {tab === "files" && (
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", overflow: "hidden" }}>
            {files.map((f) => (
              <div key={f.id} style={{ display: "grid", gridTemplateColumns: "1.4fr 2fr 1fr 1.1fr auto", gap: 12, padding: "14px 20px", borderBottom: "1px solid var(--border)", alignItems: "center" }}>
                <div style={{ fontWeight: 700 }}>{f.site}</div>
                <div style={{ fontFamily: "'Space Mono',monospace", fontSize: 12, color: "var(--muted)" }}>{f.file}</div>
                <div>{f.changed}</div>
                <div style={{ fontFamily: "'Space Mono',monospace", fontSize: 12 }}>{f.hash}</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                  <span>{f.status}</span>
                  {f.status === "Needs review" && (
                    <>
                      <button onClick={() => reviewFile(f.id, "APPROVED")} style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface)", font: "700 12px inherit", cursor: "pointer" }}>Approve</button>
                      <button onClick={() => reviewFile(f.id, "IGNORED")} style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface)", font: "700 12px inherit", cursor: "pointer" }}>Ignore</button>
                      <button onClick={() => reviewFile(f.id, "BASELINE_UPDATED")} style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface)", font: "700 12px inherit", cursor: "pointer" }}>Update baseline</button>
                    </>
                  )}
                </div>
              </div>
            ))}
            {files.length === 0 && <div style={{ padding: 20, color: "var(--muted)" }}>No file changes to review.</div>}
          </div>
        )}
        {tab === "malware" && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(300px,1fr))", gap: 16 }}>
            {malware.map((m, i) => (
              <div key={i} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, boxShadow: "var(--shadow)", padding: 18 }}>
                <div style={{ fontWeight: 800, marginBottom: 8 }}>{m.site}</div>
                <div style={{ fontWeight: 700 }}>{m.finding}</div>
                <div style={{ fontSize: 13, color: "var(--muted)" }}>{m.detail}</div>
                <div style={{ marginTop: 8, fontSize: 12, fontWeight: 800 }}>{m.confidence}</div>
              </div>
            ))}
            {malware.length === 0 && <div style={{ color: "var(--muted)" }}>No malware scan results yet. Status stays Not configured until the WordPress agent completes a scan — it is never assumed healthy.</div>}
          </div>
        )}
      </div>
    </div>
  );
}
