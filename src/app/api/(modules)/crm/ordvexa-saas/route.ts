// Otomatik senkronize edilmiştir (scripts/sync-schemas.ts & syncModuleRoutes).
// Kaynak: src/modules/crm/api/ordvexa-saas/route.ts
import { gateRouteHandler } from "@/modules/system/server";
import * as route from "@/modules/crm/api/ordvexa-saas/route";

export const POST = gateRouteHandler("crm", route.POST);
export const runtime = "nodejs";
