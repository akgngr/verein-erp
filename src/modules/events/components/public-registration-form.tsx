"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { formatMoney } from "@/shared/money";
import { useLocale, useTranslations } from "next-intl";

import { managePublicEventRegistration, registerForPublicEvent } from "../actions/public-registration-actions";

export function PublicRegistrationForm({ eventId, question, tickets }: { eventId: string; question: string | null; tickets: { id: string; name: string; grossCents: number }[] }) {
  const t = useTranslations("events.publicRegistration");
  const locale = useLocale();
  const [ticketId, setTicketId] = useState(tickets[0]?.id ?? "");
  const [state, action, pending] = useActionState(registerForPublicEvent, "idle");
  if (state === "submitted") return <p role="status">{t("submitted")}</p>;
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="eventId" value={eventId} />
      <label className="block">{t("firstName")} <input className="block w-full rounded border p-2" name="firstName" autoComplete="given-name" maxLength={100} required /></label>
      <label className="block">{t("lastName")} <input className="block w-full rounded border p-2" name="lastName" autoComplete="family-name" maxLength={100} required /></label>
      <label className="block">{t("email")} <input className="block w-full rounded border p-2" type="email" name="email" autoComplete="email" maxLength={254} required /></label>
      {tickets.length > 0 && (
        <>
          <label className="block">
            {t("ticketType")}
            <select name="ticketTypeId" value={ticketId} onChange={(event) => setTicketId(event.target.value)} className="block w-full rounded border p-2" required>
              {tickets.map((ticket) => <option key={ticket.id} value={ticket.id}>{ticket.name} · {formatMoney(ticket.grossCents, locale === "tr" ? "tr-TR" : "de-DE")}</option>)}
            </select>
          </label>
          <input type="hidden" name="quotedGrossCents" value={tickets.find((ticket) => ticket.id === ticketId)?.grossCents ?? ""} />
          <label className="block">
            {t("billingAddress")}
            <textarea name="billingAddress" className="block w-full rounded border p-2" autoComplete="street-address" maxLength={500} required />
          </label>
        </>
      )}
      {question && <label className="block">{question}<input className="block w-full rounded border p-2" name="answer" maxLength={250} /></label>}
      <div hidden aria-hidden="true">
        <input name="website" tabIndex={-1} autoComplete="off" aria-label={t("honeypot")} />
      </div>
      <p className="text-sm text-ink-600">{t("privacy")}</p>
      {state !== "idle" && <p role="alert">{t(state)}</p>}
      <button className="rounded bg-primary px-4 py-2 text-primary-foreground" disabled={pending} type="submit">{t("register")}</button>
    </form>
  );
}

export function PublicRegistrationLinkForm({ token, intent }: { token: string; intent: "confirm" | "manage" | "refresh-payment" }) {
  const t = useTranslations("events.publicRegistration");
  const router = useRouter();
  const [state, action, pending] = useActionState(managePublicEventRegistration, "idle");
  useEffect(() => { if (state === "confirmed" && intent === "refresh-payment") router.refresh(); }, [intent, router, state]);
  if (state === "confirmed" || state === "waitlisted" || state === "removed") return <p role="status">{t(state)}</p>;
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="intent" value={intent} />
      {state !== "idle" && <p role="alert">{t(state)}</p>}
      <button className="rounded border px-4 py-2" disabled={pending} type="submit">{t(intent === "confirm" ? "confirm" : intent === "refresh-payment" ? "refreshPayment" : "remove")}</button>
    </form>
  );
}
