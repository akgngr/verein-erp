import "server-only";

import { unlink } from "node:fs/promises";
import type { Prisma } from "@prisma/client";

import { getDb } from "@/shared/db";
import { makeStoredName, resolveSafePath, saveFile, validateUpload } from "@/shared/files";

export const INVENTORY_PHOTO_LIMIT = 5;
export const INVENTORY_PHOTO_MAX_BYTES = 5 * 1024 * 1024;

export function validateInventoryPhoto(file: { originalName: string; declaredMime: string; size: number; head: Uint8Array }) {
  const validated = validateUpload({ file, allowedExtensions: ["jpg", "jpeg", "png", "webp"], maxBytes: INVENTORY_PHOTO_MAX_BYTES });
  if (validated.ok && validated.file.extension === "webp" && Buffer.from(file.head.subarray(8, 12)).toString("ascii") !== "WEBP") {
    return { ok: false as const, error: "files.contentMismatch" };
  }
  return validated;
}

export async function lockInventoryItem(tx: Prisma.TransactionClient, itemId: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`inventory:photos:${itemId}`}))::text`;
}

async function deleteStoredPhoto(path: string) {
  try {
    await unlink(resolveSafePath(path));
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") throw error;
  }
}

export async function saveInventoryPhoto(itemId: string, file: {
  extension: string; mimeType: string; size: number; buffer: Uint8Array;
}) {
  const db = getDb();
  const storagePath = `inventory/photos/${makeStoredName(file.extension)}`;
  await saveFile(storagePath, file.buffer);
  try {
    const result = await db.$transaction(async (tx) => {
      await lockInventoryItem(tx, itemId);
      const item = await tx.inventoryItem.findFirst({ where: { id: itemId, deletedAt: null }, select: { id: true } });
      if (!item) return "missing";
      const count = await tx.inventoryPhoto.count({ where: { itemId, deletedAt: null } });
      if (count >= INVENTORY_PHOTO_LIMIT) return "limit";
      await tx.inventoryPhoto.create({ data: { itemId, storagePath, mimeType: file.mimeType, size: file.size } });
      return "saved";
    });
    if (result !== "saved") await deleteStoredPhoto(storagePath);
    return result;
  } catch (error) {
    await deleteStoredPhoto(storagePath);
    throw error;
  }
}

export async function cleanDeletedInventoryPhotos(itemId?: string) {
  const db = getDb();
  const photos = await db.inventoryPhoto.findMany({
    where: { deletedAt: { not: null }, ...(itemId ? { itemId } : {}) },
    take: 100,
    select: { id: true, storagePath: true },
  });
  let removed = 0;
  for (const photo of photos) {
    try {
      await deleteStoredPhoto(photo.storagePath);
      removed += (await db.inventoryPhoto.deleteMany({ where: { id: photo.id, deletedAt: { not: null } } })).count;
    } catch {
      // The row remains for the next cleanup attempt.
    }
  }
  return removed;
}
