import { warningsFor } from "./run.js";
import type { Meter, ProjectStatus, ProviderReport } from "./types.js";

export interface Style {
  color: boolean;
}

export function colorEnabled(env: NodeJS.ProcessEnv, isTTY: boolean | undefined): boolean {
  if (env.NO_COLOR !== undefined && env.NO_COLOR !== "") return false;
  if (env.TERM === "dumb") return false;
  return Boolean(isTTY);
}

const CODES = { red: 31, green: 32, yellow: 33, dim: 2, bold: 1 } as const;
type Tone = keyof typeof CODES;

function paint(s: string, tone: Tone | null, st: Style): string {
  if (!st.color || !tone || s === "") return s;
  return `\u001b[${CODES[tone]}m${s}\u001b[0m`;
}

function pad(s: string, w: number): string {
  return s.length >= w ? s : s + " ".repeat(w - s.length);
}

function trunc(s: string, w: number): string {
  return s.length <= w ? s : `${s.slice(0, w - 1)}~`;
}

export function bar(percent: number, cells = 10): string {
  const filled = Math.max(0, Math.min(cells, Math.round(percent / (100 / cells))));
  return "▓".repeat(filled) + "░".repeat(cells - filled);
}

export function formatQty(value: number, unit: string): string {
  const round = (n: number) => (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2)).replace(/\.0+$|(\.\d*?)0+$/, "$1");
  if (unit === "count") {
    if (value >= 1e9) return `${round(value / 1e9)}B`;
    if (value >= 1e6) return `${round(value / 1e6)}M`;
    if (value >= 1e3) return `${round(value / 1e3)}k`;
    return round(value);
  }
  if (unit === "hours") return `${round(value)} h`;
  if (unit === "GB-hours") return `${round(value)} GB-h`;
  return `${round(value)} ${unit}`;
}

function tone(m: Meter, warnAt: number): Tone | null {
  if (m.percent === null) return null;
  if (m.percent >= warnAt) return "red";
  if (m.percent >= 50) return "yellow";
  return "green";
}

function paceTone(kind: Meter["projection"]["kind"]): Tone | null {
  if (kind === "over") return "red";
  if (kind === "full") return "yellow";
  if (kind === "unknown" || kind === "insufficient") return "dim";
  return null;
}

interface Row {
  provider: string;
  project: string;
  meter: string;
  used: string;
  usedTone: Tone | null;
  pace: string;
  paceTone: Tone | null;
  kind: "meter" | "status";
  percent: number | null;
}

function meterRow(m: Meter, warnAt: number): Row {
  let used: string;
  if (m.percent !== null) {
    const pct = `${Math.round(m.percent)}%`.padStart(4);
    used = `${bar(m.percent)} ${pct}`;
  } else {
    used = `${formatQty(m.used, m.unit)} used`;
  }
  return {
    provider: m.provider,
    project: m.project,
    meter: m.period === "day" ? `${m.meter}/day` : m.meter,
    used,
    usedTone: tone(m, warnAt),
    pace: m.projection.text,
    paceTone: paceTone(m.projection.kind),
    kind: "meter",
    percent: m.percent,
  };
}

function statusRow(p: ProjectStatus): Row {
  return {
    provider: p.provider,
    project: p.project,
    meter: "status",
    used: p.status,
    usedTone: p.paused || p.status === "PAUSING" ? "red" : p.status === "active" ? "green" : "yellow",
    pace: p.detail,
    paceTone: p.risk === "at-risk" ? "yellow" : p.risk === "unknown" || p.risk === "n/a" ? "dim" : null,
    kind: "status",
    percent: null,
  };
}

export type SortMode = "default" | "used";

export interface RenderOptions {
  now: Date;
  warnAt: number;
  style: Style;
  demo: boolean;
  sort?: SortMode;
  timeZone?: string;
}

export function renderTable(reports: ProviderReport[], o: RenderOptions): string {
  const st = o.style;
  const active = reports.filter((r) => r.state !== "skipped");
  const lines: string[] = [];
  const time = o.now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: o.timeZone });
  const projectCount = active.reduce((s, r) => s + r.projectCount, 0);
  const head = [
    "fumes",
    ...(o.demo ? ["DEMO, sample data"] : []),
    `${active.length} provider${active.length === 1 ? "" : "s"}`,
    `${projectCount} project${projectCount === 1 ? "" : "s"}`,
    `checked ${time}`,
  ].join(" · ");
  lines.push(paint(head, "bold", st), "");

  if (active.length === 0) {
    lines.push(
      "  No providers configured.",
      "  Set FUMES_VERCEL_TOKEN, FUMES_CLOUDFLARE_TOKEN + FUMES_CLOUDFLARE_ACCOUNT, or FUMES_SUPABASE_TOKEN.",
      "  Run `fumes doctor` to check, or `FUMES_DEMO=1 fumes` to see sample output.",
    );
    return lines.join("\n") + "\n";
  }

  const rows: Row[] = [];
  const notes: { provider: string; text: string; tone: Tone | null }[] = [];
  for (const r of active) {
    if (r.state === "error") {
      notes.push({ provider: r.provider, text: `not checked: ${r.error}`, tone: "red" });
      continue;
    }
    for (const m of r.meters) rows.push(meterRow(m, o.warnAt));
    for (const p of r.projects) rows.push(statusRow(p));
    if (r.meters.length === 0 && r.projects.length === 0) {
      notes.push({ provider: r.provider, text: r.note ?? "nothing to report", tone: "dim" });
    }
  }

  if (o.sort === "used") {
    rows.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "status" ? 1 : -1;
      if (a.percent === null && b.percent === null) return 0;
      if (a.percent === null) return 1;
      if (b.percent === null) return -1;
      return b.percent - a.percent;
    });
  }

  const w = {
    provider: Math.max(8, ...active.map((r) => r.provider.length)),
    project: Math.min(24, Math.max(7, ...rows.map((r) => r.project.length))),
    meter: Math.min(24, Math.max(5, ...rows.map((r) => r.meter.length))),
    used: Math.max(12, ...rows.map((r) => r.used.length)),
  };
  const gap = "  ";
  if (rows.length) {
    lines.push(
      paint(
        `  ${pad("provider", w.provider)}${gap}${pad("project", w.project)}${gap}${pad("meter", w.meter)}${gap}${pad("used of free", w.used)}${gap}at this pace`,
        "dim",
        st,
      ),
    );
    for (const r of rows) {
      lines.push(
        `  ${pad(r.provider, w.provider)}${gap}${pad(trunc(r.project, w.project), w.project)}${gap}${pad(trunc(r.meter, w.meter), w.meter)}${gap}` +
          `${paint(pad(r.used, w.used), r.usedTone, st)}${gap}${paint(r.pace, r.paceTone, st)}`.trimEnd(),
      );
    }
  }
  for (const n of notes) lines.push(`  ${pad(n.provider, w.provider)}${gap}${paint(n.text, n.tone, st)}`);

  const extras = active.reduce((s, r) => s + r.extras.length, 0);
  if (extras > 0) {
    lines.push(paint(`  + ${extras} more meter${extras === 1 ? "" : "s"} with no known free limit (listed in --json)`, "dim", st));
  }

  const warnings = warningsFor(active, o.warnAt);
  const paused = warnings.filter((x) => x.message === "paused").length;
  const warnCount = warnings.length - paused;
  const foot = [
    warnCount === 0 ? "no warnings" : `${warnCount} warning${warnCount === 1 ? "" : "s"}`,
    ...(paused ? [`${paused} paused`] : []),
    "fumes --json for agents and cron",
  ].join(" · ");
  lines.push("", `  ${paint(foot, warnCount || paused ? "yellow" : "dim", st)}`);
  return lines.join("\n") + "\n";
}
