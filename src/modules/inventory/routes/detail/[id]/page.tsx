import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { z } from "zod";

import { AccessDenied } from "@/shared/components/ui/access-denied";
import { PageHeader } from "@/shared/components/ui/page-header";
import { getDb } from "@/shared/db";
import { InventoryPhotoGallery } from "../../../components/photo-gallery";
import { getInventoryAbilities } from "../../../services/inventory-service";
import { INVENTORY_PHOTO_LIMIT } from "../../../services/photos";

export default async function InventoryDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const abilities = await getInventoryAbilities();
  if (!abilities.canView) return <AccessDenied />;
  const db = getDb();
  const [item, t, locale] = await Promise.all([
    db.inventoryItem.findFirst({
      where: { id, deletedAt: null },
      select: {
        name: true, description: true, category: true, serialNumber: true, location: true, quantity: true,
        photos: { where: { deletedAt: null }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true } },
      },
    }),
    getTranslations("inventory"),
    getLocale(),
  ]);
  if (!item) notFound();
  const category = await db.inventoryCategory.findUnique({ where: { key: item.category } });
  return (
    <div className="space-y-6">
      <Link className="underline" href="/inventory">{t("photos.back")}</Link>
      <PageHeader title={item.name} description={item.description ?? undefined} />
      <dl className="grid grid-cols-2 gap-3">
        <div><dt>{t("fields.category")}</dt><dd>{(locale === "tr" ? category?.nameTr : category?.nameDe) ?? item.category}</dd></div>
        {item.serialNumber && <div><dt>{t("fields.serialNumber")}</dt><dd>{item.serialNumber}</dd></div>}
        {item.location && <div><dt>{t("fields.location")}</dt><dd>{item.location}</dd></div>}
        <div><dt>{t("fields.quantity")}</dt><dd>{item.quantity}</dd></div>
      </dl>
      <InventoryPhotoGallery itemId={id} photoIds={item.photos.map((photo) => photo.id)} limit={INVENTORY_PHOTO_LIMIT} canUpdate={abilities.canUpdate} />
    </div>
  );
}
