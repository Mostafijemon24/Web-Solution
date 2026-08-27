"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { Gauge, StatCard } from "@/components/ui/Bits";
import { WpAdminButton } from "@/components/ui/WpAdminButton";
import { kColor, kSoft, seg } from "@/lib/ui";
import { portfolioSummary } from "@/lib/ui-copy";

type Dash = {
  today: string;
  counts: { total: number; healthy: number; attention: number; critical: number; notmon: number };
  portScore: number;
  portPrev: number;
  portBand: { label: string; k: string };
  roleView?: string;
  sites: Site[];
  expirySerial: ExpiryRow[];
  expCenter?: ExpGroup[];
  attnCategories?: AttnCat[];
  attnCritCount?: number;
  recent: { title: string; site: string; time: string; k: string; glyph: string }[];
  secStats: { label: string; value: number; tab: string; k: string }[];
  problemTrends: { label: string; count: number; color: string }[];
};

type AttnCat = { glyph: string; label: string; count: number; k: string; href: string };
type ExpGroup = { type: string; glyph: string; headK: string; count: number; crit: number; warn: number; ok: number; soonest: string; soonestK: string };

type Site = {
  id: string;
  name: string;
  url?: string;
  host?: string;
  client: string;
  initial: string;
  status: string;
  statusLabel: string;
  k: string;
  glyph: string;
  score: number | null;
  scoreText: string;
  lastChecked: string;
  message: string;
  sslLabel: string;
  domainLabel: string;
  hasProblem: boolean;
  externalMonitoring?: { label: string; k: string };
  agentMonitoring?: { label: string; k: string };
  agentConnected?: boolean;
};

type ExpiryRow = {
  websiteId: string;
  host: string;
  site: string;
  kind: "Domain" | "Hosting" | "SSL";
  extra: string;
  expiresAt: string | null;
  days: number | null;
  daysLabel: string;
  source: string;
  k: string;
};

export function DashboardView() {
  const router = useRouter();
  const [data, setData] = useState<Dash | null>(null);
  const [range, setRange] = useState("7");
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    try {
      const r = await api<{ data: Dash }>("/api/v1/dashboard");
      setData(r.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load dashboard");
    }
  }
  useEffect(() => {
    load();
  }, []);

  if (error) return <div style={{ color: "var(--crit)", fontWeight: 700 }}>{error}</div>;
  if (!data) return <div style={{ color: "var(--muted)", fontWeight: 700 }}>Loading dashboard…</div>;

  if (data.roleView === "client") {
    const clientStats = [
      { label: "My Websites", value: data.counts.total, color: "var(--accent)", hint: "Connected sites" },
      { label: "Healthy", value: data.counts.healthy, color: "var(--ok)", hint: "Working normally" },
      { label: "Attention", value: data.counts.attention, color: "var(--warn)", hint: "Look soon" },
      { label: "Critical", value: data.counts.critical, color: "var(--crit)", hint: "Review now" },
    ];
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 22, animation: "fadeUp .4s ease" }}>
        <div>
          <div style={{ fontSize: 13, fontWeight: 700, color: "var(--muted)" }}>{data.today}</div>
          <h1 style={{ margin: "5px 0 0", fontSize: 30, fontWeight: 800, letterSpacing: "-.02em" }}>My Websites</h1>
          <p style={{ margin: "9px 0 0", fontSize: 16, color: "var(--muted)", maxWidth: 600 }}>
            {portfolioSummary(data.counts)}
          </p>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 196px),1fr))", gap: 14 }}>
          {clientStats.map((s) => (
            <div key={s.label} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 18 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em" }}>{s.label}</span>
                <span style={{ width: 11, height: 11, borderRadius: "50%", background: s.color }} />
              </div>
              <div style={{ fontSize: 40, fontWeight: 800, lineHeight: 1, color: s.color }}>{s.value}</div>
              <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 6 }}>{s.hint}</div>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {data.sites.map((c) => (
            <div key={c.id} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: "18px 20px", display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
              <div style={{ width: 44, height: 44, borderRadius: 12, background: "var(--accent-soft)", color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 18 }}>{c.initial}</div>
              <div style={{ flex: 1, minWidth: 160 }}>
                <div style={{ fontSize: 17, fontWeight: 800 }}>{c.host || c.name}</div>
                <div style={{ fontSize: 14, color: "var(--muted)" }}>{c.message}</div>
              </div>
              <span style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 14, fontWeight: 800, color: kColor(c.k), background: kSoft(c.k), padding: "7px 13px", borderRadius: 20 }}>
                <span style={{ width: 9, height: 9, borderRadius: "50%", background: kColor(c.k) }} />{c.statusLabel}
              </span>
              <button onClick={() => router.push(`/websites/${c.id}`)} style={{ padding: "10px 16px", borderRadius: 11, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", font: "700 14px inherit", cursor: "pointer" }}>View details</button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const c = data.counts;
  const attn = data.sites.filter((s) => s.status !== "HEALTHY" && s.status !== "NOT_MONITORED" && s.status !== "PAUSED");
  const agentMissing = data.sites.filter((s) => s.agentConnected !== true && s.agentMonitoring?.k !== "ok").length;
  const stats = [
    { label: "Total Websites", value: c.total, color: "var(--accent)", hint: agentMissing ? "Added — agent not connected" : "Under monitoring", href: "/websites" },
    { label: "Healthy", value: c.healthy, color: "var(--ok)", hint: "Working normally", href: "/websites?filter=healthy" },
    { label: "Attention", value: c.attention, color: "var(--warn)", hint: "Look soon", href: "/websites?filter=attention" },
    { label: "Critical", value: c.critical, color: "var(--crit)", hint: "Review now", href: "/websites?filter=critical" },
    { label: "Not Monitored", value: c.notmon, color: "var(--gray)", hint: "Connect to track", href: "/websites" },
  ];
  const distr = [
    { label: "Healthy", value: c.healthy, c: "ok" },
    { label: "Attention", value: c.attention, c: "warn" },
    { label: "Critical", value: c.critical, c: "crit" },
    { label: "Not Monitored", value: c.notmon, c: "gray" },
  ];
  let acc = 0;
  const donut = distr.filter((d) => d.value > 0).map((d) => {
    const pct = c.total ? (d.value / c.total) * 100 : 0;
    const seg = { color: kColor(d.c), dash: `${pct} ${100 - pct}`, offset: String(-acc) };
    acc += pct;
    return seg;
  });
  const maxTrend = Math.max(1, ...data.problemTrends.map((t) => t.count));
  const trends = data.problemTrends.map((t) => ({
    label: t.label,
    count: t.count,
    color: kColor(t.color),
    pct: (t.count / maxTrend) * 100,
  }));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 22, animation: "fadeUp .4s ease" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 16 }}>
        <div>
          <div style={{ fontSize: 13, fontWeight: 700, color: "var(--muted)", letterSpacing: ".02em" }}>{data.today}</div>
          <h1 style={{ margin: "5px 0 0", fontSize: 31, fontWeight: 800, letterSpacing: "-.025em" }}>Website Health Overview</h1>
          <p data-tour="dash-summary" style={{ margin: "9px 0 0", fontSize: 16, color: "var(--muted)", maxWidth: 680 }}>
            {portfolioSummary(c)}
            {c.total > 0 && agentMissing
              ? ` WordPress agent is not connected on ${agentMissing} site${agentMissing === 1 ? "" : "s"} — install the plugin to finish WordPress checks.`
              : ""}
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
            {data.sites.slice(0, 6).map((s) => {
              const agentOk = s.agentConnected || s.agentMonitoring?.k === "ok";
              return (
                <span key={s.id} style={{ fontSize: 12, fontWeight: 700, color: "var(--muted)", background: "var(--surface-2)", padding: "6px 10px", borderRadius: 20 }}>
                  {s.host || s.name}: External {s.externalMonitoring?.label || "Unknown"} ·{" "}
                  <span style={{ color: agentOk ? "var(--ok)" : "var(--warn)" }}>Agent {s.agentMonitoring?.label || "Not Connected"}</span>
                </span>
              );
            })}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 700, color: "var(--ok)", background: "var(--ok-soft)", padding: "9px 13px", borderRadius: 20 }}>
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--ok)", flexShrink: 0 }} />
            Auto-scan every minute · on
          </span>
          <button
            data-tour="dash-scan"
            onClick={async () => {
              setScanning(true);
              try {
                const r = await api<{ data: Dash }>("/api/v1/dashboard", { method: "POST", body: JSON.stringify({ scan: true }) });
                setData(r.data);
              } catch (e) {
                setError(e instanceof Error ? e.message : "Scan failed");
              } finally {
                setScanning(false);
              }
            }}
            style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 15px", borderRadius: 12, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", font: "700 14px inherit", cursor: "pointer", boxShadow: "var(--shadow)" }}
          >
            <span style={{ display: "inline-block", animation: scanning ? "spin .7s linear infinite" : undefined }}>↻</span> {scanning ? "Scanning…" : "Scan now"}
          </button>
        </div>
      </div>

      <div data-tour="dash-stats" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 196px),1fr))", gap: 14 }}>
        {stats.map((s) => (
          <StatCard key={s.label} {...s} onClick={() => router.push(s.href)} />
        ))}
      </div>

      <div data-tour="dash-attention-cats" style={{ background: "var(--surface)", border: `1px solid ${(data.attnCategories || []).length ? "var(--crit)" : "var(--border)"}`, borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
            <span style={{ width: 11, height: 11, borderRadius: "50%", background: (data.attnCategories || []).length ? "var(--crit)" : "var(--ok)", animation: (data.attnCategories || []).length ? "pulseDot 1.8s infinite" : undefined }} />
            <h3 style={{ margin: 0, fontSize: 19, fontWeight: 800, letterSpacing: "-.01em" }}>Requires Attention</h3>
            <span style={{ marginLeft: "auto", background: (data.attnCritCount || 0) ? "var(--crit-soft)" : "var(--ok-soft)", color: (data.attnCritCount || 0) ? "var(--crit)" : "var(--ok)", fontWeight: 800, fontSize: 13, padding: "3px 11px", borderRadius: 20 }}>{data.attnCritCount || 0} critical</span>
            <button onClick={() => router.push("/attention")} style={{ background: "transparent", border: "none", color: "var(--accent)", font: "700 13px inherit", cursor: "pointer" }}>View all →</button>
          </div>
          {(data.attnCategories || []).length === 0 ? (
            <div style={{ color: "var(--muted)", fontSize: 14 }}>Nothing requires attention right now. Empty categories stay hidden so this never looks healthy by faking zeros.</div>
          ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))", gap: 10 }}>
            {(data.attnCategories || []).map((cat) => (
              <button key={cat.label} onClick={() => router.push(cat.href)} style={{ display: "flex", alignItems: "center", gap: 12, padding: "13px 15px", border: "1px solid var(--border)", borderLeft: `4px solid ${kColor(cat.k)}`, borderRadius: 12, background: kSoft(cat.k), cursor: "pointer", textAlign: "left", color: "var(--text)" }}>
                <span style={{ fontSize: 18 }}>{cat.glyph}</span>
                <span style={{ flex: 1, fontSize: 14, fontWeight: 700 }}>{cat.label}</span>
                <span style={{ fontSize: 20, fontWeight: 800, color: kColor(cat.k) }}>{cat.count}</span>
              </button>
            ))}
          </div>
          )}
        </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 18 }}>
        <div data-tour="dash-renewals" style={{ flex: "1.6 1 420px", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
            <span style={{ fontSize: 17 }}>🗓</span>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Expiration Center</h3>
            <button onClick={() => router.push("/renewals")} style={{ marginLeft: "auto", background: "transparent", border: "none", color: "var(--accent)", font: "700 13px inherit", cursor: "pointer" }}>View all →</button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 12, marginBottom: 14 }}>
            {(data.expCenter || []).map((g) => (
              <button key={g.type} onClick={() => router.push("/renewals")} style={{ textAlign: "left", border: "1px solid var(--border)", borderTop: `3px solid ${kColor(g.headK)}`, borderRadius: 12, padding: 15, background: "transparent", cursor: "pointer", color: "var(--text)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}><span style={{ fontSize: 16 }}>{g.glyph}</span><span style={{ fontSize: 14, fontWeight: 800 }}>{g.type}</span></div>
                <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 2 }}>Soonest</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: kColor(g.soonestK), lineHeight: 1 }}>{g.soonest}</div>
                <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 11, fontWeight: 800, color: "var(--crit)", background: "var(--crit-soft)", padding: "2px 8px", borderRadius: 6 }}>{g.crit} crit</span>
                  <span style={{ fontSize: 11, fontWeight: 800, color: "var(--warn)", background: "var(--warn-soft)", padding: "2px 8px", borderRadius: 6 }}>{g.warn} soon</span>
                </div>
              </button>
            ))}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {(data.expirySerial || []).slice(0, 8).map((r) => (
              <button
                key={`${r.websiteId}-${r.kind}`}
                onClick={() => router.push(`/websites/${r.websiteId}`)}
                style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 13px", border: "1px solid var(--border)", borderRadius: 12, background: kSoft(r.k), cursor: "pointer", textAlign: "left", color: "var(--text)" }}
              >
                <span style={{ flexShrink: 0, minWidth: 72, textAlign: "center", fontSize: 11, fontWeight: 800, letterSpacing: ".04em", textTransform: "uppercase", color: "#fff", background: r.kind === "Domain" ? "var(--info)" : r.kind === "Hosting" ? "var(--accent)" : "var(--ok)", padding: "5px 8px", borderRadius: 8 }}>{r.kind}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 800, fontSize: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.host}</div>
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>{r.extra}{r.expiresAt ? ` · Expires ${r.expiresAt}` : ""}</div>
                </div>
                <span style={{ fontSize: 13, fontWeight: 800, color: kColor(r.k), whiteSpace: "nowrap" }}>{r.daysLabel}</span>
              </button>
            ))}
          </div>
        </div>
        <div data-tour="dash-security" style={{ flex: "1 1 300px", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
            <span style={{ fontSize: 17 }}>🛡</span>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Security Center</h3>
            <button onClick={() => router.push("/security")} style={{ marginLeft: "auto", background: "transparent", border: "none", color: "var(--accent)", font: "700 13px inherit", cursor: "pointer" }}>Open →</button>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {data.secStats.map((s) => (
              <button key={s.label} onClick={() => router.push(`/security?tab=${s.tab}`)} style={{ display: "flex", alignItems: "center", gap: 11, padding: "10px 12px", border: "1px solid var(--border)", borderRadius: 11, background: "transparent", cursor: "pointer", textAlign: "left", color: "var(--text)" }}>
                <span style={{ width: 30, height: 30, flexShrink: 0, borderRadius: 8, background: kSoft(s.k), color: kColor(s.k), display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 14 }}>{s.value}</span>
                <span style={{ fontSize: 13, fontWeight: 600, flex: 1 }}>{s.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 18 }}>
        <div data-tour="dash-attention" style={{ flex: "2 1 460px", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
            <span style={{ width: 11, height: 11, borderRadius: "50%", background: "var(--crit)", animation: "pulseDot 1.8s infinite" }} />
            <h3 style={{ margin: 0, fontSize: 19, fontWeight: 800, letterSpacing: "-.01em" }}>Affected websites</h3>
            <span style={{ marginLeft: "auto", background: "var(--crit-soft)", color: "var(--crit)", fontWeight: 800, fontSize: 13, padding: "3px 11px", borderRadius: 20 }}>{attn.length} sites</span>
          </div>
          <p style={{ margin: "0 0 16px", color: "var(--muted)", fontSize: 14 }}>{c.critical} need urgent action · {c.attention} to review soon</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {attn.length === 0 && <div style={{ color: "var(--muted)" }}>Nothing needs attention right now.</div>}
            {attn.map((a) => (
              <div key={a.id} style={{ display: "flex", alignItems: "center", gap: 14, padding: "13px 15px", border: "1px solid var(--border)", borderRadius: 13, background: kSoft(a.k) }}>
                <span style={{ width: 10, height: 10, borderRadius: "50%", background: kColor(a.k), flexShrink: 0 }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 800, fontSize: 15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{a.host || a.name}</div>
                  <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 2 }}>{a.name}{a.client && a.client !== a.name ? ` · ${a.client}` : ""}</div>
                  <div style={{ color: "var(--text)", fontSize: 14, opacity: 0.85 }}>{a.message}</div>
                </div>
                <span style={{ flexShrink: 0, fontSize: 12, fontWeight: 800, color: kColor(a.k), background: "var(--surface)", border: "1px solid var(--border)", padding: "3px 9px", borderRadius: 20 }}>{a.statusLabel}</span>
                <WpAdminButton websiteId={a.id} connected={Boolean(a.agentConnected)} compact />
                <button onClick={() => router.push(a.hasProblem ? `/problems/${a.id}` : `/websites/${a.id}`)} style={{ flexShrink: 0, padding: "8px 13px", borderRadius: 10, border: "none", background: kColor(a.k), color: "#fff", font: "700 13px inherit", cursor: "pointer" }}>
                  {a.hasProblem ? "View Problem" : "View Website"}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div style={{ flex: "1 1 300px", display: "flex", flexDirection: "column", gap: 18, minWidth: 0 }}>
          <div data-tour="dash-score" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22, textAlign: "center" }}>
            <h3 style={{ margin: "0 0 6px", fontSize: 14, fontWeight: 800, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
              Portfolio Health <span title="Combines availability, security, SSL, domain, performance, SEO and more into one 0–100 score." style={{ width: 16, height: 16, borderRadius: "50%", background: "var(--surface-2)", color: "var(--muted)", fontSize: 11, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "help" }}>?</span>
            </h3>
            <Gauge value={data.portScore} color={kColor(data.portBand.k)} />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 800, color: "var(--ok)" }}>↑ {Math.max(0, data.portScore - data.portPrev)}%</span>
              <span style={{ fontSize: 13, color: "var(--muted)" }}>vs last week ({data.portPrev})</span>
            </div>
            <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 8 }}>{data.portBand.label}</div>
          </div>
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 20 }}>
            <h3 style={{ margin: "0 0 14px", fontSize: 15, fontWeight: 800 }}>Health distribution</h3>
            <div style={{ display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap" }}>
              <div style={{ position: "relative", width: 120, height: 120, flexShrink: 0 }}>
                <svg viewBox="0 0 120 120" style={{ width: 120, height: 120, transform: "rotate(-90deg)" }}>
                  <circle cx="60" cy="60" r="46" fill="none" stroke="var(--surface-2)" strokeWidth="15" />
                  {donut.map((d, i) => (
                    <circle key={i} cx="60" cy="60" r="46" fill="none" stroke={d.color} strokeWidth="15" pathLength={100} strokeDasharray={d.dash} strokeDashoffset={d.offset} />
                  ))}
                </svg>
                <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
                  <div style={{ fontSize: 26, fontWeight: 800, lineHeight: 1 }}>{c.total}</div>
                  <div style={{ fontSize: 10, fontWeight: 700, color: "var(--muted)" }}>SITES</div>
                </div>
              </div>
              <div style={{ flex: 1, minWidth: 120, display: "flex", flexDirection: "column", gap: 8 }}>
                {distr.map((l) => (
                  <button key={l.label} onClick={() => router.push("/websites")} style={{ display: "flex", alignItems: "center", gap: 9, background: "transparent", border: "none", cursor: "pointer", color: "var(--text)", font: "inherit", padding: "2px 0", textAlign: "left" }}>
                    <span style={{ width: 10, height: 10, borderRadius: 3, background: kColor(l.c) }} />
                    <span style={{ fontSize: 13, flex: 1 }}>{l.label}</span>
                    <span style={{ fontSize: 13, fontWeight: 800 }}>{l.value}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 18 }}>
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Problems detected</h3>
          <div style={{ marginLeft: "auto", display: "flex", background: "var(--surface-2)", borderRadius: 10, padding: 3 }}>
            {[["7", "7 days"], ["30", "30 days"], ["90", "90 days"]].map(([k, label]) => (
              <button key={k} onClick={() => setRange(k)} style={seg(range === k)}>{label}</button>
            ))}
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 16 }}>
          {trends.map((t) => (
            <div key={t.label}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 5 }}>
                <span style={{ fontSize: 13, fontWeight: 700 }}>{t.label}</span>
                <span style={{ fontSize: 15, fontWeight: 800, color: t.color }}>{t.count}</span>
              </div>
              <div style={{ height: 8, borderRadius: 6, background: "var(--surface-2)", overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${t.pct}%`, background: t.color, borderRadius: 6, transformOrigin: "left", animation: "growBar .5s ease" }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22 }}>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 14 }}>
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Recent activity</h3>
          <button onClick={() => router.push("/notifications")} style={{ marginLeft: "auto", background: "transparent", border: "none", color: "var(--accent)", font: "700 14px inherit", cursor: "pointer" }}>View all →</button>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          {data.recent.length === 0 && <div style={{ color: "var(--muted)" }}>No activity yet. Add a website to start external monitoring.</div>}
          {data.recent.map((r, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 14, padding: "12px 0", borderTop: "1px solid var(--border)" }}>
              <span style={{ width: 30, height: 30, flexShrink: 0, borderRadius: 9, background: kSoft(r.k), color: kColor(r.k), display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800 }}>{r.glyph}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700 }}>{r.title}</div>
                <div style={{ fontSize: 13, color: "var(--muted)" }}>{r.site}</div>
              </div>
              <span style={{ fontSize: 12, color: "var(--muted)", flexShrink: 0 }}>{r.time}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
