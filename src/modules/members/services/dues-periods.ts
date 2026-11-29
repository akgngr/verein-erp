import type { DuesBillingCycle } from "@prisma/client";

export const DUES_BILLING_CYCLES = ["YEARLY", "HALF_YEARLY", "QUARTERLY", "MONTHLY"] as const;

export const DUES_PERIOD_KEY_PATTERN = /^(YEAR|H[12]|Q[1-4]|M(0[1-9]|1[0-2]))$/;

const monthsPerPeriod = { YEARLY: 12, HALF_YEARLY: 6, QUARTERLY: 3, MONTHLY: 1 };

export function listDuesPeriods(cycle: DuesBillingCycle) {
  const length = monthsPerPeriod[cycle];
  return Array.from({ length: 12 / length }, (_, index) => {
    const periodNumber = index + 1;
    const key = {
      YEARLY: "YEAR",
      HALF_YEARLY: `H${periodNumber}`,
      QUARTERLY: `Q${periodNumber}`,
      MONTHLY: `M${String(periodNumber).padStart(2, "0")}`,
    }[cycle];
    return { key, startMonth: index * length, endMonth: periodNumber * length - 1 };
  });
}

export const DUES_PERIOD_KEYS = DUES_BILLING_CYCLES.flatMap((cycle) => listDuesPeriods(cycle).map(({ key }) => key));

export function calculatePeriodDueCents(input: {
  annualCents: number;
  year: number;
  period: ReturnType<typeof listDuesPeriods>[number];
  joinDate: Date;
  exitDate: Date | null;
  proRata: boolean;
}) {
  const { annualCents, year, period, joinDate, exitDate, proRata } = input;
  const start = new Date(Date.UTC(year, period.startMonth, 1));
  const end = new Date(Date.UTC(year, period.endMonth + 1, 0));
  if (joinDate > end || (exitDate && exitDate < start)) return 0;
  const firstMonth = joinDate > start ? joinDate.getUTCMonth() : period.startMonth;
  const lastMonth = exitDate && exitDate < end ? exitDate.getUTCMonth() : period.endMonth;
  if (lastMonth < firstMonth) return 0;
  const billingStart = proRata && joinDate.getUTCFullYear() === year ? joinDate.getUTCMonth() : 0;
  const startMonth = proRata ? firstMonth : period.startMonth;
  const endMonth = proRata ? lastMonth : period.endMonth;
  const cumulativeCents = (months: number) => Math.floor((annualCents * months + 6) / 12);
  return cumulativeCents(endMonth - billingStart + 1) - cumulativeCents(startMonth - billingStart);
}
