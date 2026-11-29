import { z } from "zod";

import { defineTask } from "@/shared/automation/define";

export const maintainPublicRegistration = defineTask({
  key: "events.public_registration_maintenance",
  version: 1,
  description: "events.public_registration_maintenance",
  inputSchema: z.object({}).strict(),
  timeoutSeconds: 120,
  schedule: { input: () => ({}), minIntervalMinutes: 5, automaticIntervalMinutes: 5 },
  handler: async () => {
    const { confirmPaidEventRegistrations, purgeExpiredPublicRegistrations } = await import("./services/public-registration");
    const { retryPublicRegistrationMail } = await import("./services/public-registration-mail");
    return { removed: await purgeExpiredPublicRegistrations(), confirmed: await confirmPaidEventRegistrations(), sent: await retryPublicRegistrationMail() };
  },
});
