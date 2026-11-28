import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";

import { getDb } from "@/shared/db";

const enabled = Boolean(process.env.DATABASE_URL && process.env.AUTH_SECRET);

// Next's client navigation imports require standard React outside the Next.js runtime.
if (enabled && process.env.NODE_OPTIONS?.includes("--conditions=react-server")) {
  test("dues reminder database regressions", () => {
    const require = createRequire(import.meta.url);
    const env: NodeJS.ProcessEnv = { ...process.env, NODE_OPTIONS: process.env.NODE_OPTIONS?.replace("--conditions=react-server", "") };
    delete env.NODE_TEST_CONTEXT;
    execFileSync(process.execPath, [
      require.resolve("tsx/cli"), "--require", "./scripts/einvoice-conformance/server-only-stub.cjs",
      "--test", fileURLToPath(import.meta.url),
    ], {
      env,
      stdio: "inherit",
    });
  });
} else {
  if (enabled) after(() => getDb().$disconnect());
  test("a finished reminder campaign retains each recipient's delivery outcome", { skip: !enabled }, async () => {
    const { getApiDeliveryOutcomes } = await import("@/modules/mailings/server");
    const db = getDb();
    const campaign = await db.mailingCampaign.create({
      data: { source: "members:api", subject: "Reminder", body: "Test", status: "DONE", createdById: "test", createdByLabel: "Test" },
    });
    const campaignId = campaign.id;
    const sentAt = new Date("2026-04-01T09:00:00Z");
    try {
      await db.mailingDelivery.createMany({
        data: [
          { campaignId, channel: "email", address: "old@example.test", token: randomUUID(), recipientKey: "members:api:sent", status: "DELIVERED", sentAt },
          { campaignId, channel: "email", address: "failed@example.test", token: randomUUID(), recipientKey: "members:api:failed", status: "FAILED" },
          { campaignId, channel: "email", address: "legacy@example.test", token: randomUUID(), status: "FAILED" },
        ],
      });
      const requests = [
        { campaignId, recipientId: "sent", email: "new@example.test" },
        { campaignId, recipientId: "failed", email: "failed@example.test" },
        { campaignId, recipientId: "legacy", email: "legacy@example.test" },
      ];
      const outcomes = await getApiDeliveryOutcomes("members", requests);
      assert.deepEqual(outcomes.get(campaignId)?.get("sent"), { status: "sent", sentAt });
      assert.deepEqual(outcomes.get(campaignId)?.get("failed"), { status: "retry" });
      assert.deepEqual(outcomes.get(campaignId)?.get("legacy"), { status: "retry" });

      await db.mailingCampaign.update({ where: { id: campaignId }, data: { status: "SENDING" } });
      const sending = await getApiDeliveryOutcomes("members", requests);
      assert.deepEqual(sending.get(campaignId)?.get("failed"), { status: "pending" });

      await db.mailingCampaign.update({ where: { id: campaignId }, data: { status: "FAILED" } });
      const failed = await getApiDeliveryOutcomes("members", requests);
      assert.deepEqual(failed.get(campaignId)?.get("sent"), { status: "sent", sentAt });
      assert.deepEqual(failed.get(campaignId)?.get("failed"), { status: "retry" });
    } finally {
      await db.mailingDelivery.deleteMany({ where: { campaignId } });
      await db.mailingCampaign.delete({ where: { id: campaignId } });
    }
  });

  test("the dues preview reaches eligible members beyond the first 5,000 open dues", { skip: !enabled }, async () => {
    const { previewDueReminders } = await import("@/modules/members/services/dues-reminders");
    const db = getDb();
    const year = 2084;
    const actor = { createdById: randomUUID(), createdByLabel: "Test" };
    const members = Array.from({ length: 5001 }, (_, index) => {
      const sequence = index + 1;
      const id = `${actor.createdById}-${String(sequence).padStart(4, "0")}`;
      return {
        ...actor, id, year, sequence, membershipNumber: id,
        firstName: "Test", lastName: "Member", joinDate: new Date("2084-01-01"), status: "ACTIVE" as const,
      };
    });
    try {
      await db.member.createMany({ data: members });
      await db.memberDue.createMany({
        data: members.map(({ id, sequence }) => ({
          ...actor, id, memberId: id, year, amountDue: 60,
          dueDate: new Date(sequence === members.length ? "2084-01-01" : "2084-12-01"),
        })),
      });
      const result = await previewDueReminders({ year, level: 1, days: 14, includeSepa: false }, new Date("2084-02-01T10:00:00Z"));
      assert.deepEqual(result.ready.map((row) => row.memberId), [members[5000].id]);
      assert.equal(result.noEmail, 1);
      assert.equal(result.skipped.notDue, 5000);
    } finally {
      await db.memberDue.deleteMany({ where: { createdById: actor.createdById } });
      await db.member.deleteMany({ where: { createdById: actor.createdById } });
    }
  });
}
