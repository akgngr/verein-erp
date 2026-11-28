"use client";

import { Upload } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { Button, Spinner, StatusChip } from "@/shared/components/kit";
import { actionVariant } from "@/shared/components/ui/action-appearance";
import { notify } from "@/shared/components/ui/notify";
import { useTranslateMessage } from "@/shared/i18n/use-translate-message";

import { importCamtReturnsAction } from "../actions/sepa-actions";
import { CAMT_MAX_BYTES } from "../lib/camt-returns";

type Row = {
  endToEndId: string;
  reasonCode: string | null;
  amountCents: number;
  feeCents: number | null;
  outcome: "returned" | "alreadyReturned" | "notCollected" | "amountMismatch" | "unknown";
  runId: string | null;
  runNumber: string | null;
};

const TONE = { returned: "success", alreadyReturned: "default", notCollected: "warning", amountMismatch: "warning", unknown: "danger" } as const;

/** #677: camt.053/054 iade dosyasını yükler ve eşleştirme sonucunu gösterir. */
export function CamtReturnsPanel() {
  const t = useTranslations("sepa.camtReturns");
  const translate = useTranslateMessage();
  const router = useRouter();
  const format = useFormatter();
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [pending, start] = useTransition();
  const money = (cents: number) => format.number(cents / 100, { style: "currency", currency: "EUR" });

  const submit = () =>
    file &&
    (file.size > CAMT_MAX_BYTES
      ? notify.error(t("tooLarge"))
      : start(async () => {
      const response = await importCamtReturnsAction({ xml: await file.text() });
      if (!response.ok) return void notify.error(translate(response.error));
      setRows(response.data.rows);
      router.refresh();
    }));

  const count = (outcome: Row["outcome"]) => rows?.filter((row) => row.outcome === outcome).length ?? 0;
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-ink-200 p-4">
      <h2 className="font-semibold">{t("title")}</h2>
      <p className="text-sm text-ink-500">{t("hint")}</p>
      <div className="flex flex-wrap items-end gap-3">
        <input
          id="sepa-camt-file"
          type="file"
          accept=".xml"
          aria-label={t("file")}
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setRows(null);
          }}
          className="text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-ink-100 file:px-3 file:py-2"
        />
        <Button isDisabled={!file} onPress={submit} variant={actionVariant("primary", "solid")} isPending={pending}>
          {pending ? <Spinner size="sm" tone="current" /> : null}
          {<Upload className="size-4" aria-hidden />}
          {t("upload")}
        </Button>
      </div>
      {rows && !rows.length ? <p className="text-sm text-ink-600">{t("none")}</p> : null}
      {rows?.length ? (
        <>
          <p className="text-sm text-ink-600">
            {t("summary", { returned: count("returned"), already: count("alreadyReturned"), manual: rows.length - count("returned") - count("alreadyReturned") })}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-ink-500">
                <tr>
                  {(["endToEndId", "code", "amount", "fee", "run", "outcome"] as const).map((key) => (
                    <th key={key} className="py-1 pr-3 text-left font-medium">
                      {t(key)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.endToEndId} className="border-t border-ink-100">
                    <td className="py-1 pr-3 font-mono text-xs">{row.endToEndId}</td>
                    <td className="py-1 pr-3">{row.reasonCode ?? "—"}</td>
                    <td className="py-1 pr-3">{money(row.amountCents)}</td>
                    <td className="py-1 pr-3">{row.feeCents !== null ? money(row.feeCents) : "—"}</td>
                    <td className="py-1 pr-3">
                      {row.runId && row.runNumber ? (
                        <Link className="underline" href={`/muhasebe/sepa/${row.runId}`}>
                          {row.runNumber}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="py-1 pr-3">
                      <StatusChip tone={TONE[row.outcome]}>{t(`outcomes.${row.outcome}`)}</StatusChip>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </section>
  );
}
