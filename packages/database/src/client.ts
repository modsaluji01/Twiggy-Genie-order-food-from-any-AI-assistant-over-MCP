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
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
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
      try {
        await client.query("BEGIN");
        const result = await fn(wrap(client));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}
