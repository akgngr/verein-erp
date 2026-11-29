// Otomatik senkronize edilmiştir (scripts/sync-schemas.ts & syncModuleRoutes).
// Kaynak: src/modules/inventory/api/photos/[id]/route.ts
import { gateRouteHandler } from "@/modules/system/server";
import * as route from "@/modules/inventory/api/photos/[id]/route";

export const GET = gateRouteHandler("inventory", route.GET);
export const DELETE = gateRouteHandler("inventory", route.DELETE);
