import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { runMigrations, seedCatalog } from "@twiggy/database";
import { buildApp } from "../../api/dist/app.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");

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

const pglite = new PGlite();
const db = createPgliteAdapter(pglite);
await runMigrations(db);
await seedCatalog(db, path.join(REPO_ROOT, "dataset"));

const apiApp = await buildApp(
  {
    env: "test",
    host: "127.0.0.1",
    port: 4000,
    corsOrigins: ["http://127.0.0.1:3000", "http://localhost:3000"],
    databaseUrl: "",
    jwtSecret: "playwright-e2e-jwt-secret-key-at-least-32-chars!!",
    jwtIssuer: "twiggy-genie-api",
    jwtAudience: "twiggy-genie",
    accessTokenTtlSeconds: 900,
    refreshTokenTtlSeconds: 604_800,
    evalTokenEnabled: true,
    evalTokenSecret: "",
    cookieSecure: false,
    ephemeralJwtSecretUsed: false,
    mcpServerUrl: "http://127.0.0.1:4100/mcp",
    llm: {
      provider: "openai",
      apiKey: "",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
      timeoutMs: 10_000,
      configured: false,
    },
    secretsStatus: {
      databaseUrl: "<pglite>",
      jwtSecret: "<set>",
      evalTokenSecret: "<unset>",
      llmApiKey: "<unset>",
    },
  },
  db,
);

await apiApp.listen({ host: "127.0.0.1", port: 4000 });
console.log("[e2e] API listening on http://127.0.0.1:4000");

const nextBin = path.join(REPO_ROOT, "node_modules/next/dist/bin/next");
const webProc = spawn(process.execPath, [nextBin, "start", "-p", "3000", "-H", "127.0.0.1"], {
  cwd: path.join(REPO_ROOT, "apps/web"),
  env: { ...process.env, NEXT_PUBLIC_API_BASE_URL: "http://127.0.0.1:4000" },
  stdio: ["ignore", "pipe", "pipe"],
});

let webReady = false;
webProc.stdout.on("data", (c) => {
  const s = c.toString();
  if (s.includes("Ready") || s.includes("localhost:3000") || s.includes("127.0.0.1:3000")) webReady = true;
});
webProc.stderr.on("data", (c) => process.stderr.write(c));

for (let i = 0; i < 60 && !webReady; i++) {
  await new Promise((r) => setTimeout(r, 200));
}
if (!webReady) {
  webProc.kill("SIGTERM");
  await apiApp.close();
  await db.close();
  throw new Error("Next.js server did not start in time");
}
console.log("[e2e] Web listening on http://127.0.0.1:3000");

const pwBin = path.join(REPO_ROOT, "node_modules/@playwright/test/cli.js");
const exitCode = await new Promise((resolve) => {
  const pw = spawn(process.execPath, [pwBin, "test"], {
    cwd: path.join(REPO_ROOT, "apps/web"),
    env: { ...process.env, E2E_WEB_URL: "http://127.0.0.1:3000" },
    stdio: "inherit",
  });
  pw.on("exit", (code) => resolve(code ?? 1));
});

webProc.kill("SIGTERM");
await apiApp.close();
await db.close();
process.exit(exitCode);
