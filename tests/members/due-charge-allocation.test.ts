import assert from "node:assert/strict";
import { test } from "node:test";

import { allocateDuePayment } from "@/modules/members/services/due-charge-allocation";

const charges = [
  { chargeId: "reminder", openCents: 150 },
  { chargeId: "return", openCents: 300 },
];

test("a mixed payment keeps fees out of the contribution principal", () => {
  assert.deepEqual(allocateDuePayment(1_200, 1_000, charges), {
    principalCents: 1_000,
    chargePayments: [
      { chargeId: "reminder", amountCents: 150 },
      { chargeId: "return", amountCents: 50 },
    ],
  });
});

test("fee-only payments do not add contribution revenue", () => {
  assert.deepEqual(allocateDuePayment(150, 0, charges), {
    principalCents: 0,
    chargePayments: [{ chargeId: "reminder", amountCents: 150 }],
  });
});

test("overpayments and invalid amounts are rejected", () => {
  assert.equal(allocateDuePayment(1_451, 1_000, charges), null);
  assert.equal(allocateDuePayment(1.5, 1_000, charges), null);
  assert.equal(allocateDuePayment(0, 1_000, charges), null);
});
