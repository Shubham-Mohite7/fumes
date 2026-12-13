import { redact } from "./config.js";
import type { FetchFn } from "./types.js";

export class ProviderError extends Error {
  override name = "ProviderError";
}

const TIMEOUT_MS = 15_000;

function apiMessage(body: string): string | undefined {
  try {
    const j = JSON.parse(body) as Record<string, unknown>;
    const err = j.error as Record<string, unknown> | string | undefined;
    if (typeof err === "string") return err;
    if (err && typeof err.message === "string") return err.message;
    const errors = j.errors as Array<Record<string, unknown>> | undefined;
    if (Array.isArray(errors) && errors[0] && typeof errors[0].message === "string") return errors[0].message;
    if (typeof j.message === "string") return j.message;
  } catch {
    return undefined;
  }
  return undefined;
}

function hint(status: number): string {
  if (status === 401) return "token rejected";
  if (status === 403) return "token lacks permission";
  if (status === 404) return "not found";
  if (status === 429) return "rate limited, try again later";
  if (status >= 500) return "provider is having trouble";
  return "request failed";
}

export interface RequestOptions {
  fetch: FetchFn;
  token: string;
  accept?: string;
}

export async function request(url: string, opts: RequestOptions): Promise<string> {
  const host = new URL(url).host;
  let res: Response;
  try {
    res = await opts.fetch(url, {
      headers: {
        Authorization: `Bearer ${opts.token}`,
        Accept: opts.accept ?? "application/json",
        "User-Agent": "fumes-cli",
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new ProviderError(redact(`could not reach ${host}: ${msg}`, [opts.token]));
  }
  const body = await res.text();
  if (!res.ok) {
    const detail = apiMessage(body);
    const text = `HTTP ${res.status} from ${host}, ${hint(res.status)}${detail ? ` (${detail.slice(0, 120)})` : ""}`;
    throw new ProviderError(redact(text, [opts.token]));
  }
  return body;
}

export async function requestJson(url: string, opts: RequestOptions): Promise<unknown> {
  const body = await request(url, opts);
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new ProviderError(`unexpected response from ${new URL(url).host}: not JSON`);
  }
}
