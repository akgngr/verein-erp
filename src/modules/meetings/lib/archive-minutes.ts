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
 * #670 review: arşivleme toplantı başına atomik olarak sahiplenilir. `archivedDocumentId` şu durumlardan birini taşır:
 * - `null`: arşivlenmedi;
 * - `pending:<epochMs>` veya `pending:<epochMs>:<belgeId>`: arşivleme sürüyor (belge kimliği, önceki denemede
 *   kaydedilmiş ama PDF'i saklanamamış belgeyi taşır);
 * - `retry:<belgeId>`: kayıt açıldı ama PDF saklanamadı; yeniden denemede AYNI kayıt numarası kullanılır (#671 P2);
 * - başka her değer: arşiv belgesinin kimliği.
 * Yarıda kalan (çöken) bir sahiplenme ARCHIVE_CLAIM_TTL_MS sonra yeniden alınabilir.
 */
export const ARCHIVE_CLAIM_PREFIX = "pending:";
export const ARCHIVE_RETRY_PREFIX = "retry:";
export const ARCHIVE_CLAIM_TTL_MS = 10 * 60 * 1000;

export function makeArchiveClaim(now: Date, retryDocumentId?: string | null): string {
  return `${ARCHIVE_CLAIM_PREFIX}${now.getTime()}${retryDocumentId ? `:${retryDocumentId}` : ""}`;
}

export function makeArchiveRetry(documentId: string): string {
  return `${ARCHIVE_RETRY_PREFIX}${documentId}`;
}

export function isArchiveClaim(value: string | null | undefined): value is string {
  return typeof value === "string" && value.startsWith(ARCHIVE_CLAIM_PREFIX);
}

export function isArchiveRetry(value: string | null | undefined): value is string {
  return typeof value === "string" && value.startsWith(ARCHIVE_RETRY_PREFIX);
}

/** Tamamlanmış bir arşiv mi (sürmekte olan sahiplenme veya yeniden deneme bekleyen kayıt değil)? */
export function isFinalArchive(value: string | null | undefined): value is string {
  return typeof value === "string" && value.length > 0 && !isArchiveClaim(value) && !isArchiveRetry(value);
}

export function isStaleArchiveClaim(value: string | null | undefined, now: Date): boolean {
  if (!isArchiveClaim(value)) return false;
  const startedAt = Number(value.slice(ARCHIVE_CLAIM_PREFIX.length).split(":")[0]);
  return !Number.isFinite(startedAt) || now.getTime() - startedAt > ARCHIVE_CLAIM_TTL_MS;
}

/** Yeniden kullanılacak (PDF'i saklanamamış) kayıt: `retry:<id>` veya `pending:<ms>:<id>`. */
export function retryDocumentIdOf(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  if (value.startsWith(ARCHIVE_RETRY_PREFIX)) return value.slice(ARCHIVE_RETRY_PREFIX.length) || null;
  if (value.startsWith(ARCHIVE_CLAIM_PREFIX)) return value.slice(ARCHIVE_CLAIM_PREFIX.length).split(":")[1] || null;
  return null;
}

/** Bu değer yeni bir arşivleme tarafından sahiplenilebilir mi? */
export function isClaimableArchiveState(value: string | null | undefined, now: Date): boolean {
  return value === null || value === undefined || isArchiveRetry(value) || isStaleArchiveClaim(value, now);
}

/** Arayüz ve sorgular için: yalnız tamamlanmış arşiv "arşivlenmiş" sayılır. */
export function publicArchivedDocumentId(value: string | null | undefined): string | null {
  return isFinalArchive(value) ? value : null;
}
