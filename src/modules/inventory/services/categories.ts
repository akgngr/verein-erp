import "server-only";

import { getDb } from "@/shared/db";

export async function isActiveInventoryCategory(key: string) {
  return Boolean(await getDb().inventoryCategory.findFirst({ where: { key, isActive: true }, select: { key: true } }));
}
