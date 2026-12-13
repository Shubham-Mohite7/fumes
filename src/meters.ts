import { convert, findLimit, type LimitEntry, type LimitFile } from "./limits.js";
import { dayIndex, projectMeter, utcDay, type DailyPoint } from "./project.js";
import type { ExtraUsage, Meter, ProviderId } from "./types.js";

/** One usage line from a FOCUS-shaped billing export, reduced to what fumes needs. */
export interface UsageRow {
  service: string;
  family?: string;
  quantity: number;
  unit: string;
  chargeStart: string;
  chargeEnd?: string;
  billingStart?: string;
  billingEnd?: string;
  project?: string;
}

const HOUR_MS = 3_600_000;

/** Keeps float noise like 61.05799999999 out of --json. */
const tidy = (n: number, places = 6): number => Math.round(n * 10 ** places) / 10 ** places;

function addUtcMonth(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes()));
}

function maxIso(values: (string | undefined)[]): string | undefined {
  let best: string | undefined;
  let bestT = -Infinity;
  for (const v of values) {
    if (!v) continue;
    const t = Date.parse(v);
    if (!Number.isNaN(t) && t > bestT) {
      bestT = t;
      best = v;
    }
  }
  return best;
}

function isDaily(r: UsageRow): boolean {
  if (!r.chargeEnd) return true;
  const span = Date.parse(r.chargeEnd) - Date.parse(r.chargeStart);
  // 25h covers the DST day in a Los Angeles midnight-to-midnight period.
  return Number.isFinite(span) && span <= 25 * HOUR_MS;
}

function rowDay(r: UsageRow): string {
  return utcDay(new Date(r.chargeStart));
}

function sumByDay(rows: { day: string; value: number }[]): DailyPoint[] {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.day, (m.get(r.day) ?? 0) + r.value);
  return [...m.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, value]) => ({ day, value }));
}

export interface BuildOptions {
  provider: ProviderId;
  limits: LimitFile;
  now: Date;
  windowDays: number;
  fallbackProject: string;
}

function buildOne(entry: LimitEntry, rows: UsageRow[], o: BuildOptions): Meter {
  const today = dayIndex(utcDay(o.now));
  let considered = rows;
  let periodEnd: Date | null = null;
  let note = entry.note;

  if (entry.period === "month") {
    const startIso = maxIso(rows.map((r) => r.billingStart));
    const start = startIso ? new Date(startIso) : new Date(Date.UTC(o.now.getUTCFullYear(), o.now.getUTCMonth(), 1));
    const endIso = maxIso(rows.filter((r) => r.billingStart === startIso).map((r) => r.billingEnd));
    periodEnd = endIso ? new Date(endIso) : addUtcMonth(start);
    considered = rows.filter((r) => Date.parse(r.chargeStart) >= start.getTime());
  } else if (entry.period === "rolling30") {
    considered = rows.filter((r) => dayIndex(rowDay(r)) > today - 30);
  } else if (entry.period === "day") {
    const daily = rows.filter(isDaily);
    if (daily.length === 0 && rows.length > 0) {
      note = "provider sent period totals, not daily rows, so the daily limit cannot be compared";
    }
    const latest = daily.map(rowDay).sort().at(-1);
    considered = latest ? daily.filter((r) => rowDay(r) === latest) : [];
    const t = new Date(o.now);
    periodEnd = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + 1));
  } else {
    const latest = rows.map(rowDay).sort().at(-1);
    considered = latest ? rows.filter((r) => rowDay(r) === latest) : [];
  }

  const converted = considered.map((r) => convert(r.quantity, r.unit, entry.unit));
  const comparable = converted.every((q) => q !== null) && !(entry.period === "day" && considered.length === 0 && rows.length > 0);
  const rawUnits = [...new Set((considered.length ? considered : rows).map((r) => r.unit))];

  let used: number;
  let unit: string;
  if (comparable) {
    used = converted.reduce<number>((s, q) => s + (q ?? 0), 0);
    unit = entry.unit;
  } else {
    used = considered.reduce((s, r) => s + r.quantity, 0);
    unit = rawUnits.length === 1 ? rawUnits[0]! : "mixed units";
    note ??= `reported in "${rawUnits.join(", ")}", which does not compare to the ${entry.unit} limit`;
  }

  const byProject = new Map<string, number>();
  considered.forEach((r, i) => {
    const name = r.project ?? o.fallbackProject;
    const q = comparable ? (converted[i] ?? 0) : r.quantity;
    byProject.set(name, (byProject.get(name) ?? 0) + q);
  });
  const projects = [...byProject.entries()].map(([name, u]) => ({ name, used: tidy(u) })).sort((a, b) => b.used - a.used);
  const project = projects.length === 0
    ? o.fallbackProject
    : projects.length === 1
      ? projects[0]!.name
      : `${projects[0]!.name} +${projects.length - 1}`;

  const limit = comparable ? entry.limit : null;
  const dailyAll = comparable
    ? sumByDay(rows.filter(isDaily).map((r) => ({ day: rowDay(r), value: convert(r.quantity, r.unit, entry.unit) ?? 0 })))
    : [];
  const { projection, pacePerDay } = projectMeter({
    used,
    limit,
    daily: dailyAll,
    now: o.now,
    periodEnd,
    period: entry.period,
    aggregate: entry.aggregate,
    windowDays: o.windowDays,
  });
  if (!comparable) projection.text = "unit not comparable";

  return {
    provider: o.provider,
    meter: entry.name,
    project,
    projects,
    used: tidy(used),
    unit,
    limit,
    percent: limit !== null && limit > 0 ? tidy((used / limit) * 100, 2) : null,
    period: entry.period,
    periodEnd: periodEnd ? periodEnd.toISOString() : null,
    asOf: considered.length ? considered.map(rowDay).sort().at(-1)! : null,
    pacePerDay: pacePerDay === null ? null : tidy(pacePerDay),
    projection,
    source: entry.source,
    ...(note ? { note } : {}),
  };
}

export function buildMeters(rows: UsageRow[], o: BuildOptions): { meters: Meter[]; extras: ExtraUsage[] } {
  const groups = new Map<string, { entry: LimitEntry; rows: UsageRow[] }>();
  const extras = new Map<string, ExtraUsage>();

  for (const r of rows) {
    if (!Number.isFinite(r.quantity)) continue;
    const entry = findLimit(r, o.limits.meters);
    if (entry) {
      const g = groups.get(entry.id) ?? { entry, rows: [] };
      g.rows.push(r);
      groups.set(entry.id, g);
    } else {
      const key = `${r.service}\u0000${r.unit}`;
      const e = extras.get(key) ?? { provider: o.provider, service: r.service, used: 0, unit: r.unit };
      e.used = tidy(e.used + r.quantity);
      extras.set(key, e);
    }
  }

  const order = new Map(o.limits.meters.map((m, i) => [m.id, i]));
  const meters = [...groups.values()]
    .sort((a, b) => (order.get(a.entry.id) ?? 0) - (order.get(b.entry.id) ?? 0))
    .map((g) => buildOne(g.entry, g.rows, o));
  return { meters, extras: [...extras.values()].filter((e) => e.used > 0) };
}
