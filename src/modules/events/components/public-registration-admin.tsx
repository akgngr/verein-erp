"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { toCents } from "@/shared/money";
import { useTranslations } from "next-intl";

import { checkInPublicRegistrationAction, createEventTicketTypeAction, savePublicRegistrationSettings } from "../actions/public-registration-admin-actions";

export function PublicRegistrationAdmin({ eventId, enabled, questionTr, questionDe, waitlisted, tickets, ticketCategories, refundHoursBeforeStart }: {
  eventId: string; enabled: boolean; questionTr: string | null; questionDe: string | null; waitlisted: number;
  refundHoursBeforeStart: number | null;
  tickets: { id: string; name: string }[]; ticketCategories: { id: string; name: string }[];
}) {
  const t = useTranslations("events.publicRegistration");
  const translate = useTranslations();
  const router = useRouter();
  const [ticketStatus, addTicket, addingTicket] = useActionState(async (_: string, form: FormData) => {
    const capacity = String(form.get("capacity") ?? "").trim();
    const cents = toCents(String(form.get("netPrice") ?? ""));
    if (!cents || cents < 0) return "events.publicRegistration.invalidTicket";
    const result = await createEventTicketTypeAction({
      eventId, name: form.get("ticketName"), netPriceCents: cents, taxRate: Number(form.get("taxRate")),
      capacity: capacity ? Number(capacity) : null, incomeCategoryId: form.get("incomeCategoryId"),
    });
    if (result.ok) router.refresh();
    return result.ok ? "events.publicRegistration.saved" : result.error;
  }, "");
  const [saveStatus, save, saving] = useActionState(async (_: string, form: FormData) => {
    const result = await savePublicRegistrationSettings({
      id: eventId, enabled: form.get("enabled") === "on",
      refundHoursBeforeStart: form.get("refundHours") === null ? undefined : form.get("refundHours") === "" ? null : Number(form.get("refundHours")),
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
        {tickets.length > 0 && <label>{t("refundHours")}<input className="block rounded border p-2" name="refundHours" type="number" min={0} max={720} defaultValue={refundHoursBeforeStart ?? ""} /></label>}
        <button className="rounded border px-3 py-2" type="submit" disabled={saving}>{t("save")}</button>
      </form>
      {saveStatus && <p role="status">{translate(saveStatus)}</p>}
      {enabled && <a className="underline" href={`/veranstaltung/${eventId}`} target="_blank" rel="noreferrer">{t("publicLink")}</a>}
      <p>{t("waitlistCount", { count: waitlisted })}</p>
      {tickets.length > 0 && <ul>{tickets.map((ticket) => <li key={ticket.id}>{ticket.name}</li>)}</ul>}
      {ticketCategories.length > 0 && (
        <form action={addTicket} className="flex flex-wrap items-end gap-3">
          <label>{t("ticketType")}<input className="block rounded border p-2" name="ticketName" maxLength={120} required /></label>
          <label>{t("netPrice")}<input className="block rounded border p-2" name="netPrice" inputMode="decimal" required /></label>
          <label>{t("ticketCapacity")}<input className="block rounded border p-2" name="capacity" type="number" min={1} max={50_000} /></label>
          <label>{t("ticketTaxRate")}
            <select className="block rounded border p-2" name="taxRate">
              {[0, 7, 19].map((rate) => <option key={rate} value={rate}>{t("taxPercent", { rate })}</option>)}
            </select>
          </label>
          <label>{t("incomeCategory")}
            <select className="block rounded border p-2" name="incomeCategoryId" required>
              {ticketCategories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <button className="rounded border px-3 py-2" type="submit" disabled={addingTicket}>{t("addTicket")}</button>
        </form>
      )}
      {ticketStatus && <p role="status">{translate(ticketStatus)}</p>}
      <form action={check} className="flex flex-wrap items-end gap-3">
        <label className="min-w-56">{t("code")}<input className="block w-full rounded border p-2" name="code" autoComplete="off" maxLength={150} required /></label>
        <button className="rounded border px-3 py-2" type="submit" disabled={checking}>{t("checkIn")}</button>
      </form>
      {checkStatus && <p role="status">{translate(checkStatus)}</p>}
    </section>
  );
}
