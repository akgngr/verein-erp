import { getLocale, getTranslations } from "next-intl/server";
import {
  Calendar,
  Clock,
  MapPin,
  Video,
  ArrowLeft,
  Users,
  FileSpreadsheet,
  Megaphone,
} from "lucide-react";
import { notFound } from "next/navigation";
import { PageHeader } from "@/shared/components/ui/page-header";
import { LinkButton } from "@/shared/components/ui/link-button";
import { ForbiddenError, requirePermission } from "@/modules/auth/server";
import { AccessDenied } from "@/shared/components/ui/access-denied";
import { can } from "@/shared/permissions/define";
import { eventsPermissions } from "../permissions";
import { campaignShortcutHref } from "@/modules/mailings/server";
import { getDb } from "@/shared/db";
import { accountingPermissions } from "@/modules/accounting";
import { PublicRegistrationAdmin } from "../components/public-registration-admin";
import { getEventById } from "../queries/get-event";
import { eventLabel } from "../recipients";
import { AttendeeList, type AttendeeMemberOption } from "../components/attendee-list";
import { EVENT_TYPES, EVENT_STATUSES } from "../constants";
import {
  calculateCapacityRatio,
  formatDateTimeTr,
} from "../helpers/event-helpers";

interface EventDetailViewProps {
  eventId: string;
}

/**
 * Üye seçici: yalnız katılımcı yönetebilen kullanıcıya (#584). Etkinlik modülü üyeler modülünü bildirdiği
 * `members: read` erişimiyle okur (recipients.ts ile aynı yol); okunamazsa seçici gizlenir, misafir kaydı sürer.
 */
async function loadMemberOptions(canManage: boolean): Promise<AttendeeMemberOption[]> {
  if (!canManage) return [];
  try {
    const { listMemberOptions } = await import("@/modules/members/server");
    return await listMemberOptions();
  } catch {
    return [];
  }
}

export async function EventDetailView({ eventId }: EventDetailViewProps) {
  // #584: Katılımcı adları ve iletişim bilgileri yalnız events.view yetkisiyle görünür.
  let user;
  try {
    user = await requirePermission(eventsPermissions, "view");
  } catch (error) {
    if (error instanceof ForbiddenError) return <AccessDenied />;
    throw error;
  }
  const canManage = can(user.role, eventsPermissions, "update");
  const tStatus = await getTranslations("events.status");
  const tTypes = await getTranslations("events.types");
  const tDetail = await getTranslations("events.detailView");
  const tEvents = await getTranslations("events");
  const event = await getEventById(eventId);
  const locale = await getLocale();

  if (!event) {
    notFound();
  }

  // Kampanyalar etkin ve yetki varsa: katılımcılara duyuru sihirbazı bu etkinlikle açılır.
  const announceHref = await campaignShortcutHref(user.role, "events:attendees", {
    event: eventLabel(event),
  });
  const [memberOptions, registrationSettings, waitlisted, ticketCategories] = await Promise.all([
    loadMemberOptions(canManage),
    canManage ? getDb().event.findUnique({
      where: { id: eventId },
      select: { publicRegistrationEnabled: true, publicRegistrationQuestionTr: true, publicRegistrationQuestionDe: true, ticketRefundHoursBeforeStart: true, ticketTypes: { where: { enabled: true }, select: { id: true, name: true } } },
    }) : null,
    canManage ? getDb().eventPublicRegistration.count({ where: { eventId, status: "WAITLISTED", expiresAt: { gt: new Date() } } }) : 0,
    canManage && can(user.role, accountingPermissions, "create")
      ? import("@/modules/accounting/server").then(({ listActiveCategoryOptions }) => listActiveCategoryOptions("INCOME"))
      : [],
  ]);

  const typeMeta = EVENT_TYPES.find((t) => t.value === event.type);
  const statusMeta = EVENT_STATUSES.find((s) => s.value === event.status);
  const capacityRatio = calculateCapacityRatio(
    event.registeredCount,
    event.capacity,
  );

  return (
    <div className="space-y-6">
      <div>
        <div className="mb-2">
          <LinkButton
            href="/events"
            variant="light"
            size="sm"
            color="default"
            startIcon={<ArrowLeft className="h-4 w-4" />}
          >
            {tEvents("backToList")}
          </LinkButton>
        </div>

        <PageHeader
          title={event.title}
          description={`${typeMeta ? tTypes(typeMeta.value) : event.type} · ${formatDateTimeTr(event.startDate, locale)}${
            event.isOnline
              ? " · Online"
              : event.location
                ? ` · ${event.location}`
                : ""
          }`}
          actions={
            <div className="flex items-center gap-2">
              {announceHref ? (
                <LinkButton
                  href={announceHref}
                  color="default"
                  variant="bordered"
                  startIcon={<Megaphone className="h-4 w-4" />}
                >
                  {tEvents("announce")}
                </LinkButton>
              ) : null}
              <a
                href="/api/events/export"
                className="inline-flex items-center gap-1.5 rounded-lg border border-ink-300 bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-ink-100 shadow-xs"
              >
                <FileSpreadsheet className="h-4 w-4 text-success" />
                {tEvents("export.button")}
              </a>
            </div>
          }
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 -mt-4 mb-2">
        <span className="inline-flex items-center rounded-lg bg-ink-100 px-2.5 py-1 text-xs font-medium text-foreground">
          {typeMeta ? tTypes(typeMeta.value) : event.type}
        </span>
        <span
          className={`inline-flex items-center rounded-lg px-2.5 py-1 text-xs font-medium border ${
            event.status === "PUBLISHED"
              ? "bg-success-50 text-success-700 border-success-200"
              : event.status === "DRAFT"
                ? "bg-warning-50 text-warning-700 border-warning-200"
                : event.status === "CANCELLED"
                  ? "bg-danger-50 text-danger-700 border-danger-200"
                  : "bg-ink-100 text-ink-700 border-ink-200"
          }`}
        >
          {statusMeta ? tStatus(statusMeta.value) : event.status}
        </span>
        {event.isPast && (
          <span className="text-xs text-ink-400 flex items-center gap-1">
            <Clock className="h-3 w-3" /> Bu etkinlik tamamlanmış / geçmiş
            tarihlidir.
          </span>
        )}
      </div>

      {registrationSettings && <PublicRegistrationAdmin
        eventId={eventId}
        enabled={registrationSettings.publicRegistrationEnabled}
        questionTr={registrationSettings.publicRegistrationQuestionTr}
        questionDe={registrationSettings.publicRegistrationQuestionDe}
        waitlisted={waitlisted}
        tickets={registrationSettings.ticketTypes}
        refundHoursBeforeStart={registrationSettings.ticketRefundHoursBeforeStart}
        ticketCategories={ticketCategories}
      />}

      {/* Bilgi Kartları */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-4 rounded-lg border border-ink-200 bg-surface shadow-xs flex flex-col gap-2">
          <span className="text-xs text-ink-500 font-medium flex items-center gap-1.5">
            <Calendar className="h-4 w-4 text-accent" />
            {tDetail("dateTime")}
          </span>
          <span className="text-sm font-semibold text-foreground">
            {formatDateTimeTr(event.startDate, locale)}
          </span>
          {event.endDate && (
            <span className="text-xs text-ink-400 flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {tDetail("endLine", {
                date: formatDateTimeTr(event.endDate, locale),
              })}
            </span>
          )}
        </div>

        <div className="p-4 rounded-lg border border-ink-200 bg-surface shadow-xs flex flex-col gap-2">
          <span className="text-xs text-ink-500 font-medium flex items-center gap-1.5">
            {event.isOnline ? (
              <Video className="h-4 w-4 text-accent" />
            ) : (
              <MapPin className="h-4 w-4 text-accent" />
            )}
            Konum / Bağlantı
          </span>
          {event.isOnline ? (
            event.onlineUrl && /^https?:\/\//i.test(event.onlineUrl) ? (
              <a
                href={event.onlineUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm text-accent underline truncate font-medium"
              >
                {event.onlineUrl}
              </a>
            ) : (
              <span className="text-sm text-foreground font-medium">
                {tDetail("onlineMeeting")}
              </span>
            )
          ) : (
            <span className="text-sm font-semibold text-foreground truncate">
              {event.location || "Fiziksel konum belirtilmemiş"}
            </span>
          )}
        </div>

        <div className="p-4 rounded-lg border border-ink-200 bg-surface shadow-xs flex flex-col gap-2">
          <span className="text-xs text-ink-500 font-medium flex items-center gap-1.5">
            <Users className="h-4 w-4 text-accent" />
            {tDetail("capacityStatus")}
          </span>
          <div className="flex items-center justify-between text-sm font-semibold">
            <span>{event.registeredCount} Kayıtlı Katılımcı</span>
            <span className="text-ink-400 text-xs">
              {event.capacity
                ? tDetail("capacityCount", { count: event.capacity })
                : tDetail("unlimited")}
            </span>
          </div>
          {event.capacity && (
            <div className="w-full bg-ink-100 rounded-full h-2 overflow-hidden mt-1">
              <div
                className={`h-full transition-all rounded-full ${
                  capacityRatio >= 100 ? "bg-danger" : "bg-accent"
                }`}
                style={{ width: `${capacityRatio}%` }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Açıklama */}
      {event.description && (
        <div className="p-4 rounded-lg border border-ink-200 bg-surface shadow-xs">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-500 mb-2">
            {tDetail("description")}
          </h3>
          <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">
            {event.description}
          </p>
        </div>
      )}

      {/* Katılımcı Listesi */}
      <div className="p-5 rounded-lg border border-ink-200 bg-surface shadow-xs">
        <AttendeeList
          eventId={event.id}
          capacity={event.capacity}
          attendees={event.attendees}
          memberOptions={memberOptions}
          canManage={canManage}
        />
      </div>
    </div>
  );
}
