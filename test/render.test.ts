import assert from "node:assert/strict";
import { test } from "node:test";
import { bar, colorEnabled, formatQty, renderTable } from "../src/render.js";
import type { ProviderReport } from "../src/types.js";
import { NOW } from "./helpers.js";

test("bar fills one cell per 10% and caps at 10", () => {
  assert.equal(bar(0), "░".repeat(10));
  assert.equal(bar(71), "▓".repeat(7) + "░".repeat(3));
  assert.equal(bar(250), "▓".repeat(10));
});

test("quantities read like a human wrote them", () => {
  assert.equal(formatQty(1_250_000, "count"), "1.25M");
  assert.equal(formatQty(48_000, "count"), "48k");
  assert.equal(formatQty(12.5, "GB"), "12.5 GB");
  assert.equal(formatQty(3, "hours"), "3 h");
});

test("NO_COLOR, TERM=dumb and pipes all turn color off", () => {
  assert.equal(colorEnabled({}, true), true);
  assert.equal(colorEnabled({ NO_COLOR: "1" }, true), false);
  assert.equal(colorEnabled({ TERM: "dumb" }, true), false);
  assert.equal(colorEnabled({}, false), false);
  assert.equal(colorEnabled({ NO_COLOR: "" }, true), true);
});

const opts = { now: NOW, warnAt: 80, style: { color: false }, demo: false, timeZone: "UTC" };

test("a meter with an unknown limit shows raw usage, not a percentage", () => {
  const report: ProviderReport = {
    provider: "vercel",
    state: "ok",
    extras: [],
    projects: [],
    projectCount: 1,
    meters: [
      {
        provider: "vercel",
        meter: "Fast Data Transfer",
        project: "site",
        projects: [{ name: "site", used: 3 }],
        used: 3,
        unit: "TB-ish",
        limit: null,
        percent: null,
        period: "month",
        periodEnd: null,
        asOf: "2026-12-12",
        pacePerDay: null,
        projection: { kind: "unknown", days: null, text: "unit not comparable" },
        source: "https://vercel.com/docs/plans/hobby",
      },
    ],
  };
  const out = renderTable([report], opts);
  assert.match(out, /3 TB-ish used +unit not comparable/);
  assert.doesNotMatch(out, /%/);
});

test("no configured providers prints setup hints", () => {
  const skipped: ProviderReport = { provider: "vercel", state: "skipped", meters: [], extras: [], projects: [], projectCount: 0 };
  const out = renderTable([skipped], opts);
  assert.match(out, /No providers configured/);
  assert.match(out, /FUMES_DEMO=1 fumes/);
});

test("a provider with no rows says so instead of showing 0%", () => {
  const empty: ProviderReport = { provider: "cloudflare", state: "ok", meters: [], extras: [], projects: [], projectCount: 0, note: "no billable usage rows for this period" };
  const out = renderTable([empty], opts);
  assert.match(out, /cloudflare  no billable usage rows for this period/);
  assert.doesNotMatch(out, /0%/);
});

test("--sort used orders meters by percent used highest first and keeps supabase status rows at the end", () => {
  const unknown = {
    provider: "vercel" as const,
    meter: "Unknown Limit",
    project: "site",
    projects: [{ name: "site", used: 1 }],
    used: 1,
    unit: "TB-ish",
    limit: null,
    percent: null,
    period: "month" as const,
    periodEnd: null,
    asOf: "2026-12-12",
    pacePerDay: null,
    projection: { kind: "unknown" as const, days: null, text: "unit not comparable" },
    source: "https://vercel.com/docs/plans/hobby",
  };
  const meter = (provider: "vercel" | "cloudflare", name: string, percent: number) => ({
    ...unknown,
    provider,
    meter: name,
    used: percent,
    unit: "count",
    limit: 100,
    percent,
    projection: { kind: "fine" as const, days: null, text: "fine" },
  });
  const reports: ProviderReport[] = [
    {
      provider: "vercel",
      state: "ok",
      extras: [],
      projects: [],
      projectCount: 1,
      meters: [meter("vercel", "Low Meter", 15), unknown],
    },
    {
      provider: "supabase",
      state: "ok",
      extras: [],
      meters: [],
      projectCount: 1,
      projects: [{ provider: "supabase", project: "app-db", ref: "abcdefghijklmnopqrst", status: "active", plan: "free", paused: false, apiRequests7d: 5, detail: "5 API requests in 7d", risk: "low" }],
    },
    {
      provider: "cloudflare",
      state: "ok",
      extras: [],
      projects: [],
      projectCount: 1,
      meters: [meter("cloudflare", "High Meter", 92)],
    },
  ];
  const out = renderTable(reports, { ...opts, sort: "used" });
  const rowLines = out.split("\n").filter((l) => /^\s+(vercel|cloudflare|supabase)\s+/.test(l));
  assert.equal(rowLines.length, 4);
  assert.match(rowLines[0]!, /High Meter.*92%/);
  assert.match(rowLines[1]!, /Low Meter.*15%/);
  assert.match(rowLines[2]!, /Unknown Limit.*1 TB-ish used/);
  assert.match(rowLines[3]!, /supabase\s+app-db\s+status/);
});
