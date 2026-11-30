import "server-only";

import { renderToBuffer } from "@react-pdf/renderer";
import { registerSharedPdfFonts } from "@/shared/pdf/fonts";
import { NextResponse } from "next/server";

import { translateMessage } from "@/shared/i18n/translate-message";
import { resolvePdfLang } from "@/shared/pdf/i18n";

import { getOrganizationProfile } from "@/modules/organization/server";

import { DOCUMENT_STRINGS } from "../pdf/document-strings";
import { InvoiceDocument } from "../pdf/invoice-document";
import { getInvoice, getInvoiceSettings } from "../queries/invoices";
import { authorizePdf, loadLetterhead, pdfResponse } from "./pdf-support";

async function buildInvoiceDocument(invoice: NonNullable<Awaited<ReturnType<typeof getInvoice>>>, lang: "de" | "tr") {
  const [letterhead, profile, settings] = await Promise.all([loadLetterhead(), getOrganizationProfile(), getInvoiceSettings()]);
  return <InvoiceDocument data={{
    organization: { ...letterhead, email: profile.email, phone: profile.phone, website: profile.website },
    lang, strings: DOCUMENT_STRINGS[lang], invoice, settings,
  }} />;
}

export async function renderEventTicketInvoiceForMail(invoiceId: string, recipientEmail: string, lang: "de" | "tr") {
  const invoice = await getInvoice(invoiceId);
  if (!invoice || invoice.kind !== "INVOICE" || !invoice.number || invoice.status === "CANCELLED" ||
    invoice.recipientEmail?.toLowerCase() !== recipientEmail.toLowerCase()) return null;
  registerSharedPdfFonts();
  const document = await buildInvoiceDocument(invoice, lang);
  return {
    filename: `rechnung-${invoice.number}.pdf`,
    content: await renderToBuffer(document as Parameters<typeof renderToBuffer>[0]),
    contentType: "application/pdf" as const,
  };
}

/** GET /api/accounting/invoices/[id]/pdf — fatura / proforma (taslakta "ENTWURF"). */
export async function invoicePdfHandler(request: Request, id: string): Promise<Response> {
  const user = await authorizePdf();
  if (user instanceof Response) return user;
  const invoice = await getInvoice(id);
  if (!invoice) {
    return NextResponse.json({ ok: false, error: await translateMessage("accounting.invoices.errors.notFound") }, { status: 404 });
  }
  const lang = resolvePdfLang(request);
  const prefix = invoice.kind === "PROFORMA" ? "proforma" : invoice.kind === "QUOTE" ? "angebot" : invoice.kind === "CREDIT_NOTE" ? "stornorechnung" : "rechnung";
  return pdfResponse({
    user,
    document: await buildInvoiceDocument(invoice, lang),
    fileName: `${prefix}-${invoice.number ?? "entwurf"}.pdf`,
    audit: { entity: "AccountingInvoice", entityId: invoice.id, after: { report: "invoice-pdf", number: invoice.number } },
  });
}
