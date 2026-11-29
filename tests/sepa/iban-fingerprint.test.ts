import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";

import { ibanFingerprint } from "@/modules/sepa/lib/iban-fingerprint";

/** #668 review: the stored IBAN fingerprint must be keyed, never a plain (brute-forceable) SHA-256. */
describe("SEPA IBAN fingerprint", () => {
  const iban = "DE89370400440532013000";

  it("is keyed: differs from a plain SHA-256 of the IBAN", () => {
    process.env.AUTH_SECRET = "test-secret-at-least-32-characters-long";
    const plain = createHash("sha256").update(iban).digest("hex");
    const fingerprint = ibanFingerprint(iban);
    assert.ok(fingerprint);
    assert.notEqual(fingerprint, plain);
    assert.doesNotMatch(fingerprint, new RegExp(iban));
  });

  it("is stable and normalises spacing and case", () => {
    process.env.AUTH_SECRET = "test-secret-at-least-32-characters-long";
    assert.equal(ibanFingerprint(iban), ibanFingerprint("de89 3704 0044 0532 0130 00"));
  });

  it("distinguishes IBANs whose masked form collides", () => {
    process.env.AUTH_SECRET = "test-secret-at-least-32-characters-long";
    assert.notEqual(ibanFingerprint("DE89370400440532013000"), ibanFingerprint("DE89370400440532983000"));
  });

  it("depends on the server secret", () => {
    process.env.AUTH_SECRET = "test-secret-at-least-32-characters-long";
    const a = ibanFingerprint(iban);
    process.env.AUTH_SECRET = "another-secret-at-least-32-characters";
    assert.notEqual(ibanFingerprint(iban), a);
  });
});

describe("SEPA amendment baseline (#669 review)", () => {
  it("orders the previous mandate item by collection date, not creation date", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/modules/sepa/services/runs.ts", "utf8");
    const query = src.slice(src.indexOf("const previousMandateItems"), src.indexOf("const previousByMandate"));
    assert.match(query, /orderBy:\s*\[\s*\{\s*run:\s*\{\s*collectedAt:\s*"desc"\s*\}\s*\}/);
    assert.doesNotMatch(query, /orderBy:\s*\{\s*run:\s*\{\s*createdAt/);
  });
});
