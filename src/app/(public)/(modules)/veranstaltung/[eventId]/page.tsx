// Otomatik senkronize edilmiştir (scripts/sync-schemas.ts & syncModuleRoutes).
// Kaynak: src/modules/events/public/veranstaltung/[eventId]/page.tsx
import { withModuleGate } from "@/modules/system/server";
import Page from "@/modules/events/public/veranstaltung/[eventId]/page";

export * from "@/modules/events/public/veranstaltung/[eventId]/page";
export default withModuleGate("events", Page);
export const dynamic = "force-dynamic";
