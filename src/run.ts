import { isConfigured, redact, secretsOf, type Config } from "./config.js";
import { cloudflare } from "./providers/cloudflare.js";
import type { Provider } from "./providers/provider.js";
import { supabase } from "./providers/supabase.js";
import { vercel } from "./providers/vercel.js";
import { PROVIDER_IDS, type FetchFn, type ProviderId, type ProviderReport } from "./types.js";

export const PROVIDERS: Record<ProviderId, Provider> = { vercel, cloudflare, supabase };

export const EXIT = {
  ok: 0,
  usage: 1,
  overThreshold: 2,
  notChecked: 3,
} as const;

export interface RunOptions {
  config: Config;
  fetch: FetchFn;
  now: Date;
  windowDays: number;
  only?: ProviderId;
}

export async function runChecks(o: RunOptions): Promise<ProviderReport[]> {
  const ids = o.only ? [o.only] : PROVIDER_IDS;
  const secrets = secretsOf(o.config);
  return Promise.all(
    ids.map(async (id): Promise<ProviderReport> => {
      const empty = { provider: id, meters: [], extras: [], projects: [], projectCount: 0 };
      // Asking for one provider by name and having no token is a mistake worth reporting.
      if (!o.config.demo && !isConfigured(o.config, id) && !o.only) return { ...empty, state: "skipped" };
      try {
        const r = await PROVIDERS[id].check({ fetch: o.fetch, now: o.now, windowDays: o.windowDays, config: o.config });
        return { provider: id, state: "ok", ...r };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return { ...empty, state: "error", error: redact(msg, secrets) };
      }
    }),
  );
}

export interface Warning {
  provider: ProviderId;
  project: string;
  meter: string;
  message: string;
}

export function warningsFor(reports: ProviderReport[], warnAt: number): Warning[] {
  const out: Warning[] = [];
  for (const r of reports) {
    if (r.state === "error") out.push({ provider: r.provider, project: "", meter: "", message: `not checked: ${r.error}` });
    for (const m of r.meters) {
      if (m.projection.kind === "over") out.push({ provider: r.provider, project: m.project, meter: m.meter, message: "over the free limit" });
      else if (m.percent !== null && m.percent >= warnAt) out.push({ provider: r.provider, project: m.project, meter: m.meter, message: `${Math.round(m.percent)}% used` });
      else if (m.projection.kind === "full") out.push({ provider: r.provider, project: m.project, meter: m.meter, message: m.projection.text });
    }
    for (const p of r.projects) {
      if (p.paused) out.push({ provider: r.provider, project: p.project, meter: "status", message: "paused" });
      else if (p.risk === "at-risk") out.push({ provider: r.provider, project: p.project, meter: "status", message: p.detail });
    }
  }
  return out;
}

export function overThreshold(reports: ProviderReport[], warnAt: number): boolean {
  return reports.some((r) => r.meters.some((m) => m.projection.kind === "over" || (m.percent !== null && m.percent >= warnAt)));
}

export function exitCodeFor(reports: ProviderReport[], opts: { watch: boolean; warnAt: number }): number {
  if (opts.watch && overThreshold(reports, opts.warnAt)) return EXIT.overThreshold;
  if (reports.some((r) => r.state === "error")) return EXIT.notChecked;
  if (opts.watch && !reports.some((r) => r.state === "ok")) return EXIT.notChecked;
  return EXIT.ok;
}
