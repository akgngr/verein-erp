import { getTranslations } from "next-intl/server";
import { MeetingEditView } from "./meeting-edit-view";
import { FileText, Megaphone, Pencil } from "lucide-react";
import { notFound } from "next/navigation";

import {
  ForbiddenError,
  listActiveUserOptions,
  requirePermission,
} from "@/modules/auth/server";
import { documentsPermissions } from "@/modules/documents";
import { membersPermissions } from "@/modules/members";
import { campaignShortcutHref } from "@/modules/mailings/server";
import { listMemberOptions } from "@/modules/members/server";
import { listUsableModuleKeys } from "@/modules/system/automation";
import { AccessDenied } from "@/shared/components/ui/access-denied";
import { LinkButton } from "@/shared/components/ui/link-button";
import { PageHeader } from "@/shared/components/ui/page-header";
import { can } from "@/shared/permissions/define";
import { formatDate, formatDateTime } from "@/shared/utils";

import { getMeeting } from "../queries/get-meeting";
import { listVotes } from "../services/secret-ballot";
import { VotesTab } from "../components/votes-tab";
import { meetingLabel } from "../recipients";
import { meetingsPermissions } from "../permissions";
import { evaluateInvitationNoticePeriod } from "../services/notice-period";
import { MEETING_ALLOWED_EXTENSIONS } from "../constants";
import { getEnv } from "@/shared/env";
import { StatusBadge, TypeBadge } from "../components/badges";
import { QuorumBanner } from "../components/quorum-banner";
import { StatusMenu } from "../components/status-menu";
import { AgendaTab } from "../components/agenda-tab";
import { AttendeesTab } from "../components/attendees-tab";
import { DecisionsTab } from "../components/decisions-tab";
import { ActionItemsTab } from "../components/action-items-tab";
import { FilesTab } from "../components/files-tab";
import { DeleteMeetingButton } from "../components/detail-actions";
import { ArchiveMinutesButton } from "../components/archive-minutes-button";

type TabKey =
  "genel" | "gundem" | "katilimcilar" | "kararlar" | "oylama" | "gorevler" | "ekler";

/** Sekme anahtar doğrulaması; ?sekme= herhangi bir string olabilir. */
function parseTab(value: string | undefined): TabKey {
  const valid: TabKey[] = [
    "genel",
    "gundem",
    "katilimcilar",
    "kararlar",
    "oylama",
    "gorevler",
    "ekler",
  ];
  return valid.includes(value as TabKey) ? (value as TabKey) : "genel";
}

/**
 * Toplantı detayı (7.3): URL ?sekme= ile sunucuda seçilen sekme içeriği;
 * sekmeler sayfa bağlantılarıdır (sunucu render). Eksik/silinmiş toplantı
 * notFound() (5. bölüm md. 5).
 */
export async function MeetingDetailView({
  id,
  tabParam,
  agendaPreset,
  editOpen = false,
}: {
  id: string;
  tabParam?: string;
  agendaPreset?: string;
  /** `?duzenle` → düzenleme çekmecesi. */
  editOpen?: boolean;
}) {
  const tStatus = await getTranslations("meetings.status");
  const tType = await getTranslations("meetings.type");
  const tCommon = await getTranslations("common");
  const tCampaign = await getTranslations("meetings.campaign");
  const tActions = await getTranslations("meetings.actions");
  const t = await getTranslations("meetings.detail");
  let user;
  try {
    user = await requirePermission(meetingsPermissions, "view");
  } catch (error) {
    if (error instanceof ForbiddenError) return <AccessDenied />;
    throw error;
  }

  const meeting = await getMeeting(id);
  if (!meeting) notFound();

  const tab = parseTab(tabParam);

  const canUpdate = can(user.role, meetingsPermissions, "update");
  const canApprove = can(user.role, meetingsPermissions, "approve");
  const canDelete = can(user.role, meetingsPermissions, "delete");
  const contentEditable =
    meeting.status === "PLANNED" || meeting.status === "HELD";
  const canUpload = canUpdate; // files kapsamı: her durumda update yetkisi yeter
  const canDeleteFiles = meeting.status === "APPROVED" ? canDelete : canUpdate;

  const canViewMembers = can(user.role, membersPermissions, "view");
  const [userOptions, memberOptions, maxUploadMb] = await Promise.all([
    listActiveUserOptions(),
    // Üye seçimi yalnızca katılımcı sekmesinde ve üyeleri görebilene yüklenir.
    tab === "katilimcilar" && canViewMembers && contentEditable && canUpdate
      ? listMemberOptions()
      : Promise.resolve([]),
    Promise.resolve(getEnv().MAX_UPLOAD_MB),
  ]);

  // Gizli oylama (RFC-004): yalnız meetings.update yetkisi olan görür; oylar ve kimlikler hiç dönmez.
  const votes = canUpdate ? await listVotes(meeting.id) : [];

  const tabs: { key: TabKey; label: string; badge?: number }[] = [
    { key: "genel", label: t("tabGeneralShort") },
    {
      key: "gundem",
      label: t("tabAgendaShort"),
      badge: meeting.agendaItems.length,
    },
    {
      key: "katilimcilar",
      label: t("tabAttendeesShort"),
      badge: meeting.attendees.length,
    },
    {
      key: "kararlar",
      label: t("tabDecisionsShort"),
      badge: meeting.decisions.length,
    },
    { key: "oylama", label: t("tabVotesShort"), badge: votes.filter((vote) => vote.status === "OPEN").length },
    {
      key: "gorevler",
      label: t("tabTasksShort"),
      badge: meeting.actionItems.filter((item) => item.status === "OPEN")
        .length,
    },
    { key: "ekler", label: t("tabFilesShort"), badge: meeting.files.length },
  ];

  const timeText =
    meeting.startTime && meeting.endTime
      ? `${meeting.startTime}–${meeting.endTime}`
      : (meeting.startTime ?? "-");

  // Kampanyalar etkin ve yetki varsa: katılımcılara duyuru sihirbazı bu toplantıyla açılır.
  const [announceHref, usableModules] = await Promise.all([
    campaignShortcutHref(
      user.role,
      "meetings:attendees",
      { meeting: meetingLabel(meeting) },
    ),
    listUsableModuleKeys(),
  ]);
  const documentsUsable = usableModules.includes("documents");

  return (
    <div>
      <PageHeader
        title={`${meeting.meetingNumber} — ${meeting.title}`}
        description={`${tType(meeting.type)} · ${formatDate(meeting.meetingDate)}${meeting.startTime ? ` · ${timeText}` : ""}${meeting.location ? ` · ${meeting.location}` : ""}`}
        actions={
          <>
            {canUpdate && contentEditable ? (
              <LinkButton
                href={`/toplantilar/${meeting.id}?duzenle`}
                color="default"
                variant="bordered"
                startIcon={<Pencil className="h-4 w-4" />}
              >
                {tCommon("edit")}
              </LinkButton>
            ) : null}
            {announceHref ? (
              <LinkButton
                href={announceHref}
                color="default"
                variant="bordered"
                startIcon={<Megaphone className="h-4 w-4" />}
              >
                {tCampaign("announce")}
              </LinkButton>
            ) : null}
            <StatusMenu
              meetingId={meeting.id}
              meetingNumber={meeting.meetingNumber}
              status={meeting.status}
              canUpdate={canUpdate}
              canApprove={canApprove}
              quorumReached={meeting.quorum.reached}
              quorumRequired={meeting.quorumRequired}
            />
            {/* KARAR: PDF yeni sekmede açılır; LinkButton target desteklemediği
                için (paylaşılan bileşen değişikliği yasak) düz <a> kullanılır. */}
            <a
              href={`/api/meetings/${meeting.id}/invitation-pdf`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-md border border-ink-300 bg-ink-50 px-4 py-1.5 text-sm font-medium transition-colors hover:bg-ink-100"
            >
              <FileText className="h-4 w-4" aria-hidden />
              {tActions("invitationPdf")}
            </a>
            <a
              href={`/api/meetings/${meeting.id}/minutes-pdf`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-md border border-ink-300 bg-ink-50 px-4 py-1.5 text-sm font-medium transition-colors hover:bg-ink-100"
            >
              <FileText className="h-4 w-4" aria-hidden />
              {tActions("minutesPdf")}
            </a>
            {meeting.status === "APPROVED" && documentsUsable ? (
              <ArchiveMinutesButton
                meetingId={meeting.id}
                archivedDocumentId={meeting.archivedDocumentId}
                canUpdate={canUpdate && can(user.role, documentsPermissions, "create")}
              />
            ) : null}
            {canDelete && meeting.status !== "APPROVED" ? (
              <DeleteMeetingButton
                meetingId={meeting.id}
                meetingNumber={meeting.meetingNumber}
              />
            ) : null}
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <StatusBadge status={meeting.status} />
        <TypeBadge type={meeting.type} />
        {(() => {
          const notice = evaluateInvitationNoticePeriod({
            meetingType: meeting.type,
            meetingDate: meeting.meetingDate,
            invitationSentAt: meeting.invitationSentAt,
          });
          if (notice.status === "compliant" && notice.actualDays !== null) {
            return (
              <span className="rounded-md bg-success/10 px-2 py-0.5 text-xs font-medium text-success-700">
                {t("noticePeriod.compliant", {
                  actual: notice.actualDays,
                  required: notice.requiredDays,
                })}
              </span>
            );
          }
          if (notice.status === "short_notice" && notice.actualDays !== null) {
            return (
              <span className="rounded-md bg-warning/15 px-2 py-0.5 text-xs font-medium text-warning-700">
                {t("noticePeriod.shortNotice", {
                  actual: notice.actualDays,
                  required: notice.requiredDays,
                })}
              </span>
            );
          }
          return (
            <span className="rounded-md bg-ink-100 px-2 py-0.5 text-xs text-ink-600">
              {t("noticePeriod.notSent", { required: notice.requiredDays })}
            </span>
          );
        })()}
        {meeting.status !== "APPROVED" ? (
          <span className="text-xs text-ink-400">{t("draftNote")}</span>
        ) : (
          <span className="text-xs text-success-600">
            {t("approvedOn", {
              date: formatDate(meeting.approvedAt),
              by: meeting.approvedByLabel ?? "",
            })}
          </span>
        )}
      </div>

      <div className="mb-4 flex flex-wrap gap-1 border-b border-ink-200">
        {tabs.map((item) => {
          const isActive = item.key === tab;
          return (
            <a
              key={item.key}
              href={`/toplantilar/${meeting.id}?sekme=${item.key}`}
              className={`-mb-px border-b-2 px-3 py-2 text-sm ${
                isActive
                  ? "border-accent font-medium text-accent"
                  : "border-transparent text-ink-500 hover:text-foreground"
              }`}
            >
              {item.label}
              {item.badge !== undefined && item.badge > 0 ? (
                <span className="ml-1 text-xs text-ink-400">
                  ({item.badge})
                </span>
              ) : null}
            </a>
          );
        })}
      </div>

      {tab === "genel" ? (
        <div className="flex max-w-3xl flex-col gap-4">
          <QuorumBanner quorum={meeting.quorum} />
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            <InfoItem label={t("fieldNumber")} value={meeting.meetingNumber} />
            <InfoItem label={t("fieldType")} value={tType(meeting.type)} />
            <InfoItem
              label={t("fieldStatus")}
              value={tStatus(meeting.status)}
            />
            <InfoItem
              label={t("fieldDate")}
              value={formatDate(meeting.meetingDate)}
            />
            <InfoItem label={t("fieldTime")} value={timeText} />
            <InfoItem
              label={t("fieldLocation")}
              value={meeting.location ?? "-"}
            />
            <InfoItem
              label={t("fieldQuorum")}
              value={
                meeting.quorumRequired !== null
                  ? t("quorumValueShort", {
                      required: meeting.quorumRequired,
                      present: meeting.quorum.presentCount,
                    })
                  : t("notSpecified")
              }
            />
            <InfoItem label={t("recordedBy")} value={meeting.createdByLabel} />
            <InfoItem
              label={t("createdAt")}
              value={formatDateTime(meeting.createdAt)}
            />
            <InfoItem
              label={t("updatedAt")}
              value={formatDateTime(meeting.updatedAt)}
            />
          </dl>
          {meeting.description ? (
            <div>
              <p className="text-xs font-medium text-ink-500">
                {t("fieldDescription")}
              </p>
              <p className="whitespace-pre-wrap text-sm">
                {meeting.description}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === "gundem" ? (
        <AgendaTab
          meetingId={meeting.id}
          items={meeting.agendaItems}
          decisions={meeting.decisions}
          editable={contentEditable && canUpdate}
          canDecide={canUpdate}
        />
      ) : null}

      {tab === "katilimcilar" ? (
        <AttendeesTab
          meetingId={meeting.id}
          attendees={meeting.attendees}
          quorum={meeting.quorum}
          userOptions={userOptions}
          memberOptions={memberOptions}
          canViewMembers={canViewMembers}
          editable={contentEditable && canUpdate}
        />
      ) : null}

      {tab === "kararlar" ? (
        <DecisionsTab
          meetingId={meeting.id}
          decisions={meeting.decisions}
          agendaItems={meeting.agendaItems}
          editable={contentEditable && canUpdate}
          presetAgendaItemId={agendaPreset ?? null}
        />
      ) : null}

      {tab === "oylama" && canUpdate ? (
        <VotesTab
          meetingId={meeting.id}
          votes={votes}
          present={meeting.attendees
            .filter((attendee) => attendee.memberId && attendee.attendance === "PRESENT")
            .map((attendee) => ({
              memberId: attendee.memberId as string,
              name: attendee.name,
              weight:
                1 +
                meeting.attendees.filter(
                  (other) =>
                    other.proxyToAttendeeId === attendee.id &&
                    other.attendance !== "PRESENT",
                ).length,
            }))}
          agendaItems={meeting.agendaItems.map((item) => ({ id: item.id, position: item.position, title: item.title }))}
          editable={contentEditable}
        />
      ) : null}

      {tab === "gorevler" ? (
        <ActionItemsTab
          meetingId={meeting.id}
          actionItems={meeting.actionItems}
          decisions={meeting.decisions.map((decision) => ({
            id: decision.id,
            decisionNumber: decision.decisionNumber,
          }))}
          attendeeOptions={meeting.attendees.map((attendee) => ({
            id: attendee.id,
            userId: attendee.userId,
            label: attendee.name,
          }))}
          contentEditable={canUpdate}
        />
      ) : null}

      {tab === "ekler" ? (
        <FilesTab
          meetingId={meeting.id}
          files={meeting.files}
          canUpload={canUpload}
          canDeleteFiles={canDeleteFiles}
          maxMb={maxUploadMb}
          allowedExtensions={MEETING_ALLOWED_EXTENSIONS}
        />
      ) : null}
      {canUpdate && editOpen ? <MeetingEditView id={meeting.id} /> : null}
    </div>
  );
}

function InfoItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-ink-500">{label}</dt>
      <dd className="text-sm">{value}</dd>
    </div>
  );
}
