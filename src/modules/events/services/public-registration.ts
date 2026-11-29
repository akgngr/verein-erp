import "server-only";

import type { Event, EventPublicRegistration, Prisma } from "@prisma/client";

import { getDb } from "@/shared/db";

import { lockEvent } from "./attendee-registration";

const DAY = 86_400_000;
const RETENTION_DAYS = 90;
const publicEventSelection = {
  id: true, title: true, description: true, startDate: true, endDate: true, location: true, isOnline: true,
  publicRegistrationQuestionTr: true, publicRegistrationQuestionDe: true,
  ticketTypes: { where: { enabled: true }, orderBy: { name: "asc" }, select: { id: true, name: true } },
} as const;

function openEvent(id: string, now: Date) {
  return { id, status: "PUBLISHED", deletedAt: null, publicRegistrationEnabled: true, startDate: { gt: now } };
}

export function loadPublicRegistrationEvent(id: string, now = new Date()) {
  return getDb().event.findFirst({ where: openEvent(id, now), select: publicEventSelection });
}

export async function requestPublicRegistration(input: {
  eventId: string; firstName: string; lastName: string; email: string; answer?: string; ticketTypeId?: string; billingAddress?: string; locale: "tr" | "de";
}, now = new Date()) {
  return getDb().$transaction(async (tx) => {
    await lockEvent(tx, input.eventId);
    const event = await tx.event.findFirst({ where: openEvent(input.eventId, now), select: publicEventSelection });
    if (!event) return null;
    const email = input.email.trim().toLowerCase();
    const where = { eventId_email: { eventId: event.id, email } };
    const existing = await tx.eventPublicRegistration.findUnique({ where });
    if (existing && (existing.status !== "PENDING" || existing.expiresAt > now)) return existing.id;
    if (existing) await tx.eventPublicRegistration.delete({ where });

    const availableTickets = event.ticketTypes ?? [];
    const ticket = availableTickets.find((option) => option.id === input.ticketTypeId);
    if ((input.ticketTypeId && !ticket) || (availableTickets.length > 0 && (!ticket || !input.billingAddress?.trim()))) return null;
    const question = input.locale === "tr" ? event.publicRegistrationQuestionTr : event.publicRegistrationQuestionDe;
    const row = await tx.eventPublicRegistration.create({
      data: {
        eventId: event.id, firstName: input.firstName, lastName: input.lastName, email, locale: input.locale,
        ticketTypeId: ticket?.id, billingAddress: ticket ? input.billingAddress : undefined,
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
    where: { eventId: event.id, status: { in: ["CONFIRMED", "WAITLISTED"] } },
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

export async function confirmPublicRegistration(id: string, now = new Date()) {
  const db = getDb();
  const initial = await db.eventPublicRegistration.findUnique({ where: { id }, select: { eventId: true } });
  if (!initial) return null;
  return db.$transaction(async (tx) => {
    await lockEvent(tx, initial.eventId);
    const row = await tx.eventPublicRegistration.findUnique({ where: { id } });
    if (!row || row.expiresAt <= now) return null;
    if (row.status === "AWAITING_PAYMENT" && row.invoiceId) {
      const { isEventTicketInvoicePaid } = await import("@/modules/accounting/server");
      if (!(await isEventTicketInvoicePaid(tx, row.invoiceId))) return row.status;
      await assignSeat(tx, row);
      return "CONFIRMED";
    }
    if (row.status !== "PENDING") return row.status;
    const event = await tx.event.findFirst({ where: openEvent(row.eventId, now) });
    if (!event) return null;
    if (row.ticketTypeId) {
      const ticket = await tx.eventTicketType.findFirst({ where: { id: row.ticketTypeId, eventId: event.id, enabled: true } });
      if (!ticket || !row.billingAddress) return null;
      const reserved = await tx.eventPublicRegistration.count({ where: { eventId: event.id, status: "AWAITING_PAYMENT" } });
      const attendees = await tx.eventAttendee.count({ where: { eventId: event.id, status: { not: "CANCELLED" } } });
      if (event.capacity !== null && attendees + reserved >= event.capacity) return null;
      const claimed = await tx.eventPublicRegistration.count({
        where: { ticketTypeId: ticket.id, status: { in: ["AWAITING_PAYMENT", "CONFIRMED"] } },
      });
      if (ticket.capacity !== null && claimed >= ticket.capacity) return null;
      const { issueEventTicketInvoice } = await import("@/modules/accounting/server");
      const invoice = await issueEventTicketInvoice(tx, {
        recipient: { name: `${row.firstName} ${row.lastName}`, email: row.email, address: row.billingAddress },
        description: `${event.title} · ${ticket.name}`.slice(0, 240),
        netPriceCents: ticket.netPriceCents, taxRate: ticket.taxRate, categoryId: ticket.incomeCategoryId,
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

export async function erasePublicRegistration(id: string, now = new Date(), expiredOnly = false): Promise<boolean> {
  const db = getDb();
  const initial = await db.eventPublicRegistration.findUnique({ where: { id }, select: { eventId: true } });
  if (!initial) return false;
  return db.$transaction(async (tx) => {
    await lockEvent(tx, initial.eventId);
    const row = await tx.eventPublicRegistration.findUnique({ where: { id }, include: { event: true } });
    if (!row || (row.invoiceId && !expiredOnly) || (expiredOnly && row.expiresAt > now)) return false;
    await tx.eventPublicRegistration.delete({ where: { id } });
    if (row.attendeeId) await tx.eventAttendee.deleteMany({ where: { id: row.attendeeId } });
    await fillPublicRegistrationSeats(tx, row.event, now);
    return true;
  });
}

export async function purgeExpiredPublicRegistrations(now = new Date()) {
  const rows = await getDb().eventPublicRegistration.findMany({
    where: { expiresAt: { lte: now } }, orderBy: { expiresAt: "asc" }, take: 250, select: { id: true },
  });
  let removed = 0;
  for (const row of rows) if (await erasePublicRegistration(row.id, now, true)) removed += 1;
  return removed;
}

export async function checkInPublicRegistration(eventId: string, id: string, now = new Date()) {
  return getDb().$transaction(async (tx) => {
    await lockEvent(tx, eventId);
    const row = await tx.eventPublicRegistration.findFirst({
      where: { id, eventId, status: "CONFIRMED", event: { deletedAt: null, status: { in: ["PUBLISHED", "COMPLETED"] } } },
      select: { invoiceId: true, attendee: { select: { id: true, status: true } }, event: { select: { startDate: true, endDate: true } } },
    });
    if (!row?.attendee || row.attendee.status === "CANCELLED") return "invalid";
    if (row.invoiceId) {
      const { isEventTicketInvoicePaid } = await import("@/modules/accounting/server");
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
