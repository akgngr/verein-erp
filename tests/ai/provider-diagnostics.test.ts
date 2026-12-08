import assert from "node:assert/strict";
import { test } from "node:test";
import { upstreamError, transportError } from "@/modules/ai/services/providers/diagnostics";
import { postProviderJson } from "@/modules/ai/services/providers/http-json";
import { ProviderError } from "@/modules/ai/services/providers/types";

test("Gemini status and structured reason survive without upstream private text", () => {
  const err = upstreamError(400, { error: { status: "INVALID_ARGUMENT", message: "Invalid API key SECRET", details: [{ reason: "API_KEY_INVALID", metadata: { key: "SECRET" } }] } });
  assert.equal(err.kind, "auth");
  assert.deepEqual(err.diagnostic, { status: 400, code: "INVALID_ARGUMENT", reason: "API_KEY_INVALID" });
  assert.ok(!JSON.stringify(err).includes("SECRET"));
});

test("OpenRouter billing error retains real HTTP code, not body", async () => {
  const send: typeof fetch = async () => Response.json({ error: { code: 402, message: "Insufficient credits SECRET" } }, { status: 402 });
  await assert.rejects(postProviderJson(send, "https://example.com", {}, "{}"), err => {
    assert.ok(err instanceof ProviderError);
    assert.deepEqual(err.diagnostic, { status: 402, code: "402", reason: "BILLING_OR_CREDITS" });
    assert.ok(!JSON.stringify(err).includes("SECRET"));
    return true;
  });
});

test("schema and thought-signature errors expose only fixed reason codes", () => {
  assert.equal(upstreamError(400, { error: { message: "Invalid tool schema: SECRET" } }).diagnostic?.reason, "TOOL_SCHEMA_INVALID");
  assert.equal(upstreamError(400, { error: { message: "Missing thoughtSignature SECRET" } }).diagnostic?.reason, "THOUGHT_SIGNATURE_INVALID");
  assert.equal(upstreamError(429, { error: { code: "SECRET" } }).diagnostic?.code, "429");
});

test("nested transport code is retained, arbitrary messages are not", () => {
  assert.equal(transportError({ cause: { code: "ENOTFOUND", message: "SECRET" } }).diagnostic?.code, "ENOTFOUND");
  assert.equal(transportError(new Error("SECRET")).diagnostic?.code, "NETWORK_ERROR");
});

test("non-JSON HTTP error still retains status", async () => {
  const send: typeof fetch = async () => new Response("SECRET", { status: 503 });
  await assert.rejects(postProviderJson(send, "https://example.com", {}, "{}"), err => err instanceof ProviderError && err.diagnostic?.status === 503 && err.diagnostic.code === "503");
});

test("Anthropic SDK nested error envelope retains structured type and classification", () => {
  const err = upstreamError(400, { error: { type: "error", error: { type: "invalid_request_error", message: "Invalid tool schema: SECRET" } } });
  assert.deepEqual(err.diagnostic, { status: 400, code: "invalid_request_error", reason: "TOOL_SCHEMA_INVALID" });
  assert.ok(!JSON.stringify(err).includes("SECRET"));
});
