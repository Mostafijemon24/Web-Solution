export type UptimeDecision = "none" | "offline" | "recovered";

export function consecutiveUptimeDecision(
  previousFail: number,
  previousOk: number,
  thisOk: boolean,
  failThreshold = 3,
  recoverThreshold = 3,
): { consecutiveFail: number; consecutiveOk: number; decision: UptimeDecision } {
  if (thisOk) {
    const consecutiveOk = previousOk + 1;
    return {
      consecutiveFail: 0,
      consecutiveOk,
      decision: consecutiveOk >= recoverThreshold && previousFail > 0 ? "recovered" : consecutiveOk >= recoverThreshold ? "recovered" : "none",
    };
  }
  const consecutiveFail = previousFail + 1;
  return {
    consecutiveFail,
    consecutiveOk: 0,
    decision: consecutiveFail >= failThreshold ? "offline" : "none",
  };
}

/** Recovery only after enough successes following a down state. */
export function uptimeAfterCheck(opts: {
  consecutiveFail: number;
  consecutiveOk: number;
  currentlyDown: boolean;
  thisOk: boolean;
  failThreshold?: number;
  recoverThreshold?: number;
}): { consecutiveFail: number; consecutiveOk: number; decision: UptimeDecision; currentlyDown: boolean } {
  const failThreshold = opts.failThreshold ?? 3;
  const recoverThreshold = opts.recoverThreshold ?? 3;
  if (opts.thisOk) {
    const consecutiveOk = opts.consecutiveOk + 1;
    const recovered = opts.currentlyDown && consecutiveOk >= recoverThreshold;
    return {
      consecutiveFail: 0,
      consecutiveOk,
      currentlyDown: recovered ? false : opts.currentlyDown,
      decision: recovered ? "recovered" : "none",
    };
  }
  const consecutiveFail = opts.consecutiveFail + 1;
  const offline = !opts.currentlyDown && consecutiveFail >= failThreshold;
  return {
    consecutiveFail,
    consecutiveOk: 0,
    currentlyDown: opts.currentlyDown || offline,
    decision: offline ? "offline" : "none",
  };
}

export type RedirectHop = { status: number; location: string | null; url: string };

export function classifyRedirectChain(opts: {
  originalUrl: string;
  hops: RedirectHop[];
  finalUrl: string;
  maxHops?: number;
}) {
  const maxHops = opts.maxHops ?? 8;
  const loop = new Set<string>();
  for (const hop of opts.hops) {
    const key = hop.url.replace(/\/$/, "");
    if (loop.has(key)) return { kind: "loop" as const, suspicious: true, external: false, httpToHttps: false, wwwShift: false };
    loop.add(key);
  }
  if (opts.hops.length >= maxHops) return { kind: "too_many" as const, suspicious: true, external: false, httpToHttps: false, wwwShift: false };

  const orig = safeUrl(opts.originalUrl);
  const final = safeUrl(opts.finalUrl);
  if (!orig || !final) return { kind: "invalid" as const, suspicious: false, external: false, httpToHttps: false, wwwShift: false };

  const httpToHttps = orig.protocol === "http:" && final.protocol === "https:" && stripWww(orig.hostname) === stripWww(final.hostname);
  const wwwShift =
    stripWww(orig.hostname) === stripWww(final.hostname) && orig.hostname !== final.hostname;
  const sameRegistrable = stripWww(orig.hostname) === stripWww(final.hostname);
  const external = !sameRegistrable;

  if (external) return { kind: "external" as const, suspicious: true, external: true, httpToHttps, wwwShift };
  if (httpToHttps || wwwShift) return { kind: "canonical" as const, suspicious: false, external: false, httpToHttps, wwwShift };
  if (orig.href.replace(/\/$/, "") !== final.href.replace(/\/$/, "") && opts.hops.some((h) => h.status >= 300 && h.status < 400)) {
    return { kind: "path" as const, suspicious: false, external: false, httpToHttps, wwwShift };
  }
  return { kind: "none" as const, suspicious: false, external: false, httpToHttps, wwwShift };
}

function safeUrl(v: string) {
  try {
    return new URL(v.startsWith("http") ? v : `https://${v}`);
  } catch {
    return null;
  }
}

export function stripWww(host: string) {
  return host.replace(/^www\./i, "").toLowerCase();
}

export function hostnameOf(url: string) {
  return safeUrl(url)?.hostname || url;
}

export function expectedHostOf(url: string) {
  return stripWww(hostnameOf(url));
}

export type SslBand = "expired" | "critical" | "warning" | "healthy" | "unknown" | "invalid";

/** True when hostname is covered by a cert CN or SAN, including `*.example.com`. */
export function hostMatchesCertificate(host: string, altNames: string, commonName?: string | null): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (!h) return false;
  const names = [
    ...(commonName ? [commonName] : []),
    ...altNames.split(/,\s*/).map((s) => s.replace(/^DNS:/i, "").trim()),
  ]
    .map((n) => n.toLowerCase().replace(/\.$/, ""))
    .filter(Boolean);
  return names.some((name) => {
    if (name === h) return true;
    if (!name.startsWith("*.")) return false;
    const suffix = name.slice(1);
    if (!h.endsWith(suffix)) return false;
    const prefix = h.slice(0, h.length - suffix.length);
    return prefix.length > 0 && !prefix.includes(".");
  });
}

export function classifySsl(opts: {
  daysRemaining: number | null;
  valid?: boolean;
  mismatch?: boolean;
  warnDays?: number;
  critDays?: number;
}): { band: SslBand; severity: "CRITICAL" | "WARNING" | "INFO" | null } {
  if (opts.mismatch || opts.valid === false) return { band: "invalid", severity: "CRITICAL" };
  if (opts.daysRemaining == null) return { band: "unknown", severity: null };
  if (opts.daysRemaining < 0) return { band: "expired", severity: "CRITICAL" };
  if (opts.daysRemaining <= (opts.critDays ?? 7)) return { band: "critical", severity: "CRITICAL" };
  if (opts.daysRemaining <= (opts.warnDays ?? 30)) return { band: "warning", severity: "WARNING" };
  return { band: "healthy", severity: null };
}

export type DomainBand = "expired" | "critical" | "warning" | "healthy" | "unverified";

export function classifyDomainExpiry(opts: {
  daysRemaining: number | null;
  rdapOk: boolean;
  warnDays?: number;
  critDays?: number;
}): { band: DomainBand; severity: "CRITICAL" | "WARNING" | "IMPORTANT" | null } {
  if (!opts.rdapOk && opts.daysRemaining == null) return { band: "unverified", severity: null };
  if (opts.daysRemaining == null) return { band: "unverified", severity: null };
  if (opts.daysRemaining < 0) return { band: "expired", severity: "CRITICAL" };
  if (opts.daysRemaining <= (opts.critDays ?? 7)) return { band: "critical", severity: "CRITICAL" };
  if (opts.daysRemaining <= (opts.warnDays ?? 30)) return { band: "warning", severity: "WARNING" };
  return { band: "healthy", severity: null };
}

export function hostingAlertSlot(daysRemaining: number | null) {
  if (daysRemaining == null) return null;
  if (daysRemaining < 0) return "expired";
  if (daysRemaining <= 1) return "1";
  if (daysRemaining <= 3) return "3";
  if (daysRemaining <= 7) return "7";
  if (daysRemaining <= 14) return "14";
  if (daysRemaining <= 30) return "30";
  return null;
}

export function classifySmtp(opts: {
  mxCount: number;
  smtpConnectOk: boolean | null;
  credentialsConfigured: boolean;
  authOk: boolean | null;
}) {
  return {
    mx: opts.mxCount > 0 ? ("healthy" as const) : ("missing" as const),
    smtp:
      opts.smtpConnectOk === true
        ? ("connected" as const)
        : opts.smtpConnectOk === false
          ? ("failed" as const)
          : ("not_configured" as const),
    delivery: opts.credentialsConfigured
      ? opts.authOk === true
        ? ("ok" as const)
        : opts.authOk === false
          ? ("failed" as const)
          : ("not_tested" as const)
      : ("not_configured" as const),
  };
}

export function isElevatedRole(role: string) {
  return /(^|,)\s*(administrator|super.?admin|admin)\s*(,|$)/i.test(role);
}

export function roleEscalation(prev: string, next: string) {
  const wasAdmin = isElevatedRole(prev);
  const nowAdmin = isElevatedRole(next);
  if (!wasAdmin && nowAdmin) return "NEW_ADMIN";
  const rank = (r: string) => {
    const x = r.toLowerCase();
    if (/administrator|super/.test(x)) return 5;
    if (/editor/.test(x)) return 4;
    if (/author/.test(x)) return 3;
    if (/contributor/.test(x)) return 2;
    return 1;
  };
  return rank(next) > rank(prev) ? "ESCALATION" : null;
}

export function bruteForceTriggered(failed: number, threshold: number) {
  return failed >= threshold;
}

export function loginRisk(opts: {
  type: string;
  failedInWindow: number;
  newIp: boolean;
  followedFailures: boolean;
}): { risk: "Low" | "Medium" | "High" | "Critical"; reasons: string[] } {
  const reasons: string[] = [];
  if (opts.type === "Failed") reasons.push("Failed login");
  if (opts.newIp) reasons.push("New IP");
  if (opts.followedFailures) reasons.push("Success after failures");
  if (opts.failedInWindow >= 50) return { risk: "Critical", reasons };
  if (opts.failedInWindow >= 10 || opts.followedFailures) return { risk: "High", reasons };
  if (opts.newIp && opts.type === "Success") return { risk: "Medium", reasons };
  if (opts.type === "Failed") return { risk: "Medium", reasons };
  return { risk: "Low", reasons };
}

export function classifyFilePath(path: string): "critical" | "suspicious" | "unknown" {
  if (/wp-config|\.htaccess|wp-admin\/|wp-includes\//i.test(path)) return "critical";
  if (/mu-plugins|uploads\/.+\.php/i.test(path)) return "suspicious";
  return "unknown";
}

export function replayTooOld(ts: number, now = Date.now(), windowMs = 5 * 60 * 1000) {
  return Math.abs(now - ts) > windowMs;
}

export function dnsRecordsEqual(a: unknown, b: unknown) {
  return JSON.stringify(normalizeDns(a)) === JSON.stringify(normalizeDns(b));
}

function normalizeDns(v: unknown) {
  if (!v || typeof v !== "object") return {};
  const o = v as Record<string, unknown>;
  const sort = (x: unknown) => (Array.isArray(x) ? [...x].map(String).sort() : x);
  return {
    A: sort(o.A),
    AAAA: sort(o.AAAA),
    CNAME: sort(o.CNAME),
    MX: sort(o.MX),
    NS: sort(o.NS),
    TXT: sort(o.TXT),
  };
}

export function httpErrorKind(err: unknown, status = 0): string {
  const msg = err instanceof Error ? err.message : String(err || "");
  if (/abort|timeout/i.test(msg)) return "timeout";
  if (/ENOTFOUND|getaddrinfo|dns/i.test(msg)) return "dns";
  if (/ECONNREFUSED|ECONNRESET|fetch failed/i.test(msg)) return "connection";
  if (/certificate|TLS|SSL|UNABLE_TO_VERIFY/i.test(msg)) return "tls";
  if (status >= 500) return "5xx";
  if (status >= 400) return "4xx";
  if (status >= 300) return "3xx";
  if (status === 0) return "connection";
  return "ok";
}
