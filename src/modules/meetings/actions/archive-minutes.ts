"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ActionError, createAction } from "@/modules/auth/server";
import { documentsPermissions } from "@/modules/documents";
import { addFilesToDocument, createDocumentWithFiles } from "@/modules/documents/server";
import { getOrganizationProfile } from "@/modules/organization/server";
import { listUsableModuleKeys } from "@/modules/system/automation";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { can } from "@/shared/permissions/define";
import type { ActionResult } from "@/shared/types/action";

import { renderMinutesPdfBuffer } from "../handlers/export-minutes-pdf";
import { buildArchiveMinutesMetadata, isClaimableArchiveState, isFinalArchive, makeArchiveClaim, makeArchiveRetry, retryDocumentIdOf } from "../lib/archive-minutes";
import { meetingsPermissions } from "../permissions";

const archiveMinutesSchema = z.object({
  meetingId: z.string().trim().min(1),
  lang: z.enum(["de", "tr"]).default("de"),
});

export async function archiveMinutesToDocumentsAction(
  input: unknown,
): Promise<ActionResult<{ documentId: string; registryNumber?: string; alreadyArchived: boolean }>> {
  const run = createAction({
    permission: { definition: meetingsPermissions, action: "update" },
    schema: archiveMinutesSchema,
    handler: async ({ input, user, audit }) => {
      // #670 review (P1): archiving creates a registered document, so documents:create is required as well.
      if (!can(user.role, documentsPermissions, "create")) {
        throw new ActionError("common.errors.forbidden");
      }
      const usable = await listUsableModuleKeys();
      if (!usable.includes("documents")) {
        throw new ActionError("meetings.errors.documentsOff");
      }

      const db = getDb();
      const meeting = await db.meeting.findFirst({
        where: { id: input.meetingId, deletedAt: null },
        select: {
          id: true,
          meetingNumber: true,
          title: true,
          meetingDate: true,
          status: true,
          approvedAt: true,
          approvedByLabel: true,
          archivedDocumentId: true,
        },
      });
      if (!meeting) throw new ActionError("meetings.errors.meetingNotFound");
      if (meeting.status !== "APPROVED") {
        throw new ActionError("meetings.errors.archiveRequiresApproved");
      }
      if (isFinalArchive(meeting.archivedDocumentId)) {
        return { documentId: meeting.archivedDocumentId, alreadyArchived: true };
      }

      // #670 review (P2): claim the meeting atomically so concurrent clicks cannot register two documents.
      const now = new Date();
      // #671 review (P2): a register entry whose PDF could not be stored earlier is reused on retry.
      const previous = meeting.archivedDocumentId;
      const retryDocumentId = retryDocumentIdOf(previous);
      const claim = makeArchiveClaim(now, retryDocumentId);
      const claimable = isClaimableArchiveState(previous, now) ? previous : null;
      const claimed = await db.meeting.updateMany({
        where: { id: meeting.id, archivedDocumentId: claimable },
        data: { archivedDocumentId: claim },
      });
      if (claimed.count !== 1) {
        const current = await db.meeting.findUnique({ where: { id: meeting.id }, select: { archivedDocumentId: true } });
        if (isFinalArchive(current?.archivedDocumentId)) {
          return { documentId: current.archivedDocumentId, alreadyArchived: true };
        }
        throw new ActionError("meetings.errors.archiveInProgress");
      }
      // Releasing restores the retry marker, so the already registered entry is not forgotten.
      const releaseClaim = (documentId: string | null = retryDocumentId) =>
        db.meeting.updateMany({
          where: { id: meeting.id, archivedDocumentId: claim },
          data: { archivedDocumentId: documentId ? makeArchiveRetry(documentId) : null },
        });

      let rendered: Awaited<ReturnType<typeof renderMinutesPdfBuffer>>;
      let org: Awaited<ReturnType<typeof getOrganizationProfile>>;
      try {
        [rendered, org] = await Promise.all([renderMinutesPdfBuffer(meeting.id, input.lang), getOrganizationProfile()]);
      } catch (error) {
        await releaseClaim();
        throw error;
      }
      if (!rendered) {
        await releaseClaim();
        throw new ActionError("meetings.errors.meetingNotFound");
      }
      // #670 review (P1): refuse before registering anything if the PDF could not be stored anyway.
      if (rendered.buffer.length > getEnv().MAX_UPLOAD_MB * 1024 * 1024) {
        await releaseClaim();
        throw new ActionError("meetings.errors.archiveTooLarge");
      }

      const meta = buildArchiveMinutesMetadata({
        meetingNumber: meeting.meetingNumber,
        title: meeting.title,
        meetingDate: meeting.meetingDate,
        approvedAt: meeting.approvedAt,
        approvedByLabel: meeting.approvedByLabel,
        organizationName: org.name,
      });

      const files = [{ originalName: rendered.fileName, mimeType: "application/pdf", buffer: rendered.buffer }];
      const actor = { id: user.id, label: user.name ?? user.email ?? user.id };
      let created: Awaited<ReturnType<typeof createDocumentWithFiles>>;
      try {
        const reused = retryDocumentId ? await addFilesToDocument({ documentId: retryDocumentId, files, actor }) : null;
        created =
          reused ??
          (await createDocumentWithFiles({
            direction: meta.direction,
            status: meta.status,
            documentDate: meta.documentDate,
            counterparty: meta.counterparty,
            subject: meta.subject,
            summary: meta.summary,
            referenceNumber: meta.referenceNumber,
            files,
            actor,
          }));
      } catch (error) {
        await releaseClaim();
        throw error;
      }
      // #670 review (P1): the meeting counts as archived only when the minutes PDF is actually stored.
      if (created.attachedCount !== 1) {
        await releaseClaim(created.id);
        await audit({
          action: "ARCHIVE_MINUTES_FAILED",
          entity: "Meeting",
          entityId: meeting.id,
          after: { meetingNumber: meeting.meetingNumber, documentId: created.id, registryNumber: created.registryNumber },
        });
        throw new ActionError("meetings.errors.archiveFailed");
      }
      await db.meeting.updateMany({ where: { id: meeting.id, archivedDocumentId: claim }, data: { archivedDocumentId: created.id } });

      await audit({
        action: "ARCHIVE_MINUTES",
        entity: "Meeting",
        entityId: meeting.id,
        after: {
          meetingNumber: meeting.meetingNumber,
          archivedDocumentId: created.id,
          registryNumber: created.registryNumber,
        },
      });

      revalidatePath(`/toplantilar/${meeting.id}`);
      return {
        documentId: created.id,
        registryNumber: created.registryNumber,
        alreadyArchived: false,
      };
    },
  });

  return run(input) as Promise<
    ActionResult<{ documentId: string; registryNumber?: string; alreadyArchived: boolean }>
  >;
}
