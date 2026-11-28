/**
 * #677: camt.053 / camt.054 banka bildirimlerinden SEPA-Lastschrift iadelerini (R-işlemleri) okuyan saf ayrıştırıcı.
 * Yalnız iade bilgisi (`RtrInf`) taşıyan işlem ayrıntıları alınır: asıl EndToEndId, ISO iade kodu, tutar ve banka ücreti.
 * Düzenli ifadeyle okunur (DTD/varlık çözümlemesi yok, XXE yok); ad ve IBAN alınmaz.
 */
/** Server action'ların varsayılan gövde sınırı 1 MB; günlük camt.053 ve iade bildirimleri (camt.054) buna sığar. */
export const CAMT_MAX_BYTES = 950_000;

export type CamtReturn = {
  endToEndId: string;
  /** ISO 20022 iade kodu (AM04, MD06 …) veya null */
  reasonCode: string | null;
  /** İade edilen asıl tutar (kuruş, pozitif) */
  amountCents: number;
  /** Bankanın kestiği iade ücreti (kuruş) veya null */
  feeCents: number | null;
  bookingDate: string | null;
};

export class CamtReturnParseError extends Error {}

const tag = (name: string) => `(?:\\w+:)?${name}`;

/** Bir öğenin tüm oluşumlarının iç metni (iç içe aynı ad yoksa yeterli; camt'te Ntry/TxDtls iç içe değildir). */
function all(xml: string, name: string): string[] {
  const re = new RegExp(`<${tag(name)}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag(name)}>`, "g");
  return [...xml.matchAll(re)].map((match) => match[1]);
}

/** "A/B/C" yolundaki ilk öğenin metni. */
function path(xml: string, route: string): string | null {
  let scope: string | null = xml;
  for (const part of route.split("/")) {
    scope = scope === null ? null : (all(scope, part)[0] ?? null);
  }
  return scope === null ? null : decode(scope.trim());
}

function decode(value: string): string {
  return value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

const AMOUNT = (name: string) => new RegExp(`<${tag(name)}((?:\\s[^>]*)?)>\\s*([0-9]+(?:\\.[0-9]{1,2})?)\\s*</${tag(name)}>`, "g");

/** Para birimi özniteliği tırnak türünden bağımsız okunur (Ccy="EUR" veya Ccy='EUR'); yoksa EUR varsayılır. */
function currencyOf(attributes: string): string {
  return /\bCcy\s*=\s*(["'])([A-Z]{3})\1/.exec(attributes)?.[2] ?? "EUR";
}

function toCents(value: string): number {
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

function scopeOf(xml: string, parts: string[]): string | null {
  let scope: string | null = xml;
  for (const part of parts) scope = scope === null ? null : (all(scope, part)[0] ?? null);
  return scope;
}

/** "A/B/Amt" yolundaki ilk tutar (kuruş). EUR dışı bir para birimi null döner (#682 review: tırnaktan bağımsız). */
function amountOf(xml: string, route: string): number | null {
  const parts = route.split("/");
  const last = parts.pop()!;
  const parent = scopeOf(xml, parts);
  if (parent === null) return null;
  const match = AMOUNT(last).exec(parent);
  if (!match || currencyOf(match[1]) !== "EUR") return null;
  return toCents(match[2]);
}

/** Bir kapsamdaki tüm `Rcrd/Amt` kayıtlarının toplamı (#682 review: birden çok ücret kaydı). EUR dışı varsa null. */
function chargeRecordsSum(charges: string): number | null {
  let total = 0;
  let found = false;
  for (const record of all(charges, "Rcrd")) {
    const match = AMOUNT("Amt").exec(record);
    if (!match) continue;
    if (currencyOf(match[1]) !== "EUR") return null;
    total += toCents(match[2]);
    found = true;
  }
  return found ? total : null;
}

const ISO_CODE = /^[A-Z0-9]{4}$/;

/** camt.053/054 içinden iade kalemleri. Belge camt değilse hata; iade yoksa boş liste. */
export function parseCamtReturns(xml: string): CamtReturn[] {
  if (xml.length > CAMT_MAX_BYTES) throw new CamtReturnParseError("sepa.errors.camt.tooLarge");
  if (!/camt\.05[34]/i.test(xml.slice(0, 4000)) && !new RegExp(`<${tag("(?:BkToCstmrStmt|BkToCstmrDbtCdtNtfctn)")}[\\s>]`).test(xml)) {
    throw new CamtReturnParseError("sepa.errors.camt.format");
  }
  const result: CamtReturn[] = [];
  for (const entry of all(xml, "Ntry")) {
    const bookingDate = path(entry, "BookgDt/Dt") ?? path(entry, "BookgDt/DtTm")?.slice(0, 10) ?? null;
    const details = all(entry, "TxDtls");
    for (const tx of details) {
      if (!all(tx, "RtrInf").length) continue;
      const endToEndId = path(tx, "Refs/EndToEndId");
      if (!endToEndId || endToEndId === "NOTPROVIDED") continue;
      const code = path(tx, "RtrInf/Rsn/Cd");
      // Charges carry their own <Amt>; they must never be read as the returned amount.
      const withoutCharges = tx.replace(new RegExp(`<${tag("Chrgs")}[\\s>][\\s\\S]*?</${tag("Chrgs")}>`, "g"), "");
      // Any non-EUR amount in the detail rules the entry out; it must not fall back to the entry total.
      if ([...withoutCharges.matchAll(AMOUNT("Amt"))].some((match) => currencyOf(match[1]) !== "EUR")) continue;
      // Prefer the original transaction amount; a batch entry's Amt is the batch total.
      const amountCents =
        amountOf(withoutCharges, "AmtDtls/InstdAmt/Amt") ?? amountOf(withoutCharges, "AmtDtls/TxAmt/Amt") ?? amountOf(withoutCharges, "Amt") ?? (details.length === 1 ? amountOf(entry, "Amt") : null);
      if (amountCents === null) continue;
      const charges = all(tx, "Chrgs")[0] ?? null;
      const feeCents = charges === null ? null : (amountOf(charges, "TtlChrgsAndTaxAmt") ?? chargeRecordsSum(charges) ?? amountOf(charges, "Amt"));
      result.push({ endToEndId: endToEndId.slice(0, 35), reasonCode: code && ISO_CODE.test(code) ? code : null, amountCents, feeCents, bookingDate });
    }
  }
  return result;
}
