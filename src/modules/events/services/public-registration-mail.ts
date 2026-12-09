import "server-only";

import type { Prisma } from "@prisma/client";

import { isMailConfigured, sendMail } from "@/modules/mail/automation";
import { getModuleAvailability } from "@/modules/system/automation";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";

import de from "../messages/de.json";
import tr from "../messages/tr.json";
import { createEventRegistrationToken } from "./public-registration-token";

const deliverableRegistration = {
  event: { deletedAt: null, status: "PUBLISHED" },
  AND: [{ OR: [{ invoiceId: { not: null } }, { event: { publicRegistrationEnabled: true } }] }],
} satisfies Prisma.EventPublicRegistrationWhereInput;

export async function canSendPublicRegistrationMail() {
  return Boolean(getEnv().APP_URL) && (await getModuleAvailability("mail")) === "available" && await isMailConfigured();
}

export async function sendPublicRegistrationMail(id: string, now = new Date()): Promise<boolean> {
  const { APP_URL: baseUrl, AUTH_SECRET: secret } = getEnv();
  if (!baseUrl) return false;
  const db = getDb();
  const lease = new Date(now.getTime() + 5 * 60_000);
  const claimed = await db.eventPublicRegistration.updateMany({
    where: {
      ...deliverableRegistration, id, mailPending: true, expiresAt: { gt: now },
      OR: [{ mailLeaseUntil: null }, { mailLeaseUntil: { lte: now } }],
    },
    data: { mailLeaseUntil: lease },
  });
  if (!claimed.count) return false;

  let delivered = false;
  try {
    const row = await db.eventPublicRegistration.findFirst({
      where: { ...deliverableRegistration, id, mailLeaseUntil: lease },
      select: { email: true, locale: true, status: true, expiresAt: true, eventId: true, invoiceId: true },
    });
    if (!row) return false;
    const locale = row.locale === "tr" ? tr : de;
    const copy = locale.publicRegistration.mail[row.status];
    const purpose = row.status === "PENDING" ? "confirm" : "manage";
    const token = createEventRegistrationToken(secret, purpose, id, row.expiresAt);
    const url = new URL(`/veranstaltung/${row.eventId}`, baseUrl);
    url.searchParams.set(purpose, token);
    const links = [url.toString()];
    if (purpose === "confirm") {
      const remove = new URL(url);
      remove.search = "";
      remove.searchParams.set("manage", createEventRegistrationToken(secret, "manage", id, row.expiresAt));
      links.push(`${locale.publicRegistration.remove}: ${remove}`);
    }
    const invoiceAttachment = row.status === "AWAITING_PAYMENT" && row.invoiceId
      ? await (await import("@/modules/accounting/server")).renderEventTicketInvoiceForMail(row.invoiceId, row.email, row.locale === "tr" ? "tr" : "de")
      : null;
    if (row.status === "AWAITING_PAYMENT" && !invoiceAttachment) return false;
    const result = await sendMail({
      to: row.email,
      subject: copy.subject,
      text: `${copy.body}\n\n${links.join("\n\n")}`,
      ...(invoiceAttachment ? { attachments: [invoiceAttachment] } : {}),
      context: { module: "events", redactLog: true },
    });
    delivered = result.ok;
    return delivered;
  } catch {
    return false;
  } finally {
    await db.eventPublicRegistration.updateMany({
      where: { id, mailLeaseUntil: lease },
      data: { mailPending: !delivered, mailLeaseUntil: delivered ? null : lease },
    });
  }
}

export async function retryPublicRegistrationMail(now = new Date()) {
  const pending = await getDb().eventPublicRegistration.findMany({
    where: {
      ...deliverableRegistration, mailPending: true, expiresAt: { gt: now },
      OR: [{ mailLeaseUntil: null }, { mailLeaseUntil: { lte: now } }],
    },
    orderBy: [{ mailLeaseUntil: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }, { id: "asc" }], take: 25, select: { id: true },
  });
  let sent = 0;
  for (const { id } of pending) if (await sendPublicRegistrationMail(id)) sent += 1;
  return sent;
}
