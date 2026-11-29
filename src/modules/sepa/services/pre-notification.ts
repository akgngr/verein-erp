import "server-only";

import { getSepaCreditorSettings } from "@/modules/accounting/server";
import { isEmailChannelReady, listCampaignSummaries, sendBulkMail } from "@/modules/mailings/server";
import { listSepaDebtorContacts } from "@/modules/members/server";
import { getOrganizationProfile } from "@/modules/organization/server";
import { listGuardianContactsForStudents } from "@/modules/students/server";
import { listUsableModuleKeys } from "@/modules/system/automation";
import { getDb } from "@/shared/db";
import type { Recipient } from "@/shared/mailings/define";
import { formatMoney } from "@/shared/money";

import { debtorRefOf, formatPreNotificationLines, germanDate, groupPreNotifications, isFailedCampaign, type PreNotificationContact } from "../lib/pre-notification";
import type { Actor } from "./runs";

export type PreNotificationTexts = {
  subject: (vars: { runNumber: string }) => string;
  /** Gövde şablonu; {name}, {lines}, {total}, {collectionDate}, {creditorId}, {organization} yer tutucuları kalır. */
  body: string;
  line: (vars: { amount: string; mandateReference: string; remittance: string }) => string;
};

export type PreNotificationResult =
  | { ok: true; recipients: number; missing: number }
  | { ok: false; error: "notOpen" | "alreadySent" | "unavailable" | "channelNotConfigured" | "creditorId" | "noRecipients" };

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
  // #673 review (P1): do not enqueue a campaign the worker would fail at once for lack of a configured channel.
  if (!(await isEmailChannelReady())) return { ok: false, error: "channelNotConfigured" };
  const settings = await getSepaCreditorSettings();
  if (!settings.creditorId) return { ok: false, error: "creditorId" };

  const db = getDb();
  const run = await db.sepaDebitRun.findUnique({
    where: { id: runId },
    select: {
      id: true, number: true, source: true, status: true, collectionDate: true, preNotifiedAt: true, preNotificationCampaignId: true,
      items: { select: { sourceKey: true, debtorKind: true, debtorId: true, amountCents: true, mandateReference: true, remittance: true }, orderBy: { endToEndId: "asc" } },
    },
  });
  if (!run || run.status !== "CREATED") return { ok: false, error: "notOpen" };
  // #673 review (P1): a pre-notification whose campaign failed as a whole may be sent again.
  if (run.preNotifiedAt && !(await isResendable(run.preNotificationCampaignId))) return { ok: false, error: "alreadySent" };

  const items = run.items.map((item) => ({ ref: debtorRefOf(item, run.source), line: { amountCents: item.amountCents, mandateReference: item.mandateReference, remittance: item.remittance } }));
  const contacts = await loadContacts(items.flatMap((item) => (item.ref ? [item.ref] : [])));
  const { groups, missing } = groupPreNotifications(items, contacts);
  if (!groups.length) return { ok: false, error: "noRecipients" };

  const now = new Date();
  // Claim exactly the state that was checked: unsent, or the failed attempt seen above.
  const claimed = await db.sepaDebitRun.updateMany({
    where: { id: run.id, status: "CREATED", preNotifiedAt: run.preNotifiedAt, preNotificationCampaignId: run.preNotificationCampaignId },
    data: { preNotifiedAt: now, preNotificationCampaignId: null },
  });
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

  let sent: Awaited<ReturnType<typeof sendBulkMail>>;
  try {
    sent = await sendBulkMail({ moduleKey: "sepa", recipients, subject: texts.subject({ runNumber: run.number }), body: texts.body, actor });
  } catch (error) {
    // Nothing was enqueued: the claim is released, so the action can be retried.
    await db.sepaDebitRun.updateMany({ where: { id: run.id, preNotifiedAt: now }, data: { preNotifiedAt: run.preNotifiedAt, preNotificationCampaignId: run.preNotificationCampaignId } });
    throw error;
  }
  // #673 review (P2): the campaign is queued now. A failing bookkeeping update must never release the
  // once-only claim, otherwise a retry would queue a second campaign and notify everyone twice.
  try {
    await db.sepaDebitRun.update({ where: { id: run.id }, data: { preNotifiedCount: sent.recipients, preNotifiedMissing: missing, preNotificationCampaignId: sent.id || null } });
  } catch (error) {
    console.error("[sepa] pre-notification bookkeeping failed:", error instanceof Error ? error.message : error);
  }
  return { ok: true, recipients: sent.recipients, missing };
}

/** Yeniden gönderilebilir mi: kampanya bütünüyle başarısız/iptal. Kimliği bilinmiyorsa (çift gönderim riski) hayır. */
async function isResendable(campaignId: string | null): Promise<boolean> {
  if (!campaignId) return false;
  const [summary] = await listCampaignSummaries([campaignId]);
  return summary ? isFailedCampaign(summary.status) : false;
}

export type PreNotificationDelivery = { status: string; total: number; sent: number; failed: number; resendable: boolean };

/** Tahsilat ayrıntısı için ön bildirim kampanyasının teslim durumu. */
export async function preNotificationDelivery(campaignId: string | null): Promise<PreNotificationDelivery | null> {
  if (!campaignId || !(await listUsableModuleKeys()).includes("mailings")) return null;
  const [summary] = await listCampaignSummaries([campaignId]);
  if (!summary) return null;
  return { status: summary.status, total: summary.recipientCount, sent: summary.sentCount, failed: summary.failedCount, resendable: isFailedCampaign(summary.status) };
}
