import { env } from "../env";
import { prisma } from "../db";
import { hmacSign, safeEqual } from "../crypto";
import { readCreds, replaceCreds, STATUS, writeCreds } from "./secrets";

const GSC_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const GA_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
const OPENID = "openid email profile";

export const GOOGLE_INTEGRATION_KEYS = ["gsc", "ga4", "smtp"] as const;
export type GoogleIntegrationKey = (typeof GOOGLE_INTEGRATION_KEYS)[number];

export function googleLoginConfigured() {
  return Boolean(env().GOOGLE_CLIENT_ID && env().GOOGLE_CLIENT_SECRET);
}

export function isGoogleIntegrationKey(key: string): key is GoogleIntegrationKey {
  return (GOOGLE_INTEGRATION_KEYS as readonly string[]).includes(key);
}

export function scopesFor(key: GoogleIntegrationKey) {
  if (key === "gsc") return `${OPENID} ${GSC_SCOPE}`;
  if (key === "ga4") return `${OPENID} ${GA_SCOPE}`;
  return `${OPENID} ${GMAIL_SEND_SCOPE}`;
}

export function oauthState(organizationId: string, key: string) {
  const payload = Buffer.from(JSON.stringify({ organizationId, key, exp: Date.now() + 15 * 60 * 1000 })).toString("base64url");
  return `${payload}.${hmacSign(payload)}`;
}

export function parseOAuthState(state: string): { organizationId: string; key: GoogleIntegrationKey } | null {
  const [payload, sig] = state.split(".");
  if (!payload || !sig || !safeEqual(hmacSign(payload), sig)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as { organizationId: string; key: string; exp: number };
    if (data.exp < Date.now()) return null;
    if (!isGoogleIntegrationKey(data.key)) return null;
    return { organizationId: data.organizationId, key: data.key };
  } catch {
    return null;
  }
}

export function googleAuthUrl(organizationId: string, key: GoogleIntegrationKey) {
  const e = env();
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.searchParams.set("client_id", e.GOOGLE_CLIENT_ID);
  u.searchParams.set("redirect_uri", `${e.APP_URL}/api/v1/integrations/google/callback`);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", scopesFor(key));
  u.searchParams.set("access_type", "offline");
  u.searchParams.set("prompt", "consent");
  u.searchParams.set("state", oauthState(organizationId, key));
  return u.toString();
}

async function exchangeCode(code: string) {
  const e = env();
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: e.GOOGLE_CLIENT_ID,
      client_secret: e.GOOGLE_CLIENT_SECRET,
      redirect_uri: `${e.APP_URL}/api/v1/integrations/google/callback`,
      grant_type: "authorization_code",
    }),
  });
  return (await tokenRes.json()) as { access_token?: string; refresh_token?: string; error?: string; error_description?: string };
}

export async function refreshAccess(organizationId: string, key: "gsc" | "ga4") {
  const creds = await readCreds(organizationId, key);
  if (!creds.refreshToken) throw new Error("Reauthorization Required");
  const e = env();
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: creds.refreshToken,
      client_id: e.GOOGLE_CLIENT_ID,
      client_secret: e.GOOGLE_CLIENT_SECRET,
      grant_type: "refresh_token",
    }),
  });
  const tokens = (await tokenRes.json()) as { access_token?: string; error?: string };
  if (!tokens.access_token) {
    await prisma.integration.update({
      where: { organizationId_key: { organizationId, key } },
      data: { status: STATUS.REAUTH, lastError: tokens.error || "Google token expired" },
    });
    throw new Error("Reauthorization Required");
  }
  return tokens.access_token;
}

async function googleEmail(access: string) {
  const res = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", { headers: { Authorization: `Bearer ${access}` } });
  if (!res.ok) return "";
  const data = (await res.json()) as { email?: string };
  return data.email || "";
}

async function completeGmailConnect(
  organizationId: string,
  tokens: { access_token: string; refresh_token?: string },
) {
  const refreshToken = tokens.refresh_token || (await readCreds(organizationId, "smtp")).refreshToken || "";
  if (!refreshToken) {
    await prisma.integration.update({
      where: { organizationId_key: { organizationId, key: "smtp" } },
      data: { status: STATUS.ERROR, lastError: "Google did not return a refresh token. Reconnect and grant offline access." },
    });
    return { ok: false as const, detail: "Google did not return a refresh token. Reconnect and grant offline access.", resources: [] };
  }
  const email = await googleEmail(tokens.access_token);
  if (!email) {
    await prisma.integration.update({
      where: { organizationId_key: { organizationId, key: "smtp" } },
      data: { status: STATUS.ERROR, lastError: "Google did not return the Gmail address." },
    });
    return { ok: false as const, detail: "Google did not return the Gmail address.", resources: [] };
  }
  await replaceCreds(organizationId, "smtp", {
    authType: "google",
    host: "smtp.gmail.com",
    port: "465",
    secure: "true",
    user: email,
    from: email,
    refreshToken,
  });
  await prisma.integration.update({
    where: { organizationId_key: { organizationId, key: "smtp" } },
    data: {
      status: STATUS.CONNECTING,
      lastTestAt: new Date(),
      lastError: null,
      configJson: { authType: "google", host: "smtp.gmail.com", from: email, user: "configured" },
    },
  });
  return { ok: true as const, resources: [] as { id: string; name: string }[] };
}

export async function completeGoogleConnect(organizationId: string, key: GoogleIntegrationKey, code: string) {
  const tokens = await exchangeCode(code);
  if (!tokens.access_token) {
    await prisma.integration.update({
      where: { organizationId_key: { organizationId, key } },
      data: { status: STATUS.ERROR, lastError: tokens.error_description || tokens.error || "Google authorization failed" },
    });
    return { ok: false, detail: tokens.error_description || "Google authorization failed" };
  }
  if (key === "smtp") {
    return completeGmailConnect(organizationId, { access_token: tokens.access_token, refresh_token: tokens.refresh_token });
  }
  await writeCreds(organizationId, key, {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || (await readCreds(organizationId, key)).refreshToken || "",
  });
  const resources = key === "gsc" ? await listGscSites(tokens.access_token) : await listGa4Properties(tokens.access_token);
  await prisma.integration.update({
    where: { organizationId_key: { organizationId, key } },
    data: {
      status: resources.length ? STATUS.CONNECTING : STATUS.ERROR,
      lastTestAt: new Date(),
      lastError: resources.length ? null : `No ${key === "gsc" ? "Search Console" : "Analytics"} properties found`,
      configJson: { resources },
    },
  });
  return { ok: true, resources };
}

export async function listGscSites(access: string) {
  const res = await fetch("https://www.googleapis.com/webmasters/v3/sites", { headers: { Authorization: `Bearer ${access}` } });
  if (!res.ok) throw new Error(`Search Console ${res.status}`);
  const data = (await res.json()) as { siteEntry?: { siteUrl: string; permissionLevel?: string }[] };
  return (data.siteEntry || []).map((s) => ({ id: s.siteUrl, name: s.siteUrl }));
}

export async function listGa4Properties(access: string) {
  const res = await fetch("https://analyticsadmin.googleapis.com/v1beta/accountSummaries", { headers: { Authorization: `Bearer ${access}` } });
  if (!res.ok) throw new Error(`Analytics Admin ${res.status}`);
  const data = (await res.json()) as {
    accountSummaries?: { displayName?: string; propertySummaries?: { property: string; displayName?: string }[] }[];
  };
  const out: { id: string; name: string }[] = [];
  for (const a of data.accountSummaries || []) {
    for (const p of a.propertySummaries || []) {
      out.push({ id: p.property, name: `${a.displayName || "Account"} / ${p.displayName || p.property}` });
    }
  }
  return out;
}

export async function selectGoogleResource(organizationId: string, key: "gsc" | "ga4", resourceId: string) {
  try {
    const access = await refreshAccess(organizationId, key);
    if (key === "gsc") {
      const probe = await fetchGsc(access, resourceId);
      await prisma.integration.update({
        where: { organizationId_key: { organizationId, key } },
        data: {
          selectedResource: resourceId,
          status: STATUS.HEALTHY,
          lastVerifiedAt: new Date(),
          lastSyncAt: new Date(),
          lastError: null,
        },
      });
      return { ok: true, sample: probe };
    }
    const probe = await fetchGa4(access, resourceId);
    await prisma.integration.update({
      where: { organizationId_key: { organizationId, key } },
      data: {
        selectedResource: resourceId,
        status: STATUS.HEALTHY,
        lastVerifiedAt: new Date(),
        lastSyncAt: new Date(),
        lastError: null,
      },
    });
    return { ok: true, sample: probe };
  } catch (err) {
    const detail = err instanceof Error ? err.message.slice(0, 280) : "Google property verification failed";
    await prisma.integration.update({
      where: { organizationId_key: { organizationId, key } },
      data: { status: STATUS.ERROR, lastError: detail, lastTestAt: new Date() },
    });
    return { ok: false, detail };
  }
}

export async function fetchGsc(access: string, siteUrl: string) {
  const end = new Date();
  const start = new Date(Date.now() - 7 * 86400000);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  const headers = { Authorization: `Bearer ${access}`, "Content-Type": "application/json" };
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
  const range = { startDate: fmt(start), endDate: fmt(end) };
  const totalsRes = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(range),
  });
  if (!totalsRes.ok) throw new Error(`Search Console query ${totalsRes.status}`);
  const totals = (await totalsRes.json()) as {
    rows?: { clicks?: number; impressions?: number; ctr?: number; position?: number }[];
  };
  const aggregate = totals.rows?.[0] || {};
  const queryRes = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({ ...range, dimensions: ["query"], rowLimit: 25 }),
  });
  const queryData = queryRes.ok
    ? ((await queryRes.json()) as { rows?: { keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number }[] })
    : { rows: [] };
  const clicks = aggregate.clicks ?? 0;
  const impressions = aggregate.impressions ?? 0;
  return {
    clicks,
    impressions,
    ctr: aggregate.ctr ?? (impressions ? clicks / impressions : 0),
    position: aggregate.position ?? null,
    queries: queryData.rows || [],
  };
}

export async function fetchGa4(access: string, property: string) {
  const id = property.startsWith("properties/") ? property : `properties/${property}`;
  const headers = { Authorization: `Bearer ${access}`, "Content-Type": "application/json" };
  const totalsRes = await fetch(`https://analyticsdata.googleapis.com/v1beta/${id}:runReport`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      dateRanges: [{ startDate: "7daysAgo", endDate: "today" }],
      metrics: [{ name: "activeUsers" }, { name: "sessions" }, { name: "engagementRate" }, { name: "organicGoogleSearchClicks" }],
    }),
  });
  if (!totalsRes.ok) throw new Error(`Analytics Data ${totalsRes.status}`);
  const totals = (await totalsRes.json()) as {
    rows?: { metricValues?: { value?: string }[] }[];
  };
  const t = totals.rows?.[0]?.metricValues || [];
  const users = Number(t[0]?.value || 0);
  const sessions = Number(t[1]?.value || 0);
  const engagement = Number(t[2]?.value || 0);
  const channelRes = await fetch(`https://analyticsdata.googleapis.com/v1beta/${id}:runReport`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      dateRanges: [{ startDate: "7daysAgo", endDate: "today" }],
      metrics: [{ name: "sessions" }],
      dimensions: [{ name: "sessionDefaultChannelGroup" }],
    }),
  });
  const channelData = channelRes.ok
    ? ((await channelRes.json()) as { rows?: { dimensionValues?: { value?: string }[]; metricValues?: { value?: string }[] }[] })
    : { rows: [] };
  let organic = Number(t[3]?.value || 0);
  const traffic: { channel: string; sessions: number }[] = [];
  for (const row of channelData.rows || []) {
    const channel = row.dimensionValues?.[0]?.value || "Unknown";
    const count = Number(row.metricValues?.[0]?.value || 0);
    traffic.push({ channel, sessions: count });
    if (/organic/i.test(channel) && !t[3]?.value) organic += count;
  }
  return { users, sessions, organic, engagement, traffic, payload: { totals, channels: channelData } };
}

export function detectTrafficAnomaly(prev: { users?: number | null; sessions?: number | null; organic?: number | null }, next: { users: number; sessions: number; organic: number }, dropPct = 50, spikePct = 300) {
  const pct = (a?: number | null, b?: number) => {
    if (a == null || a === 0 || b == null) return null;
    return ((b - a) / a) * 100;
  };
  const sessionChange = pct(prev.sessions, next.sessions);
  if (sessionChange == null) return null;
  if (sessionChange <= -dropPct) return { kind: "drop", severity: sessionChange <= -80 ? "CRITICAL" : "WARNING", baseline: prev.sessions, detected: next.sessions, difference: sessionChange };
  if (sessionChange >= spikePct) return { kind: "spike", severity: "WARNING", baseline: prev.sessions, detected: next.sessions, difference: sessionChange };
  const organicChange = pct(prev.organic, next.organic);
  if (organicChange != null && organicChange <= -dropPct) return { kind: "organic-drop", severity: "WARNING", baseline: prev.organic, detected: next.organic, difference: organicChange };
  return null;
}
