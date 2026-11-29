"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ActionError, createAction } from "@/modules/auth/server";
import { getDb } from "@/shared/db";

import { inventoryPermissions } from "../permissions";

export async function saveInventoryCategoryAction(raw: unknown) {
  return createAction({
    permission: { definition: inventoryPermissions, action: "approve" },
    schema: z.object({
      key: z.string().min(1).max(255).optional(),
      nameTr: z.string().trim().min(1).max(100),
      nameDe: z.string().trim().min(1).max(100),
      isActive: z.boolean(),
    }),
    handler: async ({ input, audit }) => {
      const db = getDb();
      const { key, ...data } = input;
      const saved = key
        ? await db.inventoryCategory.updateMany({ where: { key }, data })
        : await db.inventoryCategory.create({ data: { key: `CAT_${randomUUID()}`, ...data } });
      if ("count" in saved && !saved.count) throw new ActionError("inventory.errors.notFound");
      await audit({ action: key ? "UPDATE" : "CREATE", entity: "InventoryCategory", entityId: key ?? ("key" in saved ? saved.key : undefined), after: { isActive: data.isActive } });
      revalidatePath("/inventory", "layout");
    },
  })(raw);
}
