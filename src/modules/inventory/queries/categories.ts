import "server-only";

import { requirePermission } from "@/modules/auth/server";
import { getDb } from "@/shared/db";

import { inventoryPermissions } from "../permissions";

export async function listInventoryCategories() {
  await requirePermission(inventoryPermissions, "view");
  return getDb().inventoryCategory.findMany({ orderBy: [{ isActive: "desc" }, { key: "asc" }] });
}

export async function isActiveInventoryCategory(key: string) {
  return Boolean(await getDb().inventoryCategory.findFirst({ where: { key, isActive: true }, select: { key: true } }));
}
