"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { inputStyle, kColor, kSoft, labelStyle, tabStyle } from "@/lib/ui";
import { PageHead } from "@/components/ui/Bits";
import { useShell } from "@/components/layout/shell-context";

function EmailConfigNotice() {
  const [state, setState] = useState<{ configured?: boolean; verified?: boolean } | null>(null);
  useEffect(() => {
    api<{ data?: { emailConfigured?: boolean; emailVerified?: boolean } }>("/api/v1/bootstrap")
      .then((r) => setState({ configured: Boolean(r.data?.emailConfigured), verified: Boolean(r.data?.emailVerified) }))
      .catch(() => setState(null));
  }, []);
  if (!state) return null;
  if (state.verified) return <div style={{ background: "var(--ok-soft)", color: "var(--ok)", padding: 12, borderRadius: 10, fontWeight: 700 }}>Email delivery is verified.</div>;
  if (state.configured) return <div style={{ background: "var(--warn-soft)", color: "var(--warn)", padding: 12, borderRadius: 10, fontWeight: 700 }}>SMTP connected. Send a test email from Integrations to mark delivery as verified.</div>;
  return <div style={{ background: "var(--warn-soft)", color: "var(--warn)", padding: 12, borderRadius: 10, fontWeight: 700 }}>Email notifications are not configured.</div>;
}

const STEPS = [
  ["Add website", "Enter the basics so we know which site to watch."],
  ["Enter website details", "Tell us the URL, a friendly name, and which client it belongs to."],
  ["Install monitoring plugin", "Add our lightweight plugin to report from inside WordPress."],
  ["Connect website", "We link the site securely using a private token — no passwords stored."],
  ["Verify connection", "We confirm we can reach the site from both inside and outside."],
  ["Run initial scan", "A first full health check across all categories."],
  ["Create baseline", "We record what \"normal\" looks like so we can spot changes."],
  ["Monitoring active", "All set — monitoring is now running around the clock."],
];

export function ConnectView() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [client, setClient] = useState("");
  const [token, setToken] = useState("");
  const [siteId, setSiteId] = useState("");
  const [publicId, setPublicId] = useState("");
  const [ingest, setIngest] = useState("");
  const [verify, setVerify] = useState<Record<string, { ok: boolean; detail: string }> | null>(null);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [error, setError] = useState("");

  async function copy(v: string) {
    await navigator.clipboard.writeText(v);
  }

  async function next() {
    setError("");
    try {
      if (step === 2) {
        const r = await api<{ data: { website: { id: string }; token: string; sitePublicId?: string; ingestUrl?: string } }>("/api/v1/websites", {
          method: "POST",
          body: JSON.stringify({ url, name, clientName: client }),
        });
        setSiteId(r.data.website.id);
        setToken(r.data.token);
        setPublicId(r.data.sitePublicId || "");
        setIngest(r.data.ingestUrl || `${window.location.origin}/api/v1/agent/ingest`);
      }
      if (step === 5 && siteId) {
        const r = await api<{ connected?: boolean; checks?: Record<string, { ok: boolean; detail: string }> }>("/api/v1/websites", { method: "PATCH", body: JSON.stringify({ id: siteId, verify: true }) });
        setVerify(r.checks || null);
        setConnected(Boolean(r.connected));
        if (!r.connected) {
          setError("WordPress agent is not connected yet. External monitoring can still run. Install the plugin, save Site ID / token / ingest URL, then Test Connection.");
          setStep(5);
          return;
        }
      }
      if (step === 6 && siteId) {
        try {
          const r = await api<{ ok?: boolean; status?: string; message?: string }>("/api/v1/websites", { method: "PATCH", body: JSON.stringify({ id: siteId, scan: true }) });
          if (r.status === "SCAN_FAILED") {
            setError(r.message || "Initial scan did not finish. You can continue — monitoring will retry automatically.");
          }
        } catch (e) {
          setError(e instanceof Error ? e.message : "Initial scan could not finish. You can continue — monitoring will retry automatically.");
        }
      }
      if (step === 8) {
        router.push("/dashboard");
        return;
      }
      setStep((s) => Math.min(8, s + 1));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not continue");
    }
  }

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 26, animation: "fadeUp .4s ease" }}>
      <div data-tour="connect-top" style={{ flex: "1 1 220px" }}>
        <h1 style={{ margin: "0 0 18px", fontSize: 26, fontWeight: 800, letterSpacing: "-.02em" }}>Add a Website</h1>
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {STEPS.map((d, i) => {
            const n = i + 1, done = n < step, cur = n === step;
            return (
              <div key={d[0]} style={{ display: "flex", alignItems: "center", gap: 12, padding: "9px 0" }}>
                <span style={{ width: 28, height: 28, flexShrink: 0, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 13, background: done ? "var(--ok)" : cur ? "var(--accent)" : "var(--surface)", color: done || cur ? "#fff" : "var(--muted)", border: `2px solid ${done ? "var(--ok)" : cur ? "var(--accent)" : "var(--border)"}` }}>{done ? "✓" : n}</span>
                <span style={{ fontSize: 14, fontWeight: cur ? 800 : 600, color: cur || done ? "var(--text)" : "var(--muted)" }}>{d[0]}</span>
              </div>
            );
          })}
        </div>
      </div>
      <div data-tour="connect-body" style={{ flex: "2 1 380px", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 26, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: "var(--accent)", textTransform: "uppercase", letterSpacing: ".05em" }}>Step {step} of 8</div>
        <h2 style={{ margin: "6px 0", fontSize: 22, fontWeight: 800 }}>{STEPS[step - 1][0]}</h2>
        <p style={{ margin: "0 0 20px", color: "var(--muted)", fontSize: 15 }}>{STEPS[step - 1][1]}</p>
        {error && <div style={{ color: "var(--crit)", fontWeight: 700, marginBottom: 12 }}>{error}</div>}
        {step === 2 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14, marginBottom: 22 }}>
            <div><label style={labelStyle}>Website URL</label><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://newclient.com" style={inputStyle} /></div>
            <div><label style={labelStyle}>Website name</label><input value={name} onChange={(e) => setName(e.target.value)} placeholder="New Client Site" style={inputStyle} /></div>
            <div><label style={labelStyle}>Client</label><input value={client} onChange={(e) => setClient(e.target.value)} placeholder="New Client Ltd" style={inputStyle} /></div>
          </div>
        )}
        {step === 3 && (
          <div style={{ color: "var(--muted)", marginBottom: 22 }}>
            <p>Download the Web Solution Monitoring Agent, then upload it in WordPress. The next step gives you the Site ID, token and ingest URL to paste into the plugin. No administrator passwords are stored here.</p>
            <a
              href="/api/v1/plugin"
              download="web-solution-agent.zip"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                margin: "4px 0 16px",
                padding: "12px 18px",
                borderRadius: 11,
                border: "none",
                background: "var(--accent)",
                color: "#fff",
                font: "700 14px inherit",
                textDecoration: "none",
                cursor: "pointer",
              }}
            >
              Download plugin (.zip)
            </a>
            <ol style={{ margin: "0 0 14px", paddingLeft: 18, fontSize: 14, lineHeight: 1.55 }}>
              <li>Download the zip above.</li>
              <li>In WordPress: Plugins → Add New → Upload Plugin → choose the zip → Install Now → Activate.</li>
              <li>Open Settings → Web Solution and wait for the next step to copy Site ID, token and ingest URL.</li>
            </ol>
            <p style={{ fontSize: 13 }}>External HTTP/SSL/DNS monitoring starts after the first scheduled check even without the plugin. Internal users, logins, file integrity and malware require the agent.</p>
          </div>
        )}
        {step === 4 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 22 }}>
            {[
              ["Site ID", publicId],
              ["API Token", token],
              ["Ingest URL", ingest],
            ].map(([label, value]) => (
              <div key={label} style={{ background: "var(--surface-2)", borderRadius: 12, padding: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--muted)", marginBottom: 6 }}>{label}</div>
                <div style={{ fontFamily: "'Space Mono',monospace", fontSize: 13, wordBreak: "break-all" }}>{value || "Generated when you enter website details."}</div>
                {value && <button type="button" onClick={() => copy(value)} style={{ marginTop: 8, background: "transparent", border: "none", color: "var(--accent)", font: "700 12px inherit", cursor: "pointer" }}>Copy</button>}
              </div>
            ))}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" onClick={async () => {
                const r = await api<{ token?: string }>("/api/v1/websites", { method: "PATCH", body: JSON.stringify({ id: siteId, regenerateToken: true }) });
                if (r.token) setToken(r.token);
              }} style={{ padding: "8px 12px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--surface)", font: "700 12px inherit", cursor: "pointer" }}>Regenerate Token</button>
              <button type="button" onClick={async () => { await api("/api/v1/websites", { method: "PATCH", body: JSON.stringify({ id: siteId, revokeToken: true }) }); setToken(""); }} style={{ padding: "8px 12px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--surface)", font: "700 12px inherit", cursor: "pointer" }}>Revoke Token</button>
              <button type="button" onClick={async () => {
                const r = await api<{ connected?: boolean; checks?: Record<string, { ok: boolean; detail: string }> }>("/api/v1/websites", { method: "PATCH", body: JSON.stringify({ id: siteId, testConnection: true }) });
                setVerify(r.checks || null);
                setConnected(Boolean(r.connected));
              }} style={{ padding: "8px 12px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--surface)", font: "700 12px inherit", cursor: "pointer" }}>Test Connection</button>
            </div>
          </div>
        )}
        {step === 5 && verify && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 18 }}>
            {Object.entries(verify).map(([k, v]) => (
              <div key={k} style={{ fontSize: 13 }}>
                <strong>{k === "external" ? "External Check" : k === "agent" ? "Agent Connection" : k === "auth" ? "Authentication" : k === "websiteMatch" ? "Website Match" : "Last Heartbeat"}:</strong> {v.ok ? "✓ Passed" : "✕ Failed"} — {v.detail}
              </div>
            ))}
            <div style={{ fontWeight: 800, color: connected ? "var(--ok)" : "var(--warn)" }}>Agent: {connected ? "Connected" : "Not connected"}</div>
            {step === 5 && !connected && (
              <button type="button" onClick={() => { setError(""); setStep(6); }} style={{ marginTop: 8, padding: "8px 12px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--surface)", font: "700 12px inherit", cursor: "pointer" }}>
                Continue without plugin (external monitoring only)
              </button>
            )}
          </div>
        )}
        {step === 8 && (
          <div style={{ textAlign: "center", padding: "20px 0 26px" }}>
            <div style={{ width: 70, height: 70, margin: "0 auto 14px", borderRadius: "50%", background: connected ? "var(--ok-soft)" : "var(--warn-soft)", color: connected ? "var(--ok)" : "var(--warn)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 34 }}>{connected ? "✓" : "!"}</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: connected ? "var(--ok)" : "var(--warn)" }}>{connected ? "WordPress agent connected" : "Website added — agent not connected"}</div>
            <div style={{ color: "var(--muted)", marginTop: 6 }}>{connected ? "Internal WordPress telemetry and external monitoring are both active." : "External HTTP/SSL/DNS monitoring can run. Install the plugin and save the credentials from step 4 to connect the agent. This site is not marked connected until a heartbeat arrives."}</div>
          </div>
        )}
        <div style={{ display: "flex", gap: 10, justifyContent: "space-between" }}>
          <button onClick={() => setStep((s) => Math.max(1, s - 1))} style={{ padding: "12px 20px", borderRadius: 11, border: "1px solid var(--border)", background: "var(--surface)", font: "700 14px inherit", cursor: "pointer", visibility: step === 1 ? "hidden" : "visible" }}>Back</button>
          <button onClick={next} style={{ padding: "12px 22px", borderRadius: 11, border: "none", background: step === 8 ? "var(--ok)" : "var(--accent)", color: "#fff", font: "700 14px inherit", cursor: "pointer" }}>{step === 8 ? "Go to Dashboard" : step === 7 ? "Finish" : "Continue"}</button>
        </div>
      </div>
    </div>
  );
}

export function EmailsView() {
  const emails = [
    { subject: "🔴 Your website needs immediate attention", color: "var(--crit)", soft: "var(--crit-soft)", intro: "We found a critical problem that needs your attention right away.", site: "Any monitored site", label: "Problem", problem: "Your website is currently unavailable.", action: "Check your hosting, or contact your developer.", button: "View the problem" },
    { subject: "⚠️ Your SSL certificate needs attention", color: "var(--warn)", soft: "var(--warn-soft)", intro: "Just a heads up about your website's secure connection.", site: "Any monitored site", label: "Problem", problem: "Your secure connection will expire soon.", action: "Renew your SSL certificate, or ask your host to.", button: "View website" },
    { subject: "🟢 Website problem resolved", color: "var(--ok)", soft: "var(--ok-soft)", intro: "Good news — a problem we alerted you about is now fixed.", site: "Any monitored site", label: "Resolved", problem: "Your website is back online and working normally.", action: "No action needed. We'll keep watching.", button: "View website" },
    { subject: "Daily Website Health Report", color: "var(--info)", soft: "var(--info-soft)", intro: "Here's how your websites are doing today.", site: "Portfolio", label: "Summary", problem: "A digest of healthy, attention and critical sites.", action: "Open your dashboard to see the details.", button: "View full dashboard" },
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, animation: "fadeUp .4s ease" }}>
      <PageHead tour="emails-top" title="Email Alerts" sub="Simple, human-friendly emails sent automatically. Alerts are de-duplicated — one email per incident, plus a recovery notice when it's fixed." />
      <EmailConfigNotice />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(340px,1fr))", gap: 18 }}>
        {emails.map((e) => (
          <div key={e.subject} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", overflow: "hidden" }}>
            <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)", background: "var(--surface-2)" }}>
              <div style={{ fontSize: 12, color: "var(--muted)", fontWeight: 700 }}>SUBJECT</div>
              <div style={{ fontSize: 14, fontWeight: 800 }}>{e.subject}</div>
            </div>
            <div style={{ padding: "20px 18px" }}>
              <div style={{ height: 6, borderRadius: 6, background: e.color, marginBottom: 16 }} />
              <div style={{ marginBottom: 14 }}>Hello,</div>
              <div style={{ marginBottom: 16 }}>{e.intro}</div>
              <div style={{ background: e.soft, borderRadius: 12, padding: 14, marginBottom: 16 }}>
                <div style={{ fontSize: 13, color: "var(--muted)" }}>Website</div>
                <div style={{ fontWeight: 800, marginBottom: 8 }}>{e.site}</div>
                <div style={{ fontSize: 13, color: "var(--muted)" }}>{e.label}</div>
                <div style={{ fontWeight: 700, color: e.color }}>{e.problem}</div>
              </div>
              <div style={{ fontSize: 14, color: "var(--muted)", marginBottom: 16 }}><span style={{ fontWeight: 700, color: "var(--text)" }}>What to do:</span> {e.action}</div>
              <div style={{ display: "inline-block", padding: "11px 18px", borderRadius: 11, background: e.color, color: "#fff", fontWeight: 700, fontSize: 14 }}>{e.button}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function IntegrationsView() {
  const [rows, setRows] = useState<{
    id: string;
    key: string;
    name: string;
    kind: string;
    status: string;
    statusLabel: string;
    detail: string;
    needsCredential?: boolean;
    needsResource?: boolean;
    oauth?: boolean;
    oauthMissing?: boolean;
    authMode?: "google" | "smtp" | null;
    resources?: { id: string; name: string }[];
    fields?: string[];
    selectedResource?: string | null;
  }[]>([]);
  const [toast, setToast] = useState("");
  const [googleOAuth, setGoogleOAuth] = useState(false);
  const [draft, setDraft] = useState<Record<string, Record<string, string>>>({});
  async function reload() {
    const r = await api<{ data: typeof rows; googleOAuth?: boolean }>("/api/v1/integrations");
    setRows(r.data);
    setGoogleOAuth(Boolean(r.googleOAuth));
  }
  useEffect(() => { reload(); }, []);
  const glyph: Record<string, string> = { "WordPress Agent": "❖", "Google Search Console": "🔎", "Google Analytics 4": "📊", "PageSpeed Insights": "⚡", Cloudflare: "🛡", "SMTP / SendGrid": "✉", "Hosting provider": "🖥" };
  function positive(status: string) {
    return status === "connected" || status === "healthy";
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, animation: "fadeUp .4s ease" }}>
      {toast && <div style={{ background: toast.startsWith("Could") || toast.includes("fail") ? "var(--crit-soft)" : "var(--ok-soft)", color: toast.startsWith("Could") || toast.includes("fail") ? "var(--crit)" : "var(--ok)", padding: 12, borderRadius: 10, fontWeight: 700 }}>{toast}</div>}
      <PageHead tour="integrations-top" title="Integrations" sub="Connect the services that feed monitoring data. Secrets are stored encrypted — never exposed here. Connected only after a real API or SMTP check succeeds." />
      <div data-tour="integrations-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(300px,1fr))", gap: 16 }}>
        {rows.map((g) => {
          const connected = positive(g.status);
          const err = g.status === "error" || g.status === "reauth_required";
          const d = draft[g.id] || {};
          return (
            <div key={g.id} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ width: 42, height: 42, borderRadius: 11, background: "var(--surface-2)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20 }}>{glyph[g.name] || "•"}</div>
                <div style={{ flex: 1 }}><div style={{ fontWeight: 800 }}>{g.name}</div><div style={{ fontSize: 12, color: "var(--muted)" }}>{g.kind}</div></div>
                <span style={{ fontSize: 12, fontWeight: 800, color: connected ? "var(--ok)" : err ? "var(--crit)" : "var(--gray)", background: connected ? "var(--ok-soft)" : err ? "var(--crit-soft)" : "var(--gray-soft)", padding: "4px 10px", borderRadius: 20 }}>{g.statusLabel || (connected ? "Connected" : err ? "Needs attention" : "Not connected")}</span>
              </div>
              <div style={{ fontSize: 13, color: "var(--muted)", minHeight: 36 }}>{g.detail}{g.oauthMissing ? " Google OAuth client is not configured on the server." : ""}</div>
              {g.needsCredential && (g.fields || []).length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {(g.fields || []).map((field) => (
                    <input
                      key={field}
                      type={field === "pass" || field === "apiKey" || field === "apiToken" ? "password" : "text"}
                      placeholder={
                        field === "apiKey" ? "PageSpeed API key"
                        : field === "apiToken" ? "API token"
                        : field === "host" ? "smtp.sendgrid.net"
                        : field === "port" ? "587"
                        : field === "user" ? "SMTP username"
                        : field === "pass" ? "SMTP password or API key"
                        : field === "from" ? "From email"
                        : field
                      }
                      value={d[field] || ""}
                      onChange={(e) => setDraft((prev) => ({ ...prev, [g.id]: { ...prev[g.id], [field]: e.target.value } }))}
                      style={inputStyle}
                    />
                  ))}
                </div>
              )}
              {g.needsResource && (g.resources || []).length > 0 && (
                <select value={d.resourceId || ""} onChange={(e) => setDraft((prev) => ({ ...prev, [g.id]: { ...prev[g.id], resourceId: e.target.value } }))} style={inputStyle}>
                  <option value="">Select property / zone</option>
                  {(g.resources || []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              )}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {g.key === "wp" ? (
                  <button
                    type="button"
                    onClick={() => { window.location.href = "/websites/new"; }}
                    style={{ padding: "9px 15px", borderRadius: 10, border: "none", background: "var(--accent)", color: "#fff", font: "700 13px inherit", cursor: "pointer" }}
                  >
                    {connected ? "Add another website" : "Add website"}
                  </button>
                ) : (
                <button onClick={async () => {
                  try {
                    if (g.oauth && !connected) {
                      window.location.href = `/api/v1/integrations/google?key=${g.key}`;
                      return;
                    }
                    if (g.needsResource && d.resourceId) {
                      const r = await api<{ ok?: boolean; message?: string }>("/api/v1/integrations", { method: "POST", body: JSON.stringify({ id: g.id, action: "select", resourceId: d.resourceId }) });
                      setToast(r.message || "Selected");
                      await reload();
                      return;
                    }
                    const creds = g.key === "psi" ? { apiKey: d.apiKey } : g.key === "cloudflare" || g.key === "hosting" ? { apiToken: d.apiToken, provider: "hostinger" } : g.key === "smtp" ? { host: d.host, port: d.port, user: d.user, pass: d.pass, from: d.from } : undefined;
                    const r = await api<{ ok?: boolean; message?: string; redirect?: string }>("/api/v1/integrations", { method: "POST", body: JSON.stringify({ id: g.id, action: connected ? "disconnect" : "connect", credentials: creds }) });
                    if (r.redirect) { window.location.href = r.redirect; return; }
                    setToast(r.message || (connected ? `${g.name} disconnected` : r.ok ? `${g.name} connected` : `Could not connect ${g.name}`));
                    await reload();
                  } catch (e) {
                    setToast(e instanceof Error ? e.message : `Could not update ${g.name}`);
                  }
                }} style={{ padding: "9px 15px", borderRadius: 10, border: "none", background: err ? "var(--crit)" : "var(--accent)", color: "#fff", font: "700 13px inherit", cursor: "pointer" }}>{connected ? "Disconnect" : g.needsResource ? "Verify selection" : err ? "Reconnect" : "Connect"}</button>
                )}
                {(g.key === "wp" || connected || g.status === "connecting") && (
                  <button onClick={async () => {
                    const r = await api<{ ok?: boolean; message?: string }>("/api/v1/integrations", { method: "POST", body: JSON.stringify({ id: g.id, action: "test" }) });
                    setToast(r.message || (r.ok ? `${g.name} connection is working` : `Test failed`));
                    await reload();
                  }} style={{ padding: "9px 13px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", font: "700 13px inherit", cursor: "pointer" }}>Test</button>
                )}
                {g.key === "wp" && (
                  <a href="/api/v1/plugin" download="web-solution-agent.zip" style={{ padding: "9px 13px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", font: "700 13px inherit", cursor: "pointer", color: "inherit", textDecoration: "none" }}>Download plugin</a>
                )}
                {g.key === "smtp" && !connected && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!googleOAuth) {
                        setToast("Google OAuth client is not configured on the server.");
                        return;
                      }
                      window.location.href = `/api/v1/integrations/google?key=smtp`;
                    }}
                    style={{ padding: "9px 13px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", font: "700 13px inherit", cursor: "pointer" }}
                  >
                    {err && g.authMode === "google" ? "Reconnect with Google" : "Connect with Google"}
                  </button>
                )}
                {g.key === "smtp" && (connected || g.status === "healthy") && (
                  <button onClick={async () => {
                    const r = await api<{ ok?: boolean; message?: string }>("/api/v1/integrations", { method: "POST", body: JSON.stringify({ id: g.id, action: "sendTest" }) });
                    setToast(r.message || "Test email attempted");
                    await reload();
                  }} style={{ padding: "9px 13px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", font: "700 13px inherit", cursor: "pointer" }}>Send test email</button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

type ReportScheduleRow = {
  id: string;
  reportType: string;
  reportLabel: string;
  frequency: string;
  hour: number;
  minute: number;
  weekday: number | null;
  intervalDays: number | null;
  timezone: string;
  recipients: string[];
  enabled: boolean;
  status: string;
  frequencyLabel: string;
  nextDelivery: string | null;
  lastSent: string | null;
  lastStatus: string | null;
  lastError: string | null;
};

type DeliveryData = {
  canManage: boolean;
  timezone: string;
  timezones: string[];
  accountEmail: string;
  ownerEmail: string | null;
  organizationEmail: string | null;
  schedules: ReportScheduleRow[];
  recent: { id: string; recipient: string; type: string; status: string; sentAt: string | null; provider: string | null; error: string | null; createdAt: string }[];
};

function EmailReportsPanel() {
  const shell = useShell();
  const [data, setData] = useState<DeliveryData | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState({
    reportType: "full",
    frequency: "DAILY",
    hour: 8,
    minute: 0,
    weekday: 1,
    intervalDays: 7,
    timezone: "UTC",
    recipients: "",
  });
  const canManage = Boolean(data?.canManage && shell?.roleView === "admin");
  async function reload() {
    const r = await api<{ data: DeliveryData }>("/api/v1/reports/delivery");
    setData(r.data);
    return r.data;
  }
  useEffect(() => {
    reload()
      .then((d) => {
        setForm((f) => ({ ...f, timezone: d.timezone, recipients: d.accountEmail }));
      })
      .catch(() => undefined);
  }, []);
  function startEdit(s?: ReportScheduleRow) {
    if (!s) {
      setForm({
        reportType: "full",
        frequency: "DAILY",
        hour: 8,
        minute: 0,
        weekday: 1,
        intervalDays: 7,
        timezone: data?.timezone || "UTC",
        recipients: [data?.accountEmail, data?.ownerEmail].filter(Boolean).join(", "),
      });
      setEditing("new");
      return;
    }
    setForm({
      reportType: s.reportType,
      frequency: s.frequency,
      hour: s.hour,
      minute: s.minute,
      weekday: s.weekday ?? 1,
      intervalDays: s.intervalDays ?? 7,
      timezone: s.timezone,
      recipients: s.recipients.join(", "),
    });
    setEditing(s.id);
  }
  async function save() {
    setBusy("save");
    setMsg("");
    try {
      const payload = { ...form, hour: Number(form.hour), minute: Number(form.minute), weekday: Number(form.weekday), intervalDays: Number(form.intervalDays) };
      if (editing === "new") await api("/api/v1/reports/delivery", { method: "POST", body: JSON.stringify(payload) });
      else if (editing) await api(`/api/v1/reports/delivery/${editing}`, { method: "PATCH", body: JSON.stringify(payload) });
      setEditing(null);
      await reload();
      setMsg("Schedule saved.");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Could not save schedule");
    } finally {
      setBusy("");
    }
  }
  async function sendNow(scheduleId: string) {
    setBusy(`send-${scheduleId}`);
    setMsg("");
    try {
      const r = await api<{ ok?: boolean; provider?: string }>("/api/v1/reports/send", { method: "POST", body: JSON.stringify({ scheduleId }) });
      setMsg(r.provider ? `Accepted by ${r.provider}. Delivery is recorded as SENT when the provider accepts the message.` : "Report sent.");
      await reload();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Send failed");
    } finally {
      setBusy("");
    }
  }
  async function setEnabled(id: string, enabled: boolean) {
    setBusy(`en-${id}`);
    try {
      await api(`/api/v1/reports/delivery/${id}`, { method: "PATCH", body: JSON.stringify({ enabled }) });
      await reload();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusy("");
    }
  }
  if (!data) return <div style={{ color: "var(--muted)" }}>Loading email reports…</div>;
  const zones = Array.from(new Set([...(data.timezones || []), data.timezone, form.timezone].filter(Boolean)));
  return (
    <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Email Reports</h2>
          <p style={{ margin: "6px 0 0", color: "var(--muted)", fontSize: 14 }}>Scheduled delivery uses the workspace mail transport. Timezone is explicit — never assumed UTC unless selected.</p>
        </div>
        {canManage && !editing && (
          <button onClick={() => startEdit()} style={{ padding: "9px 14px", borderRadius: 10, border: "none", background: "var(--accent)", color: "#fff", font: "700 13px inherit", cursor: "pointer" }}>Add schedule</button>
        )}
      </div>
      {msg && <div style={{ marginTop: 12, background: "var(--accent-soft)", color: "var(--accent)", padding: 10, borderRadius: 10, fontWeight: 700, fontSize: 13 }}>{msg}</div>}
      {!data.canManage && <p style={{ fontSize: 13, color: "var(--muted)" }}>You can view delivery status. Changing schedules requires Owner, Admin, Developer, or Support.</p>}
      {data.canManage && shell?.roleView !== "admin" && (
        <p style={{ fontSize: 13, color: "var(--muted)" }}>Admin actions are hidden in client view. Switch to Admin view to manage email reports. Your real permissions are unchanged.</p>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 16 }}>
        {data.schedules.length === 0 && <div style={{ color: "var(--muted)" }}>No email report schedule yet.</div>}
        {data.schedules.map((s) => (
          <div key={s.id} style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <div>
                <div style={{ fontWeight: 800 }}>{s.reportLabel}</div>
                <div style={{ fontSize: 13, color: "var(--muted)" }}>{s.frequencyLabel}</div>
              </div>
              <span style={{ fontSize: 12, fontWeight: 800, color: s.enabled ? "var(--ok)" : "var(--muted)", background: s.enabled ? "var(--ok-soft)" : "var(--surface-2)", padding: "4px 10px", borderRadius: 20 }}>{s.status}</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 10, marginTop: 12, fontSize: 13 }}>
              <div><div style={{ color: "var(--muted)", fontWeight: 700 }}>Recipients</div>{s.recipients.join(", ") || "—"}</div>
              <div><div style={{ color: "var(--muted)", fontWeight: 700 }}>Last sent</div>{s.lastSent || "Never"}</div>
              <div><div style={{ color: "var(--muted)", fontWeight: 700 }}>Next delivery</div>{s.enabled ? s.nextDelivery || "—" : "Paused"}</div>
              <div><div style={{ color: "var(--muted)", fontWeight: 700 }}>Delivery status</div>{s.lastStatus || "Never sent"}</div>
            </div>
            {s.lastError && <div style={{ marginTop: 8, fontSize: 12, color: "var(--crit)" }}>{s.lastError}</div>}
            {canManage && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                <button disabled={busy !== ""} onClick={() => sendNow(s.id)} style={{ padding: "8px 12px", borderRadius: 9, border: "none", background: "var(--accent)", color: "#fff", font: "700 12px inherit", cursor: "pointer" }}>Send now</button>
                <button disabled={busy !== ""} onClick={() => startEdit(s)} style={{ padding: "8px 12px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--surface)", font: "700 12px inherit", cursor: "pointer" }}>Edit schedule</button>
                <button disabled={busy !== ""} onClick={() => setEnabled(s.id, !s.enabled)} style={{ padding: "8px 12px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--surface)", font: "700 12px inherit", cursor: "pointer" }}>{s.enabled ? "Pause" : "Resume"}</button>
              </div>
            )}
          </div>
        ))}
      </div>
      {editing && canManage && (
        <div style={{ marginTop: 16, borderTop: "1px solid var(--border)", paddingTop: 16, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 12 }}>
          <label style={labelStyle}>Report type
            <select value={form.reportType} onChange={(e) => setForm({ ...form, reportType: e.target.value })} style={inputStyle}>
              <option value="health">Portfolio Health Summary</option>
              <option value="security">Security Report</option>
              <option value="expiration">Expiration Report</option>
              <option value="full">Full Website Health Report</option>
            </select>
          </label>
          <label style={labelStyle}>Frequency
            <select value={form.frequency} onChange={(e) => setForm({ ...form, frequency: e.target.value })} style={inputStyle}>
              <option value="DAILY">Daily</option>
              <option value="WEEKLY">Weekly</option>
              <option value="CUSTOM">Custom (every 2–30 days)</option>
            </select>
          </label>
          {form.frequency === "WEEKLY" && (
            <label style={labelStyle}>Day
              <select value={form.weekday} onChange={(e) => setForm({ ...form, weekday: Number(e.target.value) })} style={inputStyle}>
                {["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => (
                  <option key={d} value={i}>{d}</option>
                ))}
              </select>
            </label>
          )}
          {form.frequency === "CUSTOM" && (
            <label style={labelStyle}>Every N days
              <input type="number" min={2} max={30} value={form.intervalDays} onChange={(e) => setForm({ ...form, intervalDays: Number(e.target.value) })} style={inputStyle} />
            </label>
          )}
          <label style={labelStyle}>Hour
            <select value={form.hour} onChange={(e) => setForm({ ...form, hour: Number(e.target.value) })} style={inputStyle}>
              {Array.from({ length: 24 }, (_, i) => <option key={i} value={i}>{String(i).padStart(2, "0")}</option>)}
            </select>
          </label>
          <label style={labelStyle}>Minute
            <select value={form.minute} onChange={(e) => setForm({ ...form, minute: Number(e.target.value) })} style={inputStyle}>
              {[0, 15, 30, 45].map((m) => <option key={m} value={m}>{String(m).padStart(2, "0")}</option>)}
            </select>
          </label>
          <label style={labelStyle}>Timezone
            <select value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} style={inputStyle}>
              {zones.map((z) => <option key={z} value={z}>{z}</option>)}
            </select>
          </label>
          <label style={{ ...labelStyle, gridColumn: "1 / -1" }}>Recipients
            <input value={form.recipients} onChange={(e) => setForm({ ...form, recipients: e.target.value })} placeholder="comma-separated emails" style={inputStyle} />
            <span style={{ fontWeight: 500, color: "var(--muted)" }}>Account: {data.accountEmail}{data.ownerEmail ? ` · Owner: ${data.ownerEmail}` : ""}</span>
          </label>
          <div style={{ display: "flex", gap: 8, alignItems: "end" }}>
            <button disabled={busy !== ""} onClick={() => setEditing(null)} style={{ padding: "10px 14px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", font: "700 13px inherit", cursor: "pointer" }}>Cancel</button>
            <button disabled={busy !== ""} onClick={save} style={{ padding: "10px 14px", borderRadius: 10, border: "none", background: "var(--accent)", color: "#fff", font: "700 13px inherit", cursor: "pointer" }}>Save schedule</button>
          </div>
        </div>
      )}
      {data.recent.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: "var(--muted)", textTransform: "uppercase", marginBottom: 8 }}>Delivery history</div>
          {data.recent.map((l) => (
            <div key={l.id} style={{ display: "flex", gap: 10, flexWrap: "wrap", padding: "8px 0", borderBottom: "1px solid var(--border)", fontSize: 13 }}>
              <span style={{ fontWeight: 700 }}>{l.status}</span>
              <span style={{ color: "var(--muted)" }}>{l.recipient}</span>
              <span style={{ marginLeft: "auto", color: "var(--muted)" }}>{l.provider || "—"}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ReportsView() {
  const [report, setReport] = useState<{ name: string; summary: string; metrics: { value: string | number; label: string; k: string }[]; issues: { text: string; tag: string; k: string }[] } | null>(null);
  const [key, setKey] = useState("health");
  useEffect(() => {
    api<{ data: typeof report }>(`/api/v1/reports?type=${key}`).then((r) => setReport(r.data));
  }, [key]);
  const types = [
    ["health", "Health", "◍", "ok"],
    ["ssl", "SSL", "🔒", "info"],
    ["security", "Security", "⛨", "crit"],
    ["seo", "SEO", "🔎", "warn"],
    ["domain", "Domain", "🌐", "imp"],
    ["speed", "Speed", "⚡", "ok"],
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, animation: "fadeUp .4s ease" }}>
      <PageHead tour="reports-top" title="Reports" sub="Plain-language reports you can send to clients or your team." />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 20 }}>
        <div style={{ flex: "1 1 300px", display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(180px,1fr))", gap: 12 }}>
          {types.map(([k, name, glyph, c]) => (
            <button key={k} onClick={() => setKey(k)} style={{ textAlign: "left", background: key === k ? "var(--accent-soft)" : "var(--surface)", border: `1px solid ${key === k ? "var(--accent)" : "var(--border)"}`, borderRadius: 14, boxShadow: "var(--shadow)", padding: 16, cursor: "pointer", color: "var(--text)" }}>
              <span style={{ display: "inline-flex", width: 34, height: 34, borderRadius: 10, background: kSoft(c), color: kColor(c), alignItems: "center", justifyContent: "center", fontWeight: 800, marginBottom: 10 }}>{glyph}</span>
              <div style={{ fontWeight: 800 }}>{name} Report</div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>Plain-language</div>
            </button>
          ))}
        </div>
        <div style={{ flex: "1.4 1 380px", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 24, minWidth: 0 }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>{report?.name || "Website Health Report"}</h2>
          <p style={{ color: "var(--muted)" }}>{report?.summary}</p>
          {"source" in (report || {}) && report && (
            <p style={{ fontSize: 13, color: "var(--muted)" }}>Source: {(report as { source?: string }).source} · Last checked {(report as { lastChecked?: string }).lastChecked} · {(report as { limitations?: string }).limitations}</p>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(120px,1fr))", gap: 10, marginBottom: 20 }}>
            {(report?.metrics || []).map((m) => (
              <div key={m.label} style={{ background: kSoft(m.k), borderRadius: 12, padding: 14, textAlign: "center" }}>
                <div style={{ fontSize: 26, fontWeight: 800, color: kColor(m.k) }}>{m.value}</div>
                <div style={{ fontSize: 12, color: "var(--muted)", fontWeight: 700 }}>{m.label}</div>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 13, fontWeight: 800, color: "var(--muted)", textTransform: "uppercase", marginBottom: 10 }}>Issues found</div>
          {(report?.issues || []).map((i, n) => (
            <div key={n} style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 13px", border: "1px solid var(--border)", borderRadius: 11, marginBottom: 8 }}>
              <span style={{ width: 9, height: 9, borderRadius: "50%", background: kColor(i.k) }} />
              <span style={{ flex: 1, fontSize: 14 }}>{i.text}</span>
              <span style={{ fontSize: 12, fontWeight: 800, color: kColor(i.k) }}>{i.tag}</span>
            </div>
          ))}
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 16 }}>
            <a href="/api/v1/reports?format=txt" style={{ padding: "11px 16px", borderRadius: 11, border: "none", background: "var(--accent)", color: "#fff", font: "700 14px inherit", textDecoration: "none" }}>Download text</a>
            <a href="/api/v1/reports?format=csv" style={{ padding: "11px 16px", borderRadius: 11, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", font: "700 14px inherit", textDecoration: "none" }}>Export CSV</a>
            <a href="/api/v1/reports?format=xlsx" style={{ padding: "11px 16px", borderRadius: 11, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", font: "700 14px inherit", textDecoration: "none" }}>Excel</a>
          </div>
          <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 10 }}>CSV and Excel are generated from live monitoring records. Text export is a printable layout (not a designed PDF).</p>
        </div>
      </div>
      <EmailReportsPanel />
    </div>
  );
}

export function BillingView() {
  const [data, setData] = useState<{ plan?: { name: string; priceCents: number }; usage: { sites: number; sitesLimit: number; members: number; membersLimit: number }; catalog: { key: string; name: string; priceCents: number; unit: string; sites: string }[]; invoices: { date: string; amount: string; status: string }[]; canChangePlan?: boolean } | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => { api<{ data: typeof data }>("/api/v1/billing").then((r) => setData(r.data)); }, []);
  if (!data) return <div style={{ color: "var(--muted)" }}>Loading billing…</div>;
  const canChange = Boolean(data.canChangePlan);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, animation: "fadeUp .4s ease" }}>
      {msg && <div style={{ background: "var(--warn-soft)", color: "var(--warn)", padding: 12, borderRadius: 10, fontWeight: 700 }}>{msg}</div>}
      <div data-tour="billing-top"><PageHead title="Billing & Plan" sub={canChange ? "Manage your subscription for this workspace." : "Plan and usage for this workspace. Plan changes require an Owner or Admin."} /></div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))", gap: 16 }}>
        <div style={{ background: "var(--accent-soft)", border: "1px solid var(--accent)", borderRadius: "var(--radius)", padding: 22 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "var(--accent)", textTransform: "uppercase" }}>Current plan</div>
          <div style={{ fontSize: 28, fontWeight: 800, margin: "4px 0" }}>{data.plan?.name || "Agency"}</div>
          <div style={{ fontSize: 14, color: "var(--muted)" }}>${((data.plan?.priceCents || 7900) / 100).toFixed(0)}/mo</div>
        </div>
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, marginBottom: 6 }}><span>Websites</span><span>{data.usage.sites} / {data.usage.sitesLimit}</span></div>
          <div style={{ height: 9, borderRadius: 6, background: "var(--surface-2)", overflow: "hidden", marginBottom: 16 }}><div style={{ height: "100%", width: `${Math.min(100, (data.usage.sites / data.usage.sitesLimit) * 100)}%`, background: "var(--accent)" }} /></div>
          <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, marginBottom: 6 }}><span>Team members</span><span>{data.usage.members} / {data.usage.membersLimit}</span></div>
          <div style={{ height: 9, borderRadius: 6, background: "var(--surface-2)", overflow: "hidden" }}><div style={{ height: "100%", width: `${Math.min(100, (data.usage.members / data.usage.membersLimit) * 100)}%`, background: "var(--ok)" }} /></div>
        </div>
      </div>
      <h3>Plans</h3>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 14 }}>
        {data.catalog.map((p) => {
          const current = p.name === data.plan?.name;
          return (
            <div key={p.key} style={{ background: current ? "var(--accent-soft)" : "var(--surface)", border: `1px solid ${current ? "var(--accent)" : "var(--border)"}`, borderRadius: 14, boxShadow: "var(--shadow)", padding: 20 }}>
              <div style={{ fontWeight: 800 }}>{p.name}</div>
              <div style={{ fontSize: 26, fontWeight: 800 }}>{p.priceCents ? `$${p.priceCents / 100}` : p.name === "Enterprise" ? "Custom" : "$0"}<span style={{ fontSize: 13, color: "var(--muted)" }}>{p.unit}</span></div>
              <div style={{ fontSize: 13, color: "var(--muted)" }}>{p.sites}</div>
              <button
                disabled={!canChange || current}
                onClick={async () => {
                  if (!canChange || current) return;
                  const r = await api<{ message?: string }>("/api/v1/billing", { method: "POST" });
                  setMsg(r.message || "Plan change requires a payment provider.");
                }}
                style={{ marginTop: 8, width: "100%", padding: 10, borderRadius: 10, border: current || !canChange ? "1px solid var(--border)" : "none", background: current || !canChange ? "var(--surface)" : "var(--accent)", color: current || !canChange ? "var(--muted)" : "#fff", font: "700 13px inherit", cursor: !canChange || current ? "default" : "pointer" }}
              >
                {current ? "Current plan" : !canChange ? "View only" : p.name === "Enterprise" ? "Contact sales" : "Switch plan"}
              </button>
            </div>
          );
        })}
      </div>
      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", overflow: "hidden" }}>
        <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--border)", fontWeight: 800 }}>Invoices</div>
        {(data.invoices.length ? data.invoices : [{ date: "No invoices yet", amount: "—", status: "—" }]).map((i, n) => (
          <div key={n} style={{ display: "flex", alignItems: "center", gap: 14, padding: "13px 20px", borderBottom: "1px solid var(--border)" }}>
            <div style={{ flex: 1, fontWeight: 600 }}>{i.date}</div>
            <div style={{ fontWeight: 700 }}>{i.amount}</div>
            <span style={{ fontSize: 12, fontWeight: 800, color: "var(--ok)", background: "var(--ok-soft)", padding: "4px 10px", borderRadius: 20 }}>{i.status}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CentersView() {
  const router = useRouter();
  const [tab, setTab] = useState("ssl");
  const [sites, setSites] = useState<{ id: string; name: string; client: string; initial: string; statusLabel: string; k: string; sslLabel: string; domainLabel: string; hasProblem: boolean }[]>([]);
  useEffect(() => { api<{ data: typeof sites }>("/api/v1/websites").then((r) => setSites(r.data)); }, []);
  const defs: Record<string, { title: string; glyph: string; blurb: string; metric: (s: typeof sites[0]) => string }> = {
    security: { title: "Security Center", glyph: "⛨", blurb: "Threats, file changes and suspicious activity from the WordPress agent.", metric: (s) => ((s as { agentMonitoring?: { label: string } }).agentMonitoring?.label === "Connected" ? (s.k === "crit" ? "Needs review" : "Agent connected") : "Requires Agent") },
    ssl: { title: "SSL Center", glyph: "🔒", blurb: "Secure-connection status and which certificates need renewing soon.", metric: (s) => s.sslLabel },
    domain: { title: "Domain Center", glyph: "🌐", blurb: "Renewal dates and connection health for every domain.", metric: (s) => s.domainLabel },
    seo: { title: "SEO Center", glyph: "🔎", blurb: "Homepage HTML signals from the external monitor — not Search Console unless that integration is connected.", metric: (s) => s.hasProblem ? "Needs review" : "Checked" },
    performance: { title: "Performance Center", glyph: "⚡", blurb: "HTTP server response time. PageSpeed scores appear only after a PSI scan.", metric: (s) => (s as { psiScore?: number | null; httpResponseMs?: number | null }).psiScore != null ? `PSI ${(s as { psiScore?: number }).psiScore}` : (s as { httpResponseMs?: number | null }).httpResponseMs != null ? `${(s as { httpResponseMs?: number }).httpResponseMs} ms` : "Not scanned" },
    email: { title: "Email & SMTP Center", glyph: "✉", blurb: "MX is DNS. SMTP is a real mail-server connection test.", metric: (s) => (s as { smtpConnected?: boolean | null; mxHealthy?: boolean | null }).smtpConnected === true ? "SMTP connected" : (s as { mxHealthy?: boolean | null }).mxHealthy ? "MX healthy" : "Not configured" },
  };
  const d = defs[tab];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, animation: "fadeUp .4s ease" }}>
      <PageHead tour="centers-top" title="Monitoring Centers" sub="A focused view of each area across all your websites." />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {Object.entries(defs).map(([k, v]) => (
          <button key={k} onClick={() => setTab(k)} style={tabStyle(tab === k)}><span>{v.glyph}</span> {v.title.replace(" Center", "")}</button>
        ))}
      </div>
      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22, display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ width: 54, height: 54, borderRadius: 14, background: "var(--accent-soft)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24 }}>{d.glyph}</div>
        <div style={{ flex: 1 }}><h2 style={{ margin: 0, fontSize: 21, fontWeight: 800 }}>{d.title}</h2><p style={{ margin: "4px 0 0", color: "var(--muted)" }}>{d.blurb}</p></div>
      </div>
      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", overflow: "hidden" }}>
        {sites.map((r) => (
          <div key={r.id} style={{ display: "grid", gridTemplateColumns: "2fr 1.4fr 1fr auto", gap: 12, alignItems: "center", padding: "14px 20px", borderBottom: "1px solid var(--border)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
              <div style={{ width: 32, height: 32, borderRadius: 9, background: "var(--accent-soft)", color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800 }}>{r.initial}</div>
              <div><div style={{ fontWeight: 700 }}>{r.name}</div><div style={{ fontSize: 12, color: "var(--muted)" }}>{r.client}</div></div>
            </div>
            <div><span style={{ fontSize: 13, fontWeight: 800, color: kColor(r.k), background: kSoft(r.k), padding: "4px 11px", borderRadius: 20 }}>{r.statusLabel}</span></div>
            <div style={{ fontWeight: 700 }}>{d.metric(r)}</div>
            <button onClick={() => router.push(r.hasProblem ? `/problems/${r.id}` : `/websites/${r.id}`)} style={{ padding: "8px 13px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--surface)", font: "700 13px inherit", cursor: "pointer" }}>View</button>
          </div>
        ))}
      </div>
    </div>
  );
}
