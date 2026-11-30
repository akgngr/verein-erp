import assert from "node:assert/strict";
import { test } from "node:test";

import { calculatePeriodDueCents, listDuesPeriods } from "@/modules/members/services/dues-periods";

test("billing cycles partition all twelve months with stable keys", () => {
  assert.deepEqual(listDuesPeriods("YEARLY"), [{ key: "YEAR", startMonth: 0, endMonth: 11 }]);
  assert.deepEqual(listDuesPeriods("HALF_YEARLY").map(({ key }) => key), ["H1", "H2"]);
  assert.deepEqual(listDuesPeriods("QUARTERLY").map(({ key }) => key), ["Q1", "Q2", "Q3", "Q4"]);
  assert.deepEqual(listDuesPeriods("MONTHLY").at(-1), { key: "M12", startMonth: 11, endMonth: 11 });
});

test("period amount respects inclusive membership months and the pro-rata setting", () => {
  const [first, second, third] = listDuesPeriods("QUARTERLY");
  const input = {
    annualCents: 12_000,
    year: 2026,
    joinDate: new Date("2026-05-15"),
    exitDate: new Date("2026-07-01"),
    proRata: true,
  };
  assert.equal(calculatePeriodDueCents({ ...input, period: first! }), 0);
  assert.equal(calculatePeriodDueCents({ ...input, period: second! }), 2_000);
  assert.equal(calculatePeriodDueCents({ ...input, period: third! }), 1_000);
  assert.equal(calculatePeriodDueCents({ ...input, period: second!, proRata: false }), 3_000);
});

test("rounding reconciles a full billing year without depending on generation order", () => {
  for (const annualCents of [10_000, 10_001, 10_007]) {
    const amounts = listDuesPeriods("MONTHLY").reverse().map((period) =>
      calculatePeriodDueCents({
        annualCents, year: 2026, period, joinDate: new Date("2026-01-01"), exitDate: null, proRata: true,
      }),
    );
    assert.equal(amounts.reduce((total, cents) => total + cents, 0), annualCents);
  }
});
