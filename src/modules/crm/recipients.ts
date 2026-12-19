import "server-only";

import { getDb } from "@/shared/db";
import { defineRecipients } from "@/shared/mailings/define";

import { crmPermissions } from "./permissions";
import { ORDVEXA_SEGMENT_TAGS, ORDVEXA_TAG } from "./services/ordvexa-segments";

/** Segment seçenekleri (#38); etiketleri mesajlarda: crm.recipients.ordvexaCustomers.filters.segment.options.<değer>. */
export const ORDVEXA_SEGMENTS = ["trialing", "active", "pastDue", "canceled", "monthly", "yearly", "free", "plus", "family"] as const;
type Segment = (typeof ORDVEXA_SEGMENTS)[number];

/** CRM'de bu etiketi taşıyan müşteri toplu e-postalarda itiraz etmiş sayılır (UWG § 7, DSGVO Art. 21). */
export const ORDVEXA_MAIL_OPT_OUT_TAG = "ordvexa-mail-optout";

const PLAN_LABEL: Record<string, string> = {
  [ORDVEXA_SEGMENT_TAGS.free]: "Free",
  [ORDVEXA_SEGMENT_TAGS.plus]: "Plus",
  [ORDVEXA_SEGMENT_TAGS.family]: "Family",
};

/**
 * Ordvexa Life müşterileri: CRM etiketlerinden segment, ad/e-posta muhasebe carisinden (kopyalanmaz).
 * Birden çok segment seçilirse herhangi birine uyanlar (VEYA); segment seçilmezse tüm Ordvexa müşterileri.
 */
export const recipients = defineRecipients("crm", [
  {
    key: "ordvexaCustomers",
    permission: { definition: crmPermissions, action: "view" },
    placeholders: ["name", "customerNumber", "plan"],
    filters: [{ key: "segment", options: [...ORDVEXA_SEGMENTS] }],
    sampleVars: { name: "Familie Muster", customerNumber: "10042", plan: "Family" },
    resolve: async (filter) => {
      const segments = (filter.segment ?? []).filter((value): value is Segment => (ORDVEXA_SEGMENTS as readonly string[]).includes(value));
      const tags = segments.map((segment) => ORDVEXA_SEGMENT_TAGS[segment]);
      const parties = await getDb().crmParty.findMany({
        where: { sourceModule: "accounting", tags: tags.length ? { hasSome: tags } : { has: ORDVEXA_TAG } },
        select: { sourceId: true, tags: true },
        take: 20_000,
      });
      const ordvexaParties = parties.filter((party) => party.tags.includes(ORDVEXA_TAG));
      // Lazy: the mailing worker must load recipient sources without the accounting barrel (Next navigation).
      const { getContactSummaries } = await import("@/modules/accounting/server");
      const contacts = await getContactSummaries(ordvexaParties.map((party) => party.sourceId));
      return ordvexaParties.flatMap((party) => {
        const contact = contacts.get(party.sourceId);
        if (!contact || !contact.isActive) return [];
        const plan = party.tags.map((tag) => PLAN_LABEL[tag]).find(Boolean) ?? "";
        return [{
          id: contact.id,
          email: contact.email,
          name: contact.name,
          optOut: party.tags.includes(ORDVEXA_MAIL_OPT_OUT_TAG),
          vars: { name: contact.name, customerNumber: String(contact.number), plan },
        }];
      });
    },
  },
]);
