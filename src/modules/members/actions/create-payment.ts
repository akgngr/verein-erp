"use server";

import { getDb } from "@/shared/db";
import { centsToDecimalString, toCents } from "@/shared/money";
import { buildUserLabel } from "@/shared/utils";
import type { ActionResult } from "@/shared/types/action";

import { ActionError, createAction } from "@/modules/auth/server";

import { memberPaymentsPermissions } from "../permissions";
import { paymentCreateSchema } from "../schemas/payment";
import { allocateReceiptNumber, runWithReceiptNumberRetry } from "../services/receipt-number";
import { lockDueForPayment } from "../services/due-charge-ledger";
import { decimalToCents, recalculateDueStatus } from "../services/dues-calculation";
import { checkDueOverpayment } from "../services/dues-rules";
import { berlinYear, parseDateOnly } from "../utils";
import { checkDueYear, checkPaymentDate, hasProblems } from "../services/date-rules";

/**
 * Aidat ödemesi kaydı + makbuz numarası (Faz 4, 4.6).
 * KARAR: Ödemeler ASLA sert silinmez — yanlış kayıt voidPaymentAction ile iptal
 * edilir (neden zorunlu). Muhasebe fişi (sourceType = "MEMBER_PAYMENT") üyelik
 * aktarımıyla (accounting member-sync) oluşturulur; burada yazılmaz.
 */
export async function createPaymentAction(
  input: unknown,
): Promise<ActionResult<{ id: string; receiptNumber: string }>> {
  const run = createAction({
    permission: { definition: memberPaymentsPermissions, action: "create" },
    schema: paymentCreateSchema,
    handler: async ({ input, user, audit }) => {
      const db = getDb();

      const member = await db.member.findFirst({
        where: { id: input.memberId, deletedAt: null },
      });
      if (!member) {
        throw new ActionError("members.errors.memberNotFound", {
          memberId: ["members.validation.memberRequired"],
        });
      }

      const cents = toCents(input.amount);
      if (cents === null || cents <= 0) {
        throw new ActionError("members.errors.amountInvalid", {
          amount: ["members.validation.amountInvalid"],
        });
      }
      if (cents > 999_999_999) {
        throw new ActionError("members.errors.amountTooLarge", {
          amount: ["members.validation.amountTooLarge"],
        });
      }

      const paidAt = parseDateOnly(input.paidAt);
      if (!paidAt) {
        throw new ActionError("members.errors.paymentDateInvalid", {
          paidAt: ["members.validation.paymentDateInvalid"],
        });
      }
      // KARAR: Ödeme tarihi gelecekte ve üyenin giriş tarihinden önce olamaz; aidat yılı
      // üyelik yılları içinde olmalı (ör. 2026'da giren üyeye 1980 tarihli ödeme girilemez).
      const today = berlinTodayStart();
      const dateProblems = {
        ...checkPaymentDate({ paidAt, joinDate: member.joinDate, today }),
        ...checkDueYear({ year: input.dueYear, joinDate: member.joinDate, exitDate: member.exitDate, today }),
      };
      if (hasProblems(dateProblems)) throw new ActionError("members.errors.datesInvalid", dateProblems);

      const createdByLabel = buildUserLabel(user.name, user.email);
      const year = berlinYear(paidAt);

      const periodKey = input.duePurpose === "ADMISSION" ? "YEAR" : input.duePeriodKey;
      const created = await runWithReceiptNumberRetry(() =>
        db.$transaction(async (tx) => {
          // Fazla ödeme koruması (#578, #675): ilgili (yıl, amaç) aidat satırı varsa ödeme kalan açık tutarı aşamaz.
          const due = await tx.memberDue.findUnique({
            where: {
              memberId_year_purpose_periodKey: {
                periodKey,
                memberId: member.id,
                year: input.dueYear,
                purpose: input.duePurpose,
              },
            },
            select: { id: true, amountDue: true },
          });
          if (!due && input.duePurpose === "ANNUAL") {
            const hasPeriodDues = await tx.memberDue.findFirst({
              where: { memberId: member.id, year: input.dueYear, purpose: "ANNUAL" },
              select: { id: true },
            });
            if (periodKey !== "YEAR" || hasPeriodDues) throw new ActionError("members.errors.duesNotFound");
          }
          if (due) {
            await lockDueForPayment(tx, due.id);
            const paidAgg = await tx.memberPayment.aggregate({
              where: {
                memberId: member.id,
                dueYear: input.dueYear,
                duePurpose: input.duePurpose,
                duePeriodKey: periodKey,
                voidedAt: null,
              },
              _sum: { amount: true },
            });
            const check = checkDueOverpayment(
              decimalToCents(due.amountDue),
              decimalToCents(paidAgg._sum.amount),
              cents,
            );
            if (!check.ok) {
              const remaining = (check.remainingOpenCents / 100).toFixed(2).replace(".", ",");
              throw new ActionError(
                "members.errors.paymentExceedsOpenDue",
                { amount: ["members.validation.paymentExceedsOpenDue"] },
                { remaining },
              );
            }
          }

          const { sequence, receiptNumber } = await allocateReceiptNumber(tx, year);
          const payment = await tx.memberPayment.create({
            data: {
              year,
              sequence,
              receiptNumber,
              memberId: member.id,
              dueYear: input.dueYear,
              duePurpose: input.duePurpose,
              duePeriodKey: periodKey,
              amount: centsToDecimalString(cents),
              method: input.method,
              paidAt,
              reference: input.reference,
              createdById: user.id,
              createdByLabel,
            },
          });
          // Faz 3 eklemeleri: ilgili aidat satırının durumu aynı
          // transaction içinde yeniden hesaplanır (satır yoksa işlem yok).
          await recalculateDueStatus(tx, member.id, input.dueYear, input.duePurpose, periodKey);
          return payment;
        }),
      );

      // Gizlilik (Faz 4 kuralı): audit'te üye numarası kullanılır, ad yazılmaz.
      await audit({
        action: "CREATE",
        entity: "MemberPayment",
        entityId: created.id,
        after: {
          receiptNumber: created.receiptNumber,
          memberNumber: member.membershipNumber,
          dueYear: created.dueYear,
          duePurpose: created.duePurpose,
          amountCents: cents,
          method: created.method,
          paidAt: created.paidAt.toISOString().slice(0, 10),
        },
      });

      return { id: created.id, receiptNumber: created.receiptNumber };
    },
  });

  return run(input) as Promise<ActionResult<{ id: string; receiptNumber: string }>>;
}

/** Berlin bugünü (UTC gece yarısı) — gelecek tarih karşılaştırması için. */
function berlinTodayStart(): Date {
  const parts = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");
  return new Date(Date.UTC(get("year"), get("month") - 1, get("day")));
}
