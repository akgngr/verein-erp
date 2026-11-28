import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildArchiveMinutesMetadata } from "../../src/modules/meetings/lib/archive-minutes";

describe("Meetings — Archive Approved Minutes to Documents (#589)", () => {
  it("builds OUTGOING/ARCHIVED metadata using approvedAt and organization name", () => {
    const approvedAt = new Date("2026-11-28T10:00:00Z");
    const meetingDate = new Date("2026-11-20T00:00:00Z");
    const meta = buildArchiveMinutesMetadata({
      meetingNumber: "TOP-2026-012",
      title: "Ordentliche Mitgliederversammlung",
      meetingDate,
      approvedAt,
      approvedByLabel: "Vorstand",
      organizationName: "Musterverein e.V.",
    });

    assert.equal(meta.direction, "OUTGOING");
    assert.equal(meta.status, "ARCHIVED");
    assert.equal(meta.documentDate, approvedAt);
    assert.equal(meta.counterparty, "Musterverein e.V.");
    assert.equal(meta.subject, "TOP-2026-012 — Ordentliche Mitgliederversammlung");
    assert.equal(meta.referenceNumber, "TOP-2026-012");
    assert.equal(meta.summary, "TOP-2026-012 (Vorstand)");
  });

  it("falls back to meetingDate and safe counterparty when optional fields are blank", () => {
    const meetingDate = new Date("2026-11-20T00:00:00Z");
    const meta = buildArchiveMinutesMetadata({
      meetingNumber: "TOP-2026-013",
      title: "Vorstandssitzung",
      meetingDate,
      approvedAt: null,
      approvedByLabel: null,
      organizationName: "   ",
    });

    assert.equal(meta.documentDate, meetingDate);
    assert.equal(meta.counterparty, "—");
    assert.equal(meta.summary, "TOP-2026-013");
  });
});
