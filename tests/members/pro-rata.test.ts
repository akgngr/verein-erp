import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { describe } from "node:test";

import {
  calculateProRataDueCents,
  countActiveMonthsInYear,
  resolveAdmissionFeeCents,
} from "@/modules/members/services/pro-rata";
import { memberTypeConfigUpdateSchema } from "@/modules/members/schemas/member-type";
import { dueAddSchema } from "@/modules/members/schemas/dues";
import { paymentCreateSchema } from "@/modules/members/schemas/payment";
import { RECEIPT_STRINGS } from "@/modules/members/pdf/strings";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe("Pro-rata dues calculation (#675)", () => {
  test("returns full annual amount when proRata is disabled", () => {
    assert.deepEqual(
      calculateProRataDueCents({
        annualAmountCents: 12000,
        year: 2026,
        joinDate: d("2026-10-15"),
        exitDate: null,
        proRata: false,
      }),
      { amountCents: 12000, months: 12, isProRata: false },
    );

    // Mid-year exit with proRata off still returns full annual amount
    assert.deepEqual(
      calculateProRataDueCents({
        annualAmountCents: 12000,
        year: 2026,
        joinDate: d("2023-02-01"),
        exitDate: d("2026-06-30"),
        proRata: false,
      }),
      { amountCents: 12000, months: 12, isProRata: false },
    );

    // Future join year is never billable
    assert.deepEqual(
      calculateProRataDueCents({
        annualAmountCents: 12000,
        year: 2026,
        joinDate: d("2027-01-01"),
        exitDate: null,
        proRata: false,
      }),
      { amountCents: 0, months: 0, isProRata: false },
    );
  });

  test("handles join in January (12 months) and December (1 month)", () => {
    // Join in January -> full 12 months, not reduced
    assert.deepEqual(
      calculateProRataDueCents({
        annualAmountCents: 12000,
        year: 2026,
        joinDate: d("2026-01-01"),
        exitDate: null,
        proRata: true,
      }),
      { amountCents: 12000, months: 12, isProRata: false },
    );
    assert.deepEqual(
      calculateProRataDueCents({
        annualAmountCents: 12000,
        year: 2026,
        joinDate: d("2026-01-31"),
        exitDate: null,
        proRata: true,
      }),
      { amountCents: 12000, months: 12, isProRata: false },
    );

    // Join in December -> 1/12 of annual due
    assert.deepEqual(
      calculateProRataDueCents({
        annualAmountCents: 12000,
        year: 2026,
        joinDate: d("2026-12-01"),
        exitDate: null,
        proRata: true,
      }),
      { amountCents: 1000, months: 1, isProRata: true },
    );
    assert.deepEqual(
      calculateProRataDueCents({
        annualAmountCents: 12000,
        year: 2026,
        joinDate: d("2026-12-31"),
        exitDate: null,
        proRata: true,
      }),
      { amountCents: 1000, months: 1, isProRata: true },
    );
  });

  test("handles mid-year join, mid-year leave, and same-year join + leave", () => {
    // Join in March -> Mar..Dec = 10 months
    assert.deepEqual(
      calculateProRataDueCents({
        annualAmountCents: 12000,
        year: 2026,
        joinDate: d("2026-03-15"),
        exitDate: null,
        proRata: true,
      }),
      { amountCents: 10000, months: 10, isProRata: true },
    );

    // Existing member leaving in June -> Jan..Jun = 6 months
    assert.deepEqual(
      calculateProRataDueCents({
        annualAmountCents: 12000,
        year: 2026,
        joinDate: d("2024-05-01"),
        exitDate: d("2026-06-30"),
        proRata: true,
      }),
      { amountCents: 6000, months: 6, isProRata: true },
    );

    // Existing member leaving in January -> 1 month
    assert.deepEqual(
      calculateProRataDueCents({
        annualAmountCents: 12000,
        year: 2026,
        joinDate: d("2024-05-01"),
        exitDate: d("2026-01-15"),
        proRata: true,
      }),
      { amountCents: 1000, months: 1, isProRata: true },
    );

    // Existing member leaving in December -> 12 months (full year)
    assert.deepEqual(
      calculateProRataDueCents({
        annualAmountCents: 12000,
        year: 2026,
        joinDate: d("2024-05-01"),
        exitDate: d("2026-12-31"),
        proRata: true,
      }),
      { amountCents: 12000, months: 12, isProRata: false },
    );

    // Join in March, leave in June of same year -> Mar, Apr, May, Jun = 4 months
    assert.deepEqual(
      calculateProRataDueCents({
        annualAmountCents: 12000,
        year: 2026,
        joinDate: d("2026-03-10"),
        exitDate: d("2026-06-20"),
        proRata: true,
      }),
      { amountCents: 4000, months: 4, isProRata: true },
    );

    // Join and leave in the same month -> 1 month
    assert.equal(countActiveMonthsInYear(2026, d("2026-05-01"), d("2026-05-28")), 1);
  });

  test("returns 0 when member is outside the target year or annual due <= 0", () => {
    assert.equal(countActiveMonthsInYear(2026, d("2027-01-01"), null), 0);
    assert.equal(countActiveMonthsInYear(2026, d("2022-01-01"), d("2025-12-31")), 0);
    assert.equal(countActiveMonthsInYear(2026, d("2026-08-01"), d("2026-04-01")), 0);
    assert.deepEqual(
      calculateProRataDueCents({
        annualAmountCents: 0,
        year: 2026,
        joinDate: d("2026-06-01"),
        exitDate: null,
        proRata: true,
      }),
      { amountCents: 0, months: 0, isProRata: false },
    );
    assert.deepEqual(
      calculateProRataDueCents({
        annualAmountCents: -500,
        year: 2026,
        joinDate: d("2026-06-01"),
        exitDate: null,
        proRata: true,
      }),
      { amountCents: 0, months: 0, isProRata: false },
    );
  });

  test("applies commercial half-up integer-cent rounding deterministically", () => {
    // 100 * 1 / 12 = 8.333... -> rounds down to 8
    assert.equal(
      calculateProRataDueCents({
        annualAmountCents: 100,
        year: 2026,
        joinDate: d("2026-12-01"),
        exitDate: null,
        proRata: true,
      }).amountCents,
      8,
    );

    // 100 * 2 / 12 = 16.666... -> rounds up to 17
    assert.equal(
      calculateProRataDueCents({
        annualAmountCents: 100,
        year: 2026,
        joinDate: d("2026-11-01"),
        exitDate: null,
        proRata: true,
      }).amountCents,
      17,
    );

    // Exact half: 50 * 3 / 12 = 12.5 -> commercial half-up rounds to 13
    assert.equal(
      calculateProRataDueCents({
        annualAmountCents: 50,
        year: 2026,
        joinDate: d("2026-10-01"),
        exitDate: null,
        proRata: true,
      }).amountCents,
      13,
    );

    // Exact half: 15 * 6 / 12 = 7.5 -> rounds up to 8
    assert.equal(
      calculateProRataDueCents({
        annualAmountCents: 15,
        year: 2026,
        joinDate: d("2026-07-01"),
        exitDate: null,
        proRata: true,
      }).amountCents,
      8,
    );

    // Real-world example: 50.00 EUR (5000 cents) * 7 months / 12 = 2916.666... -> 2917 cents (29,17 EUR)
    assert.equal(
      calculateProRataDueCents({
        annualAmountCents: 5000,
        year: 2026,
        joinDate: d("2026-06-01"),
        exitDate: null,
        proRata: true,
      }).amountCents,
      2917,
    );
  });
});

describe("Admission fee rules and schemas (#675)", () => {
  test("resolveAdmissionFeeCents only triggers for ACTIVE members with positive integer fee", () => {
    assert.equal(resolveAdmissionFeeCents({ status: "ACTIVE", admissionFeeCents: 2500 }), 2500);
    assert.equal(resolveAdmissionFeeCents({ status: "ACTIVE", admissionFeeCents: 0 }), null);
    assert.equal(resolveAdmissionFeeCents({ status: "ACTIVE", admissionFeeCents: null }), null);
    assert.equal(resolveAdmissionFeeCents({ status: "ACTIVE", admissionFeeCents: undefined }), null);
    assert.equal(resolveAdmissionFeeCents({ status: "ACTIVE", admissionFeeCents: -100 }), null);
    assert.equal(resolveAdmissionFeeCents({ status: "PASSIVE", admissionFeeCents: 2500 }), null);
    assert.equal(resolveAdmissionFeeCents({ status: "RESIGNED", admissionFeeCents: 2500 }), null);
    assert.equal(resolveAdmissionFeeCents({ status: "DECEASED", admissionFeeCents: 2500 }), null);
  });

  test("memberTypeConfigUpdateSchema defaults proRata=false and admissionFee=null", () => {
    const minimal = memberTypeConfigUpdateSchema.parse({
      type: "ASIL",
      annualDue: "60,00",
      isActive: true,
    });
    assert.equal(minimal.proRata, false);
    assert.equal(minimal.admissionFee, null);

    const configured = memberTypeConfigUpdateSchema.parse({
      type: "ASIL",
      annualDue: "60,00",
      proRata: true,
      admissionFee: "25,00",
      isActive: true,
    });
    assert.equal(configured.proRata, true);
    assert.equal(configured.admissionFee, "25,00");

    const cleared = memberTypeConfigUpdateSchema.parse({
      type: "ASIL",
      annualDue: "",
      proRata: false,
      admissionFee: "   ",
      isActive: true,
    });
    assert.equal(cleared.annualDue, null);
    assert.equal(cleared.admissionFee, null);
  });

  test("dueAddSchema and paymentCreateSchema default purpose to ANNUAL and accept ADMISSION", () => {
    const dueDefault = dueAddSchema.parse({
      memberId: "m1",
      year: 2026,
      amount: "60,00",
      dueDate: "2026-03-31",
      note: "",
    });
    assert.equal(dueDefault.purpose, "ANNUAL");

    const dueAdmission = dueAddSchema.parse({
      memberId: "m1",
      year: 2026,
      purpose: "ADMISSION",
      amount: "25,00",
      dueDate: "2026-03-01",
      note: "",
    });
    assert.equal(dueAdmission.purpose, "ADMISSION");

    const payDefault = paymentCreateSchema.parse({
      memberId: "m1",
      dueYear: 2026,
      amount: "60,00",
      method: "BANK_TRANSFER",
      paidAt: "2026-03-15",
      reference: "",
    });
    assert.equal(payDefault.duePurpose, "ANNUAL");

    const payAdmission = paymentCreateSchema.parse({
      memberId: "m1",
      dueYear: 2026,
      duePurpose: "ADMISSION",
      amount: "25,00",
      method: "CASH",
      paidAt: "2026-03-15",
      reference: "",
    });
    assert.equal(payAdmission.duePurpose, "ADMISSION");
  });

  test("structural guards: admission fee creation, ANNUAL generation guard, SEPA & bank matching", () => {
    const createMember = readFileSync("src/modules/members/actions/create-member.ts", "utf8");
    assert.match(createMember, /resolveAdmissionFeeCents/);
    assert.match(createMember, /purpose:\s*"ADMISSION"/);

    const duesGen = readFileSync("src/modules/members/services/dues-generation.ts", "utf8");
    assert.match(duesGen, /calculateProRataDueCents/);
    assert.match(duesGen, /purpose:\s*"ANNUAL"/);

    const sepaRuns = readFileSync("src/modules/sepa/services/runs.ts", "utf8");
    assert.match(sepaRuns, /parseMemberDueSourceKey/);
    assert.match(sepaRuns, /purposeRaw === "ADMISSION"/);

    const bankReconcile = readFileSync("src/modules/members/services/bank-reconciliation.ts", "utf8");
    assert.match(bankReconcile, /duePurpose:\s*due\.purpose/);
    assert.match(bankReconcile, /recalculateDueStatus\(tx,\s*due\.memberId,\s*due\.year,\s*due\.purpose,\s*due\.periodKey\)/);

    const receiptPdf = readFileSync("src/modules/members/handlers/receipt-pdf.tsx", "utf8");
    assert.match(receiptPdf, /duePurpose:\s*payment\.duePurpose/);
    const portalReceipt = readFileSync("src/modules/members/services/portal-self-service.tsx", "utf8").split("renderMemberPaymentReceiptPdfForPortal")[1];
    assert.match(portalReceipt, /duePurpose:\s*payment\.duePurpose/);
    const receiptDoc = readFileSync("src/modules/members/pdf/receipt-document.tsx", "utf8");
    assert.match(receiptDoc, /data\.duePurpose === "ADMISSION"/);
  });

  test("admission receipt PDF strings distinguish Aufnahmegebühr / kayıt ücreti from annual dues", () => {
    assert.match(RECEIPT_STRINGS.de.headerTitleAdmission, /AUFNAHMEGEBÜHR/);
    assert.equal(RECEIPT_STRINGS.de.labelDueAmountAdmission, "Aufnahmegebühr");
    assert.match(
      RECEIPT_STRINGS.de.bodyLineAdmission("Max Muster", "UYE-2026-0001", 2026, "25,00 €"),
      /Aufnahmegebühr/,
    );

    assert.match(RECEIPT_STRINGS.tr.headerTitleAdmission, /KAYIT ÜCRETİ/);
    assert.equal(RECEIPT_STRINGS.tr.labelDueAmountAdmission, "Kayıt ücreti");
    assert.match(
      RECEIPT_STRINGS.tr.bodyLineAdmission("Ayşe Örnek", "UYE-2026-0001", 2026, "25,00 €"),
      /kayıt ücreti/,
    );
  });
});
