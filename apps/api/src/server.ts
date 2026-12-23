import { createPgDatabase } from "@twiggy/database";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";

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

const app = await buildApp(config, db);

async function shutdown(signal: string): Promise<void> {
  app.log.info({ signal }, "Shutting down Twiggy Commerce API");
  try {
    await app.close();
    if (db) await db.close();
    process.exit(0);
  } catch (error) {
    app.log.error(error, "Error during shutdown");
    process.exit(1);
  }
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

try {
  await app.listen({ host: config.host, port: config.port });
  app.log.info(
    {
      env: config.env,
      corsOrigins: config.corsOrigins,
      evalTokenEnabled: config.evalTokenEnabled,
      secrets: config.secretsStatus,
      databaseConfigured: Boolean(db),
      llm: {
        provider: config.llm.provider,
        model: config.llm.model || null,
        configured: config.llm.configured,
      },
    },
    "Twiggy Commerce API ready",
  );
} catch (error) {
  app.log.error(error, "Failed to start Twiggy Commerce API");
  if (db) await db.close();
  process.exit(1);
}
