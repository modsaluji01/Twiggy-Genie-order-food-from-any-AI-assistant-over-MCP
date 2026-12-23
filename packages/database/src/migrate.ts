import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPgDatabase } from "./client.js";
import type { DatabaseClient } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, "../migrations");

export async function runMigrations(
  db: DatabaseClient,
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR,
): Promise<{ applied: string[]; skipped: string[] }> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const appliedRes = await db.query<{ filename: string }>(
    "SELECT filename FROM schema_migrations ORDER BY filename ASC",
  );
  const alreadyApplied = new Set(appliedRes.rows.map((r) => r.filename));

  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const filename of files) {
    if (alreadyApplied.has(filename)) {
      skipped.push(filename);
      continue;
    }

    const sql = fs.readFileSync(path.join(migrationsDir, filename), "utf8");
    await db.transaction(async (tx) => {
      if (tx.exec) {
        await tx.exec(sql);
      } else {
        await tx.query(sql);
      }
      await tx.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [filename]);
    });
    applied.push(filename);
  }

  return { applied, skipped };
}

/**
 * Run migrations via CLI: DATABASE_URL=... npm run migrate --workspace @twiggy/database
 */
const isCli =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCli) {
  const databaseUrl = process.env["DATABASE_URL"];
  if (!databaseUrl) {
    console.error("DATABASE_URL environment variable is required.");
    process.exit(1);
  }
  const db = createPgDatabase(databaseUrl);
  try {
    const result = await runMigrations(db);
    console.log("Migrations complete:", result);
  } finally {
    await db.close();
  }
}
