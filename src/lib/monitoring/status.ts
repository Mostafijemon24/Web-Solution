export type MetricState = "healthy" | "warning" | "critical" | "unknown" | "not_configured" | "stale" | "failed";

export function freshness(lastChecked: Date | null | undefined, maxAgeMs: number): "fresh" | "stale" | "never" {
  if (!lastChecked) return "never";
  return Date.now() - lastChecked.getTime() > maxAgeMs ? "stale" : "fresh";
}

export function displayStatus(opts: {
  configured: boolean;
  lastChecked?: Date | null;
  ok?: boolean | null;
  maxAgeMs?: number;
  warning?: boolean;
}): { state: MetricState; label: string; k: string } {
  if (!opts.configured) return { state: "not_configured", label: "Not configured", k: "gray" };
  const fresh = freshness(opts.lastChecked, opts.maxAgeMs ?? 30 * 60 * 1000);
  if (fresh === "never") return { state: "unknown", label: "Unknown", k: "gray" };
  if (fresh === "stale") return { state: "stale", label: "Stale data", k: "warn" };
  if (opts.ok === false) return { state: "failed", label: "Failed", k: "crit" };
  if (opts.ok === null) return { state: "unknown", label: "Unknown", k: "gray" };
  if (opts.warning) return { state: "warning", label: "Attention", k: "warn" };
  return { state: "healthy", label: "Healthy", k: "ok" };
}

export function agentDisplay(opts: {
  status: string;
  lastHeartbeatAt?: Date | null;
  handshakeAt?: Date | null;
  staleMinutes?: number;
}): { state: MetricState; label: string; k: string } {
  const staleMs = (opts.staleMinutes ?? 15) * 60 * 1000;
  if (opts.status === "AUTH_FAILED") return { state: "failed", label: "Authentication Failed", k: "crit" };
  if (opts.status === "DISCONNECTED") return { state: "failed", label: "Disconnected", k: "crit" };
  const seen = Boolean(opts.lastHeartbeatAt || opts.handshakeAt);
  if (!seen) {
    return { state: "not_configured", label: "Not Connected", k: "gray" };
  }
  if (opts.status === "OUTDATED") return { state: "warning", label: "Agent Outdated", k: "warn" };
  if (freshness(opts.lastHeartbeatAt, staleMs) === "stale" || freshness(opts.lastHeartbeatAt, staleMs) === "never" || opts.status === "STALE") {
    return { state: "stale", label: "No Recent Heartbeat", k: "warn" };
  }
  if (opts.status === "DEGRADED") return { state: "warning", label: "Degraded", k: "warn" };
  return { state: "healthy", label: "Connected", k: "ok" };
}

export function timeAgo(d: Date | null | undefined) {
  if (!d) return "Never";
  const s = Math.max(1, Math.round((Date.now() - d.getTime()) / 1000));
  if (s < 60) return `${s} sec ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr ago`;
  const days = Math.round(h / 24);
  return days === 1 ? "Yesterday" : `${days} days ago`;
}
