"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { ActionError, createAction } from "@/modules/auth/server";
import { buildUserLabel } from "@/shared/utils";

import { memberPaymentsPermissions } from "../permissions";
import { DEFAULT_REMINDER_DAYS, REMINDER_LEVELS, type ReminderLevel } from "../services/dues-reminder-rules";
import { previewDueReminders, sendDueReminders } from "../services/dues-reminders";

const schema = z.object({
  year: z.coerce.number().int().min(2000).max(3000),
  level: z.coerce.number().int().refine((value): value is ReminderLevel => (REMINDER_LEVELS as readonly number[]).includes(value), "members.validation.reminderLevel"),
  days: z.coerce.number().int().min(0).max(365).default(DEFAULT_REMINDER_DAYS),
  includeSepa: z.boolean().default(false),
});

const ERRORS = {
  unavailable: "members.errors.reminders.unavailable",
  channelNotConfigured: "members.errors.reminders.channelNotConfigured",
  nothingToSend: "members.errors.reminders.nothingToSend",
} as const;

/** #674: önizleme. Yalnız sayılar ve ad/üye numarası döner (e-posta adresi istemciye gitmez). */
export async function previewDueRemindersAction(input: unknown) {
  return createAction({
    permission: { definition: memberPaymentsPermissions, action: "update" },
    schema,
    handler: async ({ input }) => {
      const preview = await previewDueReminders(input);
      return {
        ready: preview.ready.map((row) => ({ dueId: row.dueId, name: row.name, membershipNumber: row.membershipNumber, openCents: row.openCents, hasEmail: Boolean(row.email) })),
        noEmail: preview.noEmail,
        skipped: preview.skipped,
      };
    },
  })(input);
}

/** #674: hatırlatmaları gönderir (Almanca e-posta; denetim kaydı yalnız sayılar). */
export async function sendDueRemindersAction(input: unknown) {
  return createAction({
    permission: { definition: memberPaymentsPermissions, action: "update" },
    schema,
    handler: async ({ input, user, audit }) => {
      const t = await getTranslations({ locale: "de", namespace: `members.reminderMail.level${input.level}` });
      const placeholders = { name: "{name}", membershipNumber: "{membershipNumber}", year: "{year}", open: "{open}", dueDate: "{dueDate}", organization: "{organization}" };
      const result = await sendDueReminders(input, { id: user.id, label: buildUserLabel(user.name, user.email) }, {
        subject: ({ year }) => t("subject", { year }),
        body: t("body", placeholders),
      });
      if (!result.ok) throw new ActionError(ERRORS[result.error]);
      await audit({ action: "CREATE", entity: "MemberDueReminder", entityId: `${input.year}:${input.level}`, after: { year: input.year, level: input.level, sent: result.sent, noEmail: result.noEmail } });
      revalidatePath("/uyeler/aidat");
      return { sent: result.sent, noEmail: result.noEmail };
    },
  })(input);
}
