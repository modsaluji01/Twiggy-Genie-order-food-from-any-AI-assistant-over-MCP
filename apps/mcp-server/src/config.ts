import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

const McpEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  MCP_HOST: z.string().trim().min(1).default("127.0.0.1"),
  MCP_PORT: z.coerce.number().int().min(1).max(65_535).default(4100),
  COMMERCE_API_BASE_URL: z.string().trim().url().default("http://127.0.0.1:4000"),
  MCP_ALLOWED_ORIGINS: z
    .string()
    .default("http://localhost:3000,http://127.0.0.1:3000,http://localhost:6274,http://127.0.0.1:6274"),
});

export interface McpConfig {
  env: "development" | "test" | "production";
  host: string;
  port: number;
  commerceApiBaseUrl: string;
  allowedOrigins: string[];
}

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

export function loadMcpConfig(repoRoot: string = path.resolve(process.cwd(), "../..")): McpConfig {
  loadDotEnvIfPresent(path.join(process.cwd(), ".env"));
  loadDotEnvIfPresent(path.join(repoRoot, ".env"));

  const parsed = McpEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid MCP server configuration: ${details}`);
  }

  return {
    env: parsed.data.NODE_ENV,
    host: parsed.data.MCP_HOST,
    port: parsed.data.MCP_PORT,
    commerceApiBaseUrl: parsed.data.COMMERCE_API_BASE_URL.replace(/\/+$/, ""),
    allowedOrigins: parsed.data.MCP_ALLOWED_ORIGINS.split(",")
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0 && origin !== "*"),
  };
}
