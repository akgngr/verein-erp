"use client";

import { Archive, ExternalLink } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { Button, TextLink as ActionLink, buttonClassName } from "@/shared/components/kit";
import { actionVariant } from "@/shared/components/ui/action-appearance";
import { notify } from "@/shared/components/ui/notify";
import { useTranslateMessage } from "@/shared/i18n/use-translate-message";

import { archiveMinutesToDocumentsAction } from "../actions/archive-minutes";

export function ArchiveMinutesButton({
  meetingId,
  archivedDocumentId,
  canUpdate,
}: {
  meetingId: string;
  archivedDocumentId: string | null;
  canUpdate: boolean;
}) {
  const t = useTranslations("meetings.actions");
  const translate = useTranslateMessage();
  const locale = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();

  if (archivedDocumentId) {
    return (
      <ActionLink
        href={`/evrak/${archivedDocumentId}`}
        className={buttonClassName({
          variant: actionVariant("default", "bordered"),
          size: "sm",
        })}
      >
        <ExternalLink className="h-4 w-4" aria-hidden />
        {t("viewArchivedDocument")}
      </ActionLink>
    );
  }

  if (!canUpdate) return null;

  const lang = locale === "tr" ? "tr" : "de";

  return (
    <Button
      size="sm"
      variant={actionVariant("default", "bordered")}
      isPending={pending}
      onPress={() =>
        start(async () => {
          const result = await archiveMinutesToDocumentsAction({ meetingId, lang });
          if (!result.ok) {
            notify.error(translate(result.error));
            return;
          }
          notify.success(
            result.data.registryNumber
              ? t("archivedSuccessNumber", { number: result.data.registryNumber })
              : t("archivedSuccess"),
          );
          router.refresh();
        })
      }
    >
      <Archive className="h-4 w-4" aria-hidden />
      {t("archiveMinutes")}
    </Button>
  );
}
