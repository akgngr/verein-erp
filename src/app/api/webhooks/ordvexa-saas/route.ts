import { createHmac } from "node:crypto";

import { readWebhookBytes, sameSecret } from "@/shared/campaigns/webhook-body";

export const runtime = "nodejs";

const eventTypes = new Set([
  "SAAS_USER_SIGNUP",
  "SAAS_TRIAL_STARTED",
  "SAAS_SUBSCRIPTION_UPDATED",
  "SAAS_PAYMENT_FAILED",
  "SAAS_SUBSCRIPTION_CANCELED",
  "SAAS_ERP_SYNC_TEST",
]);

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.ORDVEXA_ERP_SAAS_WEBHOOK_SECRET;
  if (!secret) return Response.json({ error: "Webhook unavailable" }, { status: 503 });

  const signature = request.headers.get("x-ordvexa-signature") ?? "";
  if (!/^sha256=[a-f0-9]{64}$/.test(signature)) {
    return Response.json({ error: "Invalid signature" }, { status: 401 });
  }

  const body = await readWebhookBytes(request);
  if (body === null) return Response.json({ error: "Payload too large" }, { status: 413 });

  const expected = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  if (!sameSecret(signature, expected)) {
    return Response.json({ error: "Invalid signature" }, { status: 401 });
  }

  const event: unknown = await new Response(body.toString("utf8")).json().catch(() => null);
  if (
    !event || typeof event !== "object" ||
    !("eventType" in event) || typeof event.eventType !== "string" ||
    !eventTypes.has(event.eventType) || event.eventType !== request.headers.get("x-ordvexa-event") ||
    !("householdId" in event) || typeof event.householdId !== "string" || !event.householdId.trim() ||
    !("occurredAt" in event) || typeof event.occurredAt !== "string" || !Number.isFinite(Date.parse(event.occurredAt))
  ) {
    return Response.json({ error: "Invalid event" }, { status: 400 });
  }

  if (event.eventType === "SAAS_ERP_SYNC_TEST") {
    console.info("[ordvexa-saas] Signed connectivity test received");
    return Response.json({ received: true });
  }

  // Keep lifecycle events retryable until CRM persistence is available.
  return Response.json({ error: "Lifecycle processing unavailable" }, { status: 503 });
}
