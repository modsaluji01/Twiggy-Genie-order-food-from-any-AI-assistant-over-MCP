import pg from "pg";
import type { DatabaseClient, QueryExecutor, QueryResult } from "./types.js";

const { Pool } = pg;

export function createPgDatabase(connectionString: string): DatabaseClient {
  if (!connectionString || connectionString.trim().length === 0) {
    throw new Error("DATABASE_URL is required to connect to PostgreSQL.");
  }

  const pool = new Pool({
    connectionString,
    max: 15,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 8_000,
    query_timeout: 15_000,
    statement_timeout: 15_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
  });

  // Prevent unhandled EventEmitter errors when idle sockets drop (e.g. after laptop sleep/resume).
  pool.on("error", (err) => {
    console.warn("[twiggy-db] Idle PostgreSQL client error (pool will reconnect):", err.message);
  });

  const wrap = (runner: { query: (text: string, values?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number | null }> }): QueryExecutor => ({
    async query<T = Record<string, unknown>>(text: string, values?: unknown[]): Promise<QueryResult<T>> {
      const result = await runner.query(text, values);
      return {
        rows: result.rows as T[],
        rowCount: result.rowCount,
      };
    },
  });

  return {
    ...wrap(pool),
    async exec(sql: string): Promise<void> {
      await pool.query(sql);
    },
    async transaction<T>(fn: (tx: QueryExecutor) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      let discardClient = false;
      try {
        await client.query("BEGIN");
        const result = await fn(wrap(client));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {
          discardClient = true;
        }
        throw error;
      } finally {
        client.release(discardClient);
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}
