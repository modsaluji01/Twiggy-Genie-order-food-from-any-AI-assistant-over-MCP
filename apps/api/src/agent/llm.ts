import type { LlmConfig } from "../config.js";
import { HttpError } from "../commerce/errors.js";

export interface LlmToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface LlmToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export type LlmMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: LlmToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export interface LlmCompletionResult {
  content: string | null;
  toolCalls: LlmToolCall[];
  finishReason: string | null;
  model: string;
}

const RETRYABLE_STATUS_CODES = new Set([429, 500, 502, 503, 504]);
const MAX_TRANSIENT_RETRIES = 1;

const GEMINI_FALLBACK_MODELS: readonly string[] = [
  "gemini-3.5-flash-lite",
  "gemini-3.6-flash",
  "gemini-3.1-flash-lite",
  "gemini-3.8-flash",
];

function isRetryableNetworkError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === "TimeoutError" || error.name === "AbortError") return false;
  return true;
}

function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds >= 0 && seconds <= 10) {
    return Math.round(seconds * 1000);
  }
  return null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface LlmCallOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  fallbackModels?: readonly string[];
}

/**
 * Call any OpenAI-compatible Chat Completions endpoint with tool calling,
 * strict per-request timeouts, bounded retries, and automatic Gemini fallback
 * when Google returns temporary high-demand 503/429 or timeouts.
 * NEVER fabricates mock responses when unconfigured or failing — throws transparent HttpErrors.
 */
export async function callLlmChatCompletion(
  config: LlmConfig,
  messages: LlmMessage[],
  tools: LlmToolDefinition[],
  options: LlmCallOptions = {},
): Promise<LlmCompletionResult> {
  if (!config.configured) {
    throw new HttpError(
      503,
      "LLM_PROVIDER_NOT_CONFIGURED",
      `LLM provider "${config.provider}" is not configured. Set LLM_API_KEY (and LLM_BASE_URL/LLM_MODEL if using custom) in your environment.`,
    );
  }

  const maxRetries = options.maxRetries ?? MAX_TRANSIENT_RETRIES;
  const baseDelayMs = options.baseDelayMs ?? 300;
  const endpoint = `${config.baseUrl}/chat/completions`;

  const candidateModels = [config.model];
  const extras =
    options.fallbackModels ??
    (config.provider === "gemini" ? GEMINI_FALLBACK_MODELS : []);
  for (const fallback of extras) {
    if (fallback && !candidateModels.includes(fallback)) {
      candidateModels.push(fallback);
    }
  }

  // Keep per-model timeout snappy when fallback models are available so total wait stays bounded
  const perModelTimeoutMs =
    candidateModels.length > 1 ? Math.min(config.timeoutMs, 15_000) : config.timeoutMs;

  let lastError: HttpError | null = null;

  for (let modelIdx = 0; modelIdx < candidateModels.length; modelIdx++) {
    const activeModel = candidateModels[modelIdx] ?? config.model;
    const hasAnotherModel = modelIdx < candidateModels.length - 1;
    const requestBody = JSON.stringify({
      model: activeModel,
      messages,
      tools: tools.length > 0 ? tools : undefined,
      tool_choice: tools.length > 0 ? "auto" : undefined,
      temperature: 0.2,
    });

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      let response: Response;
      try {
        response = await fetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            "Content-Type": "application/json",
          },
          body: requestBody,
          signal: AbortSignal.timeout(perModelTimeoutMs),
        });
      } catch (error) {
        const detail = error instanceof Error ? error.message : "Network error";
        const isTimeout = error instanceof Error && error.name === "TimeoutError";
        lastError = new HttpError(
          isTimeout ? 504 : 502,
          isTimeout ? "LLM_PROVIDER_TIMEOUT" : "LLM_PROVIDER_ERROR",
          isTimeout
            ? `LLM provider "${config.provider}" (${activeModel}) timed out after ${perModelTimeoutMs}ms.`
            : `Failed to reach LLM provider "${config.provider}" (${detail}).`,
        );
        if (attempt < maxRetries && isRetryableNetworkError(error)) {
          await sleep(baseDelayMs * 2 ** attempt);
          continue;
        }
        if (isTimeout && hasAnotherModel) {
          break; // Move straight to next fallback model
        }
        if (!hasAnotherModel) throw lastError;
        break;
      }

      if (!response.ok) {
        let providerMessage = "";
        try {
          const rawErr = await response.text();
          if (rawErr) {
            try {
              const parsed = JSON.parse(rawErr) as unknown;
              const errObj = Array.isArray(parsed) ? parsed[0] : parsed;
              const errBody = errObj as {
                error?: { message?: string } | string;
                message?: string;
              };
              if (typeof errBody?.error === "string") providerMessage = errBody.error;
              else if (errBody?.error?.message) providerMessage = errBody.error.message;
              else if (errBody?.message) providerMessage = errBody.message;
              else providerMessage = rawErr;
            } catch {
              providerMessage = rawErr;
            }
          }
        } catch {
          providerMessage = response.statusText || "Upstream error";
        }
        if (!providerMessage) providerMessage = response.statusText || "Upstream error";

        lastError = new HttpError(
          502,
          "LLM_PROVIDER_ERROR",
          `LLM provider "${config.provider}" (${activeModel}) returned HTTP ${response.status}: ${providerMessage.slice(0, 240)}`,
        );

        const canTryFallback =
          hasAnotherModel &&
          (RETRYABLE_STATUS_CODES.has(response.status) || response.status === 404);

        if (attempt < maxRetries && RETRYABLE_STATUS_CODES.has(response.status)) {
          const retryAfter = parseRetryAfterMs(response.headers.get("retry-after"));
          await sleep(retryAfter ?? baseDelayMs * 2 ** attempt);
          continue;
        }
        if (canTryFallback) {
          break; // Try next real fallback model
        }
        throw lastError;
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new HttpError(
          502,
          "LLM_PROVIDER_ERROR",
          `LLM provider "${config.provider}" returned invalid JSON.`,
        );
      }

      const choice = (
        payload as {
          model?: string;
          choices?: Array<{
            finish_reason?: string | null;
            message?: {
              content?: string | null;
              tool_calls?: LlmToolCall[];
            };
          }>;
        }
      ).choices?.[0];

      if (!choice?.message) {
        throw new HttpError(
          502,
          "LLM_PROVIDER_ERROR",
          `LLM provider "${config.provider}" returned an empty completion.`,
        );
      }

      return {
        content: choice.message.content ?? null,
        toolCalls: Array.isArray(choice.message.tool_calls) ? choice.message.tool_calls : [],
        finishReason: choice.finish_reason ?? null,
        model: (payload as { model?: string }).model ?? activeModel,
      };
    }
  }

  throw (
    lastError ??
    new HttpError(502, "LLM_PROVIDER_ERROR", `LLM provider "${config.provider}" failed.`)
  );
}
