import { SignJWT, jwtVerify } from "jose";
import type { AppConfig } from "../config.js";

export type AuthRole = "customer" | "eval" | "admin";

export interface AccessTokenPayload {
  userId: string;
  sessionId: string;
  jti: string;
  role: AuthRole;
  isEval: boolean;
}

export interface SignAccessTokenOptions {
  ttlSeconds?: number;
}

function secretKey(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export async function signAccessToken(
  payload: AccessTokenPayload,
  config: AppConfig,
  options: SignAccessTokenOptions = {},
): Promise<{ token: string; expiresIn: number }> {
  const ttlSeconds = options.ttlSeconds ?? config.accessTokenTtlSeconds;
  const nowSeconds = Math.floor(Date.now() / 1000);

  const token = await new SignJWT({
    sid: payload.sessionId,
    role: payload.role,
    isEval: payload.isEval,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(config.jwtIssuer)
    .setAudience(config.jwtAudience)
    .setSubject(payload.userId)
    .setJti(payload.jti)
    .setIssuedAt(nowSeconds)
    .setExpirationTime(nowSeconds + ttlSeconds)
    .sign(secretKey(config.jwtSecret));

  return { token, expiresIn: ttlSeconds };
}

export async function verifyAccessToken(
  token: string,
  config: AppConfig,
): Promise<AccessTokenPayload> {
  const { payload } = await jwtVerify(token, secretKey(config.jwtSecret), {
    algorithms: ["HS256"],
    issuer: config.jwtIssuer,
    audience: config.jwtAudience,
  });

  const sub = payload.sub;
  const jti = payload.jti;
  const sid = payload["sid"];
  const role = payload["role"];
  const isEval = payload["isEval"];

  if (
    typeof sub !== "string" ||
    sub.length === 0 ||
    typeof jti !== "string" ||
    jti.length === 0 ||
    typeof sid !== "string" ||
    sid.length === 0 ||
    (role !== "customer" && role !== "eval" && role !== "admin") ||
    typeof isEval !== "boolean"
  ) {
    throw new Error("Invalid access token claims.");
  }

  return {
    userId: sub,
    sessionId: sid,
    jti,
    role,
    isEval,
  };
}
