"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button, Checkbox, Dialog, Input, Label, Select, Spinner, TextField } from "@/shared/components/kit";
import { actionVariant } from "@/shared/components/ui/action-appearance";
import { DialogDismissButton } from "@/shared/components/ui/dialog-dismiss-button";
import { notify } from "@/shared/components/ui/notify";
import { useTranslateMessage } from "@/shared/i18n/use-translate-message";
import { formatMoney } from "@/shared/money";

import { previewDueRemindersAction, sendDueRemindersAction } from "../actions/dues-reminder-actions";
import { DEFAULT_REMINDER_DAYS, REMINDER_LEVELS, type ReminderLevel } from "../services/dues-reminder-rules";

type Preview = Extract<Awaited<ReturnType<typeof previewDueRemindersAction>>, { ok: true }>["data"];

/** #674: aidat hatırlatma (Zahlungserinnerung / Mahnung) önizleme ve gönderim. */
export function DuesReminderModal({ year }: { year: number }) {
  const t = useTranslations("members.dues.reminders");
  const translate = useTranslateMessage();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<ReminderLevel>(1);
  const [days, setDays] = useState(String(DEFAULT_REMINDER_DAYS));
  const [includeSepa, setIncludeSepa] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const input = () => ({ year, level, days: Number(days) || 0, includeSepa });
  const reset = () => setPreview(null);

  const check = async () => {
    setBusy(true);
    try {
      const response = await previewDueRemindersAction(input());
      if (!response.ok) return void notify.error(translate(response.error));
      setPreview(response.data);
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    if (!window.confirm(t("confirm", { count: preview?.ready.filter((row) => row.hasEmail).length ?? 0 }))) return;
    setBusy(true);
    try {
      const response = await sendDueRemindersAction(input());
      if (!response.ok) return void notify.error(translate(response.error));
      notify.success(t("sentToast", { sent: response.data.sent }));
      if (response.data.noEmail > 0) notify.warning(t("noEmailToast", { count: response.data.noEmail }));
      setOpen(false);
      setPreview(null);
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const withEmail = preview?.ready.filter((row) => row.hasEmail).length ?? 0;
  return (
    <>
      <Button size="sm" onPress={() => setOpen(true)} variant={actionVariant("primary", "flat")}>
        {t("open")}
      </Button>
      <Dialog isOpen={open} onOpenChange={(next) => setOpen(next)} size="lg" className="w-full max-w-lg">
        {({ close }) => (
          <>
            <DialogDismissButton />
            <Dialog.Header>
              <Dialog.Heading>{t("title", { year })}</Dialog.Heading>
            </Dialog.Header>
            <Dialog.Body>
              <p className="text-sm text-ink-500">{t("description")}</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Select
                  isRequired
                  value={String(level)}
                  onChange={(value) => {
                    if (value === null) return;
                    setLevel(Number(value) as ReminderLevel);
                    reset();
                  }}
                >
                  <Label>{t("level")}</Label>
                  {REMINDER_LEVELS.map((option) => (
                    <Select.Item key={option} id={String(option)} textValue={t(`levels.${option}`)}>
                      <Label>{t(`levels.${option}`)}</Label>
                    </Select.Item>
                  ))}
                </Select>
                <TextField
                  value={days}
                  onChange={(value) => {
                    setDays(value.replace(/\D/g, "").slice(0, 3));
                    reset();
                  }}
                >
                  <Label>{level === 1 ? t("daysAfterDue") : t("daysAfterLast")}</Label>
                  <Input inputMode="numeric" />
                </TextField>
              </div>
              <Checkbox
                isSelected={includeSepa}
                onChange={(value) => {
                  setIncludeSepa(value);
                  reset();
                }}
              >
                {t("includeSepa")}
              </Checkbox>
              {preview ? (
                <div className="flex flex-col gap-1 rounded-lg border border-ink-200 bg-ink-50 p-3 text-sm">
                  <p>
                    <span className="font-medium">{t("ready")}:</span> {withEmail}
                    {preview.noEmail ? ` · ${t("noEmail", { count: preview.noEmail })}` : ""}
                  </p>
                  <p className="text-ink-500">
                    {(["notDue", "tooSoon", "wrongLevel", "sepa"] as const)
                      .filter((key) => preview.skipped[key])
                      .map((key) => `${t(`skip.${key}`)}: ${preview.skipped[key]}`)
                      .join(" · ")}
                  </p>
                  {preview.ready.length ? (
                    <ul className="mt-1 max-h-48 overflow-y-auto text-xs text-ink-600">
                      {preview.ready.map((row) => (
                        <li key={row.dueId}>
                          {row.membershipNumber} · {row.name} · {formatMoney(row.openCents)}
                          {row.hasEmail ? "" : ` · ${t("letter")}`}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </Dialog.Body>
            <Dialog.Footer>
              <Button onPress={close} variant={actionVariant("default", "light")}>
                {t("cancel")}
              </Button>
              <Button onPress={check} variant={actionVariant("primary", "flat")} isPending={busy}>
                {busy ? <Spinner size="sm" tone="current" /> : null}
                {t("check")}
              </Button>
              <Button isDisabled={!preview || withEmail === 0} onPress={send} variant={actionVariant("primary", "solid")} isPending={busy}>
                {busy ? <Spinner size="sm" tone="current" /> : null}
                {t("send")}
              </Button>
            </Dialog.Footer>
          </>
        )}
      </Dialog>
    </>
  );
}
