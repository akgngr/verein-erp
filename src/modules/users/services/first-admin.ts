import "server-only";

import type { Prisma } from "@prisma/client";

export async function hasAnyUser(db: Prisma.TransactionClient) {
  return Boolean(await db.user.findFirst({ select: { id: true } }));
}

export async function createFirstAdmin(
  tx: Prisma.TransactionClient,
  input: { name: string; email: string; passwordHash: string; locale: "tr" | "de" },
) {
  return tx.user.create({
    data: { ...input, role: "ADMIN", mustChangePassword: false },
    select: { id: true, name: true },
  });
}
