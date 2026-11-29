"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ActionError, createAction } from "@/modules/auth/server";
import { listMemberOptions } from "@/modules/members/server";
import { getDb } from "@/shared/db";
import type { ActionResult } from "@/shared/types/action";

import { INVENTORY_BASE_PATH } from "../constants";
import { inventoryPermissions } from "../permissions";
import { closeInventoryLoan, createInventoryMaintenance } from "../services/lending-maintenance";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "inventory.validation.dateInvalid");
const toDate = (v: string) => new Date(`${v}T00:00:00Z`);

const lendSchema = z.object({
  itemId: z.string().min(1).max(64),
  borrowerMemberId: z.string().min(1).max(64).nullable().optional(),
  borrowerName: z.string().trim().min(2).max(160),
  lentAt: isoDate,
  dueAt: isoDate.nullable(),
  note: z.string().trim().max(500).nullable(),
});

const returnSchema = z.object({
  loanId: z.string().min(1).max(64),
  returnedAt: isoDate,
});

const maintenanceSchema = z.object({
  itemId: z.string().min(1).max(64),
  kind: z.enum(["DGUV_V3", "TUV", "SERVICE", "OTHER"]),
  performedAt: isoDate,
  nextDueAt: isoDate.nullable(),
  inspector: z.string().trim().max(160).nullable(),
  passed: z.boolean(),
  note: z.string().trim().max(500).nullable(),
});

export async function lendInventoryItemAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return createAction({
    permission: { definition: inventoryPermissions, action: "update" },
    schema: lendSchema,
    handler: async ({ input, user, audit }) => {
      const db = getDb();
      const item = await db.inventoryItem.findFirst({
        where: { id: input.itemId, deletedAt: null },
        select: { id: true, status: true },
      });
      if (!item) throw new ActionError("inventory.errors.notFound");

      let borrowerMemberId: string | null = null;
      let borrowerName = input.borrowerName;
      if (input.borrowerMemberId) {
        const members = await listMemberOptions();
        const match = members.find((m) => m.id === input.borrowerMemberId);
        if (match) {
          borrowerMemberId = match.id;
          borrowerName = match.label;
        }
      }

      const created = await db.inventoryLoan.create({
        data: {
          itemId: input.itemId,
          borrowerMemberId,
          borrowerName,
          lentAt: toDate(input.lentAt),
          dueAt: input.dueAt ? toDate(input.dueAt) : null,
          note: input.note || null,
          createdById: user.id,
        },
        select: { id: true },
      });

      if (item.status === "IDLE") {
        await db.inventoryItem.update({
          where: { id: input.itemId },
          data: { status: "IN_USE" },
        });
      }

      await audit({
        action: "CREATE",
        entity: "InventoryLoan",
        entityId: created.id,
        after: { itemId: input.itemId, borrowerMemberId, lentAt: input.lentAt },
      });
      revalidatePath(INVENTORY_BASE_PATH);
      revalidatePath(`${INVENTORY_BASE_PATH}/bakim-ve-zimmet`);
      return created;
    },
  })(input);
}

export async function returnInventoryItemAction(input: unknown): Promise<ActionResult<null>> {
  return createAction({
    permission: { definition: inventoryPermissions, action: "update" },
    schema: returnSchema,
    handler: async ({ input, audit }) => {
      const loan = await closeInventoryLoan(input.loanId, toDate(input.returnedAt));
      if (!loan) throw new ActionError("inventory.errors.notFound");

      await audit({
        action: "UPDATE",
        entity: "InventoryLoan",
        entityId: loan.id,
        after: { returnedAt: input.returnedAt },
      });
      revalidatePath(INVENTORY_BASE_PATH);
      revalidatePath(`${INVENTORY_BASE_PATH}/bakim-ve-zimmet`);
      return null;
    },
  })(input);
}

export async function recordMaintenanceAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return createAction({
    permission: { definition: inventoryPermissions, action: "update" },
    schema: maintenanceSchema,
    handler: async ({ input, user, audit }) => {
      const created = await createInventoryMaintenance({
        itemId: input.itemId,
        kind: input.kind,
        performedAt: toDate(input.performedAt),
        nextDueAt: input.nextDueAt ? toDate(input.nextDueAt) : null,
        inspector: input.inspector || null,
        passed: input.passed,
        note: input.note || null,
        createdById: user.id,
      });
      if (!created) throw new ActionError("inventory.errors.notFound");

      await audit({
        action: "CREATE",
        entity: "InventoryMaintenance",
        entityId: created.id,
        after: { itemId: input.itemId, kind: input.kind, passed: input.passed },
      });
      revalidatePath(INVENTORY_BASE_PATH);
      revalidatePath(`${INVENTORY_BASE_PATH}/bakim-ve-zimmet`);
      return created;
    },
  })(input);
}
