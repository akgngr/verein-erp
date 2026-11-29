import "server-only";

import type { MemberDuePurpose, Prisma } from "@prisma/client";

import { getDb } from "@/shared/db";
import { centsToDecimalString } from "@/shared/money";

import { decimalToCents, recalculateDueStatus } from "./dues-calculation";
import { allocateAndRecordDueChargePayments, createDueCharge, lockDueForPayment, openDueChargeSelection, sumOpenDueCharges, voidDueChargePayments } from "./due-charge-ledger";
import { allocateReceiptNumber, runWithReceiptNumberRetry } from "./receipt-number";

/** SEPA modülü için: bir yılın açık aidatları ve yetki bilgisi (yetkisi olmayanlar da döner; çağıran ayırır). */
export type DebitableDue = {
  dueId: string;
  memberId: string;
  membershipNumber: string;
  name: string;
  year: number;
  purpose: MemberDuePurpose;
  periodKey: string;
  openCents: number;
  iban: string | null;
  bic: string | null;
  accountHolder: string | null;
  mandateReference: string | null;
  mandateDate: string | null;
};

export async function listDebitableDues(year: number, periodKey?: string): Promise<DebitableDue[]> {
  const db = getDb();
  const dues = await db.memberDue.findMany({
    where: { year, ...(periodKey ? { periodKey } : {}), OR: [{ status: { in: ["OPEN", "PARTIAL"] } }, { status: "PAID", charges: { some: { voidedAt: null } } }], member: { deletedAt: null, status: { in: ["ACTIVE", "PASSIVE"] } } },
    select: { id: true, memberId: true, purpose: true, periodKey: true, amountDue: true, charges: openDueChargeSelection, member: { select: { membershipNumber: true, firstName: true, lastName: true, sepaIban: true, sepaBic: true, sepaAccountHolder: true, sepaMandateReference: true, sepaMandateDate: true } } },
    orderBy: [{ member: { membershipNumber: "asc" } }, { purpose: "asc" }],
    take: 5000,
  });
  const memberIds = [...new Set(dues.map((due) => due.memberId))];
  const paid = memberIds.length
    ? await db.memberPayment.groupBy({
        by: ["memberId", "duePurpose", "duePeriodKey"],
        where: { dueYear: year, voidedAt: null, memberId: { in: memberIds } },
        _sum: { amount: true },
      })
    : [];
  const paidBy = new Map(paid.map((row) => [`${row.memberId}:${row.duePurpose}:${row.duePeriodKey}`, decimalToCents(row._sum.amount)]));
  return dues
    .map((due) => ({
      dueId: due.id,
      memberId: due.memberId,
      membershipNumber: due.member.membershipNumber,
      name: `${due.member.firstName} ${due.member.lastName}`.trim(),
      year,
      purpose: due.purpose,
      periodKey: due.periodKey,
      openCents: Math.max(0, decimalToCents(due.amountDue) - (paidBy.get(`${due.memberId}:${due.purpose}:${due.periodKey}`) ?? 0)) + sumOpenDueCharges(due.charges),
      iban: due.member.sepaIban,
      bic: due.member.sepaBic,
      accountHolder: due.member.sepaAccountHolder,
      mandateReference: due.member.sepaMandateReference,
      mandateDate: due.member.sepaMandateDate?.toISOString().slice(0, 10) ?? null,
    }))
    .filter((due) => due.openCents > 0);
}

/** SEPA ön bildirimi (Vorabankündigung) için: üye e-posta ve hitap adı. Silinmiş üyeler dönmez. */
export type SepaDebtorContact = { memberId: string; name: string; email: string | null };

export async function listSepaDebtorContacts(memberIds: string[]): Promise<SepaDebtorContact[]> {
  const ids = [...new Set(memberIds.filter(Boolean))].slice(0, 5000);
  if (!ids.length) return [];
  const rows = await getDb().member.findMany({
    where: { id: { in: ids }, deletedAt: null },
    select: { id: true, firstName: true, lastName: true, email: true, sepaAccountHolder: true },
  });
  return rows.map((row) => ({ memberId: row.id, name: row.sepaAccountHolder?.trim() || `${row.firstName} ${row.lastName}`.trim(), email: row.email?.trim() || null }));
}

/**
 * Tahsil edilen SEPA kalemlerini aidat ödemesi olarak kaydeder (makbuz numarasıyla) ve aidat durumunu günceller.
 * Aynı referansla daha önce kaydedilmiş kalem atlanır (çift kayıt yok). Döner: oluşan makbuz numaraları.
 * İsteğe bağlı `tx` verilirse çağıranın transaction'ı içinde atomik çalışır.
 */
export async function recordSepaDuePayments(
  items: { memberId: string; year: number; purpose?: MemberDuePurpose; periodKey?: string; amountCents: number; reference: string }[],
  paidAt: Date,
  actor: { id: string; label: string },
  externalTx?: Prisma.TransactionClient,
): Promise<Record<string, string>> {
  const db = getDb();
  const out: Record<string, string> = {};
  const year = paidAt.getUTCFullYear();

  const applyOne = async (
    tx: Prisma.TransactionClient,
    item: { memberId: string; year: number; purpose?: MemberDuePurpose; periodKey?: string; amountCents: number; reference: string },
  ): Promise<string | null> => {
    const purpose: MemberDuePurpose = item.purpose ?? "ANNUAL";
    const periodKey = item.periodKey ?? "YEAR";
    const due = await tx.memberDue.findUnique({
      where: { memberId_year_purpose_periodKey: { memberId: item.memberId, year: item.year, purpose, periodKey } },
      select: { id: true, amountDue: true, status: true },
    });
    if (due) await lockDueForPayment(tx, due.id);
    const existing = await tx.memberPayment.findFirst({
      where: { memberId: item.memberId, dueYear: item.year, duePurpose: purpose, duePeriodKey: periodKey, reference: item.reference, voidedAt: null },
      select: { receiptNumber: true },
    });
    if (existing) return existing.receiptNumber;
    let principalCents = item.amountCents;
    let chargeSettlementSourceKey: string | null = null;
    if (due) {
      const sourceKey = `SEPA:${item.reference}`;
      const recordedFees = await tx.memberDueChargePayment.findFirst({
        where: { charge: { dueId: due.id }, sourceKey, voidedAt: null },
        select: { id: true },
      });
      if (recordedFees) return null;
      const paid = await tx.memberPayment.aggregate({
        where: { memberId: item.memberId, dueYear: item.year, duePurpose: purpose, duePeriodKey: periodKey, voidedAt: null },
        _sum: { amount: true },
      });
      const allocation = await allocateAndRecordDueChargePayments(tx, {
        dueId: due.id, sourceKey, amountCents: item.amountCents, method: "SEPA_DEBIT", paidAt, actorId: actor.id,
        principalOpenCents: due.status === "WAIVED" ? 0 : decimalToCents(due.amountDue) - decimalToCents(paid._sum.amount),
      });
      if (!allocation) throw new Error("members.errors.paymentExceedsOpenDue");
      principalCents = allocation.principalCents;
      if (allocation.feePayments.length) chargeSettlementSourceKey = sourceKey;
    }
    if (principalCents === 0) return null;
    const { sequence, receiptNumber } = await allocateReceiptNumber(tx, year);
    const created = await tx.memberPayment.create({
      data: {
        year,
        sequence,
        receiptNumber,
        memberId: item.memberId,
        dueYear: item.year,
        duePurpose: purpose,
        duePeriodKey: periodKey,
        chargeSettlementSourceKey,
        amount: centsToDecimalString(principalCents),
        method: "SEPA_DEBIT",
        paidAt,
        reference: item.reference,
        createdById: actor.id,
        createdByLabel: actor.label,
      },
    });
    await recalculateDueStatus(tx, item.memberId, item.year, purpose, periodKey);
    return created.receiptNumber;
  };

  for (const item of items) {
    const receipt = externalTx
      ? await applyOne(externalTx, item)
      : await runWithReceiptNumberRetry(() => db.$transaction((tx) => applyOne(tx, item)));
    if (receipt) out[item.reference] = receipt;
  }
  return out;
}

/** Geri dönen (Rücklastschrift) kalemin ödemesini iptal eder; aidat yeniden açılır. */
export async function voidSepaDuePayment(
  memberId: string,
  year: number,
  reference: string,
  reason: string,
  actor: { id: string; label: string },
  externalTx?: Prisma.TransactionClient,
  purpose: MemberDuePurpose = "ANNUAL",
  periodKey = "YEAR",
): Promise<boolean> {
  const run = async (tx: Prisma.TransactionClient) => {
    const due = await tx.memberDue.findUnique({
      where: { memberId_year_purpose_periodKey: { memberId, year, purpose, periodKey } },
      select: { id: true },
    });
    if (due) await lockDueForPayment(tx, due.id);
    const payment = await tx.memberPayment.updateMany({
      where: { memberId, dueYear: year, duePurpose: purpose, duePeriodKey: periodKey, reference, voidedAt: null },
      data: { voidedAt: new Date(), voidedById: actor.id, voidedByLabel: actor.label, voidReason: reason },
    });
    const feePayments = due
      ? await voidDueChargePayments(tx, { dueId: due.id, sourceKey: `SEPA:${reference}`, reason, actorId: actor.id })
      : null;
    if (payment.count) await recalculateDueStatus(tx, memberId, year, purpose, periodKey);
    return payment.count > 0 || Boolean(feePayments?.count);
  };
  return externalTx ? run(externalTx) : getDb().$transaction(run);
}


export async function passOnSepaReturnFee(
  tx: Prisma.TransactionClient,
  input: { memberId: string; year: number; purpose: MemberDuePurpose; periodKey: string; sourceKey: string; amountCents: number; actorId: string },
) {
  if (input.amountCents <= 0) return;
  const due = await tx.memberDue.findUnique({
    where: { memberId_year_purpose_periodKey: { memberId: input.memberId, year: input.year, purpose: input.purpose, periodKey: input.periodKey } },
    select: { id: true, status: true, member: { select: { type: true, deletedAt: true } } },
  });
  if (!due || due.status === "WAIVED" || due.member.deletedAt) return;
  const config = await tx.membershipTypeConfig.findUnique({
    where: { type: due.member.type },
    select: { passOnReturnFees: true },
  });
  if (!config?.passOnReturnFees) return;
  await lockDueForPayment(tx, due.id);
  await createDueCharge(tx, {
    dueId: due.id, kind: "RETURN_FEE", sourceKey: input.sourceKey, amountCents: input.amountCents,
    reason: "SEPA_RETURN", actorId: input.actorId,
  });
}
