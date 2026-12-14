import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { ENV_VARS, isConfigured, loadConfig, type Config } from "./config.js";
import { DEMO_CONFIG, demoFetch } from "./demo.js";
import { colorEnabled, renderTable, type SortMode } from "./render.js";
import { EXIT, exitCodeFor, runChecks, warningsFor } from "./run.js";
import { PROVIDER_IDS, type FetchFn, type ProviderId, type ProviderReport } from "./types.js";

export interface Io {
  out: (s: string) => void;
  err: (s: string) => void;
  isTTY: boolean;
}

export interface MainDeps {
  env?: NodeJS.ProcessEnv;
  fetch?: FetchFn;
  now?: Date;
  io?: Io;
  timeZone?: string;
}

export function version(): string {
  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };
  return pkg.version;
}

export const HELP = `fumes: how much of each free tier your side projects have used

Usage
  fumes [provider]            check every configured provider, or just one
  fumes watch [provider]      single check for cron; exit 2 if a meter is past --warn
  fumes doctor                show which providers are configured and reachable

Providers
  vercel        FUMES_VERCEL_TOKEN, optional FUMES_VERCEL_TEAM (team ID or slug)
  cloudflare    FUMES_CLOUDFLARE_TOKEN (Billing Read) and FUMES_CLOUDFLARE_ACCOUNT
  supabase      FUMES_SUPABASE_TOKEN (personal access token)

Options
  --json          print JSON instead of a table
  --since <Nd>    days of history used for the pace, default 7d
  --sort used     order rows by percent used, highest first (table only)
  --warn <pct>    warning threshold in percent, default 80
  --no-color      plain output (NO_COLOR is respected too)
  -h, --help      show this help
  -v, --version   show the version

Exit codes
  0  checked, nothing past the threshold
  1  bad arguments
  2  watch: a meter is at or past --warn, or over its free limit
  3  a configured provider could not be checked

Tokens are read from the environment and only sent to the provider they belong to.
Try it without accounts: FUMES_DEMO=1 fumes
`;

class UsageError extends Error {}

function parseSince(v: string | undefined): number {
  if (v === undefined) return 7;
  const m = /^(\d+)d?$/.exec(v.trim());
  const n = m ? Number(m[1]) : Number.NaN;
  if (!Number.isInteger(n) || n < 2 || n > 365) throw new UsageError(`--since expects a number of days like 7d (2 to 365), got "${v}"`);
  return n;
}

function parseWarn(v: string | undefined): number {
  if (v === undefined) return 80;
  const n = Number(v.trim().replace(/%$/, ""));
  if (!Number.isFinite(n) || n <= 0 || n > 1000) throw new UsageError(`--warn expects a percentage like 80, got "${v}"`);
  return n;
}

function parseSort(v: string | undefined): SortMode {
  if (v === undefined) return "default";
  if (v === "used") return "used";
  throw new UsageError(`--sort expects "used", got "${v}"`);
}

function parseProvider(v: string | undefined): ProviderId | undefined {
  if (v === undefined) return undefined;
  if ((PROVIDER_IDS as readonly string[]).includes(v)) return v as ProviderId;
  throw new UsageError(`unknown provider or command "${v}". Try: ${PROVIDER_IDS.join(", ")}, watch, doctor`);
}

function toJson(reports: ProviderReport[], extra: Record<string, unknown>): string {
  return JSON.stringify({ tool: "fumes", version: version(), ...extra, providers: reports }, null, 2) + "\n";
}

async function doctor(cfg: Config, deps: Required<Pick<MainDeps, "now">> & { fetch: FetchFn; io: Io; json: boolean }): Promise<number> {
  const configured = PROVIDER_IDS.filter((id) => cfg.demo || isConfigured(cfg, id));
  const reports = configured.length
    ? await Promise.all(configured.map(async (id) => (await runChecks({ config: cfg, fetch: deps.fetch, now: deps.now, windowDays: 7, only: id }))[0]!))
    : [];
  const byId = new Map(reports.map((r) => [r.provider, r]));
  const rows = PROVIDER_IDS.map((id) => {
    const r = byId.get(id);
    const env = ENV_VARS[id];
    const tokenSet = cfg.demo || isConfigured(cfg, id);
    const reach = !r ? "skipped" : r.state === "ok" ? "reachable" : `not reachable: ${r.error}`;
    const found = r?.state === "ok" ? (id === "supabase" ? `${r.projects.length} projects` : `${r.meters.length} meters`) : undefined;
    return { provider: id, tokenVar: env.token, tokenSet, reachable: r?.state === "ok", detail: found ? `${reach}, ${found}` : reach };
  });

  if (deps.json) {
    deps.io.out(JSON.stringify({ tool: "fumes", version: version(), demo: cfg.demo, node: process.versions.node, providers: rows }, null, 2) + "\n");
  } else {
    const lines = [`fumes doctor${cfg.demo ? " · DEMO, sample data" : ""}`, ""];
    for (const r of rows) {
      const tok = cfg.demo ? "sample token" : r.tokenSet ? `${r.tokenVar} set` : `${r.tokenVar} not set`;
      lines.push(`  ${r.provider.padEnd(10)}  ${tok.padEnd(30)}  ${r.detail}`);
    }
    if (!cfg.demo && cfg.cloudflareToken && !cfg.cloudflareAccount) lines.push("", "  cloudflare also needs FUMES_CLOUDFLARE_ACCOUNT");
    lines.push("", `  node ${process.versions.node}`);
    if (configured.length === 0) lines.push("", "  No tokens found. Set one of the variables above, or try FUMES_DEMO=1 fumes.");
    deps.io.out(lines.join("\n") + "\n");
  }
  return reports.some((r) => r.state === "error") ? EXIT.notChecked : EXIT.ok;
}

export async function main(argv: string[], deps: MainDeps = {}): Promise<number> {
  const env = deps.env ?? process.env;
  const io: Io = deps.io ?? {
    out: (s) => process.stdout.write(s),
    err: (s) => process.stderr.write(s),
    isTTY: Boolean(process.stdout.isTTY),
  };
  const now = deps.now ?? new Date();

  let values: { json?: boolean; since?: string; sort?: string; warn?: string; help?: boolean; version?: boolean; "no-color"?: boolean };
  let positionals: string[];
  try {
    ({ values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        json: { type: "boolean" },
        since: { type: "string" },
        sort: { type: "string" },
        warn: { type: "string" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
        "no-color": { type: "boolean" },
      },
    }));
  } catch (e) {
    io.err(`fumes: ${e instanceof Error ? e.message : String(e)}\nRun fumes --help for usage.\n`);
    return EXIT.usage;
  }

  if (values.help || positionals[0] === "help") {
    io.out(HELP);
    return EXIT.ok;
  }
  if (values.version) {
    io.out(`${version()}\n`);
    return EXIT.ok;
  }

  const loaded = loadConfig(env);
  const cfg = loaded.demo ? DEMO_CONFIG : loaded;
  const fetchFn = deps.fetch ?? (cfg.demo ? demoFetch(now) : (globalThis.fetch as FetchFn));
  const json = Boolean(values.json);

  try {
    const [first, second, ...rest] = positionals;
    if (first === "doctor") {
      if (second !== undefined) throw new UsageError("doctor takes no arguments");
      return await doctor(cfg, { now, fetch: fetchFn, io, json });
    }
    const watch = first === "watch";
    const only = parseProvider(watch ? second : first);
    const extra = watch ? rest : positionals.slice(1);
    if (extra.length > 0) throw new UsageError(`unexpected argument "${extra[0]}"`);
    const windowDays = parseSince(values.since);
    const sort = parseSort(values.sort);
    const warnAt = parseWarn(values.warn);

    const reports = await runChecks({ config: cfg, fetch: fetchFn, now, windowDays, only });
    const code = exitCodeFor(reports, { watch, warnAt });
    const visible = reports.filter((r) => r.state !== "skipped");

    if (json) {
      io.out(
        toJson(visible, {
          demo: cfg.demo,
          checkedAt: now.toISOString(),
          windowDays,
          warnAt,
          exitCode: code,
          warnings: warningsFor(visible, warnAt),
        }),
      );
    } else if (!watch || code !== EXIT.ok) {
      // watch stays silent when all is well, so cron only mails when something needs a look.
      const color = !values["no-color"] && colorEnabled(env, io.isTTY);
      io.out(renderTable(reports, { now, warnAt, style: { color }, demo: cfg.demo, sort, timeZone: deps.timeZone }));
    }
    return code;
  } catch (e) {
    if (e instanceof UsageError) {
      io.err(`fumes: ${e.message}\nRun fumes --help for usage.\n`);
      return EXIT.usage;
    }
    throw e;
  }
}
