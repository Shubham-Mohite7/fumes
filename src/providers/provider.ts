import type { Config } from "../config.js";
import type { ExtraUsage, FetchFn, Meter, ProjectStatus, ProviderId } from "../types.js";

export interface ProviderContext {
  fetch: FetchFn;
  now: Date;
  windowDays: number;
  config: Config;
}

export interface ProviderResult {
  meters: Meter[];
  extras: ExtraUsage[];
  projects: ProjectStatus[];
  projectCount: number;
  note?: string;
}

/** Each provider throws ProviderError on failure; the runner turns that into "not checked". */
export interface Provider {
  id: ProviderId;
  check(ctx: ProviderContext): Promise<ProviderResult>;
}
