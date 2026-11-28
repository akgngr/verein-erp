import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";

import { getDb } from "@/shared/db";
import { removeFile, saveFile } from "@/shared/files";
import type { MailMessage } from "@/modules/mail/server";

import { previewAnnualReceiptMail, sendAnnualReceiptMail } from "@/modules/donations/services/bulk-receipt-mail";

test("annual receipts are claimed once and each approved address receives only its own stored PDF", {
  skip: !process.env.DATABASE_URL || !process.env.AUTH_SECRET,
}, async () => {
  const db = getDb();
  const id = randomUUID();
  const year = 2167;
  const paths = [`test/${id}-a.pdf`, `test/${id}-b.pdf`];
  const documents = [Buffer.from("%PDF-first"), Buffer.from("%PDF-second")];
  const donorIds = [`${id}-a`, `${id}-b`, `${id}-c`];
  const addresses = [`${id}-a@example.test`, `${id}-b@example.test`, null];
  const copy = { subject: "Receipt", text: "See attached." };
  const delivered: MailMessage[] = [];
  const send = async (messages: MailMessage[]) => {
    delivered.push(...messages);
    return messages.map(() => ({ ok: true as const, logId: id, messageId: id }));
  };

  try {
    for (let index = 0; index < paths.length; index += 1) await saveFile(paths[index], documents[index]);
    for (let index = 0; index < donorIds.length; index += 1) {
      await db.donor.create({
        data: {
          id: donorIds[index], donorNumber: Number.parseInt(id.slice(0, 6), 16) * 10 + index,
          type: "PERSON", firstName: "A", lastName: "Donor", email: addresses[index], createdById: id, createdByLabel: "Test",
        },
      });
      const document = documents[index];
      await db.zuwendungConfirmation.create({
        data: {
          confirmationNumber: `ZB-${id}-${index}`, year: year + 1, sequence: index + 200, kind: "COLLECTIVE", content: "DONATION",
          donorId: donorIds[index], recipientName: "A Donor", recipientStreet: "Test", recipientPostalCode: "00000", recipientCity: "Test",
          periodFrom: new Date(Date.UTC(year, 0, 1)), periodTo: new Date(Date.UTC(year, 11, 31)),
          totalAmount: 10, amountInWords: "zehn", waivedReimbursement: false, issuerSnapshot: {}, templateVersion: "test",
          issuedPlace: "Test", issuedById: id, issuedByLabel: "Test",
          pdfStoragePath: paths[index], pdfSha256: document ? createHash("sha256").update(document).digest("hex") : null, pdfSize: document?.length,
        },
      });
    }

    assert.deepEqual(await previewAnnualReceiptMail(year), { ready: 2, sent: 0, noEmail: 1, unavailable: 0, inProgress: 0 });
    await Promise.all([sendAnnualReceiptMail(year, false, copy, send), sendAnnualReceiptMail(year, false, copy, send)]);
    assert.equal(delivered.length, 2);
    for (let index = 0; index < documents.length; index += 1) {
      assert.deepEqual(delivered.find((mail) => mail.to === addresses[index])?.attachments?.[0].content, documents[index]);
    }
    assert.equal((await sendAnnualReceiptMail(year, false, copy, send)).sent, 0);
    assert.equal((await sendAnnualReceiptMail(year, true, copy, send)).sent, 2);
    assert.equal((await previewAnnualReceiptMail(year)).sent, 2);
  } finally {
    // Remove only this test's synthetic receipts in the disposable test database.
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL session_replication_role = replica`;
      await tx.zuwendungConfirmation.deleteMany({ where: { issuedById: id } });
      await tx.donor.deleteMany({ where: { id: { in: donorIds } } });
    });
    for (const path of paths) await removeFile(path);
    await db.$disconnect();
  }
});
