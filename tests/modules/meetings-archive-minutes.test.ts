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

describe("Meetings archive — #670 review fixes", () => {
  it("claims are recognised, expire after the TTL and are never exposed as archived", async () => {
    const lib = await import("../../src/modules/meetings/lib/archive-minutes");
    const now = new Date("2026-11-28T12:00:00Z");
    const claim = lib.makeArchiveClaim(now);
    assert.ok(lib.isArchiveClaim(claim));
    assert.equal(lib.isArchiveClaim("doc-123"), false);
    assert.equal(lib.isStaleArchiveClaim(claim, now), false);
    assert.equal(lib.isStaleArchiveClaim(claim, new Date(now.getTime() + lib.ARCHIVE_CLAIM_TTL_MS + 1)), true);
    assert.equal(lib.publicArchivedDocumentId(claim), null);
    assert.equal(lib.publicArchivedDocumentId("doc-123"), "doc-123");
    assert.equal(lib.publicArchivedDocumentId(null), null);
  });

  it("the action checks documents:create, claims atomically and requires the stored PDF", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/modules/meetings/actions/archive-minutes.ts", "utf8");
    const perm = src.indexOf('can(user.role, documentsPermissions, "create")');
    const claim = src.indexOf("archivedDocumentId: claimable");
    const create = src.indexOf("createDocumentWithFiles({");
    assert.ok(perm > 0 && claim > perm && create > claim, "permission check → atomic claim → document creation");
    assert.match(src, /created\.attachedCount !== 1/);
    assert.doesNotMatch(src, /onDocumentCreated/, "the meeting must not be linked before the PDF is stored");
    const view = readFileSync("src/modules/meetings/views/meeting-detail-view.tsx", "utf8");
    assert.match(view, /canUpdate=\{canUpdate && can\(user\.role, documentsPermissions, "create"\)\}/);
  });
});

describe("Meetings archive — #671 review fixes", () => {
  it("a failed storage leaves a retry marker that is reused, claimable and never public", async () => {
    const lib = await import("../../src/modules/meetings/lib/archive-minutes");
    const now = new Date("2026-11-28T12:00:00Z");
    const retry = lib.makeArchiveRetry("doc-9");
    assert.equal(lib.retryDocumentIdOf(retry), "doc-9");
    assert.equal(lib.isClaimableArchiveState(retry, now), true);
    assert.equal(lib.publicArchivedDocumentId(retry), null);
    assert.equal(lib.isFinalArchive(retry), false);
    // The claim keeps the reused document, so a crash after claiming does not lose it either.
    const claim = lib.makeArchiveClaim(now, "doc-9");
    assert.equal(lib.retryDocumentIdOf(claim), "doc-9");
    assert.equal(lib.isClaimableArchiveState(claim, now), false);
    assert.equal(lib.isStaleArchiveClaim(claim, new Date(now.getTime() + lib.ARCHIVE_CLAIM_TTL_MS + 1)), true);
    assert.equal(lib.retryDocumentIdOf(lib.makeArchiveClaim(now)), null);
    assert.equal(lib.isClaimableArchiveState(null, now), true);
    assert.equal(lib.isClaimableArchiveState("doc-1", now), false);
    assert.equal(lib.isFinalArchive("doc-1"), true);
  });

  it("the action reuses the earlier register entry and keeps it on failure", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/modules/meetings/actions/archive-minutes.ts", "utf8");
    assert.match(src, /addFilesToDocument\(\{ documentId: retryDocumentId/);
    assert.match(src, /releaseClaim\(created\.id\)/);
  });

  it("reopening approved minutes clears a finished archive link only", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/modules/meetings/actions/change-status.ts", "utf8");
    assert.match(src, /if \(isReopen\) \{\s*await tx\.meeting\.updateMany\(/);
    assert.match(src, /startsWith: ARCHIVE_CLAIM_PREFIX/);
    assert.match(src, /startsWith: ARCHIVE_RETRY_PREFIX/);
  });
});
