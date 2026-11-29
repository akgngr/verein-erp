"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";

import { managePublicEventRegistration, registerForPublicEvent } from "../actions/public-registration-actions";

export function PublicRegistrationForm({ eventId, question }: { eventId: string; question: string | null }) {
  const t = useTranslations("events.publicRegistration");
  const [state, action, pending] = useActionState(registerForPublicEvent, "idle");
  if (state === "submitted") return <p role="status">{t("submitted")}</p>;
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="eventId" value={eventId} />
      <label className="block">{t("firstName")} <input className="block w-full rounded border p-2" name="firstName" autoComplete="given-name" maxLength={100} required /></label>
      <label className="block">{t("lastName")} <input className="block w-full rounded border p-2" name="lastName" autoComplete="family-name" maxLength={100} required /></label>
      <label className="block">{t("email")} <input className="block w-full rounded border p-2" type="email" name="email" autoComplete="email" maxLength={254} required /></label>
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

export function PublicRegistrationLinkForm({ token, intent }: { token: string; intent: "confirm" | "manage" }) {
  const t = useTranslations("events.publicRegistration");
  const [state, action, pending] = useActionState(managePublicEventRegistration, "idle");
  if (state === "confirmed" || state === "waitlisted" || state === "removed") return <p role="status">{t(state)}</p>;
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="intent" value={intent} />
      {state !== "idle" && <p role="alert">{t(state)}</p>}
      <button className="rounded border px-4 py-2" disabled={pending} type="submit">{t(intent === "confirm" ? "confirm" : "remove")}</button>
    </form>
  );
}
