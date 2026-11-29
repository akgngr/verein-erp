/**
 * Pure pro-rata dues calculation and admission-fee rules (#675).
 * No DB or Next.js imports so edge cases can be unit-tested directly.
 *
 * Rounding rule (commercial half-up / kaufmaennische Rundung):
 *   When `proRata` is enabled and active months `m` in `year` is 1..11:
 *     amountCents = Math.floor((annualAmountCents * m + 6) / 12)
 *   - Remainder >= 6/12 (0.5 cent or more) rounds UP to the next cent.
 *   - Remainder < 6/12 rounds DOWN.
 *   - Pure integer arithmetic (no IEEE-754 floating-point drift).
 *   - Full year (12 months) returns `annualAmountCents` unchanged.
 *   - 0 active months returns 0.
 *
 * Active months rule (UTC calendar months 1..12, inclusive):
 *   - Join year (`joinYear === year`): `startMonth = joinMonth` (Jan -> 12 months, Dec -> 1 month).
 *   - Earlier join (`joinYear < year`): `startMonth = 1`.
 *   - Later join (`joinYear > year`): 0 months.
 *   - Leave year (`exitDate` set and `exitYear === year`): `endMonth = exitMonth` (Jun -> 6 months, Dec -> 12 months).
 *   - Earlier leave (`exitYear < year`): 0 months.
 *   - No exit or later leave (`exitYear > year`): `endMonth = 12`.
 *   - Join and leave in the same year: `endMonth - startMonth + 1` (0 if exit < join).
 */

export type ProRataDueInput = {
  /** Annual dues amount in integer cents (must be >= 0). */
  annualAmountCents: number;
  /** Target dues year (e.g. 2026). */
  year: number;
  /** Member join date (@db.Date stored at UTC midnight). */
  joinDate: Date;
  /** Optional member exit date (@db.Date stored at UTC midnight). */
  exitDate: Date | null;
  /** Whether pro-rata billing is enabled on the membership type. */
  proRata: boolean;
};

export type ProRataDueResult = {
  /** Calculated due amount in integer cents. */
  amountCents: number;
  /** Billable calendar months in `year` (0..12). */
  months: number;
  /** True when pro-rata reduced the full-year due (`proRata && 1 <= months < 12`). */
  isProRata: boolean;
};

/**
 * Counts the inclusive calendar months (0..12) a member is active in `year`.
 */
export function countActiveMonthsInYear(
  year: number,
  joinDate: Date,
  exitDate: Date | null,
): number {
  const joinYear = joinDate.getUTCFullYear();
  if (joinYear > year) return 0;

  const startMonth = joinYear === year ? joinDate.getUTCMonth() + 1 : 1;

  let endMonth = 12;
  if (exitDate !== null) {
    const exitYear = exitDate.getUTCFullYear();
    if (exitYear < year) return 0;
    if (exitYear === year) {
      endMonth = exitDate.getUTCMonth() + 1;
    }
  }

  if (endMonth < startMonth) return 0;
  return endMonth - startMonth + 1;
}

/**
 * Calculates integer-cent dues for `year`, applying commercial half-up
 * pro-rata rounding (`floor((amount * months + 6) / 12)`) when `proRata` is on.
 */
export function calculateProRataDueCents(input: ProRataDueInput): ProRataDueResult {
  const { annualAmountCents, year, joinDate, exitDate, proRata } = input;
  if (!Number.isFinite(annualAmountCents) || annualAmountCents <= 0) {
    return { amountCents: 0, months: 0, isProRata: false };
  }

  const normalizedAnnual = Math.trunc(annualAmountCents);

  if (!proRata) {
    const joinYear = joinDate.getUTCFullYear();
    if (joinYear > year) {
      return { amountCents: 0, months: 0, isProRata: false };
    }
    return { amountCents: normalizedAnnual, months: 12, isProRata: false };
  }

  const months = countActiveMonthsInYear(year, joinDate, exitDate);
  if (months <= 0) {
    return { amountCents: 0, months: 0, isProRata: false };
  }
  if (months >= 12) {
    return { amountCents: normalizedAnnual, months: 12, isProRata: false };
  }

  const amountCents = Math.floor((normalizedAnnual * months + 6) / 12);
  return { amountCents, months, isProRata: true };
}

/**
 * Resolves whether a newly created member receives a one-time admission fee due.
 * Only ACTIVE members whose membership type has a positive integer `admissionFeeCents`
 * receive an automatic admission fee due.
 */
export function resolveAdmissionFeeCents(params: {
  status: "ACTIVE" | "PASSIVE" | "RESIGNED" | "DECEASED";
  admissionFeeCents: number | null | undefined;
}): number | null {
  if (params.status !== "ACTIVE") return null;
  if (
    typeof params.admissionFeeCents !== "number" ||
    !Number.isInteger(params.admissionFeeCents) ||
    params.admissionFeeCents <= 0
  ) {
    return null;
  }
  return params.admissionFeeCents;
}
