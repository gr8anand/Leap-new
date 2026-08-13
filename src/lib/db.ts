import { neon } from "@neondatabase/serverless";
import { Pool } from "pg";

export { num, round2, todayISO } from "./core";

function notConfigured(): never {
  throw new Error("[leap] DATABASE_URL is not set. Add your Neon connection string to the environment (see .env.example).");
}

type SqlClient = {
  (query: string, params?: any[]): Promise<any[]>;
  begin: <T>(fn: (txSql: (query: string, params?: any[]) => Promise<any[]>) => Promise<T>) => Promise<T>;
};

/**
 * Database access layer.
 *
 * - Vercel + Neon (default): uses the Neon HTTP driver (`neon()`) — no TCP
 *   sockets, ideal for serverless. Provide your Neon *pooled* connection string.
 * - Local development / tests: set LEAP_DB_DRIVER=pg (auto-enabled when the
 *   host is localhost) to use a classic `pg` pool against any Postgres 14+.
 */
function buildClient(): SqlClient {
  const url = process.env.DATABASE_URL;
  if (!url) {
    return Object.assign((..._args: any[]) => notConfigured(), { begin: notConfigured }) as unknown as SqlClient;
  }

  const isLocal = /@?(localhost|127\.0\.0\.1)(:\d+)?\//.test(url);
  const usePg = process.env.LEAP_DB_DRIVER === "pg" || isLocal;

  if (usePg) {
    const pool = new Pool({ connectionString: url, max: 5 });
    const run = async (executor: (q: string, p?: any[]) => Promise<{ rows: any[] }>, query: string, params?: any[]) => {
      const res = await executor(query, params ?? []);
      return res.rows;
    };
    const fn = ((query: string, params?: any[]) => run((q, p) => pool.query(q, p), query, params)) as SqlClient;
    fn.begin = async (cb) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const txSql = (q: string, p?: any[]) => client.query(q, p ?? []).then((r) => r.rows);
        const out = await cb(txSql);
        await client.query("COMMIT");
        return out;
      } catch (e) {
        try {
          await client.query("ROLLBACK");
        } catch {}
        throw e;
      } finally {
        client.release();
      }
    };
    return fn;
  }

  const httpSql = neon(url);
  const fn = ((query: string, params?: any[]) => (httpSql as any)(query, params ?? [])) as SqlClient;
  fn.begin = (cb: any) => (httpSql as any).begin(cb);
  return fn;
}

export const sql: SqlClient = buildClient();

export type Row = any;

/** Run `fn` inside a Postgres transaction (rolls back on throw). */
export function tx<T>(fn: (txSql: (query: string, params?: any[]) => Promise<any[]>) => Promise<T>): Promise<T> {
  return sql.begin(fn);
}
