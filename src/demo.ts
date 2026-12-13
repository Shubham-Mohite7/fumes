/**
 * SAMPLE DATA ONLY. FUMES_DEMO=1 serves these made-up responses through the real
 * provider parsers so the README and demo recording work without any accounts.
 * Every project name and number below is invented.
 */
import type { Config } from "./config.js";
import type { FetchFn } from "./types.js";

const DAY_MS = 86_400_000;

export const DEMO_CONFIG: Config = {
  vercelToken: "sample-token",
  cloudflareToken: "sample-token",
  cloudflareAccount: "0".repeat(32),
  supabaseToken: "sample-token",
  demo: true,
};

function dayStart(now: Date, back: number, hourUtc: number): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hourUtc));
  return new Date(d.getTime() - back * DAY_MS);
}

/** Spreads `total` over `days` days so the last 7 days run at `recentPerDay`. */
function series(total: number, days: number, recentPerDay: number): number[] {
  const recent = Math.min(7, days);
  const early = days - recent;
  const earlyEach = early > 0 ? Math.max(0, (total - recent * recentPerDay) / early) : 0;
  return Array.from({ length: days }, (_, i) => (i < early ? earlyEach : recentPerDay));
}

interface SampleVercel {
  service: string;
  unit: string;
  split: Record<string, number>;
  total: number;
  recentPerDay: number;
}

const SAMPLE_VERCEL: SampleVercel[] = [
  { service: "Fast Data Transfer", unit: "GB", split: { "sample-image-editor": 0.86, "sample-portfolio": 0.14 }, total: 71, recentPerDay: 4.9 },
  { service: "Edge Requests", unit: "Requests", split: { "sample-image-editor": 0.5, "sample-portfolio": 0.3, "sample-docs": 0.2 }, total: 480_000, recentPerDay: 20_000 },
  { service: "Function Invocations", unit: "Invocations", split: { "sample-image-editor": 1 }, total: 340_000, recentPerDay: 22_000 },
  { service: "Blob Data Transfer", unit: "GB", split: { "sample-docs": 1 }, total: 0.4, recentPerDay: 0.03 },
];

function sampleVercelJsonl(now: Date): string {
  const days = 12;
  const periodStart = dayStart(now, days, 8);
  const periodEnd = new Date(periodStart.getTime() + 30 * DAY_MS);
  const lines: string[] = [];
  for (const s of SAMPLE_VERCEL) {
    series(s.total, days, s.recentPerDay).forEach((value, i) => {
      const start = new Date(periodStart.getTime() + i * DAY_MS);
      for (const [project, share] of Object.entries(s.split)) {
        lines.push(
          JSON.stringify({
            BilledCost: "0",
            BillingAccountId: "team_sample0000000000000000",
            BillingAccountName: "sample-team",
            BillingCurrency: "USD",
            BillingPeriodEnd: periodEnd.toISOString(),
            BillingPeriodStart: periodStart.toISOString(),
            ChargeCategory: "Usage",
            ChargeClass: null,
            ChargeDescription: s.service,
            ChargePeriodEnd: new Date(start.getTime() + DAY_MS).toISOString(),
            ChargePeriodStart: start.toISOString(),
            ConsumedQuantity: String(Math.round(value * share * 1000) / 1000),
            ConsumedUnit: s.unit,
            ContractedCost: "0",
            EffectiveCost: "0",
            HostProviderName: "Vercel",
            InvoiceIssuerName: "Vercel",
            ListCost: "0",
            PricingCategory: "Standard",
            PricingCurrency: "USD",
            PricingQuantity: "0",
            PricingUnit: "USD",
            ProviderName: "Vercel",
            PublisherName: "Vercel",
            RegionId: null,
            RegionName: null,
            ServiceCategory: "Networking",
            ServiceName: s.service,
            ServiceProviderName: "Vercel",
            SkuId: "sample",
            SkuPriceId: "sample",
            SubAccountId: "team_sample0000000000000000",
            SubAccountName: "sample-team",
            SubAccountType: "Team",
            Tags: { ProjectId: `prj_${project}`, ProjectName: project },
            x_CostAttribution: null,
            x_ServiceCategory: null,
          }),
        );
      }
    });
  }
  return lines.join("\n") + "\n";
}

interface SampleCloudflare {
  service: string;
  family: string;
  unit: string;
  daily: number[];
}

function sampleCloudflare(now: Date): unknown {
  const days = 12;
  const periodStart = dayStart(now, days, 0);
  const samples: SampleCloudflare[] = [
    { service: "Workers Requests", family: "Workers", unit: "Requests", daily: series(0, days, 0).map((_, i) => 60_000 + i * 2_900) },
    { service: "D1 Rows Read", family: "D1", unit: "Rows", daily: series(0, days, 0).map(() => 600_000) },
    { service: "R2 Class B Operations", family: "R2", unit: "Requests", daily: series(2_300_000, days, 190_000) },
  ];
  const result: Record<string, unknown>[] = [];
  for (const s of samples) {
    let cumulated = 0;
    s.daily.forEach((value, i) => {
      const start = new Date(periodStart.getTime() + i * DAY_MS);
      cumulated += value;
      result.push({
        BilledCost: 0,
        BillingAccountId: "0".repeat(32),
        BillingAccountName: "sample-account",
        BillingCurrency: "USD",
        BillingPeriodStart: periodStart.toISOString(),
        ChargeCategory: "Usage",
        ChargeClass: null,
        ChargeDescription: s.service,
        ChargePeriodEnd: new Date(start.getTime() + DAY_MS).toISOString(),
        ChargePeriodStart: start.toISOString(),
        ConsumedQuantity: Math.round(value),
        ConsumedUnit: s.unit,
        ContractedCost: 0,
        CumulatedContractedCost: 0,
        CumulatedPricingQuantity: Math.round(cumulated),
        EffectiveCost: 0,
        HostProviderName: "Cloudflare",
        InvoiceIssuerName: "Cloudflare",
        ListCost: 0,
        PricingQuantity: Math.round(value),
        PricingUnit: "Count",
        ServiceName: s.service,
        ServiceProviderName: "Cloudflare",
        ServiceFamilyName: s.family,
        SubscriptionId: "sample",
        ZoneId: null,
        ZoneName: null,
      });
    });
  }
  return { success: true, errors: [], messages: [], result };
}

const SAMPLE_SUPABASE = [
  { ref: "sampleaaaaaaaaaaaaaa", name: "sample-habit-tracker", status: "ACTIVE_HEALTHY", requests: [210, 180, 160, 240, 190, 150, 154] },
  { ref: "samplebbbbbbbbbbbbbb", name: "sample-blog-comments", status: "INACTIVE", requests: [] },
  { ref: "samplecccccccccccccc", name: "sample-landing", status: "ACTIVE_HEALTHY", requests: [0, 0, 0, 0, 0, 0, 0] },
];

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

export function demoFetch(now: Date): FetchFn {
  return async (input: string): Promise<Response> => {
    const url = new URL(input);
    if (url.host === "api.vercel.com" && url.pathname === "/v1/billing/charges") {
      return new Response(sampleVercelJsonl(now), { status: 200, headers: { "content-type": "application/jsonl" } });
    }
    if (url.host === "api.cloudflare.com" && url.pathname.endsWith("/billable-usage")) return json(sampleCloudflare(now));
    if (url.host === "api.supabase.com") {
      if (url.pathname === "/v1/projects") {
        return json(
          SAMPLE_SUPABASE.map((p) => ({
            id: p.ref,
            ref: p.ref,
            organization_id: "sample-org",
            organization_slug: "sample-org",
            name: p.name,
            region: "us-east-1",
            created_at: "2026-01-01T00:00:00Z",
            status: p.status,
            database: { host: `db.${p.ref}.supabase.co`, version: "17", postgres_engine: "17", release_channel: "ga" },
          })),
        );
      }
      if (url.pathname.startsWith("/v1/organizations/")) return json({ id: "sample-org", name: "sample-org", plan: "free" });
      const m = /^\/v1\/projects\/([a-z]+)\/analytics\/endpoints\/usage\.api-counts$/.exec(url.pathname);
      const p = m && SAMPLE_SUPABASE.find((x) => x.ref === m[1]);
      if (p) {
        return json({
          result: p.requests.map((n, i) => ({
            timestamp: new Date(now.getTime() - (7 - i) * DAY_MS).toISOString(),
            total_auth_requests: Math.round(n * 0.2),
            total_realtime_requests: 0,
            total_rest_requests: n - Math.round(n * 0.2),
            total_storage_requests: 0,
          })),
        });
      }
    }
    return new Response(JSON.stringify({ message: "not in sample data" }), { status: 404 });
  };
}
