import assert from "node:assert/strict";
import { test } from "node:test";

import { openAiCompatibleAdapter, providerKeyFetch } from "@/modules/ai/services/providers/openai-compatible";
import { GEMINI_BASE_URL, OPENROUTER_BASE_URL } from "@/modules/ai/services/providers/registry";

test("Gemini and OpenRouter send their configured API key without OpenAI environment headers", async () => {
  const previous = process.env.OPENAI_CUSTOM_HEADERS;
  process.env.OPENAI_CUSTOM_HEADERS = "Authorization: Bearer unrelated-key\nOpenAI-Project: unrelated-project\napi-key: unrelated-key";
  try {
    for (const [baseURL, model] of [
      [GEMINI_BASE_URL, "gemini-flash-latest"],
      [OPENROUTER_BASE_URL, "openrouter/auto"],
    ]) {
      const apiKey = "configured-provider-key";
      let sentRequest: Request | undefined;
      const send: typeof fetch = async (input, init) => {
        sentRequest = new Request(input, init);
        return Response.json({ choices: [{ message: { content: "OK" } }] });
      };
      const adapter = openAiCompatibleAdapter({ apiKey, baseURL, fetch: providerKeyFetch(apiKey, send) });
      const result = await adapter.run({
        model,
        system: "Test",
        turns: [{ role: "user", content: "Test" }],
        tools: [],
        maxToolRounds: 0,
        beforeRequest: async () => {},
        executeTool: async () => { throw new Error("Unexpected tool call"); },
      });
      assert.equal(result.text, "OK");
      assert.ok(sentRequest);
      assert.equal(sentRequest.url, `${baseURL.replace(/\/$/, "")}/chat/completions`);
      assert.equal(sentRequest.headers.get("authorization"), `Bearer ${apiKey}`);
      assert.equal(sentRequest.headers.get("openai-project"), null);
      assert.equal(sentRequest.headers.get("api-key"), null);
      assert.equal(sentRequest.redirect, "error");
      assert.equal((await sentRequest.json()).model, model);
    }
  } finally {
    if (previous === undefined) delete process.env.OPENAI_CUSTOM_HEADERS;
    else process.env.OPENAI_CUSTOM_HEADERS = previous;
  }
});
