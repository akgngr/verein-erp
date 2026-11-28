import "server-only";

import { requirePermission } from "@/modules/auth/server";
import { getDb } from "@/shared/db";

import { inventoryPermissions } from "../permissions";

export async function listInventoryCategories() {
  await requirePermission(inventoryPermissions, "view");
  return getDb().inventoryCategory.findMany({ orderBy: [{ isActive: "desc" }, { key: "asc" }] });
}

