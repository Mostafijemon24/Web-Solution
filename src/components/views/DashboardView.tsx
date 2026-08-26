"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { Gauge, StatCard } from "@/components/ui/Bits";
import { chip, kColor, kSoft, seg } from "@/lib/ui";

type Dash = {
  today: string;
  counts: { total: number; healthy: number; attention: number; critical: number; notmon: number };
  portScore: number;
  portPrev: number;
  portBand: { label: string; k: string };
  sites: Site[];
  expiryCards: ExpiryPair[];
  dashRenewals: Ren[];
  recent: { title: string; site: string; time: string; k: string; glyph: string }[];
  secStats: { label: string; value: number; tab: string; k: string }[];
  problemTrends: { label: string; count: number; color: string }[];
};

type Site = {
  id: string;
  name: string;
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

type ExpiryPair = {
  websiteId: string;
  websiteName: string;
  domain: {
    title: string;
    name: string;
    expiresAt: string | null;
    daysLabel: string;
    registrar: string;
    source: string;
    lastChecked: string;
    lastVerified: string;
    lastError: string | null;
    discrepancy: boolean;
    renewalExpiresAt: string | null;
    k: string;
  };
  hosting: {
    title: string;
    provider: string;
    plan: string | null;
    expiresAt: string | null;
    daysLabel: string;
    source: string;
    lastChecked: string;
    lastVerified: string;
    lastError: string | null;
    k: string;
  };
};

type Ren = {
  websiteId: string;
  site: string;
  type: string;
  daysLabel: string;
  provider: string;
  source: string;
  sourceKey?: string;
  verified?: boolean;
  k: string;
  glyph: string;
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

  const c = data.counts;
  const attn = data.sites.filter((s) => s.status !== "HEALTHY" && s.status !== "NOT_MONITORED" && s.status !== "PAUSED");
  const agentMissing = data.sites.filter((s) => s.agentConnected !== true && s.agentMonitoring?.k !== "ok").length;
  const stats = [
    { label: "Total Websites", value: c.total, color: "var(--accent)", hint: agentMissing ? "Added — agent not connected" : "Under monitoring", href: "/websites" },
    { label: "Healthy", value: c.healthy, color: "var(--ok)", hint: "Working normally", href: "/websites?filter=healthy" },
    { label: "Need Attention", value: c.attention, color: "var(--warn)", hint: "Look soon", href: "/websites?filter=attention" },
    { label: "Critical", value: c.critical, color: "var(--crit)", hint: "Review now", href: "/websites?filter=critical" },
    { label: "Not Monitored", value: c.notmon, color: "var(--gray)", hint: "Connect to track", href: "/websites" },
  ];
  const distr = [
    { label: "Healthy", value: c.healthy, c: "ok" },
    { label: "Need Attention", value: c.attention, c: "warn" },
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
            {c.total === 0
              ? "No websites added yet. Add a website to start external monitoring. WordPress login, users and file integrity need the agent plugin."
              : agentMissing
                ? `${c.total} website${c.total === 1 ? "" : "s"} added. External monitoring can run without the plugin. WordPress agent is not connected on ${agentMissing} site${agentMissing === 1 ? "" : "s"} — install the plugin to finish setup.`
                : `Your websites are generally healthy — ${c.healthy} of ${c.total} are working normally. ${c.attention + c.critical} need attention, and ${c.critical} need it urgently.`}
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
            {data.sites.slice(0, 6).map((s) => {
              const agentOk = s.agentConnected || s.agentMonitoring?.k === "ok";
              return (
                <span key={s.id} style={{ fontSize: 12, fontWeight: 700, color: "var(--muted)", background: "var(--surface-2)", padding: "6px 10px", borderRadius: 20 }}>
                  {s.name}: External {s.externalMonitoring?.label || "Unknown"} ·{" "}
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

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(178px,1fr))", gap: 14 }}>
        {stats.map((s) => (
          <StatCard key={s.label} {...s} onClick={() => router.push(s.href)} />
        ))}
      </div>

      {data.expiryCards?.length > 0 && (
        <div>
          <h3 style={{ margin: "0 0 12px", fontSize: 18, fontWeight: 800 }}>Domain and hosting expiration</h3>
          <p style={{ margin: "0 0 14px", fontSize: 14, color: "var(--muted)" }}>Domain registration and hosting service are tracked separately. Dates come from stored Hostinger API or RDAP results — this page does not call Hostinger.</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {data.expiryCards.map((pair) => (
              <div key={pair.websiteId}>
                <div style={{ fontSize: 13, fontWeight: 800, color: "var(--muted)", marginBottom: 8 }}>{pair.websiteName}</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 12 }}>
                  <ExpiryCard
                    k={pair.domain.k}
                    eyebrow="DOMAIN"
                    title={pair.domain.name}
                    expiresAt={pair.domain.expiresAt}
                    daysLabel={pair.domain.daysLabel}
                    lines={[
                      `Registrar: ${pair.domain.registrar}`,
                      `Source: ${pair.domain.source}`,
                      `Last checked: ${pair.domain.lastChecked}`,
                      pair.domain.lastError && pair.domain.lastError !== pair.domain.expiresAt ? `Last verified: ${pair.domain.lastVerified}` : `Last verified: ${pair.domain.lastVerified}`,
                    ]}
                    warning={pair.domain.discrepancy ? `Portfolio and renewal dates differ (${pair.domain.expiresAt} vs ${pair.domain.renewalExpiresAt}).` : pair.domain.lastError}
                    onClick={() => router.push(`/websites/${pair.websiteId}`)}
                  />
                  <ExpiryCard
                    k={pair.hosting.k}
                    eyebrow="HOSTING"
                    title={`${pair.hosting.provider}${pair.hosting.plan ? ` · ${pair.hosting.plan}` : ""}`}
                    expiresAt={pair.hosting.expiresAt}
                    daysLabel={pair.hosting.daysLabel}
                    lines={[
                      `Source: ${pair.hosting.source}`,
                      `Last checked: ${pair.hosting.lastChecked}`,
                      `Last verified: ${pair.hosting.lastVerified}`,
                    ]}
                    warning={pair.hosting.lastError}
                    onClick={() => router.push(`/websites/${pair.websiteId}`)}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 18 }}>
        <div data-tour="dash-renewals" style={{ flex: "1.3 1 380px", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
            <span style={{ fontSize: 17 }}>🗓</span>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Renewals &amp; Expirations</h3>
            <button onClick={() => router.push("/renewals")} style={{ marginLeft: "auto", background: "transparent", border: "none", color: "var(--accent)", font: "700 13px inherit", cursor: "pointer" }}>View all →</button>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
            {data.dashRenewals.length === 0 && <div style={{ color: "var(--muted)", fontSize: 14 }}>No upcoming expirations in the next 30 days.</div>}
            {data.dashRenewals.map((r) => (
              <button key={r.site + r.type} onClick={() => router.push(`/websites/${r.websiteId}`)} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 13px", border: "1px solid var(--border)", borderRadius: 12, background: kSoft(r.k), cursor: "pointer", textAlign: "left", color: "var(--text)" }}>
                <span style={{ fontSize: 16 }}>{r.glyph}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 800, fontSize: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.site}</div>
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>{r.type} · {r.provider}</div>
                </div>
                <span style={{ fontSize: 11, fontWeight: 700, color: r.verified || r.sourceKey === "HOSTINGER_API" || r.source === "Hostinger API" ? "var(--info)" : "var(--muted)", background: r.verified || r.source === "Hostinger API" ? "var(--info-soft)" : "var(--surface-2)", padding: "2px 8px", borderRadius: 6 }}>{r.source}</span>
                <span style={{ fontSize: 13, fontWeight: 800, color: kColor(r.k), whiteSpace: "nowrap" }}>{r.daysLabel}</span>
              </button>
            ))}
          </div>
        </div>
        <div data-tour="dash-security" style={{ flex: "1 1 300px", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
            <span style={{ fontSize: 17 }}>🛡</span>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Security at a glance</h3>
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
            <h3 style={{ margin: 0, fontSize: 19, fontWeight: 800, letterSpacing: "-.01em" }}>Needs Your Attention</h3>
            <span style={{ marginLeft: "auto", background: "var(--crit-soft)", color: "var(--crit)", fontWeight: 800, fontSize: 13, padding: "3px 11px", borderRadius: 20 }}>{attn.length} sites</span>
          </div>
          <p style={{ margin: "0 0 16px", color: "var(--muted)", fontSize: 14 }}>{c.critical} need urgent action · {c.attention} to review soon</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {attn.length === 0 && <div style={{ color: "var(--muted)" }}>Nothing needs attention right now.</div>}
            {attn.map((a) => (
              <div key={a.id} style={{ display: "flex", alignItems: "center", gap: 14, padding: "13px 15px", border: "1px solid var(--border)", borderRadius: 13, background: kSoft(a.k) }}>
                <span style={{ width: 10, height: 10, borderRadius: "50%", background: kColor(a.k), flexShrink: 0 }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 800, fontSize: 15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{a.name}</div>
                  <div style={{ color: "var(--text)", fontSize: 14, opacity: 0.85 }}>{a.message}</div>
                </div>
                <span style={{ flexShrink: 0, fontSize: 12, fontWeight: 800, color: kColor(a.k), background: "var(--surface)", border: "1px solid var(--border)", padding: "3px 9px", borderRadius: 20 }}>{a.statusLabel}</span>
                <button onClick={() => router.push(a.hasProblem ? `/problems/${a.id}` : `/websites/${a.id}`)} style={{ flexShrink: 0, padding: "8px 13px", borderRadius: 10, border: "none", background: kColor(a.k), color: "#fff", font: "700 13px inherit", cursor: "pointer" }}>
                  {a.k === "crit" && a.message.toLowerCase().includes("security") ? "Investigate" : "View Problem"}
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

function ExpiryCard(props: {
  k: string;
  eyebrow: string;
  title: string;
  expiresAt: string | null;
  daysLabel: string;
  lines: string[];
  warning?: string | null;
  onClick: () => void;
}) {
  return (
    <button
      onClick={props.onClick}
      style={{
        textAlign: "left",
        background: "var(--surface)",
        border: "1px solid var(--border)",
        borderTop: `4px solid ${kColor(props.k)}`,
        borderRadius: 14,
        boxShadow: "var(--shadow)",
        padding: 16,
        cursor: "pointer",
        color: "var(--text)",
      }}
    >
      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".06em", color: "var(--muted)" }}>{props.eyebrow}</div>
      <div style={{ fontWeight: 800, fontSize: 16, marginTop: 4 }}>{props.title}</div>
      <div style={{ marginTop: 10, fontSize: 14 }}>
        Expires: <span style={{ fontWeight: 800 }}>{props.expiresAt || "Unknown"}</span>
      </div>
      <div style={{ marginTop: 4, fontWeight: 800, color: kColor(props.k) }}>{props.daysLabel}</div>
      {props.lines.map((line) => (
        <div key={line} style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>{line}</div>
      ))}
      {props.warning && <div style={{ marginTop: 8, fontSize: 12, fontWeight: 700, color: "var(--warn)" }}>{props.warning}</div>}
    </button>
  );
}
