import type { CrmStage } from "@prisma/client";

/**
 * Ordvexa Life → CRM sözleşmesinin saf parçaları (#37/#38): olay türleri, segment etiketleri ve
 * aşama eşlemesi. Sunucuya bağımlı değildir; webhook, alıcı kaynağı ve testler birlikte kullanır.
 */
export const ORDVEXA_SOURCE = "ordvexa";
export const ORDVEXA_TAG = "ordvexa";
export const ORDVEXA_MAIL_OPT_OUT_TAG = "ordvexa-mail-optout";
export const ORDVEXA_LIFECYCLE_EVENTS = [
  "SAAS_USER_SIGNUP",
  "SAAS_TRIAL_STARTED",
  "SAAS_SUBSCRIPTION_UPDATED",
  "SAAS_PAYMENT_FAILED",
  "SAAS_SUBSCRIPTION_CANCELED",
  "SAAS_HOUSEHOLD_ERASED",
] as const;
export const ORDVEXA_PLAN_TIERS = ["FREE", "PLUS", "FAMILY"] as const;
export const ORDVEXA_BILLING_INTERVALS = ["MONTHLY", "YEARLY"] as const;
export const ORDVEXA_STATUSES = ["TRIALING", "ACTIVE", "PAST_DUE", "CANCELED"] as const;

export type OrdvexaLifecycleEventType = (typeof ORDVEXA_LIFECYCLE_EVENTS)[number];
export type OrdvexaPlanTier = (typeof ORDVEXA_PLAN_TIERS)[number];
export type OrdvexaBillingInterval = (typeof ORDVEXA_BILLING_INTERVALS)[number];
export type OrdvexaStatus = (typeof ORDVEXA_STATUSES)[number];

export type OrdvexaLifecycleEvent = {
  eventType: OrdvexaLifecycleEventType;
  eventId: string;
  householdId: string;
  householdName: string | null;
  userEmail: string | null;
  planTier: OrdvexaPlanTier | null;
  billingInterval: OrdvexaBillingInterval | null;
  status: OrdvexaStatus | null;
  occurredAt: Date;
};

/** Segmentler (#38) bu etiketlerle seçilir: ordvexa-trialing, ordvexa-yearly, ordvexa-past-due, ordvexa-free … */
export const ORDVEXA_SEGMENT_TAGS = {
  trialing: "ordvexa-trialing",
  active: "ordvexa-active",
  pastDue: "ordvexa-past-due",
  canceled: "ordvexa-canceled",
  monthly: "ordvexa-monthly",
  yearly: "ordvexa-yearly",
  free: "ordvexa-free",
  plus: "ordvexa-plus",
  family: "ordvexa-family",
} as const;

const STATUS_TAG: Record<OrdvexaStatus, string> = {
  TRIALING: ORDVEXA_SEGMENT_TAGS.trialing,
  ACTIVE: ORDVEXA_SEGMENT_TAGS.active,
  PAST_DUE: ORDVEXA_SEGMENT_TAGS.pastDue,
  CANCELED: ORDVEXA_SEGMENT_TAGS.canceled,
};
const INTERVAL_TAG: Record<OrdvexaBillingInterval, string> = {
  MONTHLY: ORDVEXA_SEGMENT_TAGS.monthly,
  YEARLY: ORDVEXA_SEGMENT_TAGS.yearly,
};
const PLAN_TAG: Record<OrdvexaPlanTier, string> = {
  FREE: ORDVEXA_SEGMENT_TAGS.free,
  PLUS: ORDVEXA_SEGMENT_TAGS.plus,
  FAMILY: ORDVEXA_SEGMENT_TAGS.family,
};
const STATUS_STAGE: Record<OrdvexaStatus, CrmStage> = {
  TRIALING: "LEAD",
  ACTIVE: "CUSTOMER",
  PAST_DUE: "CUSTOMER",
  CANCELED: "INACTIVE",
};

/** Ordvexa etiketlerini durumdan yeniden üretir; kullanıcıların elle eklediği diğer etiketler korunur. */
export function mergeOrdvexaTags(
  existing: string[],
  event: Pick<OrdvexaLifecycleEvent, "status" | "billingInterval" | "planTier">,
): string[] {
  const derived = [
    ORDVEXA_TAG,
    ...(event.status ? [STATUS_TAG[event.status]] : []),
    ...(event.billingInterval ? [INTERVAL_TAG[event.billingInterval]] : []),
    ...(event.planTier ? [PLAN_TAG[event.planTier]] : []),
  ];
  const managed = new Set<string>(Object.values(ORDVEXA_SEGMENT_TAGS));
  // Durumu taşımayan bir olay (ör. kayıt) önceki durum etiketlerini silmesin.
  const keepPrevious = (tag: string) =>
    (!event.status && Object.values(STATUS_TAG).includes(tag)) ||
    (!event.billingInterval && Object.values(INTERVAL_TAG).includes(tag)) ||
    (!event.planTier && Object.values(PLAN_TAG).includes(tag));
  const kept = existing.filter((tag) => tag !== ORDVEXA_TAG && (!managed.has(tag) || keepPrevious(tag)));
  return [...new Set([...kept, ...derived])];
}

export function stageFor(event: Pick<OrdvexaLifecycleEvent, "eventType" | "status">): CrmStage | null {
  if (event.eventType === "SAAS_SUBSCRIPTION_CANCELED") return "INACTIVE";
  return event.status ? STATUS_STAGE[event.status] : null;
}

/** Resolve conditional addresses from the current CRM tags, including after a workflow delay. */
export function ordvexaCampaignAddresses(
  eventType: OrdvexaLifecycleEventType,
  tags: readonly string[],
  contact: { email: string | null; isActive: boolean },
  stage: CrmStage,
) {
  const email = contact.isActive && stage !== "INACTIVE" && tags.includes(ORDVEXA_TAG)
    && !tags.includes(ORDVEXA_SEGMENT_TAGS.canceled) && !tags.includes(ORDVEXA_MAIL_OPT_OUT_TAG) ? contact.email?.trim() || null : null;
  return {
    welcomeEmail: eventType === "SAAS_USER_SIGNUP" ? email : null,
    trialReminderEmail: eventType === "SAAS_TRIAL_STARTED" && tags.includes(ORDVEXA_SEGMENT_TAGS.trialing) ? email : null,
    paymentReminderEmail: eventType === "SAAS_PAYMENT_FAILED" && tags.includes(ORDVEXA_SEGMENT_TAGS.pastDue) ? email : null,
  };
}
