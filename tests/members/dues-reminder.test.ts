import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { germanDate, reminderEligibility } from "../../src/modules/members/services/dues-reminder-rules";

const base = { dueDate: "2026-03-31", openCents: 6000, status: "OPEN", lastLevel: null, lastSentAt: null, hasSepaMandate: false };
const opts = (level: 1 | 2 | 3, today: string, extra: Partial<{ days: number; includeSepa: boolean }> = {}) => ({ level, today, days: 14, includeSepa: false, ...extra });

describe("members dues reminders (#674)", () => {
  it("level 1 waits the configured days after the due date", () => {
    assert.equal(reminderEligibility(base, opts(1, "2026-04-13")), "notDue");
    assert.equal(reminderEligibility(base, opts(1, "2026-04-14")), null);
  });

  it("levels follow each other, are never repeated or skipped, and respect the gap after the last reminder", () => {
    assert.equal(reminderEligibility(base, opts(2, "2026-06-01")), "wrongLevel");
    const afterFirst = { ...base, lastLevel: 1, lastSentAt: new Date("2026-04-14T09:00:00Z") };
    assert.equal(reminderEligibility(afterFirst, opts(1, "2026-06-01")), "wrongLevel");
    assert.equal(reminderEligibility(afterFirst, opts(2, "2026-04-27")), "tooSoon");
    assert.equal(reminderEligibility(afterFirst, opts(2, "2026-04-28")), null);
    assert.equal(reminderEligibility({ ...afterFirst, lastLevel: 2 }, opts(3, "2026-05-01")), null);
    assert.equal(reminderEligibility({ ...afterFirst, lastLevel: 3 }, opts(3, "2026-06-01")), "wrongLevel");
  });

  it("skips paid, waived and SEPA-mandated dues unless included", () => {
    assert.equal(reminderEligibility({ ...base, openCents: 0 }, opts(1, "2026-06-01")), "notOpen");
    assert.equal(reminderEligibility({ ...base, status: "WAIVED" }, opts(1, "2026-06-01")), "notOpen");
    assert.equal(reminderEligibility({ ...base, status: "PAID" }, opts(1, "2026-06-01")), null);
    assert.equal(reminderEligibility({ ...base, status: "PAID", openCents: 0 }, opts(1, "2026-06-01")), "notOpen");
    assert.equal(reminderEligibility({ ...base, hasSepaMandate: true }, opts(1, "2026-06-01")), "sepa");
    assert.equal(reminderEligibility({ ...base, hasSepaMandate: true }, opts(1, "2026-06-01", { includeSepa: true })), null);
    assert.equal(germanDate("2026-03-31"), "31.03.2026");
  });

  it("the service claims each (due, level) once, keeps the claim once queued, and never reads an IBAN", () => {
    const src = readFileSync("src/modules/members/services/dues-reminders.ts", "utf8");
    assert.match(src, /createManyAndReturn\(\{[\s\S]*skipDuplicates: true/);
    assert.match(src, /optOut: false/);
    assert.match(src, /isEmailChannelReady\(\)/);
    assert.doesNotMatch(src, /sepaIban|iban:/i);
    const bookkeeping = src.slice(src.indexOf("campaignId = (await sendBulkMail("), src.indexOf("return { ok: true"));
    const afterCatch = bookkeeping.slice(bookkeeping.indexOf("throw error;") + 1);
    assert.doesNotMatch(afterCatch, /deleteMany/, "no claim is released after the campaign was queued");
    const schema = readFileSync("src/modules/members/schema.prisma", "utf8");
    assert.match(schema, /@@unique\(\[dueId, level\]\)/);
    const action = readFileSync("src/modules/members/actions/dues-reminder-actions.ts", "utf8");
    assert.doesNotMatch(action.slice(action.indexOf("previewDueRemindersAction")), /email: row\.email/, "addresses are not sent to the browser");
  });

  it("German mail bodies keep every placeholder in both locales", () => {
    for (const lang of ["de", "tr"]) {
      const messages = JSON.parse(readFileSync(`src/modules/members/messages/${lang}.json`, "utf8"));
      for (const level of ["level1", "level2", "level3"]) {
        for (const key of ["{name}", "{year}", "{open}", "{dueDate}", "{organization}"]) assert.ok(messages.reminderMail[level].body.includes(key), `${lang}.${level} has ${key}`);
      }
    }
  });
});
