"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/client";
import { chip, kColor, kSoft, tabStyle } from "@/lib/ui";
import { Gauge, PageHead } from "@/components/ui/Bits";
import { useShell } from "@/components/layout/shell-context";

export function NotificationsView() {
  const router = useRouter();
  const shell = useShell();
  const [filter, setFilter] = useState("All");
  const [rows, setRows] = useState<{ id: string; title: string; site: string; category: string; time: string; k: string; glyph: string; read?: boolean; href?: string }[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [confirm, setConfirm] = useState<"read-all" | "dismiss-all" | null>(null);
  const [busy, setBusy] = useState(false);
  async function reload(nextFilter = filter) {
    const r = await api<{ data: typeof rows; unreadCount?: number; counts?: Record<string, number> }>(`/api/v1/notifications?filter=${encodeURIComponent(nextFilter)}`);
    setRows(r.data);
    if (typeof r.unreadCount === "number") {
      setUnreadCount(r.unreadCount);
      shell?.setUnreadCount?.(r.unreadCount);
    }
    if (r.counts) setCounts(r.counts);
  }
  useEffect(() => {
    reload(filter).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);
  async function runAction(action: "read" | "read-all" | "dismiss" | "dismiss-all", ids?: string[]) {
    setBusy(true);
    try {
      const r = await api<{ unreadCount?: number }>("/api/v1/notifications", { method: "POST", body: JSON.stringify({ action, ids }) });
      if (typeof r.unreadCount === "number") {
        setUnreadCount(r.unreadCount);
        shell?.setUnreadCount?.(r.unreadCount);
      }
      setConfirm(null);
      await reload();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, animation: "fadeUp .4s ease" }}>
      <PageHead
        tour="notifications-top"
        title="Notification Center"
        sub={`${unreadCount.toLocaleString()} unread across this workspace. Showing the latest 80 matching the selected filter. Older notification history is retained.`}
      />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {(["All", "Unread", "Critical", "Warning", "Resolved"] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} style={chip(filter === f)}>
            {f}{typeof counts[f] === "number" ? ` (${counts[f].toLocaleString()})` : ""}
          </button>
        ))}
        <span style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button disabled={busy || unreadCount === 0} onClick={() => setConfirm("read-all")} style={{ padding: "8px 13px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", font: "700 13px inherit", cursor: unreadCount === 0 ? "default" : "pointer" }}>Mark all as read</button>
          <button disabled={busy} onClick={() => setConfirm("dismiss-all")} style={{ padding: "8px 13px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", font: "700 13px inherit", cursor: "pointer" }}>Clear / Archive</button>
        </span>
      </div>
      {confirm && (
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, boxShadow: "var(--shadow)", padding: 18 }}>
          <div style={{ fontWeight: 800, fontSize: 16 }}>
            {confirm === "read-all"
              ? `Mark all ${unreadCount.toLocaleString()} unread notifications as read?`
              : "Archive all notifications in this workspace?"}
          </div>
          <p style={{ margin: "8px 0 14px", color: "var(--muted)", fontSize: 14 }}>
            {confirm === "read-all"
              ? "History stays. The unread badge will drop to 0."
              : "This hides them from the list. Records are not deleted."}
          </p>
          <div style={{ display: "flex", gap: 8 }}>
            <button disabled={busy} onClick={() => setConfirm(null)} style={{ padding: "9px 14px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", font: "700 13px inherit", cursor: "pointer" }}>Cancel</button>
            <button
              disabled={busy}
              onClick={() => runAction(confirm)}
              style={{ padding: "9px 14px", borderRadius: 10, border: "none", background: "var(--accent)", color: "#fff", font: "700 13px inherit", cursor: "pointer" }}
            >
              {confirm === "read-all" ? "Mark all as read" : "Archive"}
            </button>
          </div>
        </div>
      )}
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>Showing latest 80. Older notification history is retained.</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {rows.length === 0 && <div style={{ color: "var(--muted)" }}>No notifications in this filter.</div>}
        {rows.map((n) => (
          <div
            key={n.id}
            style={{ background: "var(--surface)", border: "1px solid var(--border)", borderLeft: `4px solid ${kColor(n.k)}`, borderRadius: 13, boxShadow: "var(--shadow)", padding: "15px 18px", display: "flex", alignItems: "center", gap: 14, color: "var(--text)", opacity: n.read ? 0.72 : 1 }}
          >
            <button
              onClick={async () => {
                if (n.id && !n.read) await runAction("read", [n.id]);
                if (n.href) router.push(n.href);
              }}
              style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 14, textAlign: "left", background: "transparent", border: "none", color: "inherit", cursor: "pointer", padding: 0 }}
            >
              <span style={{ width: 36, height: 36, flexShrink: 0, borderRadius: 10, background: kSoft(n.k), color: kColor(n.k), display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800 }}>{n.glyph}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 700 }}>{n.title}{n.read ? "" : " · Unread"}</div>
                <div style={{ fontSize: 13, color: "var(--muted)" }}>{n.site} · {n.category}</div>
              </div>
              <span style={{ fontSize: 12, color: "var(--muted)", flexShrink: 0 }}>{n.time}</span>
            </button>
            {!n.read && (
              <button
                disabled={busy}
                onClick={() => runAction("read", [n.id])}
                style={{ padding: "7px 11px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--surface)", font: "700 12px inherit", cursor: "pointer", flexShrink: 0 }}
              >
                Mark as read
              </button>
            )}
            <button
              disabled={busy}
              onClick={() => runAction("dismiss", [n.id])}
              style={{ padding: "7px 11px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--surface)", font: "700 12px inherit", cursor: "pointer", flexShrink: 0 }}
            >
              Archive
            </button>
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
  const [range, setRange] = useState(0);
  const [rows, setRows] = useState<{ websiteId: string; site: string; host?: string; type: string; days: number; daysLabel: string; expiresAt?: string; provider: string; source: string; autoLabel: string; k: string; glyph: string; statusLabel: string }[]>([]);
  useEffect(() => {
    api<{ data: typeof rows }>("/api/v1/renewals").then((r) => setRows(r.data));
  }, []);
  const filtered = range === 0 ? rows : rows.filter((r) => r.days <= range);
  const groups = (["Domain", "Hosting", "SSL"] as const).map((type) => {
    const list = filtered.filter((r) => r.type === type);
    const crit = list.filter((r) => r.days <= 6).length;
    const warn = list.filter((r) => r.days > 6 && r.days <= 29).length;
    const ok = list.filter((r) => r.days > 29).length;
    const soonest = [...list].sort((a, b) => a.days - b.days)[0];
    const headK = crit ? "crit" : warn ? "warn" : list.length ? "ok" : "gray";
    const glyph = type === "Domain" ? "🌐" : type === "Hosting" ? "🖥" : "🔒";
    return { type, list, crit, warn, ok, soonest, headK, glyph };
  });
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, animation: "fadeUp .4s ease" }}>
      <PageHead title="Expiration Center" sub="Domain, hosting and SSL are tracked separately — a domain and its hosting can live with different providers. The Source badge shows whether a date is verified via API/RDAP or entered manually." />
      <div data-tour="ren-filter" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 14 }}>
        {groups.map((g) => (
          <div key={g.type} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderTop: `4px solid ${kColor(g.headK)}`, borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 18 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 10 }}>
              <span style={{ fontSize: 18 }}>{g.glyph}</span>
              <span style={{ fontSize: 16, fontWeight: 800 }}>{g.type}</span>
              <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--muted)", fontWeight: 700 }}>{g.list.length} tracked</span>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: "var(--crit)", background: "var(--crit-soft)", padding: "4px 10px", borderRadius: 20 }}>{g.crit} Critical</span>
              <span style={{ fontSize: 12, fontWeight: 800, color: "var(--warn)", background: "var(--warn-soft)", padding: "4px 10px", borderRadius: 20 }}>{g.warn} Attention</span>
              <span style={{ fontSize: 12, fontWeight: 800, color: "var(--ok)", background: "var(--ok-soft)", padding: "4px 10px", borderRadius: 20 }}>{g.ok} Healthy</span>
            </div>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: "var(--muted)" }}>Show items expiring within</span>
        <div style={{ display: "flex", background: "var(--surface-2)", borderRadius: 10, padding: 3 }}>
          {([7, 30, 60, 90, 0] as const).map((d) => (
            <button key={d} onClick={() => setRange(d)} style={{ padding: "6px 13px", borderRadius: 8, border: "none", background: range === d ? "var(--surface)" : "transparent", color: range === d ? "var(--text)" : "var(--muted)", font: "700 13px inherit", cursor: "pointer", boxShadow: range === d ? "var(--shadow)" : "none" }}>{d === 0 ? "All" : `${d} days`}</button>
          ))}
        </div>
      </div>
      <div data-tour="ren-table" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        {groups.map((g) => (
          <div key={g.type} className="ws-table-scroll" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 20px", borderBottom: "1px solid var(--border)" }}>
              <span style={{ fontSize: 17 }}>{g.glyph}</span>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>{g.type} expirations</h3>
              <span style={{ marginLeft: "auto", fontSize: 12, fontWeight: 700, color: kColor(g.soonest?.k || "gray") }}>Soonest: {g.soonest?.daysLabel || "—"}</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "2fr 1.1fr 1.4fr 1fr auto", gap: 12, padding: "10px 20px", borderBottom: "1px solid var(--border)", fontSize: 11, fontWeight: 800, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".04em" }}>
              <div>Website</div><div>Expires in</div><div>Provider · Source</div><div>Status</div><div />
            </div>
            {g.list.length === 0 && <div style={{ padding: "16px 20px", color: "var(--muted)", fontSize: 14 }}>No {g.type.toLowerCase()} dates in this window.</div>}
            {g.list.map((r) => (
              <div key={`${r.websiteId}-${r.type}`} style={{ display: "grid", gridTemplateColumns: "2fr 1.1fr 1.4fr 1fr auto", gap: 12, alignItems: "center", padding: "13px 20px", borderBottom: "1px solid var(--border)" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.host || r.site}</div>
                  {r.host && r.site !== r.host ? <div style={{ fontSize: 12, color: "var(--muted)" }}>{r.site}</div> : null}
                </div>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 800, color: kColor(r.k) }}>{r.daysLabel}</div>
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>{r.expiresAt || "—"}</div>
                </div>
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
