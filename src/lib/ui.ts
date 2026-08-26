export function navStyle(active: boolean) {
  return {
    display: "flex",
    alignItems: "center",
    gap: 12,
    width: "100%",
    padding: "10px 13px",
    borderRadius: 12,
    border: "none",
    cursor: "pointer",
    font: "600 14px inherit",
    textAlign: "left" as const,
    background: active ? "var(--accent-soft)" : "transparent",
    color: active ? "var(--accent)" : "var(--text)",
  };
}

export function chip(active: boolean): React.CSSProperties {
  return {
    padding: "8px 15px",
    borderRadius: 20,
    border: `1px solid ${active ? "var(--accent)" : "var(--border)"}`,
    background: active ? "var(--accent)" : "var(--surface)",
    color: active ? "#fff" : "var(--text)",
    font: "700 13px inherit",
    cursor: "pointer",
  };
}

export function tabStyle(active: boolean): React.CSSProperties {
  return {
    display: "flex",
    alignItems: "center",
    gap: 7,
    padding: "9px 15px",
    borderRadius: 11,
    border: `1px solid ${active ? "var(--accent)" : "var(--border)"}`,
    background: active ? "var(--accent-soft)" : "var(--surface)",
    color: active ? "var(--accent)" : "var(--text)",
    font: "700 13px inherit",
    cursor: "pointer",
  };
}

export function seg(active: boolean): React.CSSProperties {
  return {
    padding: "6px 13px",
    borderRadius: 8,
    border: "none",
    background: active ? "var(--surface)" : "transparent",
    color: active ? "var(--text)" : "var(--muted)",
    font: "700 13px inherit",
    cursor: "pointer",
    boxShadow: active ? "var(--shadow)" : "none",
  };
}

export function kColor(k: string) {
  return `var(--${k})`;
}
export function kSoft(k: string) {
  return `var(--${k}-soft)`;
}

export const card: React.CSSProperties = {
  background: "var(--surface)",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius)",
  boxShadow: "var(--shadow)",
};

export const primaryBtn: React.CSSProperties = {
  padding: "13px",
  border: "none",
  borderRadius: 12,
  background: "var(--accent)",
  color: "#fff",
  fontWeight: 700,
  fontSize: 15,
  cursor: "pointer",
  width: "100%",
};

export const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "12px 14px",
  border: "1px solid var(--border)",
  borderRadius: 12,
  background: "var(--surface-2)",
  color: "var(--text)",
  font: "inherit",
};

export const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: 13,
  fontWeight: 700,
  color: "var(--muted)",
  marginBottom: 6,
};
