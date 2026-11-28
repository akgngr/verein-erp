import assert from "node:assert/strict";
import test from "node:test";

import { getDb } from "@/shared/db";
import { isActiveInventoryCategory } from "@/modules/inventory/services/categories";
import { INVENTORY_CATEGORIES } from "@/modules/inventory/constants";
import { parseInventoryFilters } from "@/modules/inventory/helpers/inventory-helpers";

test("filters accept database category keys alongside the legacy built-in keys", () => {
  assert.equal(parseInventoryFilters({ "filter.category": "ELECTRONICS" }).category, "ELECTRONICS");
  assert.equal(parseInventoryFilters({ "filter.category": "CAT_new" }, ["CAT_new"]).category, "CAT_new");
  assert.equal(parseInventoryFilters({ "filter.category": "CAT_unknown" }, ["CAT_new"]).category, null);
});

test("built-in categories are preserved with bilingual labels after migration", {
  skip: !process.env.DATABASE_URL || !process.env.AUTH_SECRET,
}, async () => {
  const db = getDb();
  try {
    const categories = await db.inventoryCategory.findMany({ where: { key: { in: [...INVENTORY_CATEGORIES] } } });
    assert.deepEqual(categories.map(({ key }) => key).sort(), [...INVENTORY_CATEGORIES].sort());
    assert.ok(categories.every(({ nameTr, nameDe }) => nameTr && nameDe));
    assert.equal(await isActiveInventoryCategory("ELECTRONICS"), true);
    assert.equal(await isActiveInventoryCategory("WEAPONS"), false);
  } finally {
    await db.$disconnect();
  }
});
