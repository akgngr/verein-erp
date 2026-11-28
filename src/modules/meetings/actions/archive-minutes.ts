"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ActionError, createAction } from "@/modules/auth/server";
import { createDocumentWithFiles } from "@/modules/documents/server";
import { getOrganizationProfile } from "@/modules/organization/server";
import { listUsableModuleKeys } from "@/modules/system/automation";
import { getDb } from "@/shared/db";
import type { ActionResult } from "@/shared/types/action";

import { renderMinutesPdfBuffer } from "../handlers/export-minutes-pdf";
import { buildArchiveMinutesMetadata } from "../lib/archive-minutes";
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
      if (meeting.archivedDocumentId) {
        return { documentId: meeting.archivedDocumentId, alreadyArchived: true };
      }

      const [rendered, org] = await Promise.all([
        renderMinutesPdfBuffer(meeting.id, input.lang),
        getOrganizationProfile(),
      ]);
      if (!rendered) throw new ActionError("meetings.errors.meetingNotFound");

      const meta = buildArchiveMinutesMetadata({
        meetingNumber: meeting.meetingNumber,
        title: meeting.title,
        meetingDate: meeting.meetingDate,
        approvedAt: meeting.approvedAt,
        approvedByLabel: meeting.approvedByLabel,
        organizationName: org.name,
      });

      const created = await createDocumentWithFiles({
        direction: meta.direction,
        status: meta.status,
        documentDate: meta.documentDate,
        counterparty: meta.counterparty,
        subject: meta.subject,
        summary: meta.summary,
        referenceNumber: meta.referenceNumber,
        files: [
          {
            originalName: rendered.fileName,
            mimeType: "application/pdf",
            buffer: rendered.buffer,
          },
        ],
        actor: {
          id: user.id,
          label: user.name ?? user.email ?? user.id,
        },
        onDocumentCreated: async (doc) => {
          await db.meeting.update({
            where: { id: meeting.id },
            data: { archivedDocumentId: doc.id },
          });
        },
      });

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
