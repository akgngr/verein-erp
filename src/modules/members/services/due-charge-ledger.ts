import "server-only";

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
    throw new RangeError("Invalid dues charge amount");
  }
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
  if (allocation.chargePayments.length) {
    await tx.memberDueChargePayment.createMany({
      data: allocation.chargePayments.map((payment) => ({
        ...payment,
        sourceKey: input.sourceKey,
        method: input.method,
        paidAt: input.paidAt,
        createdById: input.actorId,
      })),
    });
  }
  return allocation;
}
