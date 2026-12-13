import { ProviderError, requestJson } from "../http.js";
import type { ActivityRisk, ProjectStatus } from "../types.js";
import type { Provider, ProviderContext, ProviderResult } from "./provider.js";

// Docs: https://supabase.com/docs/reference/api/v1-list-all-projects
//       https://supabase.com/docs/reference/api/v1-get-project-usage-api-count
//       https://supabase.com/docs/guides/platform/free-project-pausing
export const SUPABASE_API = "https://api.supabase.com";

interface ApiProject {
  ref: string;
  name: string;
  organization_slug?: string;
  status: string;
}

export function parseProjects(json: unknown): ApiProject[] {
  if (!Array.isArray(json)) throw new ProviderError("unexpected response from api.supabase.com: expected a list of projects");
  return json
    .filter((p): p is Record<string, unknown> => !!p && typeof p === "object")
    .filter((p) => typeof p.ref === "string" && typeof p.status === "string")
    .map((p) => ({
      ref: p.ref as string,
      name: typeof p.name === "string" ? p.name : (p.ref as string),
      organization_slug: typeof p.organization_slug === "string" ? p.organization_slug : undefined,
      status: p.status as string,
    }));
}

export function parsePlan(json: unknown): string | null {
  if (!json || typeof json !== "object") return null;
  const plan = (json as Record<string, unknown>).plan;
  return typeof plan === "string" ? plan : null;
}

/** Sums every bucket the endpoint returns. Returns null when the body carries an error. */
export function parseApiCounts(json: unknown): number | null {
  if (!json || typeof json !== "object") return null;
  const o = json as Record<string, unknown>;
  if (o.error) return null;
  if (!Array.isArray(o.result)) return null;
  let total = 0;
  for (const b of o.result as Record<string, unknown>[]) {
    for (const k of ["total_auth_requests", "total_realtime_requests", "total_rest_requests", "total_storage_requests"]) {
      const v = b[k];
      if (typeof v === "number" && Number.isFinite(v)) total += v;
    }
  }
  return total;
}

const STATUS_LABEL: Record<string, string> = {
  ACTIVE_HEALTHY: "active",
  ACTIVE_UNHEALTHY: "unhealthy",
  // Supabase's own dashboard treats INACTIVE as paused.
  INACTIVE: "PAUSED",
  PAUSING: "PAUSING",
};

export function statusLabel(status: string): string {
  return STATUS_LABEL[status] ?? status.toLowerCase().replace(/_/g, " ");
}

export function assess(p: { status: string; plan: string | null; apiRequests7d: number | null }): { risk: ActivityRisk; detail: string } {
  if (p.status === "INACTIVE") return { risk: "n/a", detail: "paused, resume it in the dashboard" };
  if (p.status === "PAUSING") return { risk: "n/a", detail: "pausing now" };
  if (p.plan !== null && p.plan !== "free") return { risk: "n/a", detail: `${p.plan} plan, not paused for inactivity` };
  if (!p.status.startsWith("ACTIVE")) return { risk: "unknown", detail: "status only" };
  if (p.apiRequests7d === null) return { risk: "unknown", detail: "status only" };
  if (p.apiRequests7d === 0) return { risk: "at-risk", detail: "0 API requests in 7d, may pause" };
  return { risk: "low", detail: `${p.apiRequests7d.toLocaleString("en-US")} API requests in 7d` };
}

async function orgPlan(ctx: ProviderContext, token: string, slug: string): Promise<string | null> {
  try {
    return parsePlan(await requestJson(`${SUPABASE_API}/v1/organizations/${encodeURIComponent(slug)}`, { fetch: ctx.fetch, token }));
  } catch {
    return null;
  }
}

async function apiCounts(ctx: ProviderContext, token: string, ref: string): Promise<number | null> {
  try {
    const url = `${SUPABASE_API}/v1/projects/${encodeURIComponent(ref)}/analytics/endpoints/usage.api-counts?interval=7day`;
    return parseApiCounts(await requestJson(url, { fetch: ctx.fetch, token }));
  } catch {
    // Missing analytics scope or a transient error: fall back to status only, never to "0 requests".
    return null;
  }
}

export const supabase: Provider = {
  id: "supabase",
  async check(ctx: ProviderContext): Promise<ProviderResult> {
    const token = ctx.config.supabaseToken;
    if (!token) throw new ProviderError("FUMES_SUPABASE_TOKEN is not set");
    const projects = parseProjects(await requestJson(`${SUPABASE_API}/v1/projects`, { fetch: ctx.fetch, token }));

    const slugs = [...new Set(projects.map((p) => p.organization_slug).filter((s): s is string => !!s))];
    const plans = new Map<string, string | null>();
    await Promise.all(slugs.map(async (s) => plans.set(s, await orgPlan(ctx, token, s))));

    const statuses: ProjectStatus[] = await Promise.all(
      projects.map(async (p) => {
        const plan = p.organization_slug ? (plans.get(p.organization_slug) ?? null) : null;
        const wantsActivity = p.status.startsWith("ACTIVE") && (plan === null || plan === "free");
        const apiRequests7d = wantsActivity ? await apiCounts(ctx, token, p.ref) : null;
        const { risk, detail } = assess({ status: p.status, plan, apiRequests7d });
        return {
          provider: "supabase" as const,
          project: p.name,
          ref: p.ref,
          status: statusLabel(p.status),
          paused: p.status === "INACTIVE",
          plan,
          apiRequests7d,
          risk,
          detail,
        };
      }),
    );
    return { meters: [], extras: [], projects: statuses, projectCount: statuses.length };
  },
};
