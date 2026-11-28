CREATE TABLE "inventory_categories" (
  "key" TEXT NOT NULL,
  "nameTr" TEXT NOT NULL,
  "nameDe" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "inventory_categories_pkey" PRIMARY KEY ("key")
);

INSERT INTO "inventory_categories" ("key", "nameTr", "nameDe") VALUES
  ('ELECTRONICS', 'Elektronik', 'Elektronik'),
  ('FURNITURE', 'Mobilya', 'Möbel'),
  ('KITCHEN', 'Mutfak', 'Küche'),
  ('OFFICE', 'Ofis', 'Büro'),
  ('SPORTS', 'Spor', 'Sport'),
  ('OTHER', 'Diğer', 'Sonstiges');

INSERT INTO "inventory_categories" ("key", "nameTr", "nameDe")
SELECT DISTINCT "category", "category", "category" FROM "inventory_items"
ON CONFLICT ("key") DO NOTHING;

CREATE TABLE "inventory_photos" (
  "id" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "storagePath" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "inventory_photos_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_photos_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "inventory_photos_storagePath_key" ON "inventory_photos"("storagePath");
CREATE INDEX "inventory_photos_itemId_deletedAt_createdAt_idx" ON "inventory_photos"("itemId", "deletedAt", "createdAt");
