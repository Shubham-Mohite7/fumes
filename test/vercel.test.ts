// Fixture shape: https://vercel.com/docs/rest-api/billing/list-focus-billing-charges
// Field names and types follow the documented FOCUS v1.3 schema; the values are made up.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chargesUrl, parseCharges, vercel } from "../src/providers/vercel.js";
import { config, fakeFetch, fixture, NOW, VERCEL_TOKEN } from "./helpers.js";

test("parses usage rows and skips non-usage charges", () => {
  const { rows, team } = parseCharges(fixture("vercel-charges.jsonl"));
  assert.equal(team, "fixture-team");
  assert.equal(rows.length, 12 * 3 + 1);
  assert.ok(rows.every((r) => r.unit !== undefined));
  assert.equal(rows[0]?.project, "ai-image-editor");
  assert.equal(rows[0]?.billingEnd, "2027-01-01T08:00:00.000Z");
});

test("accepts numbers as well as numeric strings for ConsumedQuantity", () => {
  const line = JSON.stringify({ ChargeCategory: "Usage", ServiceName: "Edge Requests", ConsumedQuantity: 12, ConsumedUnit: "Requests", ChargePeriodStart: "2026-12-12T08:00:00.000Z", Tags: '{"ProjectName":"x"}' });
  const { rows } = parseCharges(line);
  assert.equal(rows[0]?.quantity, 12);
  assert.equal(rows[0]?.project, "x");
});

test("a broken line is an error, not an empty result", () => {
  assert.throws(() => parseCharges('{"ChargeCategory":"Usage"}\nnot json\n'), /line 2 is not JSON/);
});

test("builds the request URL with a team id or slug", () => {
  const u = new URL(chargesUrl(NOW, 7, "team_abc"));
  assert.equal(u.pathname, "/v1/billing/charges");
  assert.equal(u.searchParams.get("teamId"), "team_abc");
  assert.equal(u.searchParams.get("to"), NOW.toISOString());
  assert.equal(new URL(chargesUrl(NOW, 7, "my-team")).searchParams.get("slug"), "my-team");
});

test("check() turns charges into meters against Hobby limits", async () => {
  const f = fakeFetch([{ match: "/v1/billing/charges", body: fixture("vercel-charges.jsonl"), contentType: "application/jsonl" }]);
  const r = await vercel.check({ fetch: f, now: NOW, windowDays: 7, config: config({ vercelToken: VERCEL_TOKEN }) });

  const auth = new Headers(f.calls[0]?.init?.headers).get("authorization");
  assert.equal(auth, `Bearer ${VERCEL_TOKEN}`);

  const fdt = r.meters.find((m) => m.meter === "Fast Data Transfer");
  assert.ok(fdt);
  assert.equal(Math.round(fdt.used), 54);
  assert.equal(fdt.limit, 100);
  assert.equal(Math.round(fdt.percent!), 54);
  assert.equal(fdt.project, "ai-image-editor +1");
  assert.equal(fdt.projection.text, "full in ~10 days");
  assert.equal(fdt.periodEnd, "2027-01-01T08:00:00.000Z");

  const cdn = r.meters.find((m) => m.meter === "CDN Requests");
  assert.ok(cdn);
  assert.equal(cdn.used, 240_000);
  assert.equal(cdn.projection.text, "resets at period end");

  assert.deepEqual(r.extras.map((e) => e.service), ["Build Minutes"]);
  assert.equal(r.projectCount, 2);
});
