import { Buffer } from "node:buffer";
import { createHmac, timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 64 * 1024;
const EVENT_TYPES = new Set([
  "SAAS_USER_SIGNUP",
  "SAAS_TRIAL_STARTED",
  "SAAS_SUBSCRIPTION_UPDATED",
  "SAAS_PAYMENT_FAILED",
  "SAAS_SUBSCRIPTION_CANCELED",
  "SAAS_ERP_SYNC_TEST",
]);

async function readBody(request: Request): Promise<Buffer | null> {
  const size = Number(request.headers.get("content-length"));
  if (size > MAX_BODY_BYTES) return null;
  if (!request.body) return Buffer.alloc(0);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, length);
      length += value.byteLength;
      if (length > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

function eventTypeOf(raw: Buffer): string | null {
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    return null;
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return null;
  const { eventType, householdId, occurredAt } = payload as Record<string, unknown>;
  if (
    typeof eventType !== "string" ||
    !EVENT_TYPES.has(eventType) ||
    typeof householdId !== "string" ||
    !householdId.trim() ||
    householdId.length > 200 ||
    typeof occurredAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(occurredAt)
  ) return null;
  const at = new Date(occurredAt);
  return Number.isFinite(at.getTime()) && at.toISOString() === occurredAt ? eventType : null;
}

export async function POST(request: Request): Promise<Response> {
  // No fallback secret: this public ingress is disabled unless explicitly configured.
  const key = process.env.ORDVEXA_ERP_SAAS_WEBHOOK_SECRET;
  if (!key || Buffer.byteLength(key.trim()) < 32) return new Response(null, { status: 404 });

  const signature = request.headers.get("x-ordvexa-signature")?.match(/^sha256=([a-f0-9]{64})$/i);
  if (!signature) return new Response(null, { status: 401 });
  const mime = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (mime !== "application/json") return new Response(null, { status: 415 });

  let body: Buffer | null;
  try {
    body = await readBody(request);
  } catch {
    return new Response(null, { status: 400 });
  }
  if (body === null) return new Response(null, { status: 413 });

  const digest = createHmac("sha256", key).update(body).digest();
  if (!timingSafeEqual(digest, Buffer.from(signature[1], "hex"))) {
    return new Response(null, { status: 401 });
  }

  const eventType = eventTypeOf(body);
  if (!eventType || eventType !== request.headers.get("x-ordvexa-event")) {
    return new Response(null, { status: 400 });
  }
  if (eventType !== "SAAS_ERP_SYNC_TEST") {
    // Don't report delivery before the CRM persistence/processing contract is implemented.
    return new Response(null, { status: 503 });
  }

  // The sender's test payload includes an administrator name. Never log the payload or headers.
  console.info("[ordvexa-saas] Signed connectivity test received");
  return Response.json({ ok: true });
}
