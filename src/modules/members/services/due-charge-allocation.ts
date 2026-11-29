/** A combined payment settles the contribution principal first, then existing fees in ledger order. */
export function allocateDuePayment(
  amountCents: number,
  principalOpenCents: number,
  charges: readonly { chargeId: string; openCents: number }[],
) {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) return null;
  const principalCents = Math.min(amountCents, Math.max(0, principalOpenCents));
  let remainingCents = amountCents - principalCents;
  const chargePayments: { chargeId: string; amountCents: number }[] = [];
  for (const charge of charges) {
    if (remainingCents === 0) break;
    const cents = Math.min(remainingCents, Math.max(0, charge.openCents));
    if (cents === 0) continue;
    chargePayments.push({ chargeId: charge.chargeId, amountCents: cents });
    remainingCents -= cents;
  }
  if (remainingCents !== 0) return null;
  return { principalCents, chargePayments };
}
