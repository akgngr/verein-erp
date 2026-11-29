"use server";

import { z } from "zod";

import { Prisma } from "@prisma/client";

import { getDb } from "@/shared/db";
import { toCents, centsToDecimalString } from "@/shared/money";
import { buildUserLabel } from "@/shared/utils";
import type { ActionResult } from "@/shared/types/action";

import { ActionError, createAction } from "@/modules/auth/server";

import { memberPaymentsPermissions } from "../permissions";
import {
  dueAddSchema,
  dueDeleteSchema,
  dueUpdateSchema,
  generateDuesSchema,
} from "../schemas/dues";
import { lockDueForPayment } from "../services/due-charge-ledger";
import { recalculateDueStatus } from "../services/dues-calculation";
import { generateDues, getDuesGenerationPreview } from "../services/dues-generation";
import { berlinToday, parseDateOnly } from "../utils";
import { checkDueYear, hasProblems } from "../services/date-rules";

/**
 * Yıllık aidat satırı aksiyonları (Faz 3 eklemeleri).
 *
 * İzin şeması (iş emri § 6 uyarlaması): üretim/ekleme → memberPayments.create;
 * düzenleme/muafiyet/silme → memberPayments.update. Böylece VIEWER raporu
 * görebilir ama yazamaz; TREASURER üretebilir ve düzenleyebilir.
 */

export type GenerateDuesResult = {
  mode: "preview" | "commit";
  year: number;
  eligibleCount: number;
  totalAmountCents: number;
  skippedNoAmountCount: number;
  skippedExistingCount: number;
  created: number | null;
};

/** Toplu aidat üretimi: önce dryRun önizleme, sonra onaylı üretim. */
export async function generateDuesAction(
  input: unknown,
): Promise<ActionResult<GenerateDuesResult>> {
  const run = createAction({
    permission: { definition: memberPaymentsPermissions, action: "create" },
    schema: generateDuesSchema,
    handler: async ({ input, user, audit }) => {
      const dueDate = parseDateOnly(input.dueDate);
      if (!dueDate) {
        throw new ActionError("members.errors.dateInvalid", {
          dueDate: ["members.validation.dueDateInvalid"],
        });
      }
      // İş emri: son ödeme tarihi aidat yılı içinde veya sonrası olmalı.
      const yearStart = new Date(Date.UTC(input.year, 0, 1));
      if (dueDate.getTime() < yearStart.getTime()) {
        throw new ActionError("members.errors.dueBeforeYear", {
          dueDate: ["members.validation.dueDateBeforeYear"],
        });
      }

      if (input.dryRun) {
        const preview = await getDuesGenerationPreview(input.year, input.periodKey);
        return { mode: "preview" as const, ...preview, created: null };
      }

      const result = await generateDues({
        year: input.year,
        dueDate,
        periodKey: input.periodKey,
        userId: user.id,
        userLabel: buildUserLabel(user.name, user.email),
      });

      await audit({
        action: "DUES_GENERATE",
        entity: "MemberDue",
        after: {
          year: input.year,
          created: result.created,
          totalAmountCents: result.totalAmountCents,
          dueDate: input.dueDate,
        },
      });

      return {
        mode: "commit" as const,
        year: input.year,
        eligibleCount: result.created,
        totalAmountCents: result.totalAmountCents,
        skippedNoAmountCount: 0,
        skippedExistingCount: 0,
        created: result.created,
      };
    },
  });

  return run(input) as Promise<ActionResult<GenerateDuesResult>>;
}

/** Tek üyeye tek yıl için aidat satırı ekleme. */
export async function addDueAction(
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  const run = createAction({
    permission: { definition: memberPaymentsPermissions, action: "create" },
    schema: dueAddSchema,
    handler: async ({ input, user, audit }) => {
      const db = getDb();

      const member = await db.member.findFirst({
        where: { id: input.memberId, deletedAt: null },
        select: { id: true, membershipNumber: true, joinDate: true, exitDate: true },
      });
      if (!member) {
        throw new ActionError("members.errors.memberNotFound", {
          memberId: ["members.validation.memberRequired"],
        });
      }
      // Aidat yılı üyelik yılları içinde olmalı.
      const yearProblems = checkDueYear({ year: input.year, joinDate: member.joinDate, exitDate: member.exitDate, today: berlinToday() }, "year");
      if (hasProblems(yearProblems)) throw new ActionError("members.errors.datesInvalid", yearProblems);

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

      const dueDate = parseDateOnly(input.dueDate);
      if (!dueDate) {
        throw new ActionError("members.errors.dateInvalid", {
          dueDate: ["members.validation.dueDateInvalid"],
        });
      }

      if (input.purpose === "ANNUAL") {
        const periodDue = await db.memberDue.findFirst({
          where: { memberId: member.id, year: input.year, purpose: "ANNUAL", periodKey: { not: "YEAR" } },
          select: { id: true },
        });
        if (periodDue) throw new ActionError("members.errors.duesExists");
      }

      let created;
      try {
        created = await db.memberDue.create({
          data: {
            memberId: member.id,
            year: input.year,
            purpose: input.purpose,
            amountDue: centsToDecimalString(cents),
            dueDate,
            note: input.note,
            createdById: user.id,
            createdByLabel: buildUserLabel(user.name, user.email),
          },
        });
      } catch (error) {
        // KARAR: @@unique([memberId, year, purpose, periodKey]) çakışması kullanıcı hatasıdır —
        // P2002'yi anlamlı Türkçe mesaja çeviriyoruz.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          throw new ActionError("members.errors.duesExists", {
            year: ["members.validation.duesExists"],
          });
        }
        throw error;
      }

      await audit({
        action: "DUE_ADD",
        entity: "MemberDue",
        entityId: created.id,
        after: {
          memberNumber: member.membershipNumber,
          year: created.year,
          purpose: created.purpose,
          amountCents: cents,
          dueDate: input.dueDate,
        },
      });

      return { id: created.id };
    },
  });

  return run(input) as Promise<ActionResult<{ id: string }>>;
}

/** Aidat satırı düzenleme (tutar/son ödeme tarihi/not/muafiyet). */
export async function updateDueAction(input: unknown): Promise<ActionResult> {
  const run = createAction({
    permission: { definition: memberPaymentsPermissions, action: "update" },
    schema: dueUpdateSchema,
    handler: async ({ input, audit }) => {
      const db = getDb();

      const cents = toCents(input.amount);
      if (cents === null || cents <= 0) {
        throw new ActionError("members.errors.amountInvalid", {
          amount: ["members.validation.amountInvalid"],
        });
      }

      const dueDate = parseDateOnly(input.dueDate);
      if (!dueDate) {
        throw new ActionError("members.errors.dateInvalid", {
          dueDate: ["members.validation.dueDateInvalid"],
        });
      }

      const due = await db.$transaction(async (tx) => {
        const existing = await tx.memberDue.findFirst({
          where: { id: input.id },
          include: { member: { select: { membershipNumber: true } } },
        });
        if (!existing) throw new ActionError("members.errors.duesNotFound");

        const paidAggregate = await tx.memberPayment.aggregate({
          where: {
            memberId: existing.memberId,
            dueYear: existing.year,
            duePurpose: existing.purpose,
            duePeriodKey: existing.periodKey,
            voidedAt: null,
          },
          _sum: { amount: true },
        });
        const paidCents = Number(paidAggregate._sum.amount?.mul(100).toFixed(0) ?? 0);

        // İş emri: tutar ödenenin altına düşürülemez.
        if (cents < paidCents) {
          throw new ActionError("members.errors.duesBelowPaid", {
            amount: ["members.validation.amountBelowPaid"],
          });
        }

        // Muafiyet: ödemesi olan satır muaf yapılamaz (para gerçekten alındı).
        if (input.waived && paidCents > 0) {
          throw new ActionError("members.errors.duesWaiveWithPayments", {
            waived: ["members.validation.waiveHasPayments"],
          });
        }

        await tx.memberDue.update({
          where: { id: existing.id },
          data: {
            amountDue: centsToDecimalString(cents),
            dueDate,
            note: input.note,
            // KARAR: WAIVED elle verilir/kaldırılır; açık durum yeniden
            // türetilir (recalculateDueStatus PARTIAL/PAID'e çevirebilir).
            status: input.waived ? "WAIVED" : "OPEN",
          },
        });
        await recalculateDueStatus(tx, existing.memberId, existing.year, existing.purpose, existing.periodKey);
        return existing;
      });

      await audit({
        action: "DUE_UPDATE",
        entity: "MemberDue",
        entityId: due.id,
        before: {
          memberNumber: due.member.membershipNumber,
          year: due.year,
          purpose: due.purpose,
          status: due.status,
        },
        after: {
          memberNumber: due.member.membershipNumber,
          year: due.year,
          purpose: due.purpose,
          amountCents: cents,
          dueDate: input.dueDate,
          waived: input.waived,
        },
      });

      return undefined;
    },
  });

  return run(input) as Promise<ActionResult>;
}

/** Aidat satırı silme — yalnızca ödemesi yoksa (yetki: memberPayments.update). */
export async function deleteDueAction(input: unknown): Promise<ActionResult> {
  const run = createAction({
    permission: { definition: memberPaymentsPermissions, action: "update" },
    schema: dueDeleteSchema,
    handler: async ({ input, audit }) => {
      const db = getDb();

      const due = await db.$transaction(async (tx) => {
        const existing = await tx.memberDue.findFirst({
          where: { id: input.id },
          include: { member: { select: { membershipNumber: true } } },
        });
        if (!existing) throw new ActionError("members.errors.duesNotFound");

        await lockDueForPayment(tx, existing.id);
        const charges = await tx.memberDueCharge.count({ where: { dueId: existing.id } });
        if (charges > 0) throw new ActionError("members.errors.dueHasCharges");
        const paymentCount = await tx.memberPayment.count({
          where: {
            memberId: existing.memberId,
            dueYear: existing.year,
            duePurpose: existing.purpose,
            duePeriodKey: existing.periodKey,
            voidedAt: null,
          },
        });
        // İş emri: ödemesi olan satır silinmez (önce ödemeler iptal edilmeli).
        if (paymentCount > 0) {
          throw new ActionError("members.errors.dueHasPayments");
        }

        await tx.memberDue.delete({ where: { id: existing.id } });
        return existing;
      });

      await audit({
        action: "DUE_DELETE",
        entity: "MemberDue",
        entityId: due.id,
        before: {
          memberNumber: due.member.membershipNumber,
          year: due.year,
          purpose: due.purpose,
          status: due.status,
        },
      });

      return undefined;
    },
  });

  return run(input) as Promise<ActionResult>;
}

export async function voidDueChargeAction(input: unknown): Promise<ActionResult> {
  const run = createAction({
    permission: { definition: memberPaymentsPermissions, action: "update" },
    schema: z.object({
      id: z.string().min(1),
      reason: z.string().trim().min(3, "members.validation.dueChargeReason").max(300, "members.validation.note300"),
    }),
    handler: async ({ input, user, audit }) => {
      const changed = await getDb().$transaction(async (tx) => {
        const charge = await tx.memberDueCharge.findUnique({
          where: { id: input.id },
          select: { dueId: true },
        });
        if (!charge) return false;
        await lockDueForPayment(tx, charge.dueId);
        const result = await tx.memberDueCharge.updateMany({
          where: { id: input.id, voidedAt: null, payments: { none: { voidedAt: null } } },
          data: { voidedAt: new Date(), voidedById: user.id, voidReason: input.reason },
        });
        return result.count === 1;
      });
      if (!changed) throw new ActionError("members.errors.dueChargeCannotVoid");
      await audit({ action: "VOID", entity: "MemberDueCharge", entityId: input.id });
      return undefined;
    },
  });
  return run(input) as Promise<ActionResult>;
}
