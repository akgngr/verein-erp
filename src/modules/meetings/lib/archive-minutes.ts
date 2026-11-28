/**
 * Pure helper for building the Evrak Kayıt (documents) payload when archiving approved meeting minutes (#589).
 */
export function buildArchiveMinutesMetadata(input: {
  meetingNumber: string;
  title: string;
  meetingDate: Date;
  approvedAt: Date | null;
  approvedByLabel: string | null;
  organizationName: string;
}) {
  return {
    direction: "OUTGOING" as const,
    status: "ARCHIVED" as const,
    documentDate: input.approvedAt ?? input.meetingDate,
    counterparty: input.organizationName.trim().slice(0, 200) || "—",
    subject: `${input.meetingNumber} — ${input.title}`.slice(0, 300),
    referenceNumber: input.meetingNumber.slice(0, 100),
    summary: input.approvedByLabel ? `${input.meetingNumber} (${input.approvedByLabel})` : input.meetingNumber,
  };
}

/**
 * #670 review: arşivleme toplantı başına atomik olarak sahiplenilir. `archivedDocumentId` geçici olarak
 * `pending:<epochMs>` değerini taşır; gerçek belge kimliği yalnız PDF başarıyla saklandıktan sonra yazılır.
 * Yarıda kalan (çöken) bir sahiplenme ARCHIVE_CLAIM_TTL_MS sonra yeniden alınabilir.
 */
export const ARCHIVE_CLAIM_PREFIX = "pending:";
export const ARCHIVE_CLAIM_TTL_MS = 10 * 60 * 1000;

export function makeArchiveClaim(now: Date): string {
  return `${ARCHIVE_CLAIM_PREFIX}${now.getTime()}`;
}

export function isArchiveClaim(value: string | null | undefined): value is string {
  return typeof value === "string" && value.startsWith(ARCHIVE_CLAIM_PREFIX);
}

export function isStaleArchiveClaim(value: string | null | undefined, now: Date): boolean {
  if (!isArchiveClaim(value)) return false;
  const startedAt = Number(value.slice(ARCHIVE_CLAIM_PREFIX.length));
  return !Number.isFinite(startedAt) || now.getTime() - startedAt > ARCHIVE_CLAIM_TTL_MS;
}

/** Arayüz ve sorgular için: sürmekte olan bir sahiplenme "arşivlenmiş" sayılmaz. */
export function publicArchivedDocumentId(value: string | null | undefined): string | null {
  return value && !isArchiveClaim(value) ? value : null;
}
