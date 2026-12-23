import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { DatabaseClient } from "@twiggy/database";
import {
  EvalTokenRequestSchema,
  EvalTokenResponseSchema,
  LoginRequestSchema,
  RefreshRequestSchema,
  RegisterRequestSchema,
  UpdateProfileRequestSchema,
} from "@twiggy/shared";
import type { AppConfig } from "../config.js";
import {
  generateOpaqueToken,
  hashPassword,
  hashToken,
  safeCompare,
  verifyPassword,
} from "../auth/crypto.js";
import { signAccessToken } from "../auth/jwt.js";
import { createAuthMiddleware } from "../auth/middleware.js";
import { createRateLimiter } from "../middleware/rate-limit.js";
import {
  createSession,
  createUserWithProfile,
  findSessionByRefreshHash,
  findUserByEmail,
  getOwnedProfile,
  revokeSessionById,
  revokeSessionByRefreshHash,
  rotateSession,
  updateOwnedProfile,
  writeAuditLog,
} from "../auth/repository.js";

const REFRESH_COOKIE_NAME = "twiggy_refresh";
const UUID_PARAM_SCHEMA = z.object({ id: z.string().uuid() });

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  return code === "23505";
}

function setRefreshCookie(reply: FastifyReply, token: string, config: AppConfig): void {
  reply.setCookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: "lax",
    path: "/api/auth",
    maxAge: config.refreshTokenTtlSeconds,
  });
}

function clearRefreshCookie(reply: FastifyReply, config: AppConfig): void {
  reply.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: "lax",
    path: "/api/auth",
  });
}

function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
    .join("; ");
}

async function issueSessionTokens(
  db: DatabaseClient,
  config: AppConfig,
  user: { id: string; role: "customer" | "eval" | "admin"; isEval: boolean },
  request: FastifyRequest,
  options: { accessTtlSeconds?: number; replaceSessionId?: string } = {},
): Promise<{
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  sessionId: string;
}> {
  const accessJti = crypto.randomUUID();
  const refreshToken = generateOpaqueToken(48);
  const refreshTokenHash = hashToken(refreshToken);
  const expiresAt = new Date(Date.now() + config.refreshTokenTtlSeconds * 1000);
  const userAgent =
    typeof request.headers["user-agent"] === "string"
      ? request.headers["user-agent"].slice(0, 255)
      : undefined;

  const sessionInput = {
    userId: user.id,
    refreshTokenHash,
    accessJti,
    expiresAt,
    userAgent,
    ipAddress: request.ip,
  };

  const session = options.replaceSessionId
    ? await rotateSession(db, options.replaceSessionId, sessionInput)
    : await createSession(db, sessionInput);

  const { token: accessToken, expiresIn } = await signAccessToken(
    {
      userId: user.id,
      sessionId: session.id,
      jti: accessJti,
      role: user.role,
      isEval: user.isEval,
    },
    config,
    { ttlSeconds: options.accessTtlSeconds },
  );

  return {
    accessToken,
    refreshToken,
    expiresIn,
    sessionId: session.id,
  };
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  config: AppConfig,
): Promise<void> {
  const requireAuth = createAuthMiddleware(db, config);
  const rateLimitEnabled =
    config.env !== "test" && process.env["RATE_LIMIT_ENABLED"] !== "false";
  const authLimit = createRateLimiter(
    { name: "auth", maxRequests: 20, windowMs: 60_000 },
    rateLimitEnabled,
  );
  const evalLimit = createRateLimiter(
    { name: "eval_token", maxRequests: 60, windowMs: 60_000 },
    rateLimitEnabled,
  );

  // Precomputed dummy Argon2id hash to reduce timing differences on unknown email logins
  const dummyPasswordHash = await hashPassword(generateOpaqueToken(32));

  /* ---------------------------- Register ---------------------------- */
  app.post("/api/auth/register", { preHandler: [authLimit] }, async (request, reply) => {
    const parsed = RegisterRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "Validation Error",
        message: formatZodError(parsed.error),
      });
    }

    const existing = await findUserByEmail(db, parsed.data.email);
    if (existing) {
      return reply.code(409).send({
        error: "Conflict",
        message: "An account with this email already exists.",
      });
    }

    const passwordHash = await hashPassword(parsed.data.password);

    let profile;
    try {
      profile = await createUserWithProfile(db, {
        email: parsed.data.email,
        passwordHash,
        fullName: parsed.data.name,
        role: "customer",
        isEval: false,
        diet: parsed.data.diet,
        allergens: parsed.data.allergens,
        city: parsed.data.city,
        defaultBudget: parsed.data.budget,
        addressLine: parsed.data.address,
        ipAddress: request.ip,
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        return reply.code(409).send({
          error: "Conflict",
          message: "An account with this email already exists.",
        });
      }
      throw error;
    }

    const tokens = await issueSessionTokens(
      db,
      config,
      { id: profile.id, role: profile.role, isEval: profile.isEval },
      request,
    );

    setRefreshCookie(reply, tokens.refreshToken, config);

    return reply.code(201).send({
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      tokenType: "Bearer",
      expiresIn: tokens.expiresIn,
      user: profile,
    });
  });

  /* ------------------------------ Login ----------------------------- */
  app.post("/api/auth/login", { preHandler: [authLimit] }, async (request, reply) => {
    const parsed = LoginRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "Validation Error",
        message: formatZodError(parsed.error),
      });
    }

    const user = await findUserByEmail(db, parsed.data.email);
    const hashToCheck = user?.password_hash ?? dummyPasswordHash;
    const validPassword = await verifyPassword(hashToCheck, parsed.data.password);

    if (!user || !user.is_active || !validPassword) {
      await writeAuditLog(db, {
        userId: user?.id ?? null,
        action: "auth.login_failed",
        resourceType: "user",
        resourceId: user?.id ?? null,
        metadata: { reason: !user ? "unknown_email" : "invalid_password" },
        ipAddress: request.ip,
      });
      return reply.code(401).send({
        error: "Unauthorized",
        message: "Invalid email or password.",
      });
    }

    const profile = await getOwnedProfile(db, user.id);
    if (!profile) {
      return reply.code(401).send({
        error: "Unauthorized",
        message: "Account profile is unavailable.",
      });
    }

    const tokens = await issueSessionTokens(
      db,
      config,
      { id: user.id, role: user.role, isEval: user.is_eval },
      request,
    );

    await writeAuditLog(db, {
      userId: user.id,
      action: "auth.login_succeeded",
      resourceType: "user_session",
      resourceId: tokens.sessionId,
      ipAddress: request.ip,
    });

    setRefreshCookie(reply, tokens.refreshToken, config);

    return reply.code(200).send({
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      tokenType: "Bearer",
      expiresIn: tokens.expiresIn,
      user: profile,
    });
  });

  /* ----------------------------- Refresh ---------------------------- */
  app.post("/api/auth/refresh", async (request, reply) => {
    const parsedBody = RefreshRequestSchema.safeParse(request.body ?? {});
    if (!parsedBody.success) {
      return reply.code(400).send({
        error: "Validation Error",
        message: formatZodError(parsedBody.error),
      });
    }

    const cookieToken = request.cookies[REFRESH_COOKIE_NAME];
    const rawRefreshToken = parsedBody.data.refreshToken ?? cookieToken;

    if (!rawRefreshToken) {
      return reply.code(401).send({
        error: "Unauthorized",
        message: "Refresh token is required.",
      });
    }

    const refreshHash = hashToken(rawRefreshToken);
    const session = await findSessionByRefreshHash(db, refreshHash);

    if (!session) {
      return reply.code(401).send({
        error: "Unauthorized",
        message: "Invalid refresh token.",
      });
    }

    if (session.revoked_at !== null) {
      await writeAuditLog(db, {
        userId: session.user_id,
        action: "auth.refresh_reuse_detected",
        resourceType: "user_session",
        resourceId: session.id,
        ipAddress: request.ip,
      });
      clearRefreshCookie(reply, config);
      return reply.code(401).send({
        error: "Unauthorized",
        message: "Refresh token has already been revoked.",
      });
    }

    const expiresAtMs =
      session.expires_at instanceof Date
        ? session.expires_at.getTime()
        : new Date(session.expires_at).getTime();

    if (expiresAtMs <= Date.now()) {
      await revokeSessionById(db, session.id, session.user_id);
      clearRefreshCookie(reply, config);
      return reply.code(401).send({
        error: "Unauthorized",
        message: "Refresh token has expired.",
      });
    }

    const profile = await getOwnedProfile(db, session.user_id);
    if (!profile) {
      clearRefreshCookie(reply, config);
      return reply.code(401).send({
        error: "Unauthorized",
        message: "Account is no longer active.",
      });
    }

    const rotated = await issueSessionTokens(
      db,
      config,
      { id: profile.id, role: profile.role, isEval: profile.isEval },
      request,
      { replaceSessionId: session.id },
    );

    setRefreshCookie(reply, rotated.refreshToken, config);

    return reply.code(200).send({
      accessToken: rotated.accessToken,
      refreshToken: rotated.refreshToken,
      tokenType: "Bearer",
      expiresIn: rotated.expiresIn,
      user: profile,
    });
  });

  /* ----------------------------- Logout ----------------------------- */
  app.post("/api/auth/logout", async (request, reply) => {
    const parsedBody = RefreshRequestSchema.safeParse(request.body ?? {});
    const bodyToken = parsedBody.success ? parsedBody.data.refreshToken : undefined;
    const rawRefreshToken = bodyToken ?? request.cookies[REFRESH_COOKIE_NAME];

    let revokedUserId: string | null = null;

    if (rawRefreshToken) {
      revokedUserId = await revokeSessionByRefreshHash(db, hashToken(rawRefreshToken));
    }

    // Also allow logout via valid Bearer access token (immediately invalidates session)
    if (!revokedUserId && request.headers.authorization) {
      await requireAuth(request, reply);
      if (reply.sent) return;
      if (request.auth) {
        const revoked = await revokeSessionById(db, request.auth.sessionId, request.auth.userId);
        if (revoked) revokedUserId = request.auth.userId;
      }
    }

    if (revokedUserId) {
      await writeAuditLog(db, {
        userId: revokedUserId,
        action: "auth.logout",
        resourceType: "user_session",
        ipAddress: request.ip,
      });
    }

    clearRefreshCookie(reply, config);
    return reply.code(200).send({ ok: true });
  });

  /* ----------------------- Authenticated Profile -------------------- */
  const handleGetOwnProfile = async (request: FastifyRequest, reply: FastifyReply) => {
    const auth = request.auth;
    if (!auth) {
      return reply.code(401).send({ error: "Unauthorized", message: "Authentication required." });
    }
    const profile = await getOwnedProfile(db, auth.userId);
    if (!profile) {
      return reply.code(404).send({ error: "Not Found", message: "Profile not found." });
    }
    return reply.code(200).send({ user: profile });
  };

  app.get("/api/auth/me", { preHandler: [requireAuth] }, handleGetOwnProfile);
  app.get("/api/profile", { preHandler: [requireAuth] }, handleGetOwnProfile);

  app.patch("/api/profile", { preHandler: [requireAuth] }, async (request, reply) => {
    const auth = request.auth;
    if (!auth) {
      return reply.code(401).send({ error: "Unauthorized", message: "Authentication required." });
    }

    const parsed = UpdateProfileRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "Validation Error",
        message: formatZodError(parsed.error),
      });
    }

    // Ownership strictly comes from verified JWT session (auth.userId), never request body.
    const updated = await updateOwnedProfile(db, auth.userId, parsed.data, request.ip);
    if (!updated) {
      return reply.code(404).send({ error: "Not Found", message: "Profile not found." });
    }

    return reply.code(200).send({ user: updated });
  });

  /* ----------- Ownership Enforcement Endpoint (Cross-user guard) ---- */
  app.get("/api/users/:id/profile", { preHandler: [requireAuth] }, async (request, reply) => {
    const auth = request.auth;
    if (!auth) {
      return reply.code(401).send({ error: "Unauthorized", message: "Authentication required." });
    }

    const params = UUID_PARAM_SCHEMA.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({
        error: "Validation Error",
        message: "Valid user UUID is required.",
      });
    }

    if (params.data.id !== auth.userId) {
      await writeAuditLog(db, {
        userId: auth.userId,
        action: "profile.access_denied",
        resourceType: "user_profile",
        resourceId: params.data.id,
        metadata: { reason: "ownership_mismatch" },
        ipAddress: request.ip,
      });
      return reply.code(403).send({
        error: "Forbidden",
        message: "You do not have permission to access another user's profile.",
      });
    }

    const profile = await getOwnedProfile(db, auth.userId);
    if (!profile) {
      return reply.code(404).send({ error: "Not Found", message: "Profile not found." });
    }

    return reply.code(200).send({ user: profile });
  });

  /* ------------------- Required Evaluation Endpoint ----------------- */
  app.post("/api/eval/token", { preHandler: [evalLimit] }, async (request, reply) => {
    if (!config.evalTokenEnabled) {
      return reply.code(403).send({
        error: "Forbidden",
        message: "Evaluation token endpoint is disabled in this environment.",
      });
    }

    if (config.evalTokenSecret.length > 0) {
      const providedHeader = request.headers["x-eval-secret"];
      const provided = typeof providedHeader === "string" ? providedHeader : "";
      if (!provided || !safeCompare(provided, config.evalTokenSecret)) {
        await writeAuditLog(db, {
          userId: null,
          action: "eval_token.denied",
          resourceType: "eval_token",
          metadata: { reason: "invalid_secret" },
          ipAddress: request.ip,
        });
        return reply.code(401).send({
          error: "Unauthorized",
          message: "Valid x-eval-secret header is required.",
        });
      }
    }

    const parsed = EvalTokenRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "Validation Error",
        message: formatZodError(parsed.error),
      });
    }

    const evalUuid = crypto.randomUUID();
    const evalEmail = `eval-${evalUuid}@twiggy-eval.local`;
    const randomPasswordHash = await hashPassword(generateOpaqueToken(32));

    const profile = await createUserWithProfile(db, {
      email: evalEmail,
      passwordHash: randomPasswordHash,
      fullName: `Eval User ${evalUuid.slice(0, 8)}`,
      role: "eval",
      isEval: true,
      diet: parsed.data.diet,
      allergens: parsed.data.allergens,
      city: parsed.data.city,
      defaultBudget: parsed.data.budget,
      ipAddress: request.ip,
    });

    const tokens = await issueSessionTokens(
      db,
      config,
      { id: profile.id, role: "eval", isEval: true },
      request,
      { accessTtlSeconds: Math.max(config.accessTokenTtlSeconds, 3600) },
    );

    const response = EvalTokenResponseSchema.parse({ token: tokens.accessToken });
    return reply.code(201).send(response);
  });
}
