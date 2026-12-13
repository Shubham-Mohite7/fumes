import { ProviderError, requestJson } from "../http.js";
import { loadLimits } from "../limits.js";
import { buildMeters, type UsageRow } from "../meters.js";
import type { Provider, ProviderContext, ProviderResult } from "./provider.js";

// Docs: https://developers.cloudflare.com/api/resources/billing/subresources/usage/
// Announcement: https://blog.cloudflare.com/billable-usage-api/
export const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4";

const ACCOUNT_ID = /^[0-9a-f]{32}$/;

function num(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "") return Number(v);
  return Number.NaN;
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v !== "" ? v : undefined;
}

interface Envelope {
  success?: boolean;
  errors?: { code?: number; message?: string }[] | null;
  result?: unknown;
}

export function parseBillableUsage(json: unknown): UsageRow[] {
  const env = json as Envelope;
  if (!env || typeof env !== "object") throw new ProviderError("unexpected response from api.cloudflare.com");
  if (env.success === false) {
    const msg = env.errors?.[0]?.message ?? "request failed";
    throw new ProviderError(`api.cloudflare.com: ${msg}`);
  }
  if (!Array.isArray(env.result)) throw new ProviderError("unexpected response from api.cloudflare.com: no result array");
  const rows: UsageRow[] = [];
  for (const item of env.result as Record<string, unknown>[]) {
    if (item.ChargeCategory !== undefined && item.ChargeCategory !== "Usage") continue;
    const quantity = num(item.ConsumedQuantity);
    const unit = str(item.ConsumedUnit);
    const service = str(item.ServiceName) ?? str(item.ChargeDescription);
    const chargeStart = str(item.ChargePeriodStart);
    if (!unit || !service || !chargeStart || !Number.isFinite(quantity)) continue;
    rows.push({
      service,
      family: str(item.ServiceFamilyName),
      quantity,
      unit,
      chargeStart,
      chargeEnd: str(item.ChargePeriodEnd),
      billingStart: str(item.BillingPeriodStart),
      project: str(item.ZoneName),
    });
  }
  return rows;
}

export function billableUsageUrl(account: string): string {
  // No from/to: the API then returns the current billing period, and a custom range
  // returns nothing unless it includes the billing cycle anchor day.
  return `${CLOUDFLARE_API}/accounts/${account}/billable-usage`;
}

export const cloudflare: Provider = {
  id: "cloudflare",
  async check(ctx: ProviderContext): Promise<ProviderResult> {
    const token = ctx.config.cloudflareToken;
    const account = ctx.config.cloudflareAccount;
    if (!token) throw new ProviderError("FUMES_CLOUDFLARE_TOKEN is not set");
    if (!account) throw new ProviderError("FUMES_CLOUDFLARE_ACCOUNT is not set");
    if (!ACCOUNT_ID.test(account)) throw new ProviderError("FUMES_CLOUDFLARE_ACCOUNT should be the 32-character account ID");
    const json = await requestJson(billableUsageUrl(account), { fetch: ctx.fetch, token });
    const rows = parseBillableUsage(json);
    const { meters, extras } = buildMeters(rows, {
      provider: "cloudflare",
      limits: loadLimits("cloudflare"),
      now: ctx.now,
      windowDays: ctx.windowDays,
      fallbackProject: "account",
    });
    const zones = new Set(rows.map((r) => r.project).filter(Boolean));
    return {
      meters,
      extras,
      projects: [],
      projectCount: zones.size,
      ...(rows.length === 0 ? { note: "no billable usage rows for this period" } : {}),
    };
  },
};
