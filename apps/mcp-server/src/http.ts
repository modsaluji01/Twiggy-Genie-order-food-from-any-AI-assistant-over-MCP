import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { McpConfig } from "./config.js";
import { ApiClientError, TwiggyApiClient } from "./api-client.js";
import { createTwiggyMcpServer, MCP_TOOL_NAMES } from "./tools.js";

const MAX_BODY_BYTES = 1_048_576;

function setSecurityHeaders(res: ServerResponse): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
}

function setCorsHeaders(req: IncomingMessage, res: ServerResponse, config: McpConfig): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (config.allowedOrigins.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Authorization, Content-Type, Accept, Mcp-Session-Id, Last-Event-ID, MCP-Protocol-Version",
    );
    res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");
    return true;
  }
  return false;
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

function extractBearerToken(headerValue: string | undefined): string | null {
  if (!headerValue) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(headerValue.trim());
  return match?.[1] ?? null;
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;

    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error("BODY_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("INVALID_JSON"));
      }
    });

    req.on("error", reject);
  });
}

/**
 * Create the remote Twiggy Genie Streamable HTTP MCP server exposing /mcp and /health.
 * Uses stateless per-request StreamableHTTPServerTransport bound strictly to the caller's Bearer token.
 */
export function createMcpHttpServer(config: McpConfig): http.Server {
  return http.createServer(async (req, res) => {
    setSecurityHeaders(res);
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const originAllowed = setCorsHeaders(req, res, config);

    if (req.method === "OPTIONS") {
      res.statusCode = originAllowed ? 204 : 403;
      res.end();
      return;
    }

    if (url.pathname === "/health" && req.method === "GET") {
      sendJson(res, 200, {
        status: "ok",
        service: "twiggy-mcp-server",
        phase: 4,
        transport: "streamable-http",
        endpoint: "/mcp",
        tools: [...MCP_TOOL_NAMES],
        timestamp: new Date().toISOString(),
      });
      return;
    }

    if (url.pathname !== "/mcp") {
      sendJson(res, 404, {
        error: "Not Found",
        message: "Use POST /mcp for Streamable HTTP MCP requests.",
      });
      return;
    }

    if (!originAllowed) {
      sendJson(res, 403, {
        jsonrpc: "2.0",
        error: { code: -32000, message: "Origin not allowed." },
        id: null,
      });
      return;
    }

    // Strict per-user Bearer token authentication BEFORE initializing MCP transport
    const bearerToken = extractBearerToken(req.headers.authorization);
    if (!bearerToken) {
      sendJson(res, 401, {
        jsonrpc: "2.0",
        error: { code: -32001, message: "Unauthorized: Missing or malformed Bearer token." },
        id: null,
      });
      return;
    }

    const apiClient = new TwiggyApiClient(config.commerceApiBaseUrl, bearerToken);
    try {
      await apiClient.verifySession();
    } catch (error) {
      const status = error instanceof ApiClientError && error.statusCode === 401 ? 401 : 502;
      sendJson(res, status, {
        jsonrpc: "2.0",
        error: {
          code: status === 401 ? -32001 : -32002,
          message:
            status === 401
              ? "Unauthorized: Invalid, expired, or revoked Bearer token."
              : "Upstream authentication service unavailable.",
        },
        id: null,
      });
      return;
    }

    // In stateless mode, GET/DELETE session streams are not maintained server-side.
    if (req.method === "GET" || req.method === "DELETE") {
      sendJson(res, 405, {
        jsonrpc: "2.0",
        error: { code: -32000, message: "Method not allowed in stateless Streamable HTTP mode." },
        id: null,
      });
      return;
    }

    if (req.method !== "POST") {
      sendJson(res, 405, {
        jsonrpc: "2.0",
        error: { code: -32000, message: "Method not allowed." },
        id: null,
      });
      return;
    }

    let parsedBody: unknown;
    try {
      parsedBody = await readJsonBody(req);
    } catch (error) {
      const isTooLarge = error instanceof Error && error.message === "BODY_TOO_LARGE";
      sendJson(res, isTooLarge ? 413 : 400, {
        jsonrpc: "2.0",
        error: {
          code: -32700,
          message: isTooLarge ? "Request body exceeds 1 MB limit." : "Parse error: Invalid JSON.",
        },
        id: null,
      });
      return;
    }

    const server = createTwiggyMcpServer(apiClient);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    res.on("close", () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, parsedBody);
    } catch (error) {
      if (!res.headersSent) {
        sendJson(res, 500, {
          jsonrpc: "2.0",
          error: {
            code: -32603,
            message: config.env === "production" ? "Internal server error." : (error instanceof Error ? error.message : "Internal server error."),
          },
          id: null,
        });
      }
    }
  });
}
