import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { runMigrations, seedCatalog } from "@twiggy/database";
import { buildApp } from "../apps/api/dist/app.js";
import { loadConfig } from "../apps/api/dist/config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

function createPgliteAdapter(pg) {
  const wrap = (runner) => ({
    async query(text, values) {
      const res = await runner.query(text, values);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
    async exec(sql) {
      return runner.exec(sql);
    },
  });
  return {
    ...wrap(pg),
    async transaction(fn) {
      return pg.transaction(async (tx) => fn(wrap(tx)));
    },
    async close() {
      await pg.close();
    },
  };
}

console.log("[dev:local] Starting embedded PostgreSQL 16 (PGlite — no Docker required)...");
const pglite = new PGlite();
const db = createPgliteAdapter(pglite);

console.log("[dev:local] Running migrations (001-006)...");
await runMigrations(db);

console.log("[dev:local] Seeding 120 restaurants & 3,000 dishes...");
const seeded = await seedCatalog(db, path.join(REPO_ROOT, "dataset"));
console.log(`[dev:local] Seeded ${seeded.restaurants} restaurants and ${seeded.dishes} dishes.`);

const config = loadConfig(REPO_ROOT);
config.host = "127.0.0.1";
config.port = 4000;
config.mcpServerUrl = "http://127.0.0.1:4100/mcp";
if (!config.corsOrigins.includes("http://127.0.0.1:3000")) {
  config.corsOrigins.push("http://127.0.0.1:3000");
}
if (!config.corsOrigins.includes("http://localhost:3000")) {
  config.corsOrigins.push("http://localhost:3000");
}

const apiApp = await buildApp(config, db);
await apiApp.listen({ host: "127.0.0.1", port: 4000 });
console.log("[dev:local] Commerce API ready:   http://127.0.0.1:4000/health");
console.log(
  `[dev:local] LLM provider:         ${config.llm.provider} (configured: ${config.llm.configured})`,
);

const mcpProc = spawn(process.execPath, [path.join(REPO_ROOT, "apps/mcp-server/dist/server.js")], {
  env: {
    ...process.env,
    MCP_HOST: "127.0.0.1",
    MCP_PORT: "4100",
    COMMERCE_API_BASE_URL: "http://127.0.0.1:4000",
    NODE_ENV: "development",
  },
  stdio: "inherit",
});

const nextBin = path.join(REPO_ROOT, "node_modules/next/dist/bin/next");
const webProc = spawn(process.execPath, [nextBin, "start", "-p", "3000", "-H", "127.0.0.1"], {
  cwd: path.join(REPO_ROOT, "apps/web"),
  env: { ...process.env, NEXT_PUBLIC_API_BASE_URL: "http://127.0.0.1:4000" },
  stdio: "inherit",
});

console.log("\n========================================================");
console.log("  Twiggy Genie is starting (embedded PostgreSQL mode)");
console.log("  Web App:     http://localhost:3000");
console.log("  API Health:  http://127.0.0.1:4000/health");
console.log("  MCP Server:  http://127.0.0.1:4100/mcp");
console.log("  Press Ctrl+C to stop all services.");
console.log("========================================================\n");

async function shutdown() {
  console.log("\n[dev:local] Shutting down...");
  webProc.kill("SIGTERM");
  mcpProc.kill("SIGTERM");
  await apiApp.close();
  await db.close();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
