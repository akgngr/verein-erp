"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ActionError, createAction } from "@/modules/auth/server";
import { isMailConfigured } from "@/modules/mail/server";
import { getModuleAvailability } from "@/modules/system/automation";

import { donationsPermissions } from "../permissions";
import { previewAnnualReceiptMail, sendAnnualReceiptMail } from "../services/bulk-receipt-mail";

const year = z.number().int().min(2000).max(2200);
const permission = { definition: donationsPermissions, action: "approve" } as const;

export async function previewAnnualReceiptMailAction(raw: unknown) {
  return createAction({
    permission,
    schema: z.object({ year }),
    handler: ({ input }) => previewAnnualReceiptMail(input.year),
  })(raw);
}

export async function sendAnnualReceiptMailAction(raw: unknown) {
  return createAction({
    permission,
    schema: z.object({ year, resend: z.boolean() }),
    handler: async ({ input, audit }) => {
      if ((await getModuleAvailability("mail")) !== "available" || !(await isMailConfigured())) {
        throw new ActionError("donations.bulkReceiptMail.unconfigured");
      }
      const t = await getTranslations("donations.bulkReceiptMail");
      const counts = await sendAnnualReceiptMail(input.year, input.resend, {
        subject: t("mailSubject", { year: input.year }),
        text: t("mailBody", { year: input.year }),
      });
      await audit({ action: "EMAIL", entity: "ZuwendungConfirmation", after: counts });
      revalidatePath("/bagislar/bildirimler");
      return counts;
    },
  })(raw);
}
