import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import sharp from "sharp";

import { ForbiddenError, requirePermission } from "@/modules/auth/server";
import { getDb } from "@/shared/db";
import { readFile } from "@/shared/files";
import { inventoryPermissions } from "../../../permissions";
import { cleanDeletedInventoryPhotos } from "../../../services/photos";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requirePermission(inventoryPermissions, "view");
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) return new Response(null, { status: 404 });
    const photo = await getDb().inventoryPhoto.findFirst({
      where: { id, deletedAt: null, item: { deletedAt: null } },
      select: { storagePath: true, mimeType: true },
    });
    if (!photo) return new Response(null, { status: 404 });
    if (!["image/jpeg", "image/png", "image/webp"].includes(photo.mimeType)) return new Response(null, { status: 404 });
    const source = await readFile(photo.storagePath);
    const thumbnail = new URL(request.url).searchParams.get("size") === "thumb";
    const image = thumbnail
      ? await sharp(source, { limitInputPixels: 36_000_000 })
          .autoOrient().resize(96, 96, { fit: "cover", withoutEnlargement: true }).webp().toBuffer()
      : source;
    return new Response(new Uint8Array(image), {
      headers: {
        "Content-Type": thumbnail ? "image/webp" : photo.mimeType,
        "Content-Disposition": "inline",
        "Content-Security-Policy": "sandbox",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    unstable_rethrow(error);
    return new Response(null, { status: error instanceof ForbiddenError ? 403 : 404 });
  }
}

export async function DELETE(request: Request, { params }: Context) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
  try {
    await requirePermission(inventoryPermissions, "update");
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) return new Response(null, { status: 404 });
    const photo = await getDb().inventoryPhoto.findFirst({
      where: { id, deletedAt: null, item: { deletedAt: null } }, select: { itemId: true },
    });
    if (!photo) return new Response(null, { status: 404 });
    await getDb().inventoryPhoto.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date() } });
    await cleanDeletedInventoryPhotos(photo.itemId);
    return new Response(null, { status: 204 });
  } catch (error) {
    unstable_rethrow(error);
    return new Response(null, { status: error instanceof ForbiddenError ? 403 : 500 });
  }
}
