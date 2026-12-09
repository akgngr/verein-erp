import assert from "node:assert/strict";
import test from "node:test";

test("scheduled event mail and inbox services load under the worker's react-server condition", async () => {
  await assert.doesNotReject(() => import("@/modules/events/services/public-registration-mail"));
  await assert.doesNotReject(() => import("@/modules/mail/services/inbox"));
});
