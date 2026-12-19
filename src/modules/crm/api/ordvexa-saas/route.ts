import { Buffer } from "node:buffer";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import type { OrdvexaLifecycleEvent } from "../../services/ordvexa-segments";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 64 * 1024;
const LIFECYCLE_EVENT_TYPES = [
  "SAAS_USER_SIGNUP",
  "SAAS_TRIAL_STARTED",
  "SAAS_SUBSCRIPTION_UPDATED",
  "SAAS_PAYMENT_FAILED",
  "SAAS_SUBSCRIPTION_CANCELED",
  "SAAS_HOUSEHOLD_ERASED",
] as const;
const TEST_EVENT = "SAAS_ERP_SYNC_TEST";
const EVENT_TYPES = new Set<string>([...LIFECYCLE_EVENT_TYPES, TEST_EVENT]);
const PLAN_TIERS = new Set(["FREE", "PLUS", "FAMILY"]);
const BILLING_INTERVALS = new Set(["MONTHLY", "YEARLY"]);
const STATUSES = new Set(["TRIALING", "ACTIVE", "PAST_DUE", "CANCELED"]);
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}$/;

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

export type ParsedOrdvexaEvent = {
  eventType: string;
  eventId: string | null;
  householdId: string;
  householdName: string | null;
  userEmail: string | null;
  planTier: string | null;
  billingInterval: string | null;
  status: string | null;
  occurredAt: Date;
};

function optionalEnum(value: unknown, allowed: Set<string>): string | null | undefined {
  if (value === undefined || value === null) return null;
  return typeof value === "string" && allowed.has(value) ? value : undefined;
}

function optionalText(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  return text.length <= max ? text || null : undefined;
}

/** İmzası doğrulanmış gövdeyi sözleşmeye göre ayrıştırır; sözleşme dışı her alan reddedilir (null). */
export function parseOrdvexaEvent(raw: Buffer): ParsedOrdvexaEvent | null {
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    return null;
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return null;
  const fields = payload as Record<string, unknown>;
  const { eventType, householdId, occurredAt } = fields;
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
  if (!Number.isFinite(at.getTime()) || at.toISOString() !== occurredAt) return null;

  const eventId = optionalText(fields.eventId, 200);
  const householdName = optionalText(fields.householdName, 200);
  const userEmail = optionalText(fields.userEmail, 320);
  const planTier = optionalEnum(fields.planTier, PLAN_TIERS);
  const billingInterval = optionalEnum(fields.billingInterval, BILLING_INTERVALS);
  const status = optionalEnum(fields.status, STATUSES);
  if ([eventId, householdName, userEmail, planTier, billingInterval, status].includes(undefined)) return null;
  if (userEmail && !EMAIL.test(userEmail)) return null;
  return {
    eventType,
    eventId: eventId ?? null,
    householdId,
    householdName: householdName ?? null,
    userEmail: userEmail ?? null,
    planTier: planTier ?? null,
    billingInterval: billingInterval ?? null,
    status: status ?? null,
    occurredAt: at,
  };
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

  const event = parseOrdvexaEvent(body);
  if (!event || event.eventType !== request.headers.get("x-ordvexa-event")) {
    return new Response(null, { status: 400 });
  }
  if (event.eventType === TEST_EVENT) {
    // The sender's test payload includes an administrator name. Never log the payload or headers.
    console.info("[ordvexa-saas] Signed connectivity test received");
    return Response.json({ ok: true });
  }

  // Customer records live in accounting: without it nothing can be stored, so the sender retries.
  // Storage failures also answer 503 (retry) and are never logged with payload details.
  let result: { duplicate: boolean };
  try {
    const { listUsableModuleKeys } = await import("@/modules/system/automation");
    if (!(await listUsableModuleKeys()).includes("accounting")) return new Response(null, { status: 503 });

    // Retries carry the same delivery id; older senders without one fall back to the body hash,
    // which is identical for a retried job.
    const headerId = request.headers.get("x-ordvexa-delivery")?.trim();
    const eventId = event.eventId ?? (headerId && headerId.length <= 200 ? headerId : `sha256:${createHash("sha256").update(body).digest("hex")}`);
    const { applyOrdvexaLifecycleEvent } = await import("../../services/ordvexa-sync");
    // parseOrdvexaEvent accepted only contract values, so the enums are already narrowed.
    result = await applyOrdvexaLifecycleEvent({ ...event, eventId } as OrdvexaLifecycleEvent);
  } catch {
    console.error("[ordvexa-saas] Lifecycle event could not be stored");
    return new Response(null, { status: 503 });
  }
  console.info(result.duplicate ? "[ordvexa-saas] Duplicate lifecycle event ignored" : "[ordvexa-saas] Lifecycle event processed");
  return Response.json({ ok: true, duplicate: result.duplicate });
}
