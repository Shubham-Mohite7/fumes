import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { main, type Io } from "../src/cli.js";
import { PROVIDER_IDS } from "../src/types.js";
import { CF_ACCOUNT, CF_TOKEN, fakeFetch, fixture, NOW, SB_TOKEN, VERCEL_TOKEN, type Route } from "./helpers.js";

const ALL_ENV = {
  FUMES_VERCEL_TOKEN: VERCEL_TOKEN,
  FUMES_CLOUDFLARE_TOKEN: CF_TOKEN,
  FUMES_CLOUDFLARE_ACCOUNT: CF_ACCOUNT,
  FUMES_SUPABASE_TOKEN: SB_TOKEN,
  NO_COLOR: "1",
};

const ROUTES: Route[] = [
  { match: "/v1/billing/charges", body: fixture("vercel-charges.jsonl"), contentType: "application/jsonl" },
  { match: "/billable-usage", body: fixture("cloudflare-billable-usage.json") },
  { match: "/v1/projects/abcdefghijklmnopqrst/analytics", body: fixture("supabase-api-counts-active.json") },
  { match: "/v1/projects/cdefghijklmnopqrstuv/analytics", body: fixture("supabase-api-counts-idle.json") },
  { match: "/v1/organizations/", body: fixture("supabase-organization.json") },
  { match: "/v1/projects", body: fixture("supabase-projects.json") },
];

async function run(args: string[], env: Record<string, string> = ALL_ENV, routes: Route[] = ROUTES, isTTY = true) {
  let out = "";
  let err = "";
  const io: Io = { out: (s) => (out += s), err: (s) => (err += s), isTTY };
  const fetch = fakeFetch(routes);
  const code = await main(args, { env, fetch, now: NOW, io, timeZone: "UTC" });
  return { code, out, err, fetch };
}

const SNAPSHOT = `fumes · 3 providers · 5 projects · checked 14:02

  provider    project             meter                 used of free     at this pace
  vercel      ai-image-editor +1  Fast Data Transfer    ▓▓▓▓▓░░░░░  54%  full in ~10 days
  vercel      ai-image-editor     CDN Requests          ▓▓░░░░░░░░  24%  resets at period end
  cloudflare  account             Workers Requests/day  ▓▓▓▓▓▓▓▓▓░  92%  resets 00:00 UTC
  cloudflare  account             R2 Class A Ops        ▓▓▓░░░░░░░  30%  resets at period end
  supabase    habit-tracker       status                active           635 API requests in 7d
  supabase    blog-comments       status                PAUSED           paused, resume it in the dashboard
  supabase    landing-page        status                active           0 API requests in 7d, may pause
  + 2 more meters with no known free limit (listed in --json)

  3 warnings · 1 paused · fumes --json for agents and cron
`;

test("NO_COLOR table snapshot", async () => {
  const r = await run([]);
  assert.equal(r.code, 0);
  assert.equal(r.out, SNAPSHOT);
  assert.doesNotMatch(r.out, /\u001b\[/);
});

test("color only on a TTY without NO_COLOR", async () => {
  const { NO_COLOR: _, ...colorEnv } = ALL_ENV;
  assert.match((await run([], colorEnv)).out, /\u001b\[/);
  assert.doesNotMatch((await run([], colorEnv, ROUTES, false)).out, /\u001b\[/);
  assert.doesNotMatch((await run(["--no-color"], colorEnv)).out, /\u001b\[/);
});

test("watch exits 2 when a meter passes the threshold", async () => {
  const r = await run(["watch", "--warn", "90"]);
  assert.equal(r.code, 2);
  assert.match(r.out, /Workers Requests/);
});

test("watch exits 0 and stays quiet when everything is under the threshold", async () => {
  const r = await run(["watch", "--warn", "95"]);
  assert.equal(r.code, 0);
  assert.equal(r.out, "");
});

test("flags work after positionals", async () => {
  const r = await run(["watch", "vercel", "--warn", "50"]);
  assert.equal(r.code, 2);
  assert.ok(r.fetch.calls.every((c) => c.url.includes("api.vercel.com")));
});

test("a provider that errors is 'not checked', never 0% used", async () => {
  const routes: Route[] = [
    { match: "/billable-usage", status: 500, body: "{}" },
    ...ROUTES.filter((x) => x.match !== "/billable-usage"),
  ];
  const r = await run([], ALL_ENV, routes);
  assert.equal(r.code, 3);
  assert.match(r.out, /cloudflare  not checked: HTTP 500 from api\.cloudflare\.com/);
  assert.doesNotMatch(r.out, /cloudflare .*0%/);

  const j = JSON.parse((await run(["--json"], ALL_ENV, routes)).out);
  const cf = j.providers.find((p: { provider: string }) => p.provider === "cloudflare");
  assert.equal(cf.state, "error");
  assert.deepEqual(cf.meters, []);
  assert.equal(j.exitCode, 3);
});

test("an over-threshold watch beats a provider error", async () => {
  const routes: Route[] = [{ match: "/v1/projects", status: 401, body: "{}" }, ...ROUTES];
  const r = await run(["watch", "--warn", "90"], ALL_ENV, routes);
  assert.equal(r.code, 2);
});

test("--json output is machine readable and carries warnings", async () => {
  const r = await run(["--json"]);
  const j = JSON.parse(r.out);
  assert.equal(j.tool, "fumes");
  assert.equal(j.windowDays, 7);
  assert.equal(j.providers.length, 3);
  const workers = j.providers[1].meters.find((m: { meter: string }) => m.meter === "Workers Requests");
  assert.equal(workers.percent, 92);
  assert.equal(workers.source, "https://developers.cloudflare.com/workers/platform/pricing/");
  assert.ok(j.warnings.some((w: { message: string }) => w.message === "paused"));
});

test("providers without a token are skipped quietly", async () => {
  const r = await run([], { FUMES_SUPABASE_TOKEN: SB_TOKEN, NO_COLOR: "1" });
  assert.equal(r.code, 0);
  assert.doesNotMatch(r.out, /vercel|cloudflare/);
  assert.ok(r.fetch.calls.every((c) => c.url.includes("api.supabase.com")));
});

test("asking for one provider without its token is an error", async () => {
  const r = await run(["vercel"], { NO_COLOR: "1" });
  assert.equal(r.code, 3);
  assert.match(r.out, /not checked: FUMES_VERCEL_TOKEN is not set/);
});

test("tokens never appear in output, even if an API echoes one back", async () => {
  const routes: Route[] = [
    { match: "/v1/billing/charges", status: 403, body: JSON.stringify({ error: { message: `bad token ${VERCEL_TOKEN}` } }) },
    ...ROUTES,
  ];
  for (const args of [[], ["--json"], ["doctor"], ["doctor", "--json"]]) {
    const r = await run(args, ALL_ENV, routes);
    for (const t of [VERCEL_TOKEN, CF_TOKEN, SB_TOKEN]) {
      assert.ok(!r.out.includes(t) && !r.err.includes(t), `token leaked with ${args.join(" ")}`);
    }
  }
});

test("doctor with no tokens", async () => {
  const r = await run(["doctor"], {});
  assert.equal(r.code, 0);
  assert.match(r.out, /FUMES_VERCEL_TOKEN not set/);
  assert.match(r.out, /No tokens found/);
  assert.equal(r.fetch.calls.length, 0);
});

test("doctor reports reachability without showing tokens", async () => {
  const routes: Route[] = [{ match: "/billable-usage", status: 403, body: fixture("cloudflare-auth-error.json") }, ...ROUTES];
  const r = await run(["doctor"], ALL_ENV, routes);
  assert.equal(r.code, 3);
  assert.match(r.out, /vercel +FUMES_VERCEL_TOKEN set +reachable, 2 meters/);
  assert.match(r.out, /cloudflare .*not reachable: HTTP 403/);
  assert.match(r.out, /supabase .*reachable, 3 projects/);
});

test("bad arguments exit 1", async () => {
  assert.equal((await run(["--since", "week"])).code, 1);
  assert.equal((await run(["--sort", "nope"])).code, 1);
  assert.equal((await run(["--warn", "-5"])).code, 1);
  assert.equal((await run(["heroku"])).code, 1);
  assert.equal((await run(["--bogus"])).code, 1);
  assert.equal((await run(["vercel", "extra"])).code, 1);
});

test("--sort used orders rows by percent used highest first via CLI", async () => {
  const r = await run(["--sort", "used"]);
  assert.equal(r.code, 0);
  const rows = r.out.split("\n").filter((l) => /^\s+(vercel|cloudflare|supabase)\s+/.test(l));
  assert.match(rows[0]!, /Workers Requests\/day.*92%/);
  assert.match(rows[1]!, /Fast Data Transfer.*54%/);
  assert.match(rows[2]!, /R2 Class A Ops.*30%/);
  assert.match(rows[3]!, /CDN Requests.*24%/);
  assert.match(rows[4]!, /^  supabase/);
});

test("--help and --version", async () => {
  const h = await run(["--help"]);
  assert.equal(h.code, 0);
  assert.match(h.out, /fumes watch/);
  const v = await run(["--version"]);
  assert.match(v.out, /^\d+\.\d+\.\d+\n$/);
});

test("demo mode prints sample data through the real parsers and says so", async () => {
  let out = "";
  const io: Io = { out: (s) => (out += s), err: () => {}, isTTY: false };
  const code = await main([], { env: { FUMES_DEMO: "1" }, now: NOW, io, timeZone: "UTC" });
  assert.equal(code, 0);
  assert.match(out, /DEMO, sample data/);
  assert.match(out, /sample-image-editor/);
  assert.match(out, /PAUSED/);
  assert.doesNotMatch(out, /not checked/);
});

test("completion scripts include every flag from --help, commands, and providers", async () => {
  const help = await run(["--help"]);
  assert.equal(help.code, 0);

  const optionsBlock = help.out.split("\nOptions\n")[1]?.split("\nExit codes\n")[0] ?? "";
  const longFlags = [...optionsBlock.matchAll(/--([a-z-]+)/g)].map((m) => m[1]!);
  const shortFlags = [...optionsBlock.matchAll(/(?:^|\s)-([a-z]),/g)].map((m) => m[1]!);
  assert.ok(longFlags.length >= 6);
  assert.ok(shortFlags.length >= 2);

  for (const shell of ["bash", "zsh", "fish"] as const) {
    const r = await run(["completion", shell]);
    assert.equal(r.code, 0, `completion ${shell} failed: ${r.err}`);
    for (const cmd of ["watch", "doctor", "completion"]) {
      assert.ok(r.out.includes(cmd), `${shell} completion missing command ${cmd}`);
    }
    for (const provider of PROVIDER_IDS) {
      assert.ok(r.out.includes(provider), `${shell} completion missing provider ${provider}`);
    }
    for (const flag of longFlags) {
      if (shell === "fish") {
        assert.ok(r.out.includes(`-l ${flag}`), `fish completion missing -l ${flag}`);
      } else {
        assert.ok(r.out.includes(`--${flag}`), `${shell} completion missing --${flag}`);
      }
    }
    for (const short of shortFlags) {
      if (shell === "fish") {
        assert.ok(r.out.includes(`-s ${short}`), `fish completion missing -s ${short}`);
      } else {
        assert.ok(r.out.includes(`-${short}`), `${shell} completion missing -${short}`);
      }
    }

    if (shell === "bash" || shell === "zsh") {
      const check = spawnSync(shell, ["-n"], { input: r.out, encoding: "utf8" });
      if (check.error && (check.error as NodeJS.ErrnoException).code === "ENOENT") continue;
      assert.equal(check.status, 0, `${shell} -n failed: ${check.stderr}`);
    }
  }
});

test("completion rejects missing, unknown, or extra arguments", async () => {
  assert.equal((await run(["completion"])).code, 1);
  assert.equal((await run(["completion", "tcsh"])).code, 1);
  assert.equal((await run(["completion", "bash", "extra"])).code, 1);
});
