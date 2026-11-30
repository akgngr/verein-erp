/**
 * #674: Aidat hatırlatma kuralları (saf; test edilebilir). Kademe 1 vadeden en az `days` gün sonra, sonraki
 * kademeler bir önceki hatırlatmadan en az `days` gün sonra gönderilebilir. Kademe atlanmaz, tekrar edilmez.
 */
export const REMINDER_LEVELS = [1, 2, 3] as const;
export type ReminderLevel = (typeof REMINDER_LEVELS)[number];
export const DEFAULT_REMINDER_DAYS = 14;

const DAY = 86_400_000;

export type ReminderCandidateInput = {
  dueDate: string; // YYYY-MM-DD
  openCents: number;
  status: string;
  /** Gönderilmiş en yüksek kademe ve zamanı (yoksa null) */
  lastLevel: number | null;
  lastSentAt: Date | null;
  hasSepaMandate: boolean;
};

export type ReminderSkip = "notOpen" | "notDue" | "wrongLevel" | "tooSoon" | "sepa";

/** Bu aidat satırına `level` kademesi bugün gönderilebilir mi? Gönderilemezse nedeni. */
export function reminderEligibility(
  input: ReminderCandidateInput,
  options: { level: ReminderLevel; days: number; today: string; includeSepa: boolean },
): ReminderSkip | null {
  if (input.openCents <= 0 || !["OPEN", "PARTIAL", "PAID"].includes(input.status)) return "notOpen";
  if (!options.includeSepa && input.hasSepaMandate) return "sepa";
  const today = Date.parse(`${options.today}T00:00:00Z`);
  if ((input.lastLevel ?? 0) !== options.level - 1) return "wrongLevel";
  if (options.level === 1) {
    if (today - Date.parse(`${input.dueDate}T00:00:00Z`) < options.days * DAY) return "notDue";
    return null;
  }
  if (!input.lastSentAt || today - Date.parse(`${berlinDay(input.lastSentAt)}T00:00:00Z`) < options.days * DAY) return "tooSoon";
  return null;
}

export function berlinDay(value: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
}

/** dd.MM.yyyy */
export function germanDate(isoDay: string): string {
  const [year, month, day] = isoDay.split("-");
  return `${day}.${month}.${year}`;
}
