import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import type { OrdvexaLifecycleEvent } from "@/modules/crm/services/ordvexa-segments";
import { getDb } from "@/shared/db";

const enabled = Boolean(process.env.AI_TEST_DATABASE_URL);
if (enabled && process.env.DATABASE_URL !== process.env.AI_TEST_DATABASE_URL) throw new Error("Use an isolated database");

// Next's client navigation imports (via the accounting barrel) need standard React outside Next.js.
if (enabled && process.env.NODE_OPTIONS?.includes("--conditions=react-server")) {
  test("Ordvexa life-cycle sync database regressions", () => {
    const require = createRequire(import.meta.url);
    const env: NodeJS.ProcessEnv = { ...process.env, NODE_OPTIONS: process.env.NODE_OPTIONS?.replace("--conditions=react-server", "") };
    delete env.NODE_TEST_CONTEXT;
    execFileSync(process.execPath, [
      require.resolve("tsx/cli"), "--require", "./scripts/einvoice-conformance/server-only-stub.cjs",
      "--test", fileURLToPath(import.meta.url),
    ], { env, stdio: "inherit" });
  });
} else {
if (enabled) after(() => getDb().$disconnect());
test("Ordvexa life-cycle sync: idempotent upsert, segments, payment follow-up and erasure", { skip: !enabled }, async () => {
  const { applyOrdvexaLifecycleEvent, ordvexaExternalRef } = await import("@/modules/crm/services/ordvexa-sync");
  // The accounting barrel pulls in every module under tsx; the service functions are the same code.
  const accounting = await import("@/modules/accounting/services/external-contacts");
  const db = getDb();
  const householdId = `hh_${randomUUID()}`;
  const externalRef = ordvexaExternalRef(householdId);
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 17, 10, minute));
  const send = (eventId: string, extra: Partial<OrdvexaLifecycleEvent>) =>
    applyOrdvexaLifecycleEvent({
      eventId,
      eventType: "SAAS_USER_SIGNUP",
      householdId,
      householdName: "Familie Testkunde",
      userEmail: "kunde@example.test",
      planTier: null,
      billingInterval: null,
      status: null,
      occurredAt: at(0),
      ...extra,
    }, accounting);
  const ids = Array.from({ length: 4 }, () => `evt-${randomUUID()}`);
  let contactId: string | null = null;
  try {
    const concurrent = await Promise.all([send(ids[0], {}), send(ids[0], {})]);
    assert.deepEqual(concurrent.map(result => result.duplicate).sort(), [false, true]);
    const signup = concurrent.find(result => !result.duplicate)!;
    assert.deepEqual(await send(ids[0], {}), { duplicate: true, partyId: signup.partyId });

    const contact = await db.accountingContact.findUniqueOrThrow({ where: { externalRef } });
    contactId = contact.id;
    assert.equal(contact.type, "CUSTOMER");
    assert.equal(contact.email, "kunde@example.test");

    await send(ids[1], { eventType: "SAAS_TRIAL_STARTED", status: "TRIALING", planTier: "PLUS", billingInterval: "MONTHLY", occurredAt: at(1) });
    await send(ids[2], { eventType: "SAAS_PAYMENT_FAILED", status: "PAST_DUE", planTier: "PLUS", billingInterval: "MONTHLY", occurredAt: at(2) });
    const party = await db.crmParty.findUniqueOrThrow({
      where: { id: signup.partyId! },
      include: { activities: true, followUps: true },
    });
    assert.equal(party.stage, "CUSTOMER");
    assert.ok(party.tags.includes("ordvexa-past-due"));
    assert.ok(!party.tags.includes("ordvexa-trialing"));
    assert.equal(party.activities.length, 3);
    assert.equal(party.followUps.length, 1);
    assert.equal(await db.accountingContact.count({ where: { externalRef } }), 1);

    await send(ids[3], { eventType: "SAAS_HOUSEHOLD_ERASED", householdName: null, userEmail: null, occurredAt: at(3) });
    const erased = await db.accountingContact.findUniqueOrThrow({ where: { id: contactId } });
    assert.equal(erased.email, null);
    assert.equal(erased.externalRef, null);
    assert.equal(erased.isActive, false);
    assert.doesNotMatch(erased.name, /Testkunde/);
    assert.equal(await db.crmParty.count({ where: { id: signup.partyId! } }), 0);
    assert.equal(await db.crmInboundEvent.count({ where: { eventId: { in: ids }, partyId: { not: null } } }), 0);
  } finally {
    await db.crmInboundEvent.deleteMany({ where: { eventId: { in: ids } } });
    if (contactId) {
      await db.crmParty.deleteMany({ where: { sourceModule: "accounting", sourceId: contactId } });
      await db.accountingContact.delete({ where: { id: contactId } }).catch(() => undefined);
    }
  }
});
}
