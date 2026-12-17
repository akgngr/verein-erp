import "server-only";

import type { Prisma } from "@prisma/client";

import type { anonymizeExternalCustomer, upsertExternalCustomer } from "@/modules/accounting/server";
import { emitAutomationEvent } from "@/shared/automation/emit";
import { getDb } from "@/shared/db";

import { crmOrdvexaLifecycleEvent } from "../automation";
import {
  mergeOrdvexaTags,
  ORDVEXA_SOURCE,
  type OrdvexaLifecycleEvent,
  type OrdvexaLifecycleEventType,
  stageFor,
} from "./ordvexa-segments";

export * from "./ordvexa-segments";

/**
 * Ordvexa Life → CRM senkronu (#37): her hane bir muhasebe müşteri carisi ("ordvexa:<householdId>")
 * ve onun CRM ilişki kaydıdır. Aşama/etiketler abonelik durumundan türetilir; olaylar teslim
 * kimliğiyle (`CrmInboundEvent`) tam bir kez işlenir.
 */
/** Ödeme hatasından sonra takip için süre. */
export const PAYMENT_FOLLOW_UP_DAYS = 2;

const ACTOR = { id: "crm:ordvexa-life", label: "Ordvexa Life" }; // i18n-ignore: system actor stored on CRM records

// Zaman akışına yazılan kayıt metinleri (entegrasyon kaydı; arayüz metni değil).
const ACTIVITY_SUMMARY: Record<Exclude<OrdvexaLifecycleEventType, "SAAS_HOUSEHOLD_ERASED">, string> = {
  SAAS_USER_SIGNUP: "Ordvexa Life: Registrierung", // i18n-ignore: stored timeline text
  SAAS_TRIAL_STARTED: "Ordvexa Life: Testphase gestartet", // i18n-ignore: stored timeline text
  SAAS_SUBSCRIPTION_UPDATED: "Ordvexa Life: Abonnement aktualisiert", // i18n-ignore: stored timeline text
  SAAS_PAYMENT_FAILED: "Ordvexa Life: Zahlung fehlgeschlagen", // i18n-ignore: stored timeline text
  SAAS_SUBSCRIPTION_CANCELED: "Ordvexa Life: Abonnement gekündigt", // i18n-ignore: stored timeline text
};
const PAYMENT_FOLLOW_UP_NOTE = "Ordvexa Life: Zahlung fehlgeschlagen – Zahlungsdaten mit dem Kunden klären"; // i18n-ignore: stored follow-up note

export const ordvexaExternalRef = (householdId: string) => `${ORDVEXA_SOURCE}:${householdId}`;

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

export type OrdvexaSyncResult = { duplicate: boolean; partyId: string | null };

async function claimEvent(tx: Prisma.TransactionClient, event: OrdvexaLifecycleEvent): Promise<string | null> {
  try {
    const row = await tx.crmInboundEvent.create({
      data: { source: ORDVEXA_SOURCE, eventId: event.eventId, eventType: event.eventType },
      select: { id: true },
    });
    return row.id;
  } catch (error) {
    if (isUniqueViolation(error)) return null;
    throw error;
  }
}

/**
 * Tek bir imzalı Ordvexa yaşam döngüsü olayını işler. Aynı teslim kimliği ikinci kez gelirse hiçbir
 * şey yazılmaz (`duplicate: true`). Hepsi tek işlemde: yarıda kalan bir teslim yeniden denenebilir.
 */
/** Muhasebe cari işlemleri; varsayılan olarak modülün sunucu arayüzünden yüklenir. */
export type OrdvexaAccountingContacts = {
  upsertExternalCustomer: typeof upsertExternalCustomer;
  anonymizeExternalCustomer: typeof anonymizeExternalCustomer;
};

export async function applyOrdvexaLifecycleEvent(
  event: OrdvexaLifecycleEvent,
  accounting?: OrdvexaAccountingContacts,
): Promise<OrdvexaSyncResult> {
  const { upsertExternalCustomer, anonymizeExternalCustomer } = accounting ?? (await import("@/modules/accounting/server"));
  const db = getDb();
  const preclaimed = await db.crmInboundEvent.findUnique({
    where: { source_eventId: { source: ORDVEXA_SOURCE, eventId: event.eventId } },
    select: { partyId: true },
  });
  if (preclaimed) return { duplicate: true, partyId: preclaimed.partyId };

  try {
    return await db.$transaction(async (tx) => {
      const claimId = await claimEvent(tx, event);
      if (!claimId) return { duplicate: true, partyId: null };
      const externalRef = ordvexaExternalRef(event.householdId);

      if (event.eventType === "SAAS_HOUSEHOLD_ERASED") {
        // Silme hakkı: CRM ilişki kaydı (zaman akışı ve takipler dahil) silinir, cari anonimleşir.
        const contactId = await anonymizeExternalCustomer(externalRef, tx);
        if (contactId) {
          const parties = await tx.crmParty.findMany({ where: { sourceModule: "accounting", sourceId: contactId }, select: { id: true } });
          const partyIds = parties.map((party) => party.id);
          await tx.crmInboundEvent.updateMany({ where: { partyId: { in: partyIds } }, data: { partyId: null } });
          await tx.crmParty.deleteMany({ where: { id: { in: partyIds } } });
        }
        return { duplicate: false, partyId: null };
      }

      const contact = await upsertExternalCustomer(
        { externalRef, name: event.householdName?.trim() || `Ordvexa ${event.householdId.slice(0, 12)}`, email: event.userEmail },
        tx,
      );
      const current = await tx.crmParty.findUnique({
        where: { sourceModule_sourceId: { sourceModule: "accounting", sourceId: contact.id } },
        select: { id: true, tags: true, stage: true },
      });
      const stage = stageFor(event);
      const tags = mergeOrdvexaTags(current?.tags ?? [], event);
      const party = current
        ? await tx.crmParty.update({ where: { id: current.id }, data: { tags, ...(stage ? { stage } : {}) }, select: { id: true } })
        : await tx.crmParty.create({
            data: { sourceModule: "accounting", sourceId: contact.id, stage: stage ?? "LEAD", tags, createdById: ACTOR.id },
            select: { id: true },
          });

      await tx.crmActivity.create({
        data: {
          partyId: party.id,
          kind: "OTHER",
          summary: ACTIVITY_SUMMARY[event.eventType],
          occurredAt: event.occurredAt,
          createdById: ACTOR.id,
          createdByLabel: ACTOR.label,
        },
      });
      if (event.eventType === "SAAS_PAYMENT_FAILED") {
        await tx.crmFollowUp.create({
          data: {
            partyId: party.id,
            dueAt: new Date(event.occurredAt.getTime() + PAYMENT_FOLLOW_UP_DAYS * 86_400_000),
            note: PAYMENT_FOLLOW_UP_NOTE,
          },
        });
      }
      await tx.crmInboundEvent.update({ where: { id: claimId }, data: { partyId: party.id } });
      await emitAutomationEvent(
        crmOrdvexaLifecycleEvent,
        {
          partyId: party.id,
          eventType: event.eventType,
          status: event.status ?? "NONE",
          planTier: event.planTier ?? "NONE",
          billingInterval: event.billingInterval ?? "NONE",
        },
        tx,
      );
      return { duplicate: false, partyId: party.id };
    });
  } catch (error) {
    // İki eşzamanlı teslim: kaybeden taraf kazananın kaydını görür.
    if (isUniqueViolation(error)) return { duplicate: true, partyId: null };
    throw error;
  }
}
