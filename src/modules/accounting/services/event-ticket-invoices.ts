import "server-only";

import type { Prisma } from "@prisma/client";

import { isYearLocked } from "./booking-guards";
import { calculateInvoiceTotals } from "./invoice-calc";
import { allocateInvoiceNumber } from "./invoice-number";
import { effectiveTaxRate, getTaxSettings, grossFromNet } from "./tax";

const ticketActor = { id: "events:public-ticket", label: "Event ticket registration" }; // i18n-ignore: system actor stored on the invoice

export async function quoteEventTicketPrices(
  tx: Prisma.TransactionClient,
  tickets: readonly { netPriceCents: number; taxRate: number }[],
) {
  const settings = await getTaxSettings(tx);
  return tickets.map((ticket) => grossFromNet(ticket.netPriceCents, effectiveTaxRate(ticket.taxRate, settings)).grossCents);
}

export async function issueEventTicketInvoice(tx: Prisma.TransactionClient, input: {
  recipient: { name: string; email: string; address: string };
  description: string;
  netPriceCents: number;
  taxRate: number;
  categoryId: string;
  expectedGrossCents: number;
  issueDate: Date;
  dueDate: Date;
}) {
  const year = input.issueDate.getUTCFullYear();
  if (await isYearLocked(year, tx)) throw new Error("accounting.errors.yearLocked");
  const category = await tx.accountingCategory.findFirst({
    where: { id: input.categoryId, isActive: true, direction: "INCOME" },
    select: { id: true },
  });
  if (!category || !Number.isSafeInteger(input.netPriceCents) || input.netPriceCents <= 0 || input.netPriceCents > 999_999_999) {
    throw new Error("accounting.errors.amountInvalid");
  }
  const { smallBusiness } = await getTaxSettings(tx);
  const taxRate = effectiveTaxRate(input.taxRate, { smallBusiness });
  const totals = calculateInvoiceTotals([{ quantity: 1, unitPriceCents: input.netPriceCents, taxRate }]);
  if (totals.grossCents !== input.expectedGrossCents) throw new Error("events.publicRegistration.invalidTicket");
  const { sequence, number } = await allocateInvoiceNumber(tx, "INVOICE", year);
  return tx.accountingInvoice.create({
    data: {
      kind: "INVOICE", status: "ISSUED", year, sequence, number,
      issueDate: input.issueDate, dueDate: input.dueDate, issuedAt: new Date(),
      recipientName: input.recipient.name, recipientEmail: input.recipient.email, recipientAddress: input.recipient.address,
      subject: input.description, categoryId: category.id,
      grossCents: totals.grossCents, netCents: totals.netCents, taxCents: totals.taxCents,
      createdById: ticketActor.id, createdByLabel: ticketActor.label,
      lines: {
        create: {
          position: 1, description: input.description, quantity: 1,
          unitPriceCents: input.netPriceCents, taxRate, totalCents: totals.lineTotals[0],
        },
      },
    },
    select: { id: true, number: true, grossCents: true },
  });
}

export function isTicketInvoiceSettled(invoice: { kind: string; status: string; paidCents: number; skontoCents: number; grossCents: number } | null) {
  return Boolean(invoice?.kind === "INVOICE" && invoice.status === "PAID" && invoice.grossCents > 0 &&
    invoice.paidCents + invoice.skontoCents >= invoice.grossCents);
}

export async function isEventTicketInvoicePaid(tx: Prisma.TransactionClient, invoiceId: string): Promise<boolean> {
  const invoice = await tx.accountingInvoice.findUnique({
    where: { id: invoiceId },
    select: { kind: true, status: true, paidCents: true, skontoCents: true, grossCents: true },
  });
  return isTicketInvoiceSettled(invoice);
}

export async function listEventTicketInvoiceOutcomes(tx: Prisma.TransactionClient, invoiceIds: string[]) {
  const invoices = await tx.accountingInvoice.findMany({
    where: { id: { in: invoiceIds }, kind: "INVOICE", status: { in: ["PAID", "CANCELLED"] } },
    select: { id: true, kind: true, status: true, paidCents: true, skontoCents: true, grossCents: true },
  });
  return {
    settled: new Set(invoices.filter(isTicketInvoiceSettled).map(({ id }) => id)),
    cancelled: new Set(invoices.filter(({ status }) => status === "CANCELLED").map(({ id }) => id)),
  };
}

export async function cancelEventTicketInvoice(tx: Prisma.TransactionClient, invoiceId: string) {
  await tx.$queryRaw`SELECT id FROM "AccountingInvoice" WHERE id = ${invoiceId} FOR UPDATE`;
  const source = await tx.accountingInvoice.findFirst({
    where: { id: invoiceId, createdById: ticketActor.id, kind: "INVOICE" },
    select: { id: true, status: true },
  });
  if (!source) throw new Error("accounting.invoices.errors.notFound");
  if (source.status === "CANCELLED") return;
  const { cancelIssuedInvoice } = await import("./invoice-cancellation");
  await cancelIssuedInvoice(tx, source.id, "Stornierung des Veranstaltungstickets", ticketActor); // i18n-ignore: legally retained invoice note
}
