import "server-only";

import type { Prisma } from "@prisma/client";

import { getDb } from "@/shared/db";
import type { ListParams, ListResult } from "@/shared/list-params";

import { berlinToday } from "../utils";
import { openDueChargeSelection, sumOpenDueCharges } from "../services/due-charge-ledger";
import { decimalToCents } from "../services/dues-calculation";
import type { DuesReportRow } from "../types";

/** URL'deki filter.* anahtarları. */
export type DuesListFilterKeys = "status" | "type" | "year";

/**
 * Sıralanabilir alanlar. KARAR: "paidAmount" sıralanamaz — ödenen tutar
 * denormalize edilmediğinden DB sıralaması yoktur (bkz. şema karar notu).
 */
export const DUES_SORTABLE_FIELDS = [
  "membershipNumber",
  "lastName",
  "amountDue",
  "dueDate",
  "status",
] as const;

export const DUES_DEFAULT_SORT = "lastName";

const STATUS_VALUES = ["OPEN", "PARTIAL", "PAID", "WAIVED"] as const;

/**
 * Rapor where'i — rapor ve dışa aktarım TEK BURADAN where üretir.
 * Silinmiş üyelerin satırları her koşulda dışarıda bırakılır.
 */
export function buildDuesWhere(
  params: ListParams<DuesListFilterKeys>,
  year: number,
): Prisma.MemberDueWhereInput {
  const conditions: Prisma.MemberDueWhereInput[] = [
    { year, member: { deletedAt: null } },
  ];

  if (params.q) {
    conditions.push({
      member: {
        OR: [
          { membershipNumber: { contains: params.q, mode: "insensitive" } },
          { firstName: { contains: params.q, mode: "insensitive" } },
          { lastName: { contains: params.q, mode: "insensitive" } },
        ],
      },
    });
  }

  if (params.filters.type) {
    conditions.push({
      member: { type: params.filters.type as Prisma.EnumMembershipTypeFilter["equals"] },
    });
  }

  const status = params.filters.status;
  if (status === "OVERDUE") {
    // Gecikmiş: PAID/WAIVED değil ve son ödeme tarihi geçmiş (Europe/Berlin).
    conditions.push({
      status: { in: ["OPEN", "PARTIAL"] },
      dueDate: { lt: berlinToday() },
    });
  } else if (status && (STATUS_VALUES as readonly string[]).includes(status)) {
    conditions.push({ status: status as Prisma.EnumMemberDueStatusFilter["equals"] });
  }

  return { AND: conditions };
}

const DUES_SELECT = {
  id: true,
  year: true,
  purpose: true, periodKey: true,
  amountDue: true,
  charges: openDueChargeSelection,
  status: true,
  dueDate: true,
  member: {
    select: {
      id: true,
      membershipNumber: true,
      firstName: true,
      lastName: true,
      type: true,
    },
  },
} satisfies Prisma.MemberDueSelect;

type DueRowDb = Prisma.MemberDueGetPayload<{ select: typeof DUES_SELECT }>;

/** Sayfa satırlarının ödeme toplamları: (memberId, dueYear, duePurpose) üzerinden. */
async function loadPaymentSums(
  rows: DueRowDb[],
  year: number,
): Promise<{ paidByKey: Map<string, number>; lastPaymentByKey: Map<string, string> }> {
  const memberIds = [...new Set(rows.map((row) => row.member.id))];
  const paidByKey = new Map<string, number>();
  const lastPaymentByKey = new Map<string, string>();
  if (memberIds.length === 0) return { paidByKey, lastPaymentByKey };

  const payments = await getDb().memberPayment.findMany({
    where: {
      dueYear: year,
      voidedAt: null,
      memberId: { in: memberIds },
    },
    select: { memberId: true, duePurpose: true, duePeriodKey: true, amount: true, paidAt: true },
  });

  for (const payment of payments) {
    const key = `${payment.memberId}:${payment.duePurpose}:${payment.duePeriodKey}`;
    const cents = decimalToCents(payment.amount);
    paidByKey.set(key, (paidByKey.get(key) ?? 0) + cents);
    const iso = payment.paidAt.toISOString().slice(0, 10);
    const prev = lastPaymentByKey.get(key);
    if (!prev || iso > prev) lastPaymentByKey.set(key, iso);
  }

  return { paidByKey, lastPaymentByKey };
}

function toReportRow(
  row: DueRowDb,
  paidCents: number,
  lastPaymentAt: string | null,
  today: Date,
): DuesReportRow {
  const amountDueCents = decimalToCents(row.amountDue);
  return {
    id: row.id,
    memberId: row.member.id,
    membershipNumber: row.member.membershipNumber,
    fullName: `${row.member.firstName} ${row.member.lastName}`,
    type: row.member.type,
    year: row.year,
    purpose: row.purpose,
    periodKey: row.periodKey,
    amountDueCents,
    paidCents,
    remainingCents: Math.max(0, amountDueCents - paidCents) + sumOpenDueCharges(row.charges),
    status: row.status,
    dueDate: row.dueDate.toISOString().slice(0, 10),
    overdue:
      row.status !== "PAID" &&
      row.status !== "WAIVED" &&
      row.dueDate.getTime() < today.getTime(),
    lastPaymentAt,
  };
}

/** Aidat raporu: sayfalı liste (Faz 3 eklemeleri). */
export async function listDues(
  params: ListParams<DuesListFilterKeys>,
  year: number,
): Promise<ListResult<DuesReportRow>> {
  const where = buildDuesWhere(params, year);
  const db = getDb();

  const [rows, total] = await Promise.all([
    db.memberDue.findMany({
      where,
      select: DUES_SELECT,
      orderBy: buildOrderBy(params),
      skip: params.skip,
      take: params.take,
    }),
    db.memberDue.count({ where }),
  ]);

  const { paidByKey, lastPaymentByKey } = await loadPaymentSums(rows, year);
  const today = berlinToday();

  return {
    rows: rows.map((row) => {
      const key = `${row.member.id}:${row.purpose}:${row.periodKey}`;
      return toReportRow(row, paidByKey.get(key) ?? 0, lastPaymentByKey.get(key) ?? null, today);
    }),
    total,
    page: params.page,
    pageSize: params.pageSize,
  };
}

/** Excel dışa aktarımı: aynı where + sıralama, sayfalama yok. */
export async function listDuesForExport(
  params: ListParams<DuesListFilterKeys>,
  year: number,
  maxRows: number,
): Promise<DuesReportRow[]> {
  const where = buildDuesWhere(params, year);
  const rows = await getDb().memberDue.findMany({
    where,
    select: DUES_SELECT,
    orderBy: buildOrderBy(params),
    take: maxRows,
  });
  const { paidByKey, lastPaymentByKey } = await loadPaymentSums(rows, year);
  const today = berlinToday();
  return rows.map((row) => {
    const key = `${row.member.id}:${row.purpose}:${row.periodKey}`;
    return toReportRow(row, paidByKey.get(key) ?? 0, lastPaymentByKey.get(key) ?? null, today);
  });
}

function buildOrderBy(
  params: ListParams<DuesListFilterKeys>,
): Prisma.MemberDueOrderByWithRelationInput {
  switch (params.sort) {
    case "membershipNumber":
      return { member: { membershipNumber: params.dir } };
    case "lastName":
      return { member: { lastName: params.dir } };
    default:
      return { [params.sort]: params.dir } as Prisma.MemberDueOrderByWithRelationInput;
  }
}


/** AI v2: bounded keyset pages and DB-side payment aggregation; no unbounded payment list. */
export async function* iterateDuesForDataset(params:ListParams<DuesListFilterKeys>,year:number,options:{signal:AbortSignal;beforeBatch?:()=>Promise<void>;maxCandidates?:number}) {
  const db=getDb(),where=buildDuesWhere(params,year),today=berlinToday();
  let after:string|undefined,candidates=0;
  for(;;){
    options.signal.throwIfAborted();await options.beforeBatch?.();
    const batch=await db.$transaction(async tx=>{
      await tx.$executeRaw`SET LOCAL statement_timeout = '5000ms'`;
      const rows=await tx.memberDue.findMany({where:after?{AND:[where,{id:{gt:after}}]}:where,select:DUES_SELECT,orderBy:{id:"asc"},take:500});
      const ids=rows.map(row=>row.member.id);
      const payments=ids.length?await tx.memberPayment.groupBy({by:["memberId","duePurpose","duePeriodKey"],where:{dueYear:year,voidedAt:null,memberId:{in:ids}},_sum:{amount:true},_max:{paidAt:true}}):[];
      const sums=new Map(payments.map(p=>[`${p.memberId}:${p.duePurpose}:${p.duePeriodKey}`,p]));
      return rows.map(row=>{const p=sums.get(`${row.member.id}:${row.purpose}:${row.periodKey}`);return toReportRow(row,p?decimalToCents(p._sum.amount):0,p?._max.paidAt?.toISOString().slice(0,10)??null,today);});
    },{isolationLevel:"RepeatableRead",maxWait:5000,timeout:12000});
    options.signal.throwIfAborted();await options.beforeBatch?.();
    if(!batch.length)return;
    candidates+=batch.length;if(candidates>(options.maxCandidates??100000))throw new Error("AI_DATASET_ROW_LIMIT");
    for(const row of batch){options.signal.throwIfAborted();yield row;}
    after=batch[batch.length-1].id;
    if(batch.length<500)return;
  }
}
