// Fixture shape: https://developers.cloudflare.com/api/resources/billing/subresources/usage/
// (GET /accounts/{account_id}/billable-usage) and https://blog.cloudflare.com/billable-usage-api/
// Field names follow the documented record; service names and values are made up.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cloudflare, parseBillableUsage } from "../src/providers/cloudflare.js";
import { CF_ACCOUNT, CF_TOKEN, config, fakeFetch, fixture, NOW } from "./helpers.js";

const cfg = config({ cloudflareToken: CF_TOKEN, cloudflareAccount: CF_ACCOUNT });

test("parses the envelope", () => {
  const rows = parseBillableUsage(JSON.parse(fixture("cloudflare-billable-usage.json")));
  assert.equal(rows.length, 36);
  assert.equal(rows[0]?.family, "Workers");
  assert.equal(rows[0]?.billingStart, "2026-12-01T00:00:00Z");
});

test("success: false becomes an error with the API's message", () => {
  assert.throws(() => parseBillableUsage(JSON.parse(fixture("cloudflare-auth-error.json"))), /Authentication error/);
});

test("check() uses the latest day for daily limits and the period for monthly ones", async () => {
  const f = fakeFetch([{ match: "/billable-usage", body: fixture("cloudflare-billable-usage.json") }]);
  const r = await cloudflare.check({ fetch: f, now: NOW, windowDays: 7, config: cfg });
  assert.equal(new URL(f.calls[0]!.url).pathname, `/client/v4/accounts/${CF_ACCOUNT}/billable-usage`);

  const workers = r.meters.find((m) => m.meter === "Workers Requests");
  assert.ok(workers);
  assert.equal(workers.used, 92_000);
  assert.equal(workers.percent, 92);
  assert.equal(workers.asOf, "2026-12-12");
  assert.equal(workers.projection.text, "resets 00:00 UTC");

  const classA = r.meters.find((m) => m.meter === "R2 Class A Ops");
  assert.ok(classA);
  assert.equal(classA.used, 300_000);
  assert.equal(classA.projection.text, "resets at period end");

  // CPU time is in ms and has no per-day quota we can compare, so it is listed, not guessed.
  assert.deepEqual(r.extras.map((e) => e.service), ["Workers CPU Time"]);
});

test("a missing or malformed account id is reported before any request", async () => {
  const f = fakeFetch([]);
  await assert.rejects(cloudflare.check({ fetch: f, now: NOW, windowDays: 7, config: config({ cloudflareToken: CF_TOKEN }) }), /FUMES_CLOUDFLARE_ACCOUNT is not set/);
  await assert.rejects(cloudflare.check({ fetch: f, now: NOW, windowDays: 7, config: config({ cloudflareToken: CF_TOKEN, cloudflareAccount: "nope" }) }), /32-character/);
  assert.equal(f.calls.length, 0);
});

test("HTTP 403 surfaces as a readable error", async () => {
  const f = fakeFetch([{ match: "/billable-usage", status: 403, body: fixture("cloudflare-auth-error.json") }]);
  await assert.rejects(cloudflare.check({ fetch: f, now: NOW, windowDays: 7, config: cfg }), /HTTP 403 from api\.cloudflare\.com, token lacks permission \(Authentication error\)/);
});
