import type { Prisma } from "@prisma/client";

export const FIRST_RUN_COMPLETED_KEY = "setup.firstRunCompletedAt";

export async function lockFirstRun(tx: Prisma.TransactionClient) {
  // The browser installer and CLI seed must serialize across processes.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(198824512, 1)`;
}
