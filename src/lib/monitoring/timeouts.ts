export const PROVIDER_TIMEOUT_MS = {
  http: 8_000,
  ssl: 8_000,
  dns: 5_000,
  rdap: 8_000,
  smtp: 6_000,
  pagespeed: 60_000,
  hostinger: 15_000,
} as const;

export type CheckState = "PASS" | "FAIL" | "UNKNOWN" | "TIMEOUT" | "NOT_CONFIGURED" | "NOT_APPLICABLE";

export class ProviderTimeoutError extends Error {
  readonly provider: string;
  readonly timeoutMs: number;
  constructor(provider: string, timeoutMs: number) {
    super(`${provider} timeout`);
    this.name = "ProviderTimeoutError";
    this.provider = provider;
    this.timeoutMs = timeoutMs;
  }
}

export function isTimeoutError(err: unknown) {
  return (
    err instanceof ProviderTimeoutError ||
    (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError" || /timeout/i.test(err.message)))
  );
}

export function anyAbortSignal(signals: AbortSignal[]) {
  if (typeof AbortSignal.any === "function") return AbortSignal.any(signals);
  const controller = new AbortController();
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort();
      break;
    }
    signal.addEventListener("abort", () => controller.abort(), { once: true });
  }
  return controller.signal;
}

export function withDeadline<T>(provider: string, timeoutMs: number, work: (signal: AbortSignal) => Promise<T>, onTimeout?: () => void): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      onTimeout?.();
      controller.abort();
      reject(new ProviderTimeoutError(provider, timeoutMs));
    }, timeoutMs);
  });
  return Promise.race([work(controller.signal), timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}
