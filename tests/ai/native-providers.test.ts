import assert from "node:assert/strict";
import { test } from "node:test";
import { geminiAdapter } from "@/modules/ai/services/providers/gemini";
import { openRouterAdapter } from "@/modules/ai/services/providers/openrouter";
import { ProviderError, type ProviderRunArgs } from "@/modules/ai/services/providers/types";

const args = (): ProviderRunArgs => ({
  model: "test-model", system: "Synthetic system", turns: [{ role: "user", content: "Synthetic question" }],
  tools: [{ name: "count", description: "Count", inputSchema: { type: "object", properties: {} } }],
  maxToolRounds: 2, beforeRequest: async () => {},
  executeTool: async (name, input) => {
    assert.equal(name, "count"); assert.deepEqual(input, {});
    return { content: '{"count":3}', isError: false };
  },
});

test("Gemini native key, tool schema, signed multi-turn continuation and usage", async () => {
  const bodies: Record<string, unknown>[] = [];
  const signedPart = { functionCall: { name: "count", args: {}, id: "c1" }, thoughtSignature: "opaque-signature" };
  const send: typeof fetch = async (input, init) => {
    const req = new Request(input, init);
    assert.equal(req.url, "https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent");
    assert.equal(req.headers.get("x-goog-api-key"), "synthetic-key");
    assert.equal(req.headers.get("authorization"), null);
    assert.equal(req.redirect, "error");
    bodies.push(await req.json());
    return Response.json({ candidates: [{ content: { role: "model", parts: bodies.length === 1 ? [signedPart] : [{ text: "hidden", thought: true }, { text: "Three" }] } }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2, thoughtsTokenCount: 1 } });
  };
  const sizes: number[] = [];
  const result = await geminiAdapter("synthetic-key", send).run({ ...args(), beforeRequest: async size => { sizes.push(size ?? 0); } });
  assert.deepEqual(result, { text: "Three", refused: false, inputTokens: 10, outputTokens: 6 });
  const first = bodies[0] as { tools: { functionDeclarations: { parametersJsonSchema: unknown }[] }[] };
  assert.deepEqual(first.tools[0].functionDeclarations[0].parametersJsonSchema, args().tools[0].inputSchema);
  const second = bodies[1] as { contents: unknown[] };
  assert.deepEqual(second.contents.slice(-2), [
    { role: "model", parts: [signedPart] },
    { role: "user", parts: [{ functionResponse: { name: "count", id: "c1", response: { result: { count: 3 }, isError: false } } }] },
  ]);
  assert.equal(sizes.length, 2);
  assert.ok(sizes.every(size => size > 0));
});

test("OpenRouter preserves reasoning details and tool IDs without SDK headers", async () => {
  const bodies: { messages: Record<string, unknown>[] }[] = [];
  const reasoning = [{ type: "reasoning.encrypted", data: "opaque" }];
  const send: typeof fetch = async (input, init) => {
    const req = new Request(input, init);
    assert.equal(req.url, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(req.headers.get("authorization"), "Bearer synthetic-key");
    assert.equal(req.headers.get("openai-project"), null);
    assert.equal(req.redirect, "error");
    bodies.push(await req.json());
    return Response.json({ choices: [{ message: bodies.length === 1 ? { content: null, reasoning_details: reasoning, tool_calls: [{ type: "function", id: "call1", function: { name: "count", arguments: "{}" } }] } : { content: "Three" } }], usage: { prompt_tokens: 4, completion_tokens: 2 } });
  };
  const result = await openRouterAdapter("synthetic-key", undefined, send).run(args());
  assert.deepEqual(result, { text: "Three", refused: false, inputTokens: 8, outputTokens: 4 });
  assert.deepEqual(bodies[1].messages.at(-2)?.reasoning_details, reasoning);
  assert.deepEqual(bodies[1].messages.at(-1), { role: "tool", tool_call_id: "call1", content: '{"count":3}' });
});

test("native adapters omit empty tools and preserve access failures before network", async () => {
  for (const kind of ["gemini", "openrouter"]) {
    let calls = 0;
    const send: typeof fetch = async (input, init) => {
      calls++;
      const body = await new Request(input, init).json();
      assert.equal("tools" in body, false);
      return Response.json(kind === "gemini" ? { candidates: [{ content: { parts: [{ text: "OK" }] } }] } : { choices: [{ message: { content: "OK" } }] });
    };
    const adapter = kind === "gemini" ? geminiAdapter("key", send) : openRouterAdapter("key", undefined, send);
    assert.equal((await adapter.run({ ...args(), tools: [] })).text, "OK");
    await assert.rejects(adapter.run({ ...args(), beforeRequest: async () => { throw new Error("access denied"); } }), /access denied/);
    assert.equal(calls, 1);
  }
});

test("native adapters map HTTP and malformed response errors without leaking upstream text", async () => {
  for (const [status, kind] of [[401, "auth"], [403, "auth"], [429, "rateLimit"], [500, "unavailable"], [200, "unavailable"]] as const) {
    const send: typeof fetch = async () => new Response("sensitive upstream body", { status });
    for (const adapter of [geminiAdapter("key", send), openRouterAdapter("key", undefined, send)]) {
      await assert.rejects(adapter.run(args()), error => error instanceof ProviderError && error.kind === kind && error.message === kind);
    }
  }
});
