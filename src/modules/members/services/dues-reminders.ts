import "server-only";

import { isEmailChannelReady, listCampaignSummaries, sendBulkMail } from "@/modules/mailings/server";
import { getOrganizationProfile } from "@/modules/organization/server";
import { listUsableModuleKeys } from "@/modules/system/automation";
import { getDb } from "@/shared/db";
import type { Recipient } from "@/shared/mailings/define";
import { formatMoney } from "@/shared/money";

import { decimalToCents } from "./dues-calculation";
import { berlinDay, germanDate, reminderEligibility, type ReminderLevel, type ReminderSkip } from "./dues-reminder-rules";

export type ReminderOptions = { year: number; level: ReminderLevel; days: number; includeSepa: boolean };
type Actor = { id: string; label: string };

export type ReminderCandidate = { dueId: string; memberId: string; name: string; membershipNumber: string; email: string | null; openCents: number; dueDate: string; /** Bu kademenin kampanyası başarısız olmuş kaydı (yeniden gönderilir) */ retry: { id: string; campaignId: string } | null };
export type ReminderPreview = { ready: ReminderCandidate[]; noEmail: number; skipped: Partial<Record<ReminderSkip, number>> };

/** Kademe için gönderilebilir aidat satırları (e-postası olmayanlar ayrıca sayılır). IBAN okunmaz. */
export async function previewDueReminders(options: ReminderOptions, now = new Date()): Promise<ReminderPreview> {
  const db = getDb();
  const dues = await db.memberDue.findMany({
    where: { year: options.year, status: { in: ["OPEN", "PARTIAL"] }, member: { deletedAt: null, status: { in: ["ACTIVE", "PASSIVE"] } } },
    select: {
      id: true, memberId: true, amountDue: true, status: true, dueDate: true,
      member: { select: { firstName: true, lastName: true, membershipNumber: true, email: true, sepaMandateReference: true } },
      reminders: { orderBy: { level: "desc" }, select: { id: true, level: true, sentAt: true, campaignId: true } },
    },
    orderBy: { member: { membershipNumber: "asc" } },
    take: 5000,
  });
  const paid = await db.memberPayment.groupBy({ by: ["memberId"], where: { dueYear: options.year, voidedAt: null, memberId: { in: dues.map((due) => due.memberId) } }, _sum: { amount: true } });
  const paidBy = new Map(paid.map((row) => [row.memberId, decimalToCents(row._sum.amount)]));
  const today = berlinDay(now);
  // A reminder whose campaign failed or was cancelled as a whole does not count as sent.
  const campaignIds = [...new Set(dues.flatMap((due) => due.reminders.map((row) => row.campaignId).filter((id): id is string => Boolean(id))))];
  const failed = new Set(
    campaignIds.length && (await listUsableModuleKeys()).includes("mailings")
      ? (await listCampaignSummaries(campaignIds)).filter((row) => row.status === "FAILED" || row.status === "CANCELLED").map((row) => row.id)
      : [],
  );
  const ready: ReminderCandidate[] = [];
  const skipped: Partial<Record<ReminderSkip, number>> = {};
  let noEmail = 0;
  for (const due of dues) {
    const openCents = decimalToCents(due.amountDue) - (paidBy.get(due.memberId) ?? 0);
    const dueDate = due.dueDate.toISOString().slice(0, 10);
    const effective = due.reminders.filter((row) => !(row.campaignId && failed.has(row.campaignId)));
    const last = effective[0];
    const failedSameLevel = due.reminders.find((row) => row.level === options.level && row.campaignId && failed.has(row.campaignId));
    const skip = reminderEligibility(
      { dueDate, openCents, status: due.status, lastLevel: last?.level ?? null, lastSentAt: last?.sentAt ?? null, hasSepaMandate: Boolean(due.member.sepaMandateReference) },
      { level: options.level, days: options.days, today, includeSepa: options.includeSepa },
    );
    if (skip) {
      skipped[skip] = (skipped[skip] ?? 0) + 1;
      continue;
    }
    const email = due.member.email?.trim() || null;
    if (!email) noEmail += 1;
    ready.push({ dueId: due.id, memberId: due.memberId, name: `${due.member.firstName} ${due.member.lastName}`.trim(), membershipNumber: due.member.membershipNumber, email, openCents, dueDate, retry: failedSameLevel?.campaignId ? { id: failedSameLevel.id, campaignId: failedSameLevel.campaignId } : null });
  }
  return { ready, noEmail, skipped };
}

export type ReminderTexts = { subject: (vars: { year: number }) => string; body: string };
export type SendRemindersResult = { ok: true; sent: number; noEmail: number } | { ok: false; error: "unavailable" | "channelNotConfigured" | "nothingToSend" };

/**
 * Hatırlatmaları gönderir. Her (aidat, kademe) için kayıt önce atomik oluşturulur (`@@unique([dueId, level])`,
 * `skipDuplicates`): yalnız bu çağrının oluşturduğu kayıtlar gönderilir, aynı kademe iki kez gitmez.
 * Hatırlatma sözleşmeye bağlı bir bildirimdir (DSGVO md. 6/1-b); toplu e-posta itirazı uygulanmaz. Kuyruğa alma
 * başarısız olursa yalnız bu çağrının kayıtları geri alınır; kuyruğa alındıktan sonra asla.
 */
export async function sendDueReminders(options: ReminderOptions, actor: Actor, texts: ReminderTexts, now = new Date()): Promise<SendRemindersResult> {
  const usable = new Set(await listUsableModuleKeys());
  if (!usable.has("mailings") || !usable.has("mail") || !usable.has("automation")) return { ok: false, error: "unavailable" };
  if (!(await isEmailChannelReady())) return { ok: false, error: "channelNotConfigured" };

  const preview = await previewDueReminders(options, now);
  // Bulk sending de-duplicates by address: members sharing one get their reminders in later rounds.
  const seen = new Set<string>();
  const withEmail = preview.ready.filter((row) => {
    const key = row.email?.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!withEmail.length) return { ok: false, error: "nothingToSend" };

  const db = getDb();
  const fresh = withEmail.filter((row) => !row.retry);
  const created = fresh.length
    ? await db.memberDueReminder.createManyAndReturn({
        data: fresh.map((row) => ({ dueId: row.dueId, memberId: row.memberId, year: options.year, level: options.level, createdById: actor.id, createdByLabel: actor.label })),
        skipDuplicates: true,
        select: { id: true, dueId: true },
      })
    : [];
  // Failed attempts are reclaimed atomically on the exact failed campaign, so two clicks cannot both resend.
  const reclaimed: { id: string; dueId: string; campaignId: string }[] = [];
  for (const row of withEmail.filter((item) => item.retry)) {
    const done = await db.memberDueReminder.updateMany({
      where: { id: row.retry!.id, campaignId: row.retry!.campaignId },
      data: { campaignId: null, sentAt: now, createdById: actor.id, createdByLabel: actor.label },
    });
    if (done.count === 1) reclaimed.push({ id: row.retry!.id, dueId: row.dueId, campaignId: row.retry!.campaignId });
  }
  const claimed = new Set([...created, ...reclaimed].map((row) => row.dueId));
  const rows = withEmail.filter((row) => claimed.has(row.dueId));
  if (!rows.length) return { ok: false, error: "nothingToSend" };
  const claimedIds = [...created, ...reclaimed].map((row) => row.id);

  const org = await getOrganizationProfile();
  const recipients: Recipient[] = rows.map((row) => ({
    id: row.memberId,
    email: row.email,
    name: row.name,
    // Contractual notice: the bulk-mail objection does not apply.
    optOut: false,
    vars: { name: row.name, membershipNumber: row.membershipNumber, year: String(options.year), open: formatMoney(row.openCents, "de-DE"), dueDate: germanDate(row.dueDate), organization: org.name },
  }));

  let campaignId: string;
  try {
    campaignId = (await sendBulkMail({ moduleKey: "members", recipients, subject: texts.subject({ year: options.year }), body: texts.body, actor })).id;
  } catch (error) {
    // Nothing was queued: undo only this call's claims (new markers removed, reclaimed ones restored).
    await db.memberDueReminder.deleteMany({ where: { id: { in: created.map((row) => row.id) }, campaignId: null } });
    for (const row of reclaimed) await db.memberDueReminder.updateMany({ where: { id: row.id, campaignId: null }, data: { campaignId: row.campaignId } });
    throw error;
  }
  try {
    await db.memberDueReminder.updateMany({ where: { id: { in: claimedIds } }, data: { campaignId: campaignId || null } });
  } catch (error) {
    console.error("[members] reminder bookkeeping failed:", error instanceof Error ? error.message : error);
  }
  return { ok: true, sent: rows.length, noEmail: preview.noEmail };
}
