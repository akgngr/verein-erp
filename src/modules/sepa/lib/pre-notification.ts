/**
 * SEPA ön bildirimi (Vorabankündigung, #672): saf yardımcılar. SEPA kural kitabı, aksi kararlaştırılmadıkça tahsilattan
 * en az 14 takvim günü önce borçluya tutar ve vadeyi bildirmeyi ister. Gönderim e-posta ile; IBAN yazılmaz.
 */
export const PRE_NOTIFICATION_MIN_DAYS = 14;

export type DebtorKind = "MEMBER" | "GUARDIAN";
export type DebtorRef = { kind: DebtorKind; id: string };

/** Kalemin ödeyicisi: kayıtlı yumuşak referans, eski aidat kalemlerinde "<memberId>:<yıl>" kaynak anahtarı. */
export function debtorRefOf(item: { debtorKind: string | null; debtorId: string | null; sourceKey: string }, source: "MEMBER_DUES" | "COURSE_FEES"): DebtorRef | null {
  if ((item.debtorKind === "MEMBER" || item.debtorKind === "GUARDIAN") && item.debtorId) return { kind: item.debtorKind, id: item.debtorId };
  if (source === "MEMBER_DUES") {
    const memberId = item.sourceKey.split(":")[0];
    return memberId ? { kind: "MEMBER", id: memberId } : null;
  }
  return null;
}

/** Europe/Berlin takvim günü (YYYY-MM-DD). */
export function berlinDay(value: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
}

/** Ön bildirim günü ile vade (YYYY-MM-DD) arasındaki takvim günü sayısı. */
export function preNotificationLeadDays(notifiedAt: Date, collectionDate: string): number {
  const from = Date.parse(`${berlinDay(notifiedAt)}T00:00:00Z`);
  const to = Date.parse(`${collectionDate}T00:00:00Z`);
  return Math.round((to - from) / 86_400_000);
}

export function isPreNotificationLate(notifiedAt: Date, collectionDate: string, minDays = PRE_NOTIFICATION_MIN_DAYS): boolean {
  return preNotificationLeadDays(notifiedAt, collectionDate) < minDays;
}

export type PreNotificationLine = { amountCents: number; mandateReference: string; remittance: string };
export type PreNotificationContact = { name: string; email: string | null };
export type PreNotificationGroup = { key: string; name: string; email: string; lines: PreNotificationLine[]; totalCents: number };

/**
 * Kalemleri ödeyiciye göre toplar (aynı velinin birden çok kurs ücreti tek e-posta). E-postası olmayan veya
 * çözülemeyen ödeyiciler `missing` sayılır. Aynı adresi paylaşan ödeyiciler de tek e-postada birleşir; aksi halde
 * toplu gönderim adres başına tekilleştirdiği için kalemler kaybolurdu.
 */
export function groupPreNotifications(
  items: { ref: DebtorRef | null; line: PreNotificationLine }[],
  contacts: Map<string, PreNotificationContact>,
): { groups: PreNotificationGroup[]; missing: number } {
  const groups = new Map<string, PreNotificationGroup>();
  const missingKeys = new Set<string>();
  let unresolved = 0;
  for (const { ref, line } of items) {
    if (!ref) {
      unresolved += 1;
      continue;
    }
    const debtorKey = `${ref.kind}:${ref.id}`;
    const contact = contacts.get(debtorKey);
    const email = contact?.email?.trim().toLowerCase();
    if (!contact || !email) {
      missingKeys.add(debtorKey);
      continue;
    }
    const group = groups.get(email) ?? { key: debtorKey, name: contact.name, email, lines: [], totalCents: 0 };
    group.lines.push(line);
    group.totalCents += line.amountCents;
    groups.set(email, group);
  }
  return { groups: [...groups.values()], missing: missingKeys.size + unresolved };
}

/** E-posta gövdesindeki kalem listesi (düz metin; bir satır bir kalem). */
export function formatPreNotificationLines(lines: PreNotificationLine[], format: (line: PreNotificationLine) => string): string {
  return lines.map((line) => `- ${format(line)}`).join("\n");
}

/** dd.MM.yyyy (Almanca tarih; vade gösterimi). */
export function germanDate(isoDay: string): string {
  const [year, month, day] = isoDay.split("-");
  return `${day}.${month}.${year}`;
}

/** Ön bildirim kampanyası bütünüyle başarısız/iptal mi (yeniden gönderilebilir)? */
export function isFailedCampaign(status: string): boolean {
  return status === "FAILED" || status === "CANCELLED";
}
