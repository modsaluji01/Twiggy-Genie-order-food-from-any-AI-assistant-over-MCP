import type {
  AgentConversationView,
  AgentIntent,
  CartView,
  DishView,
  OrderPreviewView,
  OrderView,
  PaginationMeta,
  PendingConfirmationContext,
  PublicUserProfile,
  RestaurantView,
  ToolTrace,
} from "@twiggy/shared";
import { WEB_PUBLIC_ENV } from "./env";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

type TokenRefresher = () => Promise<string | null>;
let registeredRefresher: TokenRefresher | null = null;
let inflightRefresh: Promise<string | null> | null = null;

export function registerTokenRefresher(refresher: TokenRefresher | null): void {
  registeredRefresher = refresher;
}

async function tryRefreshToken(): Promise<string | null> {
  if (!registeredRefresher) return null;
  if (!inflightRefresh) {
    inflightRefresh = registeredRefresher().finally(() => {
      inflightRefresh = null;
    });
  }
  return inflightRefresh;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    token?: string | null;
    body?: unknown;
    query?: Record<string, string | number | boolean | undefined>;
    _retried?: boolean;
  } = {},
): Promise<T> {
  const rawUrl = `${WEB_PUBLIC_ENV.apiBaseUrl}${path}`;
  const url = /^https?:\/\//i.test(rawUrl)
    ? new URL(rawUrl)
    : new URL(
        rawUrl,
        typeof window !== "undefined" ? window.location.origin : "http://localhost:4000",
      );
  if (options.query) {
    for (const [k, v] of Object.entries(options.query)) {
      if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
    }
  }

  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.token) headers["Authorization"] = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  let res: Response;
  try {
    res = await fetch(url, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      credentials: "include",
    });
  } catch {
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      "Could not reach the Twiggy API. Ensure the backend server is running.",
    );
  }

  // Transparent single-flight refresh on 401 (never loop on auth endpoints)
  if (
    res.status === 401 &&
    options.token &&
    !options._retried &&
    !path.startsWith("/api/auth/refresh") &&
    !path.startsWith("/api/auth/login") &&
    !path.startsWith("/api/auth/logout")
  ) {
    const freshToken = await tryRefreshToken();
    if (freshToken) {
      return apiRequest<T>(path, { ...options, token: freshToken, _retried: true });
    }
  }

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const err = (data ?? {}) as { error?: string; message?: string };
    throw new ApiError(
      res.status,
      err.error ?? `HTTP_${res.status}`,
      err.message ?? `Request failed (${res.status}).`,
    );
  }

  return data as T;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
  user: PublicUserProfile;
}

export interface RestaurantListResponse {
  restaurants: RestaurantView[];
  pagination: PaginationMeta;
}

export interface MenuResponse {
  restaurant: RestaurantView;
  dishes: DishView[];
  pagination: PaginationMeta;
}

export interface AgentChatSseHandlers {
  onMeta?: (meta: {
    conversationId: string;
    intent: AgentIntent;
    provider: string;
    model: string;
  }) => void;
  onTrace?: (trace: ToolTrace) => void;
  onConfirmation?: (conf: Omit<PendingConfirmationContext, "confirmationId">) => void;
  onDelta?: (text: string) => void;
  onDone?: (result: {
    conversationId: string;
    intent: AgentIntent;
    provider: string;
    model: string;
    message: string;
    toolTraces: ToolTrace[];
    dishes?: DishView[];
    restaurants?: RestaurantView[];
    order?: OrderView | null;
    pendingConfirmation: Omit<PendingConfirmationContext, "confirmationId"> | null;
  }) => void;
  onError?: (err: { code: string; message: string; statusCode?: number }) => void;
}

function parseSseChunk(
  buffer: string,
  dispatch: (event: string, data: string) => void,
): string {
  const normalized = buffer.replace(/\r\n/g, "\n");
  const parts = normalized.split("\n\n");
  const remainder = parts.pop() ?? "";
  for (const part of parts) {
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of part.split("\n")) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length > 0) dispatch(eventName, dataLines.join("\n"));
  }
  return remainder;
}

export interface StreamAgentOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  _retried?: boolean;
}

export async function streamAgentChat(
  token: string,
  payload: { conversationId?: string; message: string },
  handlers: AgentChatSseHandlers,
  options: StreamAgentOptions = {},
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 45_000;
  const controller = new AbortController();
  let timedOut = false;

  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      globalThis.clearTimeout(timer);
      handlers.onError?.({ code: "ABORTED", message: "Request cancelled." });
      return;
    }
    options.signal.addEventListener("abort", onExternalAbort, { once: true });
  }

  const dispatchSse = (event: string, data: string, state: { sawTerminal: boolean }) => {
    try {
      const parsed = JSON.parse(data);
      if (event === "meta") handlers.onMeta?.(parsed);
      else if (event === "trace") handlers.onTrace?.(parsed);
      else if (event === "confirmation") handlers.onConfirmation?.(parsed);
      else if (event === "delta") handlers.onDelta?.(parsed.text ?? "");
      else if (event === "done") {
        state.sawTerminal = true;
        handlers.onDone?.(parsed);
      } else if (event === "error") {
        state.sawTerminal = true;
        handlers.onError?.(parsed);
      }
    } catch {
      // Ignore malformed SSE event payload
    }
  };

  try {
    const res = await fetch(`${WEB_PUBLIC_ENV.apiBaseUrl}/api/agent/chat`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({ ...payload, stream: true }),
      credentials: "include",
      signal: controller.signal,
    });

    if (res.status === 401 && !options._retried) {
      const freshToken = await tryRefreshToken();
      if (freshToken) {
        globalThis.clearTimeout(timer);
        options.signal?.removeEventListener("abort", onExternalAbort);
        return streamAgentChat(freshToken, payload, handlers, { ...options, _retried: true });
      }
    }

    if (!res.ok) {
      let errData: { error?: string; message?: string } = {};
      try {
        errData = (await res.json()) as { error?: string; message?: string };
      } catch {
        // ignore
      }
      handlers.onError?.({
        code: errData.error ?? `HTTP_${res.status}`,
        message: errData.message ?? `Request failed (${res.status}).`,
        statusCode: res.status,
      });
      return;
    }

    const reader = res.body?.getReader();
    if (!reader) {
      handlers.onError?.({ code: "STREAM_UNAVAILABLE", message: "Streaming body unavailable." });
      return;
    }

    const decoder = new TextDecoder();
    let buffer = "";
    const state = { sawTerminal: false };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      buffer = parseSseChunk(buffer, (event, data) => dispatchSse(event, data, state));
    }

    // Flush trailing decoder bytes and any final SSE block lacking trailing \n\n
    buffer += decoder.decode();
    if (buffer.trim().length > 0) {
      parseSseChunk(`${buffer}\n\n`, (event, data) => dispatchSse(event, data, state));
    }

    if (!state.sawTerminal) {
      handlers.onError?.({
        code: "STREAM_INTERRUPTED",
        message: "Connection closed before Genie finished responding. Please retry.",
      });
    }
  } catch (error) {
    if (timedOut) {
      handlers.onError?.({
        code: "REQUEST_TIMEOUT",
        message: `Genie timed out after ${Math.round(timeoutMs / 1000)}s. Please try again.`,
        statusCode: 504,
      });
    } else if (options.signal?.aborted) {
      handlers.onError?.({
        code: "ABORTED",
        message: "Generation stopped.",
      });
    } else {
      handlers.onError?.({
        code: "NETWORK_ERROR",
        message:
          error instanceof Error && error.message
            ? `Connection failed: ${error.message}`
            : "Could not reach the Twiggy API. Ensure the backend server is running.",
        statusCode: 0,
      });
    }
  } finally {
    globalThis.clearTimeout(timer);
    options.signal?.removeEventListener("abort", onExternalAbort);
  }
}

export async function subscribeOrderStream(
  token: string,
  orderId: string,
  onOrder: (order: OrderView) => void,
  signal: AbortSignal,
  onStatus?: (status: "connecting" | "live" | "disconnected") => void,
): Promise<void> {
  onStatus?.("connecting");
  let res: Response;
  try {
    res = await fetch(
      `${WEB_PUBLIC_ENV.apiBaseUrl}/api/orders/${encodeURIComponent(orderId)}/stream`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "text/event-stream",
        },
        signal,
        credentials: "include",
      },
    );
  } catch {
    if (!signal.aborted) onStatus?.("disconnected");
    return;
  }

  if (!res.ok || !res.body) {
    if (!signal.aborted) onStatus?.("disconnected");
    return;
  }

  onStatus?.("live");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (!signal.aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      buffer = parseSseChunk(buffer, (event, data) => {
        if (event === "order") {
          try {
            const parsed = JSON.parse(data) as { order?: OrderView };
            if (parsed.order) onOrder(parsed.order);
          } catch {
            // ignore
          }
        }
      });
    }
  } catch {
    if (!signal.aborted) onStatus?.("disconnected");
  }
}

export type {
  AgentConversationView,
  CartView,
  DishView,
  OrderPreviewView,
  OrderView,
  PublicUserProfile,
  RestaurantView,
};
