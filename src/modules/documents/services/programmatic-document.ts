import "server-only";

import path from "node:path";
import type { DeliveryMethod, DocumentDirection, DocumentStatus } from "@prisma/client";

import { writeAudit } from "@/shared/audit/write-audit";
import { emitAutomationEvent } from "@/shared/automation/emit";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { makeStoredName, removeFile, saveFile, validateUpload } from "@/shared/files";

import { documentRegisteredEvent } from "../automation";
import { ALLOWED_EXTENSIONS, DEFAULT_STATUS_BY_DIRECTION, MAX_FILES_PER_DOCUMENT } from "../constants";
import { allocateRegistryNumber, runWithRegistryRetry } from "./registry-number";
import { berlinYear } from "../utils";

export interface ProgrammaticDocumentFileInput {
  /** Caller's identity for the file (e.g. mail attachment ID), echoed in `attachedKeys` when stored. */
  key?: string;
  originalName: string;
  mimeType: string;
  buffer: Buffer | Uint8Array;
}

export interface CreateDocumentWithFilesInput {
  direction: DocumentDirection;
  documentDate: Date;
  counterparty: string;
  subject: string;
  summary?: string | null;
  referenceNumber?: string | null;
  deliveryMethod?: DeliveryMethod | null;
  status?: DocumentStatus;
  files?: ProgrammaticDocumentFileInput[];
  actor: { id: string; label: string };
  /**
   * Called right after the register entry is committed and before any fallible follow-up
   * (audit, file storage), so a caller can persist its link to the new document first.
   */
  onDocumentCreated?: (document: { id: string; registryNumber: string }) => Promise<void>;
}

export interface CreateDocumentWithFilesResult {
  id: string;
  registryNumber: string;
  attachedCount: number;
  skippedFiles: string[];
  /** `key` of every input file that was stored (files without a key are not listed). */
  attachedKeys: string[];
}

/** Pure input sanitizer shared with unit tests (enforces DB column bounds and safe fallbacks). */
export function normalizeProgrammaticDocumentInput(input: {
  counterparty: string;
  subject: string;
  summary?: string | null;
  referenceNumber?: string | null;
  documentDate: Date;
}) {
  const counterparty = input.counterparty.trim().slice(0, 200) || "—";
  const subject = input.subject.trim().slice(0, 200) || "—";
  const summary = input.summary?.trim() ? input.summary.trim().slice(0, 2000) : null;
  const referenceNumber = input.referenceNumber?.trim()
    ? input.referenceNumber.trim().slice(0, 100)
    : null;
  // Normalize to date-only UTC midnight so @db.Date matches manual document entries.
  const iso = input.documentDate.toISOString().slice(0, 10);
  const documentDate = new Date(`${iso}T00:00:00.000Z`);
  return { counterparty, subject, summary, referenceNumber, documentDate };
}

/**
 * Programmatically registers a Document (allocating GLN/GDN-YYYY-NNNN) and attaches
 * validated files into UPLOAD_DIR + DocumentFile. Intended for cross-module bridges
 * (e.g., Mail → Documents, Meetings minutes archival) after the caller has checked
 * module availability and `documents.create` permission.
 */
export async function createDocumentWithFiles(
  input: CreateDocumentWithFilesInput,
): Promise<CreateDocumentWithFilesResult> {
  const db = getDb();
  const normalized = normalizeProgrammaticDocumentInput(input);
  const status = input.status ?? DEFAULT_STATUS_BY_DIRECTION[input.direction];
  const registeredAt = new Date();
  const year = berlinYear(registeredAt);

  const created = await runWithRegistryRetry(() =>
    db.$transaction(async (tx) => {
      const { sequence, registryNumber } = await allocateRegistryNumber(
        tx,
        input.direction,
        year,
      );
      const document = await tx.document.create({
        data: {
          direction: input.direction,
          year,
          sequence,
          registryNumber,
          registeredAt,
          documentDate: normalized.documentDate,
          counterparty: normalized.counterparty,
          referenceNumber: normalized.referenceNumber,
          subject: normalized.subject,
          summary: normalized.summary,
          deliveryMethod: input.deliveryMethod ?? null,
          status,
          createdById: input.actor.id,
          createdByLabel: input.actor.label,
          updatedById: input.actor.id,
          updatedByLabel: input.actor.label,
        },
      });
      await emitAutomationEvent(
        documentRegisteredEvent,
        {
          documentId: document.id,
          direction: document.direction,
          hasDueDate: false,
        },
        tx,
      );
      return document;
    }),
  );

  await input.onDocumentCreated?.({ id: created.id, registryNumber: created.registryNumber });

  await writeAudit({
    userId: input.actor.id,
    userLabel: input.actor.label,
    action: "CREATE",
    entity: "Document",
    entityId: created.id,
    after: {
      registryNumber: created.registryNumber,
      direction: created.direction,
      status: created.status,
      deliveryMethod: created.deliveryMethod,
    },
  });

  const attached = await storeDocumentFiles(
    { id: created.id, year: created.year, registryNumber: created.registryNumber },
    input.files ?? [],
    input.actor,
  );

  return {
    id: created.id,
    registryNumber: created.registryNumber,
    ...attached,
  };
}

async function storeDocumentFiles(
  document: { id: string; year: number; registryNumber: string },
  files: ProgrammaticDocumentFileInput[],
  actor: { id: string; label: string },
  alreadyAttached = 0,
): Promise<Pick<CreateDocumentWithFilesResult, "attachedCount" | "skippedFiles" | "attachedKeys">> {
  const db = getDb();
  const maxBytes = getEnv().MAX_UPLOAD_MB * 1024 * 1024;
  const skippedFiles: string[] = [];
  const attachedKeys: string[] = [];
  let attachedCount = 0;
  const capacity = MAX_FILES_PER_DOCUMENT - alreadyAttached;

  for (const file of files) {
    if (attachedCount >= capacity) {
      skippedFiles.push(file.originalName);
      continue;
    }
    const buf = Buffer.isBuffer(file.buffer) ? file.buffer : Buffer.from(file.buffer);
    const validation = validateUpload({
      file: {
        originalName: file.originalName,
        declaredMime: file.mimeType,
        size: buf.length,
        head: buf.subarray(0, 64),
      },
      allowedExtensions: ALLOWED_EXTENSIONS,
      maxBytes,
    });
    if (!validation.ok) {
      skippedFiles.push(file.originalName);
      continue;
    }

    const storedName = makeStoredName(validation.file.extension);
    const storagePath = path.posix.join(String(document.year), document.id, storedName);
    let saved;
    try {
      await saveFile(storagePath, buf);
      saved = await db.documentFile.create({
        data: {
          documentId: document.id,
          originalName: validation.file.originalName,
          storedName,
          storagePath,
          mimeType: validation.file.mimeType,
          size: validation.file.size,
          uploadedById: actor.id,
          uploadedByLabel: actor.label,
        },
      });
    } catch (error) {
      // A file that cannot be stored is reported as skipped; the register entry already exists.
      await removeFile(storagePath).catch(() => undefined);
      console.error("[documents] attaching a programmatic file failed:", error instanceof Error ? error.message : error);
      skippedFiles.push(file.originalName);
      continue;
    }
    attachedCount += 1;
    if (file.key) attachedKeys.push(file.key);
    await writeAudit({
      userId: actor.id,
      userLabel: actor.label,
      action: "FILE_UPLOAD",
      entity: "DocumentFile",
      entityId: saved.id,
      after: {
        registryNumber: document.registryNumber,
        size: saved.size,
      },
    });
  }

  return { attachedCount, skippedFiles, attachedKeys };
}

/**
 * Attaches files to an existing, not deleted register entry (e.g. a retry after file storage failed in
 * `createDocumentWithFiles`), so a retry reuses the registry number instead of allocating a new one.
 * Returns null when the document no longer exists.
 */
export async function addFilesToDocument(input: {
  documentId: string;
  files: ProgrammaticDocumentFileInput[];
  actor: { id: string; label: string };
}): Promise<CreateDocumentWithFilesResult | null> {
  const document = await getDb().document.findFirst({
    where: { id: input.documentId, deletedAt: null },
    select: { id: true, year: true, registryNumber: true, _count: { select: { files: { where: { deletedAt: null } } } } },
  });
  if (!document) return null;
  const attached = await storeDocumentFiles(document, input.files, input.actor, document._count.files);
  return { id: document.id, registryNumber: document.registryNumber, ...attached };
}
