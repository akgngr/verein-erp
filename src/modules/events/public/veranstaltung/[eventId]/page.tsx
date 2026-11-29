import Image from "next/image";
import { getLocale, getTranslations } from "next-intl/server";
import QRCode from "qrcode";
import { z } from "zod";

import { getModuleAvailability } from "@/modules/system/automation";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";

import { PublicRegistrationForm, PublicRegistrationLinkForm } from "../../../components/public-registration-form";
import { loadPublicRegistrationEvent } from "../../../services/public-registration";
import { createEventRegistrationToken, readEventRegistrationToken } from "../../../services/public-registration-token";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await getTranslations("events.publicRegistration");
  return { title: t("title"), robots: { index: false, follow: false }, referrer: "no-referrer" as const };
}

export default async function PublicEventRegistrationPage({ params, searchParams }: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ confirm?: string; manage?: string }>;
}) {
  const [{ eventId }, query, t, locale] = await Promise.all([
    params, searchParams, getTranslations("events.publicRegistration"), getLocale(),
  ]);
  const now = new Date();
  const available = z.uuid().safeParse(eventId).success && (await getModuleAvailability("events")) === "available";
  const purpose = typeof query.confirm === "string" ? "confirm" : typeof query.manage === "string" ? "manage" : null;
  const token = purpose ? query[purpose] : undefined;
  const secret = getEnv().AUTH_SECRET;
  const registrationId = available && purpose && token && token.length < 150 ? readEventRegistrationToken(secret, token, purpose, now) : null;
  const row = registrationId ? await getDb().eventPublicRegistration.findFirst({
    where: { id: registrationId, eventId, expiresAt: { gt: now } },
    select: {
      status: true,
      invoiceId: true,
      attendee: { select: { status: true } },
      event: { select: { title: true, startDate: true, endDate: true, status: true, deletedAt: true } },
    },
  }) : null;
  const event = available && !purpose ? await loadPublicRegistrationEvent(eventId, now) : null;
  const paid = row?.invoiceId
    ? await (await import("@/modules/accounting/server")).isEventTicketInvoicePaid(getDb(), row.invoiceId)
    : true;
  const ticket = paid && row && purpose === "manage" && row.status === "CONFIRMED" && row.attendee?.status !== "CANCELLED"
    && row.attendee && !row.event.deletedAt && ["PUBLISHED", "COMPLETED"].includes(row.event.status);
  const code = ticket && registrationId ? createEventRegistrationToken(secret, "check-in", registrationId, new Date(now.getTime() + 15 * 60_000)) : null;

  return (
    <main className="mx-auto max-w-xl space-y-5 rounded-xl bg-surface p-8 shadow-sm">
      <h1 className="text-2xl font-semibold">{event?.title ?? (row && !row.event.deletedAt ? row.event.title : t("title"))}</h1>
      {event ? (
        <>
          <p>{new Intl.DateTimeFormat(locale, { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Berlin" }).format(event.startDate)}</p>
          {event.location && !event.isOnline && <p>{event.location}</p>}
          {event.description && <p className="whitespace-pre-wrap">{event.description}</p>}
          {event.ticketTypes.length > 0 && <p>{event.ticketRefundHoursBeforeStart === null
            ? t("ticketNoRefund") : t("ticketRefundDeadline", { hours: event.ticketRefundHoursBeforeStart })}</p>}
          <PublicRegistrationForm eventId={eventId} tickets={event.ticketTypes} question={locale === "tr" ? event.publicRegistrationQuestionTr : event.publicRegistrationQuestionDe} />
        </>
      ) : row && purpose && token ? (
        <>
          {code && (
            <div className="space-y-2">
              <p>{t("ticketHint")}</p>
              <Image unoptimized width={240} height={240} src={await QRCode.toDataURL(code, { width: 240 })} alt={t("ticketAlt")} />
              <code className="block break-all text-sm">{code}</code>
            </div>
          )}
          {purpose === "manage" && row.status === "AWAITING_PAYMENT" &&
            <PublicRegistrationLinkForm token={token} intent="refresh-payment" />}
          {row.status !== "CANCELLED" && <PublicRegistrationLinkForm token={token} intent={purpose} />}
        </>
      ) : <p>{t("unavailable")}</p>}
    </main>
  );
}
