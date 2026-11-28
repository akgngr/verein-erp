// Otomatik senkronize edilmiştir (scripts/sync-schemas.ts & syncModuleRoutes).
// Kaynak: src/modules/inventory/routes/detail/[id]/page.tsx
import { withModuleGate } from "@/modules/system/server";
import Page from "@/modules/inventory/routes/detail/[id]/page";

export * from "@/modules/inventory/routes/detail/[id]/page";
export default withModuleGate("inventory", Page);
