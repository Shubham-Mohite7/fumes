import type { Period, Projection } from "./types.js";

export interface DailyPoint {
  /** UTC date, YYYY-MM-DD */
  day: string;
  value: number;
}

export interface ProjectInput {
  used: number;
  limit: number | null;
  daily: DailyPoint[];
  now: Date;
  periodEnd: Date | null;
  period: Period;
  aggregate: "sum" | "level";
  windowDays?: number;
}

export interface ProjectOutput {
  projection: Projection;
  pacePerDay: number | null;
}

const DAY_MS = 86_400_000;

export function dayIndex(day: string): number {
  return Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
}

export function utcDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function result(kind: Projection["kind"], text: string, pacePerDay: number | null, days: number | null = null): ProjectOutput {
  return { projection: { kind, days, text }, pacePerDay };
}

/** Linear pace over the last `windowDays` of daily data. */
export function pace(daily: DailyPoint[], now: Date, windowDays: number, aggregate: "sum" | "level"): { perDay: number; distinctDays: number } | null {
  const today = dayIndex(utcDay(now));
  const windowStart = today - windowDays + 1;
  const byDay = new Map<number, number>();
  for (const p of daily) {
    const i = dayIndex(p.day);
    if (Number.isNaN(i) || i > today) continue;
    byDay.set(i, (byDay.get(i) ?? 0) + p.value);
  }
  const all = [...byDay.keys()].sort((a, b) => a - b);
  const inWindow = all.filter((i) => i >= windowStart);
  if (inWindow.length < 2) return null;

  const first = inWindow[0]!;
  const last = inWindow[inWindow.length - 1]!;
  if (aggregate === "level") {
    const perDay = (byDay.get(last)! - byDay.get(first)!) / (last - first);
    return { perDay, distinctDays: inWindow.length };
  }
  // Providers omit days with no usage, so a missing day inside the span counts as zero.
  const earliestEver = all[0]!;
  const spanStart = Math.max(windowStart, earliestEver);
  const spanDays = last - spanStart + 1;
  const total = inWindow.reduce((s, i) => s + byDay.get(i)!, 0);
  return { perDay: total / spanDays, distinctDays: inWindow.length };
}

export function projectMeter(input: ProjectInput): ProjectOutput {
  const windowDays = input.windowDays ?? 7;
  const { used, limit, now, periodEnd } = input;
  const p = pace(input.daily, now, windowDays, input.aggregate);
  const perDay = p ? p.perDay : null;

  if (limit === null) return result("unknown", "limit unknown", perDay);
  if (used >= limit) return result("over", "over the free limit", perDay);
  if (input.period === "day") return result("resets", "resets 00:00 UTC", perDay);
  if (used === 0) return result("fine", "fine", 0);
  if (!p) return result("insufficient", "needs 2+ days of data", null);
  if (p.perDay <= 0) return result("fine", "fine", p.perDay);

  const daysToFull = (limit - used) / p.perDay;
  if (periodEnd && now.getTime() + daysToFull * DAY_MS >= periodEnd.getTime()) {
    return result("resets", "resets at period end", p.perDay, Math.round(daysToFull * 10) / 10);
  }
  if (daysToFull < 1) return result("full", "full in <1 day", p.perDay, daysToFull);
  const n = Math.ceil(daysToFull);
  return result("full", `full in ~${plural(n, "day")}`, p.perDay, n);
}
