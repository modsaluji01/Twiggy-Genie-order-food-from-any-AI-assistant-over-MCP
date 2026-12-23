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

/**
 * Connect to the authenticated remote Twiggy MCP server (/mcp) using the official MCP SDK,
 * forwarding the user's exact Bearer token so ownership and confirmation rules always execute.
 */
export async function connectMcpBridge(
  mcpServerUrl: string,
  bearerToken: string,
): Promise<McpSessionBridge> {
  const transport = new StreamableHTTPClientTransport(new URL(mcpServerUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    },
  });

  const client = new Client({
    name: "twiggy-genie-agent",
    version: "1.0.0",
  });

  await client.connect(transport);
  const listed = await client.listTools();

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
      const result = (await client.callTool({
        name,
        arguments: args,
      })) as {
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
    async close(): Promise<void> {
      await client.close();
    },
  };
}
