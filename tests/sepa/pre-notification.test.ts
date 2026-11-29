import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  debtorRefOf,
  formatPreNotificationLines,
  germanDate,
  groupPreNotifications,
  isPreNotificationLate,
  preNotificationLeadDays,
  PRE_NOTIFICATION_MIN_DAYS,
} from "../../src/modules/sepa/lib/pre-notification";

const line = (amountCents: number, mandateReference = "M-1", remittance = "Mitgliedsbeitrag 2026") => ({ amountCents, mandateReference, remittance });

describe("SEPA pre-notification (#672)", () => {
  it("resolves the payer from the stored reference, or from a member-dues source key", () => {
    assert.deepEqual(debtorRefOf({ debtorKind: "GUARDIAN", debtorId: "g1", sourceKey: "charge-1" }, "COURSE_FEES"), { kind: "GUARDIAN", id: "g1" });
    assert.deepEqual(debtorRefOf({ debtorKind: null, debtorId: null, sourceKey: "m1:2026" }, "MEMBER_DUES"), { kind: "MEMBER", id: "m1" });
    assert.equal(debtorRefOf({ debtorKind: null, debtorId: null, sourceKey: "charge-1" }, "COURSE_FEES"), null);
    assert.equal(debtorRefOf({ debtorKind: "OTHER", debtorId: "x", sourceKey: "charge-1" }, "COURSE_FEES"), null);
  });

  it("counts calendar days in Europe/Berlin and flags a lead time under 14 days", () => {
    // 23:30 UTC on 30 Nov is already 1 Dec in Berlin.
    assert.equal(preNotificationLeadDays(new Date("2026-11-30T23:30:00Z"), "2026-12-15"), 14);
    assert.equal(preNotificationLeadDays(new Date("2026-11-30T12:00:00Z"), "2026-12-15"), 15);
    assert.equal(PRE_NOTIFICATION_MIN_DAYS, 14);
    assert.equal(isPreNotificationLate(new Date("2026-12-05T10:00:00Z"), "2026-12-15"), true);
    assert.equal(isPreNotificationLate(new Date("2026-12-01T10:00:00Z"), "2026-12-15"), false);
  });

  it("sends one email per payer and per address, and counts payers without email", () => {
    const contacts = new Map([
      ["GUARDIAN:g1", { name: "Eva Muster", email: "eva@example.org" }],
      ["MEMBER:m1", { name: "Max Muster", email: " EVA@example.org " }],
      ["MEMBER:m2", { name: "Ohne Mail", email: null }],
    ]);
    const { groups, missing } = groupPreNotifications(
      [
        { ref: { kind: "GUARDIAN", id: "g1" }, line: line(3000, "G-1", "Kurs A") },
        { ref: { kind: "GUARDIAN", id: "g1" }, line: line(2000, "G-1", "Kurs B") },
        { ref: { kind: "MEMBER", id: "m1" }, line: line(6000) },
        { ref: { kind: "MEMBER", id: "m2" }, line: line(6000) },
        { ref: { kind: "MEMBER", id: "m2" }, line: line(1000) },
        { ref: { kind: "MEMBER", id: "gone" }, line: line(1000) },
        { ref: null, line: line(500) },
      ],
      contacts,
    );
    // Shared address: all three lines in one email, so none are lost to per-address de-duplication.
    assert.equal(groups.length, 1);
    assert.equal(groups[0].email, "eva@example.org");
    assert.equal(groups[0].lines.length, 3);
    assert.equal(groups[0].totalCents, 11000);
    // m2 (no email), a deleted member and an unresolved item.
    assert.equal(missing, 3);
  });

  it("formats lines and German dates without an IBAN", () => {
    assert.equal(germanDate("2026-12-15"), "15.12.2026");
    const text = formatPreNotificationLines([line(1234, "M-7", "Beitrag")], (row) => `${row.amountCents} ${row.mandateReference} ${row.remittance}`);
    assert.equal(text, "- 1234 M-7 Beitrag");
  });

  it("the service claims the run once, bypasses bulk-mail opt-out and never puts an IBAN in mail variables", () => {
    const src = readFileSync("src/modules/sepa/services/pre-notification.ts", "utf8");
    assert.match(src, /where: \{ id: run\.id, status: "CREATED", preNotifiedAt: run\.preNotifiedAt, preNotificationCampaignId: run\.preNotificationCampaignId \}/);
    assert.match(src, /optOut: false/);
    assert.doesNotMatch(src, /ibanMasked|ibanHash|sepaIban|\biban\b/, "no IBAN field is read or sent");
    const runs = readFileSync("src/modules/sepa/services/runs.ts", "utf8");
    assert.match(runs, /debtorKind: item\.subject\?\.kind \?\? null/);
    for (const lang of ["de", "tr"]) {
      const messages = JSON.parse(readFileSync(`src/modules/sepa/messages/${lang}.json`, "utf8"));
      assert.doesNotMatch(messages.preNotificationMail.body, /iban/i);
      for (const key of ["{name}", "{lines}", "{total}", "{collectionDate}", "{creditorId}", "{organization}"]) assert.ok(messages.preNotificationMail.body.includes(key), `${lang} body has ${key}`);
    }
  });

  it("#673 review: checks the channel first, allows a resend only after a failed campaign, and never releases the claim once queued", async () => {
    const src = readFileSync("src/modules/sepa/services/pre-notification.ts", "utf8");
    const ready = src.indexOf("isEmailChannelReady()");
    const claim = src.indexOf("preNotifiedAt: now, preNotificationCampaignId: null");
    assert.ok(ready > 0 && claim > ready, "channel check runs before the claim");
    // The rollback lives only in the catch of sendBulkMail; the bookkeeping update has its own catch without it.
    const enqueue = src.slice(src.indexOf("sent = await sendBulkMail("), src.indexOf("#673 review (P2)"));
    assert.match(enqueue, /catch \(error\) \{[\s\S]*preNotifiedAt: run\.preNotifiedAt/);
    const bookkeeping = src.slice(src.indexOf("#673 review (P2)"), src.indexOf("return { ok: true"));
    assert.doesNotMatch(bookkeeping, /preNotifiedAt:/);
    const { isFailedCampaign } = await import("../../src/modules/sepa/lib/pre-notification");
    assert.equal(isFailedCampaign("FAILED"), true);
    assert.equal(isFailedCampaign("CANCELLED"), true);
    for (const status of ["SENDING", "DONE", "SCHEDULED", "DRAFT"]) assert.equal(isFailedCampaign(status), false);
  });
});
