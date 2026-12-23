import type { FastifyReply, FastifyRequest } from "fastify";
import type { DatabaseClient } from "@twiggy/database";
import type { AppConfig } from "../config.js";
import { verifyAccessToken, type AccessTokenPayload } from "./jwt.js";
import { isSessionActive } from "./repository.js";

declare module "fastify" {
  interface FastifyRequest {
    auth?: AccessTokenPayload;
  }
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
  return match?.[1] ?? null;
}

/**
 * Server-side authentication middleware.
 * Validates JWT signature, issuer, audience, expiry AND active non-revoked PostgreSQL session.
 * Client-provided user IDs in body/query/params are never trusted for identity.
 */
export function createAuthMiddleware(db: DatabaseClient, config: AppConfig) {
  return async function requireAuth(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    const token = extractBearerToken(request.headers.authorization);
    if (!token) {
      await reply.code(401).send({
        error: "Unauthorized",
        message: "Missing or malformed Bearer token.",
      });
      return;
    }

    let payload: AccessTokenPayload;
    try {
      payload = await verifyAccessToken(token, config);
    } catch {
      await reply.code(401).send({
        error: "Unauthorized",
        message: "Invalid or expired access token.",
      });
      return;
    }

    const active = await isSessionActive(db, payload.sessionId, payload.userId, payload.jti);
    if (!active) {
      await reply.code(401).send({
        error: "Unauthorized",
        message: "Session has been revoked or expired.",
      });
      return;
    }

    request.auth = payload;
  };
}
