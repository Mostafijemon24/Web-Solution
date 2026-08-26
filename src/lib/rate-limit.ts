const buckets = new Map<string, { n: number; reset: number }>();

export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const cur = buckets.get(key);
  if (!cur || cur.reset < now) {
    buckets.set(key, { n: 1, reset: now + windowMs });
    return { ok: true, remaining: limit - 1 };
  }
  if (cur.n >= limit) return { ok: false, remaining: 0, retryAt: cur.reset };
  cur.n += 1;
  return { ok: true, remaining: limit - cur.n };
}

export function rateLimitOrThrow(key: string, limit: number, windowMs: number) {
  const r = rateLimit(key, limit, windowMs);
  if (!r.ok) {
    const err = new Error("Too many attempts. Please wait and try again.");
    (err as Error & { status?: number }).status = 429;
    throw Object.assign(err, { name: "HttpError" });
  }
  return r;
}
