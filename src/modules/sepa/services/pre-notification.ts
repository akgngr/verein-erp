import "server-only";

import { getSepaCreditorSettings } from "@/modules/accounting/server";
import { sendBulkMail } from "@/modules/mailings/server";
import { listSepaDebtorContacts } from "@/modules/members/server";
import { getOrganizationProfile } from "@/modules/organization/server";
import { listGuardianContactsForStudents } from "@/modules/students/server";
import { listUsableModuleKeys } from "@/modules/system/automation";
import { getDb } from "@/shared/db";
import type { Recipient } from "@/shared/mailings/define";
import { formatMoney } from "@/shared/money";

import { debtorRefOf, formatPreNotificationLines, germanDate, groupPreNotifications, type PreNotificationContact } from "../lib/pre-notification";
import type { Actor } from "./runs";

export type PreNotificationTexts = {
  subject: (vars: { runNumber: string }) => string;
  /** Gövde şablonu; {name}, {lines}, {total}, {collectionDate}, {creditorId}, {organization} yer tutucuları kalır. */
  body: string;
  line: (vars: { amount: string; mandateReference: string; remittance: string }) => string;
};

export type PreNotificationResult =
  | { ok: true; recipients: number; missing: number }
  | { ok: false; error: "notOpen" | "alreadySent" | "unavailable" | "creditorId" | "noRecipients" };

async function loadContacts(refs: { kind: "MEMBER" | "GUARDIAN"; id: string }[]): Promise<Map<string, PreNotificationContact>> {
  const usable = new Set(await listUsableModuleKeys());
  const memberIds = refs.filter((ref) => ref.kind === "MEMBER").map((ref) => ref.id);
  const guardianIds = refs.filter((ref) => ref.kind === "GUARDIAN").map((ref) => ref.id);
  const contacts = new Map<string, PreNotificationContact>();
  if (memberIds.length && usable.has("members")) {
    for (const row of await listSepaDebtorContacts(memberIds)) contacts.set(`MEMBER:${row.memberId}`, { name: row.name, email: row.email });
  }
  if (guardianIds.length && usable.has("students")) {
    const { guardiansById } = await listGuardianContactsForStudents([], guardianIds);
    for (const [guardianId, row] of guardiansById) contacts.set(`GUARDIAN:${guardianId}`, { name: `${row.firstName} ${row.lastName}`.trim(), email: row.email });
  }
  return contacts;
}

/**
 * Oluşturulmuş (henüz bankaya gönderilmemiş) bir tahsilat için ön bildirim e-postalarını kuyruğa alır (#672).
 * Tahsilat atomik olarak sahiplenilir (`preNotifiedAt`), böylece her tahsilat için yalnız bir kez gönderilir.
 * Yasal zorunlu, sözleşmeye bağlı bir bildirim olduğundan (DSGVO md. 6/1-b) toplu e-posta itirazı uygulanmaz.
 * E-posta ve saklanan değişkenler IBAN içermez.
 */
export async function sendPreNotifications(runId: string, actor: Actor, texts: PreNotificationTexts): Promise<PreNotificationResult> {
  const usable = new Set(await listUsableModuleKeys());
  if (!usable.has("mailings") || !usable.has("mail") || !usable.has("automation")) return { ok: false, error: "unavailable" };
  const settings = await getSepaCreditorSettings();
  if (!settings.creditorId) return { ok: false, error: "creditorId" };

  const db = getDb();
  const run = await db.sepaDebitRun.findUnique({
    where: { id: runId },
    select: {
      id: true, number: true, source: true, status: true, collectionDate: true, preNotifiedAt: true,
      items: { select: { sourceKey: true, debtorKind: true, debtorId: true, amountCents: true, mandateReference: true, remittance: true }, orderBy: { endToEndId: "asc" } },
    },
  });
  if (!run || run.status !== "CREATED") return { ok: false, error: "notOpen" };
  if (run.preNotifiedAt) return { ok: false, error: "alreadySent" };

  const items = run.items.map((item) => ({ ref: debtorRefOf(item, run.source), line: { amountCents: item.amountCents, mandateReference: item.mandateReference, remittance: item.remittance } }));
  const contacts = await loadContacts(items.flatMap((item) => (item.ref ? [item.ref] : [])));
  const { groups, missing } = groupPreNotifications(items, contacts);
  if (!groups.length) return { ok: false, error: "noRecipients" };

  const now = new Date();
  const claimed = await db.sepaDebitRun.updateMany({ where: { id: run.id, status: "CREATED", preNotifiedAt: null }, data: { preNotifiedAt: now } });
  if (claimed.count !== 1) return { ok: false, error: "alreadySent" };

  const org = await getOrganizationProfile();
  const collectionDate = germanDate(run.collectionDate.toISOString().slice(0, 10));
  const recipients: Recipient[] = groups.map((group) => ({
    id: group.key,
    email: group.email,
    name: group.name,
    // Yasal zorunlu bildirim: pazarlama itirazı bu gönderimi engellemez.
    optOut: false,
    vars: {
      name: group.name,
      lines: formatPreNotificationLines(group.lines, (line) => texts.line({ amount: formatMoney(line.amountCents, "de-DE"), mandateReference: line.mandateReference, remittance: line.remittance })),
      total: formatMoney(group.totalCents, "de-DE"),
      collectionDate,
      creditorId: settings.creditorId!,
      organization: org.name,
    },
  }));

  try {
    const sent = await sendBulkMail({ moduleKey: "sepa", recipients, subject: texts.subject({ runNumber: run.number }), body: texts.body, actor });
    await db.sepaDebitRun.update({ where: { id: run.id }, data: { preNotifiedCount: sent.recipients, preNotifiedMissing: missing } });
    return { ok: true, recipients: sent.recipients, missing };
  } catch (error) {
    // Kuyruğa alınamadıysa sahiplenme geri bırakılır; yeniden denenebilir.
    await db.sepaDebitRun.updateMany({ where: { id: run.id, preNotifiedAt: now }, data: { preNotifiedAt: null } });
    throw error;
  }
}
