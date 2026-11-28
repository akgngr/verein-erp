import { unstable_rethrow } from "next/navigation";
import { z } from "zod";

import { ForbiddenError, requirePermission } from "@/modules/auth/server";
import { parseSingleFileUpload } from "@/shared/files";
import { inventoryPermissions } from "../../../../permissions";
import { INVENTORY_PHOTO_MAX_BYTES, saveInventoryPhoto, validateInventoryPhoto } from "../../../../services/photos";

const MAX_REQUEST_BYTES = INVENTORY_PHOTO_MAX_BYTES + 64 * 1024;

async function boundedUpload(request: Request) {
  if (!request.body || Number(request.headers.get("content-length")) > MAX_REQUEST_BYTES) return null;
  let size = 0;
  const bounded = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > MAX_REQUEST_BYTES) controller.error(new Error("UPLOAD_TOO_LARGE"));
      else controller.enqueue(chunk);
    },
  }));
  const body = await new Response(bounded).arrayBuffer().catch(() => null);
  return body ? new Request(request.url, { method: "POST", headers: request.headers, body }) : null;
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
  try {
    await requirePermission(inventoryPermissions, "update");
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) return new Response(null, { status: 404 });
    const limited = await boundedUpload(request);
    if (!limited) return new Response(null, { status: 413 });
    const parsed = await parseSingleFileUpload(limited);
    if (!parsed.ok) return new Response(null, { status: parsed.status });
    const validated = validateInventoryPhoto(parsed.file);
    if (!validated.ok) return new Response(null, { status: 400 });
    const result = await saveInventoryPhoto(id, { ...validated.file, buffer: parsed.file.buffer });
    return new Response(null, { status: result === "saved" ? 201 : result === "limit" ? 409 : 404 });
  } catch (error) {
    unstable_rethrow(error);
    return new Response(null, { status: error instanceof ForbiddenError ? 403 : 500 });
  }
}
