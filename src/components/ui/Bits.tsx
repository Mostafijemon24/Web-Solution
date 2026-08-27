"use client";

export function Gauge({ value, color, size = 210 }: { value: number; color: string; size?: number }) {
  return (
    <div style={{ position: "relative", width: size, maxWidth: "100%", margin: "0 auto" }}>
      <svg viewBox="0 0 200 118" style={{ width: "100%", overflow: "visible" }}>
        <path d="M18 106 A82 82 0 0 1 182 106" fill="none" stroke="var(--surface-2)" strokeWidth="17" strokeLinecap="round" />
        <path d="M18 106 A82 82 0 0 1 182 106" fill="none" stroke={color} strokeWidth="17" strokeLinecap="round" pathLength={100} strokeDasharray={`${value} 100`} />
      </svg>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 6, textAlign: "center" }}>
        <div style={{ fontSize: 44, fontWeight: 800, lineHeight: 1, color }}>{value}</div>
        <div style={{ fontSize: 13, fontWeight: 700, color: "var(--muted)" }}>out of 100</div>
      </div>
    </div>
  );
}

export function StatCard({ label, value, color, hint, onClick }: { label: string; value: number | string; color: string; hint: string; onClick?: () => void }) {
  return (
    <button onClick={onClick} style={{ textAlign: "left", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", padding: 18, cursor: onClick ? "pointer" : "default", color: "var(--text)", whiteSpace: "normal", minWidth: 0, overflow: "hidden" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 800, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em", lineHeight: 1.3 }}>{label}</span>
        <span style={{ width: 11, height: 11, borderRadius: "50%", background: color, flexShrink: 0 }} />
      </div>
      <div style={{ fontSize: 40, fontWeight: 800, lineHeight: 1, color }}>{value}</div>
      <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 6, lineHeight: 1.35 }}>{hint}</div>
    </button>
  );
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div style={{ textAlign: "center", padding: "70px 20px", color: "var(--muted)" }}>
      <div style={{ fontSize: 40, marginBottom: 10 }}>🔍</div>
      <div style={{ fontSize: 18, fontWeight: 700, color: "var(--text)" }}>{title}</div>
      <div style={{ marginTop: 6 }}>{body}</div>
    </div>
  );
}

export function PageHead({ title, sub, tour }: { title: string; sub: string; tour?: string }) {
  return (
    <div>
      <h1 data-tour={tour} style={{ margin: 0, fontSize: 28, fontWeight: 800, letterSpacing: "-.02em" }}>{title}</h1>
      <p style={{ margin: "6px 0 0", color: "var(--muted)", fontSize: 15 }}>{sub}</p>
    </div>
  );
}

export function Badge({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <span style={{ fontSize: 12, fontWeight: 800, color: `var(--${k})`, background: `var(--${k}-soft)`, padding: "4px 11px", borderRadius: 20 }}>
      {children}
    </span>
  );
}
