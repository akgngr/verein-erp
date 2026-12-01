import { ProviderError } from "./types";

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? value as Record<string, unknown> : {};
}

/** Only fixed protocol codes and classifications leave this boundary. Upstream messages
 * may echo prompts, tool arguments, keys or personal information and are NEVER logged. */
const codes = new Set([
  "INVALID_ARGUMENT", "FAILED_PRECONDITION", "UNAUTHENTICATED", "PERMISSION_DENIED",
  "NOT_FOUND", "RESOURCE_EXHAUSTED", "UNAVAILABLE", "INTERNAL", "DEADLINE_EXCEEDED",
  "API_KEY_INVALID", "API_KEY_SERVICE_BLOCKED", "API_KEY_HTTP_REFERRER_BLOCKED", "API_KEY_IP_ADDRESS_BLOCKED",
  "RATE_LIMIT_EXCEEDED", "QUOTA_EXCEEDED", "BILLING_DISABLED", "SERVICE_DISABLED",
  "invalid_api_key", "invalid_request_error", "model_not_found", "insufficient_quota", "rate_limit_exceeded",
  "context_length_exceeded", "invalid_function_parameters", "invalid_tool_calls", "unsupported_parameter",
  "authentication_error", "permission_error", "rate_limit_error", "overloaded_error", "api_error",
  "not_found_error", "request_too_large", "billing_error", "server_error", "content_filter",
]);

function knownCode(value: unknown): string | undefined {
  return typeof value === "string" && codes.has(value) ? value : undefined;
}
function httpStatus(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 400 && value <= 599 ? value : undefined;
}
function classifyMessage(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const message = value.slice(0, 12000);
  if (/thought.signature|thoughtSignature/i.test(message)) return "THOUGHT_SIGNATURE_INVALID";
  if (/json.schema|function.declaration|function.parameters|tool.schema|schema.*(?:invalid|unsupported)|additionalProperties/i.test(message)) return "TOOL_SCHEMA_INVALID";
  if (/tool.call|function.call|tool.*not.support/i.test(message)) return "TOOL_CALL_INVALID_OR_UNSUPPORTED";
  if (/no endpoints found|no available providers|no provider.*support/i.test(message)) return "NO_COMPATIBLE_MODEL_ENDPOINT";
  if (/insufficient.*(?:credit|fund|balance)|payment required|billing|not enough credits/i.test(message)) return "BILLING_OR_CREDITS";
  if (/api.key.*(?:invalid|expired|not.valid)|invalid.*api.key/i.test(message)) return "API_KEY_INVALID";
  if (/model.*(?:not found|not supported|does not exist|not available)/i.test(message)) return "MODEL_NOT_FOUND_OR_UNSUPPORTED";
  if (/quota|rate.limit|resource exhausted/i.test(message)) return "QUOTA_OR_RATE_LIMIT";
  if (/context.length|maximum.context|too many tokens/i.test(message)) return "CONTEXT_LIMIT";
  if (/max_completion_tokens|max_tokens|maxOutputTokens/i.test(message)) return "TOKEN_PARAMETER_INVALID";
  return undefined;
}

export function upstreamError(status: unknown, payload: unknown): ProviderError {
  const outer = object(payload);
  // SDK exceptions can wrap the entire response envelope in their error property.
  let error = outer;
  for (let depth = 0; depth < 3 && error.error && typeof error.error === "object"; depth++) {
    error = object(error.error);
  }
  const actualStatus = httpStatus(status) ?? httpStatus(error.statusCode) ?? httpStatus(error.status) ?? httpStatus(error.code);
  const detail = Array.isArray(error.details) ? error.details.map(object).map(item => knownCode(item.reason)).find(Boolean) : undefined;
  const code = knownCode(error.status) ?? knownCode(error.code) ?? knownCode(error.type) ?? detail ?? (actualStatus ? String(actualStatus) : "UPSTREAM_ERROR");
  const reason = detail ?? classifyMessage(error.message);
  const kind = actualStatus === 401 || actualStatus === 403 || reason === "API_KEY_INVALID" || code === "UNAUTHENTICATED" || code === "invalid_api_key" ? "auth" :
    actualStatus === 429 || code === "RESOURCE_EXHAUSTED" || code === "rate_limit_exceeded" ? "rateLimit" : "unavailable";
  return new ProviderError(kind, { status: actualStatus, code, reason });
}

const transportCodes = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_SOCKET", "CERT_HAS_EXPIRED", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "ERR_TLS_CERT_ALTNAME_INVALID", "AI_GATEWAY_DNS_REJECTED", "AI_GATEWAY_ENDPOINT_REJECTED", "AI_GATEWAY_REDIRECT_REJECTED", "AI_GATEWAY_RESPONSE_TOO_LARGE", "AI_LOCAL_DNS_REJECTED", "AI_LOCAL_ENDPOINT_REJECTED", "AI_LOCAL_REDIRECT_REJECTED", "AI_LOCAL_RESPONSE_TOO_LARGE"]);

export function transportError(error: unknown): ProviderError {
  const value = object(error);
  const cause = object(value.cause);
  const code = [value.code, cause.code, value.message].find(item => typeof item === "string" && transportCodes.has(item));
  return new ProviderError("unavailable", { code: typeof code === "string" ? code : value.name === "TimeoutError" ? "TIMEOUT" : value.name === "SyntaxError" ? "INVALID_JSON_RESPONSE" : "NETWORK_ERROR" });
}
