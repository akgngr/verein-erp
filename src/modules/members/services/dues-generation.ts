import "server-only";

import { centsToDecimalString } from "@/shared/money";
import { getDb } from "@/shared/db";

import { decimalToCents } from "./dues-calculation";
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

/** Üretim öncesi önizleme (yazma yok) — toplu üretim ile AYNI kurallar. */
export async function getDuesGenerationPreview(
  year: number,
): Promise<DuesGenerationPreview> {
  const db = getDb();

  const [configs, existing, candidates] = await Promise.all([
    db.membershipTypeConfig.findMany(),
    db.memberDue.findMany({ where: { year, purpose: "ANNUAL" }, select: { memberId: true } }),
    db.member.findMany({
      where: candidateWhere(year),
      select: { id: true, type: true, status: true, joinDate: true, exitDate: true },
    }),
  ]);

  return summarize(year, configs, existing, candidates);
}

type ConfigRow = {
  type: "ASIL" | "ONURSAL" | "FAHRI" | "DESTEKCI";
  annualDue: unknown;
  proRata: boolean;
};
type CandidateRow = {
  id: string;
  type: "ASIL" | "ONURSAL" | "FAHRI" | "DESTEKCI";
  status: "ACTIVE" | "PASSIVE" | "RESIGNED" | "DECEASED";
  joinDate: Date;
  exitDate: Date | null;
};

function resolveCandidateAmount(
  year: number,
  candidate: CandidateRow,
  configByType: Map<string, { annualCents: number; proRata: boolean }>,
): { eligible: boolean; noAmount: boolean; amountCents: number } {
  const config = configByType.get(candidate.type);
  const annualCents = config?.annualCents ?? 0;
  const proRata = config?.proRata ?? false;

  // Preserve exact pre-#675 behavior: RESIGNED members are only considered when proRata is enabled.
  if (candidate.status !== "ACTIVE" && !proRata) {
    return { eligible: false, noAmount: false, amountCents: 0 };
  }
  if (!(annualCents > 0)) {
    return { eligible: false, noAmount: true, amountCents: 0 };
  }

  const calc = calculateProRataDueCents({
    annualAmountCents: annualCents,
    year,
    joinDate: candidate.joinDate,
    exitDate: candidate.exitDate,
    proRata,
  });

  if (!(calc.amountCents > 0)) {
    return { eligible: false, noAmount: false, amountCents: 0 };
  }
  return { eligible: true, noAmount: false, amountCents: calc.amountCents };
}

function buildConfigMap(configs: ConfigRow[]) {
  const map = new Map<string, { annualCents: number; proRata: boolean }>();
  for (const config of configs) {
    map.set(config.type, {
      annualCents: decimalToCents(config.annualDue as never),
      proRata: Boolean(config.proRata),
    });
  }
  return map;
}

function summarize(
  year: number,
  configs: ConfigRow[],
  existing: Array<{ memberId: string }>,
  candidates: CandidateRow[],
): DuesGenerationPreview {
  const configByType = buildConfigMap(configs);
  const existingIds = new Set(existing.map((row) => row.memberId));

  let eligibleCount = 0;
  let totalAmountCents = 0;
  let skippedNoAmountCount = 0;
  let skippedExistingCount = 0;

  for (const candidate of candidates) {
    const config = configByType.get(candidate.type);
    if (candidate.status !== "ACTIVE" && !config?.proRata) continue;

    if (existingIds.has(candidate.id)) {
      skippedExistingCount += 1;
      continue;
    }

    const resolved = resolveCandidateAmount(year, candidate, configByType);
    if (resolved.noAmount) {
      skippedNoAmountCount += 1;
      continue;
    }
    if (!resolved.eligible) continue;

    eligibleCount += 1;
    totalAmountCents += resolved.amountCents;
  }

  return { year, eligibleCount, totalAmountCents, skippedNoAmountCount, skippedExistingCount };
}

/**
 * Toplu üretim: transaction içinde aynı uygunluk kuralları; @@unique([memberId,
 * year, purpose]) yarışı da kısıtla garanti edilir. Uygunluk sorguları transaction
 * içinde yeniden çalıştırılır (önizleme ile sonuç arası değişiklik emniyeti).
 */
export async function generateDues(args: {
  year: number;
  dueDate: Date;
  userId: string;
  userLabel: string;
}): Promise<{ created: number; totalAmountCents: number }> {
  const db = getDb();

  return db.$transaction(async (tx) => {
    const [configs, existing, candidates] = await Promise.all([
      tx.membershipTypeConfig.findMany(),
      tx.memberDue.findMany({ where: { year: args.year, purpose: "ANNUAL" }, select: { memberId: true } }),
      tx.member.findMany({
        where: candidateWhere(args.year),
        select: { id: true, type: true, status: true, joinDate: true, exitDate: true },
      }),
    ]);

    const configByType = buildConfigMap(configs);
    const existingIds = new Set(existing.map((row) => row.memberId));

    let created = 0;
    let totalAmountCents = 0;

    for (const candidate of candidates) {
      if (existingIds.has(candidate.id)) continue;
      const resolved = resolveCandidateAmount(args.year, candidate, configByType);
      if (!resolved.eligible) continue;

      await tx.memberDue.create({
        data: {
          memberId: candidate.id,
          year: args.year,
          purpose: "ANNUAL",
          amountDue: centsToDecimalString(resolved.amountCents),
          dueDate: args.dueDate,
          status: "OPEN",
          createdById: args.userId,
          createdByLabel: args.userLabel,
        },
      });
      created += 1;
      totalAmountCents += resolved.amountCents;
    }

    return { created, totalAmountCents };
  });
}
