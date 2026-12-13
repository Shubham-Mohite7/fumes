export type ProviderId = "vercel" | "cloudflare" | "supabase";

export const PROVIDER_IDS: readonly ProviderId[] = ["vercel", "cloudflare", "supabase"];

export type Period = "month" | "day" | "rolling30" | "total";

export type ProjectionKind = "full" | "fine" | "resets" | "over" | "insufficient" | "unknown";

export interface Projection {
  kind: ProjectionKind;
  days: number | null;
  text: string;
}

export interface Meter {
  provider: ProviderId;
  meter: string;
  project: string;
  projects: { name: string; used: number }[];
  used: number;
  unit: string;
  limit: number | null;
  percent: number | null;
  period: Period;
  periodEnd: string | null;
  asOf: string | null;
  pacePerDay: number | null;
  projection: Projection;
  source: string | null;
  note?: string;
}

/** Usage the provider reported that matches no free-tier limit we have on file. */
export interface ExtraUsage {
  provider: ProviderId;
  service: string;
  used: number;
  unit: string;
}

export type ActivityRisk = "low" | "at-risk" | "unknown" | "n/a";

export interface ProjectStatus {
  provider: ProviderId;
  project: string;
  ref: string;
  status: string;
  paused: boolean;
  plan: string | null;
  /** API requests over the last 7 days, or null when the Management API did not give us a number. */
  apiRequests7d: number | null;
  risk: ActivityRisk;
  detail: string;
}

export interface ProviderReport {
  provider: ProviderId;
  state: "ok" | "error" | "skipped";
  error?: string;
  meters: Meter[];
  extras: ExtraUsage[];
  projects: ProjectStatus[];
  projectCount: number;
  note?: string;
}

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;
