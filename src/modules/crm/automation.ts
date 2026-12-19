import "server-only";

import { z } from "zod";

import { defineEvent } from "@/shared/automation/define";
import { ordvexaCampaignAddresses } from "./services/ordvexa-segments";

const STAGE = z.enum(["OPEN", "PROPOSAL", "WON", "LOST"]);

/** Fırsat aşaması değişti (ör. kazanıldı → teşekkür e-postası iş akışı). Kişi bilgisi taşımaz. */
export const crmDealStageChangedEvent = defineEvent({
  key: "crm.deal_stage_changed",
  description: "crm.deal_stage_changed",
  payloadSchema: z.object({ dealId: z.string().min(1).max(64), from: STAGE, to: STAGE }).strict(),
  variables: {
    namespace: "deal",
    fields: ["title", "amount"],
    load: async (payload): Promise<Record<string, string | number | null>> => {
      const { getDb } = await import("@/shared/db");
      const deal = await getDb().crmDeal.findUnique({ where: { id: payload.dealId }, select: { title: true, amountCents: true } });
      return deal ? { title: deal.title, amount: deal.amountCents === null ? null : deal.amountCents / 100 } : {};
    },
  },
});

const ORDVEXA_EVENT = z.enum([
  "SAAS_USER_SIGNUP",
  "SAAS_TRIAL_STARTED",
  "SAAS_SUBSCRIPTION_UPDATED",
  "SAAS_PAYMENT_FAILED",
  "SAAS_SUBSCRIPTION_CANCELED",
]);

/**
 * Ordvexa Life müşterisinin yaşam döngüsü olayı (#38): iş akışları hoş geldin, deneme süresi bitiş
 * (gecikmeli adım) ve ödeme hatırlatma e-postalarını buna bağlar. Kişi verisi yükte değil, gönderim
 * anında muhasebe carisinden okunur.
 */
export const crmOrdvexaLifecycleEvent = defineEvent({
  key: "crm.ordvexa_lifecycle",
  description: "crm.ordvexa_lifecycle",
  payloadSchema: z.object({
    partyId: z.string().min(1).max(64),
    eventType: ORDVEXA_EVENT,
    status: z.enum(["TRIALING", "ACTIVE", "PAST_DUE", "CANCELED", "NONE"]),
    planTier: z.enum(["FREE", "PLUS", "FAMILY", "NONE"]),
    billingInterval: z.enum(["MONTHLY", "YEARLY", "NONE"]),
  }).strict(),
  variables: {
    namespace: "customer",
    fields: ["name", "email", "number", "welcomeEmail", "trialReminderEmail", "paymentReminderEmail"],
    load: async (payload): Promise<Record<string, string | number | null>> => {
      const { getDb } = await import("@/shared/db");
      const { getContactSummaries } = await import("@/modules/accounting/server");
      const party = await getDb().crmParty.findUnique({ where: { id: payload.partyId }, select: { sourceModule: true, sourceId: true, tags: true, stage: true } });
      if (!party || party.sourceModule !== "accounting") return {};
      const contact = (await getContactSummaries([party.sourceId])).get(party.sourceId);
      return contact ? {
        name: contact.name,
        email: contact.email,
        number: contact.number,
        ...ordvexaCampaignAddresses(payload.eventType, party.tags, contact, party.stage),
      } : {};
    },
  },
});
