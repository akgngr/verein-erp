import assert from "node:assert/strict";
import test from "node:test";

import { getDb } from "@/shared/db";
import { readFile } from "@/shared/files";
import {
  cleanDeletedInventoryPhotos, INVENTORY_PHOTO_LIMIT, INVENTORY_PHOTO_MAX_BYTES, saveInventoryPhoto, validateInventoryPhoto,
} from "@/modules/inventory/services/photos";

const image = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

test("inventory photo validation checks magic bytes, type and size", () => {
  const png = { originalName: "item.png", declaredMime: "image/png", size: image.length, head: image };
  assert.equal(validateInventoryPhoto(png).ok, true);
  assert.equal(validateInventoryPhoto({ ...png, head: Buffer.from("not image data") }).ok, false);
  assert.equal(validateInventoryPhoto({ ...png, originalName: "item.svg", declaredMime: "image/svg+xml" }).ok, false);
  assert.equal(validateInventoryPhoto({ ...png, size: INVENTORY_PHOTO_MAX_BYTES + 1 }).ok, false);
});

test("concurrent uploads respect the gallery limit and deleted files are removed", {
  skip: !process.env.DATABASE_URL || !process.env.AUTH_SECRET,
}, async () => {
  const db = getDb();
  const item = await db.inventoryItem.create({ data: { name: "Photo test" } });
  try {
    const upload = { extension: "png", mimeType: "image/png", size: image.length, buffer: image };
    const outcomes = await Promise.all(Array.from({ length: INVENTORY_PHOTO_LIMIT + 1 }, () => saveInventoryPhoto(item.id, upload)));
    assert.equal(outcomes.filter((result) => result === "saved").length, INVENTORY_PHOTO_LIMIT);
    assert.equal(outcomes.filter((result) => result === "limit").length, 1);
    const rows = await db.inventoryPhoto.findMany({ where: { itemId: item.id } });
    assert.deepEqual(await readFile(rows[0].storagePath), image);
    await db.inventoryPhoto.updateMany({ where: { itemId: item.id }, data: { deletedAt: new Date() } });
    assert.equal(await cleanDeletedInventoryPhotos(item.id), INVENTORY_PHOTO_LIMIT);
    assert.equal(await db.inventoryPhoto.count({ where: { itemId: item.id } }), 0);
    await assert.rejects(() => readFile(rows[0].storagePath), { code: "ENOENT" });
  } finally {
    await db.inventoryPhoto.updateMany({ where: { itemId: item.id }, data: { deletedAt: new Date() } });
    await cleanDeletedInventoryPhotos(item.id);
    await db.inventoryItem.delete({ where: { id: item.id } });
    await db.$disconnect();
  }
});
