"use server";

import { getLocale } from "next-intl/server";
import { headers } from "next/headers";
import { z } from "zod";

import { getModuleAvailability } from "@/modules/system/automation";
import { getEnv } from "@/shared/env";
import { consumeRateLimit, hashRateLimitSubject } from "@/shared/security/rate-limit";

import {
  confirmPublicRegistration, erasePublicRegistration, requestPublicRegistration,
} from "../services/public-registration";
import { canSendPublicRegistrationMail, sendPublicRegistrationMail } from "../services/public-registration-mail";
import { readEventRegistrationToken } from "../services/public-registration-token";

const registration = z.object({
  eventId: z.uuid(),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  email: z.email().max(254),
  ticketTypeId: z.uuid().optional(),
  quotedGrossCents: z.coerce.number().int().positive().optional(),
  billingAddress: z.string().trim().min(3).max(500).optional(),
  answer: z.string().trim().max(250).optional(),
});
const intent = z.enum(["confirm", "manage", "refresh-payment"]);
type State = "idle" | "submitted" | "invalid" | "rateLimited" | "unavailable" | "confirmed" | "waitlisted" | "awaitingPayment" | "removed";

async function limitPublicAction(kind: string) {
  const h = await headers();
  const ip = hashRateLimitSubject(h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown");
  return (await consumeRateLimit(`events:public:${kind}:${ip}`, { limit: 20, windowMs: 900_000 })).allowed;
}

export async function registerForPublicEvent(_previous: State, data: FormData): Promise<State> {
  if (!(await limitPublicAction("register"))) return "rateLimited";
  if (data.get("website")) return "submitted";
  const parsed = registration.safeParse({
    eventId: data.get("eventId"),
    firstName: data.get("firstName"),
    lastName: data.get("lastName"),
    email: String(data.get("email") ?? "").trim(),
    ticketTypeId: data.get("ticketTypeId") || undefined,
    quotedGrossCents: data.get("quotedGrossCents") || undefined,
    billingAddress: data.get("billingAddress") || undefined,
    answer: data.get("answer") ?? undefined,
  });
  if (!parsed.success) return "invalid";
  if ((await getModuleAvailability("events")) !== "available" || !(await canSendPublicRegistrationMail())) return "unavailable";
  const subject = hashRateLimitSubject(`${parsed.data.eventId}:${parsed.data.email}`);
  if (!(await consumeRateLimit(`events:public:recipient:${subject}`, { limit: 3, windowMs: 3_600_000 })).allowed) return "submitted";
  const locale = (await getLocale()) === "tr" ? "tr" : "de";
  const id = await requestPublicRegistration({ ...parsed.data, locale });
  if (!id) return "unavailable";
  await sendPublicRegistrationMail(id).catch(() => false);
  return "submitted";
}

export async function managePublicEventRegistration(_previous: State, data: FormData): Promise<State> {
  if (!(await limitPublicAction("manage"))) return "rateLimited";
  const purpose = intent.safeParse(data.get("intent"));
  const token = data.get("token");
  if (!purpose.success || typeof token !== "string" || token.length > 150) return "invalid";
  const id = readEventRegistrationToken(getEnv().AUTH_SECRET, token, purpose.data === "refresh-payment" ? "manage" : purpose.data);
  if (!id || (await getModuleAvailability("events")) !== "available") return "invalid";
  if (purpose.data === "manage") {
    const removed = await erasePublicRegistration(id).catch(() => false);
    if (removed) await sendPublicRegistrationMail(id).catch(() => false);
    return removed ? "removed" : "invalid";
  }
  const status = await confirmPublicRegistration(id).catch(() => null);
  if (!status) return "invalid";
  await sendPublicRegistrationMail(id).catch(() => false);
  if (status === "CANCELLED") return "removed";
  if (status === "CONFIRMED") return "confirmed";
  return status === "AWAITING_PAYMENT" ? "awaitingPayment" : "waitlisted";
}
