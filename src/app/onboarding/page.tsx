"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { inputStyle, labelStyle, primaryBtn } from "@/lib/ui";

export default function OnboardingPage() {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const router = useRouter();
  return (
    <div id="app" style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--bg)", color: "var(--text)" }}>
      <div style={{ width: 420, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: 28, boxShadow: "var(--shadow)" }}>
        <h1 style={{ marginTop: 0 }}>Create a workspace</h1>
        <p style={{ color: "var(--muted)" }}>Organizations keep websites, team members, and billing isolated.</p>
        {error && <div style={{ color: "var(--crit)", fontWeight: 700 }}>{error}</div>}
        <label style={labelStyle}>Organization name</label>
        <input value={name} onChange={(e) => setName(e.target.value)} style={{ ...inputStyle, marginBottom: 16 }} />
        <button
          onClick={async () => {
            try {
              await api("/api/v1/organizations", { method: "POST", body: JSON.stringify({ name }) });
              router.push("/dashboard");
            } catch (e) {
              setError(e instanceof Error ? e.message : "Could not create workspace");
            }
          }}
          style={primaryBtn}
        >
          Continue
        </button>
      </div>
    </div>
  );
}
