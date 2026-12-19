import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";

import { POST } from "../../src/modules/crm/api/ordvexa-saas/route";

const SECRET_ENV = "ORDVEXA_ERP_SAAS_WEBHOOK_SECRET";
const KEY = "synthetic-webhook-test-key-0000000000";
const EVENT = "SAAS_ERP_SYNC_TEST";
const adminPayload = {
  eventType: EVENT,
  householdId: "platform-admin-test",
  householdName: "Platform Test (Örnek Kişi)",
  planTier: "FAMILY",
  billingInterval: "YEARLY",
  status: "ACTIVE",
  occurredAt: "2026-12-03T12:00:00.000Z",
};
const body = JSON.stringify(adminPayload);

function sign(raw: string | Uint8Array) {
  return `sha256=${createHmac("sha256", KEY).update(raw).digest("hex")}`;
}

function request(raw: string, extra?: Record<string, string>) {
  return new Request("https://erp.example.test/api/webhooks/ordvexa-saas", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Ordvexa-Event": EVENT,
      "X-Ordvexa-Signature": sign(raw),
      ...extra,
    },
    body: raw,
  });
}

test("Ordvexa Life sender contract", async (t) => {
  const prior = process.env[SECRET_ENV];
  t.after(() => {
    if (prior === undefined) delete process.env[SECRET_ENV];
    else process.env[SECRET_ENV] = prior;
  });
  process.env[SECRET_ENV] = KEY;

  await t.test("authenticates exact UTF-8 bytes and logs only a fixed test marker", async (st) => {
    const log = st.mock.method(console, "info", () => {});
    const response = await POST(request(body));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
    assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
      ["[ordvexa-saas] Signed connectivity test received"],
    ]);
  });

  await t.test("fails closed with absent or known development secret", async () => {
    delete process.env[SECRET_ENV];
    assert.equal((await POST(request(body))).status, 404);
    process.env[SECRET_ENV] = "dev-erp-saas-webhook-secret";
    assert.equal((await POST(request(body))).status, 404);
    process.env[SECRET_ENV] = KEY;
  });

  await t.test("rejects absent, malformed and changed-body signatures", async () => {
    for (const signature of ["", "sha256=abc", `sha256=${"00".repeat(32)}`, sign(body)]) {
      assert.equal((await POST(request(body + " ", { "X-Ordvexa-Signature": signature }))).status, 401);
    }
  });

  await t.test("rejects signed invalid content, event-header mismatch and normalized dates", async () => {
    assert.equal((await POST(request("not-json"))).status, 400);
    assert.equal((await POST(request(body, { "X-Ordvexa-Event": "SAAS_USER_SIGNUP" }))).status, 400);
    assert.equal((await POST(request(JSON.stringify({
      ...adminPayload,
      occurredAt: "2026-02-31T12:00:00.000Z",
    })))).status, 400);
    assert.equal((await POST(request(body, { "Content-Type": "text/plain" }))).status, 415);
  });

  await t.test("bounds oversized bodies even without Content-Length", async () => {
    assert.equal((await POST(request(body, { "Content-Length": "65537" }))).status, 413);
    assert.equal((await POST(request("x".repeat(65537)))).status, 413);
  });

  await t.test("rejects life-cycle events outside the contract before storing anything", async (st) => {
    const log = st.mock.method(console, "info", () => {});
    const eventType = "SAAS_USER_SIGNUP";
    for (const extra of [{ planTier: "GOLD" }, { status: "PAUSED" }, { userEmail: "not-an-email" }, { householdName: 42 }]) {
      const raw = JSON.stringify({ ...adminPayload, eventType, ...extra });
      assert.equal((await POST(request(raw, { "X-Ordvexa-Event": eventType }))).status, 400);
    }
    assert.equal(log.mock.callCount(), 0);
  });
});
