import "server-only";

import type { Prisma } from "@prisma/client";

import { getDb } from "@/shared/db";

import { nextContactNumber } from "./invoice-payments";

type Db = ReturnType<typeof getDb> | Prisma.TransactionClient;

export type ExternalCustomerInput = {
  /** Dış sistem anahtarı, ör. "ordvexa:<householdId>". */
  externalRef: string;
  name: string;
  email: string | null;
};

const MAX_NUMBER_ATTEMPTS = 3;

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

/**
 * Entegrasyonlardan gelen müşteri (Debitor) carisini dış anahtarla idempotent oluşturur veya
 * günceller. Numara, CUSTOMER aralığındaki sonraki numaradır; eşzamanlı oluşturmada unique
 * ihlali olursa yeniden denenir. Silinmiş (anonimleştirilmiş) cari yeniden etkinleştirilir.
 */
export async function upsertExternalCustomer(
  input: ExternalCustomerInput,
  db: Db = getDb(),
): Promise<{ id: string; created: boolean }> {
  const existing = await db.accountingContact.findUnique({ where: { externalRef: input.externalRef }, select: { id: true } });
  if (existing) {
    await db.accountingContact.update({
      where: { id: existing.id },
      data: { name: input.name, ...(input.email ? { email: input.email } : {}), isActive: true },
    });
    return { id: existing.id, created: false };
  }
  for (let attempt = 1; ; attempt += 1) {
    const last = await db.accountingContact.findFirst({ where: { type: "CUSTOMER" }, orderBy: { number: "desc" }, select: { number: true } });
    const number = nextContactNumber("CUSTOMER", last?.number ?? null);
    try {
      const created = await db.accountingContact.create({
        data: { type: "CUSTOMER", number, name: input.name, email: input.email, einvoiceType: "B2C", externalRef: input.externalRef },
        select: { id: true },
      });
      return { id: created.id, created: true };
    } catch (error) {
      if (!isUniqueViolation(error) || attempt >= MAX_NUMBER_ATTEMPTS) throw error;
      const raced = await db.accountingContact.findUnique({ where: { externalRef: input.externalRef }, select: { id: true } });
      if (raced) return { id: raced.id, created: false };
    }
  }
}

/** Dış anahtarlı carinin id'si (yoksa null). */
export async function findExternalCustomerId(externalRef: string, db: Db = getDb()): Promise<string | null> {
  const row = await db.accountingContact.findUnique({ where: { externalRef }, select: { id: true } });
  return row?.id ?? null;
}

/**
 * Dış sistemde silinen müşteriyi anonimleştirir: kişisel alanlar boşaltılır, cari pasifleşir.
 * Faturası olan cari yasal saklama nedeniyle silinmez; numara ve faturalar korunur.
 */
export async function anonymizeExternalCustomer(externalRef: string, db: Db = getDb()): Promise<string | null> {
  const row = await db.accountingContact.findUnique({ where: { externalRef }, select: { id: true, number: true } });
  if (!row) return null;
  await db.accountingContact.update({
    where: { id: row.id },
    data: {
      name: `#${row.number}`,
      contactPerson: null,
      address: null,
      email: null,
      phone: null,
      vatId: null,
      notes: null,
      isActive: false,
      externalRef: null,
    },
  });
  return row.id;
}
