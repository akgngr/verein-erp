// Otomatik senkronize edilmiştir (scripts/sync-schemas.ts & syncModuleRoutes).
// Kaynak: src/modules/inventory/api/items/[id]/photos/route.ts
import { gateRouteHandler } from "@/modules/system/server";
import * as route from "@/modules/inventory/api/items/[id]/photos/route";

export const POST = gateRouteHandler("inventory", route.POST);
