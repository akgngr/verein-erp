"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";

import { previewAnnualReceiptMailAction, sendAnnualReceiptMailAction } from "../actions/annual-receipt-mail-actions";

type Preview = { ready: number; sent: number; noEmail: number; unavailable: number; inProgress: number };

export function BulkReceiptMail({ initialYear }: { initialYear: number }) {
  const t = useTranslations("donations.bulkReceiptMail");
  const translate = useTranslations();
  const [year, setYear] = useState(initialYear);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [message, setMessage] = useState("");
  const [confirmation, setConfirmation] = useState<"send" | "resend" | null>(null);
  const [pending, startTransition] = useTransition();

  function loadPreview() {
    setMessage("");
    setConfirmation(null);
    startTransition(async () => {
      const result = await previewAnnualReceiptMailAction({ year });
      setPreview(result.ok ? result.data : null);
      if (!result.ok) setMessage(translate(result.error));
    });
  }

  function send(resend: boolean) {
    setConfirmation(null);
    startTransition(async () => {
      const result = await sendAnnualReceiptMailAction({ year, resend });
      setMessage(result.ok ? t("result", result.data) : translate(result.error));
      const updated = await previewAnnualReceiptMailAction({ year });
      setPreview(updated.ok ? updated.data : null);
    });
  }

  return (
    <details className="mb-4 rounded-lg border bg-surface p-4">
      <summary className="cursor-pointer font-medium">{t("title")}</summary>
      <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); loadPreview(); }}>
        <label>{t("year")}<input className="block rounded border p-2" type="number" min={2000} max={2200} required disabled={pending} value={year || ""} onChange={(event) => {
          setYear(Number(event.target.value));
          setPreview(null);
          setConfirmation(null);
          setMessage("");
        }} /></label>
        <button className="rounded border px-3 py-2" type="submit" disabled={pending}>{t("preview")}</button>
      </form>
      {preview && <div className="mt-3 space-y-2">
        <p>{t("counts", preview)}</p>
        <div className="flex flex-wrap gap-2">
          <button className="rounded border px-3 py-2" type="button" disabled={pending || preview.ready === 0} onClick={() => setConfirmation("send")}>{t("send")}</button>
          <button className="rounded border px-3 py-2" type="button" disabled={pending || preview.sent === 0} onClick={() => setConfirmation("resend")}>{t("resend")}</button>
        </div>
        {confirmation && <div className="space-x-2">
          <span>{t(confirmation === "send" ? "confirmSend" : "confirmResend", { count: confirmation === "send" ? preview.ready : preview.sent })}</span>
          <button className="rounded border px-3 py-2" type="button" onClick={() => send(confirmation === "resend")}>{t("confirm")}</button>
          <button className="rounded border px-3 py-2" type="button" onClick={() => setConfirmation(null)}>{t("cancel")}</button>
        </div>}
      </div>}
      {message && <p className="mt-3" role="status">{message}</p>}
    </details>
  );
}
