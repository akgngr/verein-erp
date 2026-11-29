import "server-only";

import { getDb } from "@/shared/db";

import { parseCamtReturns, type CamtReturn } from "../lib/camt-returns";
import { isReturnCode } from "../lib/mandate-health";
import { markReturned, type Actor } from "./runs";

export type CamtReturnOutcome = "returned" | "alreadyReturned" | "notCollected" | "amountMismatch" | "unknown";
export type CamtReturnRow = { endToEndId: string; reasonCode: string | null; amountCents: number; feeCents: number | null; outcome: CamtReturnOutcome; runId: string | null; runNumber: string | null };

/**
 * #677: camt.053/054 iade kayıtlarını SEPA kalemlerine EndToEndId ve tutarla eşler; eşleşen tahsil edilmiş kalemler
 * mevcut idempotent `markReturned` ile iade edilir (ödeme kaynak modülde iptal edilir, alacak yeniden açılır).
 * Eşleşmeyenler elle işlenmek üzere döner. Aynı dosya tekrar yüklenirse kalemler "zaten iade" olarak görünür.
 */
export async function importCamtReturns(xml: string, actor: Actor): Promise<CamtReturnRow[]> {
  const returns = dedupe(parseCamtReturns(xml));
  if (!returns.length) return [];
  const items = await getDb().sepaDebitItem.findMany({
    where: { endToEndId: { in: returns.map((row) => row.endToEndId) } },
    select: { id: true, runId: true, endToEndId: true, amountCents: true, status: true, run: { select: { number: true } } },
  });
  const byEndToEnd = new Map(items.map((item) => [item.endToEndId, item]));
  const rows: CamtReturnRow[] = [];
  for (const entry of returns) {
    const item = byEndToEnd.get(entry.endToEndId);
    const base = { endToEndId: entry.endToEndId, reasonCode: entry.reasonCode, amountCents: entry.amountCents, feeCents: entry.feeCents, runId: item?.runId ?? null, runNumber: item?.run.number ?? null };
    if (!item) rows.push({ ...base, outcome: "unknown" });
    else if (item.status === "RETURNED") rows.push({ ...base, outcome: "alreadyReturned" });
    else if (item.status !== "COLLECTED") rows.push({ ...base, outcome: "notCollected" });
    else if (item.amountCents !== entry.amountCents) rows.push({ ...base, outcome: "amountMismatch" });
    else {
      const code = entry.reasonCode && isReturnCode(entry.reasonCode) ? entry.reasonCode : null;
      const done = await markReturned(item.runId, item.id, { reason: entry.reasonCode ?? "CAMT", code, feeCents: entry.feeCents }, actor);
      // A concurrent manual return wins; this entry then counts as already returned.
      rows.push({ ...base, outcome: done ? "returned" : "alreadyReturned" });
    }
  }
  return rows;
}

/** Aynı dosyada (ör. 053 + 054 birlikte) tekrar eden EndToEndId bir kez işlenir. */
function dedupe(rows: CamtReturn[]): CamtReturn[] {
  return [...new Map(rows.map((row) => [row.endToEndId, row])).values()];
}
