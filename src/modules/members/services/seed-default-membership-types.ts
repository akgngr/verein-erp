import type { Prisma } from "@prisma/client";

// Null dues preserve the distinction between an unset annual fee and an exempt membership.
const membershipTypes = [
  { type: "ASIL", annualDue: null },
  { type: "ONURSAL", annualDue: "0" },
  { type: "FAHRI", annualDue: "0" },
  { type: "DESTEKCI", annualDue: null },
] as const;

export async function createDefaultMembershipTypes(tx: Prisma.TransactionClient) {
  await tx.membershipTypeConfig.createMany({
    data: membershipTypes.map((config) => ({ ...config, isActive: true })),
    skipDuplicates: true,
  });
}
