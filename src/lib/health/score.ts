import { prisma } from "../db";

export const DEFAULT_WEIGHTS = {
  availability: 25,
  security: 20,
  performance: 15,
  seo: 15,
  ssl: 10,
  domain: 5,
  email: 5,
  backup: 5,
};

export type CategoryScore = {
  key: keyof typeof DEFAULT_WEIGHTS;
  label: string;
  score: number;
  weight: number;
};

export function band(score: number | null) {
  if (score == null) return { label: "Not monitored", k: "gray" as const };
  if (score >= 90) return { label: "Excellent", k: "ok" as const };
  if (score >= 75) return { label: "Good, watch it", k: "warn" as const };
  if (score >= 50) return { label: "At risk", k: "imp" as const };
  return { label: "Critical", k: "crit" as const };
}

export function computeHealthScore(parts: CategoryScore[], criticalIncident: boolean) {
  const totalWeight = parts.reduce((s, p) => s + p.weight, 0) || 100;
  let raw = parts.reduce((s, p) => s + p.score * (p.weight / totalWeight), 0);
  if (criticalIncident) raw = Math.min(raw, 55);
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export async function weightsForOrg(organizationId: string) {
  const row = await prisma.healthWeightConfig.findUnique({ where: { organizationId } });
  return row
    ? {
        availability: row.availability,
        security: row.security,
        performance: row.performance,
        seo: row.seo,
        ssl: row.ssl,
        domain: row.domain,
        email: row.email,
        backup: row.backup,
      }
    : DEFAULT_WEIGHTS;
}

export function daysUntil(date: Date | null | undefined) {
  if (!date || Number.isNaN(date.getTime())) return null;
  return Math.ceil((date.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}

export function scoreFromDays(days: number | null, warnAt = 30, critAt = 7) {
  if (days == null) return 70;
  if (days < 0) return 10;
  if (days <= critAt) return 35;
  if (days <= warnAt) return 70;
  return 99;
}

export function boolScore(ok: boolean | null | undefined, fallback = 80) {
  if (ok == null) return fallback;
  return ok ? 99 : 30;
}
