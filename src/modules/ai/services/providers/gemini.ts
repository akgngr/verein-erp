import "server-only";
import { asArray, asObject, postProviderJson, tokenCount } from "./http-json";
import { ProviderError, type ProviderAdapter } from "./types";
import { upstreamError } from "./diagnostics";

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

/** Native generateContent protocol. Preserve model parts verbatim (including thought signatures). */
export function geminiAdapter(apiKey: string, send: typeof fetch = fetch): ProviderAdapter {
  return {
    async run({ model, system, turns, tools, maxToolRounds, beforeRequest, signal, executeTool }) {
      const modelId = model.replace(/^models\//, "");
      if (!/^[a-zA-Z0-9._-]+$/.test(modelId)) throw new ProviderError("unavailable", { code: "INVALID_MODEL_ID" });
      const contents: Array<{ role: string; parts: unknown[] }> = turns.map(turn => ({
        role: turn.role === "assistant" ? "model" : "user", parts: [{ text: turn.content }],
      }));
      const usage = { inputTokens: 0, outputTokens: 0 };
      for (let round = 0; ; round++) {
        signal?.throwIfAborted();
        const body = JSON.stringify({
          systemInstruction: { parts: [{ text: system }] }, contents,
          generationConfig: { maxOutputTokens: 4096 },
          ...(tools.length ? { tools: [{ functionDeclarations: tools.map(tool => ({
            name: tool.name, description: tool.description, parametersJsonSchema: tool.inputSchema,
          })) }] } : {}),
        });
        await beforeRequest(Buffer.byteLength(body));
        const response = asObject(await postProviderJson(send, BASE + "/" + modelId + ":generateContent",
          { "x-goog-api-key": apiKey, "Content-Type": "application/json" }, body, signal));
        if (response.error) throw upstreamError(undefined, response);
        const meta = asObject(response.usageMetadata);
        usage.inputTokens += tokenCount(meta.promptTokenCount);
        usage.outputTokens += tokenCount(meta.candidatesTokenCount) + tokenCount(meta.thoughtsTokenCount);
        const candidate = asObject(asArray(response.candidates)[0]);
        if (asObject(response.promptFeedback).blockReason || ["SAFETY", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "RECITATION"].includes(String(candidate.finishReason))) return { text: "", refused: true, ...usage };
        const content = asObject(candidate.content);
        const parts = asArray(content.parts).map(asObject);
        if (!parts.length) throw new ProviderError("unavailable", { code: "EMPTY_GEMINI_CANDIDATE" });
        const text = parts.filter(part => part.thought !== true && typeof part.text === "string").map(part => part.text).join("").trim();
        const calls = parts.filter(part => part.functionCall !== undefined).map(part => asObject(part.functionCall));
        if (!calls.length || round >= maxToolRounds) return { text, refused: false, ...usage };
        contents.push({ role: "model", parts });
        const results: unknown[] = [];
        for (const call of calls) {
          if (typeof call.name !== "string" || !call.name) throw new ProviderError("unavailable", { code: "INVALID_TOOL_CALL" });
          signal?.throwIfAborted();
          const outcome = await executeTool(call.name, call.args ?? {});
          let result: unknown;
          try { result = JSON.parse(outcome.content); } catch { result = outcome.content; }
          results.push({ functionResponse: { name: call.name, ...(typeof call.id === "string" ? { id: call.id } : {}), response: { result, isError: outcome.isError } } });
        }
        contents.push({ role: "user", parts: results });
      }
    },
  };
}
