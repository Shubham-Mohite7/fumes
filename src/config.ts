import type { ProviderId } from "./types.js";

export interface Config {
  vercelToken?: string;
  vercelTeam?: string;
  cloudflareToken?: string;
  cloudflareAccount?: string;
  supabaseToken?: string;
  demo: boolean;
}

export const ENV_VARS: Record<ProviderId, { token: string; extra: string[] }> = {
  vercel: { token: "FUMES_VERCEL_TOKEN", extra: ["FUMES_VERCEL_TEAM (optional)"] },
  cloudflare: { token: "FUMES_CLOUDFLARE_TOKEN", extra: ["FUMES_CLOUDFLARE_ACCOUNT"] },
  supabase: { token: "FUMES_SUPABASE_TOKEN", extra: [] },
};

function read(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const v = env[name]?.trim();
  return v ? v : undefined;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    vercelToken: read(env, "FUMES_VERCEL_TOKEN"),
    vercelTeam: read(env, "FUMES_VERCEL_TEAM"),
    cloudflareToken: read(env, "FUMES_CLOUDFLARE_TOKEN"),
    cloudflareAccount: read(env, "FUMES_CLOUDFLARE_ACCOUNT"),
    supabaseToken: read(env, "FUMES_SUPABASE_TOKEN"),
    demo: read(env, "FUMES_DEMO") === "1",
  };
}

export function isConfigured(cfg: Config, id: ProviderId): boolean {
  if (id === "vercel") return Boolean(cfg.vercelToken);
  if (id === "cloudflare") return Boolean(cfg.cloudflareToken);
  return Boolean(cfg.supabaseToken);
}

export function secretsOf(cfg: Config): string[] {
  return [cfg.vercelToken, cfg.cloudflareToken, cfg.supabaseToken].filter(
    (s): s is string => typeof s === "string" && s.length > 0,
  );
}

/** Last line of defence: an API error body could in theory echo a token back. */
export function redact(text: string, secrets: string[]): string {
  let out = text;
  for (const s of secrets) {
    if (s.length >= 4) out = out.split(s).join("[redacted]");
  }
  return out;
}
