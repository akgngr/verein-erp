import assert from "node:assert/strict";
import { test } from "node:test";

import { parseOrdvexaEvent } from "../../src/modules/crm/api/ordvexa-saas/route";
import { mergeOrdvexaTags, stageFor } from "../../src/modules/crm/services/ordvexa-segments";

const base = {
  eventType: "SAAS_TRIAL_STARTED",
  householdId: "hh_1",
  occurredAt: "2026-12-17T10:00:00.000Z",
};
const parse = (payload: Record<string, unknown>) => parseOrdvexaEvent(Buffer.from(JSON.stringify(payload)));

test("parseOrdvexaEvent keeps optional contract fields and rejects unknown values", () => {
  const parsed = parse({ ...base, eventId: "evt-1", householdName: " Familie Muster ", userEmail: "a@b.de", planTier: "PLUS", billingInterval: "YEARLY", status: "TRIALING" });
  assert.deepEqual(parsed, {
    eventType: "SAAS_TRIAL_STARTED",
    eventId: "evt-1",
    householdId: "hh_1",
    householdName: "Familie Muster",
    userEmail: "a@b.de",
    planTier: "PLUS",
    billingInterval: "YEARLY",
    status: "TRIALING",
    occurredAt: new Date(base.occurredAt),
  });
  assert.equal(parse({ ...base })?.eventId, null);
  assert.equal(parse({ ...base, eventType: "SAAS_HOUSEHOLD_ERASED" })?.eventType, "SAAS_HOUSEHOLD_ERASED");
  for (const bad of [{ planTier: "GOLD" }, { status: "PAUSED" }, { billingInterval: "WEEKLY" }, { userEmail: "x" }, { eventId: "e".repeat(201) }, { eventType: "SAAS_UNKNOWN" }]) {
    assert.equal(parse({ ...base, ...bad }), null, JSON.stringify(bad));
  }
});

test("mergeOrdvexaTags rebuilds segment tags and keeps manual tags", () => {
  const first = mergeOrdvexaTags(["vip"], { status: "TRIALING", planTier: "PLUS", billingInterval: "MONTHLY" });
  assert.deepEqual(new Set(first), new Set(["vip", "ordvexa", "ordvexa-trialing", "ordvexa-plus", "ordvexa-monthly"]));
  const upgraded = mergeOrdvexaTags(first, { status: "ACTIVE", planTier: "FAMILY", billingInterval: "YEARLY" });
  assert.deepEqual(new Set(upgraded), new Set(["vip", "ordvexa", "ordvexa-active", "ordvexa-family", "ordvexa-yearly"]));
  // An event without status data must not drop the previous segment.
  const signup = mergeOrdvexaTags(upgraded, { status: null, planTier: null, billingInterval: null });
  assert.deepEqual(new Set(signup), new Set(upgraded));
});

test("stageFor maps subscription state to CRM stages", () => {
  assert.equal(stageFor({ eventType: "SAAS_TRIAL_STARTED", status: "TRIALING" }), "LEAD");
  assert.equal(stageFor({ eventType: "SAAS_SUBSCRIPTION_UPDATED", status: "ACTIVE" }), "CUSTOMER");
  assert.equal(stageFor({ eventType: "SAAS_PAYMENT_FAILED", status: "PAST_DUE" }), "CUSTOMER");
  assert.equal(stageFor({ eventType: "SAAS_SUBSCRIPTION_CANCELED", status: null }), "INACTIVE");
  assert.equal(stageFor({ eventType: "SAAS_USER_SIGNUP", status: null }), null);
});
