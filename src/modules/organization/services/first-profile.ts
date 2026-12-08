import "server-only";

import type { Prisma } from "@prisma/client";

export async function hasOrganizationProfile(db: Prisma.TransactionClient) {
  return Boolean(await db.organizationProfile.findFirst({ select: { id: true } }));
}

type FirstProfileData = Pick<Prisma.OrganizationProfileUncheckedCreateInput,
  "name" | "street" | "postalCode" | "city" | "country" | "email" | "phone" |
  "registerCourt" | "registerNumber" | "taxNumber" | "taxOffice"
>;

export async function createFirstOrganizationProfile(
  tx: Prisma.TransactionClient,
  profile: FirstProfileData,
  admin: { id: string; name: string },
) {
  await tx.organizationProfile.create({
    data: { ...profile, id: "singleton", updatedById: admin.id, updatedByLabel: admin.name },
  });
}
