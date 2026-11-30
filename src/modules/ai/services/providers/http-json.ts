import "server-only";
import { ProviderError } from "./types";
import { upstreamError, transportError } from "./diagnostics";

/** Never expose upstream response bodies, credentials or URLs in errors. */
export async function postProviderJson(send: typeof fetch, url: string, headers: HeadersInit, body: string, signal?: AbortSignal): Promise<unknown> {
  const requestSignal = AbortSignal.any([AbortSignal.timeout(30_000), ...(signal ? [signal] : [])]);
  try {
    const response = await send(url, { method: "POST", headers, body, signal: requestSignal, redirect: "error" });
    const reader = response.body?.getReader();
    if (!reader) throw response.ok ? new ProviderError("unavailable", { code: "EMPTY_RESPONSE" }) : upstreamError(response.status, null);
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 8 * 1024 * 1024) throw new ProviderError("unavailable", { status: response.status, code: "RESPONSE_TOO_LARGE" });
        chunks.push(value);
      }
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
    let payload: unknown;
    try { payload = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
    catch { if (!response.ok) throw upstreamError(response.status, null); throw new ProviderError("unavailable", { status: response.status, code: "INVALID_JSON_RESPONSE" }); }
    if (!response.ok) throw upstreamError(response.status, payload);
    return payload;
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    if (signal?.aborted) signal.throwIfAborted();
    throw transportError(error);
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
