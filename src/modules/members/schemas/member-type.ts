import { z } from "zod";

import { DUES_BILLING_CYCLES } from "../services/dues-periods";

/**
 * Üyelik türü konfigürasyonu doğrulama şeması (Faz 3 eklemeleri).
 *
 * KARAR: Tür eklenemez/silinmez (enum sabittir — bkz. prisma şema karar notu);
 * yalnızca yıllık aidat tutarı ve aktiflik güncellenir. Tutar "" / null =
 * henüz belirlenmedi (aidat üretimi o türü atlar); "0" = aidat yok.
 */

function emptyToNull<T extends z.ZodType>(schema: T) {
  return z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    schema,
  );
}

export const memberTypeConfigUpdateSchema = z.object({
  type: z.enum(["ASIL", "ONURSAL", "FAHRI", "DESTEKCI"]),
  annualDue: emptyToNull(
    z.string().trim().max(14, "members.validation.amountTooLarge").nullable(),
  ),
  reminderFeeCents: z.array(z.number().int().min(0).max(999_999_999)).length(3).optional(),
  passOnReturnFees: z.boolean().optional(),
  billingCycle: z.enum(DUES_BILLING_CYCLES).optional(),
  proRata: z.boolean().default(false),
  admissionFee: emptyToNull(
    z.string().trim().max(14, "members.validation.amountTooLarge").nullable(),
  )
    .optional()
    .default(null),
  isActive: z.boolean(),
});

export type MemberTypeConfigUpdateInput = z.infer<typeof memberTypeConfigUpdateSchema>;
