"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { kColor, kSoft, inputStyle, labelStyle } from "@/lib/ui";
import { Gauge } from "@/components/ui/Bits";
import { WpAdminButton } from "@/components/ui/WpAdminButton";

export function WebsiteDetailView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [tech, setTech] = useState(false);
  useEffect(() => {
    api<{ data: Record<string, unknown> }>(`/api/v1/websites/detail?id=${id}`).then((r) => setData(r.data));
  }, [id]);
  if (!data) return <div style={{ color: "var(--muted)" }}>Loading website…</div>;
  const k = String(data.k || "ok");
  const cats = (data.categories || []) as { name: string; statusLabel: string; human: string; glyph: string; st: string }[];
  const breakdown = (data.breakdown || []) as { label: string; score: number; weight: number | string }[];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, animation: "fadeUp .4s ease" }}>
      <button onClick={() => router.push("/websites")} style={{ alignSelf: "flex-start", background: "transparent", border: "none", color: "var(--muted)", font: "700 14px inherit", cursor: "pointer", padding: 0 }}>← Back</button>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 20, alignItems: "stretch" }}>
        <div style={{ flex: "2 1 460px", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 24 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div style={{ width: 48, height: 48, borderRadius: 13, background: "var(--accent-soft)", color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 20 }}>{String(data.initial)}</div>
            <div>
              <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>{String(data.host || data.name)}</h1>
              <div style={{ fontSize: 14, color: "var(--muted)" }}>{String(data.name)}{data.client && data.client !== data.name ? ` · ${String(data.client)}` : ""} · Checked {String(data.lastChecked)}</div>
            </div>
            <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 800, color: kColor(k), background: kSoft(k), padding: "8px 14px", borderRadius: 20 }}>
              <span style={{ width: 9, height: 9, borderRadius: "50%", background: kColor(k) }} />{String(data.statusLabel)}
            </span>
          </div>
          <p style={{ margin: "16px 0 0", fontSize: 17, fontWeight: 600, color: kColor(k) }}>{String(data.message)}</p>
          {Boolean(data.layers) && (
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12, fontSize: 13, fontWeight: 700 }}>
              <span>External {(data.layers as { external?: { label: string } }).external?.label}</span>
              <span style={{ color: (data.layers as { agent?: { k?: string } }).agent?.k === "ok" ? "var(--ok)" : "var(--warn)" }}>
                Agent {(data.layers as { agent?: { label: string } }).agent?.label || "Not Connected"}
              </span>
            </div>
          )}
          {Boolean(data.hasProblem) && (
            <button onClick={() => router.push(`/problems/${id}`)} style={{ marginTop: 16, padding: "12px 18px", borderRadius: 12, border: "none", background: kColor(k), color: "#fff", font: "700 15px inherit", cursor: "pointer" }}>See what&apos;s wrong & how to fix it →</button>
          )}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }} data-tour="det-wp">
            {data.url ? (
              <a href={String(data.url)} target="_blank" rel="noreferrer" style={{ padding: "10px 14px", borderRadius: 11, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", font: "700 13px inherit", textDecoration: "none" }}>
                Open site
              </a>
            ) : null}
            <WpAdminButton websiteId={String(id)} connected={Boolean((data as { agentConnected?: boolean }).agentConnected) || (data.layers as { agent?: { state?: string } } | undefined)?.agent?.state !== "not_configured"} />
          </div>
          <button
            onClick={async () => {
              if (!window.confirm(`Delete ${String(data.name)}? This cannot be undone.`)) return;
              try {
                await api(`/api/v1/websites?id=${encodeURIComponent(String(id))}`, { method: "DELETE" });
                router.push("/websites");
              } catch (e) {
                window.alert(e instanceof Error ? e.message : "Could not delete website");
              }
            }}
            style={{ marginTop: 12, padding: "10px 14px", borderRadius: 11, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--crit)", font: "700 13px inherit", cursor: "pointer" }}
          >
            Delete website
          </button>
        </div>
        <div data-tour="det-score" style={{ flex: "1 1 260px", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 20, textAlign: "center" }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: "var(--muted)", textTransform: "uppercase" }}>Health Score</div>
          <Gauge value={Number(data.score || 0)} color={kColor(k)} size={200} />
          <div style={{ display: "inline-block", marginTop: 6, fontSize: 13, fontWeight: 800, color: kColor(k), background: kSoft(k), padding: "5px 14px", borderRadius: 20 }}>{String(data.scoreBand)}</div>
        </div>
      </div>
      {Boolean((data as { expiry?: { domain: Record<string, unknown>; hosting: Record<string, unknown>; ssl?: Record<string, unknown> } }).expiry) && (
        <div data-tour="det-expiry" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 14 }}>
          {(() => {
            const expiry = (data as { expiry: { domain: Record<string, string | number | boolean | null>; hosting: Record<string, string | number | boolean | null>; ssl?: Record<string, string | number | boolean | null> } }).expiry;
            const d = expiry.domain;
            const h = expiry.hosting;
            const s = expiry.ssl;
            const card = (kind: string, title: string, expiresAt: string | null | undefined, daysLabel: string, extra: string[]) => (
              <div key={kind} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderTop: `4px solid ${kind === "Domain" ? "var(--info)" : kind === "Hosting" ? "var(--accent)" : "var(--ok)"}`, borderRadius: 14, boxShadow: "var(--shadow)", padding: 18 }}>
                <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".06em", color: "var(--muted)" }}>{kind}</div>
                <div style={{ fontWeight: 800, fontSize: 18, marginTop: 4 }}>{title}</div>
                <div style={{ marginTop: 10 }}>Expires: <strong>{expiresAt || "Unknown"}</strong></div>
                <div style={{ fontWeight: 800, marginTop: 4 }}>{daysLabel}</div>
                {extra.map((line) => (
                  <div key={line} style={{ fontSize: 13, color: "var(--muted)", marginTop: 6 }}>{line}</div>
                ))}
              </div>
            );
            return (
              <>
                {card("Domain", String(d.name), d.expiresAt ? String(d.expiresAt) : null, String(d.daysLabel), [`Registrar: ${String(d.registrar)}`, `Source: ${String(d.source)}`])}
                {card("Hosting", `${String(h.provider)}${h.plan ? ` · ${String(h.plan)}` : ""}`, h.expiresAt ? String(h.expiresAt) : null, String(h.daysLabel), [`Source: ${String(h.source)}`])}
                {s ? card("SSL", String(s.name || "Certificate"), s.expiresAt ? String(s.expiresAt) : null, String(s.daysLabel), [`Source: ${String(s.source || "TLS check")}`]) : null}
              </>
            );
          })()}
        </div>
      )}
      <div data-tour="det-breakdown" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22 }}>
        <h3 style={{ margin: "0 0 4px", fontSize: 18, fontWeight: 800 }}>What makes up this score</h3>
        <p style={{ margin: "0 0 16px", fontSize: 14, color: "var(--muted)" }}>Each area is weighted. Big problems pull the whole score down.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: "14px 26px" }}>
          {breakdown.map((b) => (
            <div key={b.label}>
              <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ fontWeight: 700 }}>{b.label} <span style={{ color: "var(--muted)", fontWeight: 500, fontSize: 12 }}>·{b.weight}</span></span><span style={{ fontWeight: 800 }}>{b.score}</span></div>
              <div style={{ height: 7, borderRadius: 6, background: "var(--surface-2)", overflow: "hidden" }}><div style={{ height: "100%", width: `${Number(b.score)}%`, background: "var(--accent)", borderRadius: 6 }} /></div>
            </div>
          ))}
        </div>
      </div>
      <h3 style={{ margin: "6px 0 0", fontSize: 18, fontWeight: 800 }}>Health categories</h3>
      <div data-tour="det-cats" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: 14 }}>
        {cats.map((c) => {
          const ck = c.st === "ok" ? "ok" : c.st === "crit" ? "crit" : c.st === "gray" ? "gray" : "warn";
          return (
            <div key={c.name} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, boxShadow: "var(--shadow)", padding: 16 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                <span style={{ width: 34, height: 34, borderRadius: 10, background: kSoft(ck), color: kColor(ck), display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800 }}>{c.glyph}</span>
                <div style={{ fontWeight: 800 }}>{c.name}</div>
                <span style={{ marginLeft: "auto", width: 11, height: 11, borderRadius: "50%", background: kColor(ck) }} />
              </div>
              <div style={{ fontSize: 13, fontWeight: 800, color: kColor(ck) }}>{c.statusLabel}</div>
              <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 3 }}>{c.human}</div>
              {(c as { source?: string; lastChecked?: string }).source && (
                <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4 }}>
                  Source: {(c as { source?: string }).source}
                  {(c as { lastChecked?: string }).lastChecked ? ` · Last checked ${(c as { lastChecked?: string }).lastChecked}` : ""}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 20 }}>
        <h3 style={{ margin: "0 0 6px", fontSize: 16, fontWeight: 800 }}>Hosting expiration</h3>
        <p style={{ margin: "0 0 14px", fontSize: 13, color: "var(--muted)" }}>
          {data.hostingLocked
            ? "This hosting date came from the Hostinger API and cannot be overwritten by a manual date. Last known API expiration is kept if Hostinger is unreachable."
            : "Enter a date from your hosting invoice only when the provider is not Hostinger. Manually entered dates are not independently verified."}
        </p>
        <HostingForm websiteId={String(id)} locked={Boolean(data.hostingLocked)} services={((data.hostingServices as { id?: string; name: string }[]) || [])} />
        <MaintenanceForm websiteId={String(id)} />
      </div>
      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 20 }}>
        <button onClick={() => setTech((t) => !t)} style={{ display: "flex", width: "100%", background: "transparent", border: "none", color: "var(--text)", font: "800 16px inherit", cursor: "pointer" }}><span style={{ color: "var(--muted)", fontSize: 13, marginRight: 10 }}>{tech ? "▼" : "▶"}</span> Technical details <span style={{ marginLeft: "auto", fontSize: 12, fontWeight: 700, color: "var(--muted)" }}>for developers</span></button>
        {tech && <div style={{ marginTop: 14, background: "var(--surface-2)", borderRadius: 12, padding: 16, fontFamily: "'Space Mono',monospace", fontSize: 13, color: "var(--muted)", whiteSpace: "pre-wrap" }}>{String(data.tech)}</div>}
      </div>
    </div>
  );
}

function HostingForm({ websiteId, locked, services }: { websiteId: string; locked: boolean; services: { id?: string; name: string }[] }) {
  const [provider, setProvider] = useState("");
  const [plan, setPlan] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [autoRenew, setAutoRenew] = useState(false);
  const [serviceId, setServiceId] = useState("");
  const [msg, setMsg] = useState("");
  return (
    <div>
      {msg && <div style={{ marginBottom: 10, fontSize: 13, fontWeight: 700, color: "var(--ok)" }}>{msg}</div>}
      {services.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <label style={labelStyle}>Map Hostinger hosting subscription</label>
          <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} style={inputStyle}>
            <option value="">Select a Hostinger subscription…</option>
            {services.map((s) => (
              <option key={s.id || s.name} value={s.id || s.name}>{s.name}</option>
            ))}
          </select>
          <button
            onClick={async () => {
              if (!serviceId) return;
              await api("/api/v1/renewals", { method: "POST", body: JSON.stringify({ websiteId, subscriptionId: serviceId }) });
              setMsg("Website mapped to the selected Hostinger hosting subscription.");
            }}
            style={{ marginTop: 8, padding: "10px 16px", borderRadius: 11, border: "none", background: "var(--accent)", color: "#fff", font: "700 14px inherit", cursor: "pointer" }}
          >
            Save Hostinger mapping
          </button>
        </div>
      )}
      {locked ? (
        <p style={{ fontSize: 13, color: "var(--muted)" }}>Manual hosting dates are disabled while a verified Hostinger API expiration exists.</p>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 12 }}>
            <div>
              <label style={labelStyle}>Provider</label>
              <input value={provider} onChange={(e) => setProvider(e.target.value)} placeholder="Namecheap / other" style={inputStyle} />
            </div>
            <div>
              <label style={labelStyle}>Plan</label>
              <input value={plan} onChange={(e) => setPlan(e.target.value)} placeholder="Business" style={inputStyle} />
            </div>
            <div>
              <label style={labelStyle}>Expires</label>
              <input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} style={inputStyle} />
            </div>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, margin: "12px 0", fontSize: 13, color: "var(--muted)" }}>
            <input type="checkbox" checked={autoRenew} onChange={(e) => setAutoRenew(e.target.checked)} /> Auto-renew (as stated by the client — not verified)
          </label>
          <button
            onClick={async () => {
              await api("/api/v1/renewals", { method: "PATCH", body: JSON.stringify({ websiteId, provider, plan, expiresAt, autoRenew }) });
              setMsg("Hosting date saved as manual data.");
            }}
            style={{ padding: "10px 16px", borderRadius: 11, border: "none", background: "var(--accent)", color: "#fff", font: "700 14px inherit", cursor: "pointer" }}
          >
            Save hosting date
          </button>
        </>
      )}
    </div>
  );
}

function MaintenanceForm({ websiteId }: { websiteId: string }) {
  const [until, setUntil] = useState("");
  const [msg, setMsg] = useState("");
  return (
    <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid var(--border)" }}>
      <h3 style={{ margin: "0 0 6px", fontSize: 16, fontWeight: 800 }}>Maintenance mode</h3>
      <p style={{ margin: "0 0 10px", fontSize: 13, color: "var(--muted)" }}>Expected file and plugin updates will not raise critical file-integrity alerts until this time.</p>
      {msg && <div style={{ marginBottom: 8, fontSize: 13, fontWeight: 700, color: "var(--ok)" }}>{msg}</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <input type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} style={inputStyle} />
        <button
          onClick={async () => {
            await api("/api/v1/websites", { method: "PATCH", body: JSON.stringify({ id: websiteId, maintenanceUntil: until ? new Date(until).toISOString() : null }) });
            setMsg(until ? "Maintenance window saved." : "Maintenance cleared.");
          }}
          style={{ padding: "10px 16px", borderRadius: 11, border: "none", background: "var(--accent)", color: "#fff", font: "700 14px inherit", cursor: "pointer" }}
        >
          Save window
        </button>
        <button
          onClick={async () => {
            await api("/api/v1/websites", { method: "PATCH", body: JSON.stringify({ id: websiteId, maintenanceUntil: null }) });
            setUntil("");
            setMsg("Maintenance cleared. File changes will alert again.");
          }}
          style={{ padding: "10px 16px", borderRadius: 11, border: "1px solid var(--border)", background: "var(--surface)", font: "700 14px inherit", cursor: "pointer" }}
        >
          End maintenance
        </button>
      </div>
    </div>
  );
}

export function ProblemView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [inc, setInc] = useState<Record<string, unknown> | null>(null);
  const [tech, setTech] = useState(false);
  const [error, setError] = useState("");
  const [empty, setEmpty] = useState(false);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const incRes = await api<{ data: Record<string, unknown>[] }>("/api/v1/incidents?filter=All");
        const match = incRes.data.find((i) => i.websiteId === id || i.id === id || i.problemId === id);
        if (cancelled) return;
        if (match) {
          setInc(match);
          return;
        }
        const siteRes = await api<{ data: { name?: string; message?: string; client?: string; hasProblem?: boolean; host?: string; url?: string; agentConnected?: boolean } }>(`/api/v1/websites/detail?id=${id}`).catch(() => null);
        if (cancelled) return;
        if (siteRes?.data) {
          setInc({
            id,
            websiteId: id,
            site: siteRes.data.name,
            host: siteRes.data.host,
            url: siteRes.data.url,
            agentConnected: siteRes.data.agentConnected,
            title: siteRes.data.message || "This website needs review",
            meaning: "There is no open incident record. Open the website page for status, or delete the site if plugin setup was not finished.",
            action: "Open the website detail page. If the WordPress agent is not connected, finish plugin setup or delete this site.",
            who: "You",
            detected: "—",
            severity: "WARNING",
            status: "DETECTED",
            publicId: siteRes.data.client || "",
            synthetic: true,
          });
          return;
        }
        setEmpty(true);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load this problem.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);
  if (error) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <button onClick={() => router.push("/attention")} style={{ alignSelf: "flex-start", background: "transparent", border: "none", color: "var(--muted)", font: "700 14px inherit", cursor: "pointer" }}>← Back</button>
        <div style={{ color: "var(--crit)", fontWeight: 700 }}>{error}</div>
      </div>
    );
  }
  if (empty) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <button onClick={() => router.push("/attention")} style={{ alignSelf: "flex-start", background: "transparent", border: "none", color: "var(--muted)", font: "700 14px inherit", cursor: "pointer" }}>← Back</button>
        <div style={{ fontWeight: 800 }}>No problem found</div>
        <p style={{ color: "var(--muted)" }}>This link has no matching incident. The website may have been added without the plugin, or the issue was already cleared.</p>
        <button onClick={() => router.push("/websites")} style={{ alignSelf: "flex-start", padding: "10px 14px", borderRadius: 10, border: "none", background: "var(--accent)", color: "#fff", font: "700 13px inherit", cursor: "pointer" }}>Go to Websites</button>
      </div>
    );
  }
  if (!inc) return <div style={{ color: "var(--muted)" }}>Loading problem…</div>;
  const k = String(inc.severity) === "CRITICAL" ? "crit" : String(inc.severity) === "IMPORTANT" ? "imp" : "warn";
  const stages = ["Detected", "Investigating", "Acknowledged", "Resolved", "Closed"];
  const active = String(inc.status) === "ACKNOWLEDGED" ? 2 : String(inc.status) === "RESOLVED" ? 3 : 1;
  const synthetic = Boolean(inc.synthetic);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, animation: "fadeUp .4s ease" }}>
      <button onClick={() => router.back()} style={{ alignSelf: "flex-start", background: "transparent", border: "none", color: "var(--muted)", font: "700 14px inherit", cursor: "pointer" }}>← Back</button>
      <div style={{ background: kSoft(k), border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24 }}>
        <div style={{ display: "flex", gap: 10, marginBottom: 8, flexWrap: "wrap" }}>
          <span style={{ fontSize: 12, fontWeight: 800, color: kColor(k), background: "var(--surface)", padding: "4px 11px", borderRadius: 20 }}>{String(inc.severity)}</span>
          <span style={{ fontFamily: "'Space Mono',monospace", fontSize: 12, fontWeight: 700, color: kColor(k), background: "var(--surface)", border: "1px solid var(--border)", padding: "3px 10px", borderRadius: 8 }}>{String(inc.code || inc.category || "UNKNOWN")}</span>
          <span style={{ fontSize: 13, color: "var(--muted)" }}>{String(inc.host || inc.site)}{inc.host && inc.site && inc.host !== inc.site ? ` · ${String(inc.site)}` : ""} · {String(inc.publicId)}</span>
        </div>
        <h1 data-tour="problem-top" style={{ margin: 0, fontSize: 27, fontWeight: 800, color: kColor(k) }}>{String(inc.title)}</h1>
      </div>
      <div data-tour="problem-why" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderLeft: `5px solid ${kColor(k)}`, borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 20 }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 6 }}>Why is this happening?</div>
        <div style={{ fontSize: 16 }}>{String(inc.cause || inc.meaning || "A monitoring check found a problem that needs review.")}</div>
        <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 10 }}>Detected signal: <span style={{ fontFamily: "'Space Mono',monospace", fontWeight: 700, color: "var(--text)" }}>{String(inc.code || inc.category || "UNKNOWN")}</span> · full logs under Technical details below.</div>
      </div>
      <div data-tour="problem-meaning" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 14 }}>
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, boxShadow: "var(--shadow)", padding: 18 }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: "var(--muted)", textTransform: "uppercase", marginBottom: 6 }}>What does this mean?</div>
          <div>{String(inc.meaning || "A monitoring check found a problem that needs review.")}</div>
        </div>
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, boxShadow: "var(--shadow)", padding: 18 }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: "var(--muted)", textTransform: "uppercase", marginBottom: 6 }}>When did it start?</div>
          <div style={{ fontWeight: 700 }}>{String(inc.detected)}</div>
        </div>
      </div>
      <div data-tour="problem-action" style={{ background: "var(--ok-soft)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 20 }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: "var(--ok)", textTransform: "uppercase", marginBottom: 6 }}>What should you do?</div>
        <div style={{ fontSize: 16 }}>{String(inc.action || "Review the evidence and assign the right person. The platform does not silently auto-repair production sites.")}</div>
        <div style={{ fontSize: 14, color: "var(--muted)", marginTop: 10 }}>Best handled by: <span style={{ fontWeight: 700, color: "var(--text)" }}>{String(inc.who || "Developer / hosting provider")}</span></div>
      </div>
      <div data-tour="problem-status" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 20 }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: "var(--muted)", textTransform: "uppercase", marginBottom: 14 }}>Incident status</div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {stages.map((label, i) => (
            <div key={label} style={{ flex: 1, minWidth: 110, textAlign: "center", padding: "12px 8px", borderRadius: 11, background: i <= active ? "var(--accent-soft)" : "var(--surface-2)", color: i <= active ? "var(--accent)" : "var(--muted)", border: "1px solid var(--border)" }}>
              <div style={{ fontWeight: 800 }}>{label}</div>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
          {!synthetic && (
            <>
              <button onClick={async () => { await api("/api/v1/incidents", { method: "POST", body: JSON.stringify({ id: inc.id, action: "ack" }) }); location.reload(); }} style={{ padding: "11px 18px", borderRadius: 11, border: "1px solid var(--border)", background: "var(--surface)", font: "700 14px inherit", cursor: "pointer" }}>Acknowledge</button>
              <button onClick={async () => { await api("/api/v1/incidents", { method: "POST", body: JSON.stringify({ id: inc.id, action: "resolve" }) }); router.push("/notifications"); }} style={{ padding: "11px 18px", borderRadius: 11, border: "none", background: "var(--ok)", color: "#fff", font: "700 14px inherit", cursor: "pointer" }}>Mark as resolved</button>
            </>
          )}
          <button onClick={() => router.push(`/websites/${String(inc.websiteId || id)}`)} style={{ padding: "11px 18px", borderRadius: 11, border: "1px solid var(--border)", background: "var(--surface)", font: "700 14px inherit", cursor: "pointer" }}>Open website</button>
          <WpAdminButton websiteId={String(inc.websiteId || id)} connected={Boolean(inc.agentConnected)} compact />
        </div>
      </div>
      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 20 }}>
        <button onClick={() => setTech((t) => !t)} style={{ display: "flex", width: "100%", background: "transparent", border: "none", font: "800 16px inherit", cursor: "pointer" }}>{tech ? "▼" : "▶"} Technical details</button>
        {tech && <div style={{ marginTop: 14, background: "var(--surface-2)", borderRadius: 12, padding: 16, fontFamily: "'Space Mono',monospace", fontSize: 13, whiteSpace: "pre-wrap" }}>{JSON.stringify(inc.evidence || inc.tech, null, 2)}</div>}
      </div>
    </div>
  );
}
