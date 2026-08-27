const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const REPORT_TYPES = ["health", "security", "expiration", "full"] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const FREQUENCIES = ["DAILY", "WEEKLY", "CUSTOM"] as const;
export type ReportFrequency = (typeof FREQUENCIES)[number];

export function isValidTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function partsInZone(date: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  });
  const map: Record<string, string> = {};
  for (const p of fmt.formatToParts(date)) {
    if (p.type !== "literal") map[p.type] = p.value;
  }
  const weekday = WEEKDAYS.indexOf(map.weekday);
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
    weekday: weekday >= 0 ? weekday : 0,
    dateKey: `${map.year}-${map.month}-${map.day}`,
  };
}

function utcForLocal(timeZone: string, year: number, month: number, day: number, hour: number, minute: number) {
  let guess = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
  for (let i = 0; i < 8; i++) {
    const p = partsInZone(guess, timeZone);
    const target = Date.UTC(year, month - 1, day, hour, minute);
    const actual = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    const delta = target - actual;
    if (delta === 0) return guess;
    guess = new Date(guess.getTime() + delta);
  }
  return guess;
}

function addDays(year: number, month: number, day: number, extra: number) {
  const d = new Date(Date.UTC(year, month - 1, day + extra));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

export function occurrenceKey(opts: { dateKey: string; hour: number; minute: number }) {
  return `${opts.dateKey}T${String(opts.hour).padStart(2, "0")}:${String(opts.minute).padStart(2, "0")}`;
}

export function computeNextRun(opts: {
  frequency: string;
  hour: number;
  minute: number;
  weekday?: number | null;
  intervalDays?: number | null;
  timezone: string;
  from?: Date;
  lastRunAt?: Date | null;
}): Date {
  const tz = isValidTimeZone(opts.timezone) ? opts.timezone : "UTC";
  const hour = Math.min(23, Math.max(0, Math.round(opts.hour)));
  const minute = Math.min(59, Math.max(0, Math.round(opts.minute)));
  const from = opts.from || new Date();
  const start = partsInZone(from, tz);

  const tryDay = (offset: number) => {
    const d = addDays(start.year, start.month, start.day, offset);
    const utc = utcForLocal(tz, d.year, d.month, d.day, hour, minute);
    return utc.getTime() > from.getTime() + 30_000 ? utc : null;
  };

  if (opts.frequency === "WEEKLY" || (opts.frequency === "CUSTOM" && opts.weekday != null && !opts.intervalDays)) {
    const want = opts.weekday == null ? start.weekday : Math.min(6, Math.max(0, opts.weekday));
    for (let i = 0; i <= 8; i++) {
      const d = addDays(start.year, start.month, start.day, i);
      const utc = utcForLocal(tz, d.year, d.month, d.day, hour, minute);
      const p = partsInZone(utc, tz);
      if (p.weekday === want && utc.getTime() > from.getTime() + 30_000) return utc;
    }
  }

  if (opts.frequency === "CUSTOM" && opts.intervalDays && opts.intervalDays >= 2) {
    const interval = Math.min(30, Math.max(2, opts.intervalDays));
    if (opts.lastRunAt) {
      const next = new Date(opts.lastRunAt.getTime() + interval * 86400000);
      const p = partsInZone(next, tz);
      const utc = utcForLocal(tz, p.year, p.month, p.day, hour, minute);
      if (utc.getTime() > from.getTime() + 30_000) return utc;
    }
    for (let i = 0; i <= interval + 1; i++) {
      const hit = tryDay(i);
      if (hit) return hit;
    }
  }

  for (let i = 0; i <= 2; i++) {
    const hit = tryDay(i);
    if (hit) return hit;
  }
  return new Date(from.getTime() + 86400000);
}

export function currentOccurrenceKey(timezone: string, hour: number, minute: number, at = new Date()) {
  const tz = isValidTimeZone(timezone) ? timezone : "UTC";
  const p = partsInZone(at, tz);
  return occurrenceKey({ dateKey: p.dateKey, hour, minute });
}

export function reportTypeLabel(type: string) {
  switch (type) {
    case "security":
      return "Security Report";
    case "expiration":
      return "Expiration Report";
    case "full":
      return "Full Website Health Report";
    default:
      return "Portfolio Health Summary";
  }
}

export function reportSubject(orgName: string, type: string, frequency?: string) {
  const label = reportTypeLabel(type);
  const prefix =
    frequency === "WEEKLY" ? "Weekly" : frequency === "DAILY" ? "Daily" : frequency === "CUSTOM" ? "Scheduled" : "Website";
  return `Web Solution — ${prefix} ${label} · ${orgName}`;
}

export const TIMEZONES = [
  "UTC",
  "Asia/Dhaka",
  "Asia/Kolkata",
  "Asia/Dubai",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Australia/Sydney",
];

export function formatClock(hour: number, minute: number, timezone: string) {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${timezone}`;
}

export function formatUtcInZone(date: Date | null | undefined, timezone: string) {
  if (!date) return null;
  const tz = isValidTimeZone(timezone) ? timezone : "UTC";
  const p = partsInZone(date, tz);
  return `${p.dateKey} ${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")} ${tz}`;
}

export function describeFrequency(opts: {
  frequency: string;
  hour: number;
  minute: number;
  weekday?: number | null;
  intervalDays?: number | null;
  timezone: string;
}) {
  const clock = formatClock(opts.hour, opts.minute, opts.timezone);
  if (opts.frequency === "WEEKLY") {
    const day = WEEKDAYS[Math.min(6, Math.max(0, opts.weekday ?? 1))] || "Mon";
    return `Weekly on ${day} at ${clock}`;
  }
  if (opts.frequency === "CUSTOM") {
    const n = Math.min(30, Math.max(2, opts.intervalDays || 7));
    return `Every ${n} days at ${clock}`;
  }
  return `Daily at ${clock}`;
}

export type ScheduleInput = {
  reportType: ReportType;
  frequency: ReportFrequency;
  hour: number;
  minute: number;
  weekday: number | null;
  intervalDays: number | null;
  timezone: string;
};

function fail(message: string): never {
  const err = new Error(message);
  err.name = "VALIDATION";
  throw err;
}

export function parseScheduleInput(raw: Record<string, unknown>, fallbackTz = "UTC"): ScheduleInput {
  const reportType = String(raw.reportType || "health");
  if (!REPORT_TYPES.includes(reportType as ReportType)) fail("Unsupported report type");
  const frequency = String(raw.frequency || "DAILY").toUpperCase();
  if (!FREQUENCIES.includes(frequency as ReportFrequency)) fail("Unsupported frequency");
  const hour = Number(raw.hour);
  const minute = Number(raw.minute ?? 0);
  if (!Number.isFinite(hour) || hour < 0 || hour > 23) fail("Hour must be between 0 and 23");
  if (!Number.isFinite(minute) || minute < 0 || minute > 59) fail("Minute must be between 0 and 59");
  const timezone = String(raw.timezone || fallbackTz);
  if (!isValidTimeZone(timezone)) fail("Invalid timezone");
  let weekday: number | null = raw.weekday == null || raw.weekday === "" ? null : Number(raw.weekday);
  let intervalDays: number | null = raw.intervalDays == null || raw.intervalDays === "" ? null : Number(raw.intervalDays);
  if (frequency === "WEEKLY") {
    if (weekday == null || !Number.isFinite(weekday) || weekday < 0 || weekday > 6) fail("Weekly schedules need a day of the week");
    intervalDays = null;
  } else if (frequency === "CUSTOM") {
    if (intervalDays == null || !Number.isFinite(intervalDays) || intervalDays < 2 || intervalDays > 30) {
      fail("Custom schedules must repeat every 2–30 days");
    }
    weekday = null;
  } else {
    weekday = null;
    intervalDays = null;
  }
  return {
    reportType: reportType as ReportType,
    frequency: frequency as ReportFrequency,
    hour: Math.round(hour),
    minute: Math.round(minute),
    weekday,
    intervalDays,
    timezone,
  };
}
