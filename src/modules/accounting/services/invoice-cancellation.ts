import "server-only";

import type { Prisma } from "@prisma/client";

import { ActionError } from "@/modules/auth/server";

import { isYearLocked } from "./booking-guards";
import { allocateInvoiceNumber } from "./invoice-number";
import { INVOICE_SOURCE } from "./invoice-payment-service";
import { reverseSourcedBooking } from "./sourced-bookings";

/** İptal faturası (Stornorechnung): aynı alıcı ve kalemler, yeni ST- numarası, orijinale bağlı. */
async function createCreditNote(tx: Prisma.TransactionClient, invoiceId: string, reason: string, actor: { id: string; label: string }) {
  const original = await tx.accountingInvoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { lines: { orderBy: { position: "asc" } } } });
  const now = new Date();
  const year = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric" }).format(now));
  const allocated = await allocateInvoiceNumber(tx, "CREDIT_NOTE", year);
  await tx.accountingInvoice.create({
    data: {
      kind: "CREDIT_NOTE",
      status: "ISSUED",
      number: allocated.number,
      year,
      sequence: allocated.sequence,
      issueDate: new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(now)}T00:00:00Z`),
      serviceDate: original.serviceDate,
      recipientName: original.recipientName,
      recipientAddress: original.recipientAddress,
      recipientEmail: original.recipientEmail,
      subject: original.subject,
      introText: reason,
      footerText: original.footerText,
      taxNote: original.taxNote,
      netCents: original.netCents,
      taxCents: original.taxCents,
      grossCents: original.grossCents,
      categoryId: original.categoryId,
      buyerReference: original.buyerReference,
      contactId: original.contactId,
      correctsInvoiceId: original.id,
      issuedAt: now,
      createdById: actor.id,
      createdByLabel: actor.label,
      lines: { create: original.lines.map((line) => ({ position: line.position, description: line.description, quantity: line.quantity, unit: line.unit, unitPriceCents: line.unitPriceCents, taxRate: line.taxRate, totalCents: line.totalCents })) },
    },
  });
}

export async function cancelIssuedInvoice(
  tx: Prisma.TransactionClient,
  invoiceId: string,
  reason: string,
  actor: { id: string; label: string },
) {
  await tx.$queryRaw`SELECT id FROM "AccountingInvoice" WHERE id = ${invoiceId} FOR UPDATE`;
  const invoice = await tx.accountingInvoice.findUnique({ where: { id: invoiceId } });
  if (!invoice) throw new ActionError("accounting.invoices.errors.notFound");
  if (invoice.status === "DRAFT" || invoice.status === "CANCELLED" || invoice.kind === "CREDIT_NOTE") {
    throw new ActionError("accounting.invoices.errors.cannotCancel");
  }
  const currentYear = Number(new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "Europe/Berlin" }).format());
  if (invoice.kind === "INVOICE" && invoice.number && await isYearLocked(currentYear, tx)) {
    throw new ActionError("accounting.errors.yearLocked", undefined, { year: currentYear });
  }
  if (invoice.status === "PAID" || invoice.paidCents > 0) {
    await reverseSourcedBooking({ tx, actor, sourceType: INVOICE_SOURCE, sourceId: invoice.id, reason });
  }
  await tx.accountingInvoice.update({
    where: { id: invoice.id },
    data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: reason },
  });
  if (invoice.kind === "INVOICE" && invoice.number) await createCreditNote(tx, invoice.id, reason, actor);
}
