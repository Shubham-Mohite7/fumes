import { ProviderError, request } from "../http.js";
import { loadLimits } from "../limits.js";
import { buildMeters, type UsageRow } from "../meters.js";
import type { Provider, ProviderContext, ProviderResult } from "./provider.js";

// Docs: https://vercel.com/docs/rest-api/billing/list-focus-billing-charges
export const VERCEL_API = "https://api.vercel.com";

const DAY_MS = 86_400_000;

function num(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "") return Number(v);
  return Number.NaN;
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v !== "" && v !== "null" ? v : undefined;
}

/** Tags is documented as an object with ProjectId and ProjectName; accept a JSON string too. */
function projectFromTags(tags: unknown): string | undefined {
  let t = tags;
  if (typeof t === "string") {
    try {
      t = JSON.parse(t);
    } catch {
      return undefined;
    }
  }
  if (!t || typeof t !== "object") return undefined;
  const o = t as Record<string, unknown>;
  return str(o.ProjectName) ?? str(o.projectName) ?? str(o.ProjectId) ?? str(o.projectId);
}

export function parseCharges(jsonl: string): { rows: UsageRow[]; team?: string } {
  const rows: UsageRow[] = [];
  let team: string | undefined;
  const lines = jsonl.split("\n");
  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let o: Record<string, unknown>;
    try {
      o = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      throw new ProviderError(`unexpected response from api.vercel.com: line ${i + 1} is not JSON`);
    }
    team ??= str(o.SubAccountName);
    if (o.ChargeCategory !== "Usage") return;
    const quantity = num(o.ConsumedQuantity);
    const unit = str(o.ConsumedUnit);
    const service = str(o.ServiceName) ?? str(o.ChargeDescription);
    const chargeStart = str(o.ChargePeriodStart);
    if (!unit || !service || !chargeStart || !Number.isFinite(quantity)) return;
    rows.push({
      service,
      quantity,
      unit,
      chargeStart,
      chargeEnd: str(o.ChargePeriodEnd),
      billingStart: str(o.BillingPeriodStart),
      billingEnd: str(o.BillingPeriodEnd),
      project: projectFromTags(o.Tags),
    });
  });
  return { rows, team };
}

export function chargesUrl(now: Date, windowDays: number, team?: string): string {
  // 35 days covers a full monthly period plus the pace window.
  const back = Math.max(35, windowDays + 1);
  const from = new Date(now.getTime() - back * DAY_MS);
  from.setUTCHours(0, 0, 0, 0);
  const params = new URLSearchParams({ from: from.toISOString(), to: now.toISOString() });
  if (team) params.set(team.startsWith("team_") ? "teamId" : "slug", team);
  return `${VERCEL_API}/v1/billing/charges?${params.toString()}`;
}

export const vercel: Provider = {
  id: "vercel",
  async check(ctx: ProviderContext): Promise<ProviderResult> {
    const token = ctx.config.vercelToken;
    if (!token) throw new ProviderError("FUMES_VERCEL_TOKEN is not set");
    const body = await request(chargesUrl(ctx.now, ctx.windowDays, ctx.config.vercelTeam), {
      fetch: ctx.fetch,
      token,
      accept: "application/jsonl, application/json",
    });
    const { rows, team } = parseCharges(body);
    const { meters, extras } = buildMeters(rows, {
      provider: "vercel",
      limits: loadLimits("vercel"),
      now: ctx.now,
      windowDays: ctx.windowDays,
      fallbackProject: team ?? "team",
    });
    const projectNames = new Set(rows.map((r) => r.project).filter(Boolean));
    return {
      meters,
      extras,
      projects: [],
      projectCount: projectNames.size,
      ...(rows.length === 0 ? { note: "no usage rows in this period" } : {}),
    };
  },
};
