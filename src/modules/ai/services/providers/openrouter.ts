import "server-only";
import { asArray, asObject, postProviderJson, tokenCount } from "./http-json";
import { ProviderError, type ProviderAdapter } from "./types";
import { upstreamError } from "./diagnostics";
import { createCloudGatewayFetch } from "./secure-fetch";
import { OPENROUTER_BASE_URL } from "./registry";

/** Dedicated gateway protocol; retain reasoning details during tool continuation. */
export function openRouterAdapter(apiKey: string, baseURL = OPENROUTER_BASE_URL, send: typeof fetch = createCloudGatewayFetch(baseURL)): ProviderAdapter {
  return {
    async run({ model, system, turns, tools, maxToolRounds, beforeRequest, signal, executeTool }) {
      const messages: Record<string, unknown>[] = [{ role: "system", content: system }, ...turns];
      const usage = { inputTokens: 0, outputTokens: 0 };
      for (let round = 0; ; round++) {
        signal?.throwIfAborted();
        const body = JSON.stringify({
          model, messages, max_tokens: 4096, stream: false,
          ...(tools.length ? { tools: tools.map(tool => ({ type: "function", function: { name: tool.name, description: tool.description, parameters: tool.inputSchema } })) } : {}),
        });
        await beforeRequest(Buffer.byteLength(body));
        const response = asObject(await postProviderJson(send, baseURL.replace(/\/+$/, "") + "/chat/completions",
          { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" }, body, signal));
        if (response.error) throw upstreamError(undefined, response);
        const meta = asObject(response.usage);
        usage.inputTokens += tokenCount(meta.prompt_tokens);
        usage.outputTokens += tokenCount(meta.completion_tokens);
        const choice = asObject(asArray(response.choices)[0]);
        const message = asObject(choice.message);
        if (choice.error) throw upstreamError(undefined, choice.error);
        if (!Object.keys(message).length || choice.finish_reason === "error") throw new ProviderError("unavailable", { code: "EMPTY_OR_FAILED_OPENROUTER_CHOICE" });
        if (message.refusal || choice.finish_reason === "content_filter") return { text: "", refused: true, ...usage };
        const text = typeof message.content === "string" ? message.content.trim() : "";
        const calls = asArray(message.tool_calls).map(asObject);
        if (!calls.length || round >= maxToolRounds) return { text, refused: false, ...usage };
        messages.push({ role: "assistant", content: message.content ?? null, tool_calls: message.tool_calls,
          ...(message.reasoning_details !== undefined ? { reasoning_details: message.reasoning_details } : {}),
          ...(typeof message.reasoning === "string" ? { reasoning: message.reasoning } : {}),
        });
        for (const call of calls) {
          const fn = asObject(call.function);
          if (call.type !== "function" || typeof call.id !== "string" || typeof fn.name !== "string") throw new ProviderError("unavailable", { code: "INVALID_TOOL_CALL" });
          let input: unknown = null;
          try { input = JSON.parse(typeof fn.arguments === "string" ? fn.arguments : "{}"); } catch { /* Invalid arguments fail tool validation. */ }
          signal?.throwIfAborted();
          const outcome = await executeTool(fn.name, input);
          messages.push({ role: "tool", tool_call_id: call.id, content: outcome.content });
        }
      }
    },
  };
}
