import "server-only";

import type { MemberDuePurpose, Prisma } from "@prisma/client";

import { ActionError } from "@/modules/auth/server";
import { getDb } from "@/shared/db";
import { centsToDecimalString } from "@/shared/money";

import { decimalToCents, recalculateDueStatus } from "./dues-calculation";
import { allocateAndRecordDueChargePayments, lockDueForPayment, openDueChargeSelection, sumOpenDueCharges } from "./due-charge-ledger";
import { allocateReceiptNumber } from "./receipt-number";

export interface OpenMemberDueForBankMatch {
  dueId: string;
  memberId: string;
  year: number;
  purpose: MemberDuePurpose;
  periodKey: string;
  membershipNumber: string;
  name: string;
  openCents: number;
  iban: string | null;
  accountHolder: string | null;
  mandateReference: string | null;
}

export async function listOpenMemberDuesForBankMatch(): Promise<
  OpenMemberDueForBankMatch[]
> {
  const db = getDb();
  const dues = await db.memberDue.findMany({
    where: {
      OR: [{ status: { in: ["OPEN", "PARTIAL"] } }, { status: "PAID", charges: { some: { voidedAt: null } } }],
      member: { deletedAt: null, status: { in: ["ACTIVE", "PASSIVE"] } },
    },
    select: {
      id: true,
      memberId: true,
      year: true,
      purpose: true,
      periodKey: true,
      amountDue: true,
      charges: openDueChargeSelection,
      member: {
        select: {
          membershipNumber: true,
          firstName: true,
          lastName: true,
          sepaIban: true,
          sepaAccountHolder: true,
          sepaMandateReference: true,
        },
      },
    },
    orderBy: [{ year: "desc" }, { member: { membershipNumber: "asc" } }, { purpose: "asc" }],
    take: 5000,
  });

  if (dues.length === 0) return [];

  const memberIds = Array.from(new Set(dues.map((d) => d.memberId)));
  const years = Array.from(new Set(dues.map((d) => d.year)));
  const paidRows = await db.memberPayment.groupBy({
    by: ["memberId", "dueYear", "duePurpose", "duePeriodKey"],
    where: {
      memberId: { in: memberIds },
      dueYear: { in: years },
      voidedAt: null,
    },
    _sum: { amount: true },
  });

  const paidMap = new Map(
    paidRows.map((row) => [
      `${row.memberId}:${row.dueYear}:${row.duePurpose}:${row.duePeriodKey}`,
      decimalToCents(row._sum.amount),
    ]),
  );

  return dues
    .map((due) => {
      const dueCents = decimalToCents(due.amountDue);
      const alreadyPaidCents =
        paidMap.get(`${due.memberId}:${due.year}:${due.purpose}:${due.periodKey}`) ?? 0;
      const openCents = Math.max(0, dueCents - alreadyPaidCents) + sumOpenDueCharges(due.charges);
      return {
        dueId: due.id,
        memberId: due.memberId,
        year: due.year,
        purpose: due.purpose,
        periodKey: due.periodKey,
        membershipNumber: due.member.membershipNumber,
        name: `${due.member.firstName} ${due.member.lastName}`.trim(),
        openCents,
        iban: due.member.sepaIban,
        accountHolder: due.member.sepaAccountHolder,
        mandateReference: due.member.sepaMandateReference,
      };
    })
    .filter((item) => item.openCents > 0);
}

/**
 * Records a bank-statement member dues payment inside the caller's Prisma
 * transaction (`tx`), enforcing overpayment checks and recalculating due status.
 */
export async function recordBankDuePayment(
  input: {
    dueId: string;
    amountCents: number;
    paidAt: Date;
    reference: string | null;
    sourceKey: string;
    actor: { id: string; label: string };
  },
  tx: Prisma.TransactionClient,
): Promise<{
  paymentId: string | null;
  receiptNumber: string | null;
  principalCents: number;
  feePayments: { id: string; amountCents: number }[];
  membershipNumber: string;
  dueYear: number;
  duePurpose: MemberDuePurpose;
}> {
  if (input.amountCents <= 0) {
    throw new ActionError("accounting.bank.errors.memberDueNeedsCredit");
  }

  await lockDueForPayment(tx, input.dueId);
  const due = await tx.memberDue.findUnique({
    where: { id: input.dueId },
    select: {
      id: true,
      memberId: true,
      year: true,
      purpose: true,
      periodKey: true,
      amountDue: true,
      status: true,
      member: { select: { membershipNumber: true, deletedAt: true } },
    },
  });
  if (!due || due.member.deletedAt) {
    throw new ActionError("accounting.bank.errors.memberDueNotFound");
  }
  if (due.status === "WAIVED") {
    throw new ActionError("accounting.bank.errors.memberDueAlreadySettled");
  }

  const agg = await tx.memberPayment.aggregate({
    where: {
      memberId: due.memberId,
      dueYear: due.year,
      duePurpose: due.purpose,
      duePeriodKey: due.periodKey,
      voidedAt: null,
    },
    _sum: { amount: true },
  });
  const dueCents = decimalToCents(due.amountDue);
  const alreadyPaidCents = decimalToCents(agg._sum.amount);
  const allocation = await allocateAndRecordDueChargePayments(tx, {
    dueId: due.id, sourceKey: input.sourceKey, amountCents: input.amountCents,
    principalOpenCents: dueCents - alreadyPaidCents, method: "BANK_TRANSFER", paidAt: input.paidAt, actorId: input.actor.id,
  });
  if (!allocation) {
    throw new ActionError("accounting.bank.errors.memberDueOverpayment");
  }
  const summary = {
    principalCents: allocation.principalCents,
    feePayments: allocation.feePayments,
    membershipNumber: due.member.membershipNumber,
    dueYear: due.year,
    duePurpose: due.purpose,
  };
  if (allocation.principalCents === 0) return { ...summary, paymentId: null, receiptNumber: null };

  const receiptYear = input.paidAt.getUTCFullYear();
  const { sequence, receiptNumber } = await allocateReceiptNumber(tx, receiptYear);

  const created = await tx.memberPayment.create({
    data: {
      year: receiptYear,
      sequence,
      receiptNumber,
      memberId: due.memberId,
      dueYear: due.year,
      duePurpose: due.purpose,
      duePeriodKey: due.periodKey,
      chargeSettlementSourceKey: allocation.feePayments.length ? input.sourceKey : null,
      amount: centsToDecimalString(allocation.principalCents),
      method: "BANK_TRANSFER",
      paidAt: input.paidAt,
      reference: input.reference?.slice(0, 120) ?? null,
      createdById: input.actor.id,
      createdByLabel: input.actor.label,
    },
  });

  await recalculateDueStatus(tx, due.memberId, due.year, due.purpose, due.periodKey);

  return {
    paymentId: created.id,
    receiptNumber: created.receiptNumber,
    ...summary,
  };
}


export async function voidBankDueSettlement(
  tx: Prisma.TransactionClient,
  input: { paymentIds: string[]; bankTransactionId: string; reason: string; actor: { id: string; label: string } },
) {
  const sourceKey = { startsWith: `BANK:${input.bankTransactionId}:` };
  const feeRows = await tx.memberDueChargePayment.findMany({
    where: { sourceKey, voidedAt: null },
    select: { charge: { select: { dueId: true } } },
  });
  const payments = await tx.memberPayment.findMany({
    where: { id: { in: input.paymentIds }, voidedAt: null },
    select: { id: true, memberId: true, dueYear: true, duePurpose: true, duePeriodKey: true },
  });
  const dueRows = await tx.memberDue.findMany({
    where: { OR: payments.map((payment) => ({
      memberId: payment.memberId, year: payment.dueYear, purpose: payment.duePurpose, periodKey: payment.duePeriodKey,
    })) },
    select: { id: true },
  });
  const dueIds = [...new Set([...dueRows.map((due) => due.id), ...feeRows.map((row) => row.charge.dueId)])].sort();
  for (const dueId of dueIds) await lockDueForPayment(tx, dueId);
  const data = { voidedAt: new Date(), voidedById: input.actor.id, voidReason: input.reason };
  await tx.memberDueChargePayment.updateMany({ where: { sourceKey, voidedAt: null }, data });
  await tx.memberPayment.updateMany({
    where: { id: { in: input.paymentIds }, voidedAt: null },
    data: { ...data, voidedByLabel: input.actor.label },
  });
  for (const payment of payments) {
    await recalculateDueStatus(tx, payment.memberId, payment.dueYear, payment.duePurpose, payment.duePeriodKey);
  }
}
