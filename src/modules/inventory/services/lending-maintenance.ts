import "server-only";

import type { Prisma } from "@prisma/client";

import { getDb } from "@/shared/db";

import { pickEarliestInspectionDate } from "../helpers/maintenance";
import { ANONYMISED_BORROWER } from "../lifecycle";
import { lockInventoryItem } from "./photos";

export async function closeInventoryLoan(id: string, returnedAt: Date) {
  return getDb().$transaction(async (tx) => {
    const open = await tx.inventoryLoan.findFirst({ where: { id, returnedAt: null }, select: { itemId: true } });
    if (!open) return null;
    await lockInventoryItem(tx, open.itemId);
    const [loan] = await tx.$queryRaw<{ id: string; itemId: string }[]>`
      UPDATE inventory_loans
      SET "returnedAt" = ${returnedAt.toISOString().slice(0, 10)}::date,
          "borrowerName" = CASE WHEN "anonymiseOnReturn" THEN ${ANONYMISED_BORROWER} ELSE "borrowerName" END,
          "anonymiseOnReturn" = false
      WHERE id = ${id} AND "returnedAt" IS NULL
      RETURNING id, "itemId"
    `;
    if (!loan) return null;
    const remainingOpen = await tx.inventoryLoan.count({ where: { itemId: loan.itemId, returnedAt: null } });
    if (!remainingOpen) {
      await tx.inventoryItem.updateMany({
        where: { id: loan.itemId, status: "IN_USE", deletedAt: null },
        data: { status: "IDLE" },
      });
    }
    return loan;
  });
}

export async function createInventoryMaintenance(input: Prisma.InventoryMaintenanceUncheckedCreateInput) {
  return getDb().$transaction(async (tx) => {
    await lockInventoryItem(tx, input.itemId);
    const item = await tx.inventoryItem.findFirst({ where: { id: input.itemId, deletedAt: null }, select: { id: true } });
    if (!item) return null;
    const created = await tx.inventoryMaintenance.create({ data: input, select: { id: true } });
    const records = await tx.inventoryMaintenance.findMany({
      where: { itemId: input.itemId },
      select: { kind: true, performedAt: true, createdAt: true, nextDueAt: true },
    });
    await tx.inventoryItem.update({
      where: { id: input.itemId },
      data: { nextInspectionAt: pickEarliestInspectionDate(records) },
    });
    return created;
  });
}
