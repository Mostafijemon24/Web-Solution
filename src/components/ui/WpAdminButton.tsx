"use client";

import { useState } from "react";
import { api } from "@/lib/client";

export async function openWpAdmin(websiteId: string) {
  const r = await api<{ url: string }>("/api/v1/websites/login", { method: "POST", body: JSON.stringify({ id: websiteId }) });
  if (!r.url) throw new Error("Could not create a WordPress login link");
  window.open(r.url, "_blank", "noopener,noreferrer");
}

export function WpAdminButton({
  websiteId,
  connected,
  compact,
}: {
  websiteId: string;
  connected?: boolean;
  compact?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  if (!connected) return null;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async (e) => {
        e.stopPropagation();
        setBusy(true);
        try {
          await openWpAdmin(websiteId);
        } catch (err) {
          window.alert(err instanceof Error ? err.message : "Could not open WordPress admin. Update the Web Solution plugin to 1.3.2+, then Send handshake now.");
        } finally {
          setBusy(false);
        }
      }}
      style={{
        flexShrink: 0,
        padding: compact ? "8px 12px" : "11px 14px",
        borderRadius: 11,
        border: "none",
        background: "var(--accent)",
        color: "#fff",
        font: compact ? "700 12px inherit" : "700 13px inherit",
        cursor: busy ? "wait" : "pointer",
      }}
    >
      {busy ? "Opening…" : "WP Admin"}
    </button>
  );
}
