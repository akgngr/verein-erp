import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { getDb } from "@/shared/db";
import { checkInPublicRegistration, confirmPaidEventRegistrations, confirmPublicRegistration, erasePublicRegistration, loadPublicRegistrationEvent, reconcilePublicRegistrationDates, requestPublicRegistration } from "@/modules/events/services/public-registration";

const enabled = Boolean(process.env.AI_TEST_DATABASE_URL && process.env.DATABASE_URL === process.env.AI_TEST_DATABASE_URL);

if (enabled && process.env.NODE_OPTIONS?.includes("--conditions=react-server")) {
  test("paid event ticket database workflow", () => {
    const require = createRequire(import.meta.url);
    const env: NodeJS.ProcessEnv = { ...process.env, NODE_OPTIONS: process.env.NODE_OPTIONS?.replace("--conditions=react-server", "") };
    delete env.NODE_TEST_CONTEXT;
    execFileSync(process.execPath, [
      require.resolve("tsx/cli"), "--require", "./scripts/einvoice-conformance/server-only-stub.cjs",
      "--test", fileURLToPath(import.meta.url),
    ], { env, stdio: "inherit" });
  });
} else {
  test("paid registrations wait for settlement, then unlock check-in and cancel through a credit note", { skip: !enabled }, async () => {
    const accounting = await import("@/modules/accounting/services/event-ticket-invoices");
    const db = getDb();
    const tag = randomUUID();
    const now = new Date("2096-05-01T12:00:00Z");
    const startDate = new Date("2096-05-01T13:00:00Z");
    const category = await db.accountingCategory.create({ data: { name: tag, direction: "INCOME", sphere: "PURPOSE_OPERATION" } });
    const event = await db.event.create({
      data: { title: tag, startDate, status: "PUBLISHED", capacity: 1, publicRegistrationEnabled: true, ticketRefundHoursBeforeStart: 0 },
    });
    try {
      const type = await db.eventTicketType.create({
        data: { eventId: event.id, name: "Standard", netPriceCents: 2500, incomeCategoryId: category.id, capacity: 1 },
      });
      assert.equal((await loadPublicRegistrationEvent(event.id, now, accounting))?.ticketTypes[0]?.grossCents, 2500);
      const input = {
        eventId: event.id, firstName: "Test", lastName: "Member", email: `${tag}@example.test`,
        locale: "de" as const, ticketTypeId: type.id, billingAddress: "Teststraße 1, 12345 Berlin",
      };
      assert.equal(await requestPublicRegistration({ ...input, quotedGrossCents: 2000 }, now, accounting), null);
      const id = await requestPublicRegistration({ ...input, quotedGrossCents: 2500 }, now, accounting);
      assert.ok(id);
      assert.equal(await confirmPublicRegistration(id, now, accounting), "AWAITING_PAYMENT");
      const registration = await db.eventPublicRegistration.findUniqueOrThrow({ where: { id } });
      assert.equal(registration.attendeeId, null);
      assert.ok(registration.invoiceId);
      assert.equal(await checkInPublicRegistration(event.id, id, now, accounting), "invalid");
      assert.equal(await confirmPublicRegistration(id, now, accounting), "AWAITING_PAYMENT");
      const invoice = await db.accountingInvoice.findUniqueOrThrow({ where: { id: registration.invoiceId } });
      await db.event.update({ where: { id: event.id }, data: { publicRegistrationEnabled: false } });
      assert.equal(await requestPublicRegistration({ ...input, quotedGrossCents: 2500 }, now, accounting), null);
      await db.accountingInvoice.update({ where: { id: invoice.id }, data: { status: "PAID", paidCents: 2500, paidAt: now } });
      assert.equal(await confirmPaidEventRegistrations(now, accounting), 1);
      assert.equal(await confirmPaidEventRegistrations(now, accounting), 0);
      assert.equal(await checkInPublicRegistration(event.id, id, now, accounting), "checkedIn");
      assert.equal(await erasePublicRegistration(id, now, false, accounting), true);
      assert.equal(await checkInPublicRegistration(event.id, id, now, accounting), "invalid");
      const credit = await db.accountingInvoice.findUniqueOrThrow({ where: { correctsInvoiceId: invoice.id } });
      assert.equal(credit.kind, "CREDIT_NOTE");
      assert.equal(credit.grossCents, 2500);
      assert.equal((await db.accountingInvoice.findUniqueOrThrow({ where: { id: invoice.id } })).grossCents, invoice.grossCents);

      await db.event.update({ where: { id: event.id }, data: { publicRegistrationEnabled: true } });
      const secondId = await requestPublicRegistration({
        ...input, quotedGrossCents: 2500,
      }, now, accounting);
      assert.ok(secondId);
      assert.notEqual(secondId, id);
      assert.equal(await requestPublicRegistration({ ...input, quotedGrossCents: 2500 }, now, accounting), secondId);
      assert.equal(await confirmPublicRegistration(id, now, accounting), "CANCELLED");
      assert.equal(await confirmPublicRegistration(secondId, now, accounting), "AWAITING_PAYMENT");
      const awaiting = await db.eventPublicRegistration.findUniqueOrThrow({ where: { id: secondId } });
      assert.ok(awaiting.invoiceId);
      assert.notEqual(awaiting.invoiceId, invoice.id);
      assert.equal((await db.eventPublicRegistration.findUniqueOrThrow({ where: { id } })).invoiceId, invoice.id);
      const postponed = await db.event.update({
        where: { id: event.id }, data: { startDate: new Date("2096-10-01T13:00:00Z"), publicRegistrationEnabled: false },
      });
      await db.$transaction((tx) => reconcilePublicRegistrationDates(tx, postponed));
      assert.ok((await db.eventPublicRegistration.findUniqueOrThrow({ where: { id: secondId } })).expiresAt > awaiting.expiresAt);
      await db.accountingInvoice.update({ where: { id: awaiting.invoiceId }, data: { status: "PAID", paidCents: 2500, paidAt: now } });
      assert.equal(await confirmPublicRegistration(secondId, now, accounting), "CONFIRMED");
      await db.$transaction((tx) => accounting.cancelEventTicketInvoice(tx, awaiting.invoiceId!));
      assert.equal(await confirmPaidEventRegistrations(now, accounting), 0);
      assert.equal((await db.eventPublicRegistration.findUniqueOrThrow({ where: { id: secondId } })).status, "CANCELLED");

    } finally {
      const invoices = await db.accountingInvoice.findMany({ where: { categoryId: category.id }, select: { id: true } });
      await db.eventPublicRegistration.deleteMany({ where: { eventId: event.id } });
      await db.event.delete({ where: { id: event.id } });
      await db.accountingInvoiceLine.deleteMany({ where: { invoiceId: { in: invoices.map(({ id }) => id) } } });
      await db.accountingInvoice.deleteMany({ where: { categoryId: category.id } });
      await db.accountingCategory.delete({ where: { id: category.id } });
      await db.$disconnect();
    }
  });
}
