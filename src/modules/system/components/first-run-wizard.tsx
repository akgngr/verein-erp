"use client";

import { startTransition, useActionState, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { LOCALE_LABELS } from "@/i18n/config";

import { completeFirstRun } from "../actions/first-run-actions";
import type { OrganizationType } from "../services/setup";

const steps = ["administrator", "purpose", "profile", "review"] as const;
const inputClass = "w-full rounded-lg border border-default-300 bg-background px-3 py-2 text-foreground focus-visible:outline-2 focus-visible:outline-primary";

type FieldProps = React.ComponentPropsWithoutRef<"input"> & { label: string };

function Field({ label, ...props }: FieldProps) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      {label}
      <input {...props} className={inputClass} />
    </label>
  );
}

export function FirstRunWizard({ locale, types }: { locale: "de" | "tr"; types: readonly OrganizationType[] }) {
  const t = useTranslations("system.firstRun");
  const [type, setType] = useState<OrganizationType>("VEREIN");
  const [step, setStep] = useState(0);
  const [summary, setSummary] = useState({ adminEmail: "", name: "" });
  const [passwordMismatch, setPasswordMismatch] = useState(false);
  const [error, submit, pending] = useActionState(
    async (_previous: string | null, form: FormData) => completeFirstRun(form),
    null,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  function moveTo(target: number) {
    setStep(target);
    headingRef.current?.focus();
  }

  function advance() {
    const form = formRef.current;
    if (!form) return;
    const visibleFields = form.querySelectorAll<HTMLInputElement | HTMLSelectElement>("fieldset:not([hidden]) input, fieldset:not([hidden]) select");
    for (const field of visibleFields) if (!field.reportValidity()) return;
    const data = new FormData(form);
    const mismatch = step === 0 && data.get("password") !== data.get("passwordConfirmation");
    setPasswordMismatch(mismatch);
    if (mismatch) return;
    setSummary({ adminEmail: String(data.get("adminEmail") ?? ""), name: String(data.get("name") ?? "") });
    moveTo(step + 1);
  }

  return (
    <main className="mx-auto w-full max-w-2xl rounded-2xl border border-default-200 bg-background p-5 text-foreground shadow-sm sm:p-8">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="mt-2 text-sm text-default-600">{t("description")}</p>
      <ol className="my-6 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        {steps.map((key, index) => (
          <li key={key} aria-current={index === step ? "step" : undefined}
            className={index === step ? "border-t-2 border-primary pt-2 font-semibold" : "border-t-2 border-default-200 pt-2 text-default-600"}>
            {index + 1}. {t(key)}
          </li>
        ))}
      </ol>
      <h2 ref={headingRef} tabIndex={-1} className="mb-4 text-lg font-semibold">{t(steps[step])}</h2>
      <form ref={formRef} action={submit} noValidate onSubmit={(event) => {
        if (step < steps.length - 1) {
          event.preventDefault();
          advance();
          return;
        }
        // Keep inputs intact if the server refuses the submission.
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => submit(data));
      }}>
        <fieldset hidden={step !== 0}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("adminName")} name="adminName" required maxLength={120} autoComplete="name" />
            <Field label={t("adminEmail")} name="adminEmail" type="email" required maxLength={254} autoComplete="username" />
            <Field label={t("password")} name="password" type="password" required minLength={10} maxLength={72} autoComplete="new-password" />
            <Field label={t("passwordConfirmation")} name="passwordConfirmation" type="password" required minLength={10} maxLength={72} autoComplete="new-password" />
            <p className="text-sm text-default-600 sm:col-span-2">{t("passwordHint")}</p>
            <div className="sm:col-span-2">
              <Field label={t("token")} name="token" type="password" required pattern="[a-f0-9]{64}" maxLength={64} autoComplete="off" />
            </div>
            <p className="text-sm text-default-600 sm:col-span-2">{t("tokenHint")}</p>
            {passwordMismatch && <p role="alert" className="text-sm text-danger sm:col-span-2">{t("passwordMismatch")}</p>}
          </div>
        </fieldset>
        <fieldset hidden={step !== 1}>
          <div className="grid gap-2">
            {types.map((option) => (
              <label key={option} className="flex items-center gap-3 rounded-lg border border-default-200 px-3 py-2">
                <input type="radio" name="type" value={option} checked={type === option} onChange={() => setType(option)} />
                {t(`types.${option}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset hidden={step !== 2}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t(`names.${type}`)} name="name" required maxLength={200} autoComplete="organization" />
            <label className="grid gap-1.5 text-sm font-medium">
              {t("language")}
              <select name="locale" defaultValue={locale} className={inputClass}>
                <option value="tr">{LOCALE_LABELS.tr}</option>
                <option value="de">{LOCALE_LABELS.de}</option>
              </select>
            </label>
            <Field label={t("street")} name="street" maxLength={200} autoComplete="street-address" />
            <Field label={t("postalCode")} name="postalCode" maxLength={200} autoComplete="postal-code" />
            <Field label={t("city")} name="city" maxLength={200} autoComplete="address-level2" />
            <Field label={t("country")} name="country" defaultValue="Deutschland" required maxLength={100} autoComplete="country-name" />
            <Field label={t("email")} name="email" type="email" maxLength={254} />
            <Field label={t("phone")} name="phone" type="tel" maxLength={200} />
            {type !== "FREELANCER" && <>
              <Field label={t("registerCourt")} name="registerCourt" maxLength={200} />
              <Field label={t("registerNumber")} name="registerNumber" maxLength={200} />
            </>}
            <Field label={t("taxNumber")} name="taxNumber" maxLength={200} />
            <Field label={t("taxOffice")} name="taxOffice" maxLength={200} />
          </div>
        </fieldset>
        {step === 3 && (
          <div className="space-y-4">
            <dl className="grid gap-3 rounded-lg bg-default-100 p-4 text-sm">
              <div><dt className="font-semibold">{t("adminEmail")}</dt><dd className="break-all">{summary.adminEmail}</dd></div>
              <div><dt className="font-semibold">{t("purpose")}</dt><dd>{t(`types.${type}`)}</dd></div>
              <div><dt className="font-semibold">{t(`names.${type}`)}</dt><dd className="break-words">{summary.name}</dd></div>
            </dl>
            <p className="text-sm text-default-600">{t("reviewHint")}</p>
          </div>
        )}
        {error && <p role="alert" className="mt-4 text-sm text-danger">{t(error)}</p>}
        <div className="mt-6 flex justify-end gap-3">
          {step > 0 && <button type="button" disabled={pending} className="rounded-lg border border-default-300 px-4 py-2" onClick={() => moveTo(step - 1)}>{t("back")}</button>}
          <button type="submit" disabled={pending} className="rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground disabled:opacity-60">
            {t(step < 3 ? "next" : pending ? "installing" : "install")}
          </button>
        </div>
      </form>
    </main>
  );
}
