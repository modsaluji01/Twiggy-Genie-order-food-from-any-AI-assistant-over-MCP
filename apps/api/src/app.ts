import type { IncomingMessage, ServerResponse } from "node:http";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import { createPgDatabase, type DatabaseClient } from "@twiggy/database";
import { HealthResponseSchema } from "@twiggy/shared";
import { loadConfig, type AppConfig } from "./config.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerCommerceRoutes } from "./routes/commerce.js";
import { registerAgentRoutes } from "./routes/agent.js";
import { registerFeatureRoutes } from "./routes/features.js";

export async function buildApp(
  config: AppConfig,
  db?: DatabaseClient,
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: config.env === "test" ? "silent" : "info",
    },
    bodyLimit: 1_048_576,
  });

  await app.register(cookie);

  // Restrict CORS strictly to configured development/deployment origins.
  await app.register(cors, {
    origin(origin, callback) {
      if (!origin) {
        callback(null, true);
        return;
      }
      if (config.corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    credentials: true,
  });

  // Security headers attached to every response.
  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    if (config.env === "production") {
      reply.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    return payload;
  });

  app.setNotFoundHandler(async (_request, reply) => {
    reply.code(404).send({
      error: "Not Found",
      message: "The requested endpoint does not exist.",
    });
  });

  app.setErrorHandler(async (error: FastifyError, request, reply) => {
    const statusCode =
      typeof error.statusCode === "number" && error.statusCode >= 400 && error.statusCode < 600
        ? error.statusCode
        : 500;

    request.log.error({ err: error, statusCode }, "Unhandled request error");

    if (statusCode >= 500) {
      const safeStructured =
        error.name &&
        error.name !== "Error" &&
        (statusCode === 502 || statusCode === 503 || statusCode === 504);
      reply.code(statusCode).send({
        error: safeStructured ? error.name : "Internal Server Error",
        message:
          safeStructured || config.env !== "production"
            ? error.message
            : "An unexpected error occurred.",
      });
      return;
    }

    reply.code(statusCode).send({
      error: error.name || "Request Error",
      message: error.message,
    });
  });

  app.get("/health", async () => {
    return HealthResponseSchema.parse({
      status: "ok",
      service: "twiggy-commerce-api",
      phase: 10,
      timestamp: new Date().toISOString(),
    });
  });

  if (db) {
    await registerAuthRoutes(app, db, config);
    await registerCommerceRoutes(app, db, config);
    await registerAgentRoutes(app, db, config);
    await registerFeatureRoutes(app, db, config);
  }

  return app;
}

let serverlessAppPromise: Promise<FastifyInstance> | null = null;

async function getServerlessApp(): Promise<FastifyInstance> {
  if (!serverlessAppPromise) {
    serverlessAppPromise = (async () => {
      const config = loadConfig();

      if (config.ephemeralJwtSecretUsed) {
        console.warn(
          "[twiggy-api] JWT_SECRET not set; using an ephemeral in-memory secret for development. Tokens reset on restart.",
        );
      }

      const db = config.databaseUrl ? createPgDatabase(config.databaseUrl) : undefined;
      if (!db) {
        console.warn(
          "[twiggy-api] DATABASE_URL not set; starting with /health only (auth routes require PostgreSQL).",
        );
      }

      if (!config.llm.configured) {
        console.warn(
          `[twiggy-api] LLM provider "${config.llm.provider}" is NOT configured (LLM_API_KEY missing). /api/agent/chat will return transparent 503 errors until configured.`,
        );
      }

      return buildApp(config, db);
    })().catch((error) => {
      serverlessAppPromise = null;
      throw error;
    });
  }

  return serverlessAppPromise;
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const app = await getServerlessApp();
  await app.ready();
  app.server.emit("request", req, res);
}
