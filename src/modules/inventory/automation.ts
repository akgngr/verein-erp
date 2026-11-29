import { z } from "zod";
import { defineTask } from "@/shared/automation/define";

export const cleanInventoryPhotos = defineTask({
  key: "inventory.cleanup_photos",
  version: 1,
  description: "inventory.cleanup_photos",
  inputSchema: z.object({}).strict(),
  schedule: { input: () => ({}), minIntervalMinutes: 60, automaticIntervalMinutes: 60 },
  handler: async () => {
    const { cleanDeletedInventoryPhotos } = await import("./services/photos");
    return { removed: await cleanDeletedInventoryPhotos() };
  },
});
