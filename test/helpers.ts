import { readFileSync } from "node:fs";
import type { Config } from "../src/config.js";
import type { FetchFn } from "../src/types.js";

// Compiled tests live in dist/test, fixtures stay in test/fixtures.
const FIXTURES = new URL("../../test/fixtures/", import.meta.url);

export function fixture(name: string): string {
  return readFileSync(new URL(name, FIXTURES), "utf8");
}

export const NOW = new Date("2026-12-13T14:02:00Z");

export interface Route {
  match: string;
  status?: number;
  body: string;
  contentType?: string;
}

export interface FakeFetch extends FetchFn {
  calls: { url: string; init?: RequestInit }[];
}

/** Serves recorded fixtures by URL substring, first match wins. Unknown URLs get a 404. */
export function fakeFetch(routes: Route[]): FakeFetch {
  const calls: FakeFetch["calls"] = [];
  const fn = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const r = routes.find((x) => url.includes(x.match));
    if (!r) return new Response(JSON.stringify({ message: "no fixture" }), { status: 404 });
    return new Response(r.body, { status: r.status ?? 200, headers: { "content-type": r.contentType ?? "application/json" } });
  }) as FakeFetch;
  fn.calls = calls;
  return fn;
}

export function config(over: Partial<Config> = {}): Config {
  return { demo: false, ...over };
}

export const VERCEL_TOKEN = "vercel_fixture_token_abc123";
export const CF_TOKEN = "cf_fixture_token_def456";
export const CF_ACCOUNT = "023e105f4ecef8ad9ca31a8372d0c353";
export const SB_TOKEN = "sbp_fixture_token_ghi789";
