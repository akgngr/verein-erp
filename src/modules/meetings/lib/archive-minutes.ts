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
