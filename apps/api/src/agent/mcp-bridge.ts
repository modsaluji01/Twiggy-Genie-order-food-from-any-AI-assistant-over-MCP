import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { LlmToolDefinition } from "./llm.js";

export interface McpToolExecutionResult {
  isError: boolean;
  data: unknown;
  rawText: string;
}

export interface McpSessionBridge {
  tools: LlmToolDefinition[];
  callTool(name: string, args: Record<string, unknown>): Promise<McpToolExecutionResult>;
  close(): Promise<void>;
}

export interface McpBridgeOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

const DEFAULT_MCP_TIMEOUT_MS = 10_000;
const MCP_CLOSE_TIMEOUT_MS = 2_000;

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) {
    return Promise.reject(new Error(`${label} aborted by caller.`));
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`${label} aborted by caller.`));
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`${label} timed out after ${timeoutMs}ms.`));
    }, timeoutMs);
    signal?.addEventListener("abort", onAbort, { once: true });

    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      },
    );
  });
}

/**
 * Connect to the authenticated remote Twiggy MCP server (/mcp) using the official MCP SDK,
 * forwarding the user's exact Bearer token so ownership and confirmation rules always execute.
 * Enforces explicit connect/list/call/close timeouts so half-open sockets (e.g. after laptop sleep)
 * fail fast instead of hanging until the client gives up.
 */
export async function connectMcpBridge(
  mcpServerUrl: string,
  bearerToken: string,
  options: McpBridgeOptions = {},
): Promise<McpSessionBridge> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_MCP_TIMEOUT_MS;
  const signal = options.signal;

  const transport = new StreamableHTTPClientTransport(new URL(mcpServerUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
      ...(signal ? { signal } : {}),
    },
  });

  const client = new Client({
    name: "twiggy-genie-agent",
    version: "1.0.0",
  });

  const safeClose = async (): Promise<void> => {
    try {
      await withTimeout(client.close(), MCP_CLOSE_TIMEOUT_MS, "MCP close");
    } catch {
      // ignore close errors on stale/aborted sockets
    }
  };

  let listed;
  try {
    await withTimeout(client.connect(transport), timeoutMs, "MCP connect", signal);
    listed = await withTimeout(client.listTools(), timeoutMs, "MCP listTools", signal);
  } catch (error) {
    await safeClose();
    throw error;
  }

  const tools: LlmToolDefinition[] = listed.tools.map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description ?? "",
      parameters: (tool.inputSchema ?? { type: "object", properties: {} }) as Record<
        string,
        unknown
      >,
    },
  }));

  return {
    tools,
    async callTool(name: string, args: Record<string, unknown>): Promise<McpToolExecutionResult> {
      const result = (await withTimeout(
        client.callTool(
          {
            name,
            arguments: args,
          },
          undefined,
          { timeout: timeoutMs, signal },
        ),
        timeoutMs + 1_000,
        `MCP tool "${name}"`,
        signal,
      )) as {
        isError?: boolean;
        structuredContent?: unknown;
        content?: Array<{ type?: string; text?: string }>;
      };

      const firstText = Array.isArray(result.content)
        ? result.content.find((item) => item.type === "text")?.text ?? ""
        : "";

      let data: unknown = result.structuredContent;
      if (data === undefined && firstText) {
        try {
          data = JSON.parse(firstText);
        } catch {
          data = { text: firstText };
        }
      }

      return {
        isError: Boolean(result.isError),
        data: data ?? {},
        rawText: firstText || JSON.stringify(data ?? {}),
      };
    },
    close: safeClose,
  };
}
