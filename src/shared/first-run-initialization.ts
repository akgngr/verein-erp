import type { Prisma } from "@prisma/client";

export const FIRST_RUN_COMPLETED_KEY = "setup.firstRunCompletedAt";

export async function lockFirstRun(tx: Prisma.TransactionClient) {
  // The browser installer and CLI seed must serialize across processes.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(198824512, 1)`;
}

const documentCategories = ["Resmi Yazı", "Dilekçe", "Fatura/Belge", "Sözleşme", "Davet/Duyuru", "Bildirim", "Diğer"];

const membershipTypes = [
  { type: "ASIL", annualDue: null },
  { type: "ONURSAL", annualDue: "0" },
  { type: "FAHRI", annualDue: "0" },
  { type: "DESTEKCI", annualDue: null },
] as const;

export async function seedInitialDefaults(tx: Prisma.TransactionClient) {
  await tx.documentCategory.createMany({
    data: documentCategories.map((name) => ({ name })),
    skipDuplicates: true,
  });
  await tx.membershipTypeConfig.createMany({
    data: membershipTypes.map((config) => ({ ...config, isActive: true })),
    skipDuplicates: true,
  });
}
