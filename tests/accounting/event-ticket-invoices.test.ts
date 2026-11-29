import assert from "node:assert/strict";
import { test } from "node:test";

import { isTicketInvoiceSettled } from "@/modules/accounting/services/event-ticket-invoices";

const issuedInvoice = { kind: "INVOICE", status: "ISSUED", paidCents: 0, skontoCents: 0, grossCents: 2500 };

test("only settled positive invoices can unlock a paid ticket", () => {
  assert.equal(isTicketInvoiceSettled(null), false);
  assert.equal(isTicketInvoiceSettled(issuedInvoice), false);
  assert.equal(isTicketInvoiceSettled({ ...issuedInvoice, status: "PAID", paidCents: 2000 }), false);
  assert.equal(isTicketInvoiceSettled({ ...issuedInvoice, status: "CANCELLED", paidCents: 2500 }), false);
  assert.equal(isTicketInvoiceSettled({ ...issuedInvoice, status: "PAID", paidCents: 2500 }), true);
});
