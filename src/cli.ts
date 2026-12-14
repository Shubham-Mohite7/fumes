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

export interface FlagDef {
  name: string;
  type: "boolean" | "string";
  short?: string;
  arg?: string;
  description: string;
  values?: readonly string[];
}

export const COMMANDS = [
  { name: "watch", usage: "fumes watch [provider]", description: "single check for cron; exit 2 if a meter is past --warn" },
  { name: "doctor", usage: "fumes doctor", description: "show which providers are configured and reachable" },
  { name: "completion", usage: "fumes completion <shell>", description: "print shell completion script (bash, zsh, fish)" },
] as const;

export const SHELLS = ["bash", "zsh", "fish"] as const;
export type Shell = (typeof SHELLS)[number];

export const FLAGS: readonly FlagDef[] = [
  { name: "json", type: "boolean", description: "print JSON instead of a table" },
  { name: "since", type: "string", arg: "<Nd>", description: "days of history used for the pace, default 7d" },
  { name: "sort", type: "string", arg: "used", description: "order rows by percent used, highest first (table only)", values: ["used"] },
  { name: "warn", type: "string", arg: "<pct>", description: "warning threshold in percent, default 80" },
  { name: "no-color", type: "boolean", description: "plain output (NO_COLOR is respected too)" },
  { name: "help", type: "boolean", short: "h", description: "show this help" },
  { name: "version", type: "boolean", short: "v", description: "show the version" },
];

const PARSE_OPTIONS = Object.fromEntries(
  FLAGS.map((f) => [f.name, f.short ? { type: f.type, short: f.short } : { type: f.type }]),
);

function formatHelpUsage(): string {
  const rows = [
    { usage: "fumes [provider]", description: "check every configured provider, or just one" },
    ...COMMANDS.map((c) => ({ usage: c.usage, description: c.description })),
  ];
  const width = Math.max(...rows.map((r) => r.usage.length));
  return rows.map((r) => `  ${r.usage.padEnd(width + 4)}${r.description}`).join("\n");
}

function formatHelpOptions(): string {
  const labels = FLAGS.map((f) => {
    const long = f.arg ? `--${f.name} ${f.arg}` : `--${f.name}`;
    return f.short ? `-${f.short}, ${long}` : long;
  });
  const width = Math.max(...labels.map((l) => l.length));
  return FLAGS.map((f, i) => `  ${labels[i]!.padEnd(width + 3)}${f.description}`).join("\n");
}

export const HELP = `fumes: how much of each free tier your side projects have used

Usage
${formatHelpUsage()}

Providers
  vercel        FUMES_VERCEL_TOKEN, optional FUMES_VERCEL_TEAM (team ID or slug)
  cloudflare    FUMES_CLOUDFLARE_TOKEN (Billing Read) and FUMES_CLOUDFLARE_ACCOUNT
  supabase      FUMES_SUPABASE_TOKEN (personal access token)

Options
${formatHelpOptions()}

Exit codes
  0  checked, nothing past the threshold
  1  bad arguments
  2  watch: a meter is at or past --warn, or over its free limit
  3  a configured provider could not be checked

Tokens are read from the environment and only sent to the provider they belong to.
Try it without accounts: FUMES_DEMO=1 fumes
`;

function escSingle(s: string): string {
  return s.replace(/'/g, `'\\''`);
}

function escFish(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

export function completionScript(shell: Shell): string {
  const providers = PROVIDER_IDS.join(" ");
  const commands = COMMANDS.map((c) => c.name).join(" ");
  const shells = SHELLS.join(" ");
  const allFlags = FLAGS.flatMap((f) => (f.short ? [`-${f.short}`, `--${f.name}`] : [`--${f.name}`])).join(" ");
  const stringFlags = FLAGS.filter((f) => f.type === "string").map((f) => `--${f.name}`);

  if (shell === "bash") {
    const valuedCases = FLAGS.filter((f) => f.values?.length)
      .map((f) => `    --${f.name})\n      COMPREPLY=( $(compgen -W "${f.values!.join(" ")}" -- "$cur") )\n      return\n      ;;`)
      .join("\n");
    const freeStringFlags = FLAGS.filter((f) => f.type === "string" && !f.values?.length)
      .map((f) => `--${f.name}`)
      .join("|");

    return `_fumes() {
  local cur prev first i word skip
  cur="\${COMP_WORDS[COMP_CWORD]}"
  prev=""
  if [ "$COMP_CWORD" -gt 0 ]; then
    prev="\${COMP_WORDS[COMP_CWORD-1]}"
  fi

  case "$prev" in
${valuedCases}
    ${freeStringFlags})
      return
      ;;
  esac

  if [[ "$cur" == -* ]]; then
    COMPREPLY=( $(compgen -W "${allFlags}" -- "$cur") )
    return
  fi

  first=""
  skip=0
  for (( i = 1; i < COMP_CWORD; i++ )); do
    word="\${COMP_WORDS[i]}"
    if [ "$skip" -eq 1 ]; then
      skip=0
      continue
    fi
    case "$word" in
      ${stringFlags.join("|")}) skip=1 ;;
      -*) ;;
      *) first="$word"; break ;;
    esac
  done

  case "$first" in
    watch)
      COMPREPLY=( $(compgen -W "${providers}" -- "$cur") )
      ;;
    completion)
      COMPREPLY=( $(compgen -W "${shells}" -- "$cur") )
      ;;
    doctor)
      COMPREPLY=()
      ;;
    "")
      COMPREPLY=( $(compgen -W "${commands} ${providers}" -- "$cur") )
      ;;
    *)
      COMPREPLY=()
      ;;
  esac
}
complete -F _fumes fumes
`;
  }

  if (shell === "zsh") {
    const cmdLines = COMMANDS.map((c) => `    '${c.name}:${escSingle(c.description)}'`).join("\n");
    const flagLines = FLAGS.map((f) => {
      const desc = escSingle(f.description.replace(/\[/g, "\\[").replace(/\]/g, "\\]"));
      const argSpec = f.values?.length
        ? `:${f.name}:(${f.values.join(" ")})`
        : f.type === "string"
          ? `:${f.arg ?? f.name}:`
          : "";
      if (f.short) {
        return `    '(-${f.short} --${f.name})'{-${f.short},--${f.name}}'[${desc}]${argSpec}'`;
      }
      return `    '--${f.name}[${desc}]${argSpec}'`;
    }).join("\n");

    return `#compdef fumes

_fumes() {
  local -a commands providers shells flags
  commands=(
${cmdLines}
  )
  providers=(${providers})
  shells=(${shells})
  flags=(
${flagLines}
  )

  _arguments -C \\
    $flags \\
    '1:command or provider:->first' \\
    '2:argument:->second' \\
    '*::arg:->rest'

  case "$state" in
    first)
      _describe -t commands 'command' commands
      _describe -t providers 'provider' providers
      ;;
    second)
      case "$words[2]" in
        watch)
          _describe -t providers 'provider' providers
          ;;
        completion)
          _describe -t shells 'shell' shells
          ;;
      esac
      ;;
  esac
}

if [ "$funcstack[1]" = "_fumes" ]; then
  _fumes "$@"
else
  compdef _fumes fumes
fi
`;
  }

  const fishCommands = COMMANDS.map(
    (c) => `complete -c fumes -n '__fish_use_subcommand' -a '${c.name}' -d '${escFish(c.description)}'`,
  ).join("\n");
  const fishFlags = FLAGS.map((f) => {
    const parts = ["complete -c fumes"];
    if (f.short) parts.push(`-s ${f.short}`);
    parts.push(`-l ${f.name}`);
    if (f.type === "string") parts.push("-r");
    if (f.values?.length) parts.push(`-a '${f.values.join(" ")}'`);
    parts.push(`-d '${escFish(f.description)}'`);
    return parts.join(" ");
  }).join("\n");

  return `complete -c fumes -f
${fishCommands}
complete -c fumes -n '__fish_use_subcommand' -a '${providers}' -d 'Provider'
complete -c fumes -n '__fish_seen_subcommand_from watch' -a '${providers}' -d 'Provider'
complete -c fumes -n '__fish_seen_subcommand_from completion' -a '${shells}' -d 'Shell'
${fishFlags}
`;
}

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
  throw new UsageError(`unknown provider or command "${v}". Try: ${PROVIDER_IDS.join(", ")}, ${COMMANDS.map((c) => c.name).join(", ")}`);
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
    const parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: PARSE_OPTIONS,
    });
    values = parsed.values as typeof values;
    positionals = parsed.positionals;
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
    if (first === "completion") {
      if (rest.length > 0) throw new UsageError(`unexpected argument "${rest[0]}"`);
      if (!second) throw new UsageError(`completion expects a shell: ${SHELLS.join(", ")}`);
      if (!(SHELLS as readonly string[]).includes(second)) {
        throw new UsageError(`unknown shell "${second}". Try: ${SHELLS.join(", ")}`);
      }
      io.out(completionScript(second as Shell));
      return EXIT.ok;
    }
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
