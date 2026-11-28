import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import type { Prisma } from "@prisma/client";
import { z } from "zod";

import type { MailMessage, MailSendResult } from "@/modules/mail/server";
import { getDb } from "@/shared/db";
import { resolveSafePath } from "@/shared/files";

const PAGE_SIZE = 100;
const SEND_CHUNK = 6;
const MAX_PDF_SIZE = 8 * 1024 * 1024;
const emailSchema = z.email().max(320);

function receiptScope(year: number): Prisma.ZuwendungConfirmationWhereInput {
  return {
    kind: "COLLECTIVE", content: "DONATION", status: "ISSUED",
    periodFrom: new Date(Date.UTC(year, 0, 1)), periodTo: new Date(Date.UTC(year, 11, 31)),
    donor: { is: { isAnonymized: false } },
  };
}

async function* receiptPages(year: number) {
  let cursor: string | undefined;
  for (;;) {
    const rows = await getDb().zuwendungConfirmation.findMany({
      where: { ...receiptScope(year), ...(cursor ? { id: { gt: cursor } } : {}) },
      orderBy: { id: "asc" }, take: PAGE_SIZE,
      select: {
        id: true, confirmationNumber: true, pdfStoragePath: true, pdfSha256: true, pdfSize: true,
        emailSentAt: true, emailClaimId: true, donor: { select: { email: true } },
      },
    });
    if (!rows.length) return;
    yield rows;
    if (rows.length < PAGE_SIZE) return;
    cursor = rows[rows.length - 1].id;
  }
}

export async function previewAnnualReceiptMail(year: number) {
  const counts = { ready: 0, sent: 0, noEmail: 0, unavailable: 0, inProgress: 0 };
  for await (const page of receiptPages(year)) {
    for (const row of page) {
      const email = emailSchema.safeParse(row.donor?.email?.trim());
      if (!email.success) counts.noEmail += 1;
      else if (!row.pdfStoragePath || !row.pdfSha256 || (row.pdfSize ?? 0) > MAX_PDF_SIZE) counts.unavailable += 1;
      else if (row.emailClaimId) counts.inProgress += 1;
      else if (row.emailSentAt) counts.sent += 1;
      else counts.ready += 1;
    }
  }
  return counts;
}

async function deliverReceiptMail(messages: MailMessage[]) {
  const { sendMailBatch } = await import("@/modules/mail/server");
  return sendMailBatch(messages);
}

export async function sendAnnualReceiptMail(
  year: number,
  resend: boolean,
  copy: Pick<MailMessage, "subject" | "text">,
  deliver: (messages: MailMessage[]) => Promise<MailSendResult[]> = deliverReceiptMail,
) {
  const db = getDb();
  const counts = { sent: 0, failed: 0, skipped: 0 };
  for await (const page of receiptPages(year)) {
    for (let offset = 0; offset < page.length; offset += SEND_CHUNK) {
      const messages: { id: string; claim: string; mail: MailMessage }[] = [];
      for (const row of page.slice(offset, offset + SEND_CHUNK)) {
        const email = emailSchema.safeParse(row.donor?.email?.trim());
        const wantsSend = Boolean(row.emailSentAt) === resend;
        if (!email.success || !wantsSend || row.emailClaimId) {
          counts.skipped += 1;
          continue;
        }
        let content: Buffer;
        try {
          if (!row.pdfStoragePath || !row.pdfSha256 || !/^[A-Za-z0-9_-]{1,100}$/.test(row.confirmationNumber)) throw new Error("PDF_MISSING");
          const path = resolveSafePath(row.pdfStoragePath);
          if ((await stat(path)).size > MAX_PDF_SIZE) throw new Error("PDF_TOO_LARGE");
          content = await readFile(path);
          if (content.length > MAX_PDF_SIZE || createHash("sha256").update(content).digest("hex") !== row.pdfSha256) throw new Error("PDF_INTEGRITY");
        } catch {
          counts.failed += 1;
          continue;
        }

        const claim = randomUUID();
        const claimed = await db.zuwendungConfirmation.updateMany({
          where: {
            ...receiptScope(year), id: row.id, emailClaimId: null, emailSentAt: row.emailSentAt,
            donor: { is: { isAnonymized: false, email: row.donor?.email } },
          },
          data: { emailClaimId: claim },
        });
        if (!claimed.count) {
          counts.skipped += 1;
          continue;
        }
        messages.push({
          id: row.id, claim,
          mail: {
            ...copy, to: email.data,
            attachments: [{ filename: `${row.confirmationNumber}.pdf`, content, contentType: "application/pdf" }],
            context: { module: "donations", reference: row.id },
          },
        });
      }
      if (!messages.length) continue;
      // Keep the claim if the mail service throws after SMTP may have accepted a message.
      const results = await deliver(messages.map(({ mail }) => mail)).catch(() => null);
      if (!results) {
        counts.failed += messages.length;
        continue;
      }
      await Promise.all(messages.map(async ({ id, claim }, index) => {
        const result = results[index];
        await db.zuwendungConfirmation.updateMany({
          where: { id, emailClaimId: claim },
          data: { emailClaimId: null, ...(result.ok ? { emailSentAt: new Date() } : {}) },
        });
        if (result.ok) counts.sent += 1;
        else counts.failed += 1;
      }));
    }
  }
  return counts;
}
