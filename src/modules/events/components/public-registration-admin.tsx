"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";

import { checkInPublicRegistrationAction, savePublicRegistrationSettings } from "../actions/public-registration-admin-actions";

export function PublicRegistrationAdmin({ eventId, enabled, questionTr, questionDe, waitlisted }: {
  eventId: string; enabled: boolean; questionTr: string | null; questionDe: string | null; waitlisted: number;
}) {
  const t = useTranslations("events.publicRegistration");
  const translate = useTranslations();
  const [saveStatus, save, saving] = useActionState(async (_: string, form: FormData) => {
    const result = await savePublicRegistrationSettings({
      id: eventId, enabled: form.get("enabled") === "on",
      questionTr: form.get("questionTr"), questionDe: form.get("questionDe"),
    });
    return result.ok ? "events.publicRegistration.saved" : result.error;
  }, "");
  const [checkStatus, check, checking] = useActionState(async (_: string, form: FormData) => {
    const result = await checkInPublicRegistrationAction({ eventId, code: form.get("code") });
    return result.ok ? `events.publicRegistration.${result.data?.status ?? "checkedIn"}` : result.error;
  }, "");

  return (
    <section className="space-y-4 rounded-lg border bg-surface p-4">
      <h2 className="text-lg font-semibold">{t("title")}</h2>
      <form action={save} className="flex flex-wrap items-end gap-3">
        <label className="self-center"><input type="checkbox" name="enabled" defaultChecked={enabled} /> {t("enabled")}</label>
        <label>{t("questionTr")}<input className="block rounded border p-2" name="questionTr" defaultValue={questionTr ?? ""} maxLength={150} /></label>
        <label>{t("questionDe")}<input className="block rounded border p-2" name="questionDe" defaultValue={questionDe ?? ""} maxLength={150} /></label>
        <button className="rounded border px-3 py-2" type="submit" disabled={saving}>{t("save")}</button>
      </form>
      {saveStatus && <p role="status">{translate(saveStatus)}</p>}
      {enabled && <a className="underline" href={`/veranstaltung/${eventId}`} target="_blank" rel="noreferrer">{t("publicLink")}</a>}
      <p>{t("waitlistCount", { count: waitlisted })}</p>
      <form action={check} className="flex flex-wrap items-end gap-3">
        <label className="min-w-56">{t("code")}<input className="block w-full rounded border p-2" name="code" autoComplete="off" maxLength={150} required /></label>
        <button className="rounded border px-3 py-2" type="submit" disabled={checking}>{t("checkIn")}</button>
      </form>
      {checkStatus && <p role="status">{translate(checkStatus)}</p>}
    </section>
  );
}
