import "server-only";
import { ProviderError } from "./types";

/** Never expose upstream response bodies, credentials or URLs in errors. */
export async function postProviderJson(send: typeof fetch, url: string, headers: HeadersInit, body: string, signal?: AbortSignal): Promise<unknown> {
  const requestSignal = AbortSignal.any([AbortSignal.timeout(30_000), ...(signal ? [signal] : [])]);
  try {
    const response = await send(url, { method: "POST", headers, body, signal: requestSignal, redirect: "error" });
    if (response.status === 401 || response.status === 403) throw new ProviderError("auth");
    if (response.status === 429) throw new ProviderError("rateLimit");
    if (!response.ok) throw new ProviderError("unavailable");
    const reader = response.body?.getReader();
    if (!reader) throw new ProviderError("unavailable");
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 8 * 1024 * 1024) throw new ProviderError("unavailable");
        chunks.push(value);
      }
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    if (signal?.aborted) signal.throwIfAborted();
    throw new ProviderError("unavailable");
  }
}

export function asObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
export function tokenCount(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}
