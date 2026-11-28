import { unstable_rethrow } from "next/navigation";
import { z } from "zod";

import { ForbiddenError, requirePermission } from "@/modules/auth/server";
import { getDb } from "@/shared/db";
import { buildDownloadResponse, readFile } from "@/shared/files";
import { inventoryPermissions } from "../../../permissions";
import { cleanDeletedInventoryPhotos } from "../../../services/photos";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    await requirePermission(inventoryPermissions, "view");
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) return new Response(null, { status: 404 });
    const photo = await getDb().inventoryPhoto.findFirst({
      where: { id, deletedAt: null, item: { deletedAt: null } },
      select: { storagePath: true, mimeType: true },
    });
    if (!photo) return new Response(null, { status: 404 });
    const buffer = await readFile(photo.storagePath);
    const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(buffer); controller.close(); } });
    return buildDownloadResponse({ stream, originalName: "inventory-photo", mimeType: photo.mimeType, inline: true });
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
