"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/client";
import { chip, kColor, kSoft } from "@/lib/ui";
import { EmptyState } from "@/components/ui/Bits";

type Site = {
  id: string;
  name: string;
  url?: string;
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
  hasProblem: boolean;
  agentMonitoring?: { label: string; k: string };
  agentConnected?: boolean;
};

function agentOk(w: Site) {
  return w.agentConnected === true || w.agentMonitoring?.k === "ok";
}

async function deleteWebsite(id: string, name: string) {
  if (!window.confirm(`Delete ${name}? This cannot be undone.`)) return false;
  await api(`/api/v1/websites?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  return true;
}

export function WebsitesView() {
  const router = useRouter();
  const params = useSearchParams();
  const [sites, setSites] = useState<Site[]>([]);
  const [filter, setFilter] = useState(params.get("filter") || "all");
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
    return connected.filter((e) => {
      if (filter === "healthy" && e.status !== "HEALTHY") return false;
      if (filter === "attention" && !(e.status === "ATTENTION" || e.status === "IMPORTANT")) return false;
      if (filter === "critical" && e.status !== "CRITICAL") return false;
      if (filter === "offline" && e.status !== "CRITICAL") return false;
      return true;
    });
  }, [connected, filter]);

  if (error) return <div style={{ color: "var(--crit)", fontWeight: 700 }}>{error}</div>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, animation: "fadeUp .4s ease" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1 data-tour="websites-top" style={{ margin: 0, fontSize: 28, fontWeight: 800, letterSpacing: "-.02em" }}>Websites</h1>
          <p style={{ margin: "6px 0 0", color: "var(--muted)", fontSize: 15 }}>{filtered.length} connected website{filtered.length === 1 ? "" : "s"}</p>
        </div>
        <button onClick={() => router.push("/websites/new")} style={{ display: "flex", alignItems: "center", gap: 8, padding: "11px 16px", borderRadius: 12, border: "none", background: "var(--accent)", color: "#fff", font: "700 14px inherit", cursor: "pointer" }}>+ Add Website</button>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {[["all", "All"], ["healthy", "Healthy"], ["attention", "Needs Attention"], ["critical", "Critical"], ["offline", "Offline"]].map(([k, label]) => (
          <button key={k} onClick={() => setFilter(k)} style={chip(filter === k)}>{label}</button>
        ))}
      </div>
      {filtered.length === 0 ? (
        <EmptyState title="No connected websites" body="A site appears here only after the WordPress agent handshake succeeds. Finish plugin setup, or delete an incomplete add below." />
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
                    <div style={{ fontWeight: 800, fontSize: 16, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{w.name}</div>
                    <div style={{ fontSize: 12, color: "var(--muted)" }}>{w.client}</div>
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
                  <div><span style={{ color: "var(--muted)" }}>Security</span> <span style={{ fontWeight: 700 }}>{w.k === "crit" ? "Problem" : "Checked"}</span></div>
                  <div><span style={{ color: "var(--muted)" }}>Checked</span> <span style={{ fontWeight: 700 }}>{w.lastChecked}</span></div>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    onClick={() => router.push(prob ? `/problems/${w.id}` : `/websites/${w.id}`)}
                    style={{ flex: 1, marginTop: 2, padding: 11, borderRadius: 11, border: crit ? "none" : "1px solid var(--border)", background: crit ? "var(--crit)" : "var(--surface)", color: crit ? "#fff" : "var(--text)", font: "700 14px inherit", cursor: "pointer" }}
                  >
                    {prob ? "View Problem" : "View Website"}
                  </button>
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
          <p style={{ margin: "0 0 12px", color: "var(--muted)", fontSize: 14 }}>These were added but the WordPress agent has not connected. They are not in the website list until handshake succeeds.</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {incomplete.map((w) => (
              <div key={w.id} style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", background: "var(--surface)", borderRadius: 10, padding: "10px 12px" }}>
                <div style={{ flex: 1, minWidth: 160, fontWeight: 700 }}>{w.name}</div>
                <span style={{ fontSize: 12, fontWeight: 800, color: "var(--warn)" }}>Agent Not Connected</span>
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
  const [error, setError] = useState("");
  useEffect(() => {
    api<{ data: Site[] }>("/api/v1/websites")
      .then((r) => setSites(r.data.filter((s) => agentOk(s) && !["HEALTHY", "NOT_MONITORED", "PAUSED"].includes(s.status))))
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
  }, []);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, animation: "fadeUp .4s ease" }}>
      <div>
        <h1 data-tour="attention-top" style={{ margin: 0, fontSize: 29, fontWeight: 800, letterSpacing: "-.02em" }}>{sites.length} things need your attention</h1>
        <p style={{ margin: "9px 0 0", color: "var(--muted)", fontSize: 16 }}>Only connected websites with an open issue. Fix the red items first.</p>
      </div>
      {error && <div style={{ color: "var(--crit)", fontWeight: 700 }}>{error}</div>}
      {sites.length === 0 && <EmptyState title="You're all caught up" body="No open problems on connected websites." />}
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {sites.map((a) => (
          <div key={a.id} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderLeft: `5px solid ${kColor(a.k)}`, borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: "18px 20px", display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
            <div style={{ width: 44, height: 44, flexShrink: 0, borderRadius: 12, background: kSoft(a.k), color: kColor(a.k), display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 18 }}>{a.initial}</div>
            <div style={{ flex: 1, minWidth: 180 }}>
              <div style={{ fontSize: 17, fontWeight: 800 }}>{a.name}</div>
              <div style={{ fontSize: 15, color: "var(--muted)" }}>{a.message}</div>
            </div>
            <span style={{ fontSize: 13, fontWeight: 800, color: kColor(a.k), background: kSoft(a.k), padding: "6px 13px", borderRadius: 20 }}>{a.statusLabel}</span>
            <button onClick={() => router.push(a.hasProblem ? `/problems/${a.id}` : `/websites/${a.id}`)} style={{ padding: "10px 16px", borderRadius: 11, border: "none", background: kColor(a.k), color: "#fff", font: "700 14px inherit", cursor: "pointer" }}>{a.hasProblem ? "View Problem" : "View Website"}</button>
          </div>
        ))}
      </div>
    </div>
  );
}
