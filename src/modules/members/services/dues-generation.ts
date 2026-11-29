import "server-only";

import type { DuesBillingCycle, Prisma } from "@prisma/client";

import { centsToDecimalString } from "@/shared/money";
import { getDb } from "@/shared/db";

import { decimalToCents } from "./dues-calculation";
import { DUES_BILLING_CYCLES, calculatePeriodDueCents, listDuesPeriods } from "./dues-periods";
import { calculateProRataDueCents } from "./pro-rata";

/**
 * Yıllık aidat üretimi (Faz 3 eklemeleri — iş emri § 5 md. 6 uyarlandı; #675 pro-rata eklendi).
 *
 * Uygunluk: silinmemiş + AKTİF üye (veya proRata açık türlerde o yıl ayrılmış RESIGNED üye),
 * joinDate ≤ yıl sonu, türünün yıllık aidat tutarı > 0, o yıl için ANNUAL aidat satırı yok.
 * KARAR: türün pasif olması üretimi engellemez (pasif tür yalnız yeni üye kaydını etkiler;
 * mevcut üyeler aidatlıdır). Mevcut ADMISSION satırı ANNUAL üretimini engellemez.
 */

export type DuesGenerationPreview = {
  year: number;
  eligibleCount: number;
  totalAmountCents: number;
  /** Aidat tutarı belirsiz/0 olan türdeki üye sayısı. */
  skippedNoAmountCount: number;
  /** O yıl için zaten aidat satırı olan üye sayısı. */
  skippedExistingCount: number;
};

function yearStart(year: number): Date {
  return new Date(Date.UTC(year, 0, 1, 0, 0, 0));
}

function yearEnd(year: number): Date {
  return new Date(Date.UTC(year, 11, 31, 23, 59, 59));
}

function candidateWhere(year: number) {
  return {
    deletedAt: null,
    joinDate: { lte: yearEnd(year) },
    OR: [
      { status: "ACTIVE" as const },
      {
        status: "RESIGNED" as const,
        exitDate: { gte: yearStart(year), lte: yearEnd(year) },
      },
    ],
  };
}

async function loadGenerationPlan(
  db: Prisma.TransactionClient,
  year: number,
  periodKey?: string,
) {
  const [configs, existing, candidates, existingPayments] = await Promise.all([
    db.membershipTypeConfig.findMany(),
    db.memberDue.findMany({ where: { year, purpose: "ANNUAL" }, select: { memberId: true, periodKey: true } }),
    db.member.findMany({
      where: candidateWhere(year),
      select: { id: true, type: true, status: true, joinDate: true, exitDate: true, billingCycle: true },
    }),
    db.memberPayment.findMany({
      where: { dueYear: year, duePurpose: "ANNUAL", voidedAt: null },
      select: { memberId: true, duePeriodKey: true },
      distinct: ["memberId", "duePeriodKey"],
    }),
  ]);
  const configByType = new Map(configs.map((config) => [config.type, config]));
  const existingKeys = new Map<string, Set<string>>();
  for (const row of existing) {
    const keys = existingKeys.get(row.memberId) ?? new Set<string>();
    keys.add(row.periodKey);
    existingKeys.set(row.memberId, keys);
  }

  const paidKeys = new Map<string, Set<string>>();
  for (const payment of existingPayments) {
    const keys = paidKeys.get(payment.memberId) ?? new Set<string>();
    keys.add(payment.duePeriodKey);
    paidKeys.set(payment.memberId, keys);
  }

  const rows: { memberId: string; periodKey: string; endMonth: number; amountCents: number }[] = [];
  let skippedNoAmountCount = 0;
  let skippedExistingCount = 0;
  for (const member of candidates) {
    const config = configByType.get(member.type);
    const proRata = config?.proRata ?? false;
    if (member.status !== "ACTIVE" && !proRata) continue;
    const annualCents = decimalToCents(config?.annualDue);
    const billed = existingKeys.get(member.id);
    const recordedKeys = [...(billed ?? []), ...(paidKeys.get(member.id) ?? [])];
    // Finish an already billed year in its original cycle even after its settings change.
    const configuredCycle: DuesBillingCycle = member.billingCycle ?? config?.billingCycle ?? "YEARLY";
    const cycle = recordedKeys.length
      ? DUES_BILLING_CYCLES.find((option) => {
          const keys = new Set(listDuesPeriods(option).map((period) => period.key));
          return recordedKeys.every((key) => keys.has(key));
        })
      : configuredCycle;
    if (!cycle) {
      skippedExistingCount += 1;
      continue;
    }
    const selected = listDuesPeriods(cycle).filter((period) => !periodKey || period.key === periodKey);
    if (!selected.length) continue;

    if (annualCents <= 0) {
      skippedNoAmountCount += 1;
      continue;
    }

    for (const period of selected) {
      if (billed?.has(period.key)) {
        skippedExistingCount += 1;
        continue;
      }
      const amountCents = cycle === "YEARLY"
        ? calculateProRataDueCents({ annualAmountCents: annualCents, year, ...member, proRata }).amountCents
        : calculatePeriodDueCents({ annualCents, year, period, ...member, proRata });
      if (amountCents > 0) {
        rows.push({ memberId: member.id, periodKey: period.key, endMonth: period.endMonth, amountCents });
      }
    }
  }
  return { rows, skippedNoAmountCount, skippedExistingCount };
}

export async function getDuesGenerationPreview(year: number, periodKey?: string): Promise<DuesGenerationPreview> {
  const { rows, ...skipped } = await loadGenerationPlan(getDb(), year, periodKey);
  return {
    year,
    eligibleCount: rows.length,
    totalAmountCents: rows.reduce((total, row) => total + row.amountCents, 0),
    ...skipped,
  };
}

export async function generateDues(args: {
  year: number;
  dueDate: Date;
  periodKey?: string;
  userId: string;
  userLabel: string;
}): Promise<{ created: number; totalAmountCents: number }> {
  return getDb().$transaction(async (tx) => {
    const { rows } = await loadGenerationPlan(tx, args.year, args.periodKey);
    const created = await tx.memberDue.createManyAndReturn({
      data: rows.map((row) => ({
        memberId: row.memberId,
        year: args.year,
        purpose: "ANNUAL",
        periodKey: row.periodKey,
        amountDue: centsToDecimalString(row.amountCents),
        dueDate: row.periodKey === "YEAR" || args.periodKey
          ? args.dueDate
          : new Date(Date.UTC(args.year, row.endMonth + 1, 0)),
        createdById: args.userId,
        createdByLabel: args.userLabel,
      })),
      select: { amountDue: true },
      skipDuplicates: true,
    });
    return {
      created: created.length,
      totalAmountCents: created.reduce((total, row) => total + decimalToCents(row.amountDue), 0),
    };
  });
}
