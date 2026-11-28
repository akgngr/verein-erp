"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ActionError, createAction } from "@/modules/auth/server";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";

import { eventsPermissions } from "../permissions";
import { lockEvent } from "../services/attendee-registration";
import { checkInPublicRegistration, fillPublicRegistrationSeats } from "../services/public-registration";
import { canSendPublicRegistrationMail } from "../services/public-registration-mail";
import { readEventRegistrationToken } from "../services/public-registration-token";

export async function savePublicRegistrationSettings(raw: unknown) {
  return createAction({
    permission: { definition: eventsPermissions, action: "update" },
    schema: z.object({ id: z.uuid(), enabled: z.boolean(), questionTr: z.string().trim().max(150), questionDe: z.string().trim().max(150) }),
    handler: async ({ input, audit }) => {
      if (input.enabled && !(await canSendPublicRegistrationMail())) throw new ActionError("events.publicRegistration.unavailable");
      await getDb().$transaction(async (tx) => {
        await lockEvent(tx, input.id);
        const event = await tx.event.findFirst({ where: { id: input.id, deletedAt: null } });
        if (!event) throw new ActionError("events.errors.notFound");
        const updated = await tx.event.update({
          where: { id: input.id },
          data: {
            publicRegistrationEnabled: input.enabled,
            publicRegistrationQuestionTr: input.questionTr || null,
            publicRegistrationQuestionDe: input.questionDe || null,
          },
        });
        await fillPublicRegistrationSeats(tx, updated);
      });
      await audit({ action: "UPDATE", entity: "Event", entityId: input.id, after: { publicRegistrationEnabled: input.enabled } });
      revalidatePath("/events");
    },
  })(raw);
}

export async function checkInPublicRegistrationAction(raw: unknown) {
  return createAction({
    permission: { definition: eventsPermissions, action: "update" },
    schema: z.object({ eventId: z.uuid(), code: z.string().trim().max(150) }),
    handler: async ({ input, audit }) => {
      const id = readEventRegistrationToken(getEnv().AUTH_SECRET, input.code, "check-in");
      if (!id) throw new ActionError("events.publicRegistration.invalidCode");
      const status = await checkInPublicRegistration(input.eventId, id);
      if (status === "invalid") throw new ActionError("events.publicRegistration.invalidCode");
      if (status === "checkedIn") {
        await audit({ action: "CHECK_IN", entity: "Event", entityId: input.eventId, after: { count: 1 } });
        revalidatePath("/events");
      }
      return { status };
    },
  })(raw);
}
