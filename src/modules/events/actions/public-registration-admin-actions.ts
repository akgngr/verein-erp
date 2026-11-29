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
    schema: z.object({ id: z.uuid(), refundHoursBeforeStart: z.number().int().min(0).max(720).nullable().optional(), enabled: z.boolean(), questionTr: z.string().trim().max(150), questionDe: z.string().trim().max(150) }),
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
            ticketRefundHoursBeforeStart: input.refundHoursBeforeStart,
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

export async function createEventTicketTypeAction(raw: unknown) {
  return createAction({
    permission: { definition: eventsPermissions, action: "update" },
    schema: z.object({
      eventId: z.uuid(),
      name: z.string().trim().min(1).max(120),
      netPriceCents: z.number().int().min(1).max(99_999_999),
      taxRate: z.union([z.literal(0), z.literal(7), z.literal(19)]),
      capacity: z.number().int().min(1).max(50_000).nullable(),
      incomeCategoryId: z.string().min(1),
    }),
    handler: async ({ input, user, audit }) => {
      const { can } = await import("@/shared/permissions/define");
      const { accountingPermissions, listActiveCategoryOptions } = await import("@/modules/accounting/server");
      if (!can(user.role, accountingPermissions, "create")) throw new ActionError("common.errors.forbidden");
      const categories = await listActiveCategoryOptions("INCOME");
      if (!categories.some((item) => item.id === input.incomeCategoryId)) {
        throw new ActionError("events.publicRegistration.invalidTicket");
      }
      const created = await getDb().$transaction(async (tx) => {
        await lockEvent(tx, input.eventId);
        const event = await tx.event.findFirst({ where: { id: input.eventId, deletedAt: null }, select: { id: true } });
        if (!event) throw new ActionError("events.errors.notFound");
        return tx.eventTicketType.create({ data: input, select: { id: true } });
      });
      await audit({ action: "CREATE", entity: "EventTicketType", entityId: created.id, after: { eventId: input.eventId } });
      revalidatePath("/events");
      return created;
    },
  })(raw);
}
