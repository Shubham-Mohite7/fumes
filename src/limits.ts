import { readFileSync } from "node:fs";
import type { Period, ProviderId } from "./types.js";

export type LimitUnit = "count" | "GB" | "hours" | "GB-hours" | "GB-month";

export interface LimitMatch {
  service?: string[];
  family?: string[];
  nameIncludes?: string[];
  unitKind?: LimitUnit;
}

export interface LimitEntry {
  id: string;
  name: string;
  match: LimitMatch;
  limit: number | null;
  unit: LimitUnit;
  period: Period;
  aggregate: "sum" | "level";
  source: string;
  checked: string;
  note?: string;
}

export interface LimitFile {
  provider: ProviderId;
  plan: string;
  matchNote: string;
  meters: LimitEntry[];
  pausing?: { inactivityDays: number; rule: string; source: string; checked: string };
}

const cache = new Map<ProviderId, LimitFile>();

export function loadLimits(provider: ProviderId): LimitFile {
  const hit = cache.get(provider);
  if (hit) return hit;
  const url = new URL(`./limits/${provider}.json`, import.meta.url);
  const file = JSON.parse(readFileSync(url, "utf8")) as LimitFile;
  cache.set(provider, file);
  return file;
}

function norm(unit: string): string {
  return unit.trim().toLowerCase().replace(/[\s_]+/g, "-");
}

const COUNT_UNITS = new Set([
  "count", "counts", "request", "requests", "invocation", "invocations", "operation", "operations",
  "ops", "row", "rows", "event", "events", "transformation", "transformations", "read", "reads",
  "write", "writes", "delete", "deletes", "list", "lists", "key", "keys", "call", "calls",
]);

const GB_FACTORS: Record<string, number> = {
  b: 1e-9, byte: 1e-9, bytes: 1e-9,
  kb: 1e-6, mb: 1e-3, gb: 1, tb: 1e3,
  kib: 1024 / 1e9, mib: 1024 ** 2 / 1e9, gib: 1024 ** 3 / 1e9, tib: 1024 ** 4 / 1e9,
};

/** How many of each unit make one hour; dividing avoids float noise like 1.9999999. */
const PER_HOUR: Record<string, number> = {
  ms: 3_600_000, millisecond: 3_600_000, milliseconds: 3_600_000,
  s: 3600, sec: 3600, second: 3600, seconds: 3600,
  min: 60, minute: 60, minutes: 60,
  h: 1, hr: 1, hrs: 1, hour: 1, hours: 1,
  "cpu-hr": 1, "cpu-hrs": 1, "cpu-hour": 1, "cpu-hours": 1,
};

const GB_HOUR_UNITS = new Set(["gb-hr", "gb-hrs", "gb-hour", "gb-hours", "gbh"]);
const GB_MONTH_UNITS = new Set(["gb-month", "gb-months", "gb-mo"]);

/** Converts a provider quantity into the unit a limit is written in, or null when they do not compare. */
export function convert(quantity: number, fromUnit: string, to: LimitUnit): number | null {
  const u = norm(fromUnit);
  switch (to) {
    case "count":
      return COUNT_UNITS.has(u) ? quantity : null;
    case "GB": {
      const f = GB_FACTORS[u];
      return f === undefined ? null : quantity * f;
    }
    case "hours": {
      const per = PER_HOUR[u];
      return per === undefined ? null : quantity / per;
    }
    case "GB-hours":
      return GB_HOUR_UNITS.has(u) ? quantity : null;
    case "GB-month":
      return GB_MONTH_UNITS.has(u) ? quantity : null;
  }
}

export interface MatchableRow {
  service: string;
  family?: string;
  unit: string;
}

function eqAny(value: string | undefined, list: string[] | undefined): boolean {
  if (!list) return true;
  if (!value) return false;
  const v = value.trim().toLowerCase();
  return list.some((x) => x.toLowerCase() === v);
}

function matches(row: MatchableRow, m: LimitMatch): boolean {
  if (!eqAny(row.service, m.service)) return false;
  if (!eqAny(row.family, m.family)) return false;
  if (m.nameIncludes) {
    const name = row.service.toLowerCase();
    if (!m.nameIncludes.some((w) => name.includes(w.toLowerCase()))) return false;
  }
  if (m.unitKind && convert(1, row.unit, m.unitKind) === null) return false;
  return true;
}

function specificity(m: LimitMatch): number {
  return (m.service ? 4 : 0) + (m.nameIncludes ? 2 : 0) + (m.family ? 1 : 0);
}

export function findLimit(row: MatchableRow, entries: LimitEntry[]): LimitEntry | undefined {
  // Specific rules first so "KV Reads" is never swallowed by a broad family rule.
  const ordered = [...entries].sort((a, b) => specificity(b.match) - specificity(a.match));
  return ordered.find((e) => matches(row, e.match));
}
