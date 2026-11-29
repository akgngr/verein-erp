import "server-only";

import { getDb } from "@/shared/db";

import type { MemberDueChargeKind, PaymentMethod, Prisma } from "@prisma/client";

import { allocateDuePayment } from "./due-charge-allocation";

type Transaction = Prisma.TransactionClient;

export async function createDueCharge(
  tx: Transaction,
  input: {
    dueId: string;
    kind: MemberDueChargeKind;
    sourceKey: string;
    amountCents: number;
    reason: string;
    actorId: string;
  },
) {
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0 || input.amountCents > 999_999_999) {
    throw new RangeError("members.errors.amountInvalid");
  }
  await lockDueForPayment(tx, input.dueId);
  return tx.memberDueCharge.upsert({
    where: { dueId_kind_sourceKey: { dueId: input.dueId, kind: input.kind, sourceKey: input.sourceKey } },
    create: {
      dueId: input.dueId,
      kind: input.kind,
      sourceKey: input.sourceKey,
      amountCents: input.amountCents,
      reason: input.reason,
      createdById: input.actorId,
    },
    update: {},
    select: { id: true },
  });
}

export async function listOpenDueCharges(tx: Transaction, dueId: string) {
  const charges = await tx.memberDueCharge.findMany({
    where: { dueId, voidedAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      amountCents: true,
      payments: { where: { voidedAt: null }, select: { amountCents: true } },
    },
  });
  return charges.map((charge) => ({
    chargeId: charge.id,
    openCents: Math.max(0, charge.amountCents - charge.payments.reduce((total, payment) => total + payment.amountCents, 0)),
  }));
}

/** Caller records the returned principal in the same transaction as the fee allocations. */
export async function allocateAndRecordDueChargePayments(
  tx: Transaction,
  input: {
    dueId: string;
    sourceKey: string;
    amountCents: number;
    principalOpenCents: number;
    method: PaymentMethod;
    paidAt: Date;
    actorId: string;
  },
) {
  const allocation = allocateDuePayment(input.amountCents, input.principalOpenCents, await listOpenDueCharges(tx, input.dueId));
  if (!allocation) return null;
  const feePayments = allocation.chargePayments.length
    ? await tx.memberDueChargePayment.createManyAndReturn({
      data: allocation.chargePayments.map((payment) => ({
        ...payment,
        sourceKey: input.sourceKey,
        method: input.method,
        paidAt: input.paidAt,
        createdById: input.actorId,
      })),
      select: { id: true, amountCents: true },
    })
    : [];
  return { principalCents: allocation.principalCents, feePayments };
}


export const openDueChargeSelection = {
  where: { voidedAt: null },
  select: { id: true, kind: true, amountCents: true, payments: { where: { voidedAt: null }, select: { amountCents: true } } },
} satisfies Prisma.MemberDue$chargesArgs;

export function sumOpenDueCharges(charges: readonly { amountCents: number; payments: readonly { amountCents: number }[] }[]) {
  return charges.reduce((total, charge) =>
    total + Math.max(0, charge.amountCents - charge.payments.reduce((paid, payment) => paid + payment.amountCents, 0)), 0);
}

export async function lockDueForPayment(tx: Transaction, dueId: string) {
  await tx.$queryRaw`SELECT id FROM "MemberDue" WHERE id = ${dueId} FOR UPDATE`;
}

export function voidDueChargePayments(
  tx: Transaction,
  input: { dueId: string; sourceKey: string; reason: string; actorId: string },
) {
  return tx.memberDueChargePayment.updateMany({
    where: { charge: { dueId: input.dueId }, sourceKey: input.sourceKey, voidedAt: null },
    data: { voidedAt: new Date(), voidedById: input.actorId, voidReason: input.reason },
  });
}

/** Accounting export, separate from contribution payments and their receipts. */
export async function listDueChargePaymentsForAccounting() {
  const rows = await getDb().memberDueChargePayment.findMany({
    orderBy: [{ paidAt: "asc" }, { id: "asc" }],
    select: {
      id: true, method: true, amountCents: true, paidAt: true, voidedAt: true, voidReason: true,
      charge: { select: { due: { select: { year: true, member: { select: { membershipNumber: true } } } } } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    receiptNumber: row.id,
    memberNumber: row.charge.due.member.membershipNumber,
    dueYear: row.charge.due.year,
    amountCents: row.amountCents,
    paidAt: row.paidAt.toISOString().slice(0, 10),
    method: row.method,
    voidedAt: row.voidedAt,
    voidReason: row.voidReason,
  }));
}
