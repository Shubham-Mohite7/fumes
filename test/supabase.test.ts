// Fixture shapes:
//   https://supabase.com/docs/reference/api/v1-list-all-projects
//   https://supabase.com/docs/reference/api/v1-get-project-usage-api-count
//   GET /v1/organizations/{slug}: only the fields the docs example shows (id, name, plan).
// Values are made up.
import assert from "node:assert/strict";
import { test } from "node:test";
import { assess, parseApiCounts, parseProjects, statusLabel, supabase } from "../src/providers/supabase.js";
import { config, fakeFetch, fixture, NOW, SB_TOKEN } from "./helpers.js";

test("parses the project list", () => {
  const p = parseProjects(JSON.parse(fixture("supabase-projects.json")));
  assert.deepEqual(p.map((x) => [x.name, x.status]), [
    ["habit-tracker", "ACTIVE_HEALTHY"],
    ["blog-comments", "INACTIVE"],
    ["landing-page", "ACTIVE_HEALTHY"],
  ]);
});

test("status labels flag paused projects", () => {
  assert.equal(statusLabel("INACTIVE"), "PAUSED");
  assert.equal(statusLabel("ACTIVE_HEALTHY"), "active");
  assert.equal(statusLabel("RESTORE_FAILED"), "restore failed");
});

test("api counts sum every bucket and every request type", () => {
  assert.equal(parseApiCounts(JSON.parse(fixture("supabase-api-counts-active.json"))), 635);
  assert.equal(parseApiCounts(JSON.parse(fixture("supabase-api-counts-idle.json"))), 0);
  assert.equal(parseApiCounts(JSON.parse(fixture("supabase-api-counts-error.json"))), null);
});

test("no activity number means status only, never a guess", () => {
  assert.deepEqual(assess({ status: "ACTIVE_HEALTHY", plan: "free", apiRequests7d: null }), { risk: "unknown", detail: "status only" });
  assert.equal(assess({ status: "ACTIVE_HEALTHY", plan: "free", apiRequests7d: 0 }).risk, "at-risk");
  assert.equal(assess({ status: "ACTIVE_HEALTHY", plan: "pro", apiRequests7d: 0 }).risk, "n/a");
});

test("check() reports status, plan and activity per project", async () => {
  const f = fakeFetch([
    { match: "/v1/projects/abcdefghijklmnopqrst/analytics", body: fixture("supabase-api-counts-active.json") },
    { match: "/v1/projects/cdefghijklmnopqrstuv/analytics", body: fixture("supabase-api-counts-idle.json") },
    { match: "/v1/organizations/fixture-org", body: fixture("supabase-organization.json") },
    { match: "/v1/projects", body: fixture("supabase-projects.json") },
  ]);
  const r = await supabase.check({ fetch: f, now: NOW, windowDays: 7, config: config({ supabaseToken: SB_TOKEN }) });
  const by = Object.fromEntries(r.projects.map((p) => [p.project, p]));
  assert.equal(by["habit-tracker"]?.detail, "635 API requests in 7d");
  assert.equal(by["blog-comments"]?.paused, true);
  assert.equal(by["landing-page"]?.risk, "at-risk");
  assert.equal(by["landing-page"]?.plan, "free");
  // The paused project is not asked for activity.
  assert.ok(!f.calls.some((c) => c.url.includes("bcdefghijklmnopqrstu/analytics")));
  assert.ok(f.calls.some((c) => c.url.endsWith("usage.api-counts?interval=7day")));
});

test("a missing analytics scope falls back to status only", async () => {
  const f = fakeFetch([
    { match: "/analytics/", status: 403, body: JSON.stringify({ message: "Forbidden" }) },
    { match: "/v1/organizations/", body: fixture("supabase-organization.json") },
    { match: "/v1/projects", body: fixture("supabase-projects.json") },
  ]);
  const r = await supabase.check({ fetch: f, now: NOW, windowDays: 7, config: config({ supabaseToken: SB_TOKEN }) });
  const active = r.projects.filter((p) => !p.paused);
  assert.ok(active.every((p) => p.detail === "status only" && p.apiRequests7d === null));
});
