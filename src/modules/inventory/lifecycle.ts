import "server-only";

import { getDb } from "@/shared/db";
import { defineLifecycle } from "@/shared/modules/lifecycle";

/** Stored in place of a deleted member's name on returned loans (the item history stays). */
export const ANONYMISED_BORROWER = "—";

/**
 * DSGVO Art. 17: when a member is deleted, loans no longer point to them, and returned loans lose
 * the borrower's name. An open loan keeps the name while the item is still out, because the club
 * needs it to get the item back (Art. 6(1)(f)); it is anonymised once the loan is returned.
 */
export async function anonymiseMemberLoans(memberId: string): Promise<{ anonymised: number; unlinked: number }> {
  const rows = await getDb().$queryRaw<{ anonymised: boolean }[]>`
    UPDATE inventory_loans
    SET "borrowerMemberId" = NULL,
        "borrowerName" = CASE WHEN "returnedAt" IS NULL THEN "borrowerName" ELSE ${ANONYMISED_BORROWER} END,
        "anonymiseOnReturn" = ("returnedAt" IS NULL)
    WHERE "borrowerMemberId" = ${memberId}
    RETURNING ("returnedAt" IS NOT NULL) AS anonymised
  `;
  const anonymised = rows.filter((row) => row.anonymised).length;
  return { anonymised, unlinked: rows.length - anonymised };
}

export const lifecycle = defineLifecycle({
  moduleKey: "inventory",
  onMemberDeleted: async (memberId) => {
    await anonymiseMemberLoans(memberId);
  },
});
