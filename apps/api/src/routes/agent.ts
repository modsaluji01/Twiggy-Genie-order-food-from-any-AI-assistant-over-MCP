import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { DatabaseClient } from "@twiggy/database";
import { AgentChatRequestSchema } from "@twiggy/shared";
import { createAuthMiddleware, extractBearerToken } from "../auth/middleware.js";
import { createRateLimiter } from "../middleware/rate-limit.js";
import { HttpError } from "../commerce/errors.js";
import type { AppConfig } from "../config.js";
import { runGenieTurn } from "../agent/genie.js";
import {
  createConversation,
  deleteOwnedConversation,
  getOwnedConversationView,
  listOwnedConversations,
} from "../agent/repository.js";

const UUID_PARAM = z.object({ id: z.string().uuid("Valid conversation UUID is required.") });
const CREATE_CONV_BODY = z.object({ title: z.string().trim().min(1).max(120).optional() });

function writeSse(reply: FastifyReply, event: string, data: unknown): void {
  if (reply.raw.writableEnded || reply.raw.destroyed) return;
  reply.raw.write(`event: ${event}\n`);
  reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
}

function requireUser(request: FastifyRequest, reply: FastifyReply): {
  userId: string;
  bearerToken: string;
} | null {
  const userId = request.auth?.userId;
  const bearerToken = extractBearerToken(request.headers.authorization);
  if (!userId || !bearerToken) {
    void reply.code(401).send({ error: "Unauthorized", message: "Bearer token required." });
    return null;
  }
  return { userId, bearerToken };
}

export async function registerAgentRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  config: AppConfig,
): Promise<void> {
  const requireAuth = createAuthMiddleware(db, config);
  const chatLimit = createRateLimiter(
    { name: "agent_chat", maxRequests: 30, windowMs: 60_000 },
    config.env !== "test" && process.env["RATE_LIMIT_ENABLED"] !== "false",
  );

  /* ------------------------- Provider status ------------------------ */
  app.get("/api/agent/status", { preHandler: [requireAuth] }, async () => ({
    provider: config.llm.provider,
    model: config.llm.model || null,
    configured: config.llm.configured,
    mcpServerUrl: config.mcpServerUrl,
  }));

  /* ------------------------- Conversations -------------------------- */
  app.post("/api/agent/conversations", { preHandler: [requireAuth] }, async (request, reply) => {
    const auth = requireUser(request, reply);
    if (!auth) return;
    const parsed = CREATE_CONV_BODY.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new HttpError(400, "VALIDATION_ERROR", "Invalid conversation title.");
    }
    const row = await createConversation(db, auth.userId, parsed.data.title);
    const view = await getOwnedConversationView(db, auth.userId, row.id);
    return reply.code(201).send({ conversation: view });
  });

  app.get("/api/agent/conversations", { preHandler: [requireAuth] }, async (request, reply) => {
    const auth = requireUser(request, reply);
    if (!auth) return;
    const conversations = await listOwnedConversations(db, auth.userId);
    return reply.code(200).send({ conversations });
  });

  app.get("/api/agent/conversations/:id", { preHandler: [requireAuth] }, async (request, reply) => {
    const auth = requireUser(request, reply);
    if (!auth) return;
    const params = UUID_PARAM.safeParse(request.params);
    if (!params.success) {
      throw new HttpError(400, "VALIDATION_ERROR", "Valid conversation UUID is required.");
    }
    const conversation = await getOwnedConversationView(db, auth.userId, params.data.id);
    return reply.code(200).send({ conversation });
  });

  app.delete("/api/agent/conversations/:id", { preHandler: [requireAuth] }, async (request, reply) => {
    const auth = requireUser(request, reply);
    if (!auth) return;
    const params = UUID_PARAM.safeParse(request.params);
    if (!params.success) {
      throw new HttpError(400, "VALIDATION_ERROR", "Valid conversation UUID is required.");
    }
    await deleteOwnedConversation(db, auth.userId, params.data.id);
    return reply.code(200).send({ ok: true });
  });

  /* --------------------------- Chat / SSE --------------------------- */
  app.post("/api/agent/chat", { preHandler: [requireAuth, chatLimit] }, async (request, reply) => {
    const auth = requireUser(request, reply);
    if (!auth) return;

    const parsed = AgentChatRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new HttpError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "),
      );
    }

    const wantsStream =
      parsed.data.stream ||
      String(request.headers.accept ?? "").toLowerCase().includes("text/event-stream");

    if (!wantsStream) {
      const result = await runGenieTurn({
        db,
        config,
        userId: auth.userId,
        bearerToken: auth.bearerToken,
        conversationId: parsed.data.conversationId,
        message: parsed.data.message,
        ipAddress: request.ip,
      });
      return reply.code(200).send(result);
    }

    // Streaming SSE response with readable tool execution traces.
    // Because reply.hijack() bypasses @fastify/cors hooks, attach verified CORS headers manually.
    const origin = request.headers.origin;
    const corsHeaders: Record<string, string> = {};
    if (origin && config.corsOrigins.includes(origin)) {
      corsHeaders["Access-Control-Allow-Origin"] = origin;
      corsHeaders["Access-Control-Allow-Credentials"] = "true";
      corsHeaders["Vary"] = "Origin";
    }

    reply.hijack();
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      ...corsHeaders,
    });
    reply.raw.flushHeaders?.();

    // Detect real client disconnects on reply.raw (not request.raw, which closes once the POST body finishes).
    const abortController = new AbortController();
    const onClientClose = () => {
      if (!reply.raw.writableEnded) {
        abortController.abort();
      }
    };
    reply.raw.on("close", onClientClose);

    // Keep SSE connection alive across slow LLM/MCP waits so OS/proxies never stall silently.
    const keepaliveTimer = setInterval(() => {
      if (!reply.raw.writableEnded && !reply.raw.destroyed) {
        reply.raw.write(": keepalive\n\n");
      }
    }, 10_000);

    try {
      const result = await runGenieTurn({
        db,
        config,
        userId: auth.userId,
        bearerToken: auth.bearerToken,
        conversationId: parsed.data.conversationId,
        message: parsed.data.message,
        ipAddress: request.ip,
        signal: abortController.signal,
        callbacks: {
          onMeta: (meta) => writeSse(reply, "meta", meta),
          onTrace: (trace) => writeSse(reply, "trace", trace),
          onConfirmation: (confirmation) => writeSse(reply, "confirmation", confirmation),
          onDelta: (text) => writeSse(reply, "delta", { text }),
        },
      });
      writeSse(reply, "done", result);
    } catch (error) {
      const isClientAborted =
        abortController.signal.aborted ||
        (error instanceof HttpError && error.code === "CLIENT_ABORTED");
      if (!isClientAborted) {
        const httpErr =
          error instanceof HttpError
            ? { code: error.code, message: error.message, statusCode: error.statusCode }
            : {
                code: "AGENT_ERROR",
                message: error instanceof Error ? error.message : "Agent request failed.",
                statusCode: 500,
              };
        writeSse(reply, "error", httpErr);
      }
    } finally {
      clearInterval(keepaliveTimer);
      reply.raw.off("close", onClientClose);
      if (!reply.raw.writableEnded) {
        reply.raw.end();
      }
    }
  });
}
