import assert from "node:assert/strict";
import { test } from "node:test";
import { pace, projectMeter, type DailyPoint } from "../src/project.js";

const now = new Date("2026-12-13T14:00:00Z");
const periodEnd = new Date("2027-01-01T08:00:00Z");

function days(from: number, to: number, value: number): DailyPoint[] {
  const out: DailyPoint[] = [];
  for (let d = from; d <= to; d++) out.push({ day: `2026-12-${String(d).padStart(2, "0")}`, value });
  return out;
}

const base = { now, periodEnd, period: "month" as const, aggregate: "sum" as const };

test("zero usage is fine", () => {
  const r = projectMeter({ ...base, used: 0, limit: 100, daily: [] });
  assert.equal(r.projection.kind, "fine");
  assert.equal(r.projection.text, "fine");
});

test("already over the limit says so even with no pace data", () => {
  const r = projectMeter({ ...base, used: 120, limit: 100, daily: days(12, 12, 120) });
  assert.equal(r.projection.kind, "over");
  assert.equal(r.projection.text, "over the free limit");
});

test("exactly at the limit counts as over", () => {
  assert.equal(projectMeter({ ...base, used: 100, limit: 100, daily: [] }).projection.kind, "over");
});

test("fewer than 2 days of data gives no projection", () => {
  const r = projectMeter({ ...base, used: 40, limit: 100, daily: days(12, 12, 40) });
  assert.equal(r.projection.kind, "insufficient");
  assert.equal(r.pacePerDay, null);
});

test("linear pace over the last 7 days predicts when it fills", () => {
  // Dec 1-6 at 4/day, Dec 7-12 at 5/day: used 54, pace 5/day, 46 left = 9.2 days.
  const daily = [...days(1, 6, 4), ...days(7, 12, 5)];
  const r = projectMeter({ ...base, used: 54, limit: 100, daily });
  assert.equal(r.pacePerDay, 5);
  assert.equal(r.projection.kind, "full");
  assert.equal(r.projection.days, 10);
  assert.equal(r.projection.text, "full in ~10 days");
});

test("a slow pace that outlasts the period resets at period end", () => {
  const r = projectMeter({ ...base, used: 24, limit: 100, daily: days(1, 12, 2) });
  assert.equal(r.projection.kind, "resets");
  assert.equal(r.projection.text, "resets at period end");
});

test("without a period end a slow pace still projects", () => {
  const r = projectMeter({ ...base, periodEnd: null, period: "rolling30", used: 24, limit: 100, daily: days(1, 12, 2) });
  assert.equal(r.projection.text, "full in ~38 days");
});

test("less than a day left", () => {
  const r = projectMeter({ ...base, used: 98, limit: 100, daily: days(7, 12, 5) });
  assert.equal(r.projection.text, "full in <1 day");
});

test("one day left uses the singular", () => {
  const r = projectMeter({ ...base, used: 95, limit: 100, daily: days(7, 12, 5) });
  assert.equal(r.projection.text, "full in ~1 day");
});

test("daily meters reset at 00:00 UTC", () => {
  const r = projectMeter({ ...base, period: "day", used: 90_000, limit: 100_000, daily: days(10, 12, 90_000) });
  assert.equal(r.projection.text, "resets 00:00 UTC");
});

test("unknown limit is reported as unknown, not as fine", () => {
  const r = projectMeter({ ...base, used: 5, limit: null, daily: days(7, 12, 1) });
  assert.equal(r.projection.kind, "unknown");
});

test("days the provider omitted count as zero inside the window", () => {
  // Only Dec 7 and Dec 12 have rows: 30 over a 6-day span.
  const p = pace([{ day: "2026-12-07", value: 15 }, { day: "2026-12-12", value: 15 }], now, 7, "sum");
  assert.ok(p);
  assert.equal(p.perDay, 5);
});

test("the window ignores data older than --since", () => {
  const p = pace([...days(1, 5, 100), ...days(10, 12, 1)], now, 4, "sum");
  assert.ok(p);
  assert.equal(p.perDay, 1);
});

test("level meters use growth between first and last day", () => {
  const r = projectMeter({
    ...base,
    period: "total",
    periodEnd: null,
    aggregate: "level",
    used: 3,
    limit: 5,
    daily: [{ day: "2026-12-08", value: 2 }, { day: "2026-12-12", value: 3 }],
  });
  assert.equal(r.pacePerDay, 0.25);
  assert.equal(r.projection.text, "full in ~8 days");
});

test("shrinking usage is fine", () => {
  const r = projectMeter({
    ...base,
    period: "total",
    periodEnd: null,
    aggregate: "level",
    used: 2,
    limit: 5,
    daily: [{ day: "2026-12-08", value: 3 }, { day: "2026-12-12", value: 2 }],
  });
  assert.equal(r.projection.kind, "fine");
});
