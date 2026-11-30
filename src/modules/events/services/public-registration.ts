import "server-only";

import type { Event, EventPublicRegistration, Prisma } from "@prisma/client";

import { getDb } from "@/shared/db";

import { lockEvent } from "./attendee-registration";

type TicketAccounting = Pick<typeof import("@/modules/accounting/server"),
  "cancelEventTicketInvoice" | "isEventTicketInvoicePaid" | "issueEventTicketInvoice" | "listEventTicketInvoiceOutcomes" | "quoteEventTicketPrices">;
const ticketAccounting = () => import("@/modules/accounting/server");

const DAY = 86_400_000;
const RETENTION_DAYS = 90;
const publicEventSelection = {
  id: true, title: true, description: true, startDate: true, endDate: true, location: true, isOnline: true,
  publicRegistrationQuestionTr: true, publicRegistrationQuestionDe: true, ticketRefundHoursBeforeStart: true,
  ticketTypes: { where: { enabled: true }, orderBy: { name: "asc" }, select: { id: true, name: true, netPriceCents: true, taxRate: true } },
} as const;

function openEvent(id: string, now: Date) {
  return { id, status: "PUBLISHED", deletedAt: null, publicRegistrationEnabled: true, startDate: { gt: now } };
}

export async function loadPublicRegistrationEvent(id: string, now = new Date(), accounting?: TicketAccounting) {
  const db = getDb();
  const event = await db.event.findFirst({ where: openEvent(id, now), select: publicEventSelection });
  if (!event) return null;
  const { ticketTypes, ...details } = event;
  const prices = ticketTypes.length
    ? await (accounting ?? await ticketAccounting()).quoteEventTicketPrices(db, ticketTypes)
    : [];
  return { ...details, ticketTypes: ticketTypes.map(({ id, name }, index) => ({ id, name, grossCents: prices[index]! })) };
}

export async function requestPublicRegistration(input: {
  eventId: string; firstName: string; lastName: string; email: string; answer?: string; ticketTypeId?: string; billingAddress?: string; quotedGrossCents?: number; locale: "tr" | "de";
}, now = new Date(), accounting?: TicketAccounting) {
  return getDb().$transaction(async (tx) => {
    await lockEvent(tx, input.eventId);
    const event = await tx.event.findFirst({ where: openEvent(input.eventId, now), select: publicEventSelection });
    if (!event) return null;
    const email = input.email.trim().toLowerCase();
    // The event lock serializes requests while cancelled bookings remain linked to their invoices.
    const existing = await tx.eventPublicRegistration.findFirst({
      where: { eventId: event.id, email, status: { not: "CANCELLED" } },
      select: { id: true, status: true, expiresAt: true },
    });
    if (existing && (existing.status !== "PENDING" || existing.expiresAt > now)) return existing.id;

    const availableTickets = event.ticketTypes ?? [];
    const ticket = availableTickets.find((option) => option.id === input.ticketTypeId);
    if ((input.ticketTypeId && !ticket) || (availableTickets.length > 0 && (!ticket || !input.billingAddress?.trim()))) return null;
    let quotedGrossCents: number | undefined;
    if (ticket) {
      [quotedGrossCents] = await (accounting ?? await ticketAccounting()).quoteEventTicketPrices(tx, [ticket]);
      if (quotedGrossCents !== input.quotedGrossCents) return null;
    }
    const question = input.locale === "tr" ? event.publicRegistrationQuestionTr : event.publicRegistrationQuestionDe;
    if (existing) await tx.eventPublicRegistration.delete({ where: { id: existing.id } });
    const row = await tx.eventPublicRegistration.create({
      data: {
        eventId: event.id, firstName: input.firstName, lastName: input.lastName, email, locale: input.locale,
        ticketTypeId: ticket?.id, quotedGrossCents, refundHoursBeforeStart: ticket ? event.ticketRefundHoursBeforeStart : null, billingAddress: ticket ? input.billingAddress : undefined,
        answer: question ? input.answer || null : null,
        expiresAt: new Date(Math.min(now.getTime() + DAY, event.startDate.getTime())),
      },
      select: { id: true },
    });
    return row.id;
  });
}

function registrationRetentionDate(event: Pick<Event, "startDate" | "endDate">) {
  return new Date((event.endDate ?? event.startDate).getTime() + RETENTION_DAYS * DAY);
}

export async function reconcilePublicRegistrationDates(
  tx: Prisma.TransactionClient,
  event: Pick<Event, "id" | "startDate" | "endDate">,
) {
  await tx.eventPublicRegistration.updateMany({
    where: { eventId: event.id, status: { in: ["CONFIRMED", "WAITLISTED", "AWAITING_PAYMENT"] } },
    data: { expiresAt: registrationRetentionDate(event), mailPending: true, mailLeaseUntil: null },
  });
  const pending = await tx.eventPublicRegistration.findMany({
    where: { eventId: event.id, status: "PENDING" }, select: { id: true, createdAt: true, expiresAt: true },
  });
  for (const row of pending) {
    const expiresAt = new Date(Math.min(row.createdAt.getTime() + DAY, event.startDate.getTime()));
    if (expiresAt.getTime() === row.expiresAt.getTime()) continue;
    await tx.eventPublicRegistration.update({
      where: { id: row.id }, data: { expiresAt, mailPending: true, mailLeaseUntil: null },
    });
  }
}

async function assignSeat(tx: Prisma.TransactionClient, row: EventPublicRegistration) {
  const attendee = await tx.eventAttendee.create({
    data: { eventId: row.eventId, firstName: row.firstName, lastName: row.lastName, email: row.email, notes: row.answer },
    select: { id: true },
  });
  await tx.eventPublicRegistration.update({
    where: { id: row.id },
    data: { attendeeId: attendee.id, status: "CONFIRMED", mailPending: true, mailLeaseUntil: null },
  });
}

export async function fillPublicRegistrationSeats(
  tx: Prisma.TransactionClient,
  event: Pick<Event, "id" | "capacity" | "startDate" | "status" | "publicRegistrationEnabled" | "deletedAt">,
  now = new Date(),
): Promise<void> {
  if (!event.publicRegistrationEnabled || event.deletedAt || event.status !== "PUBLISHED" || event.startDate <= now) return;
  const occupied = event.capacity === null ? 0 : await tx.eventAttendee.count({ where: { eventId: event.id, status: { not: "CANCELLED" } } });
  const reserved = event.capacity === null ? 0 : await tx.eventPublicRegistration.count({
    where: { eventId: event.id, status: "AWAITING_PAYMENT" },
  });
  const remaining = event.capacity === null ? undefined : Math.max(0, event.capacity - occupied - reserved);
  if (remaining === 0) return;
  const queue = await tx.eventPublicRegistration.findMany({
    where: { eventId: event.id, status: "WAITLISTED", expiresAt: { gt: now } },
    orderBy: [{ confirmedAt: "asc" }, { id: "asc" }],
    take: remaining,
  });
  for (const row of queue) await assignSeat(tx, row);
}

export async function confirmPublicRegistration(id: string, now = new Date(), accounting?: TicketAccounting) {
  const db = getDb();
  const initial = await db.eventPublicRegistration.findUnique({ where: { id }, select: { eventId: true } });
  if (!initial) return null;
  return db.$transaction(async (tx) => {
    await lockEvent(tx, initial.eventId);
    const row = await tx.eventPublicRegistration.findUnique({ where: { id } });
    if (!row || row.expiresAt <= now) return null;
    if (row.status === "AWAITING_PAYMENT" && row.invoiceId) {
      const event = await tx.event.findFirst({
        where: { id: row.eventId, deletedAt: null, status: "PUBLISHED", publicRegistrationEnabled: true },
        select: { id: true },
      });
      if (!event) return null;
      const { isEventTicketInvoicePaid } = accounting ?? await ticketAccounting();
      if (!(await isEventTicketInvoicePaid(tx, row.invoiceId))) return row.status;
      await assignSeat(tx, row);
      return "CONFIRMED";
    }
    if (row.status !== "PENDING") return row.status;
    const event = await tx.event.findFirst({ where: openEvent(row.eventId, now) });
    if (!event) return null;
    if (row.ticketTypeId) {
      const ticket = await tx.eventTicketType.findFirst({ where: { id: row.ticketTypeId, eventId: event.id, enabled: true } });
      if (!ticket || !row.billingAddress || !row.quotedGrossCents) return null;
      const reserved = await tx.eventPublicRegistration.count({ where: { eventId: event.id, status: "AWAITING_PAYMENT" } });
      const attendees = await tx.eventAttendee.count({ where: { eventId: event.id, status: { not: "CANCELLED" } } });
      if (event.capacity !== null && attendees + reserved >= event.capacity) return null;
      const claimed = await tx.eventPublicRegistration.count({
        where: { ticketTypeId: ticket.id, status: { in: ["AWAITING_PAYMENT", "CONFIRMED"] } },
      });
      if (ticket.capacity !== null && claimed >= ticket.capacity) return null;
      const { issueEventTicketInvoice } = accounting ?? await ticketAccounting();
      const invoice = await issueEventTicketInvoice(tx, {
        recipient: { name: `${row.firstName} ${row.lastName}`, email: row.email, address: row.billingAddress },
        description: `${event.title} · ${ticket.name}`.slice(0, 240),
        expectedGrossCents: row.quotedGrossCents, netPriceCents: ticket.netPriceCents, taxRate: ticket.taxRate, categoryId: ticket.incomeCategoryId,
        issueDate: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())),
        dueDate: new Date(Date.UTC(event.startDate.getUTCFullYear(), event.startDate.getUTCMonth(), event.startDate.getUTCDate())),
      });
      await tx.eventPublicRegistration.update({
        where: { id }, data: {
          invoiceId: invoice.id, status: "AWAITING_PAYMENT", confirmedAt: now,
          mailPending: true, mailLeaseUntil: null, expiresAt: registrationRetentionDate(event),
        },
      });
      return "AWAITING_PAYMENT";
    }
    await tx.eventPublicRegistration.update({
      where: { id },
      data: {
        status: "WAITLISTED", confirmedAt: now, mailPending: true, mailLeaseUntil: null,
        expiresAt: registrationRetentionDate(event),
      },
    });
    await fillPublicRegistrationSeats(tx, event, now);
    return (await tx.eventPublicRegistration.findUniqueOrThrow({ where: { id }, select: { status: true } })).status;
  });
}

async function releaseCancelledTicket(tx: Prisma.TransactionClient, row: EventPublicRegistration & { event: Event }, now: Date) {
  if (row.attendeeId) {
    await tx.eventAttendee.updateMany({ where: { id: row.attendeeId }, data: { status: "CANCELLED" } });
  }
  await tx.eventPublicRegistration.update({
    where: { id: row.id }, data: { status: "CANCELLED", mailPending: true, mailLeaseUntil: null },
  });
  await fillPublicRegistrationSeats(tx, row.event, now);
}

export async function erasePublicRegistration(id: string, now = new Date(), expiredOnly = false, accounting?: TicketAccounting): Promise<boolean> {
  const db = getDb();
  const initial = await db.eventPublicRegistration.findUnique({ where: { id }, select: { eventId: true } });
  if (!initial) return false;
  return db.$transaction(async (tx) => {
    await lockEvent(tx, initial.eventId);
    const row = await tx.eventPublicRegistration.findUnique({ where: { id }, include: { event: true } });
    if (!row || (expiredOnly && row.expiresAt > now)) return false;
    if (row.invoiceId && !expiredOnly) {
      if (row.status === "CANCELLED") return true;
      const hours = row.refundHoursBeforeStart;
      if (hours === null || now.getTime() >= row.event.startDate.getTime() - hours * 3_600_000) return false;
      const { cancelEventTicketInvoice } = accounting ?? await ticketAccounting();
      await cancelEventTicketInvoice(tx, row.invoiceId);
      await releaseCancelledTicket(tx, row, now);
      return true;
    }
    await tx.eventPublicRegistration.delete({ where: { id } });
    if (row.attendeeId) await tx.eventAttendee.deleteMany({ where: { id: row.attendeeId } });
    await fillPublicRegistrationSeats(tx, row.event, now);
    return true;
  });
}

export async function confirmPaidEventRegistrations(now = new Date(), accounting?: TicketAccounting) {
  const db = getDb();
  let confirmed = 0;
  let afterId: string | undefined;
  for (;;) {
    const rows: { id: string; eventId: string; status: string; invoiceId: string | null }[] = await db.eventPublicRegistration.findMany({
      where: {
        status: { in: ["AWAITING_PAYMENT", "CONFIRMED"] }, expiresAt: { gt: now }, invoiceId: { not: null },
        ...(afterId ? { id: { gt: afterId } } : {}),
        event: { status: "PUBLISHED", deletedAt: null, publicRegistrationEnabled: true },
      },
      orderBy: { id: "asc" }, take: 100, select: { id: true, eventId: true, status: true, invoiceId: true },
    });
    if (!rows.length) break;
    const invoices = accounting ?? await ticketAccounting();
    const { settled, cancelled } = await invoices.listEventTicketInvoiceOutcomes(db, rows.flatMap(({ invoiceId }) => invoiceId ? [invoiceId] : []));
    for (const row of rows) {
      if (!row.invoiceId) continue;
      if (cancelled.has(row.invoiceId)) {
        await db.$transaction(async (tx) => {
          await lockEvent(tx, row.eventId);
          const current = await tx.eventPublicRegistration.findUnique({ where: { id: row.id }, include: { event: true } });
          if (current?.invoiceId === row.invoiceId && current.status !== "CANCELLED") {
            await releaseCancelledTicket(tx, current, now);
          }
        });
      } else if (row.status === "AWAITING_PAYMENT" && settled.has(row.invoiceId) &&
        await confirmPublicRegistration(row.id, now, invoices) === "CONFIRMED") {
        confirmed += 1;
      }
    }
    afterId = rows.at(-1)?.id;
  }
  return confirmed;
}

export async function purgeExpiredPublicRegistrations(now = new Date()) {
  const rows = await getDb().eventPublicRegistration.findMany({
    where: { expiresAt: { lte: now } }, orderBy: { expiresAt: "asc" }, take: 250, select: { id: true },
  });
  let removed = 0;
  for (const row of rows) if (await erasePublicRegistration(row.id, now, true)) removed += 1;
  return removed;
}

export async function checkInPublicRegistration(eventId: string, id: string, now = new Date(), accounting?: TicketAccounting) {
  return getDb().$transaction(async (tx) => {
    await lockEvent(tx, eventId);
    const row = await tx.eventPublicRegistration.findFirst({
      where: { id, eventId, status: "CONFIRMED", event: { deletedAt: null, status: { in: ["PUBLISHED", "COMPLETED"] } } },
      select: { invoiceId: true, attendee: { select: { id: true, status: true } }, event: { select: { startDate: true, endDate: true } } },
    });
    if (!row?.attendee || row.attendee.status === "CANCELLED") return "invalid";
    if (row.invoiceId) {
      const { isEventTicketInvoicePaid } = accounting ?? await ticketAccounting();
      if (!(await isEventTicketInvoicePaid(tx, row.invoiceId))) return "invalid";
    }
    const starts = row.event.startDate.getTime();
    const ends = (row.event.endDate ?? row.event.startDate).getTime();
    if (now.getTime() < starts - 2 * 3_600_000 || now.getTime() > ends + DAY) return "invalid";
    if (row.attendee.status === "ATTENDED") return "already";
    await tx.eventAttendee.update({ where: { id: row.attendee.id }, data: { status: "ATTENDED" } });
    return "checkedIn";
  });
}
