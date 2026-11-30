import "server-only";

import { getApiDeliveryOutcomes, isEmailChannelReady, sendBulkMail } from "@/modules/mailings/server";
import { getOrganizationProfile } from "@/modules/organization/server";
import { listUsableModuleKeys } from "@/modules/system/automation";
import { getDb } from "@/shared/db";
import type { Recipient } from "@/shared/mailings/define";
import { formatMoney } from "@/shared/money";

import { createDueCharge, openDueChargeSelection, sumOpenDueCharges } from "./due-charge-ledger";
import { decimalToCents } from "./dues-calculation";
import { berlinDay, germanDate, reminderEligibility, type ReminderLevel, type ReminderSkip } from "./dues-reminder-rules";

export type ReminderOptions = { year: number; level: ReminderLevel; days: number; includeSepa: boolean };
type Actor = { id: string; label: string };

export type ReminderCandidate = { dueId: string; memberId: string; name: string; membershipNumber: string; email: string | null; openCents: number; newFeeCents: number; dueDate: string; /** Bu kademenin kampanyası başarısız olmuş kaydı (yeniden gönderilir) */ retry: { id: string; campaignId: string } | null };
export type ReminderPreview = { ready: ReminderCandidate[]; noEmail: number; skipped: Partial<Record<ReminderSkip, number>> };

/** Kademe için gönderilebilir aidat satırları (e-postası olmayanlar ayrıca sayılır). IBAN okunmaz. */
export async function previewDueReminders(options: ReminderOptions, now = new Date()): Promise<ReminderPreview> {
  const db = getDb();
  const pageSize = 500;
  const today = berlinDay(now);
  const hasMailings = (await listUsableModuleKeys()).includes("mailings");
  const configs = await db.membershipTypeConfig.findMany({ select: { type: true, reminderFeeCents: true } });
  const feesByType = new Map(configs.map((config) => [config.type, config.reminderFeeCents[options.level - 1] ?? 0]));
  const ready: ReminderCandidate[] = [];
  const skipped: Partial<Record<ReminderSkip, number>> = {};
  let noEmail = 0;
  let afterId: string | undefined;

  for (;;) {
    const dues = await db.memberDue.findMany({
      where: {
        year: options.year,
        OR: [
          { status: { in: ["OPEN", "PARTIAL"] } },
          { status: "PAID", charges: { some: { voidedAt: null } } },
        ],
        member: { deletedAt: null, status: { in: ["ACTIVE", "PASSIVE"] } },
        ...(afterId ? { id: { gt: afterId } } : {}),
      },
      select: {
        id: true, memberId: true, purpose: true, periodKey: true, amountDue: true, status: true, dueDate: true,
        charges: openDueChargeSelection,
        member: { select: { type: true, firstName: true, lastName: true, membershipNumber: true, email: true, sepaMandateReference: true } },
        reminders: { orderBy: { level: "desc" }, select: { id: true, level: true, sentAt: true, campaignId: true } },
      },
      orderBy: { id: "asc" },
      take: pageSize,
    });
    if (!dues.length) break;
    const [paid, outcomes] = await Promise.all([
      db.memberPayment.groupBy({ by: ["memberId", "duePurpose", "duePeriodKey"], where: { dueYear: options.year, voidedAt: null, memberId: { in: dues.map((due) => due.memberId) } }, _sum: { amount: true } }),
      hasMailings ? getApiDeliveryOutcomes("members", dues.flatMap((due) => due.reminders.flatMap((row) =>
        row.campaignId ? [{ campaignId: row.campaignId, recipientId: due.memberId, email: due.member.email }] : [],
      ))) : null,
    ]);
    const paidBy = new Map(paid.map((row) => [`${row.memberId}:${row.duePurpose}:${row.duePeriodKey}`, decimalToCents(row._sum.amount)]));

    for (const due of dues) {
      const principalOpenCents = due.status === "PAID"
        ? 0
        : Math.max(0, decimalToCents(due.amountDue) - (paidBy.get(`${due.memberId}:${due.purpose}:${due.periodKey}`) ?? 0));
      const openCents = principalOpenCents + sumOpenDueCharges(due.charges);
      const dueDate = due.dueDate.toISOString().slice(0, 10);
      const reminders = due.reminders.map((row) => ({
        ...row,
        outcome: row.campaignId ? outcomes?.get(row.campaignId)?.get(due.memberId) : undefined,
      }));
      const last = reminders.find((row) => row.outcome?.status === "sent");
      const lastSentAt = last?.outcome?.status === "sent" ? last.outcome.sentAt ?? last.sentAt : null;
      const sameLevel = reminders.find((row) => row.level === options.level);
      const failedSameLevel = sameLevel?.outcome?.status === "retry" ? sameLevel : undefined;
      const skip = reminderEligibility(
        { dueDate, openCents, status: due.status, lastLevel: last?.level ?? null, lastSentAt, hasSepaMandate: Boolean(due.member.sepaMandateReference) },
        { level: options.level, days: options.days, today, includeSepa: options.includeSepa },
      ) ?? (sameLevel && !failedSameLevel ? "wrongLevel" : null);
      if (skip) {
        skipped[skip] = (skipped[skip] ?? 0) + 1;
        continue;
      }
      const email = due.member.email?.trim() || null;
      if (!email) noEmail += 1;
      ready.push({ dueId: due.id, memberId: due.memberId, name: `${due.member.firstName} ${due.member.lastName}`.trim(), membershipNumber: due.member.membershipNumber, email, openCents, newFeeCents: failedSameLevel ? 0 : feesByType.get(due.member.type) ?? 0, dueDate, retry: failedSameLevel?.campaignId ? { id: failedSameLevel.id, campaignId: failedSameLevel.campaignId } : null });
    }
    if (dues.length < pageSize) break;
    afterId = dues[dues.length - 1].id;
  }

  // Preserve the report order and which member is first for a shared email address.
  ready.sort((a, b) => a.membershipNumber.localeCompare(b.membershipNumber));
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
    vars: { name: row.name, membershipNumber: row.membershipNumber, year: String(options.year), open: formatMoney(row.openCents + row.newFeeCents, "de-DE"), dueDate: germanDate(row.dueDate), organization: org.name },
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
    await db.$transaction(async (tx) => {
      await tx.memberDueReminder.updateMany({ where: { id: { in: claimedIds } }, data: { campaignId: campaignId || null } });
      for (const row of rows) {
        if (row.newFeeCents > 0) await createDueCharge(tx, {
          dueId: row.dueId, kind: "REMINDER_FEE", sourceKey: String(options.level), amountCents: row.newFeeCents,
          reason: "DUE_REMINDER", actorId: actor.id,
        });
      }
    });
  } catch (error) {
    console.error("[members] reminder bookkeeping failed:", error instanceof Error ? error.message : error);
  }
  return { ok: true, sent: rows.length, noEmail: preview.noEmail };
}
