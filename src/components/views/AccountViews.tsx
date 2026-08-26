"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { chip, inputStyle, kColor, kSoft, labelStyle, tabStyle } from "@/lib/ui";
import { PageHead } from "@/components/ui/Bits";
import { PasswordField } from "@/components/ui/PasswordField";
import { StrengthBar } from "@/components/ui/StrengthBar";

export function AccountView() {
  const [tab, setTab] = useState("profile");
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [toast, setToast] = useState("");
  const [form, setForm] = useState({ name: "", displayName: "", jobTitle: "", bio: "", phone: "", country: "", timezone: "", personalWebsite: "" });
  const [cur, setCur] = useState("");
  const [npass, setNpass] = useState("");
  const [npass2, setNpass2] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [emailPass, setEmailPass] = useState("");

  async function load() {
    const r = await api<{ data: { profile: Record<string, string>; sessions: unknown[]; loginActivity: unknown[] } }>("/api/v1/profile");
    setData(r.data as unknown as Record<string, unknown>);
    const p = r.data.profile as Record<string, string>;
    setForm({
      name: p.name || "",
      displayName: p.displayName || "",
      jobTitle: p.jobTitle || "",
      bio: p.bio || "",
      phone: p.phone || "",
      country: p.country || "",
      timezone: p.timezone || "",
      personalWebsite: p.personalWebsite || "",
    });
  }
  useEffect(() => { load(); }, []);
  const p = (data?.profile || {}) as Record<string, string | null>;
  const sessions = (data?.sessions || []) as { id: string; device: string; browser: string; os: string; loc: string; last: string; current: boolean }[];
  const activity = (data?.loginActivity || []) as { time: string; device: string; loc: string; ok: boolean }[];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, animation: "fadeUp .4s ease" }}>
      {toast && <div style={{ background: "var(--ok-soft)", color: "var(--ok)", padding: "11px 14px", borderRadius: 10, fontWeight: 700 }}>{toast}</div>}
      <div data-tour="account-top" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 24, display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap" }}>
        <div style={{ width: 64, height: 64, borderRadius: "50%", background: "var(--accent)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 26 }}>{(p.name || "U")[0]}</div>
        <div style={{ flex: 1, minWidth: 200 }}>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>{p.name}</h1>
          <div style={{ fontSize: 15, color: "var(--muted)" }}>{p.jobTitle}</div>
        </div>
        <label style={{ padding: "10px 16px", borderRadius: 11, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", font: "700 14px inherit", cursor: "pointer" }}>
          Upload photo
          <input type="file" accept="image/*" hidden onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return;
            const fd = new FormData(); fd.append("photo", f);
            await fetch("/api/v1/profile", { method: "PUT", body: fd, credentials: "include" });
            setToast("Photo updated"); load();
          }} />
        </label>
        <button onClick={async () => { const fd = new FormData(); fd.append("action", "remove"); await fetch("/api/v1/profile", { method: "PUT", body: fd, credentials: "include" }); setToast("Photo removed"); }} style={{ padding: "10px 16px", borderRadius: 11, border: "1px solid var(--border)", background: "var(--surface)", cursor: "pointer", font: "700 14px inherit" }}>Remove photo</button>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {[["profile", "Profile"], ["security", "Security"], ["sessions", "Sessions & Activity"], ["notifications", "Notifications"]].map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} style={tabStyle(tab === k)}>{label}</button>
        ))}
      </div>
      {tab === "profile" && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: 18 }}>
            <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22 }}>
              <h3 style={{ margin: "0 0 16px", fontSize: 16, fontWeight: 800 }}>Personal information</h3>
              <label style={labelStyle}>Display name</label>
              <input value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} style={{ ...inputStyle, marginBottom: 12 }} />
              <label style={labelStyle}>Full name</label>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} style={{ ...inputStyle, marginBottom: 12 }} />
              <label style={labelStyle}>Job title</label>
              <input value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} style={{ ...inputStyle, marginBottom: 12 }} />
              <label style={labelStyle}>Country</label>
              <input value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} style={{ ...inputStyle, marginBottom: 12 }} />
              <label style={labelStyle}>Time zone</label>
              <input value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} style={inputStyle} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22 }}>
                <h3 style={{ margin: "0 0 12px", fontSize: 16, fontWeight: 800 }}>Bio</h3>
                <textarea value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} style={{ width: "100%", minHeight: 88, padding: "11px 13px", border: "1px solid var(--border)", borderRadius: 10, background: "var(--surface-2)", color: "var(--text)", font: "inherit" }} />
              </div>
              <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22 }}>
                <h3 style={{ margin: "0 0 12px", fontSize: 16, fontWeight: 800 }}>Contact &amp; links</h3>
                <label style={labelStyle}>Phone</label>
                <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} style={{ ...inputStyle, marginBottom: 12 }} />
                <label style={labelStyle}>Personal website</label>
                <input value={form.personalWebsite} onChange={(e) => setForm({ ...form, personalWebsite: e.target.value })} style={inputStyle} />
              </div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <button onClick={async () => { await api("/api/v1/profile", { method: "PATCH", body: JSON.stringify(form) }); setToast("Profile saved"); }} style={{ padding: "11px 18px", borderRadius: 11, border: "none", background: "var(--accent)", color: "#fff", font: "700 14px inherit", cursor: "pointer" }}>Save changes</button>
            <button onClick={() => load()} style={{ padding: "11px 18px", borderRadius: 11, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", font: "700 14px inherit", cursor: "pointer" }}>Cancel</button>
          </div>
        </>
      )}
      {tab === "security" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22, display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
            <div style={{ flex: 1 }}><div style={{ fontSize: 12, fontWeight: 700, color: "var(--muted)" }}>Account email</div><div style={{ fontSize: 16, fontWeight: 700 }}>{p.email}</div></div>
            <span style={{ fontSize: 13, fontWeight: 800, color: "var(--ok)", background: "var(--ok-soft)", padding: "5px 12px", borderRadius: 20 }}>Verified</span>
          </div>
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22 }}>
            <h3 style={{ margin: "0 0 12px" }}>Change email</h3>
            <p style={{ color: "var(--muted)", fontSize: 13 }}>The address is not changed until the new inbox is verified. Your current inbox is notified.</p>
            <label style={labelStyle}>New email</label>
            <input value={newEmail} onChange={(e) => setNewEmail(e.target.value)} style={{ ...inputStyle, marginBottom: 12 }} />
            <label style={labelStyle}>Current password</label>
            <div style={{ marginBottom: 12 }}><PasswordField value={emailPass} onChange={setEmailPass} /></div>
            <button onClick={async () => { await api("/api/v1/profile", { method: "POST", body: JSON.stringify({ action: "change-email", email: newEmail, password: emailPass }) }); setToast("Verification sent to the new address"); }} style={{ padding: "10px 15px", borderRadius: 11, border: "none", background: "var(--accent)", color: "#fff", font: "700 13px inherit", cursor: "pointer" }}>Send verification</button>
          </div>
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22 }}>
            <h3>Change password</h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 14 }}>
              <div><label style={labelStyle}>Current password</label><PasswordField value={cur} onChange={setCur} /></div>
              <div><label style={labelStyle}>New password</label><PasswordField value={npass} onChange={setNpass} /><StrengthBar password={npass} /></div>
              <div><label style={labelStyle}>Confirm new password</label><PasswordField value={npass2} onChange={setNpass2} /></div>
            </div>
            <button onClick={async () => { if (npass !== npass2) throw new Error("Passwords do not match"); await api("/api/v1/profile", { method: "POST", body: JSON.stringify({ action: "change-password", current: cur, next: npass }) }); setToast("Password updated"); }} style={{ marginTop: 16, padding: "11px 18px", borderRadius: 11, border: "none", background: "var(--accent)", color: "#fff", font: "700 14px inherit", cursor: "pointer" }}>Update password</button>
          </div>
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22, display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center" }}>
            <div style={{ flex: 1 }}><h3 style={{ margin: 0 }}>Two-factor authentication</h3><p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--muted)" }}>Add a second step at sign-in with an authenticator app.</p></div>
            <button onClick={async () => { const r = await api<{ qr?: string }>("/api/v1/profile", { method: "POST", body: JSON.stringify({ action: "2fa-setup" }) }); setToast(r.qr ? "Scan the QR from your authenticator, then confirm with a code on next login." : "2FA setup started"); }} style={{ padding: "10px 16px", borderRadius: 11, border: "none", background: "var(--accent)", color: "#fff", font: "700 13px inherit", cursor: "pointer" }}>Enable 2FA</button>
          </div>
        </div>
      )}
      {tab === "sessions" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22 }}>
            <div style={{ display: "flex", alignItems: "center", marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Active sessions</h3>
              <button onClick={async () => { await api("/api/v1/profile", { method: "POST", body: JSON.stringify({ action: "revoke-others" }) }); setToast("Other sessions signed out"); load(); }} style={{ marginLeft: "auto", padding: "9px 14px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--crit)", font: "700 13px inherit", cursor: "pointer" }}>Sign out all other sessions</button>
            </div>
            {sessions.map((s) => (
              <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 14, padding: "13px 15px", border: "1px solid var(--border)", borderRadius: 12, marginBottom: 10 }}>
                <span>🖥</span>
                <div style={{ flex: 1 }}><div style={{ fontWeight: 700 }}>{s.device} · {s.browser}</div><div style={{ fontSize: 12, color: "var(--muted)" }}>{s.os} · {s.loc}</div></div>
                {s.current && <span style={{ fontSize: 12, fontWeight: 800, color: "var(--ok)", background: "var(--ok-soft)", padding: "4px 10px", borderRadius: 20 }}>This device</span>}
              </div>
            ))}
          </div>
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22 }}>
            <h3>Recent login activity</h3>
            {activity.map((l, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 14, padding: "11px 13px", border: "1px solid var(--border)", borderRadius: 11, marginBottom: 8 }}>
                <div style={{ flex: 1 }}><div style={{ fontWeight: 600 }}>{l.device}</div><div style={{ fontSize: 12, color: "var(--muted)" }}>{l.loc}</div></div>
                <span style={{ fontSize: 12, fontWeight: 800, color: l.ok ? "var(--ok)" : "var(--crit)", background: l.ok ? "var(--ok-soft)" : "var(--crit-soft)", padding: "4px 10px", borderRadius: 20 }}>{l.ok ? "Success" : "Failed"}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {tab === "notifications" && <SettingsToggles />}
    </div>
  );
}

function SettingsToggles() {
  const [items, setItems] = useState<{ key: string; label: string; desc: string }[]>([]);
  const [on, setOn] = useState<Record<string, boolean>>({});
  useEffect(() => {
    api<{ data: { items: typeof items; settings: Record<string, boolean> } }>("/api/v1/settings").then((r) => {
      setItems(r.data.items);
      setOn(r.data.settings);
    });
  }, []);
  return (
    <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: "8px 22px" }}>
      {items.map((t) => (
        <div key={t.key} style={{ display: "flex", alignItems: "center", gap: 16, padding: "16px 0", borderTop: "1px solid var(--border)" }}>
          <div style={{ flex: 1 }}><div style={{ fontWeight: 700 }}>{t.label}</div><div style={{ fontSize: 13, color: "var(--muted)" }}>{t.desc}</div></div>
          <button onClick={async () => { const next = !on[t.key]; setOn({ ...on, [t.key]: next }); await api("/api/v1/settings", { method: "POST", body: JSON.stringify({ key: t.key, enabled: next }) }); }} style={{ width: 48, height: 28, borderRadius: 16, border: "none", cursor: "pointer", background: on[t.key] ? "var(--ok)" : "var(--surface-2)", position: "relative" }}>
            <span style={{ position: "absolute", top: 3, left: on[t.key] ? 23 : 3, width: 22, height: 22, borderRadius: "50%", background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.3)" }} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function SettingsView() {
  const [data, setData] = useState<{ roles: { name: string; access: string }[]; recipients: string[]; organization: { name: string; website: string; description: string; email: string; phone: string; address: string; country: string; timezone: string } } | null>(null);
  const [org, setOrg] = useState({ name: "", website: "", description: "", email: "", phone: "", address: "", country: "", timezone: "" });
  useEffect(() => {
    api<{ data: typeof data }>("/api/v1/settings").then((r) => {
      setData(r.data);
      const o = r.data?.organization;
      if (o) setOrg({ name: o.name || "", website: o.website || "", description: o.description || "", email: o.email || "", phone: o.phone || "", address: o.address || "", country: o.country || "", timezone: o.timezone || "" });
    });
  }, []);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, animation: "fadeUp .4s ease" }}>
      <PageHead tour="settings-top" title="Settings" sub="Control when and how you get notified." />
      <SettingsToggles />
      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22 }}>
        <h3 style={{ margin: "0 0 6px", fontSize: 16, fontWeight: 800 }}>Organization profile</h3>
        <p style={{ margin: "0 0 14px", color: "var(--muted)", fontSize: 14 }}>Company details used on reports and emails.</p>
        <label style={labelStyle}>Company name</label>
        <input value={org.name} onChange={(e) => setOrg({ ...org, name: e.target.value })} style={{ ...inputStyle, marginBottom: 12 }} />
        <label style={labelStyle}>Website</label>
        <input value={org.website} onChange={(e) => setOrg({ ...org, website: e.target.value })} style={{ ...inputStyle, marginBottom: 12 }} />
        <label style={labelStyle}>Description</label>
        <textarea value={org.description} onChange={(e) => setOrg({ ...org, description: e.target.value })} style={{ width: "100%", minHeight: 70, padding: 12, borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface-2)", marginBottom: 12 }} />
        <button onClick={() => api("/api/v1/settings", { method: "PATCH", body: JSON.stringify(org) })} style={{ padding: "11px 18px", borderRadius: 11, border: "none", background: "var(--accent)", color: "#fff", font: "700 14px inherit", cursor: "pointer" }}>Save organization</button>
      </div>
      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22 }}>
        <h3>Notification recipients</h3>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {(data?.recipients || []).map((r) => <span key={r} style={{ padding: "8px 14px", borderRadius: 20, background: "var(--surface-2)", fontWeight: 600 }}>{r}</span>)}
        </div>
      </div>
      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 22 }}>
        <h3>Roles & access</h3>
        {(data?.roles || []).map((r) => (
          <div key={r.name} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 14px", border: "1px solid var(--border)", borderRadius: 11, marginBottom: 8 }}>
            <span style={{ fontWeight: 800, minWidth: 140 }}>{r.name}</span>
            <span style={{ fontSize: 13, color: "var(--muted)" }}>{r.access}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function TeamView() {
  const [members, setMembers] = useState<{ id: string; name: string; email: string; role: string; roleKey: string; status: string; initial: string }[]>([]);
  const [invites, setInvites] = useState<typeof members>([]);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("DEVELOPER");
  const [manage, setManage] = useState<typeof members[0] | null>(null);
  const [toast, setToast] = useState("");
  async function load() {
    const r = await api<{ data: { members: typeof members; invites: typeof members } }>("/api/v1/memberships");
    setMembers(r.data.members);
    setInvites(r.data.invites);
  }
  useEffect(() => { load(); }, []);
  const all = [...members, ...invites];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, animation: "fadeUp .4s ease" }}>
      {toast && <div style={{ background: "var(--ok-soft)", color: "var(--ok)", padding: 12, borderRadius: 10, fontWeight: 700 }}>{toast}</div>}
      <div data-tour="team-top" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <PageHead title="Team" sub="Members of this workspace and what they can access." />
        <button onClick={() => setOpen(true)} style={{ padding: "11px 16px", borderRadius: 12, border: "none", background: "var(--accent)", color: "#fff", font: "700 14px inherit", cursor: "pointer" }}>+ Invite member</button>
      </div>
      {open && (
        <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 85, background: "rgba(8,10,14,.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 440, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, boxShadow: "0 24px 60px rgba(0,0,0,.35)", padding: 24 }}>
            <h2 style={{ margin: "0 0 4px" }}>Invite a team member</h2>
            <p style={{ color: "var(--muted)", fontSize: 14 }}>They&apos;ll get an email invitation to join this workspace.</p>
            <label style={labelStyle}>Email address</label>
            <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" style={{ ...inputStyle, marginBottom: 16 }} />
            <label style={labelStyle}>Role</label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 22 }}>
              {["ADMIN", "DEVELOPER", "SECURITY_MANAGER", "SUPPORT", "VIEWER"].map((r) => (
                <button key={r} onClick={() => setRole(r)} style={{ padding: "8px 14px", borderRadius: 20, border: `1px solid ${role === r ? "var(--accent)" : "var(--border)"}`, background: "transparent", font: "700 13px inherit", cursor: "pointer" }}>{role === r ? "● " : ""}{r.replace("_", " ")}</button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button onClick={() => setOpen(false)} style={{ padding: "11px 18px", borderRadius: 11, border: "1px solid var(--border)", background: "var(--surface)", cursor: "pointer", font: "700 14px inherit" }}>Cancel</button>
              <button onClick={async () => { await api("/api/v1/memberships", { method: "POST", body: JSON.stringify({ action: "invite", email, role }) }); setOpen(false); setToast("Invitation sent to " + email); load(); }} style={{ padding: "11px 18px", borderRadius: 11, border: "none", background: "var(--accent)", color: "#fff", font: "700 14px inherit", cursor: "pointer" }}>Send invitation</button>
            </div>
          </div>
        </div>
      )}
      {manage && (
        <div onClick={() => setManage(null)} style={{ position: "fixed", inset: 0, zIndex: 88, background: "rgba(8,10,14,.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 420, background: "var(--surface)", borderRadius: 16, padding: 24, border: "1px solid var(--border)" }}>
            <div style={{ fontSize: 17, fontWeight: 800 }}>{manage.name}</div>
            <div style={{ fontSize: 13, color: "var(--muted)", marginBottom: 18 }}>{manage.email}</div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <button onClick={async () => { await api("/api/v1/memberships", { method: "POST", body: JSON.stringify({ action: "remove", membershipId: manage.id }) }); setManage(null); setToast(manage.name + " removed from the workspace"); load(); }} style={{ padding: "11px 16px", borderRadius: 11, border: "1px solid var(--crit)", background: "transparent", color: "var(--crit)", font: "700 14px inherit", cursor: "pointer" }}>Remove member</button>
              <button onClick={() => setManage(null)} style={{ padding: "11px 18px", borderRadius: 11, border: "none", background: "var(--accent)", color: "#fff", font: "700 14px inherit", cursor: "pointer" }}>Done</button>
            </div>
          </div>
        </div>
      )}
      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", overflow: "hidden" }}>
        <div style={{ display: "grid", gridTemplateColumns: "2.2fr 1.3fr 1fr auto", gap: 12, padding: "12px 20px", borderBottom: "1px solid var(--border)", fontSize: 12, fontWeight: 800, color: "var(--muted)", textTransform: "uppercase" }}><div>Member</div><div>Role</div><div>Status</div><div /></div>
        {all.map((m) => (
          <div key={m.id || m.email} style={{ display: "grid", gridTemplateColumns: "2.2fr 1.3fr 1fr auto", gap: 12, alignItems: "center", padding: "14px 20px", borderBottom: "1px solid var(--border)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ width: 36, height: 36, borderRadius: "50%", background: "var(--accent-soft)", color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800 }}>{m.initial}</div>
              <div><div style={{ fontWeight: 700 }}>{m.name}</div><div style={{ fontSize: 12, color: "var(--muted)" }}>{m.email}</div></div>
            </div>
            <div><span style={{ fontSize: 12, fontWeight: 800, padding: "4px 11px", borderRadius: 20, background: "var(--info-soft)", color: "var(--info)" }}>{m.role}</span></div>
            <div><span style={{ fontSize: 12, fontWeight: 800, color: m.status === "Active" ? "var(--ok)" : "var(--warn)", background: m.status === "Active" ? "var(--ok-soft)" : "var(--warn-soft)", padding: "4px 11px", borderRadius: 20 }}>{m.status}</span></div>
            <button onClick={() => setManage(m)} style={{ padding: "8px 13px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--surface)", font: "700 13px inherit", cursor: "pointer" }}>Manage</button>
          </div>
        ))}
      </div>
    </div>
  );
}
