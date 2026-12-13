import assert from "node:assert/strict";
import { test } from "node:test";
import { convert, findLimit, loadLimits } from "../src/limits.js";
import { PROVIDER_IDS } from "../src/types.js";

test("every limit has a source URL on the provider's own site and a checked date", () => {
  const hosts: Record<string, string> = {
    vercel: "vercel.com",
    cloudflare: "developers.cloudflare.com",
    supabase: "supabase.com",
  };
  for (const id of PROVIDER_IDS) {
    const file = loadLimits(id);
    assert.equal(file.provider, id);
    for (const m of file.meters) {
      const url = new URL(m.source);
      assert.equal(url.host, hosts[id], `${id}/${m.id} source host`);
      assert.match(m.checked, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(m.limit === null || m.limit > 0, `${id}/${m.id} limit`);
    }
  }
  const sb = loadLimits("supabase");
  assert.equal(sb.pausing?.inactivityDays, 7);
});

test("meter ids are unique per provider", () => {
  for (const id of PROVIDER_IDS) {
    const ids = loadLimits(id).meters.map((m) => m.id);
    assert.equal(new Set(ids).size, ids.length);
  }
});

test("unit conversion", () => {
  assert.equal(convert(5, "Requests", "count"), 5);
  assert.equal(convert(2_000_000_000, "Bytes", "GB"), 2);
  assert.equal(convert(1.5, "GB", "GB"), 1.5);
  assert.equal(convert(7_200_000, "ms", "hours"), 2);
  assert.equal(convert(3, "CPU Hours", "hours"), 3);
  assert.equal(convert(10, "GB-Hrs", "GB-hours"), 10);
  assert.equal(convert(4, "GB-Month", "GB-month"), 4);
});

test("units that do not compare return null instead of a guess", () => {
  assert.equal(convert(5, "ms", "count"), null);
  assert.equal(convert(5, "Requests", "GB"), null);
  assert.equal(convert(5, "USD", "count"), null);
});

test("specific rules win over broad family rules", () => {
  const entries = loadLimits("cloudflare").meters;
  assert.equal(findLimit({ service: "Workers Requests", family: "Workers", unit: "Requests" }, entries)?.id, "workers-requests");
  assert.equal(findLimit({ service: "KV Read Operations", family: "Workers KV", unit: "Requests" }, entries)?.id, "kv-reads");
  assert.equal(findLimit({ service: "R2 Class B Operations", family: "R2", unit: "Requests" }, entries)?.id, "r2-class-b");
  assert.equal(findLimit({ service: "Workers CPU Time", family: "Workers", unit: "ms" }, entries), undefined);
});

test("vercel rows match on service name, including the Edge Requests alias", () => {
  const entries = loadLimits("vercel").meters;
  assert.equal(findLimit({ service: "Edge Requests", unit: "Requests" }, entries)?.id, "cdn-requests");
  assert.equal(findLimit({ service: "fast data transfer", unit: "GB" }, entries)?.id, "fast-data-transfer");
  assert.equal(findLimit({ service: "Build Minutes", unit: "Minutes" }, entries), undefined);
});
