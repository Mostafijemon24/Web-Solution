"use client";

export function StrengthBar({ password }: { password: string }) {
  let s = 0;
  if (password.length >= 8) s++;
  if (/[A-Z]/.test(password)) s++;
  if (/[a-z]/.test(password)) s++;
  if (/[0-9]/.test(password)) s++;
  if (/[^A-Za-z0-9]/.test(password)) s++;
  const map = [
    { label: "", c: "var(--border)" },
    { label: "Too short", c: "var(--crit)" },
    { label: "Weak", c: "var(--crit)" },
    { label: "Fair", c: "var(--imp)" },
    { label: "Good", c: "var(--warn)" },
    { label: "Strong", c: "var(--ok)" },
  ];
  const m = map[s];
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ height: 6, borderRadius: 6, background: "var(--surface-2)", overflow: "hidden" }}>
        <div
          style={{
            height: "100%",
            width: `${Math.max(12, (s / 5) * 100)}%`,
            background: m.c,
            borderRadius: 6,
            transition: "width .2s",
          }}
        />
      </div>
      <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 5 }}>
        8+ chars with upper, lower, number &amp; symbol · <span style={{ fontWeight: 700, color: m.c }}>{m.label}</span>
      </div>
    </div>
  );
}
