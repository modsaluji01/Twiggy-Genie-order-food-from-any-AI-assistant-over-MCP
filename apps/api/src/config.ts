import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ApiEnvSchema, type ApiEnv } from "@twiggy/shared";
import { redactSecret } from "@twiggy/security";

export interface LlmConfig {
  provider: ApiEnv["LLM_PROVIDER"];
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  configured: boolean;
}

export interface AppConfig {
  env: ApiEnv["NODE_ENV"];
  host: string;
  port: number;
  corsOrigins: string[];
  databaseUrl: string;
  jwtSecret: string;
  jwtIssuer: string;
  jwtAudience: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  evalTokenEnabled: boolean;
  evalTokenSecret: string;
  cookieSecure: boolean;
  ephemeralJwtSecretUsed: boolean;
  mcpServerUrl: string;
  llm: LlmConfig;
  secretsStatus: {
    databaseUrl: string;
    jwtSecret: string;
    evalTokenSecret: string;
    llmApiKey: string;
  };
}

const PROVIDER_DEFAULTS: Readonly<
  Record<ApiEnv["LLM_PROVIDER"], { baseUrl: string; model: string }>
> = {
  openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  gemini: {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-3.5-flash-lite",
  },
  groq: {
    baseUrl: "https://api.groq.com/openai/v1",
    model: "llama-3.3-70b-versatile",
  },
  openrouter: {
    baseUrl: "https://openrouter.ai/api/v1",
    model: "openai/gpt-4o-mini",
  },
  custom: {
    baseUrl: "",
    model: "",
  },
};

function loadDotEnvIfPresent(envPath: string): void {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    if (!key || process.env[key] !== undefined) continue;
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

export function loadConfig(repoRoot: string = path.resolve(process.cwd(), "../..")): AppConfig {
  loadDotEnvIfPresent(path.join(process.cwd(), ".env"));
  loadDotEnvIfPresent(path.join(repoRoot, ".env"));

  const parsed = ApiEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid API environment configuration: ${details}`);
  }

  const data = parsed.data;
  const isProd = data.NODE_ENV === "production";

  const corsOrigins = data.CORS_ALLOWED_ORIGINS.split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0 && origin !== "*");

  let jwtSecret = data.JWT_SECRET.trim();
  let ephemeralJwtSecretUsed = false;

  if (isProd) {
    if (jwtSecret.length < 32) {
      throw new Error("JWT_SECRET must be set to at least 32 characters in production.");
    }
  } else if (jwtSecret.length === 0) {
    jwtSecret = crypto.randomBytes(48).toString("base64url");
    ephemeralJwtSecretUsed = true;
  } else if (jwtSecret.length < 16) {
    throw new Error("JWT_SECRET must be at least 16 characters when explicitly set.");
  }

  const evalTokenEnabled =
    data.EVAL_TOKEN_ENABLED !== undefined
      ? data.EVAL_TOKEN_ENABLED === "true"
      : !isProd;

  const cookieSecure =
    data.COOKIE_SECURE !== undefined
      ? data.COOKIE_SECURE === "true"
      : isProd;

  const defaults = PROVIDER_DEFAULTS[data.LLM_PROVIDER];
  const llmApiKey = data.LLM_API_KEY.trim();
  const llmBaseUrl = (data.LLM_BASE_URL.trim() || defaults.baseUrl).replace(/\/+$/, "");
  const llmModel = data.LLM_MODEL.trim() || defaults.model;
  const llmConfigured = Boolean(llmApiKey && llmBaseUrl && llmModel);

  return {
    env: data.NODE_ENV,
    host: data.API_HOST,
    port: data.API_PORT,
    corsOrigins,
    databaseUrl: data.DATABASE_URL.trim(),
    jwtSecret,
    jwtIssuer: data.JWT_ISSUER,
    jwtAudience: data.JWT_AUDIENCE,
    accessTokenTtlSeconds: data.ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTtlSeconds: data.REFRESH_TOKEN_TTL_SECONDS,
    evalTokenEnabled,
    evalTokenSecret: data.EVAL_TOKEN_SECRET.trim(),
    cookieSecure,
    ephemeralJwtSecretUsed,
    mcpServerUrl: data.MCP_SERVER_URL,
    llm: {
      provider: data.LLM_PROVIDER,
      apiKey: llmApiKey,
      baseUrl: llmBaseUrl,
      model: llmModel,
      timeoutMs: data.LLM_TIMEOUT_MS,
      configured: llmConfigured,
    },
    secretsStatus: {
      databaseUrl: redactSecret(data.DATABASE_URL),
      jwtSecret: ephemeralJwtSecretUsed ? "<ephemeral-dev>" : redactSecret(data.JWT_SECRET),
      evalTokenSecret: redactSecret(data.EVAL_TOKEN_SECRET),
      llmApiKey: redactSecret(data.LLM_API_KEY),
    },
  };
}
