import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import test, { after, describe } from "node:test";

import { getDb } from "@/shared/db";
import { centsToDecimalString } from "@/shared/money";
import { generateDues, getDuesGenerationPreview } from "@/modules/members/services/dues-generation";
import { listMemberDues } from "@/modules/members/queries/get-member-dues";
import {
  listDebitableDues,
  passOnSepaReturnFee,
  recordSepaDuePayments,
  voidSepaDuePayment,
} from "@/modules/members/services/sepa-debit";
import { recalculateDueStatus } from "@/modules/members/services/dues-calculation";
import { createDueCharge } from "@/modules/members/services/due-charge-ledger";
import { resolveAdmissionFeeCents } from "@/modules/members/services/pro-rata";

const enabled = Boolean(process.env.AI_TEST_DATABASE_URL);
if (enabled && process.env.AI_TEST_DATABASE_URL !== process.env.DATABASE_URL) {
  throw new Error("Use an isolated database");
}

if (enabled && process.env.NODE_OPTIONS?.includes("--conditions=react-server")) {
  test("dues ledger database regressions", () => {
    const require = createRequire(import.meta.url);
    const env: NodeJS.ProcessEnv = { ...process.env, NODE_OPTIONS: process.env.NODE_OPTIONS?.replace("--conditions=react-server", "") };
    delete env.NODE_TEST_CONTEXT;
    execFileSync(process.execPath, [
      require.resolve("tsx/cli"), "--require", "./scripts/einvoice-conformance/server-only-stub.cjs",
      "--test", fileURLToPath(import.meta.url),
    ], { env, stdio: "inherit" });
  });
} else describe("Pro-rata dues & admission fee DB integration (#675)", () => {
  const createdMemberIds: string[] = [];
  let savedConfig: {
    annualDue: string | null;
    proRata: boolean;
    admissionFeeCents: number | null;
    isActive: boolean;
    passOnReturnFees: boolean;
  } | null = null;
  let hadPriorConfig = false;

  after(async () => {
    if (!enabled) return;
    const db = getDb();
    if (createdMemberIds.length > 0) {
      await db.memberPayment.deleteMany({ where: { memberId: { in: createdMemberIds } } });
      await db.memberDueChargePayment.deleteMany({ where: { charge: { due: { memberId: { in: createdMemberIds } } } } });
      await db.memberDueCharge.deleteMany({ where: { due: { memberId: { in: createdMemberIds } } } });
      await db.memberDue.deleteMany({ where: { memberId: { in: createdMemberIds } } });
      await db.member.deleteMany({ where: { id: { in: createdMemberIds } } });
    }
    if (hadPriorConfig && savedConfig) {
      await db.membershipTypeConfig.update({
        where: { type: "DESTEKCI" },
        data: {
          annualDue: savedConfig.annualDue,
          proRata: savedConfig.proRata,
          admissionFeeCents: savedConfig.admissionFeeCents,
          isActive: savedConfig.isActive,
          passOnReturnFees: savedConfig.passOnReturnFees,
        },
      });
    } else if (!hadPriorConfig) {
      await db.membershipTypeConfig.deleteMany({ where: { type: "DESTEKCI" } });
    }
    await db.$disconnect();
  });

  test(
    "generates pro-rata dues, creates separate open admission due, exposes both in SEPA candidates, and settles them independently",
    { skip: !enabled },
    async () => {
      const db = getDb();
      const testYear = 2034; // Isolated future synthetic year
      const tag = randomUUID().slice(0, 6);
      const seqBase = 80000 + Math.floor(Math.random() * 9000);

      const prior = await db.membershipTypeConfig.findUnique({ where: { type: "DESTEKCI" } });
      if (prior) {
        hadPriorConfig = true;
        savedConfig = {
          annualDue: prior.annualDue ? prior.annualDue.toFixed(2) : null,
          proRata: prior.proRata,
          admissionFeeCents: prior.admissionFeeCents,
          isActive: prior.isActive,
          passOnReturnFees: prior.passOnReturnFees,
        };
      }

      // Configure DESTEKCI: 120,00 EUR annual, proRata ON, admission fee 25,00 EUR
      await db.membershipTypeConfig.upsert({
        where: { type: "DESTEKCI" },
        update: { annualDue: "120.00", proRata: true, admissionFeeCents: 2500, isActive: true },
        create: { type: "DESTEKCI", annualDue: "120.00", proRata: true, admissionFeeCents: 2500, isActive: true },
      });

      // 1) Mid-year joining active member (July -> 6/12 = 60,00 EUR)
      const joinDate = new Date(Date.UTC(testYear, 6, 15));
      const member = await db.member.create({
        data: {
          year: testYear,
          sequence: seqBase,
          membershipNumber: `UYE-${testYear}-PR${tag}`,
          type: "DESTEKCI",
          status: "ACTIVE",
          firstName: "Synthetic",
          lastName: "Joiner",
          joinDate,
          sepaIban: "DE89370400440532013000",
          sepaAccountHolder: "Synthetic Joiner",
          sepaMandateReference: `M-PR-${tag}`,
          sepaMandateDate: joinDate,
          createdById: "synthetic",
          createdByLabel: "Synthetic Admin",
        },
      });
      createdMemberIds.push(member.id);

      // 2) Mid-year leaving member (joined prior year, resigned in April -> 4/12 = 40,00 EUR)
      const leaver = await db.member.create({
        data: {
          year: testYear - 1,
          sequence: seqBase + 1,
          membershipNumber: `UYE-${testYear - 1}-LV${tag}`,
          type: "DESTEKCI",
          status: "RESIGNED",
          firstName: "Synthetic",
          lastName: "Leaver",
          joinDate: new Date(Date.UTC(testYear - 1, 0, 10)),
          exitDate: new Date(Date.UTC(testYear, 3, 30)),
          exitReason: "Synthetic exit",
          createdById: "synthetic",
          createdByLabel: "Synthetic Admin",
        },
      });
      createdMemberIds.push(leaver.id);

      // Simulate automatic admission fee creation on new active member join
      const admissionCents = resolveAdmissionFeeCents({
        status: member.status,
        admissionFeeCents: 2500,
      });
      assert.equal(admissionCents, 2500);
      await db.memberDue.create({
        data: {
          memberId: member.id,
          year: testYear,
          purpose: "ADMISSION",
          amountDue: centsToDecimalString(admissionCents),
          dueDate: joinDate,
          status: "OPEN",
          createdById: "synthetic",
          createdByLabel: "Synthetic Admin",
        },
      });

      // Preview & generate annual dues: existing ADMISSION due must NOT block ANNUAL generation
      const preview = await getDuesGenerationPreview(testYear);
      assert.ok(preview.eligibleCount >= 2);

      await generateDues({
        year: testYear,
        dueDate: new Date(Date.UTC(testYear, 11, 31)),
        userId: "synthetic",
        userLabel: "Synthetic Admin",
      });

      // Joining member has BOTH ADMISSION (25,00 EUR) and pro-rata ANNUAL (60,00 EUR)
      const memberDues = await listMemberDues(member.id);
      const annual = memberDues.find((row) => row.year === testYear && row.purpose === "ANNUAL");
      const admission = memberDues.find((row) => row.year === testYear && row.purpose === "ADMISSION");
      assert.ok(annual, "annual pro-rata due should exist");
      assert.ok(admission, "admission fee due should exist");
      assert.equal(annual.amountDueCents, 6000);
      assert.equal(admission.amountDueCents, 2500);

      // Leaving member has pro-rata ANNUAL (4/12 = 40,00 EUR)
      const leaverDues = await listMemberDues(leaver.id);
      const leaverAnnual = leaverDues.find((row) => row.year === testYear && row.purpose === "ANNUAL");
      assert.ok(leaverAnnual, "leaver pro-rata due should exist");
      assert.equal(leaverAnnual.amountDueCents, 4000);

      // SEPA candidates must expose BOTH open dues separately for joining member
      const sepaCandidates = (await listDebitableDues(testYear)).filter((d) => d.memberId === member.id);
      assert.equal(sepaCandidates.length, 2);
      assert.equal(sepaCandidates.find((d) => d.purpose === "ADMISSION")?.openCents, 2500);
      assert.equal(sepaCandidates.find((d) => d.purpose === "ANNUAL")?.openCents, 6000);

      // Collecting ADMISSION via SEPA marks ONLY ADMISSION as PAID; ANNUAL remains OPEN
      const ref = `LS-${testYear}-PR-${tag}`;
      await recordSepaDuePayments(
        [{ memberId: member.id, year: testYear, purpose: "ADMISSION", amountCents: 2500, reference: ref }],
        joinDate,
        { id: "synthetic", label: "Synthetic Admin" },
      );

      let afterSepa = await listMemberDues(member.id);
      assert.equal(afterSepa.find((row) => row.purpose === "ADMISSION")?.status, "PAID");
      assert.equal(afterSepa.find((row) => row.purpose === "ANNUAL")?.status, "OPEN");
      assert.equal(afterSepa.find((row) => row.purpose === "ANNUAL")?.remainingCents, 6000);

      // Voiding the SEPA ADMISSION payment reopens ONLY ADMISSION
      const voided = await voidSepaDuePayment(
        member.id,
        testYear,
        ref,
        "AC01 synthetic return",
        { id: "synthetic", label: "Synthetic Admin" },
        undefined,
        "ADMISSION",
      );
      assert.equal(voided, true);

      afterSepa = await listMemberDues(member.id);
      assert.equal(afterSepa.find((row) => row.purpose === "ADMISSION")?.status, "OPEN");
      assert.equal(afterSepa.find((row) => row.purpose === "ANNUAL")?.status, "OPEN");

      // Direct payment with duePurpose="ADMISSION" + recalculateDueStatus settles only ADMISSION
      await db.$transaction(async (tx) => {
        await tx.memberPayment.create({
          data: {
            year: testYear,
            sequence: seqBase,
            receiptNumber: `MAK-${testYear}-PR${tag}`,
            memberId: member.id,
            dueYear: testYear,
            duePurpose: "ADMISSION",
            amount: "25.00",
            method: "BANK_TRANSFER",
            paidAt: joinDate,
            reference: `BANK-ADM-${tag}`,
            createdById: "synthetic",
            createdByLabel: "Synthetic Admin",
          },
        });
        await recalculateDueStatus(tx, member.id, testYear, "ADMISSION");
        await recalculateDueStatus(tx, member.id, testYear, "ANNUAL");
      });

      const afterBank = await listMemberDues(member.id);
      assert.equal(afterBank.find((row) => row.purpose === "ADMISSION")?.status, "PAID");
      assert.equal(afterBank.find((row) => row.purpose === "ANNUAL")?.status, "OPEN");
      assert.equal(afterBank.find((row) => row.purpose === "ANNUAL")?.remainingCents, 6000);

      await db.member.update({ where: { id: member.id }, data: { billingCycle: "QUARTERLY" } });
      const periodYear = testYear + 1;
      const actor = { id: "synthetic", label: "Synthetic Admin" };
      const paidAt = new Date(Date.UTC(periodYear, 0, 31));
      await generateDues({ year: periodYear, periodKey: "Q1", dueDate: paidAt, userId: actor.id, userLabel: actor.label });
      await db.member.update({ where: { id: member.id }, data: { billingCycle: "MONTHLY" } });
      await generateDues({ year: periodYear, dueDate: paidAt, userId: actor.id, userLabel: actor.label });
      const periods = (await listMemberDues(member.id)).filter((row) => row.year === periodYear);
      assert.deepEqual(periods.map((row) => row.periodKey).sort(), ["Q1", "Q2", "Q3", "Q4"]);
      assert.equal((await listDebitableDues(periodYear, "Q1")).filter((row) => row.memberId === member.id).length, 1);
      const q1 = periods.find((row) => row.periodKey === "Q1")!;
      const fee = await db.$transaction((tx) => createDueCharge(tx, {
        dueId: q1.id, kind: "REMINDER_FEE", sourceKey: "test-reminder", amountCents: 150,
        reason: "Synthetic reminder", actorId: actor.id,
      }));
      assert.equal((await listDebitableDues(periodYear, "Q1")).find((row) => row.memberId === member.id)?.openCents, 3150);
      const periodReference = `LS-${periodYear}-Q1-${tag}`;
      await recordSepaDuePayments(
        [{ memberId: member.id, year: periodYear, periodKey: "Q1", amountCents: 3150, reference: periodReference }],
        paidAt,
        actor,
      );
      const principal = await db.memberPayment.findFirstOrThrow({ where: { memberId: member.id, reference: periodReference } });
      assert.equal(principal.amount.toFixed(2), "30.00");
      assert.equal((await db.memberDueChargePayment.findFirstOrThrow({ where: { chargeId: fee.id } })).amountCents, 150);
      let periodDues = (await listMemberDues(member.id)).filter((row) => row.year === periodYear);
      assert.equal(periodDues.find((row) => row.periodKey === "Q1")?.status, "PAID");
      assert.equal(periodDues.find((row) => row.periodKey === "Q2")?.status, "OPEN");
      assert.equal(await voidSepaDuePayment(member.id, periodYear, periodReference, "Synthetic return", actor, undefined, "ANNUAL", "Q1"), true);
      periodDues = (await listMemberDues(member.id)).filter((row) => row.year === periodYear);
      assert.equal(periodDues.find((row) => row.periodKey === "Q1")?.status, "OPEN");
      assert.ok((await db.memberDueChargePayment.findFirstOrThrow({ where: { chargeId: fee.id } })).voidedAt);

      const returnInput = {
        memberId: member.id, year: periodYear, purpose: "ANNUAL" as const, periodKey: "Q1",
        sourceKey: `return-${tag}`, amountCents: 200, actorId: actor.id,
      };
      await db.membershipTypeConfig.update({ where: { type: "DESTEKCI" }, data: { passOnReturnFees: false } });
      await db.$transaction((tx) => passOnSepaReturnFee(tx, returnInput));
      assert.equal(await db.memberDueCharge.count({ where: { dueId: q1.id, kind: "RETURN_FEE" } }), 0);
      await db.membershipTypeConfig.update({ where: { type: "DESTEKCI" }, data: { passOnReturnFees: true } });
      await db.$transaction(async (tx) => {
        await passOnSepaReturnFee(tx, returnInput);
        await passOnSepaReturnFee(tx, returnInput);
      });
      assert.equal(await db.memberDueCharge.count({ where: { dueId: q1.id, kind: "RETURN_FEE" } }), 1);

      const { recordBankDuePayment, voidBankDueSettlement } = await import("@/modules/members/services/bank-reconciliation");
      const bankTransactionId = `bank-${tag}`;
      const bankSettlement = await db.$transaction((tx) => recordBankDuePayment({
        dueId: q1.id, amountCents: 3350, paidAt, reference: null, sourceKey: `BANK:${bankTransactionId}:1`, actor,
      }, tx));
      assert.equal(bankSettlement.principalCents, 3000);
      assert.equal(bankSettlement.feePayments.reduce((total, row) => total + row.amountCents, 0), 350);
      assert.ok(bankSettlement.paymentId);
      await db.$transaction((tx) => voidBankDueSettlement(tx, {
        paymentIds: [bankSettlement.paymentId!], bankTransactionId, reason: "Synthetic bank reversal", actor,
      }));
      assert.equal((await listMemberDues(member.id)).find((row) => row.id === q1.id)?.remainingCents, 3350);

    },
  );
});
