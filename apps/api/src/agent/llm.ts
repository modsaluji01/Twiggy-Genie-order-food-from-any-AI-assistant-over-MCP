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

export interface LlmTokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface LlmCompletionResult {
  content: string | null;
  toolCalls: LlmToolCall[];
  finishReason: string | null;
  model: string;
  usage: LlmTokenUsage | null;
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

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export interface LlmCallOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  fallbackModels?: readonly string[];
  totalBudgetMs?: number;
  signal?: AbortSignal;
}

const DEFAULT_TOTAL_BUDGET_MS = 35_000;
const MIN_ATTEMPT_BUDGET_MS = 1_000;

/**
 * Call any OpenAI-compatible Chat Completions endpoint with tool calling,
 * strict per-attempt AND total wall-clock deadlines, abort propagation, bounded retries,
 * and automatic Gemini fallback when Google returns temporary high-demand 503/429 or timeouts.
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
  const totalBudgetMs = options.totalBudgetMs ?? DEFAULT_TOTAL_BUDGET_MS;
  const callerSignal = options.signal;
  const deadline = Date.now() + totalBudgetMs;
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

  // Keep per-model timeout snappy when fallback models are available so total wait stays well under client timeout.
  const perModelTimeoutMs =
    candidateModels.length > 1 ? Math.min(config.timeoutMs, 12_000) : config.timeoutMs;

  const attemptSummaries: string[] = [];
  let lastError: HttpError | null = null;

  for (let modelIdx = 0; modelIdx < candidateModels.length; modelIdx++) {
    if (callerSignal?.aborted) {
      throw new HttpError(499, "CLIENT_ABORTED", "Request cancelled by client.");
    }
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
      if (callerSignal?.aborted) {
        throw new HttpError(499, "CLIENT_ABORTED", "Request cancelled by client.");
      }

      const remainingMs = deadline - Date.now();
      if (remainingMs < MIN_ATTEMPT_BUDGET_MS) {
        const tried = attemptSummaries.length > 0 ? ` Attempted: ${attemptSummaries.join("; ")}.` : "";
        throw new HttpError(
          504,
          "LLM_PROVIDER_TIMEOUT",
          `LLM provider "${config.provider}" exceeded its ${Math.round(totalBudgetMs / 1000)}s turn budget.${tried}`,
        );
      }

      const attemptTimeoutMs = Math.max(
        MIN_ATTEMPT_BUDGET_MS,
        Math.min(perModelTimeoutMs, remainingMs),
      );
      const timeoutSignal = AbortSignal.timeout(attemptTimeoutMs);
      const combinedSignal = callerSignal
        ? AbortSignal.any([callerSignal, timeoutSignal])
        : timeoutSignal;

      let response: Response;
      try {
        response = await fetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            "Content-Type": "application/json",
          },
          body: requestBody,
          signal: combinedSignal,
        });
      } catch (error) {
        if (callerSignal?.aborted) {
          throw new HttpError(499, "CLIENT_ABORTED", "Request cancelled by client.");
        }
        const detail = error instanceof Error ? error.message : "Network error";
        const isTimeout =
          timeoutSignal.aborted ||
          (error instanceof Error && error.name === "TimeoutError");
        attemptSummaries.push(
          `${activeModel}: ${isTimeout ? `timeout (${attemptTimeoutMs}ms)` : detail.slice(0, 80)}`,
        );
        lastError = new HttpError(
          isTimeout ? 504 : 502,
          isTimeout ? "LLM_PROVIDER_TIMEOUT" : "LLM_PROVIDER_ERROR",
          isTimeout
            ? `LLM provider "${config.provider}" (${activeModel}) timed out after ${attemptTimeoutMs}ms.`
            : `Failed to reach LLM provider "${config.provider}" (${detail}).`,
        );
        const sleepMs = Math.min(
          baseDelayMs * 2 ** attempt,
          Math.max(0, deadline - Date.now() - MIN_ATTEMPT_BUDGET_MS),
        );
        if (attempt < maxRetries && isRetryableNetworkError(error) && sleepMs > 0) {
          await sleep(sleepMs, callerSignal);
          continue;
        }
        if (isTimeout && hasAnotherModel && deadline - Date.now() >= MIN_ATTEMPT_BUDGET_MS) {
          break; // Move straight to next fallback model while budget remains
        }
        if (!hasAnotherModel || deadline - Date.now() < MIN_ATTEMPT_BUDGET_MS) {
          if (attemptSummaries.length > 1) {
            throw new HttpError(
              lastError.statusCode,
              lastError.code,
              `LLM provider "${config.provider}" failed across fallback models. Attempted: ${attemptSummaries.join("; ")}.`,
            );
          }
          throw lastError;
        }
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

        attemptSummaries.push(`${activeModel}: HTTP ${response.status}`);
        lastError = new HttpError(
          502,
          "LLM_PROVIDER_ERROR",
          `LLM provider "${config.provider}" (${activeModel}) returned HTTP ${response.status}: ${providerMessage.slice(0, 240)}`,
        );

        const canTryFallback =
          hasAnotherModel &&
          deadline - Date.now() >= MIN_ATTEMPT_BUDGET_MS &&
          (RETRYABLE_STATUS_CODES.has(response.status) || response.status === 404);

        const retryAfter = parseRetryAfterMs(response.headers.get("retry-after"));
        const maxSleep = Math.max(0, deadline - Date.now() - MIN_ATTEMPT_BUDGET_MS);
        const sleepMs = Math.min(retryAfter ?? baseDelayMs * 2 ** attempt, maxSleep);

        if (
          attempt < maxRetries &&
          RETRYABLE_STATUS_CODES.has(response.status) &&
          maxSleep >= 50
        ) {
          await sleep(sleepMs, callerSignal);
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

      const rawUsage = (
        payload as {
          usage?: {
            prompt_tokens?: number;
            completion_tokens?: number;
            total_tokens?: number;
          };
        }
      ).usage;

      const usage: LlmTokenUsage | null =
        rawUsage && typeof rawUsage.total_tokens === "number"
          ? {
              promptTokens: Number(rawUsage.prompt_tokens ?? 0),
              completionTokens: Number(rawUsage.completion_tokens ?? 0),
              totalTokens: Number(rawUsage.total_tokens),
            }
          : null;

      return {
        content: choice.message.content ?? null,
        toolCalls: Array.isArray(choice.message.tool_calls) ? choice.message.tool_calls : [],
        finishReason: choice.finish_reason ?? null,
        model: (payload as { model?: string }).model ?? activeModel,
        usage,
      };
    }
  }

  throw (
    lastError ??
    new HttpError(502, "LLM_PROVIDER_ERROR", `LLM provider "${config.provider}" failed.`)
  );
}
