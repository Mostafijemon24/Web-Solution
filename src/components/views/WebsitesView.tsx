"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/client";
import { chip, kColor, kSoft } from "@/lib/ui";
import { EmptyState } from "@/components/ui/Bits";
import { WpAdminButton } from "@/components/ui/WpAdminButton";
import { useShell } from "@/components/layout/shell-context";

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
  scoreText: string;
  lastChecked: string;
  message: string;
  sslLabel: string;
  domainLabel: string;
  hostingLabel?: string;
  hasProblem: boolean;
  agentMonitoring?: { label: string; k: string; state?: string };
  agentConnected?: boolean;
  backupLabel?: string;
  backupK?: string;
  smtpLabel?: string;
  smtpK?: string;
  availK?: string;
  securityK?: string;
  domainK?: string;
  hostingK?: string;
  sslK?: string;
};

function agentOk(w: Site) {
  return w.agentConnected === true || (w.agentMonitoring?.state !== "not_configured" && w.agentMonitoring?.state !== "failed");
}

async function deleteWebsite(id: string, name: string) {
  if (!window.confirm(`Delete ${name}? This cannot be undone.`)) return false;
  await api(`/api/v1/websites?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  return true;
}

export function WebsitesView() {
  const router = useRouter();
  const params = useSearchParams();
  const shell = useShell();
  const [sites, setSites] = useState<Site[]>([]);
  const [filter, setFilter] = useState(params.get("filter") || "all");
  const [view, setView] = useState<"grid" | "table">("grid");
  const [q, setQ] = useState("");
  const [error, setError] = useState("");

  async function reload() {
    const r = await api<{ data: Site[] }>("/api/v1/websites");
    setSites(r.data);
  }

  useEffect(() => {
    reload().catch((e) => setError(e instanceof Error ? e.message : "Could not load websites"));
  }, []);

  const connected = useMemo(() => sites.filter(agentOk), [sites]);
  const incomplete = useMemo(() => sites.filter((s) => !agentOk(s)), [sites]);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return connected.filter((e) => {
      if (filter === "healthy" && e.status !== "HEALTHY") return false;
      if (filter === "attention" && !(e.status === "ATTENTION" || e.status === "IMPORTANT")) return false;
      if (filter === "critical" && e.status !== "CRITICAL") return false;
      if (filter === "offline" && e.status !== "CRITICAL") return false;
      if (needle) {
        const blob = `${e.host || ""} ${e.name} ${e.client} ${e.url || ""}`.toLowerCase();
        if (!blob.includes(needle)) return false;
      }
      return true;
    });
  }, [connected, filter, q]);

  if (error) return <div style={{ color: "var(--crit)", fontWeight: 700 }}>{error}</div>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, animation: "fadeUp .4s ease" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1 data-tour="websites-top" style={{ margin: 0, fontSize: 28, fontWeight: 800, letterSpacing: "-.02em" }}>Websites</h1>
          <p style={{ margin: "6px 0 0", color: "var(--muted)", fontSize: 15 }}>{filtered.length} connected website{filtered.length === 1 ? "" : "s"}</p>
        </div>
        {shell?.canCreateWebsite && shell.roleView === "admin" ? (
          <button data-tour="websites-add" onClick={() => router.push("/websites/new")} style={{ display: "flex", alignItems: "center", gap: 8, padding: "11px 16px", borderRadius: 12, border: "none", background: "var(--accent)", color: "#fff", font: "700 14px inherit", cursor: "pointer" }}>+ Add Website</button>
        ) : null}
      </div>
      <div data-tour="websites-filters" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {[["all", "All"], ["healthy", "Healthy"], ["attention", "Attention"], ["critical", "Critical"], ["offline", "Offline"]].map(([k, label]) => (
          <button key={k} onClick={() => setFilter(k)} style={chip(filter === k)}>{label}</button>
        ))}
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search domain or name"
          aria-label="Search websites"
          style={{ flex: "1 1 180px", minWidth: 160, padding: "8px 12px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", font: "600 13px inherit" }}
        />
        <div style={{ marginLeft: "auto", display: "flex", background: "var(--surface-2)", borderRadius: 10, padding: 3 }}>
          <button onClick={() => setView("grid")} style={{ padding: "6px 12px", borderRadius: 8, border: "none", background: view === "grid" ? "var(--surface)" : "transparent", color: view === "grid" ? "var(--text)" : "var(--muted)", font: "700 13px inherit", cursor: "pointer", boxShadow: view === "grid" ? "var(--shadow)" : "none" }}>▦ Cards</button>
          <button onClick={() => setView("table")} style={{ padding: "6px 12px", borderRadius: 8, border: "none", background: view === "table" ? "var(--surface)" : "transparent", color: view === "table" ? "var(--text)" : "var(--muted)", font: "700 13px inherit", cursor: "pointer", boxShadow: view === "table" ? "var(--shadow)" : "none" }}>☰ Table</button>
        </div>
      </div>
      {filtered.length === 0 ? (
        <EmptyState title="No connected websites" body="A site appears here only after the WordPress agent handshake succeeds. Finish plugin setup, or delete an incomplete add below." />
      ) : view === "table" ? (
        <div data-tour="websites-main" className="ws-table-scroll" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", overflowX: "auto" }}>
          <div style={{ minWidth: 940 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1.8fr .9fr .8fr .8fr .8fr .8fr .8fr .8fr .8fr .9fr", gap: 8, padding: "12px 18px", borderBottom: "1px solid var(--border)", fontSize: 11, fontWeight: 800, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".03em" }}>
              <div>Website</div><div>Overall</div><div>Security</div><div>Uptime</div><div>Domain</div><div>Hosting</div><div>SSL</div><div>Backup</div><div>SMTP</div><div>Checked</div>
            </div>
            {filtered.map((w) => {
              const dim = (k: string | undefined, label: string) => (
                <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <span style={{ width: 8, height: 8, borderRadius: "50%", background: kColor(k || "gray"), flexShrink: 0 }} />
                  <span style={{ fontSize: 12, color: "var(--muted)" }}>{label}</span>
                </div>
              );
              const secLabel = w.securityK === "gray" ? "Agent off" : w.securityK === "crit" ? "Threat" : "Clear";
              const availLabel = w.availK === "gray" ? "Unknown" : w.availK === "crit" ? "Offline" : "Online";
              return (
                <button
                  key={w.id}
                  onClick={() => router.push(w.hasProblem || (w.status !== "HEALTHY" && w.status !== "NOT_MONITORED" && w.status !== "PAUSED") ? `/problems/${w.id}` : `/websites/${w.id}`)}
                  style={{ display: "grid", gridTemplateColumns: "1.8fr .9fr .8fr .8fr .8fr .8fr .8fr .8fr .8fr .9fr", gap: 8, alignItems: "center", width: "100%", padding: "12px 18px", border: "none", borderBottom: "1px solid var(--border)", background: "transparent", cursor: "pointer", textAlign: "left", color: "var(--text)" }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                    <span style={{ width: 30, height: 30, flexShrink: 0, borderRadius: 8, background: "var(--accent-soft)", color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 13 }}>{w.initial}</span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{w.host || w.name}</div>
                      <div style={{ fontSize: 11, color: "var(--muted)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{w.client}</div>
                    </div>
                  </div>
                  <div><span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, fontWeight: 800, color: kColor(w.k), background: kSoft(w.k), padding: "3px 8px", borderRadius: 20 }}><span style={{ width: 6, height: 6, borderRadius: "50%", background: kColor(w.k) }} />{w.statusLabel}</span></div>
                  {dim(w.securityK, secLabel)}
                  {dim(w.availK, availLabel)}
                  {dim(w.domainK, w.domainLabel)}
                  {dim(w.hostingK, w.hostingLabel || "Unknown")}
                  {dim(w.sslK, w.sslLabel)}
                  {dim(w.backupK, w.backupLabel || "Not configured")}
                  {dim(w.smtpK, w.smtpLabel || "Not configured")}
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>{w.lastChecked}</div>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div data-tour="websites-main" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(min(310px, 100%),1fr))", gap: 16 }}>
          {filtered.map((w) => {
            const crit = w.status === "CRITICAL";
            const prob = w.hasProblem || (w.status !== "HEALTHY" && w.status !== "NOT_MONITORED" && w.status !== "PAUSED");
            return (
              <div key={w.id} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderTop: `4px solid ${kColor(w.k)}`, borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <div style={{ width: 40, height: 40, borderRadius: 11, background: "var(--accent-soft)", color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 17 }}>{w.initial}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: 16, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{w.host || w.name}</div>
                    <div style={{ fontSize: 12, color: "var(--muted)" }}>{w.name}{w.client && w.client !== w.name ? ` · ${w.client}` : ""}</div>
                  </div>
                  <div style={{ textAlign: "center" }}>
                    <div style={{ fontSize: 20, fontWeight: 800, color: kColor(w.k), lineHeight: 1 }}>{w.scoreText}</div>
                    <div style={{ fontSize: 10, color: "var(--muted)", fontWeight: 700 }}>SCORE</div>
                  </div>
                </div>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 7, alignSelf: "flex-start", fontSize: 13, fontWeight: 800, color: kColor(w.k), background: kSoft(w.k), padding: "5px 12px", borderRadius: 20 }}>
                  <span style={{ width: 8, height: 8, borderRadius: "50%", background: kColor(w.k) }} />
                  {w.statusLabel}
                </span>
                <div style={{ fontSize: 14, color: "var(--text)", opacity: 0.85, minHeight: 20 }}>{w.message}</div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontSize: 12, paddingTop: 4, borderTop: "1px solid var(--border)" }}>
                  <div style={{ paddingTop: 8 }}><span style={{ color: "var(--muted)" }}>SSL</span> <span style={{ fontWeight: 700 }}>{w.sslLabel}</span></div>
                  <div style={{ paddingTop: 8 }}><span style={{ color: "var(--muted)" }}>Domain</span> <span style={{ fontWeight: 700 }}>{w.domainLabel}</span></div>
                  <div><span style={{ color: "var(--muted)" }}>Hosting</span> <span style={{ fontWeight: 700 }}>{w.hostingLabel || "Unknown"}</span></div>
                  <div><span style={{ color: "var(--muted)" }}>Checked</span> <span style={{ fontWeight: 700 }}>{w.lastChecked}</span></div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    onClick={() => router.push(prob ? `/problems/${w.id}` : `/websites/${w.id}`)}
                    style={{ flex: 1, marginTop: 2, padding: 11, borderRadius: 11, border: crit ? "none" : "1px solid var(--border)", background: crit ? "var(--crit)" : "var(--surface)", color: crit ? "#fff" : "var(--text)", font: "700 14px inherit", cursor: "pointer" }}
                  >
                    {prob ? "View Problem" : "View Website"}
                  </button>
                  <WpAdminButton websiteId={w.id} connected={agentOk(w)} />
                  <button
                    onClick={async () => {
                      try {
                        if (await deleteWebsite(w.id, w.name)) await reload();
                      } catch (e) {
                        setError(e instanceof Error ? e.message : "Could not delete website");
                      }
                    }}
                    style={{ marginTop: 2, padding: 11, borderRadius: 11, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--crit)", font: "700 14px inherit", cursor: "pointer" }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {incomplete.length > 0 && (
        <div style={{ background: "var(--warn-soft)", border: "1px solid var(--border)", borderRadius: 14, padding: 16 }}>
          <div style={{ fontWeight: 800, marginBottom: 6 }}>Plugin setup incomplete</div>
          <p style={{ margin: "0 0 12px", color: "var(--muted)", fontSize: 14 }}>These were added in the wizard but the plugin handshake has not succeeded yet. A site that already shook hands stays in the list above even if the next heartbeat is late.</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {incomplete.map((w) => (
              <div key={w.id} style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", background: "var(--surface)", borderRadius: 10, padding: "10px 12px" }}>
                <div style={{ flex: 1, minWidth: 160 }}>
                  <div style={{ fontWeight: 700 }}>{w.host || w.name}</div>
                  {w.host && w.name !== w.host ? <div style={{ fontSize: 12, color: "var(--muted)" }}>{w.name}</div> : null}
                </div>
                <span style={{ fontSize: 12, fontWeight: 800, color: "var(--warn)" }}>{w.agentMonitoring?.label || "Agent Not Connected"}</span>
                <button
                  type="button"
                  onClick={() => router.push(`/websites/${w.id}`)}
                  style={{ padding: "8px 12px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--surface)", font: "700 12px inherit", cursor: "pointer" }}
                >
                  Open
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const r = await api<{ connected?: boolean; checks?: Record<string, { ok: boolean; detail: string }> }>("/api/v1/websites", { method: "PATCH", body: JSON.stringify({ id: w.id, testConnection: true }) });
                      if (r.connected) await reload();
                      else setError(r.checks?.agent?.detail || r.checks?.heartbeat?.detail || "Agent not connected yet. Save Site ID, token and ingest URL in WordPress, then Send handshake now.");
                    } catch (e) {
                      setError(e instanceof Error ? e.message : "Could not test connection");
                    }
                  }}
                  style={{ padding: "8px 12px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--surface)", font: "700 12px inherit", cursor: "pointer" }}
                >
                  Test
                </button>
                <button
                  onClick={async () => {
                    try {
                      if (await deleteWebsite(w.id, w.name)) await reload();
                    } catch (e) {
                      setError(e instanceof Error ? e.message : "Could not delete website");
                    }
                  }}
                  style={{ padding: "8px 12px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--crit)", font: "700 12px inherit", cursor: "pointer" }}
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function AttentionView() {
  const router = useRouter();
  const [sites, setSites] = useState<Site[]>([]);
  const [cats, setCats] = useState<{ glyph: string; label: string; count: number; k: string; href: string }[]>([]);
  const [critCount, setCritCount] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    Promise.all([
      api<{ data: Site[] }>("/api/v1/websites"),
      api<{ data: { attnCategories?: typeof cats; attnCritCount?: number } }>("/api/v1/dashboard"),
    ])
      .then(([w, d]) => {
        setSites(w.data.filter((s) => agentOk(s) && !["HEALTHY", "NOT_MONITORED", "PAUSED"].includes(s.status)));
        setCats(d.data.attnCategories || []);
        setCritCount(d.data.attnCritCount || 0);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
  }, []);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, animation: "fadeUp .4s ease" }}>
      <div data-tour="attention-top">
        <h1 style={{ margin: 0, fontSize: 29, fontWeight: 800, letterSpacing: "-.02em" }}>Requires Attention</h1>
        <p style={{ margin: "9px 0 0", color: "var(--muted)", fontSize: 16 }}>Grouped by problem type. Every item is clickable — red first. Empty categories stay hidden.</p>
      </div>
      {error && <div style={{ color: "var(--crit)", fontWeight: 700 }}>{error}</div>}
      {cats.length === 0 && sites.length === 0 && <EmptyState title="You're all caught up" body="No open problems on connected websites." />}
      {cats.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))", gap: 10 }}>
          {cats.map((c) => (
            <button key={c.label} onClick={() => router.push(c.href)} style={{ display: "flex", alignItems: "center", gap: 12, padding: 15, border: "1px solid var(--border)", borderLeft: `4px solid ${kColor(c.k)}`, borderRadius: 12, background: kSoft(c.k), cursor: "pointer", textAlign: "left", color: "var(--text)" }}>
              <span style={{ fontSize: 20 }}>{c.glyph}</span>
              <span style={{ flex: 1, fontSize: 14, fontWeight: 700 }}>{c.label}</span>
              <span style={{ fontSize: 22, fontWeight: 800, color: kColor(c.k) }}>{c.count}</span>
            </button>
          ))}
        </div>
      )}
      {(sites.length > 0 || cats.length > 0) && (
        <h3 style={{ margin: "6px 0 0", fontSize: 18, fontWeight: 800 }}>Affected websites {critCount ? <span style={{ fontSize: 13, fontWeight: 800, color: "var(--crit)" }}>· {critCount} critical signals</span> : null}</h3>
      )}
          <div data-tour="attention-list" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {sites.length === 0 && cats.length > 0 && <div style={{ color: "var(--muted)" }}>Category counts above come from incidents and expiries. No connected website currently has an open site-level issue.</div>}
            {sites.map((a) => (
              <div key={a.id} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderLeft: `5px solid ${kColor(a.k)}`, borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: "18px 20px", display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
                <div style={{ width: 44, height: 44, flexShrink: 0, borderRadius: 12, background: kSoft(a.k), color: kColor(a.k), display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 18 }}>{a.initial}</div>
                <div style={{ flex: 1, minWidth: 180 }}>
                  <div style={{ fontSize: 17, fontWeight: 800 }}>{a.host || a.name}</div>
                  <div style={{ fontSize: 13, color: "var(--muted)" }}>{a.host && a.name !== a.host ? a.name : a.client}</div>
                  <div style={{ fontSize: 15, color: "var(--muted)" }}>{a.message}</div>
                </div>
                <span style={{ fontSize: 13, fontWeight: 800, color: kColor(a.k), background: kSoft(a.k), padding: "6px 13px", borderRadius: 20 }}>{a.statusLabel}</span>
                <WpAdminButton websiteId={a.id} connected={agentOk(a)} compact />
                <button onClick={() => router.push(a.hasProblem ? `/problems/${a.id}` : `/websites/${a.id}`)} style={{ padding: "10px 16px", borderRadius: 11, border: "none", background: kColor(a.k), color: "#fff", font: "700 14px inherit", cursor: "pointer" }}>{a.hasProblem ? "View Problem" : "View Website"}</button>
              </div>
            ))}
          </div>
    </div>
  );
}
